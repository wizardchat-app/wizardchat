import type { EntryContent, ExportedMessage, MediaInfo } from '@wizardchat/core';
import { themeColors } from '@wizardchat/design-tokens';
import type { TFunction } from 'i18next';
import { formatFileSize } from '@/util/format';
import { URL_RE } from '@/util/markdownToHtml';
import { messageMedia, type ExportedFile } from './exportFiles';

export interface PageOptions {
  roomName: string;
  messages: ExportedMessage[];
  /** By event ID, in the order of the message's media */
  files: Map<string, ExportedFile[]>;
  notes: string[];
  language: string;
  direction: string;
  t: TFunction;
  time: (ts: number) => string;
  dateTime: (ts: number) => string;
}

const GROUP_GAP_MS = 5 * 60_000;

function escape(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function plainHtml(text: string): string {
  let html = '';
  let end = 0;
  for (const match of text.matchAll(URL_RE)) {
    const url = escape(match[0]);
    html += `${escape(text.slice(end, match.index))}<a href="${url}">${url}</a>`;
    end = match.index + match[0].length;
  }
  return html + escape(text.slice(end));
}

// Parsed in a document of its own, where images don't load
function withoutImages(html: string): string {
  if (!html.includes('<img')) return html;
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  for (const image of body.querySelectorAll('img')) {
    image.replaceWith(image.alt || image.title);
  }
  return body.innerHTML;
}

function formatted(body: string, html: string | null | undefined): string {
  return html
    ? `<div class="text">${withoutImages(html)}</div>`
    : `<div class="text plain">${plainHtml(body)}</div>`;
}

function filePath(path: string): string {
  return escape(path.split('/').map(encodeURIComponent).join('/'));
}

function mediaHtml(media: MediaInfo, file: ExportedFile | undefined, caption = true): string {
  const text = caption && media.caption ? formatted(media.caption, media.captionHtml) : '';
  const name = escape(media.filename);
  if (!file?.path) {
    const size = media.size ? ` (${formatFileSize(media.size)})` : '';
    return `<div class="file">${name}${size}</div>${text}`;
  }
  const src = filePath(file.path);
  const link = `<a href="${src}">${name}</a>`;
  if (media.spoiler) return `<div class="file">${link}</div>${text}`;
  const kind = file.mime.split('/')[0];
  if (kind === 'image') {
    return `<a href="${src}"><img src="${src}" alt="${name}" loading="lazy"></a>${text}`;
  }
  if (kind === 'video') return `<video src="${src}" controls preload="metadata"></video>${text}`;
  if (kind === 'audio') return `<audio src="${src}" controls preload="none"></audio>${text}`;
  return `<div class="file">${link}</div>${text}`;
}

function withoutTags(text: string): string {
  return text.replace(/<\/?(name|user|kicker)>/g, '');
}

function membershipText(message: ExportedMessage, t: TFunction): string {
  if (message.content.type !== 'membership') return '';
  const { change, displayName, userId } = message.content;
  const name = displayName ?? userId;
  switch (change) {
    case 'Joined':
      return withoutTags(t('timeline.userJoined', { name }));
    case 'Left':
      return withoutTags(t('timeline.userLeft', { name }));
    case 'Kicked':
      return withoutTags(t('timeline.userKicked', { user: name, kicker: message.senderName }));
    default:
      return withoutTags(t('timeline.userBanned', { name }));
  }
}

function contentHtml(message: ExportedMessage, { files, t }: PageOptions): string {
  const { content } = message;
  const saved = files.get(message.eventId) ?? [];
  switch (content.type) {
    case 'text':
    case 'notice':
      return formatted(content.body, content.html);
    case 'emote':
      return `<em>${formatted(content.body, content.html)}</em>`;
    case 'image':
    case 'video':
    case 'audio':
    case 'file':
    case 'sticker':
      return mediaHtml(content.media, saved[0]);
    case 'gallery':
      return (
        content.items.map((item, index) => mediaHtml(item.media, saved[index], false)).join('') +
        (content.body ? formatted(content.body, content.html) : '')
      );
    case 'location':
      return `<div class="file">${escape(content.description || content.body)} (${escape(content.geoUri)})</div>`;
    case 'poll': {
      const { poll } = content;
      const hidden = poll.undisclosed && !poll.ended;
      const answers = poll.answers.map((answer) => {
        const votes = hidden ? '' : ` (${t('timeline.poll.vote', { count: answer.votes })})`;
        return `<li>${escape(answer.text + votes)}</li>`;
      });
      const state = poll.ended
        ? t('timeline.poll.ended')
        : hidden
          ? t('timeline.poll.resultsHidden')
          : '';
      return `<div class="poll"><strong>${escape(poll.question)}</strong><ul>${answers.join('')}</ul><small>${escape(state)}</small></div>`;
    }
    case 'redacted':
      return `<div class="muted">${escape(t('timeline.messageDeleted'))}</div>`;
    case 'unableToDecrypt':
      return `<div class="muted">${escape(t('timeline.couldNotDecrypt'))}</div>`;
    default:
      return '';
  }
}

function summary(content: EntryContent): string {
  const text =
    'masked' in content && content.masked
      ? content.masked
      : 'body' in content && content.body
        ? content.body
        : (messageMedia(content)[0]?.filename ?? ('poll' in content ? content.poll.question : ''));
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > 80 ? `${line.slice(0, 80)}…` : line;
}

const { bg, text, border, accent } = themeColors.lapis.color;

const STYLE = `
:root{color-scheme:light;--raised:${bg.raised};--text:${text.primary};--muted:${text.muted};--link:${text.link};--border:${border.default};--accent:${accent.default}}
body{max-width:800px;margin:0 auto;padding:24px 16px;background:Canvas;color:var(--text);font:15px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}
a{color:var(--link)}
h1{margin:0;font-size:24px}
h2{margin:32px 0 8px;padding-bottom:4px;border-bottom:1px solid var(--border);font-size:13px;color:var(--muted)}
h3{margin:0;font-size:17px}
header{color:var(--muted);font-size:13px}
header h1{color:var(--text)}
time,small,.muted,.event,.file{color:var(--muted);font-size:13px}
.event{margin:8px 0;text-align:center}
.message{margin-top:12px}
.message.grouped{margin-top:2px}
.message:target{background:var(--raised)}
.thread{margin-inline-start:8px;padding-inline-start:16px;border-inline-start:2px solid var(--border)}
.reply{display:block;padding-inline-start:8px;border-inline-start:2px solid var(--accent);color:var(--muted);font-size:13px;text-decoration:none}
.plain{white-space:pre-wrap}
.text p{margin:0 0 8px}
.text p:last-child{margin:0}
.reactions span{display:inline-block;margin:4px 4px 0 0;padding:0 8px;border-radius:12px;background:var(--raised);font-size:13px}
img,video{display:block;max-width:100%;max-height:400px;margin-top:4px;border-radius:8px}
audio{display:block;max-width:100%;margin-top:4px}
pre{padding:8px;border-radius:8px;background:var(--raised);overflow-x:auto}
blockquote{margin:0;padding-inline-start:8px;border-inline-start:2px solid var(--border)}
table{border-collapse:collapse}
td,th{padding:4px 8px;border:1px solid var(--border)}
ul{margin:4px 0}
[data-mx-spoiler]:not(:hover){border-radius:4px;background:var(--text);color:transparent}
[data-mx-spoiler]:not(:hover) *{color:transparent}
`;

const CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' file:; media-src 'self' file:";

/** The chat as one page that works offline and runs no scripts */
export function exportPage(options: PageOptions): Blob {
  const { messages, roomName, notes, language, direction, t, time, dateTime } = options;
  const byId = new Map(messages.map((message) => [message.eventId, message]));
  const replies = new Map<string, ExportedMessage[]>();
  const main: ExportedMessage[] = [];
  for (const message of messages) {
    const root = message.threadRoot;
    if (!root || !byId.has(root)) main.push(message);
    else if (replies.has(root)) replies.get(root)?.push(message);
    else replies.set(root, [message]);
  }

  const messageHtml = (message: ExportedMessage, previous: ExportedMessage | undefined) => {
    if (message.content.type === 'membership') {
      return `<div class="event">${escape(membershipText(message, t))} <time>${escape(time(message.timestamp))}</time></div>`;
    }
    const grouped =
      previous?.sender === message.sender &&
      previous.senderName === message.senderName &&
      previous.content.type !== 'membership' &&
      message.timestamp - previous.timestamp < GROUP_GAP_MS;
    const quoted = message.replyTo ? byId.get(message.replyTo) : undefined;
    return [
      `<div class="message${grouped ? ' grouped' : ''}" id="${escape(message.eventId)}">`,
      grouped
        ? ''
        : `<div><strong title="${escape(message.sender)}">${escape(message.senderName)}</strong> <time>${escape(dateTime(message.timestamp))}</time></div>`,
      quoted
        ? `<a class="reply" href="#${encodeURIComponent(quoted.eventId)}">${escape(`${quoted.senderName}: ${summary(quoted.content)}`)}</a>`
        : '',
      message.title ? `<h3>${escape(message.title)}</h3>` : '',
      contentHtml(message, options),
      message.edited ? `<small>${escape(t('timeline.edited'))}</small>` : '',
      message.reactions.length > 0
        ? `<div class="reactions">${message.reactions.map(({ key, count }) => `<span>${escape(key)} ${count}</span>`).join('')}</div>`
        : '',
      '</div>',
    ].join('');
  };

  const day = new Intl.DateTimeFormat(language, { dateStyle: 'full' });
  const parts = [
    `<!doctype html><html lang="${escape(language)}" dir="${escape(direction)}"><head><meta charset="utf-8">`,
    `<meta http-equiv="Content-Security-Policy" content="${CSP}">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escape(roomName)}</title><style>${STYLE}</style></head><body>`,
    `<header><h1>${escape(roomName)}</h1>${notes.map((note) => `<div>${escape(note)}</div>`).join('')}</header>`,
  ];
  let currentDay = '';
  let previous: ExportedMessage | undefined;
  for (const message of main) {
    const label = day.format(message.timestamp);
    if (label !== currentDay) {
      parts.push(`<h2>${escape(label)}</h2>`);
      currentDay = label;
      previous = undefined;
    }
    parts.push(messageHtml(message, previous));
    previous = message;
    const thread = replies.get(message.eventId);
    if (thread) {
      parts.push('<div class="thread">');
      thread.forEach((reply, index) => parts.push(messageHtml(reply, thread[index - 1])));
      parts.push('</div>');
      previous = undefined;
    }
  }
  parts.push('</body></html>');
  return new Blob(parts, { type: 'text/html' });
}
