import type {
  EntryContent,
  ExportedMessage,
  MediaInfo,
  MediaSource,
  WizardClient,
} from '@wizardchat/core';
import { mediaFileName } from '@/app/features/timeline/message/mediaActions';
import { sniffMimeType } from '@/util/sniffMimeType';
import type { ZipEntry } from './zip';

/** The browser holds the whole export in memory until it's saved */
export const MAX_FILES_MB = 250;
const MAX_FILES_SIZE = MAX_FILES_MB * 1024 * 1024;
const MAX_FILES = 20_000;
const DOWNLOADS_AT_ONCE = 4;

export interface ExportedFile {
  name: string;
  mime: string;
  /** In the zip file; `null` when it was skipped */
  path: string | null;
}

export function messageMedia(content: EntryContent): MediaInfo[] {
  switch (content.type) {
    case 'image':
    case 'video':
    case 'audio':
    case 'file':
    case 'sticker':
      return [content.media];
    case 'gallery':
      return content.items.map((item) => item.media);
    default:
      return [];
  }
}

function safeName(name: string): string {
  // eslint-disable-next-line no-control-regex
  const safe = name.replace(/[\u0000-\u001f<>:"|?*\\/]/g, '_');
  const dot = safe.lastIndexOf('.');
  const extension = dot > 0 ? safe.slice(dot).slice(0, 10) : '';
  return (dot > 0 ? safe.slice(0, dot) : safe).slice(0, 80) + extension;
}

/** Downloads the newest files first, as many as fit */
export async function downloadFiles(
  client: WizardClient,
  messages: ExportedMessage[],
  signal: AbortSignal,
  onProgress: (done: number, total: number) => void
): Promise<{ files: Map<string, ExportedFile[]>; entries: ZipEntry[] }> {
  const files = new Map<string, ExportedFile[]>();
  const entries: ZipEntry[] = [];
  const queue: { media: MediaInfo; file: ExportedFile }[] = [];
  for (const { eventId, content } of messages) {
    const found = messageMedia(content).map((media) => ({
      media,
      file: { name: media.filename, mime: '', path: null },
    }));
    if (found.length === 0) continue;
    queue.push(...found);
    files.set(
      eventId,
      found.map(({ file }) => file)
    );
  }

  const total = queue.length;
  let size = 0;
  let done = 0;
  const download = async ({ media, file }: (typeof queue)[number]) => {
    const expected = media.size ?? 0;
    if (size + expected > MAX_FILES_SIZE || entries.length >= MAX_FILES) return;
    size += expected;
    let actual = 0;
    try {
      const bytes = await client.media(media.source as MediaSource);
      if (size - expected + bytes.length > MAX_FILES_SIZE) return;
      actual = bytes.length;
      const mime = media.mimetype || sniffMimeType(bytes) || '';
      file.mime = mime.split(';')[0].trim().toLowerCase();
      file.path = `files/${entries.length + 1}-${safeName(mediaFileName(media, file.mime))}`;
      entries.push({ name: file.path, bytes });
    } catch {
      // Stays listed as skipped
    } finally {
      size += actual - expected;
    }
  };
  onProgress(0, total);
  await Promise.all(
    Array.from({ length: DOWNLOADS_AT_ONCE }, async () => {
      for (let next = queue.pop(); next && !signal.aborted; next = queue.pop()) {
        await download(next);
        onProgress(++done, total);
      }
    })
  );
  return { files, entries };
}
