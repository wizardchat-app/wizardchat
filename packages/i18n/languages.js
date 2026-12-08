export const SOURCE = 'en';
export const MIN_COMPLETION = 80;
export const COMPLETE = ['de'];

const PLURAL = /_(zero|one|two|few|many|other)$/;

export const baseKey = (key) => key.replace(PLURAL, '');

export const flatten = (node, prefix = '') =>
  Object.entries(node).flatMap(([k, v]) =>
    typeof v === 'string' ? (v === '' ? [] : [[prefix + k, v]]) : flatten(v, `${prefix}${k}.`)
  );

export function completion(source, target) {
  const units = new Set(flatten(source).map(([key]) => baseKey(key)));
  const present = new Set(flatten(target).map(([key]) => baseKey(key)));
  const done = [...units].filter((unit) => present.has(unit)).length;
  return Math.floor((100 * done) / units.size);
}

export const shippedLanguages = (locales) =>
  Object.keys(locales).filter(
    (lang) =>
      lang === SOURCE ||
      COMPLETE.includes(lang) ||
      completion(locales[SOURCE], locales[lang]) >= MIN_COMPLETION
  );
