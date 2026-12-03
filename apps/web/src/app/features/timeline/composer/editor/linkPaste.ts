import { Editor, Element, Range, Text, Transforms } from 'slate';
import type { CustomEditor } from './types';

const PASTED_URL_RE = /^https?:\/\/[^\s<>"()]+$/i;

export function pastedLinkUrl(text: string): string | null {
  const trimmed = text.trim();
  return PASTED_URL_RE.test(trimmed) ? trimmed : null;
}

export function markdownLink(label: string, url: string): string | null {
  const link = pastedLinkUrl(url);
  if (!link || !label.trim() || pastedLinkUrl(label) || /[[\]\r\n]/.test(label)) return null;
  return `[${label}](${link})`;
}

function linkableLabel(editor: CustomEditor, selection: Range): string | null {
  if (Range.isCollapsed(selection)) return null;
  const [start, end] = Range.edges(selection);
  const blockOf = (at: typeof start) =>
    Editor.above(editor, { at, match: (n) => Element.isElement(n) && Editor.isBlock(editor, n) });
  const startBlock = blockOf(start);
  const endBlock = blockOf(end);
  if (!startBlock || !endBlock || startBlock[1].join() !== endBlock[1].join()) return null;
  if ((startBlock[0] as Element).type === 'code-block') return null;
  for (const [node] of Editor.nodes(editor, { at: selection })) {
    if (Text.isText(node) ? node.code : Element.isElement(node) && Editor.isInline(editor, node))
      return null;
  }
  return Editor.string(editor, selection);
}

export function withLinkPaste(editor: CustomEditor): CustomEditor {
  const { insertData } = editor;

  editor.insertData = (data) => {
    const { selection } = editor;
    const label = selection && linkableLabel(editor, selection);
    const link = label && markdownLink(label, data.getData('text/plain'));
    if (link) {
      Editor.withoutNormalizing(editor, () => {
        Transforms.delete(editor);
        Transforms.insertNodes(editor, { text: link });
      });
      return;
    }
    insertData(data);
  };

  return editor;
}
