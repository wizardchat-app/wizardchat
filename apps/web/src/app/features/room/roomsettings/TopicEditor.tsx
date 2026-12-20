import { useEffect, useId, useMemo, useState } from 'react';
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

export function TopicEditor({ client, value, onChange, disabled }: TopicEditorProps) {
  const { t } = useTranslation();
  const id = useId();
  const [preview, setPreview] = useState(false);
  const [html, setHtml] = useState<string | null>(null);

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
          {t('room.topic')}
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
          />
        ) : (
          <div id={id} className={`${css.preview} ${css.previewEmpty}`}>
            {t('room.topicPlaceholder')}
          </div>
        )
      ) : (
        <textarea
          id={id}
          className={inputCss.textarea}
          placeholder={t('room.topicPlaceholder')}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          rows={3}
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
  id?: string;
}

export function FormattedTopic({ client, topic, html, className, id }: FormattedTopicProps) {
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
      className={className ? `${css.formattedTopic} ${className}` : css.formattedTopic}
      dangerouslySetInnerHTML={{ __html: rendered }}
    />
  );
}
