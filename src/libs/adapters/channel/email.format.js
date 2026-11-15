import { escapeHtml } from '../../../utils/html.js';
import { layout, paragraph } from '../email/email.format.js';
import {
  money,
  deadline,
  yerevanDay,
  LABELS,
  hoursLeft,
  pipelineName,
  subjectLine,
  tenderLink,
  appLink,
  headingFor,
  isVaultType,
  isTeamType,
  teamAnnouncement,
  isSubscriptionType,
  subscriptionAnnouncement,
  matchedSearchesLine,
  changeLine,
} from './notification.present.js';

/**
 * One alert as an email. Pure — no I/O, no clock, no database.
 *
 * There is no `channel/email.js` beside this file, and that asymmetry with
 * Telegram is deliberate. Telegram needs its own transport because nothing else
 * in the system speaks the Bot API; mail already has a port at
 * `libs/adapters/email/`, built for verification and reset messages, and a
 * second SMTP client would be a second place to get STARTTLS wrong. So the
 * alert channel is a formatter plus a delivery policy, and the transport is
 * borrowed. What lives here is only what Telegram's formatter is: the markup
 * and the envelope. The facts are shared, in `notification.present.js`.
 *
 * Every message is built as text AND HTML. A text/plain-only message is the
 * shape spam filters like least, and a supplier reading alerts on a phone gets
 * the HTML while a mail-to-ticket bridge gets something readable.
 */

/**
 * Subject lines carry the words, never the emoji.
 *
 * The emoji is what makes a Telegram alert skimmable in a chat list, and it is
 * what makes an email look like marketing — leading emoji is a documented spam
 * signal, and it is the first thing a narrow client truncates, which would cost
 * the only part of the line that says what happened.
 */
const SUBJECT_MAX = 140;

const subjectFor = (notification, payload) => {
  const { label } = headingFor(notification.type);
  const subject =
    payload.title || payload.filename || payload.kind || payload.organizationName || null;
  if (!subject) return label;

  const full = `${label}՝ ${subject}`;
  // Truncated on a character count rather than left to the client, so the cut
  // is visible as an ellipsis instead of looking like the sentence ended.
  return full.length <= SUBJECT_MAX ? full : `${full.slice(0, SUBJECT_MAX - 1)}…`;
};

/** A label/value row. Inline-styled and table-free, matching the auth mail. */
const fact = (label, value) =>
  `<p style="margin:0 0 6px;font-size:14px;line-height:1.5"><span style="color:#6b7280">${escapeHtml(label)}</span> ${escapeHtml(value)}</p>`;

const button = (url, text) =>
  `<p style="margin:20px 0 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#1a56db;color:#ffffff;text-decoration:none;padding:10px 20px;border-radius:6px;font-size:14px">${escapeHtml(text)}</a></p>`;

/**
 * Where a recipient goes to stop receiving this.
 *
 * Named in every alert, because the alternative to an obvious "turn this off"
 * link is the recipient pressing the spam button — which costs the sending
 * domain's reputation and takes every other customer's alerts down with it.
 */
const WHY = 'Դուք ստանում եք այս նամակը, քանի որ ձեր Tendra հաշվում տենդերային ծանուցումները միացված են։';

const STOP = 'Դադարեցնել այս նամակները';

const MANAGE = 'Դրանք կարող եք կարգավորել Tendra-ի «Ինտեգրումներ» բաժնում։';

/**
 * The visible unsubscribe line, not just the header.
 *
 * The `List-Unsubscribe` header drives the button a mail client shows beside
 * the sender, and most people never notice it. The link in the footer is the
 * one someone actually finds when they have decided they want this to stop —
 * and the alternative to finding it is the spam button, which costs the sending
 * domain's reputation and takes every other customer's alerts down with it.
 *
 * `unsubscribeUrl` is per-recipient, so it arrives as an argument rather than
 * being read from config here: this module stays pure, and the token that
 * belongs to one subscription cannot leak into another's copy.
 */
const footer = (unsubscribeUrl) =>
  unsubscribeUrl
    ? `${WHY}\n\n${STOP}՝ ${unsubscribeUrl}`
    : `${WHY} ${MANAGE}`;

const footerHtml = (unsubscribeUrl) => {
  const body = unsubscribeUrl
    ? `${escapeHtml(WHY)} <a href="${escapeHtml(unsubscribeUrl)}" style="color:#6b7280">${escapeHtml(STOP)}</a>։`
    : `${escapeHtml(WHY)} ${escapeHtml(MANAGE)}`;
  return `<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280">${body}</p>`;
};

