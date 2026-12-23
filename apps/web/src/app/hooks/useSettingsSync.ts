import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAtom } from 'jotai';
import type {
  SyncedSettings as CoreSyncedSettings,
  WizardClient as MatrixClient,
} from '@wizardchat/core';
import {
  messageLayoutAtom,
  languageAtom,
  preferencesAtom,
  DEFAULT_PREFERENCES,
} from '@/app/store/atoms';
import { useSyncReady } from '@/app/hooks/useSync';
import i18n from '@/i18n';
import { isSupportedLanguage } from '@/i18n/languages';
import {
  SYNCED_PREFERENCE_KEYS,
  type SyncedPreferences,
  type SyncedSettings,
  fromCoreSettings,
  pickSyncedPreferences,
} from '@/client/settingsSync';

const PUSH_DEBOUNCE_MS = 500;

type Key = keyof SyncedSettings;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

let pushPending: (() => Promise<void>) | null = null;

/** Saves a change still waiting for the debounce, so it counts under the current sync setting */
export async function flushSettings(): Promise<void> {
  await pushPending?.();
}

export function useSettingsSync(client: MatrixClient | null): void {
  const [messageLayout, setMessageLayout] = useAtom(messageLayoutAtom);
  const [language, setLanguage] = useAtom(languageAtom);
  const [preferences, setPreferences] = useAtom(preferencesAtom);
  const syncReady = useSyncReady();
  const [remoteKnown, setRemoteKnown] = useState(false);
  const remoteRef = useRef<Partial<SyncedSettings>>({});
  const localRef = useRef<Partial<SyncedSettings> | null>(null);
  const appliedRef = useRef<Partial<SyncedSettings>>({});
  const unsavedRef = useRef(new Set<Key>());

  const applyRemote = useCallback(
    (settings: Partial<SyncedSettings>) => {
      Object.assign(appliedRef.current, settings);
      if (settings.messageLayout) setMessageLayout(settings.messageLayout);
      if (settings.language && isSupportedLanguage(settings.language)) {
        setLanguage(settings.language);
        if (i18n.language !== settings.language) i18n.changeLanguage(settings.language);
      }
      const remotePreferences = pickSyncedPreferences(settings);
      if (Object.keys(remotePreferences).length > 0) {
        setPreferences((prev) => ({ ...prev, ...remotePreferences }));
      }
    },
    [setMessageLayout, setLanguage, setPreferences]
  );

  // Pull: server -> local, live via account data
  useEffect(() => {
    setRemoteKnown(false);
    remoteRef.current = {};
    if (!client || !syncReady) return;
    let first = true;
    const subscription = client.watchSyncedSettings((synced) => {
      const settings = fromCoreSettings(synced);
      const previous = remoteRef.current;
      remoteRef.current = settings;
      if (first) unsavedRef.current.clear();
      const changed = Object.fromEntries(
        Object.entries(settings).filter(
          ([key, value]) =>
            first || (!same(value, previous[key as Key]) && !unsavedRef.current.has(key as Key))
        )
      ) as Partial<SyncedSettings>;
      first = false;
      if (Object.keys(changed).length > 0) {
        applyRemote(changed);
      }
      setRemoteKnown(true);
    });
    return () => subscription.cancel();
  }, [client, syncReady, applyRemote]);

  const syncedJson = JSON.stringify(
    Object.fromEntries(
      SYNCED_PREFERENCE_KEYS.map((key) => [key, preferences[key] ?? DEFAULT_PREFERENCES[key]])
    )
  );
  const syncedPreferences = useMemo(
    () => JSON.parse(syncedJson) as SyncedPreferences,
    [syncedJson]
  );

  useEffect(() => {
    const next: SyncedSettings = { messageLayout, language, ...syncedPreferences };
    const previous = localRef.current;
    localRef.current = next;
    if (!previous) return;
    for (const key of Object.keys(next) as Key[]) {
      if (same(next[key], previous[key])) continue;
      const fromRemote = key in appliedRef.current && same(next[key], appliedRef.current[key]);
      delete appliedRef.current[key];
      if (!fromRemote) unsavedRef.current.add(key);
    }
  }, [messageLayout, language, syncedPreferences]);

  useEffect(() => {
    if (!client || !syncReady || !remoteKnown) return;
    const push = async () => {
      clearTimeout(timer);
      if (pushPending === push) pushPending = null;
      const next: SyncedSettings = { messageLayout, language, ...syncedPreferences };
      const current = remoteRef.current;
      const keys = (Object.keys(next) as Key[]).filter(
        (key) => unsavedRef.current.has(key) || !same(next[key], current[key])
      );
      unsavedRef.current.clear();
      if (keys.length === 0) return;
      const changed = Object.fromEntries(keys.map((key) => [key, next[key]])) as CoreSyncedSettings;
      try {
        await client.updateSyncedSettings(changed);
        Object.assign(remoteRef.current, changed);
      } catch {
        // Non-fatal - the local value stays applied and the next change retries
      }
    };
    const timer = setTimeout(() => void push(), PUSH_DEBOUNCE_MS);
    pushPending = push;
    return () => {
      clearTimeout(timer);
      if (pushPending === push) pushPending = null;
    };
  }, [client, syncReady, remoteKnown, messageLayout, language, syncedPreferences]);
}
