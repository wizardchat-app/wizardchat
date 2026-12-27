import { shippedLanguages } from '../../../../packages/i18n/languages.js';

type Locales = Parameters<typeof shippedLanguages>[0];

const files = import.meta.glob<Locales[string]>('../../../../packages/i18n/locales/*.json', {
  eager: true,
  import: 'default',
});

const all: Locales = Object.fromEntries(
  Object.entries(files).map(([path, strings]) => [
    path.slice(path.lastIndexOf('/') + 1, -'.json'.length),
    strings,
  ])
);
const shipped = shippedLanguages(all);

export const LOCALES: Record<string, Record<string, unknown>> = Object.fromEntries(
  Object.entries(all).filter(([code]) => shipped.includes(code))
);

export const SUPPORTED_LANGUAGES: string[] = Object.keys(LOCALES).sort((a, b) =>
  a === 'en' ? -1 : b === 'en' ? 1 : a.localeCompare(b)
);

export function isSupportedLanguage(code: string): boolean {
  return SUPPORTED_LANGUAGES.includes(code);
}

export function languageLabel(code: string): string {
  try {
    const name = new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code;
    return name.charAt(0).toLocaleUpperCase(code) + name.slice(1);
  } catch {
    return code;
  }
}

export function languageHint(code: string, displayLanguage: string): string | undefined {
  try {
    const name = new Intl.DisplayNames([displayLanguage], { type: 'language' }).of(code);
    if (!name) return undefined;
    const hint = name.charAt(0).toLocaleUpperCase(displayLanguage) + name.slice(1);
    return hint === languageLabel(code) ? undefined : hint;
  } catch {
    return undefined;
  }
}

export function languageFlag(code: string): string {
  try {
    const region = new Intl.Locale(code).maximize().region ?? '';
    if (!/^[A-Z]{2}$/.test(region)) return '';
    return String.fromCodePoint(...[...region].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
  } catch {
    return '';
  }
}

// Browsers report zh-CN or zh, the translation is called zh-Hans
function withScript(code: string): string {
  try {
    const { language, script } = new Intl.Locale(code).maximize();
    return `${language}-${script}`.toLowerCase();
  } catch {
    return '';
  }
}

export function detectBrowserLanguage(): string {
  const candidates =
    navigator.languages && navigator.languages.length > 0
      ? navigator.languages
      : [navigator.language];
  const byLowercase = new Map(SUPPORTED_LANGUAGES.map((code) => [code.toLowerCase(), code]));
  for (const candidate of candidates) {
    if (!candidate) continue;
    const lower = candidate.toLowerCase();
    const match =
      byLowercase.get(lower) ??
      byLowercase.get(lower.split('-')[0]) ??
      byLowercase.get(withScript(candidate));
    if (match) return match;
  }
  return 'en';
}
