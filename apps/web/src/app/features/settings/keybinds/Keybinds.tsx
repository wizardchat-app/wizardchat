import { useEffect, useState } from 'react';
import { useAtom, useAtomValue } from 'jotai';
import { useTranslation } from 'react-i18next';
import { ArrowCounterClockwiseIcon, PencilSimpleIcon, XIcon } from '@phosphor-icons/react';
import {
  DEFAULT_KEYBINDS,
  globalKeyStatusAtom,
  keybindsAtom,
  pushToTalkEnabledAtom,
  systemShortcutsAtom,
} from '@/app/store/atoms';
import { useSystemShortcuts } from '@/app/hooks/useKeybinds';
import { Tooltip } from '@/app/components/Tooltip';
import { KeyCaps } from '@/app/components/KeyCaps';
import { Button } from '@/app/components/Button';
import {
  SHORTCUT_GROUPS,
  type EditableShortcutItem,
  type KeybindAction,
} from '@/app/features/keyboardShortcuts/shortcuts';
import {
  comboKeys,
  heldModifierKeys,
  isMouseCode,
  keybindCapture,
  modifierOfCode,
  mouseCode,
  parseCombo,
  parseSystemTrigger,
  serializeCombo,
  type Modifier,
} from '@/app/features/keyboardShortcuts/keyCombo';
import * as css from '../Settings.css';

function swallowClickOf(button: number) {
  const swallow = (e: MouseEvent) => {
    if (e.button !== button) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'auxclick') window.removeEventListener('auxclick', swallow, true);
    else window.removeEventListener('mouseup', swallow, true);
  };
  window.addEventListener('mouseup', swallow, true);
  window.addEventListener('auxclick', swallow, true);
  setTimeout(() => {
    window.removeEventListener('mouseup', swallow, true);
    window.removeEventListener('auxclick', swallow, true);
  }, 5000);
}

