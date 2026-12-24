const URL_RE = /https?:\/\/[^\s<>"']+/gi;
const MATRIX_TO = 'https://matrix.to/';
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const INLINE_CODE_RE = /(?<!`)(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g;
const HTML_CODE_RE = /<pre\b[\s\S]*?<\/pre>|<code\b[\s\S]*?<\/code>/gi;

const blank = (text: string) => text.replace(/[^\n]/g, ' ');

export function withoutCode(markdown: string): string {
  const lines = markdown.split('\n');
  let fence: { char: string; length: number } | null = null;
  const unfenced = lines.map((line) => {
    const m = FENCE_RE.exec(line);
    if (fence) {
      if (m && m[1][0] === fence.char && m[1].length >= fence.length && !m[2].trim()) fence = null;
      return blank(line);
    }
    if (m && !(m[1][0] === '`' && m[2].includes('`'))) {
      fence = { char: m[1][0], length: m[1].length };
      return blank(line);
    }
    return line;
  });
  return unfenced.join('\n').replace(INLINE_CODE_RE, blank);
}

export function extractUrls(body?: string, formattedBody?: string): string[] {
  const sources = [
    body && withoutCode(body),
    formattedBody && formattedBody.replace(HTML_CODE_RE, ' ').replace(/&amp;/g, '&'),
  ];
  for (const src of sources) {
    if (!src) continue;
    const urls = new Set<string>();
    for (const match of src.match(URL_RE) ?? []) {
      // Strip trailing punctuation that is commonly not part of the URL.
      const url = match.replace(/[.,!?;:)"'\]]+$/, '');
      if (!url.startsWith(MATRIX_TO) && URL.canParse(url)) urls.add(url);
    }
    if (urls.size > 0) return [...urls];
  }
  return [];
}

export function extractFirstUrl(body?: string, formattedBody?: string): string | null {
  return extractUrls(body, formattedBody)[0] ?? null;
}
