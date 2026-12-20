import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { sidestoreSources } from './sidestore-source.mjs';

const {
  CI_API_V4_URL: api,
  CI_PROJECT_ID: project,
  CI_JOB_TOKEN: token,
  RELEASE_TAG: tag,
  RELEASE_VERSION: version,
  RELEASE_BUILD: build,
  PROMOTE_TAG: builtAs,
  DRY_RUN: dryRun,
} = process.env;
if (!api || !project || !token || !tag || !version || !build) {
  throw new Error('run this in a CI release pipeline');
}

const channel = tag.includes('-next') ? 'next' : 'stable';
const bundle = 'target/release/bundle';
const registry = `${api}/projects/${project}/packages/generic/wizardchat-desktop`;

const macBundle = (arch) => `target/${arch}-apple-darwin/release/bundle`;
const windowsBundle = 'target/x86_64-pc-windows-msvc/release/bundle';
const armBundle = 'target/aarch64-unknown-linux-gnu/release/bundle';

function findAll(dir, suffix, root = bundle) {
  const path = join(root, dir);
  const files = existsSync(path) ? readdirSync(path).filter((name) => name.endsWith(suffix)) : [];
  if (!files.length) throw new Error(`no ${suffix} in ${path}`);
  return files.sort().map((file) => join(path, file));
}

function find(dir, suffix, root = bundle) {
  const path = join(root, dir);
  const file = existsSync(path) && readdirSync(path).find((name) => name.endsWith(suffix));
  if (!file) throw new Error(`no ${suffix} in ${path}`);
  return join(path, file);
}

async function upload(file, folder = tag, name = basename(file)) {
  const url = `${registry}/${folder}/${encodeURIComponent(name)}`;
  if (dryRun === 'true') {
    console.log(`DRY RUN: would upload ${folder}/${name}`);
    return url;
  }
  const response = await fetch(url, {
    method: 'PUT',
    headers: { 'JOB-TOKEN': token },
    body: readFileSync(file),
  });
  if (!response.ok)
    throw new Error(`uploading ${name}: ${response.status} ${await response.text()}`);
  console.log(`uploaded ${folder}/${name}`);
  return url;
}

const updates = {
  'darwin-aarch64': find('macos', '.app.tar.gz', macBundle('aarch64')),
  'darwin-x86_64': find('macos', '.app.tar.gz', macBundle('x86_64')),
  'linux-x86_64-deb': find('deb', '.deb'),
  'linux-x86_64-rpm': find('rpm', '.rpm'),
  'linux-aarch64-deb': find('deb', '.deb', armBundle),
  'linux-aarch64-rpm': find('rpm', '.rpm', armBundle),
  'windows-x86_64': find('nsis', '-setup.exe', windowsBundle),
};
const installers = [
  find('dmg', '.dmg', macBundle('aarch64')),
  find('dmg', '.dmg', macBundle('x86_64')),
  find('tarball', '.tar.gz'),
  find('tarball', '.tar.gz', armBundle),
  find('arch', '.pkg.tar.zst'),
  find('flatpak', '.flatpak'),
  find('flatpak', '.flatpak', armBundle),
  ...findAll('android', '.apk', 'target'),
  find('ios', '.ipa', 'target'),
];

const pkgbuildFile = join(bundle, 'tarball/PKGBUILD');
if (channel === 'stable') {
  const pkgbuild = readFileSync(pkgbuildFile, 'utf8')
    .replace(/^_tag=.*$/m, `_tag=${tag}`)
    .replace(/^pkgver=.*$/m, `pkgver=${version}`);
  writeFileSync(pkgbuildFile, pkgbuild);
}
const flatpakManifest = join(bundle, 'tarball/org.wizardchat.WizardChat.yml');
if (existsSync(flatpakManifest)) {
  const armTarball = find('tarball', '.tar.gz', armBundle);
  const armSha = createHash('sha256').update(readFileSync(armTarball)).digest('hex');
  let manifest = readFileSync(flatpakManifest, 'utf8').replace(
    /^(\s+url: .*\/wizardchat-desktop\/)v0\.0\.0\/wizardchat-0\.0\.0-(linux-aarch64\.tar\.gz\n\s+sha256: ).*$/m,
    `$1${tag}/wizardchat-${version}-$2'${armSha}'`
  );
  if (channel === 'stable') {
    manifest = manifest.replace(
      /^(\s+url: .*\/wizardchat-desktop\/)[^/]+\/wizardchat-/gm,
      `$1${tag}/wizardchat-`
    );
  }
  writeFileSync(flatpakManifest, manifest);
}

const platforms = {};
for (const [platform, file] of Object.entries(updates)) {
  const name = platform.startsWith('darwin-')
    ? `WizardChat_${version}_${platform.slice('darwin-'.length)}.app.tar.gz`
    : basename(file);
  platforms[platform] = {
    url: await upload(file, tag, name),
    signature: readFileSync(`${file}.sig`, 'utf8').trim(),
  };
  await upload(`${file}.sig`, tag, `${name}.sig`);
}
for (const file of installers) await upload(file);
const downloads = [
  ...installers,
  updates['windows-x86_64'],
  updates['linux-x86_64-deb'],
  updates['linux-x86_64-rpm'],
  updates['linux-aarch64-deb'],
  updates['linux-aarch64-rpm'],
];
const assets = downloads.map((file) => ({
  name: basename(file),
  url: `${registry}/${tag}/${encodeURIComponent(basename(file))}`,
  link_type: 'package',
}));
writeFileSync('desktop-assets.json', JSON.stringify(assets));

const link = (file) => `${registry}/${tag}/${encodeURIComponent(basename(file))}`;
const notesFile = `whatsnew/${version}.md`;
const feed = JSON.stringify({
  version,
  build: Number(build),
  tag,
  notes: existsSync(notesFile)
    ? readFileSync(notesFile, 'utf8').replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '')
    : '',
  pub_date: new Date().toISOString(),
  platforms,
  downloads: {
    windows: platforms['windows-x86_64'].url,
    'mac-arm': link(installers[0]),
    'mac-intel': link(installers[1]),
    deb: platforms['linux-x86_64-deb'].url,
    rpm: platforms['linux-x86_64-rpm'].url,
    arch: link(find('arch', '.pkg.tar.zst')),
    flatpak: link(find('flatpak', '.flatpak')),
    tarball: link(find('tarball', '.tar.gz')),
  },
});
const feedFile = join(bundle, 'latest.json');
writeFileSync(feedFile, feed);
await upload(feedFile, channel, 'latest.json');

for (const apk of findAll('android', '.apk', 'target')) {
  await upload(apk, channel, basename(apk).replace(`_${version}_`, '_'));
}

const ipaFile = find('ios', '.ipa', 'target');
const sources = await sidestoreSources({
  api,
  project,
  tag,
  builtAs: builtAs || undefined,
  ipaFile,
  ipaUrl: `${registry}/${tag}/${encodeURIComponent(basename(ipaFile))}`,
});
for (const [name, source] of Object.entries(sources)) {
  if (name === 'stable' && channel !== 'stable') continue;
  const file = join(bundle, `sidestore-${name}.json`);
  writeFileSync(file, JSON.stringify(source, null, 2));
  await upload(file, name, 'sidestore.json');
}

await upload(pkgbuildFile);
await upload(pkgbuildFile, channel, 'PKGBUILD');
if (existsSync(flatpakManifest)) {
  await upload(flatpakManifest);
  await upload(flatpakManifest, channel, 'org.wizardchat.WizardChat.yml');
}
