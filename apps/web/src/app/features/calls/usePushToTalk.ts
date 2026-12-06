import { useEffect, useRef } from 'react';
import { useAtomValue, useSetAtom } from 'jotai';
import { keybindsAtom } from '@/app/store/atoms';
import {
  callUiAtom,
  globalKeyStatusAtom,
  globalKeysGrantedAtom,
  pushToTalkHeldAtom,
  pushToTalkModeAtom,
} from '@/app/store/atoms/call';
import {
  isComboKeyUp,
  isComboMouseUp,
  keybindCapture,
  matchesComboDown,
  matchesMouseDown,
  parseCombo,
} from '@/app/features/keyboardShortcuts/keyCombo';

const RELEASE_DELAY_MS = 120;

export function usePushToTalk(setTransmitting: ((on: boolean) => unknown) | null): void {
  const mode = useAtomValue(pushToTalkModeAtom);
  const keyCode = useAtomValue(keybindsAtom).pushToTalk ?? '';
  const joined = useAtomValue(callUiAtom).phase === 'joined';
  const active = mode && !!setTransmitting && joined;
  const setHeld = useSetAtom(pushToTalkHeldAtom);
  const setStatus = useSetAtom(globalKeyStatusAtom);
  const granted = useAtomValue(globalKeysGrantedAtom);
  const releaseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!active || !setTransmitting) return;
    const send = (on: boolean) => void setTransmitting(on);
    let pressed = false;

    const press = () => {
      if (releaseTimer.current) clearTimeout(releaseTimer.current);
      releaseTimer.current = null;
      if (pressed) return;
      pressed = true;
      setHeld(true);
      send(true);
    };
    const release = (immediate = false) => {
      if (!pressed) return;
      pressed = false;
      setHeld(false);
      if (releaseTimer.current) clearTimeout(releaseTimer.current);
      if (immediate) {
        releaseTimer.current = null;
        send(false);
        return;
      }
      releaseTimer.current = setTimeout(() => {
        releaseTimer.current = null;
        send(false);
      }, RELEASE_DELAY_MS);
    };

    send(false);

    const desktop = window.desktopAPI;
    let cleanupGlobal: (() => void) | undefined;
    let useLocalKeys = true;
    if (desktop?.setGlobalKey && desktop.onGlobalKey) {
      cleanupGlobal = desktop.onGlobalKey((id, down) => {
        if (id !== 'pushToTalk') return;
        if (!down) release(true);
        else if (!keybindCapture.active) press();
      });
      void desktop.setGlobalKey('pushToTalk', keyCode).then((status) => {
        useLocalKeys = status !== 'active' && status !== 'taken';
        setStatus((prev) => ({ ...prev, pushToTalk: status }));
      });
    }

    const combo = parseCombo(keyCode);
    const onKeyDown = (e: KeyboardEvent) => {
      if (useLocalKeys && matchesComboDown(e, combo)) press();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (useLocalKeys && isComboKeyUp(e, combo)) release();
    };
    let mouseHeld = false;
    let swallowClick = false;
    const onMouseDown = (e: MouseEvent) => {
      if (keybindCapture.active || !matchesMouseDown(e, combo)) return;
      e.preventDefault();
      mouseHeld = true;
      if (useLocalKeys) press();
    };
    const onMouseUp = (e: MouseEvent) => {
      if (!mouseHeld || !isComboMouseUp(e, combo)) return;
      e.preventDefault();
      mouseHeld = false;
      swallowClick = true;
      if (useLocalKeys) release();
    };
    const onAuxClick = (e: MouseEvent) => {
      if (!swallowClick || !isComboMouseUp(e, combo)) return;
      e.preventDefault();
      swallowClick = false;
    };
    const onBlur = () => {
      if (!useLocalKeys) return;
      setTimeout(() => {
        if (!document.hasFocus()) release();
      }, 0);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('mouseup', onMouseUp, true);
    window.addEventListener('auxclick', onAuxClick, true);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('mouseup', onMouseUp, true);
      window.removeEventListener('auxclick', onAuxClick, true);
      cleanupGlobal?.();
      void desktop?.setGlobalKey?.('pushToTalk', null);
      setStatus(({ pushToTalk: _, ...rest }) => rest);
      if (releaseTimer.current) clearTimeout(releaseTimer.current);
      releaseTimer.current = null;
      setHeld(false);
    };
  }, [active, setTransmitting, keyCode, setHeld, setStatus, granted]);
}
