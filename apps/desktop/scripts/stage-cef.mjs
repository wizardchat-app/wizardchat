import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const root = new URL('../../../', import.meta.url).pathname;
const search = [process.env.CEF_PATH, join(root, '.cef'), join(homedir(), '.cache/tauri-cef')]
  .filter(Boolean)
  .map((path) => resolve(path));
const out = join(root, 'apps/desktop/src-tauri/cef-dist');

function findCef(dir, depth = 0) {
  if (!existsSync(dir) || depth > 4) return undefined;
  if (existsSync(join(dir, 'libcef.so'))) return dir;
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      const found = findCef(path, depth + 1);
      if (found) return found;
    }
  }
  return undefined;
}

const cef = search.map((dir) => findCef(dir)).find(Boolean);
if (!cef) throw new Error(`no libcef.so in ${search.join(', ')}; build the desktop app first`);

const files = [
  'libcef.so',
  'libEGL.so',
  'libGLESv2.so',
  'libvk_swiftshader.so',
  'libvulkan.so.1',
  'vk_swiftshader_icd.json',
  'icudtl.dat',
  'v8_context_snapshot.bin',
  'resources.pak',
  'chrome_100_percent.pak',
  'chrome_200_percent.pak',
  'chrome-sandbox',
];
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'locales'), { recursive: true });
for (const name of files) {
  if (existsSync(join(cef, name))) cpSync(join(cef, name), join(out, name));
}
for (const name of files.filter((file) => file.endsWith('.so') || file.includes('.so.'))) {
  const path = join(out, name);
  if (existsSync(path)) spawnSync('strip', ['--strip-unneeded', path], { stdio: 'inherit' });
}
cpSync(join(cef, 'locales/en-US.pak'), join(out, 'locales/en-US.pak'));
console.log(`staged Chromium from ${cef} to ${out}`);
