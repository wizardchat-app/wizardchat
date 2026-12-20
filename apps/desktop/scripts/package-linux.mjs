// Packages the Linux release after `npm run desktop:release` in CI: signs the deb and rpm for the
// updater, builds the tarball from the deb's files, fills its source into the Flatpak manifest and,
// for x86_64, writes its PKGBUILD. Tauri marks the binary in each package with its type, which tells
// the updater how to install; the tarball's binary is unmarked, so the app only points to the new
// release there. See docs/BUILDING.md.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

const { version, buildNumber } = JSON.parse(readFileSync('package.json', 'utf8'));
const tag = process.env.RELEASE_TAG;
if (!tag || !buildNumber) throw new Error('run this in a CI release pipeline, after stamp-version');
const target = process.env.TARGET;
const arch = target ? target.split('-')[0] : 'x86_64';
const bundle = target ? `target/${target}/release/bundle` : 'target/release/bundle';

function find(dir, suffix) {
  const path = join(bundle, dir);
  const file = existsSync(path) && readdirSync(path).find((name) => name.endsWith(suffix));
  if (!file) throw new Error(`no ${suffix} in ${path}`);
  return join(path, file);
}

const deb = find('deb', '.deb');
for (const file of [deb, find('rpm', '.rpm')]) {
  if (existsSync(`${file}.sig`)) continue;
  execFileSync(
    'npm',
    ['exec', '-w', '@wizardchat/desktop', '--', 'tauri', 'signer', 'sign', resolve(file)],
    { stdio: 'inherit' }
  );
}

const marker = /__TAURI_BUNDLE_TYPE_VAR_(DEB|RPM|APP)/g;
const unmarked = '__TAURI_BUNDLE_TYPE_VAR_UNK';
const out = join(bundle, 'tarball');
const stage = join(out, 'stage');
rmSync(out, { recursive: true, force: true });
cpSync(join(deb.replace(/\.deb$/, ''), 'data'), stage, { recursive: true });
cpSync('LICENSE', join(stage, 'LICENSE'));
const notes = `whatsnew/${version}.md`;
const date =
  (existsSync(notes) && readFileSync(notes, 'utf8').match(/^date:\s*(\d{4}-\d{2}-\d{2})/m)?.[1]) ||
  new Date().toISOString().slice(0, 10);
const metainfo = readFileSync('packaging/flatpak/org.wizardchat.WizardChat.metainfo.xml', 'utf8')
  .replace(/^<!--.*-->\n/m, '')
  .replace(/<release [^>]*\/>/, `<release version="${version}" date="${date}"/>`);
mkdirSync(join(stage, 'usr/share/metainfo'), { recursive: true });
writeFileSync(join(stage, 'usr/share/metainfo/org.wizardchat.WizardChat.metainfo.xml'), metainfo);
mkdirSync(join(stage, 'flatpak'));
cpSync(
  'packaging/flatpak/org.wizardchat.WizardChat.desktop',
  join(stage, 'flatpak/org.wizardchat.WizardChat.desktop')
);
const bin = join(stage, 'usr/bin');
for (const name of readdirSync(bin)) {
  const file = join(bin, name);
  const text = readFileSync(file, 'latin1');
  const cleared = text.replace(marker, unmarked);
  if (cleared !== text) writeFileSync(file, cleared, 'latin1');
}

const tarball = join(out, `wizardchat-${version}-linux-${arch}.tar.gz`);
execFileSync('tar', ['-czf', tarball, '-C', stage, 'usr', 'flatpak', 'LICENSE']);
rmSync(stage, { recursive: true });

const sha256 = createHash('sha256').update(readFileSync(tarball)).digest('hex');
const source = new RegExp(
  `^(\\s+url: .*/wizardchat-desktop/)v0\\.0\\.0/wizardchat-0\\.0\\.0-(linux-${arch}\\.tar\\.gz\\n\\s+sha256: ).*$`,
  'm'
);
const manifest = readFileSync('packaging/flatpak/org.wizardchat.WizardChat.yml', 'utf8')
  .replace(/^#.*\n/, '')
  .replace(source, `$1${tag}/wizardchat-${version}-$2'${sha256}'`);
writeFileSync(join(out, 'org.wizardchat.WizardChat.yml'), manifest);
if (arch !== 'x86_64') {
  console.log(`packaged ${tarball} and its Flatpak manifest`);
  process.exit();
}

const pkgbuild = readFileSync('packaging/aur/wizardchat-bin/PKGBUILD', 'utf8')
  .replace(/^#.*\n/, '')
  .replace(/^_tag=.*$/m, `_tag=${tag}`)
  .replace(/^_version=.*$/m, `_version=${version}`)
  .replace(/^pkgver=.*$/m, `pkgver=${version}.${buildNumber % 100}`)
  .replace(/^sha256sums=.*$/m, `sha256sums=('${sha256}')`);
writeFileSync(join(out, 'PKGBUILD'), pkgbuild);
console.log(`packaged ${tarball}, its PKGBUILD and Flatpak manifest`);
