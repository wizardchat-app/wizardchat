// Fails if the apps use a translation key that locales/en.json doesn't have: a quoted key
// ('room.header.title'), the fixed start of a built one (`media.${kind}`), or one built from a
// constant in the same file ("$KEY.collapse" with KEY = "timeline.memberSummary").
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOURCE, baseKey, flatten } from '../languages.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const repo = join(root, '..', '..');
const SOURCES = ['apps/web/src', 'apps/ios', 'apps/android/app/src/main'];
const SKIP_DIRS = new Set(['node_modules', 'build', 'dist', '.gradle', 'DerivedData', 'Pods']);
const EXTENSIONS = /\.(tsx?|swift|kt)$/;
const NOT_KEYS = new Set([
  'calendar.google.com',
  'call.pictureInPicture',
  'composer.keyboardHeight',
  'composer.pickerTab',
  'loading.messages',
  'media.connect',
  'media.subscriber',
  'timeline.memberSummary',
  'whatsNew.seen',
]);

const tree = JSON.parse(readFileSync(join(root, 'locales', `${SOURCE}.json`), 'utf8'));
const leaves = new Set();
const groups = new Set();
for (const [key] of flatten(tree)) {
  leaves.add(key);
  leaves.add(baseKey(key));
  const parts = key.split('.');
  for (let i = 1; i < parts.length; i++) groups.add(parts.slice(0, i).join('.'));
}
const tops = [...new Set([...leaves].map((key) => key.split('.')[0]))].sort();
const top = `(?:${tops.join('|')})`;
const exists = (key) => leaves.has(key) || groups.has(key) || NOT_KEYS.has(key);
const prefixExists = (prefix) => {
  if (prefix.endsWith('.')) return groups.has(prefix.slice(0, -1));
  return [...leaves].some((key) => key.startsWith(prefix));
};

const quoted = new RegExp(`["'\`](${top}(?:\\.[A-Za-z0-9_]+)+)["'\`]`, 'g');
const built = new RegExp(
  `["\`](${top}(?:\\.[A-Za-z0-9_]+)*\\.?[A-Za-z0-9_]*)(?:\\$\\{|\\$[A-Za-z_]|\\\\\\()`,
  'g'
);
const constant =
  /(?:const val|static let|let|const|val)\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?::\s*String)?\s*=\s*["'`]([A-Za-z0-9_.]+)["'`]/g;
const fromConstant =
  /["`](?:\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?|\\\(([A-Za-z_][A-Za-z0-9_.]*)\))(\.[A-Za-z0-9_.]*)(\$|\\\(|["`])/g;

function* files(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name) || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else if (EXTENSIONS.test(name)) yield path;
  }
}

const problems = [];
for (const source of SOURCES) {
  for (const path of files(join(repo, source))) {
    const text = readFileSync(path, 'utf8');
    const where = (index) => `${relative(repo, path)}:${text.slice(0, index).split('\n').length}`;
    for (const match of text.matchAll(quoted)) {
      if (!exists(match[1])) problems.push(`${where(match.index)} uses ${match[1]}`);
    }
    for (const match of text.matchAll(built)) {
      if (!prefixExists(match[1]))
        problems.push(`${where(match.index)} builds a key from ${match[1]}`);
    }
    const constants = new Map([...text.matchAll(constant)].map((m) => [m[1], m[2]]));
    for (const match of text.matchAll(fromConstant)) {
      const value = constants.get(match[1] ?? match[2]);
      if (!value || !groups.has(value)) continue;
      const key = value + match[3];
      const complete = /["`]/.test(match[4]) && !key.endsWith('.');
      if (complete ? !exists(key) : !prefixExists(key))
        problems.push(`${where(match.index)} uses ${key}`);
    }
  }
}
if (problems.length) {
  throw new Error(
    `Translation keys missing from locales/${SOURCE}.json:\n  ${problems.join('\n  ')}`
  );
}