/**
 * A vault alert is about the organization's own certificate, not about a
 * tender, and shares none of the tender fields — no buyer, no reference code,
 * no estimated value. Run through the tender renderer it would produce a
 * heading and an empty body, since every line drops when its field is missing.
 */
const vaultBody = (notification, payload, now) => {
  const facts = [];
  const lines = [];

  if (payload.kind && payload.filename) {
    facts.push(['Տեսակ', payload.kind]);
  }

  if (payload.validUntil) {
    const at = new Date(payload.validUntil);
    if (!Number.isNaN(at.getTime())) {
      const day = yerevanDay(at);
      const days = Math.ceil((at.getTime() - now.getTime()) / 86_400_000);
      facts.push(days <= 0 ? ['Ժամկետը լրացել է', day] : ['Վավեր է մինչև', day]);
    }
  }

  if (payload.daysRemaining > 0) facts.push([LABELS.remaining, `${payload.daysRemaining} օր`]);

  const advice =
    notification.type === 'vault-expired'
      ? 'Այս փաստաթուղթն այլևս հնարավոր չէ կցել հայտին։'
      : 'Թարմացրեք այն ժամկետի լրանալուց առաջ․ ժամկետանց փաստաթուղթը հնարավոր չէ կցել հայտին։';

  const label = payload.filename || payload.kind;
  if (label) lines.push(label);
  if (facts.length) lines.push('', ...facts.map(([k, v]) => `${k}՝ ${v}`));
  lines.push('', advice);

  // No source page to fall back on here: this is the customer's own file, not a
  // scraped one, so an unset APP_BASE_URL means no link rather than a wrong one.
  const url = payload.documentId ? appLink(`/vault-documents/${payload.documentId}`) : null;
  if (url) lines.push('', url);

  return {
    text: lines.join('\n'),
    html: [
      label ? paragraph(label) : '',
      ...facts.map(([k, v]) => fact(k, v)),
      paragraph(advice),
      url ? button(url, LABELS.openDocument) : '',
    ]
      .filter(Boolean)
      .join('\n'),
  };
};

/** A team announcement: one third-person sentence, and the roster to open. */
const teamBody = (notification, payload) => {
  const sentence = teamAnnouncement(notification.type, payload);
  const url = appLink('/organization/members');
  return {
    text: url ? `${sentence}\n\n${url}` : sentence,
    html: [paragraph(sentence), url ? button(url, LABELS.openTeam) : ''].filter(Boolean).join('\n'),
  };
};

/** A subscription announcement: the same shape, pointing at the subscription. */
const subscriptionBody = (notification, payload) => {
  const sentence = subscriptionAnnouncement(notification.type, payload);
  const url = appLink('/organization/subscription');
  return {
    text: url ? `${sentence}\n\n${url}` : sentence,
    html: [paragraph(sentence), url ? button(url, LABELS.openSubscription) : ''].filter(Boolean).join('\n'),
  };
};

const tenderBody = (notification, payload, now) => {
  const facts = [];
  if (payload.buyerName) facts.push([LABELS.buyer, payload.buyerName]);
  const subject = subjectLine(payload.subjectNames);
  if (subject) facts.push([LABELS.subject, subject]);
  if (payload.referenceCode) facts.push([LABELS.reference, payload.referenceCode]);

  const value = money(payload.estimatedValue, payload.currency ?? 'AMD');
  if (value) facts.push([LABELS.value, value]);

  const due = deadline(payload.deadlineAt, now);
  if (due) facts.push([LABELS.deadline, due]);
  // Computed by the reminder worker against the threshold it fired at, which is
  // more precise than re-deriving it from the deadline at send time.
  if (payload.hoursRemaining) facts.push([LABELS.remaining, hoursLeft(payload.hoursRemaining)]);
  // The pipeline stage, on countdowns and on an amendment to a tracked tender.
  // "still considering" three hours out is a different message from "preparing".
  if (payload.pipelineStatus) facts.push([LABELS.pipeline, pipelineName(payload.pipelineStatus)]);

  const lines = [];
  const html = [];

  if (payload.title) {
    lines.push(payload.title);
    html.push(
      `<p style="margin:0 0 16px;font-size:16px;font-weight:600;line-height:1.4">${escapeHtml(payload.title)}</p>`
    );
  }

  if (facts.length) {
    lines.push('', ...facts.map(([k, v]) => `${k}՝ ${v}`));
    html.push(...facts.map(([k, v]) => fact(k, v)));
  }

  // An amendment with no "what changed" is indistinguishable from a duplicate,
  // which is how people learn to ignore the whole stream.
  const changed = notification.type === 'amendment' ? changeLine(payload) : null;
  if (changed) {
    lines.push('', `${LABELS.changed}՝ ${changed}`);
    html.push(
      `<p style="margin:16px 0 0;font-size:14px"><strong>${escapeHtml(LABELS.changed)}՝</strong> ${escapeHtml(changed)}</p>`
    );
  }

  // Which of the organization's saved searches this is for, so a supplier with
  // several can tell "IT hardware" apart from "Road works" without opening it.
  const matched = matchedSearchesLine(payload);
  if (matched) {
    lines.push('', `${LABELS.matched}՝ ${matched}`);
    html.push(
      `<p style="margin:16px 0 0;font-size:14px"><strong>${escapeHtml(LABELS.matched)}՝</strong> ${escapeHtml(matched)}</p>`
    );
  }

  // Why this matched, so a noisy profile can be recognised and narrowed.
  if (payload.reasons?.length) {
    const why = payload.reasons.slice(0, 3).join(' · ');
    lines.push('', why);
    html.push(
      `<p style="margin:16px 0 0;font-size:13px;color:#6b7280;font-style:italic">${escapeHtml(why)}</p>`
    );
  }

  const url = tenderLink(payload, notification.tender_id);
  if (url) {
    lines.push('', url);
    html.push(button(url, LABELS.openTender));
  }

  return { text: lines.join('\n'), html: html.join('\n') };
};

