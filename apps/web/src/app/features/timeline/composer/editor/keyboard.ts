import type { KeyboardEvent } from 'react';
import { Editor, Transforms, Element } from 'slate';
import { ReactEditor } from 'slate-react';
import type { CustomEditor, CustomElement, HeadingLevel, ListType } from './types';
import { shortcutKey } from '@/app/features/keyboardShortcuts/keyEvents';
import { IS_MAC } from '@/app/util/platform';

export function isMod(e: KeyboardEvent): boolean {
  return IS_MAC ? e.metaKey : e.ctrlKey;
}

function moveByLine(editor: CustomEditor, e: KeyboardEvent, reverse: boolean): boolean {
  e.preventDefault();
  const options: Parameters<typeof Transforms.move>[1] = { unit: 'line', reverse };
  if (e.shiftKey) options.edge = 'focus';
  Transforms.move(editor, options);
  return true;
}

function blockIsRtl(editor: CustomEditor): boolean {
  const focus = editor.selection?.focus;
  if (!focus) return false;
  const block = Editor.above(editor, {
    at: focus,
    match: (n) => Element.isElement(n) && Editor.isBlock(editor, n),
  });
  try {
    const node = block
      ? ReactEditor.toDOMNode(editor, block[0])
      : ReactEditor.toDOMNode(editor, editor);
    return getComputedStyle(node).direction === 'rtl';
  } catch {
    return false;
  }
}

function isBackwardArrow(editor: CustomEditor, key: string): boolean {
  return (key === 'ArrowLeft') !== blockIsRtl(editor);
}

function moveToDocumentEdge(editor: CustomEditor, e: KeyboardEvent, start: boolean): boolean {
  e.preventDefault();
  const current = editor.selection;
  const fixed = current?.anchor ?? Editor.start(editor, []);
  const target = start ? Editor.start(editor, []) : Editor.end(editor, []);
  Transforms.select(editor, { anchor: fixed, focus: target });
  return true;
}

export function handleEditorKeyDown(e: KeyboardEvent, editor: CustomEditor): boolean {
  if (isMod(e) && shortcutKey(e) === 'a') {
    e.preventDefault();
    Transforms.select(editor, []);
    return true;
  }

  if (e.key === 'Home' || e.key === 'End') {
    const toDocumentEdge = IS_MAC ? isMod(e) : e.ctrlKey;
    if (toDocumentEdge) return moveToDocumentEdge(editor, e, e.key === 'Home');
    return moveByLine(editor, e, e.key === 'Home');
  }

  if (IS_MAC && isMod(e) && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    return moveByLine(editor, e, isBackwardArrow(editor, e.key));
  }

  const isArrow = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
  if (isArrow && e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    Transforms.move(editor, {
      unit: 'character',
      reverse: isBackwardArrow(editor, e.key),
      edge: 'focus',
    });
    return true;
  }

  const isUpDown = e.key === 'ArrowUp' || e.key === 'ArrowDown';
  if (isUpDown && e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    const { selection } = editor;
    if (selection) {
      const blockEntry = Editor.above(editor, {
        at: selection.focus,
        match: (n) => Element.isElement(n) && Editor.isBlock(editor, n),
      });
      const blockPath = blockEntry ? blockEntry[1] : [];
      const target =
        e.key === 'ArrowUp'
          ? (Editor.before(editor, Editor.start(editor, blockPath), { unit: 'line' }) ??
            Editor.start(editor, []))
          : (Editor.after(editor, Editor.end(editor, blockPath), { unit: 'line' }) ??
            Editor.end(editor, []));
      Transforms.select(editor, { anchor: selection.anchor, focus: target });
    }
    return true;
  }

  if (isArrow && e.shiftKey && (e.altKey || (!IS_MAC && e.ctrlKey))) {
    e.preventDefault();
    Transforms.move(editor, {
      unit: 'word',
      reverse: isBackwardArrow(editor, e.key),
      edge: 'focus',
    });
    return true;
  }

  if (!isMod(e)) return false;

  switch (shortcutKey(e)) {
    case 'b':
      toggleMark(editor, 'bold');
      return true;
    case 'i':
      toggleMark(editor, 'italic');
      return true;
    case 's':
      if (e.shiftKey) {
        toggleMark(editor, 'strikethrough');
        return true;
      }
      return false;
    case 'e':
      toggleMark(editor, 'code');
      return true;
    default:
      return false;
  }
}

export type MarkKey = 'bold' | 'italic' | 'strikethrough' | 'code';

export function isMarkActive(editor: CustomEditor, mark: MarkKey): boolean {
  const marks = Editor.marks(editor);
  return marks ? marks[mark] === true : false;
}

export function toggleMark(editor: CustomEditor, mark: MarkKey): void {
  if (isMarkActive(editor, mark)) {
    Editor.removeMark(editor, mark);
  } else {
    Editor.addMark(editor, mark, true);
  }
}

export type BlockType = 'paragraph' | 'block-quote' | 'code-block';

export function isBlockActive(editor: CustomEditor, blockType: BlockType): boolean {
  const [match] = Editor.nodes(editor, {
    match: (n) => Element.isElement(n) && n.type === blockType,
  });
  return !!match;
}

const isBlockNode = (editor: CustomEditor) => (n: unknown) =>
  Element.isElement(n) && Editor.isBlock(editor, n);

function setBlock(editor: CustomEditor, props: Partial<CustomElement>): void {
  Transforms.unsetNodes(editor, ['level', 'listType'], { match: isBlockNode(editor) });
  Transforms.setNodes<CustomElement>(editor, props, { match: isBlockNode(editor) });
}

export function toggleBlock(editor: CustomEditor, blockType: BlockType): void {
  setBlock(editor, { type: isBlockActive(editor, blockType) ? 'paragraph' : blockType });
}

export function isListActive(editor: CustomEditor, listType: ListType): boolean {
  const [match] = Editor.nodes(editor, {
    match: (n) => Element.isElement(n) && n.type === 'list-item' && n.listType === listType,
  });
  return !!match;
}

export function toggleList(editor: CustomEditor, listType: ListType): void {
  setBlock(
    editor,
    isListActive(editor, listType) ? { type: 'paragraph' } : { type: 'list-item', listType }
  );
}

export function isHeadingActive(editor: CustomEditor): boolean {
  const [match] = Editor.nodes(editor, {
    match: (n) => Element.isElement(n) && n.type === 'heading',
  });
  return !!match;
}

export function toggleHeading(editor: CustomEditor, level: HeadingLevel = 1): void {
  setBlock(editor, isHeadingActive(editor) ? { type: 'paragraph' } : { type: 'heading', level });
}
