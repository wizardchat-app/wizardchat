/** The web app's logs in IndexedDB: like the other apps' log file, at most ~10 MB, oldest dropped first */
const DB_NAME = 'wizardchat-logs';
const STORE = 'chunks';
const MAX_STORED_CHARS = 10_000_000;
const MAX_PENDING = 5000;
const MAX_LINE_LENGTH = 4000;
const FLUSH_MS = 10_000;
const PRUNE_EVERY_FLUSHES = 30;
const SECRET = /((?:access_token|refresh_token|password|token)["']?\s*[=:]\s*["']?)[^\s"'&,}]+/gi;

interface Chunk {
  session: string;
  time: number;
  text: string;
}

const session = new Date().toISOString();
let pending: string[] = [];
let storing = false;
let database: Promise<IDBDatabase | null> = Promise.resolve(null);
let flushes = 0;

const redact = (text: string) => text.replace(SECRET, '$1<redacted>');

function describe(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.stack ?? `${value.name}: ${value.message}`;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function settle<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function openDatabase(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      const open = indexedDB.open(DB_NAME, 1);
      open.onupgradeneeded = () => open.result.createObjectStore(STORE, { autoIncrement: true });
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => resolve(null);
      open.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function prune(db: IDBDatabase): void {
  const store = db.transaction(STORE, 'readwrite').objectStore(STORE);
  const kept: { key: IDBValidKey; size: number }[] = [];
  const cursor = store.openCursor();
  cursor.onsuccess = () => {
    const current = cursor.result;
    if (current) {
      kept.push({ key: current.primaryKey, size: (current.value as Chunk).text.length });
      current.continue();
      return;
    }
    let total = kept.reduce((sum, chunk) => sum + chunk.size, 0);
    for (const { key, size } of kept) {
      if (total <= MAX_STORED_CHARS) break;
      store.delete(key);
      total -= size;
    }
  };
}

async function flush(): Promise<void> {
  const db = await database;
  if (!db || pending.length === 0) return;
  const chunk: Chunk = { session, time: Date.now(), text: pending.join('\n') };
  pending = [];
  try {
    await settle(db.transaction(STORE, 'readwrite').objectStore(STORE).add(chunk));
  } catch {
    // A full or blocked store loses this chunk; the app goes on
  }
  if (++flushes % PRUNE_EVERY_FLUSHES === 0) prune(db);
}

/** Adds a `LEVEL source: message` line */
export function appendLog(line: string): void {
  if (!storing) return;
  pending.push(redact(`${new Date().toISOString()} ${line}`.slice(0, MAX_LINE_LENGTH)));
  if (pending.length > MAX_PENDING) pending.splice(0, pending.length - MAX_PENDING);
}

export function installLogCapture(): void {
  const capture = (error: boolean, original: (...args: unknown[]) => void) =>
    function (...args: unknown[]) {
      original(...args);
      const text = redact(args.map(describe).join(' '));
      appendLog(`${error ? 'ERROR' : 'WARN'} web: ${text}`);
      void window.desktopAPI?.writeLog?.(error, text)?.catch(() => {});
    };
  console.warn = capture(false, console.warn.bind(console));
  console.error = capture(true, console.error.bind(console));
  window.addEventListener('error', (event) => {
    console.error(`Uncaught ${describe(event.error ?? event.message)}`);
  });
  window.addEventListener('unhandledrejection', (event) => {
    console.error(`Unhandled rejection ${describe(event.reason)}`);
  });

  if (import.meta.env.DESKTOP) return;
  storing = true;
  appendLog(
    `INFO web: WizardChat ${import.meta.env.APP_VERSION ?? 'unknown'} (${import.meta.env.APP_BUILD}) ${navigator.userAgent}`
  );
  database = openDatabase().then((db) => {
    if (db) prune(db);
    return db;
  });
  setInterval(() => void flush(), FLUSH_MS);
  window.addEventListener('pagehide', () => void flush());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flush();
  });
}

async function logText(): Promise<string> {
  await flush();
  const sessions = new Map<string, string[]>();
  const db = await database;
  const chunks = db
    ? await settle(db.transaction(STORE).objectStore(STORE).getAll() as IDBRequest<Chunk[]>).catch(
        () => []
      )
    : [];
  for (const chunk of [...chunks, { session, time: Date.now(), text: pending.join('\n') }]) {
    if (!chunk.text) continue;
    const lines = sessions.get(chunk.session) ?? [];
    lines.push(chunk.text);
    sessions.set(chunk.session, lines);
  }
  const sections = [...sessions].map(
    ([started, lines]) =>
      `--- Session started ${started}${started === session ? ' (this one)' : ''} ---\n${lines.join('\n')}`
  );
  return `${sections.join('\n\n')}\n`;
}

export async function downloadLogs(): Promise<void> {
  const url = URL.createObjectURL(new Blob([await logText()], { type: 'text/plain' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `wizardchat-logs-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.txt`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
