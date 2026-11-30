const {
  CI_API_V4_URL: api,
  CI_PROJECT_ID: project,
  CI_REGISTRY_IMAGE: image,
  CLEANUP_TOKEN: token,
} = process.env;
const keep = Number(process.env.NEXT_KEEP || 20);
const dryRun = process.env.DRY_RUN === 'true';
if (!api || !project || !token)
  throw new Error('run this in a CI release pipeline with CLEANUP_TOKEN');

const base = `${api}/projects/${project}`;

async function request(method, path, { allow404 = false } = {}) {
  const response = await fetch(`${base}${path}`, { method, headers: { 'PRIVATE-TOKEN': token } });
  if (allow404 && response.status === 404) return { response, data: null };
  if (!response.ok)
    throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  return { response, data: response.status === 204 ? null : await response.json() };
}

async function all(path) {
  const items = [];
  for (let page = 1; page;) {
    const { response, data } = await request(
      'GET',
      `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`
    );
    items.push(...data);
    page = Number(response.headers.get('x-next-page')) || 0;
  }
  return items;
}

const nextTag = /^v(\d+)\.(\d+)\.(\d+)-next\.(\d+)$/;
const order = (tag) => tag.match(nextTag).slice(1).map(Number);
const newestFirst = (a, b) => {
  const [x, y] = [order(a), order(b)];
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i];
  return 0;
};

const tags = (await all('/repository/tags?search=-next.'))
  .map((t) => t.name)
  .filter((name) => nextTag.test(name))
  .sort(newestFirst);
const old = tags.slice(keep);
console.log(`${tags.length} next releases, keeping the newest ${keep}, deleting ${old.length}`);
if (!old.length) process.exit(0);

const registry = image
  ? (await all('/registry/repositories')).find((r) => r.location === image)
  : undefined;

for (const tag of old) {
  if (dryRun) {
    console.log(`DRY RUN: would delete ${tag}`);
    continue;
  }
  const release = `/releases/${encodeURIComponent(tag)}`;
  if ((await request('GET', release, { allow404: true })).data) await request('DELETE', release);
  const packages = await all(
    `/packages?package_type=generic&package_name=wizardchat-desktop&package_version=${encodeURIComponent(tag)}`
  );
  for (const pkg of packages.filter((p) => p.name === 'wizardchat-desktop' && p.version === tag)) {
    await request('DELETE', `/packages/${pkg.id}`);
  }
  if (registry) {
    await request(
      'DELETE',
      `/registry/repositories/${registry.id}/tags/${encodeURIComponent(tag)}`,
      {
        allow404: true,
      }
    );
  }
  await request('DELETE', `/repository/tags/${encodeURIComponent(tag)}`, { allow404: true });
  console.log(`Deleted ${tag}`);
}
