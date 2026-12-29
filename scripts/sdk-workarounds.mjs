// Fails when an `SDK workaround (0.21): ...` comment names another matrix-sdk version than the one in
// use, so that every workaround gets looked at again after an SDK update.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SKIPPED = new Set(['node_modules', 'target', 'build', 'dist', 'pkg']);
const SOURCE = /(?<!\.gen)\.(rs|tsx?|[cm]?js|swift|kts?|toml|sh)$/;

function* sources(folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED.has(entry.name) && !entry.name.startsWith('.')) yield* sources(path);
    } else if (entry.isFile() && SOURCE.test(entry.name)) yield path;
  }
}

const manifest = readFileSync(join(root, 'crates/core/Cargo.toml'), 'utf8');
const sdk = manifest.match(/^matrix-sdk = .*?"(\d+\.\d+)/m)?.[1];
if (!sdk) throw new Error('No matrix-sdk version found in crates/core/Cargo.toml');

let count = 0;
const outdated = [];
for (const path of ['crates', 'apps', 'packages'].flatMap((dir) => [...sources(join(root, dir))])) {
  const text = readFileSync(path, 'utf8');
  if (!/sdk workaround/i.test(text)) continue;
  text.split('\n').forEach((line, index) => {
    const marker = line.match(/sdk workaround.*/i)?.[0];
    if (!marker) return;
    count += 1;
    if (!marker.startsWith(`SDK workaround (${sdk}): `))
      outdated.push(`${relative(root, path)}:${index + 1}  ${marker}`);
  });
}

if (outdated.length) {
  console.error(`${outdated.length} of ${count} SDK workarounds weren't checked against matrix-sdk ${sdk}:

${outdated.join('\n')}

Test each one or read the SDK's code. Remove the workaround if the SDK no longer needs it, otherwise
start its comment with "SDK workaround (${sdk}): ".`);
  process.exitCode = 1;
}
