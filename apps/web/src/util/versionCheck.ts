// The version baked into the JS bundle at build time.
export const CURRENT_VERSION: string = import.meta.env.APP_VERSION ?? '0.0.0';

export async function fetchDeployedVersion(): Promise<string | null> {
  try {
    const res = await fetch('/version.txt', { cache: 'no-store' });
    if (!res.ok) return null;
    const text = (await res.text()).trim();
    if (!text || text.startsWith('<') || text.includes(' ')) return null;
    return text;
  } catch {
    return null;
  }
}

export function isNewerVersion(current: string, deployed: string): boolean {
  return deployed !== current;
}

// Same build number as the Android versionCode and iOS CFBundleVersion: 26.12.7-next.3 -> 26.12.7 (26120703)
export function displayVersion(version: string): string {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-next\.(\d+))?$/.exec(version);
  if (!match) return version;
  const [, major, minor, patch, next] = match;
  const build =
    Number(major) * 1_000_000 + Number(minor) * 10_000 + Number(patch) * 100 + Number(next ?? 99);
  return `${major}.${minor}.${patch} (${build})`;
}
