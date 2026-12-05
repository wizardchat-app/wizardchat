import { readFileSync, writeFileSync } from 'node:fs';

const { RELEASE_VERSION: version, RELEASE_BUILD: build } = process.env;
if (!version || !build)
  throw new Error(
    'RELEASE_VERSION or RELEASE_BUILD is not set; does this job need release-version?'
  );
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
pkg.version = version;
pkg.buildNumber = Number(build);
writeFileSync('package.json', `${JSON.stringify(pkg, null, 2)}\n`);
console.log(`building ${version} (${build})`);
