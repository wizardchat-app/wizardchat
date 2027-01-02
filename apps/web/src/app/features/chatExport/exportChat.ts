import type { ExportedMessage, WizardClient } from '@wizardchat/core';
import type { TFunction } from 'i18next';
import { saveBytes, type SavedFile } from '@/app/features/timeline/message/mediaActions';
import { downloadFiles, MAX_FILES_MB, type ExportedFile } from './exportFiles';
import { exportPage, type PageOptions } from './exportPage';
import { zip, type ZipEntry } from './zip';

export type ExportFormat = 'html' | 'json';
export type ExportRange = 'all' | 'year' | 'month';

export type ExportProgress =
  { step: 'messages'; count: number } | { step: 'files'; done: number; total: number };

export interface ExportOptions extends Pick<
  PageOptions,
  'roomName' | 'language' | 'direction' | 'time' | 'dateTime'
> {
  roomId: string;
  format: ExportFormat;
  range: ExportRange;
  attachments: boolean;
  t: TFunction;
}

function rangeStart(range: ExportRange): number | null {
  if (range === 'all') return null;
  const start = new Date();
  if (range === 'year') start.setFullYear(start.getFullYear() - 1);
  else start.setMonth(start.getMonth() - 1);
  return start.getTime();
}

function readHistory(
  client: WizardClient,
  { roomId, range, format }: ExportOptions,
  signal: AbortSignal,
  onCount: (count: number) => void
) {
  const messages: ExportedMessage[] = [];
  const events: unknown[] = [];
  return new Promise<{ messages: ExportedMessage[]; events: unknown[] }>((resolve, reject) => {
    const subscription = client.exportChat(
      roomId,
      rangeStart(range),
      format === 'json',
      (update) => {
        if (update.type === 'loading') onCount(update.events);
        else if (update.type === 'messages') messages.push(...update.messages);
        else if (update.type === 'events') events.push(...update.events);
        else if (update.type === 'done') resolve({ messages, events });
        else reject(new Error(update.message));
      }
    );
    signal.addEventListener('abort', () => {
      subscription.cancel();
      reject(signal.reason);
    });
  });
}

function fileName(roomName: string, extension: string): string {
  // eslint-disable-next-line no-control-regex
  const name = roomName.replace(/[\u0000-\u001f<>:"|?*\\/]/g, '_').slice(0, 80);
  const now = new Date();
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-');
  return `${name} ${date}.${extension}`;
}

function jsonFile(
  { roomId, roomName }: ExportOptions,
  events: unknown[],
  files: Map<string, ExportedFile[]>
): Blob {
  const attachments = [...files].flatMap(([eventId, saved]) =>
    saved.map(({ name, path }) => ({ eventId, name, path }))
  );
  const head = JSON.stringify({
    roomId,
    roomName,
    exportedAt: new Date().toISOString(),
    attachments,
  });
  const lines = events.map((event, index) => `${index > 0 ? ',' : ''}\n${JSON.stringify(event)}`);
  return new Blob([head.slice(0, -1), ',"events":[', ...lines, '\n]}'], {
    type: 'application/json',
  });
}

/** `null` when the user didn't pick a place to save it */
export async function exportChat(
  client: WizardClient,
  options: ExportOptions,
  signal: AbortSignal,
  onProgress: (progress: ExportProgress) => void
): Promise<SavedFile | null> {
  const { t, roomName, format } = options;
  const { messages, events } = await readHistory(client, options, signal, (count) =>
    onProgress({ step: 'messages', count })
  );
  let files = new Map<string, ExportedFile[]>();
  let entries: ZipEntry[] = [];
  if (options.attachments) {
    ({ files, entries } = await downloadFiles(client, messages, signal, (done, total) =>
      onProgress({ step: 'files', done, total })
    ));
  }
  signal.throwIfAborted();

  const notes = [t('room.export.exportedOn', { date: options.dateTime(Date.now()) })];
  const locked = messages.filter(({ content }) => content.type === 'unableToDecrypt').length;
  if (locked > 0) notes.push(t('room.export.undecryptable', { count: locked }));
  const skipped = [...files.values()].flat().filter((file) => !file.path);
  if (skipped.length > 0) {
    const limit = `${MAX_FILES_MB} MB`;
    notes.push(
      `${t('room.export.skippedFiles', { count: skipped.length, limit })} ${skipped.map((file) => file.name).join(', ')}`
    );
  }
  const page =
    format === 'html'
      ? exportPage({ ...options, messages, files, notes })
      : jsonFile(options, events, files);

  let content: BlobPart[] = [page];
  if (options.attachments) {
    const name = format === 'html' ? 'chat.html' : 'chat.json';
    const bytes = new Uint8Array(await page.arrayBuffer());
    content = zip([{ name, bytes }, ...entries]) as BlobPart[];
  }
  const bytes = new Uint8Array(await new Blob(content).arrayBuffer());
  signal.throwIfAborted();
  return saveBytes(bytes, fileName(roomName, options.attachments ? 'zip' : format));
}
