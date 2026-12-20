import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const {
  CI_API_V4_URL: api,
  CI_PROJECT_ID: project,
  CI_JOB_TOKEN: token,
  PROMOTE_TAG: tag,
} = process.env;
if (!api || !project || !token || !tag) throw new Error('run this in a stable release pipeline');

const bundle = 'target/release/bundle';
const armBundle = 'target/aarch64-unknown-linux-gnu/release/bundle';
const places = [
  [/_aarch64\.app\.tar\.gz(\.sig)?$/, 'target/aarch64-apple-darwin/release/bundle/macos'],
  [/_x86_64\.app\.tar\.gz(\.sig)?$/, 'target/x86_64-apple-darwin/release/bundle/macos'],
  [/_aarch64\.dmg$/, 'target/aarch64-apple-darwin/release/bundle/dmg'],
  [/_x64\.dmg$/, 'target/x86_64-apple-darwin/release/bundle/dmg'],
  [/-setup\.exe(\.sig)?$/, 'target/x86_64-pc-windows-msvc/release/bundle/nsis'],
  [/_arm64\.deb(\.sig)?$/, `${armBundle}/deb`],
  [/\.aarch64\.rpm(\.sig)?$/, `${armBundle}/rpm`],
  [/-linux-aarch64\.tar\.gz$/, `${armBundle}/tarball`],
  [/-linux-aarch64\.flatpak$/, `${armBundle}/flatpak`],
  [/\.deb(\.sig)?$/, `${bundle}/deb`],
  [/\.rpm(\.sig)?$/, `${bundle}/rpm`],
  [/-linux-x86_64\.tar\.gz$|^PKGBUILD$|^org\.wizardchat\.WizardChat\.yml$/, `${bundle}/tarball`],
  [/\.pkg\.tar\.zst$/, `${bundle}/arch`],
  [/\.flatpak$/, `${bundle}/flatpak`],
  [/\.apk$/, 'target/android'],
  [/\.ipa$/, 'target/ios'],
];

async function json(path) {
  const response = await fetch(`${api}/projects/${project}${path}`);
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return response.json();
}

const packages = (
  await json(
    `/packages?package_type=generic&package_name=wizardchat-desktop&package_version=${encodeURIComponent(tag)}`
  )
).filter((pkg) => pkg.version === tag);
if (!packages.length) throw new Error(`nothing of ${tag} in the package registry`);

const names = new Set();
for (const pkg of packages) {
  for (let page = 1; ; page++) {
    const files = await json(`/packages/${pkg.id}/package_files?per_page=100&page=${page}`);
    for (const file of files) names.add(file.file_name);
    if (files.length < 100) break;
  }
}

for (const name of [...names].sort()) {
  const place = places.find(([pattern]) => pattern.test(name))?.[1];
  if (!place) continue;
  const url = `${api}/projects/${project}/packages/generic/wizardchat-desktop/${encodeURIComponent(tag)}/${encodeURIComponent(name)}`;
  const response = await fetch(url, { headers: { 'JOB-TOKEN': token } });
  if (!response.ok) throw new Error(`downloading ${name}: ${response.status}`);
  mkdirSync(place, { recursive: true });
  writeFileSync(join(place, name), Buffer.from(await response.arrayBuffer()));
  console.log(`fetched ${join(place, name)}`);
}
