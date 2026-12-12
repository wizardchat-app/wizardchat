import { useCallback, type KeyboardEvent, type ClipboardEvent } from 'react';
import {
  Slate,
  Editable,
  ReactEditor,
  type RenderElementProps,
  type RenderLeafProps,
} from 'slate-react';
import {
  Editor,
  Element as SlateElement,
  Node,
  Text,
  Transforms,
  type Descendant,
  type NodeEntry,
} from 'slate';
import type { WizardClient as MatrixClient } from '@wizardchat/core';
import type { CustomEditor } from './types';
import { Element, Leaf, MatrixClientContext } from './Elements';
import { handleEditorKeyDown } from './keyboard';
import { URL_RE } from '@/util/markdownToHtml';
import { isFenceLineParagraph } from './toMarkdown';

const COMPOSER_URL_RE = new RegExp(URL_RE.source.replace('<>', '<>`'), 'g');
const INLINE_CODE_RE = /(`+)[^`]+?\1/g;

function insideTypedFence(editor: CustomEditor, block: number): boolean {
  let open = false;
  for (const node of editor.children.slice(0, block + 1)) {
    if (SlateElement.isElement(node) && isFenceLineParagraph(node)) {
      if (node === editor.children[block]) return true;
      open = !open;
    }
  }
  return open;
}

export interface RichComposerProps {
  editor: CustomEditor;
  value: Descendant[];
  onChange: (value: Descendant[]) => void;
  onSend: () => void;
  onEscape?: () => void;
  onSelectionChange?: () => void;
  onPaste?: (e: ClipboardEvent<HTMLDivElement>) => void;
  placeholder?: string;
  className?: string;
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void;
  autoFocus?: boolean;
  readOnly?: boolean;
  client?: MatrixClient | null;
  ariaLabel?: string;
  autocompleteListId?: string;
  autocompleteOpen?: boolean;
  autocompleteActiveId?: string;
}

const renderElement = (props: RenderElementProps) => <Element {...props} />;
const renderLeaf = (props: RenderLeafProps) => <Leaf {...props} />;

export function RichComposer({
  editor,
  value,
  onChange,
  onSend,
  onEscape,
  onSelectionChange,
  onPaste,
  placeholder,
  className,
  onKeyDown: externalKeyDown,
  autoFocus,
  readOnly,
  client,
  ariaLabel,
  autocompleteListId,
  autocompleteOpen,
  autocompleteActiveId,
}: RichComposerProps) {
  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (externalKeyDown) {
        externalKeyDown(e);
        if (e.defaultPrevented) return;
      }

      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        onSend();
        return;
      }

      if (e.key === 'Escape') {
        onEscape?.();
        return;
      }

      if (handleEditorKeyDown(e, editor)) {
        e.preventDefault();
      }
    },
    [editor, onSend, onEscape, externalKeyDown]
  );

  const decorate = useCallback(
    ([node, path]: NodeEntry) => {
      if (!Text.isText(node) || node.code) return [];
      const parent = Node.parent(editor, path);
      if (
        SlateElement.isElement(parent) &&
        (parent.type === 'code-block' || parent.type === 'link')
      )
        return [];
      if (insideTypedFence(editor, path[0])) return [];
      const code = Array.from(node.text.matchAll(INLINE_CODE_RE), (m) => [
        m.index,
        m.index + m[0].length,
      ]);
      return Array.from(node.text.matchAll(COMPOSER_URL_RE))
        .filter((m) => !code.some(([start, end]) => m.index < end && m.index + m[0].length > start))
        .map((m) => ({
          anchor: { path, offset: m.index },
          focus: { path, offset: m.index + m[0].length },
          url: true,
        }));
    },
    [editor]
  );

  const handleFocus = useCallback(() => {
    if (editor.selection) return;
    setTimeout(() => {
      if (editor.selection || !ReactEditor.isFocused(editor)) return;
      const domSelection = window.getSelection();
      const fromDom =
        domSelection &&
        ReactEditor.toSlateRange(editor, domSelection, { exactMatch: false, suppressThrow: true });
      Transforms.select(editor, fromDom ?? Editor.end(editor, []));
    });
  }, [editor]);

  const handleChange = useCallback(
    (newValue: Descendant[]) => {
      onChange(newValue);
      onSelectionChange?.();
    },
    [onChange, onSelectionChange]
  );

  return (
    <MatrixClientContext.Provider value={client ?? null}>
      <Slate editor={editor} initialValue={value} onValueChange={handleChange}>
        <Editable
          className={className}
          renderElement={renderElement}
          renderLeaf={renderLeaf}
          decorate={decorate}
          placeholder={placeholder}
          onKeyDown={handleKeyDown}
          onSelect={onSelectionChange}
          onFocus={handleFocus}
          onPaste={onPaste}
          autoFocus={autoFocus}
          readOnly={readOnly}
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          aria-label={ariaLabel}
          role={autocompleteListId ? 'combobox' : 'textbox'}
          aria-autocomplete={autocompleteListId ? 'list' : undefined}
          aria-expanded={autocompleteListId ? autocompleteOpen : undefined}
          aria-controls={autocompleteListId}
          aria-activedescendant={
            autocompleteListId && autocompleteActiveId ? autocompleteActiveId : undefined
          }
        />
      </Slate>
    </MatrixClientContext.Provider>
  );
}
