// Checks the shared translations (locales/*.json, i18next format, which the web imports as they are)
// and builds the ones that ship (see ../languages.js) for the native apps:
//   dist/apple/Localizable.xcstrings        string catalog for iOS
//   dist/android/values*/strings.xml        resources for Android
//   dist/android/values/languages.xml       the language list for Android's picker
//   dist/android/xml/locales_config.xml     the languages Android offers in its per-app setting
// Fails if a language has keys English doesn't, uses different {{placeholders}}, or is required to
// be complete but misses keys. Other languages ship once they reach MIN_COMPLETION; until then
// they stay on Weblate, and missing strings in a shipped language fall back to English.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COMPLETE,
  MIN_COMPLETION,
  SOURCE,
  baseKey,
  completion,
  flatten,
  shippedLanguages,
} from '../languages.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const PLURAL = /_(zero|one|two|few|many|other)$/;

const locales = Object.fromEntries(
  readdirSync(join(root, 'locales'))
    .filter((f) => f.endsWith('.json'))
    .map((f) => [
      f.replace('.json', ''),
      JSON.parse(readFileSync(join(root, 'locales', f), 'utf8')),
    ])
);
if (!locales[SOURCE]) throw new Error(`Missing source locale ${SOURCE}.json`);

const flat = Object.fromEntries(
  Object.entries(locales).map(([lang, tree]) => [lang, Object.fromEntries(flatten(tree))])
);
const placeholdersInOrder = (text) => [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]);
const placeholders = (text) => placeholdersInOrder(text).sort();

// Plural forms (key_one, key_other ...) are grouped under their base key
function grouped(strings) {
  const groups = new Map();
  for (const [key, value] of Object.entries(strings)) {
    const match = PLURAL.exec(key);
    const base = match ? key.slice(0, -match[0].length) : key;
    if (!groups.has(base)) groups.set(base, { plural: !!match, forms: {} });
    groups.get(base).forms[match ? match[1] : 'value'] = value;
  }
  return groups;
}

const sourceGroups = grouped(flat[SOURCE]);
const argumentOrder = (key) => [
  ...new Set(Object.values(sourceGroups.get(key).forms).flatMap(placeholdersInOrder)),
];

// A plural that has no "other" form, or never shows a count English shows, isn't finished and
// falls back to English
const showsCount = (forms) =>
  Object.entries(forms).some(
    ([form, text]) => form !== 'value' && /\{\{\s*count\s*\}\}/.test(text)
  );
for (const [lang, strings] of Object.entries(flat)) {
  if (lang === SOURCE) continue;
  for (const [base, { plural, forms }] of grouped(strings)) {
    const source = sourceGroups.get(base);
    if (!plural || !source?.plural) continue;
    if ('other' in forms && (showsCount(forms) || !showsCount(source.forms))) continue;
    for (const form of Object.keys(forms)) if (form !== 'value') delete strings[`${base}_${form}`];
  }
}

// Languages have different plural forms (Polish adds _few and _many), so a form only has to exist
// in English as a plural and may use any of its placeholders; plain strings must match exactly
const problems = [];
for (const [lang, strings] of Object.entries(flat)) {
  if (lang === SOURCE) continue;
  for (const [key, text] of Object.entries(strings)) {
    const base = baseKey(key);
    const group = sourceGroups.get(base);
    const isForm = base !== key;
    if (!group || (isForm ? !group.plural : group.forms.value === undefined)) {
      problems.push(`${lang}: extra "${key}" not in ${SOURCE}`);
    } else if (isForm) {
      const allowed = argumentOrder(base);
      if (placeholders(text).some((name) => !allowed.includes(name)))
        problems.push(`${lang}: "${key}" uses placeholders that ${SOURCE} doesn't`);
    } else if (placeholders(text).join() !== placeholders(flat[SOURCE][key]).join()) {
      problems.push(`${lang}: "${key}" uses different placeholders than ${SOURCE}`);
    }
  }
  if (COMPLETE.includes(lang)) {
    const present = new Set(Object.keys(strings).map(baseKey));
    for (const base of sourceGroups.keys())
      if (!present.has(base)) problems.push(`${lang}: missing "${base}"`);
  }
}
for (const lang of COMPLETE) if (!locales[lang]) problems.push(`no locales/${lang}.json`);
if (problems.length) throw new Error(`i18n check failed:\n  ${problems.join('\n  ')}`);

const languages = shippedLanguages(locales);
const keys = [...sourceGroups.keys()];

