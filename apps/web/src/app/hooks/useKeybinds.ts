import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { DEFAULT_KEYBINDS, globalKeyStatusAtom, keybindsAtom } from '@/app/store/atoms';
import { globalKeysGrantedAtom, systemShortcutsAtom } from '@/app/store/atoms/call';
import {
  keybindCapture,
  matchesComboDown,
  matchesMouseDown,
  parseCombo,
} from '@/app/features/keyboardShortcuts/keyCombo';
import { useEffect, useCallback, useRef } from 'react';

const ACTIONS = ['toggleMute', 'toggleDeafen', 'toggleScreenShare', 'toggleCamera'] as const;
type Action = (typeof ACTIONS)[number];

const SYSTEM_SHORTCUTS = [...ACTIONS, 'pushToTalk'] as const;

const isAction = (id: string): id is Action => (ACTIONS as readonly string[]).includes(id);
const capturingKeybind = (target: EventTarget | null) =>
  !!(target as Element | null)?.classList?.contains('keybind-input');

export function useVoiceKeybinds(
  isInVoiceCall: boolean,
  handlers: {
    toggleMute: () => void;
    toggleDeafen: () => void;
    toggleScreenShare: () => void;
    toggleCamera: () => void;
  }
) {
  const [keybinds] = useAtom(keybindsAtom);
  useSystemShortcuts(isInVoiceCall);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const global = useRef(new Set<Action>());
  const setStatus = useSetAtom(globalKeyStatusAtom);
  const granted = useAtomValue(globalKeysGrantedAtom);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (!isInVoiceCall) return;
      if (capturingKeybind(e.target)) return;
      if (e.repeat) return;
      const action = ACTIONS.find((a) =>
        matchesComboDown(e, parseCombo(keybinds[a] ?? DEFAULT_KEYBINDS[a] ?? ''))
      );
      if (!action) return;
      e.preventDefault();
      if (!global.current.has(action)) handlersRef.current[action]();
    },
    [isInVoiceCall, keybinds]
  );

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  useEffect(() => {
    if (!isInVoiceCall) return;
    const combos = ACTIONS.map((a) => parseCombo(keybinds[a] ?? DEFAULT_KEYBINDS[a] ?? ''));
    const pressed = new Set<number>();
    const swallowed = new Set<number>();
    const onMouseDown = (e: MouseEvent) => {
      if (keybindCapture.active) return;
      const index = combos.findIndex((combo) => matchesMouseDown(e, combo));
      const action = ACTIONS[index];
      if (!action) return;
      e.preventDefault();
      pressed.add(e.button);
      if (!global.current.has(action)) handlersRef.current[action]();
    };
    const onMouseUp = (e: MouseEvent) => {
      if (!pressed.delete(e.button)) return;
      e.preventDefault();
      swallowed.add(e.button);
    };
    const onAuxClick = (e: MouseEvent) => {
      if (swallowed.delete(e.button)) e.preventDefault();
    };
    window.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('mouseup', onMouseUp, true);
    window.addEventListener('auxclick', onAuxClick, true);
    return () => {
      window.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('mouseup', onMouseUp, true);
      window.removeEventListener('auxclick', onAuxClick, true);
    };
  }, [isInVoiceCall, keybinds]);

  const { toggleMute, toggleDeafen } = keybinds;
  const toggleScreenShare = keybinds.toggleScreenShare ?? DEFAULT_KEYBINDS.toggleScreenShare ?? '';
  const toggleCamera = keybinds.toggleCamera ?? DEFAULT_KEYBINDS.toggleCamera ?? '';
  useEffect(() => {
    const desktop = window.desktopAPI;
    if (!isInVoiceCall || !desktop?.setGlobalKey || !desktop.onGlobalKey) return;
    const codes: Record<Action, string> = {
      toggleMute,
      toggleDeafen,
      toggleScreenShare,
      toggleCamera,
    };
    const active = global.current;
    let cancelled = false;
    const stop = desktop.onGlobalKey((id, down) => {
      if (down && isAction(id) && !keybindCapture.active) handlersRef.current[id]();
    });
    for (const action of ACTIONS) {
      void desktop.setGlobalKey(action, codes[action] || null).then((status) => {
        if (cancelled || !codes[action]) return;
        if (status === 'active' || status === 'taken') active.add(action);
        setStatus((prev) => ({ ...prev, [action]: status }));
      });
    }
    return () => {
      cancelled = true;
      stop();
      for (const action of ACTIONS) {
        active.delete(action);
        void desktop.setGlobalKey?.(action, null);
      }
      setStatus((prev) => {
        const next = { ...prev };
        for (const action of ACTIONS) delete next[action];
        return next;
      });
    };
  }, [
    isInVoiceCall,
    toggleMute,
    toggleDeafen,
    toggleScreenShare,
    toggleCamera,
    setStatus,
    granted,
  ]);
}

export function useGlobalKeysPermissionWatch() {
  const waiting = Object.values(useAtomValue(globalKeyStatusAtom)).includes('no-permission');
  const setGranted = useSetAtom(globalKeysGrantedAtom);
  useEffect(() => {
    const check = window.desktopAPI?.getPushToTalkPermission;
    if (!waiting || !check) return;
    const timer = setInterval(() => {
      void check().then((ok) => {
        if (ok) setGranted((n) => n + 1);
      });
    }, 2000);
    return () => clearInterval(timer);
  }, [waiting, setGranted]);
}

export function useSystemShortcuts(enabled: boolean) {
  const keybinds = useAtomValue(keybindsAtom);
  const setShortcuts = useSetAtom(systemShortcutsAtom);
  const codes = JSON.stringify(
    Object.fromEntries(
      SYSTEM_SHORTCUTS.map((id) => [id, keybinds[id] ?? DEFAULT_KEYBINDS[id] ?? ''])
    )
  );

  useEffect(() => {
    const desktop = window.desktopAPI;
    if (!enabled || !desktop?.systemShortcuts) return;
    let cancelled = false;
    desktop
      .systemShortcuts(JSON.parse(codes) as Record<string, string>)
      .then((shortcuts) => {
        if (!cancelled) setShortcuts(shortcuts);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [enabled, codes, setShortcuts]);

  useEffect(() => {
    const desktop = window.desktopAPI;
    if (!enabled || !desktop?.onSystemShortcuts) return;
    return desktop.onSystemShortcuts(setShortcuts);
  }, [enabled, setShortcuts]);
}