/**
 * One notification as `{ subject, text, html }`.
 *
 * Built from `notification.payload` alone so the formatter needs no database
 * access. Every field is optional: notifications raised before a payload field
 * existed must still render, so a missing value drops its line rather than
 * printing "undefined".
 */
export const formatNotification = (notification, { now = new Date(), unsubscribeUrl = null } = {}) => {
  const payload = notification.payload ?? {};
  const { label } = headingFor(notification.type);
  const body = isVaultType(notification.type)
    ? vaultBody(notification, payload, now)
    : isTeamType(notification.type)
      ? teamBody(notification, payload)
      : isSubscriptionType(notification.type)
        ? subscriptionBody(notification, payload)
        : tenderBody(notification, payload, now);

  return {
    subject: subjectFor(notification, payload),
    text: [label, '', body.text, '', '—', footer(unsubscribeUrl)].join('\n'),
    html: layout(label, [body.html, footerHtml(unsubscribeUrl)]),
  };
};

/**
 * One destination's digest as `{ subject, text, html }`, from `digestContent`
 * — the same tenders, order, markers and leftover count Telegram renders —
 * with the same footer and unsubscribe link as an alert.
 */
export const formatDigest = (digest, { unsubscribeUrl = null } = {}) => {
  const text = [];
  const html = [];

  for (const line of digest.lines) {
    const facts = [
      line.buyer ? [LABELS.buyer, line.buyer] : null,
      line.subject ? [LABELS.subject, line.subject] : null,
      line.budget ? [LABELS.value, line.budget] : null,
      line.deadline ? [LABELS.deadline, line.deadline] : null,
      line.matched ? [LABELS.matched, line.matched] : null,
    ].filter(Boolean);

    text.push('', line.marker ? `${line.title} — ${line.marker}` : line.title);
    text.push(...facts.map(([k, v]) => `${k}՝ ${v}`));
    if (line.link) text.push(line.link);

    const marker = line.marker
      ? ` <span style="font-weight:400;font-style:italic;color:#6b7280">${escapeHtml(line.marker)}</span>`
      : '';
    html.push(
      `<p style="margin:20px 0 6px;font-size:15px;font-weight:600;line-height:1.4">${escapeHtml(line.title)}${marker}</p>`
    );
    html.push(...facts.map(([k, v]) => fact(k, v)));
    if (line.link) {
      html.push(
        `<p style="margin:0;font-size:14px"><a href="${escapeHtml(line.link)}" style="color:#1a56db">${escapeHtml(LABELS.openTender)}</a></p>`
      );
    }
  }

  if (digest.moreLine) {
    text.push('', digest.moreLine);
    html.push(`<p style="margin:20px 0 0;font-size:14px;color:#6b7280">${escapeHtml(digest.moreLine)}</p>`);
  }

  return {
    // No emoji, as for every alert subject; the words carry it.
    subject: digest.title,
    text: [digest.title, ...text, '', '—', footer(unsubscribeUrl)].join('\n'),
    html: layout(digest.title, [html.join('\n'), footerHtml(unsubscribeUrl)]),
  };
};

export default { formatNotification, formatDigest };