// Apple (String Catalog)
// {{name}} becomes a positional %n$@ and {{count}} %n$lld, numbered in the order the English
// text uses them so every language takes the same arguments (Android does the same). Plurals
// that don't show the count can't be String Catalog plurals; they stay separate keys (key_one, key_other ...).
function appleFormat(text, order) {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name) => {
    const pos = order.indexOf(name) + 1;
    return name === 'count' ? `%${pos}$lld` : `%${pos}$@`;
  });
}
const catalog = { sourceLanguage: SOURCE, strings: {}, version: '1.0' };
for (const lang of [...languages].sort()) {
  for (const [key, { plural, forms }] of grouped(flat[lang])) {
    const order = argumentOrder(key);
    const unit = (value) => ({
      stringUnit: { state: 'translated', value: appleFormat(value, order) },
    });
    if (plural && !order.includes('count')) {
      for (const [form, value] of Object.entries(forms)) {
        (catalog.strings[`${key}_${form}`] ??= { localizations: {} }).localizations[lang] =
          unit(value);
      }
      continue;
    }
    const entry = (catalog.strings[key] ??= { localizations: {} });
    entry.localizations[lang] = plural
      ? {
          variations: {
            plural: Object.fromEntries(Object.entries(forms).map(([f, v]) => [f, unit(v)])),
          },
        }
      : unit(forms.value);
  }
}

// Android
const androidName = (key) => key.replace(/[.-]/g, '_');
const androidEscape = (text) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/'/g, "\\'").replace(/"/g, '\\"');
function androidFormat(text, order) {
  return androidEscape(text).replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name) => {
    const pos = order.indexOf(name) + 1;
    return name === 'count' ? `%${pos}$d` : `%${pos}$s`;
  });
}
function androidXml(strings, source) {
  const lines = [];
  for (const [key, { plural, forms }] of grouped(strings)) {
    const order = argumentOrder(key);
    if (plural) {
      lines.push(`    <plurals name="${androidName(key)}">`);
      for (const [form, value] of Object.entries(forms))
        if (form !== 'value')
          lines.push(`        <item quantity="${form}">${androidFormat(value, order)}</item>`);
      lines.push('    </plurals>');
      // A plain form next to the plural ones is its own string of the same name
      if (forms.value !== undefined)
        lines.push(
          `    <string name="${androidName(key)}">${androidFormat(forms.value, order)}</string>`
        );
    } else {
      lines.push(
        `    <string name="${androidName(key)}">${androidFormat(forms.value, order)}</string>`
      );
    }
  }
  return `<?xml version="1.0" encoding="utf-8"?>\n<!-- Generated by packages/i18n/scripts/build.mjs, do not edit -->\n${source ? '<resources xmlns:tools="http://schemas.android.com/tools" tools:ignore="MissingTranslation">' : '<resources>'}\n${lines.join('\n')}\n</resources>\n`;
}

rmSync(dist, { recursive: true, force: true });
mkdirSync(join(dist, 'apple'), { recursive: true });
writeFileSync(
  join(dist, 'apple', 'Localizable.xcstrings'),
  `${JSON.stringify(catalog, null, 2)}\n`
);
const androidQualifier = (lang) => (lang.includes('-') ? `b+${lang.replace(/-/g, '+')}` : lang);
for (const lang of [...languages].sort()) {
  const dir = join(
    dist,
    'android',
    lang === SOURCE ? 'values' : `values-${androidQualifier(lang)}`
  );
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'strings.xml'), androidXml(flat[lang], lang === SOURCE));
}
const ordered = [SOURCE, ...languages.filter((l) => l !== SOURCE).sort()];
const generated = '<!-- Generated by packages/i18n/scripts/build.mjs, do not edit -->';
writeFileSync(
  join(dist, 'android', 'values', 'languages.xml'),
  `<?xml version="1.0" encoding="utf-8"?>\n${generated}\n<resources>\n    <string-array name="app_languages" translatable="false">\n${ordered.map((l) => `        <item>${l}</item>`).join('\n')}\n    </string-array>\n</resources>\n`
);
mkdirSync(join(dist, 'android', 'xml'), { recursive: true });
writeFileSync(
  join(dist, 'android', 'xml', 'locales_config.xml'),
  `<?xml version="1.0" encoding="utf-8"?>\n${generated}\n<locale-config xmlns:android="http://schemas.android.com/apk/res/android">\n${ordered.map((l) => `    <locale android:name="${l}" />`).join('\n')}\n</locale-config>\n`
);
const percent = (lang) => completion(locales[SOURCE], locales[lang]);
const unshipped = Object.keys(locales)
  .filter((lang) => !languages.includes(lang))
  .sort();
console.log(
  `i18n: ${keys.length} keys, shipped ${ordered.map((l) => `${l} ${percent(l)}%`).join(', ')}` +
    (unshipped.length
      ? `, below ${MIN_COMPLETION}% ${unshipped.map((l) => `${l} ${percent(l)}%`).join(', ')}`
      : '')
);
