import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../../../', import.meta.url);
const configUrl = new URL('apps/desktop/src-tauri/tauri.release.conf.json', root);
const { version, buildNumber } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
const { TAURI_UPDATER_PUBKEY: pubkey, APPLE_SIGNING_IDENTITY: identity } = process.env;

if (!buildNumber) throw new Error('package.json has no buildNumber; run stamp-version first');
if (!pubkey) throw new Error('TAURI_UPDATER_PUBKEY is not set');

const config = JSON.parse(readFileSync(configUrl, 'utf8'));
config.plugins = { ...config.plugins, updater: { ...config.plugins?.updater, pubkey } };
config.bundle = {
  ...config.bundle,
  macOS: {
    ...config.bundle?.macOS,
    bundleVersion: String(buildNumber),
    ...(identity && { signingIdentity: identity }),
  },
  linux: {
    ...config.bundle?.linux,
    rpm: { ...config.bundle?.linux?.rpm, release: String(buildNumber % 100) },
  },
};
writeFileSync(configUrl, `${JSON.stringify(config, null, 2)}\n`);
console.log(
  `release build of ${version} (${buildNumber}) with the updater key${identity ? ' and Developer ID signing' : ''}`
);