export function Keybinds() {
  const { t } = useTranslation();
  const [keybinds, setKeybinds] = useAtom(keybindsAtom);
  const [listening, setListening] = useState<KeybindAction | null>(null);
  const [heldPreview, setHeldPreview] = useState<string[]>([]);
  const isPushToTalk = useAtomValue(pushToTalkEnabledAtom);
  const globalStatus = useAtomValue(globalKeyStatusAtom);
  const systemShortcuts = useAtomValue(systemShortcutsAtom);
  useSystemShortcuts(true);

  const startListening = (action: KeybindAction) => {
    setHeldPreview([]);
    setListening(action);
  };

  useEffect(() => {
    if (!listening) return;
    keybindCapture.active = true;
    const save = (modifiers: Modifier[], code: string) => {
      setKeybinds((prev) => ({ ...prev, [listening]: serializeCombo({ modifiers, code }) }));
      setHeldPreview([]);
      setListening(null);
    };
    const held = (e: KeyboardEvent | MouseEvent, except: Modifier | null): Modifier[] =>
      (
        [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Meta'].filter(
          Boolean
        ) as Modifier[]
      ).filter((m) => m !== except);

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      const modifier = modifierOfCode(e.code);
      if (e.code === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
        setHeldPreview([]);
        setListening(null);
        return;
      }
      if (modifier) {
        setHeldPreview(heldModifierKeys(e));
        return;
      }
      save(held(e, null), e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      const modifier = modifierOfCode(e.code);
      if (modifier) save(held(e, modifier), e.code);
    };
    const onMouseDown = (e: MouseEvent) => {
      const code = mouseCode(e.button);
      if (!code) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      swallowClickOf(e.button);
      save(held(e, null), code);
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('mousedown', onMouseDown, true);
    return () => {
      keybindCapture.active = false;
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('mousedown', onMouseDown, true);
    };
  }, [listening, setKeybinds]);

  const setBind = (action: KeybindAction, value: string) => {
    setKeybinds((prev) => ({ ...prev, [action]: value }));
  };

  const bindingOf = (action: KeybindAction) => keybinds[action] ?? DEFAULT_KEYBINDS[action] ?? '';
  const editable = SHORTCUT_GROUPS.flatMap((group) => group.items).filter(
    (item): item is EditableShortcutItem =>
      !!item.editable && (item.id !== 'pushToTalk' || isPushToTalk)
  );
  const sharedWith = (action: KeybindAction) => {
    const binding = bindingOf(action);
    return binding
      ? editable.find((other) => other.id !== action && bindingOf(other.id) === binding)
      : undefined;
  };

  return (
    <div>
      <h2 className={css.panelTitle}>{t('settings.keybinds.title')}</h2>

      {SHORTCUT_GROUPS.map((group) => (
        <div key={group.id} className={css.section}>
          <h3 className={css.sectionTitle}>{t(group.labelKey)}</h3>
          {listening && group.items.some((item) => item.editable && item.id === listening) && (
            <p className={css.keybindHint}>
              <KeyCaps keys={['Esc']} size="sm" />
              {t('settings.keybinds.escToCancel')}
            </p>
          )}
          {group.items.map((item) => {
            if (!item.editable) {
              return (
                <div key={item.id} className={css.settingRow}>
                  <span className={css.settingLabel}>{t(item.labelKey)}</span>
                  {Array.isArray(item.keys) ? (
                    <span className={css.kbdStack}>
                      {item.keys.map((keys) => (
                        <KeyCaps key={keys} keys={keys} />
                      ))}
                    </span>
                  ) : (
                    <KeyCaps keys={item.keys} />
                  )}
                </div>
              );
            }

            if (item.id === 'pushToTalk' && !isPushToTalk) return null;
            const current = bindingOf(item.id);
            const combo = parseCombo(current);
            const shared = sharedWith(item.id);
            const fallback = DEFAULT_KEYBINDS[item.id];
            const isListening = listening === item.id;
            const systemTrigger = systemShortcuts?.[item.id];
            let content: React.ReactNode;
            if (isListening) {
              content =
                heldPreview.length > 0 ? (
                  <KeyCaps keys={heldPreview} />
                ) : (
                  <span className={css.keybindPlaceholder}>{t('settings.keybinds.pressAKey')}</span>
                );
            } else if (systemTrigger) {
              const systemCombo = parseSystemTrigger(systemTrigger);
              content = (
                <KeyCaps
                  keys={
                    systemCombo ? comboKeys(systemCombo) : [systemTrigger.replace(/^press\s+/i, '')]
                  }
                />
              );
            } else {
              content = combo ? (
                <KeyCaps keys={comboKeys(combo)} />
              ) : (
                <span className={css.keybindPlaceholder}>{t('settings.keybinds.clickToSet')}</span>
              );
            }
            return (
              <div key={item.id} className={css.settingRow}>
                <div className={css.settingInfo}>
                  <span className={css.settingLabel}>{t(item.labelKey)}</span>
                  {globalStatus[item.id] === 'taken' && (
                    <span className={css.settingNote}>
                      {t('settings.keybinds.takenByOtherApp')}
                    </span>
                  )}
                  {globalStatus[item.id] === 'no-permission' && (
                    <span className={css.settingNote}>
                      {t('settings.keybinds.needsPermission')}{' '}
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void window.desktopAPI?.requestPushToTalkPermission?.()}
                      >
                        {t('settings.voiceVideo.pushToTalkGrant')}
                      </Button>
                    </span>
                  )}
                  {globalStatus[item.id] === 'unsupported' && combo && isMouseCode(combo.code) && (
                    <span className={css.settingNote}>
                      {t('settings.keybinds.mouseOnlyFocused')}
                    </span>
                  )}
                  {globalStatus[item.id] === 'unsupported' && combo && !isMouseCode(combo.code) && (
                    <span className={css.settingNote}>{t('settings.keybinds.keyOnlyFocused')}</span>
                  )}
                  {shared && (
                    <span className={css.settingNote}>
                      {t('settings.keybinds.alsoUsedFor', { name: t(shared.labelKey) })}
                    </span>
                  )}
                </div>
                <div className={css.flexRow}>
                  {fallback && current !== fallback && (
                    <Tooltip content={t('settings.keybinds.resetDefault')}>
                      <button
                        type="button"
                        className={css.clearBtn}
                        onClick={() => setBind(item.id, fallback)}
                        aria-label={t('settings.keybinds.resetDefault')}
                      >
                        <ArrowCounterClockwiseIcon size={16} />
                      </button>
                    </Tooltip>
                  )}
                  {current && (
                    <Tooltip content={t('common.clear')}>
                      <button
                        type="button"
                        className={css.clearBtn}
                        onClick={() => setBind(item.id, '')}
                        aria-label={t('common.clear')}
                      >
                        <XIcon size={16} />
                      </button>
                    </Tooltip>
                  )}
                  <button
                    type="button"
                    className={[
                      'keybind-input',
                      isListening ? css.keybindEditListening : css.keybindEdit,
                    ].join(' ')}
                    onClick={() => startListening(item.id)}
                    aria-label={t('settings.keybinds.changeShortcut', { name: t(item.labelKey) })}
                  >
                    <PencilSimpleIcon size={12} className={css.keybindEditIcon} />
                    {content}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
