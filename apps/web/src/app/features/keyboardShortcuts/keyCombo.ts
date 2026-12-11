import i18n from '@/i18n';
import { IS_MAC } from '@/app/util/platform';

export type Modifier = 'Ctrl' | 'Alt' | 'Shift' | 'Meta';

export interface KeyCombo {
  modifiers: Modifier[];
  code: string;
}

const MODIFIERS: Modifier[] = ['Ctrl', 'Alt', 'Shift', 'Meta'];

const MODIFIER_CODES: Record<string, Modifier> = {
  ControlLeft: 'Ctrl',
  ControlRight: 'Ctrl',
  AltLeft: 'Alt',
  AltRight: 'Alt',
  ShiftLeft: 'Shift',
  ShiftRight: 'Shift',
  MetaLeft: 'Meta',
  MetaRight: 'Meta',
};

export function modifierOfCode(code: string): Modifier | null {
  return MODIFIER_CODES[code] ?? null;
}

const MOUSE_BUTTONS: Record<number, string> = { 1: 'Mouse3', 3: 'Mouse4', 4: 'Mouse5' };

export function mouseCode(button: number): string | null {
  return MOUSE_BUTTONS[button] ?? null;
}

export function isMouseCode(code: string): boolean {
  return Object.values(MOUSE_BUTTONS).includes(code);
}

export function parseCombo(value: string | undefined | null): KeyCombo | null {
  if (!value) return null;
  const parts = value.split('+');
  const code = parts[parts.length - 1];
  if (!code) return null;
  const modifiers = parts
    .slice(0, -1)
    .filter((part): part is Modifier => (MODIFIERS as string[]).includes(part));
  return { modifiers, code };
}

const SYSTEM_MODIFIERS: Record<string, Modifier> = {
  control: 'Ctrl',
  ctrl: 'Ctrl',
  primary: 'Ctrl',
  shift: 'Shift',
  alt: 'Alt',
  mod1: 'Alt',
  super: 'Meta',
  logo: 'Meta',
  meta: 'Meta',
  mod4: 'Meta',
};

const SYSTEM_KEYS: Record<string, string> = {
  space: 'Space',
  return: 'Enter',
  enter: 'Enter',
  escape: 'Escape',
  tab: 'Tab',
  backspace: 'Backspace',
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  home: 'Home',
  end: 'End',
  page_up: 'PageUp',
  page_down: 'PageDown',
  insert: 'Insert',
  delete: 'Delete',
  kp_add: 'NumpadAdd',
  kp_subtract: 'NumpadSubtract',
  kp_multiply: 'NumpadMultiply',
  kp_divide: 'NumpadDivide',
  kp_decimal: 'NumpadDecimal',
  kp_equal: 'NumpadEqual',
  kp_enter: 'NumpadEnter',
  grave: 'Backquote',
  minus: 'Minus',
  equal: 'Equal',
  bracketleft: 'BracketLeft',
  bracketright: 'BracketRight',
  backslash: 'Backslash',
  semicolon: 'Semicolon',
  apostrophe: 'Quote',
  comma: 'Comma',
  period: 'Period',
  slash: 'Slash',
};

export function parseSystemTrigger(trigger: string): KeyCombo | null {
  const text = trigger.trim().replace(/^press\s+/i, '');
  const tagged = [...text.matchAll(/<([^>]+)>/g)].map((match) => match[1] ?? '');
  const parts = tagged.length > 0 ? [...tagged, text.replace(/<[^>]+>/g, '')] : text.split('+');
  const key = parts.pop()?.trim();
  if (!key) return null;
  const modifiers: Modifier[] = [];
  for (const part of parts) {
    const modifier = SYSTEM_MODIFIERS[part.trim().toLowerCase()];
    if (!modifier) return null;
    if (!modifiers.includes(modifier)) modifiers.push(modifier);
  }
  const lower = key.toLowerCase();
  let code: string | undefined;
  if (/^[a-z]$/.test(lower)) code = `Key${lower.toUpperCase()}`;
  else if (/^[0-9]$/.test(lower)) code = `Digit${lower}`;
  else if (/^f([1-9]|1[0-9]|2[0-4])$/.test(lower)) code = lower.toUpperCase();
  else if (/^kp_[0-9]$/.test(lower)) code = `Numpad${lower.slice(3)}`;
  else code = SYSTEM_KEYS[lower];
  return code ? { modifiers, code } : null;
}

export function serializeCombo(combo: KeyCombo): string {
  const modifiers = MODIFIERS.filter((m) => combo.modifiers.includes(m));
  return [...modifiers, combo.code].join('+');
}

function heldModifiers(e: KeyboardEvent | MouseEvent): Modifier[] {
  const held: Modifier[] = [];
  if (e.ctrlKey) held.push('Ctrl');
  if (e.altKey) held.push('Alt');
  if (e.shiftKey) held.push('Shift');
  if (e.metaKey) held.push('Meta');
  return held;
}

function holdsExactly(e: KeyboardEvent | MouseEvent, combo: KeyCombo): boolean {
  const own = modifierOfCode(combo.code);
  const held = heldModifiers(e).filter((m) => m !== own);
  return held.length === combo.modifiers.length && combo.modifiers.every((m) => held.includes(m));
}

export function matchesComboDown(e: KeyboardEvent, combo: KeyCombo | null): boolean {
  return !!combo && e.code === combo.code && holdsExactly(e, combo);
}

export function matchesMouseDown(e: MouseEvent, combo: KeyCombo | null): boolean {
  return !!combo && mouseCode(e.button) === combo.code && holdsExactly(e, combo);
}

export function isComboMouseUp(e: MouseEvent, combo: KeyCombo | null): boolean {
  return !!combo && mouseCode(e.button) === combo.code;
}

export function isComboKeyUp(e: KeyboardEvent, combo: KeyCombo | null): boolean {
  if (!combo) return false;
  if (e.code === combo.code) return true;
  const modifier = modifierOfCode(e.code);
  return !!modifier && combo.modifiers.includes(modifier);
}

const MODIFIER_LABELS: Record<Modifier, string> = IS_MAC
  ? { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Meta: '⌘' }
  : { Ctrl: 'Ctrl', Alt: 'Alt', Shift: 'Shift', Meta: 'Win' };

const NAMED_KEYS: Record<string, string> = {
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Escape: 'Esc',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
};

export function formatKeyCode(code: string): string {
  const modifier = modifierOfCode(code);
  if (modifier) {
    const side = code.endsWith('Right') ? ' Right' : '';
    return `${MODIFIER_LABELS[modifier]}${side}`;
  }
  if (isMouseCode(code)) return i18n.t('settings.keybinds.mouseButton', { n: code.slice(5) });
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return NAMED_KEYS[code] ?? code;
}

export function comboKeys(combo: KeyCombo): string[] {
  const modifiers = MODIFIERS.filter((m) => combo.modifiers.includes(m)).map(
    (m) => MODIFIER_LABELS[m]
  );
  return [...modifiers, formatKeyCode(combo.code)];
}

export function heldModifierKeys(e: KeyboardEvent | MouseEvent): string[] {
  return heldModifiers(e).map((m) => MODIFIER_LABELS[m]);
}

export const keybindCapture = { active: false };
