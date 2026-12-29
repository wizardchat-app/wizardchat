import {
  useEffect,
  useId,
  useMemo,
  useState,
  type CSSProperties,
  type KeyboardEventHandler,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { WizardClient as MatrixClient } from '@wizardchat/core';
import { renderTextContent } from '@/app/features/timeline/message/textContent';
import * as fieldCss from '@/app/components/Field/Field.css';
import * as inputCss from '@/app/components/Input/Input.css';
import * as css from './TopicEditor.css';

interface TopicEditorProps {
  client: MatrixClient;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

export function TopicEditor(props: TopicEditorProps) {
  const { t } = useTranslation();
  return (
    <MarkdownEditor
      {...props}
      label={t('room.topic')}
      placeholder={t('room.topicPlaceholder')}
      rows={3}
    />
  );
}

interface MarkdownEditorProps {
  client: MatrixClient;
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder?: string;
  rows: number;
  disabled?: boolean;
  onKeyDown?: KeyboardEventHandler<HTMLTextAreaElement>;
}

export function MarkdownEditor({
  client,
  value,
  onChange,
  label,
  placeholder,
  rows,
  disabled,
  onKeyDown,
}: MarkdownEditorProps) {
  const { t } = useTranslation();
  const id = useId();
  const [preview, setPreview] = useState(false);
  const [html, setHtml] = useState<string | null>(null);
  const previewSize = { minHeight: `calc(${rows} * 1.5em + 20px)` };

  useEffect(() => {
    if (!preview) return;
    let cancelled = false;
    client
      .markdownToHtml(value)
      .then((result) => {
        if (!cancelled) setHtml(result);
      })
      .catch(() => {
        if (!cancelled) setHtml(null);
      });
    return () => {
      cancelled = true;
    };
  }, [client, value, preview]);

  return (
    <div className={fieldCss.field}>
      <div className={css.header}>
        <label className={fieldCss.label} htmlFor={id}>
          {label}
        </label>
        <div className={css.tabs} role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={!preview}
            className={preview ? css.tab : css.tabActive}
            onClick={() => setPreview(false)}
          >
            {t('common.edit')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={preview}
            className={preview ? css.tabActive : css.tab}
            onClick={() => setPreview(true)}
          >
            {t('room.topicPreview')}
          </button>
        </div>
      </div>
      {preview ? (
        value.trim() ? (
          <FormattedTopic
            id={id}
            client={client}
            topic={value}
            html={html}
            className={css.preview}
            style={previewSize}
          />
        ) : (
          <div id={id} className={`${css.preview} ${css.previewEmpty}`} style={previewSize}>
            {placeholder}
          </div>
        )
      ) : (
        <textarea
          id={id}
          className={inputCss.textarea}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          onKeyDown={onKeyDown}
          rows={rows}
        />
      )}
    </div>
  );
}

interface FormattedTopicProps {
  client: MatrixClient;
  topic: string;
  html: string | null | undefined;
  className?: string;
  style?: CSSProperties;
  id?: string;
}

export function FormattedTopic({ client, topic, html, className, style, id }: FormattedTopicProps) {
  const rendered = useMemo(() => {
    const content = html
      ? { body: topic, format: 'org.matrix.custom.html', formatted_body: html }
      : { body: topic };
    return renderTextContent(content, client.userId() ?? '');
  }, [html, topic, client]);
  return (
    <div
      id={id}
      dir="auto"
      style={style}
      className={className ? `${css.formattedTopic} ${className}` : css.formattedTopic}
      dangerouslySetInnerHTML={{ __html: rendered }}
    />
  );
}
