import type { UrlPreview } from '@wizardchat/core';
import type { LinkPreviews } from '@/app/store/atoms';

export type LinkPreviewSource = { preview: UrlPreview } | { fetch: string } | null;

// Attached previews cost no privacy, so they show in every room; the homeserver is only asked
// in unencrypted rooms, where it has the messages anyway
export function linkPreviewSource(
  setting: LinkPreviews,
  isEncrypted: boolean | undefined,
  attached: UrlPreview[] | null,
  firstUrl: string | null
): LinkPreviewSource {
  if (setting === 'off') return null;
  const canFetch = isEncrypted === false;
  if (attached) {
    const preview = attached.find((p) => p.title);
    if (preview) return { preview };
    const asked = attached[0];
    return asked && canFetch ? { fetch: asked.url } : null;
  }
  return canFetch && firstUrl ? { fetch: firstUrl } : null;
}

export function attachesLinkPreviews(
  setting: LinkPreviews,
  isEncrypted: boolean | undefined
): boolean {
  if (setting === 'off' || isEncrypted === undefined) return false;
  return !isEncrypted || setting === 'all';
}
