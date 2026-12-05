export const CURRENT_VERSION = String(import.meta.env.APP_BUILD);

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

export function displayVersion(version: string): string {
  return `${version} (${import.meta.env.APP_BUILD})`;
}
