// `npm run check` runs every check; `npm run check:quick` only those for uncommitted and unpushed
// changes. Prints the output of failed steps only; the full output is in target/check.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const logs = join(root, 'target/check');
const MAX_LINES = 150;
const quick = process.argv.includes('--quick');

const node = (script, ...args) => [process.execPath, script, ...args];
const eslint = (...args) => node('node_modules/eslint/bin/eslint.js', '--max-warnings=0', ...args);
const localExclude = execFileSync('git', ['rev-parse', '--git-path', 'info/exclude'], {
  cwd: root,
  encoding: 'utf8',
}).trim();
const ignoreFiles = ['.gitignore', '.prettierignore', localExclude];
const prettier = (...args) =>
  node(
    'node_modules/prettier/bin/prettier.cjs',
    '--check',
    ...ignoreFiles.flatMap((file) => ['--ignore-path', file]),
    ...args
  );
const clippy = (...args) => ['cargo', 'clippy', '-q', ...args, '--', '-D', 'warnings'];

const assets = {
  tokens: node('packages/design-tokens/scripts/build.mjs'),
  'translation keys': node('packages/i18n/scripts/keys.mjs'),
  translations: node('packages/i18n/scripts/build.mjs'),
};
const types = node('node_modules/typescript/bin/tsc', '--noEmit', '-p', 'apps/web');
const workarounds = node('scripts/sdk-workarounds.mjs');
const rustFormat = ['cargo', 'fmt', '--all', '--check'];
const rustTests = ['cargo', 'test', '-q', '-p', 'wizardchat-core', '-p', 'wizardchat-denoise'];

function git(...args) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
    .split('\0')
    .filter(Boolean);
}

function changedFiles() {
  const base = execFileSync('git', ['merge-base', 'HEAD', 'origin/main'], {
    cwd: root,
    encoding: 'utf8',
  }).trim();
  return [
    ...new Set([
      ...git('diff', '--name-only', '--no-renames', '-z', base),
      ...git('ls-files', '--others', '--exclude-standard', '-z'),
    ]),
  ];
}

function fullPlan() {
  return {
    first: assets,
    web: { lint: eslint('.'), format: prettier('.'), types, 'SDK workarounds': workarounds },
    rust: {
      'rust format': rustFormat,
      clippy: clippy('--workspace', '--all-targets', '--all-features'),
      'clippy (wasm)': clippy(
        ...['-p', 'wizardchat-core', '-p', 'wizardchat-core-wasm'],
        ...['--target', 'wasm32-unknown-unknown']
      ),
      'core tests': rustTests,
    },
  };
}

function quickPlan() {
  const files = changedFiles();
  const any = (pattern) => files.some((file) => pattern.test(file));
  const present = files.filter((file) => existsSync(join(root, file)));
  const scripts = present.filter((file) => /\.(tsx?|[cm]?js)$/.test(file));
  const plan = { first: {}, web: {}, rust: {} };

  if (any(/^(packages|apps\/web)\//)) plan.first.tokens = assets.tokens;
  if (any(/^packages\/i18n\/|^apps\/.*\.(tsx?|swift|kt)$/)) {
    plan.first['translation keys'] = assets['translation keys'];
    plan.first.translations = assets.translations;
  }

  if (any(/^(eslint\.config\.js|eslint-rules\/.*|package-lock\.json)$/))
    plan.web.lint = eslint('.');
  else if (scripts.length) plan.web.lint = eslint('--no-warn-ignored', ...scripts);
  if (any(/^(\.prettierrc|\.prettierignore|package-lock\.json)$/)) plan.web.format = prettier('.');
  else if (present.length) plan.web.format = prettier('--ignore-unknown', ...present);
  if (any(/^(apps\/web|packages)\/|^package-lock\.json$/)) plan.web.types = types;
  if (any(/^(crates|apps|packages)\/|^scripts\/sdk-workarounds\.mjs$/))
    plan.web['SDK workarounds'] = workarounds;

  const cargo = any(/^(Cargo\.(toml|lock)|rust-toolchain\.toml)$/);
  const crates = cargo || any(/^crates\//);
  if (crates || any(/\.rs$/)) plan.rust['rust format'] = rustFormat;
  if (crates) {
    plan.rust.clippy = clippy(
      ...['--workspace', '--exclude', 'wizardchat-desktop'],
      ...['--all-targets', '--all-features']
    );
    plan.rust['core tests'] = rustTests;
  }
  if (cargo || any(/^apps\/desktop\/src-tauri\//)) {
    plan.rust['clippy (desktop)'] = clippy('-p', 'wizardchat-desktop', '--all-targets');
  }
  return plan;
}

const failed = [];

function report(name, ok, output, started) {
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  const log = `target/check/${name.replace(/\W+/g, '-').replace(/-$/, '')}.log`;
  writeFileSync(join(root, log), output);
  if (ok) {
    console.log(`ok      ${name} (${seconds}s)`);
    return;
  }
  failed.push(name);
  const lines = output.trim().split('\n');
  console.log(`FAILED  ${name} (${seconds}s)\n${lines.slice(0, MAX_LINES).join('\n')}`);
  if (lines.length > MAX_LINES) console.log(`... ${lines.length - MAX_LINES} more lines in ${log}`);
}

function run(name, [command, ...args]) {
  const started = Date.now();
  return new Promise((resolve) => {
    let output = '';
    const child = spawn(command, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.setEncoding('utf8').on('data', (text) => (output += text));
    child.stderr.setEncoding('utf8').on('data', (text) => (output += text));
    child.on('error', (error) => (output += `${error.message}\n`));
    child.on('close', (code) => {
      report(name, code === 0, output, started);
      resolve();
    });
  });
}

async function inTurn(steps) {
  for (const [name, command] of Object.entries(steps)) await run(name, command);
}

const plan = quick ? quickPlan() : fullPlan();
mkdirSync(logs, { recursive: true });
// Lint and types read what these write
await inTurn(plan.first);
// Cargo locks its build folder, so its steps can't overlap
await Promise.all([
  ...Object.entries(plan.web).map(([name, command]) => run(name, command)),
  inTurn(plan.rust),
]);

const count = Object.values(plan).reduce((sum, steps) => sum + Object.keys(steps).length, 0);
if (failed.length) {
  console.log(`\n${failed.length} of ${count} checks failed: ${failed.join(', ')}`);
  process.exitCode = 1;
} else {
  console.log(count ? `\nAll ${count} checks passed` : 'Nothing changed, nothing to check');
}
