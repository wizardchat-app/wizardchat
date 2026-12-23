const MAX_SEGMENT = 24;

// Structural, blank and invisible characters stay encoded
const KEEP_ENCODED_RE = /[\s\p{Cc}/\\?#%\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]/u;

function tryDecode(text: string, decode: (text: string) => string): string {
  try {
    return decode(text);
  } catch {
    return text;
  }
}

function pathLabel(url: URL): string {
  const [first, ...others] = url.pathname.split('/').filter(Boolean);
  const more = others.length > 0 || url.search || url.hash;
  if (!first) return more ? '/…' : '';

  const decoded = tryDecode(first, decodeURIComponent);
  const chars = Array.from(KEEP_ENCODED_RE.test(decoded) ? first : decoded);
  if (chars.length > MAX_SEGMENT) return `/${chars.slice(0, MAX_SEGMENT).join('')}…`;
  return `/${chars.join('')}${more ? '/…' : ''}`;
}

export function prettifyUrl(href: string): string | null {
  try {
    const url = new URL(href);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    const domain = url.hostname.replace(/^www\./, '');
    return domain ? `${domain}${pathLabel(url)}` : null;
  } catch {
    return null;
  }
}

export function bareLink(link: string): string {
  const text = tryDecode(link.trim(), decodeURI).toLowerCase();
  const scheme = text.indexOf('://');
  return (scheme >= 0 ? text.slice(scheme + 3) : text).replace(/\/+$/, '');
}
