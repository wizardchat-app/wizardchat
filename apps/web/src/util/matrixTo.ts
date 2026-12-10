export type MatrixToTarget =
  | { kind: 'user'; userId: string }
  | { kind: 'room'; roomIdOrAlias: string; eventId: string | null; viaServers: string[] };

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function parseMatrixToFragment(fragment: string): MatrixToTarget | null {
  const raw = fragment.replace(/^#?\/?/, '');
  if (!raw) return null;
  const queryIndex = raw.indexOf('?');
  const path = queryIndex === -1 ? raw : raw.slice(0, queryIndex);
  const query = new URLSearchParams(queryIndex === -1 ? '' : raw.slice(queryIndex + 1));
  const [first, second] = path.split('/').map(safeDecode);
  if (!first) return null;

  if (first.startsWith('@') && first.includes(':')) return { kind: 'user', userId: first };
  if (first.startsWith('!') || (first.startsWith('#') && first.includes(':'))) {
    return {
      kind: 'room',
      roomIdOrAlias: first,
      eventId: second?.startsWith('$') ? second : null,
      viaServers: query.getAll('via').filter(Boolean),
    };
  }
  return null;
}

const MATRIX_URI_SIGILS: Record<string, string> = {
  u: '@',
  user: '@',
  r: '#',
  room: '#',
  roomid: '!',
};

export const MATRIX_URI_RE =
  /matrix:(?:\/\/[^/\s]+\/)?(?:u|user|r|room|roomid)\/[^\s<>"')]*[^\s<>"').,!?;:]/gi;

export function matrixUriToMatrixTo(uri: string): string | null {
  const match =
    /^matrix:(?:\/\/[^/]*\/)?([a-z]+)\/([^/?#]+)(?:\/(?:e|event)\/([^/?#]+))?\/?(?:\?([^#]*))?$/i.exec(
      uri.trim()
    );
  const sigil = match && MATRIX_URI_SIGILS[match[1].toLowerCase()];
  if (!match || !sigil) return null;
  const id = sigil + safeDecode(match[2]).replace(/^[@#!]/, '');
  const event = match[3] ? '/$' + safeDecode(match[3]).replace(/^\$/, '') : '';
  const via = new URLSearchParams(match[4] ?? '').getAll('via').filter(Boolean);
  const query = via.map((server) => `via=${server}`).join('&');
  return `https://matrix.to/#/${id}${event}${query ? `?${query}` : ''}`;
}

export function parseMatrixToUrl(url: string): MatrixToTarget | null {
  if (/^matrix:/i.test(url)) {
    const converted = matrixUriToMatrixTo(url);
    return converted ? parseMatrixToFragment(converted.slice('https://matrix.to/'.length)) : null;
  }
  try {
    const parsed = new URL(url);
    if (!/(^|\.)matrix\.to$/.test(parsed.hostname)) return null;
    return parseMatrixToFragment(parsed.hash);
  } catch {
    return null;
  }
}
