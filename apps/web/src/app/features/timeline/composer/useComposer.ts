import {
  useRef,
  useState,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  type KeyboardEvent,
  type ClipboardEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import type { RoomTimeline, UploadedFile, WizardClient } from '@wizardchat/core';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import {
  typingIndicatorsAtom,
  markdownAtom,
  emoticonsToEmojiAtom,
  stripPhotoMetadataAtom,
  compressImagesAtom,
  sendAsGalleryAtom,
  serverUploadLimitAtom,
  composerAttachmentsAtom,
  composerDraftKey,
  composerFocusRequestAtom,
  mentionInsertAtom,
  commandActionsAtom,
  editMessageAtom,
  type ComposerAttachment,
} from '@/app/store/atoms';
import { useAllRooms, useMembers } from '@/app/data';
import { useToast } from '@/app/hooks/useToast';
import { useConfirm } from '@/app/hooks/useConfirm';
import { getErrorMessage } from '@/util/error';
import { formatFileSize } from '@/util/format';
import { Editor, Transforms, type Descendant } from 'slate';
import { ReactEditor } from 'slate-react';
import { useAutocomplete } from '../useAutocomplete';
import { emptyDocument } from './editor/types';
import type { Suggestion } from '../useAutocomplete';
import { callUiAtom } from '@/app/store/atoms/call';
import {
  cancelAttachmentUpload,
  forgetAttachmentUpload,
  getAttachmentUpload,
  startAttachmentUpload,
  subscribeAttachmentUpload,
  type PreparedAttachment,
} from './attachmentUploads';
import { fitsGallery, splitIntoGalleries } from './galleryItems';
import { parseCommand, getCommandDefinition } from './commands';
import type { FormatType } from './FormatToolbar';
import type { CommandContext } from './commands';
import { toMarkdown } from './editor/toMarkdown';
import { buildTextContent } from './editor/buildTextContent';
import { applyInlineMarkdown } from './editor/applyMarkdown';
import { withEmoticons } from './editor/emoticons';
import {
  replyMentions,
  sendTextMessage,
  textMessageFrom,
  type ReplyTarget,
  type TextMessage,
} from './sendMessageContent';
import { editStateFor, findAdjacentEditableMessage } from '../message/editNavigation';
import { useRichEditor } from './useRichEditor';
import { useComposerLinkPreview, type ComposerLinkPreview } from './useComposerLinkPreview';
import type { CustomEditor, MentionElement } from './editor/types';

const EMPTY_ATTACHMENTS: ComposerAttachment[] = [];
const drafts = new Map<string, Descendant[]>();

interface UseComposerOptions {
  client: WizardClient;
  roomId: string;
  threadId?: string | null;
  getTimeline: () => Promise<RoomTimeline>;
  replyTo: ReplyTarget | null;
  onClearReply: () => void;
  onSent?: () => void;
  droppedFile?: File[] | null;
  onDroppedFileConsumed?: () => void;
}

export interface ComposerState {
  editor: CustomEditor;
  editorValue: Descendant[];
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  composerWrapRef: React.RefObject<HTMLDivElement | null>;

  toolbar: { activeFormats: FormatType[] } | null;
  autocomplete: ReturnType<typeof useAutocomplete>;

  uploadProgress: number | null;
  uploadFileInfo: { name: string; size: number; current: number; total: number } | null;

  cancelUpload: () => void;
  handleEditorChange: (value: Descendant[]) => void;
  handleEditorKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void;
  handlePaste: (e: ClipboardEvent<HTMLDivElement>) => void;
  handleFileSelect: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleAutocompleteSelect: (suggestion: Suggestion) => void;
  handleAutocompleteHover: (index: number) => void;
  applyFormat: (fmt: FormatType, e?: React.MouseEvent) => Promise<void>;
  updateToolbar: () => void;
  linkPopover: { defaultValue: string } | null;
  submitLink: (url: string) => void;
  cancelLink: () => void;
  sendMessage: () => Promise<void>;
  isEmpty: boolean;
  draftText: string;
  linkPreview: ComposerLinkPreview;
  attachments: ComposerAttachment[];
  removeAttachment: (id: string) => void;
  updateAttachment: (
    id: string,
    patch: Partial<Pick<ComposerAttachment, 'caption' | 'spoiler'>> & { name?: string }
  ) => void;
}

interface LeadingText {
  message: TextMessage;
  replyTo: ReplyTarget | null;
  attachmentIds: string[];
}

interface GalleryUpload {
  attachments: ComposerAttachment[];
  text?: TextMessage;
  draftKey: string;
  draft: Descendant[] | null;
}

interface UploadQueueItem {
  gallery?: GalleryUpload;
  attachmentId: string;
  file: File;
  caption: string;
  captionExtra?: TextMessage;
  leadingText?: LeadingText;
  spoiler: boolean;
  replyTo: ReplyTarget | null;
}

const attachmentIdsOf = (item: UploadQueueItem): string[] =>
  item.gallery?.attachments.map((a) => a.id) ?? [item.attachmentId];

function uploadedFile(prepared: PreparedAttachment, file: File, spoiler: boolean): UploadedFile {
  const isImage = file.type.startsWith('image/') && file.type !== 'image/svg+xml';
  const isVideo = file.type.startsWith('video/');
  return {
    source: prepared.source,
    size: prepared.size,
    filename: prepared.filename,
    mimetype: prepared.mimetype,
    width: isImage || isVideo ? (prepared.width ?? null) : null,
    height: isImage || isVideo ? (prepared.height ?? null) : null,
    durationMs: isVideo ? (prepared.durationMs ?? null) : null,
    thumbnail: isImage || isVideo ? prepared.thumbnail : null,
    blurhash: isImage || isVideo ? (prepared.blurhash ?? null) : null,
    isAnimated: isImage ? (prepared.isAnimated ?? false) : false,
    spoiler: spoiler && (isImage || isVideo),
  };
}

function revokeAttachment(item: ComposerAttachment): void {
  if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
}

export function useComposer({
  client,
  roomId,
  threadId,
  getTimeline,
  replyTo,
  onClearReply,
  onSent,
  droppedFile,
  onDroppedFileConsumed,
}: UseComposerOptions): ComposerState {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const typingIndicators = useAtomValue(typingIndicatorsAtom);
  const markdownEnabled = useAtomValue(markdownAtom);
  const emoticonsToEmoji = useAtomValue(emoticonsToEmojiAtom);
  const maxUploadBytes = useAtomValue(serverUploadLimitAtom);
  const stripPhotoMetadata = useAtomValue(stripPhotoMetadataAtom);
  const compressImages = useAtomValue(compressImagesAtom);
  const sendAsGallery = useAtomValue(sendAsGalleryAtom);
  const mediaOptions = useMemo(
    () => ({ stripPhotoMetadata, compressImages }),
    [stripPhotoMetadata, compressImages]
  );
  const [mentionInsert, setMentionInsert] = useAtom(mentionInsertAtom);
  const setEditMessage = useSetAtom(editMessageAtom);
  const confirmDialog = useConfirm();
  const toast = useToast();
  const commandActions = useAtomValue(commandActionsAtom);
  const callUi = useAtomValue(callUiAtom);
  const { data: members } = useMembers(roomId);
  const rooms = useAllRooms();
  const myId = client.userId() ?? '';

  const fileInputRef = useRef<HTMLInputElement>(null);
  const composerWrapRef = useRef<HTMLDivElement>(null);

  const {
    editor,
    value: editorValue,
    setValue: setEditorValue,
    toolbar,
    updateToolbar,
    applyFormat,
    linkPopover,
    submitLink,
    cancelLink,
    autocomplete,
    handleChange: handleRichChange,
    handleKeyDown: handleRichKeyDown,
    handleAutocompleteSelect,
    handleAutocompleteHover,
    clearValue: clearEditorValue,
    isEmpty,
  } = useRichEditor({
    client,
    roomId,
  });

  const draftText = useMemo(
    () => (isEmpty ? '' : toMarkdown(editorValue).markdown),
    [isEmpty, editorValue]
  );
  const linkPreview = useComposerLinkPreview(draftText, roomId, true);

  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTypingRef = useRef(false);

  const draftKey = composerDraftKey(roomId, threadId);

  const showDraft = useCallback(() => {
    const doc = drafts.get(draftKey) ?? emptyDocument();
    editor.selection = null;
    editor.history = { undos: [], redos: [] };
    editor.children = doc;
    editor.onChange();
    setEditorValue(doc);
  }, [draftKey, editor, setEditorValue]);
  const shownDraftRef = useRef({ key: draftKey, show: showDraft });

  useLayoutEffect(() => {
    shownDraftRef.current = { key: draftKey, show: showDraft };
    showDraft();
  }, [draftKey, showDraft]);

  const clearEditor = useCallback(() => {
    clearEditorValue();
    drafts.delete(draftKey);
  }, [clearEditorValue, draftKey]);
  const [allAttachments, setAllAttachments] = useAtom(composerAttachmentsAtom);
  const attachments = allAttachments[draftKey] ?? EMPTY_ATTACHMENTS;
  const setAttachments = useCallback(
    (update: (prev: ComposerAttachment[]) => ComposerAttachment[]) =>
      setAllAttachments((all) => {
        const next = update(all[draftKey] ?? EMPTY_ATTACHMENTS);
        const copy = { ...all };
        if (next.length > 0) copy[draftKey] = next;
        else delete copy[draftKey];
        return copy;
      }),
    [draftKey, setAllAttachments]
  );

  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadFileInfo, setUploadFileInfo] = useState<{
    name: string;
    size: number;
    current: number;
    total: number;
  } | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const uploadQueueRef = useRef<UploadQueueItem[]>([]);
  const uploadingRef = useRef(false);
  const uploadPosRef = useRef(0);

  const sendTyping = useCallback(
    (typing: boolean) => {
      if (!typingIndicators || threadId) return;
      if (typing === isTypingRef.current) return;
      isTypingRef.current = typing;
      getTimeline()
        .then((timeline) => timeline.setTyping(typing))
        .catch(() => {});
    },
    [getTimeline, threadId, typingIndicators]
  );

  useEffect(() => {
    return () => {
      if (isTypingRef.current) {
        isTypingRef.current = false;
        getTimeline()
          .then((timeline) => timeline.setTyping(false))
          .catch(() => {});
      }
    };
  }, [getTimeline]);

  useEffect(() => {
    if (replyTo) {
      ReactEditor.focus(editor);
    }
  }, [replyTo, editor]);

  useEffect(() => {
    if (mentionInsert?.composerKey !== draftKey) return;
    const mentionNode: MentionElement = {
      type: 'mention',
      userId: mentionInsert.userId,
      displayName: mentionInsert.displayName,
      children: [{ text: '' }],
    };
    ReactEditor.focus(editor);
    Transforms.insertNodes(editor, mentionNode);
    Transforms.move(editor, { unit: 'offset' });
    Transforms.insertText(editor, ' ');
    setMentionInsert(null);
  }, [mentionInsert, draftKey, editor, setMentionInsert]);

  const handleEditorChange = useCallback(
    (value: Descendant[]) => {
      handleRichChange(value);
      drafts.set(draftKey, value);
      sendTyping(true);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(() => sendTyping(false), 4000);
    },
    [handleRichChange, sendTyping, draftKey]
  );

  const sendingRef = useRef(false);
  const enqueueUploadsRef = useRef<(items: UploadQueueItem[]) => void>(() => {});

  const sendAttachments = useCallback(
    (replyToEvent: ReplyTarget | null, text?: TextMessage, draft?: Descendant[]) => {
      if (attachments.length === 0) return;
      const media = sendAsGallery ? attachments.filter((a) => fitsGallery(a.file)) : [];
      const galleries = media.length > 1 ? splitIntoGalleries(media) : [];
      const single =
        galleries.length > 0 ? attachments.filter((a) => !media.includes(a)) : attachments;
      const items: UploadQueueItem[] = [
        ...galleries.map((gallery, i) => ({
          gallery: {
            attachments: gallery,
            text: i === 0 ? text : undefined,
            draftKey,
            draft: (i === 0 && draft) || null,
          },
          attachmentId: gallery[0].id,
          file: gallery[0].file,
          caption: '',
          spoiler: false,
          replyTo: null,
        })),
        ...single.map((a) => ({
          attachmentId: a.id,
          file: a.file,
          caption: a.caption.trim(),
          spoiler: a.spoiler,
          replyTo: null,
        })),
      ];
      items[0].replyTo = replyToEvent;
      const separateText = galleries.length > 0 ? undefined : text;
      if (separateText && items.length === 1 && !items[0].caption) {
        items[0].caption = separateText.body;
        items[0].captionExtra = separateText;
      } else if (separateText) {
        items[0].replyTo = null;
        items[0].leadingText = {
          message: separateText,
          replyTo: replyToEvent,
          attachmentIds: items.map((item) => item.attachmentId),
        };
      }
      enqueueUploadsRef.current(items);
      attachments.forEach(revokeAttachment);
      setAttachments(() => []);
      if (replyToEvent) onClearReply();
    },
    [attachments, setAttachments, onClearReply, sendAsGallery, draftKey]
  );

  const sendMessage = useCallback(async () => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    try {
      if (attachments.some((a) => a.oversized)) {
        toast.error(t('attachment.removeOversized', { limit: formatFileSize(maxUploadBytes) }));
        return;
      }
      if (isEmpty) {
        sendAttachments(replyTo);
        return;
      }
      autocomplete.close();

      const { markdown } = toMarkdown(editorValue);
      const text = markdown.trim();
      if (!text) {
        sendAttachments(replyTo);
        return;
      }

      clearEditor();
      sendTyping(false);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);

      try {
        const parsed = parseCommand(text);
        if (parsed) {
          const cmd = getCommandDefinition(parsed.command);
          if (cmd) {
            const ctx: CommandContext = {
              client,
              roomId,
              threadId,
              replyTo,
              getTimeline,
              members: members ?? [],
              rooms,
              myId,
              editorValue,
              navigate,
              t,
              toast,
              confirm: (title: string, message: string, danger?: boolean) =>
                confirmDialog({ title, message, danger }),
              placeCall: commandActions?.placeCall,
              joinVoice: commandActions?.joinVoice,
              hangup: commandActions?.hangup,
              callActive: callUi.phase === 'joined',
              markdown: markdownEnabled,
            };
            try {
              await cmd.fn(parsed.args, ctx);
            } catch (cmdErr) {
              toast.error(getErrorMessage(cmdErr));
            }
            if (replyTo) onClearReply();
            return;
          }
          // Not a known command: fall through and send as literal text.
        }

        const formatted = markdownEnabled ? applyInlineMarkdown(editorValue) : editorValue;
        const built = buildTextContent(emoticonsToEmoji ? withEmoticons(formatted) : formatted, {
          forceFormatted: !!replyTo,
          myId,
        });
        const message = textMessageFrom('text', built);
        if (attachments.length > 0) {
          sendAttachments(replyTo, message, editorValue);
          onSent?.();
          return;
        }
        const timeline = await getTimeline();
        await sendTextMessage(timeline, message, {
          replyTo,
          myId,
          linkPreview: linkPreview.choiceFor(message.body),
        });
        linkPreview.reset();
        if (replyTo) onClearReply();
        onSent?.();
      } catch (err) {
        toast.error(t('common.error', { error: getErrorMessage(err) }));
      }
    } finally {
      sendingRef.current = false;
    }
  }, [
    attachments,
    sendAttachments,
    maxUploadBytes,
    isEmpty,
    editorValue,
    markdownEnabled,
    emoticonsToEmoji,
    autocomplete,
    clearEditor,
    sendTyping,
    client,
    roomId,
    threadId,
    getTimeline,
    members,
    rooms,
    myId,
    replyTo,
    onClearReply,
    onSent,
    linkPreview,
    t,
    toast,
    confirmDialog,
    commandActions,
    callUi,
    navigate,
  ]);

  const handleEditorKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (handleRichKeyDown(e)) return;
      if (e.key === 'Escape' && replyTo) {
        e.preventDefault();
        onClearReply();
        return;
      }
      const plain = !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey;
      if (e.key === 'ArrowUp' && plain && isEmpty && attachments.length === 0) {
        const last = findAdjacentEditableMessage(client, roomId, threadId, null, 'previous');
        if (!last) return;
        e.preventDefault();
        setEditMessage(editStateFor(last, roomId, threadId));
      }
    },
    [
      handleRichKeyDown,
      replyTo,
      onClearReply,
      isEmpty,
      attachments.length,
      client,
      roomId,
      threadId,
      setEditMessage,
    ]
  );

  const addFilesToPreview = useCallback(
    (files: File[]) => {
      if (files.length === 0) return;
      const items = files.map((file) => {
        const oversized = file.size > maxUploadBytes;
        const previewUrl =
          file.type.startsWith('image/') ||
          file.type.startsWith('video/') ||
          file.type.startsWith('audio/')
            ? URL.createObjectURL(file)
            : '';
        return {
          id: crypto.randomUUID(),
          file,
          previewUrl,
          oversized,
          caption: '',
          spoiler: false,
        };
      });
      setAttachments((prev) => [...prev, ...items]);
      for (const item of items) {
        if (!item.oversized)
          void startAttachmentUpload(item.id, item.file, getTimeline, mediaOptions);
      }
      requestAnimationFrame(() => ReactEditor.focus(editor));
    },
    [maxUploadBytes, setAttachments, editor, getTimeline, mediaOptions]
  );

  const focusRequest = useAtomValue(composerFocusRequestAtom);
  useEffect(() => {
    if (focusRequest?.key !== draftKey) return;
    requestAnimationFrame(() => {
      try {
        Transforms.select(editor, Editor.end(editor, []));
        ReactEditor.focus(editor);
      } catch {
        // editor not mounted
      }
    });
  }, [focusRequest, draftKey, editor]);

  const removeAttachment = useCallback(
    (id: string) => {
      cancelAttachmentUpload(id);
      setAttachments((prev) => {
        const item = prev.find((a) => a.id === id);
        if (item) revokeAttachment(item);
        return prev.filter((a) => a.id !== id);
      });
    },
    [setAttachments]
  );

  const updateAttachment = useCallback<ComposerState['updateAttachment']>(
    (id, { name, ...patch }) =>
      setAttachments((prev) =>
        prev.map((a) => {
          if (a.id !== id) return a;
          const trimmed = name?.trim();
          const file =
            trimmed && trimmed !== a.file.name
              ? new File([a.file], trimmed, {
                  type: a.file.type,
                  lastModified: a.file.lastModified,
                })
              : a.file;
          return { ...a, ...patch, file };
        })
      ),
    [setAttachments]
  );

  useEffect(() => {
    if (!droppedFile || droppedFile.length === 0) return;
    addFilesToPreview(droppedFile);
    onDroppedFileConsumed?.();
  }, [droppedFile, addFilesToPreview, onDroppedFileConsumed]);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) addFilesToPreview(Array.from(e.target.files));
    e.target.value = '';
  };

  const handlePaste = useCallback(
    (e: ClipboardEvent<HTMLDivElement>) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const files: File[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.kind !== 'file') continue;
        const file = item.getAsFile();
        if (file) files.push(file);
      }
      if (files.length > 0) {
        e.preventDefault();
        addFilesToPreview(files);
        return;
      }
      const readNative = window.desktopAPI?.readClipboardFiles;
      if (!readNative) return;
      const data = e.clipboardData;
      const text = data.getData('text/plain');
      const lines = text.split(/\r?\n/).filter((line) => line.trim());
      const looksLikeFiles =
        /^file:\/\//m.test(data.getData('text/uri-list')) ||
        data.types.some((type) => type.startsWith('image/')) ||
        lines.length === 0 ||
        lines.every((line) => /^(file:\/\/|\/)/.test(line.trim()));
      if (!looksLikeFiles) return;
      e.preventDefault();
      void readNative()
        .catch(() => [])
        .then((nativeFiles) => {
          if (nativeFiles.length > 0) addFilesToPreview(nativeFiles);
          else if (text) {
            const replay = new DataTransfer();
            replay.setData('text/plain', text);
            editor.insertData(replay);
          }
        });
    },
    [addFilesToPreview, editor]
  );

  const uploadOne = useCallback(
    async (
      attachmentId: string,
      file: File,
      caption: string,
      spoiler: boolean,
      replyToEvent: ReplyTarget | null,
      abortController?: AbortController,
      captionExtra?: TextMessage
    ): Promise<void> => {
      const resultPromise = startAttachmentUpload(attachmentId, file, getTimeline, mediaOptions);
      const syncProgress = () =>
        setUploadProgress(getAttachmentUpload(attachmentId)?.progress ?? 0);
      syncProgress();
      const unsubscribe = subscribeAttachmentUpload(attachmentId, syncProgress);
      const onAbort = () => cancelAttachmentUpload(attachmentId);
      abortController?.signal.addEventListener('abort', onAbort);
      let prepared: PreparedAttachment;
      try {
        prepared = await resultPromise;
      } finally {
        unsubscribe();
        abortController?.signal.removeEventListener('abort', onAbort);
      }
      if (abortController?.signal.aborted) throw new DOMException('Aborted', 'AbortError');
      forgetAttachmentUpload(attachmentId);
      setUploadProgress(0);
      const timeline = await getTimeline();
      const mentionedUserIds = captionExtra?.mentionedUserIds ?? [];
      const mentions =
        captionExtra || replyToEvent?.eventId
          ? replyMentions(
              { replyTo: replyToEvent, myId, mentionedUserIds },
              captionExtra?.roomMentioned ?? false
            )
          : null;
      await timeline.sendUploaded({
        ...uploadedFile(prepared, file, spoiler),
        caption: caption.length > 0 ? caption : null,
        captionHtml: captionExtra?.html ?? null,
        mentions,
        replyTo: replyToEvent?.eventId ?? null,
      });
      setUploadProgress(1);
    },
    [getTimeline, myId, mediaOptions]
  );

  const uploadGallery = useCallback(
    async (
      { attachments: items, text }: GalleryUpload,
      replyToEvent: ReplyTarget | null,
      signal: AbortSignal
    ): Promise<void> => {
      const bytes = items.reduce((sum, a) => sum + a.file.size, 0);
      const syncProgress = () => {
        const done = items.reduce(
          (sum, a) => sum + a.file.size * (getAttachmentUpload(a.id)?.progress ?? 0),
          0
        );
        setUploadProgress(bytes > 0 ? done / bytes : 0);
      };
      const uploads = items.map((a) =>
        startAttachmentUpload(a.id, a.file, getTimeline, mediaOptions)
      );
      syncProgress();
      const unsubscribes = items.map((a) => subscribeAttachmentUpload(a.id, syncProgress));
      const onAbort = () => items.forEach((a) => cancelAttachmentUpload(a.id));
      signal.addEventListener('abort', onAbort);
      let prepared: PreparedAttachment[];
      try {
        prepared = await Promise.all(uploads);
      } finally {
        unsubscribes.forEach((unsubscribe) => unsubscribe());
        signal.removeEventListener('abort', onAbort);
      }
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      const timeline = await getTimeline();
      const mentions =
        text || replyToEvent?.eventId
          ? replyMentions(
              { replyTo: replyToEvent, myId, mentionedUserIds: text?.mentionedUserIds },
              text?.roomMentioned ?? false
            )
          : null;
      await timeline.sendUploadedGallery(
        prepared.map((p, i) => uploadedFile(p, items[i].file, items[i].spoiler)),
        {
          caption: text?.body ?? null,
          captionHtml: text?.html ?? null,
          mentions,
          replyTo: replyToEvent?.eventId ?? null,
        }
      );
      items.forEach((a) => forgetAttachmentUpload(a.id));
      setUploadProgress(1);
    },
    [getTimeline, myId, mediaOptions]
  );

  const restoreCaption = useCallback(({ draftKey: key, draft }: GalleryUpload) => {
    const current = drafts.get(key);
    if (!draft || (current && toMarkdown(current).markdown.trim())) return;
    drafts.set(key, draft);
    if (shownDraftRef.current.key === key) shownDraftRef.current.show();
  }, []);

  const restoreGallery = useCallback(
    (gallery: GalleryUpload) => {
      const { attachments: items, draftKey: key } = gallery;
      const restored = items.map((a) => ({ ...a, previewUrl: URL.createObjectURL(a.file) }));
      setAllAttachments((all) => ({ ...all, [key]: [...restored, ...(all[key] ?? [])] }));
      restoreCaption(gallery);
    },
    [setAllAttachments, restoreCaption]
  );

  const sendLeadingText = useCallback(
    async (leading: LeadingText) => {
      try {
        const timeline = await getTimeline();
        await sendTextMessage(timeline, leading.message, { replyTo: leading.replyTo, myId });
      } catch (err) {
        toast.error(t('common.error', { error: getErrorMessage(err) }));
      }
    },
    [getTimeline, myId, toast, t]
  );

  const describeUpload = useCallback(
    ({ gallery, file }: UploadQueueItem) =>
      gallery
        ? {
            name: t('composer.photosVideos'),
            size: gallery.attachments.reduce((sum, a) => sum + a.file.size, 0),
          }
        : { name: file.name, size: file.size },
    [t]
  );

  const processUploadQueue = useCallback(async () => {
    if (uploadingRef.current) return;
    if (uploadQueueRef.current.length === 0) return;
    uploadingRef.current = true;
    const controller = new AbortController();
    uploadAbortRef.current = controller;
    let index = 0;
    let failed = 0;
    uploadPosRef.current = 0;
    try {
      while (index < uploadQueueRef.current.length) {
        if (controller.signal.aborted) break;
        const total = uploadQueueRef.current.length;
        const item = uploadQueueRef.current[index];
        uploadPosRef.current = index;
        setUploadFileInfo({ ...describeUpload(item), current: index + 1, total });
        if (item.leadingText) {
          const leading = item.leadingText;
          item.leadingText = undefined;
          // Wait for the whole batch, so the text and its files arrive back-to-back
          const batch = uploadQueueRef.current.filter((q) =>
            leading.attachmentIds.includes(q.attachmentId)
          );
          await Promise.allSettled(
            batch.map((q) =>
              startAttachmentUpload(q.attachmentId, q.file, getTimeline, mediaOptions)
            )
          );
          await sendLeadingText(leading);
        }
        try {
          if (item.gallery) {
            await uploadGallery(item.gallery, item.replyTo, controller.signal);
          } else {
            await uploadOne(
              item.attachmentId,
              item.file,
              item.caption,
              item.spoiler,
              item.replyTo,
              controller,
              item.captionExtra
            );
          }
          onSent?.();
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') break;
          failed += 1;
          if (item.gallery) restoreGallery(item.gallery);
          toast.error(t('timeline.uploadFailed', { error: getErrorMessage(err) }));
        }
        index += 1;
      }
      if (failed > 0 && uploadQueueRef.current.length > 1) {
        toast.error(
          t('timeline.uploadFailedMany', { failed, total: uploadQueueRef.current.length })
        );
      }
    } finally {
      uploadingRef.current = false;
      uploadQueueRef.current = [];
      setUploadProgress(null);
      setUploadFileInfo(null);
      uploadAbortRef.current = null;
    }
  }, [
    uploadOne,
    uploadGallery,
    restoreGallery,
    describeUpload,
    sendLeadingText,
    onSent,
    toast,
    t,
    getTimeline,
    mediaOptions,
  ]);

  const cancelUpload = useCallback(() => {
    // Cancelling drops the files, but text sent along with them still goes out
    const texts = uploadQueueRef.current.flatMap((item) => {
      const leading = item.leadingText;
      item.leadingText = undefined;
      return leading ? [leading] : [];
    });
    uploadQueueRef.current
      .slice(uploadPosRef.current)
      .forEach((item) => item.gallery && restoreCaption(item.gallery));
    uploadAbortRef.current?.abort();
    uploadQueueRef.current.flatMap(attachmentIdsOf).forEach(cancelAttachmentUpload);
    uploadQueueRef.current = [];
    texts.forEach((leading) => void sendLeadingText(leading));
  }, [sendLeadingText, restoreCaption]);

  const enqueueUploads = useCallback(
    (items: UploadQueueItem[]) => {
      uploadQueueRef.current.push(...items);
      if (uploadingRef.current) {
        const item = uploadQueueRef.current[uploadPosRef.current];
        if (item) {
          setUploadFileInfo({
            ...describeUpload(item),
            current: uploadPosRef.current + 1,
            total: uploadQueueRef.current.length,
          });
        }
      } else {
        void processUploadQueue();
      }
    },
    [processUploadQueue, describeUpload]
  );
  enqueueUploadsRef.current = enqueueUploads;

  return {
    editor,
    editorValue,
    fileInputRef,
    composerWrapRef,
    toolbar,
    autocomplete,
    uploadProgress,
    uploadFileInfo,
    cancelUpload,
    handleEditorChange,
    handleEditorKeyDown,
    handlePaste,
    handleFileSelect,
    handleAutocompleteSelect,
    handleAutocompleteHover,
    applyFormat,
    updateToolbar,
    linkPopover,
    submitLink,
    cancelLink,
    sendMessage,
    isEmpty,
    draftText,
    linkPreview,
    attachments,
    removeAttachment,
    updateAttachment,
  };
}
