import { useCallback, useRef, useState } from 'react';
import { useAtom, useAtomValue } from 'jotai';
import { useTranslation } from 'react-i18next';
import { CaretDownIcon, MonitorIcon } from '@phosphor-icons/react';
import { Button } from '@/app/components/Button';
import { EmptyState } from '@/app/components/EmptyState';
import { Popover } from '@/app/components/Popover';
import { Toggle } from '@/app/components/Toggle';
import { screenShareQuality, type ScreenShareQuality } from '@/call/screenShareQuality';
import { screenShareSettingAtom, shareScreenAudioAtom } from '@/app/store/atoms/call';
import { ScreenShareQualityMenu } from '../ScreenShareQualityMenu';
import * as selectCss from '@/app/components/Select/Select.css';
import * as css from './DesktopSourcePicker.css';

type Tab = 'screen' | 'window';

export type SourceChoice = {
  id: string;
  name: string;
  audio: boolean;
  quality: ScreenShareQuality;
} | null;

export function useSourcePicker(onFinish: (choice: SourceChoice) => void) {
  const { t } = useTranslation();
  const api = window.desktopAPI;
  const [sources, setSources] = useState<DesktopSource[]>([]);
  const [noPermission, setNoPermission] = useState(false);
  const [tab, setTab] = useState<Tab>('screen');
  const [selected, setSelected] = useState<string | null>(null);
  const [shareAudio, setShareAudio] = useAtom(shareScreenAudioAtom);
  const [audioSupported, setAudioSupported] = useState(true);
  const setting = useAtomValue(screenShareSettingAtom);
  const qualityRef = useRef<HTMLButtonElement>(null);
  const [qualityOpen, setQualityOpen] = useState(false);
  const closeQuality = useCallback(() => setQualityOpen(false), []);

  const load = useCallback(() => {
    setSelected(null);
    setTab('screen');
    void api?.screenShareAudioSupported?.().then(setAudioSupported);
    void api
      ?.getDesktopSources?.({
        types: ['screen', 'window'],
        thumbnailSize: { width: 320, height: 180 },
      })
      .then(
        (found) => {
          setSources(found);
          setNoPermission(false);
        },
        (error: unknown) => {
          if (error !== 'no-permission') throw error;
          setSources([]);
          setNoPermission(true);
        }
      );
  }, [api]);

  const finish = (source: DesktopSource | null) =>
    onFinish(
      source
        ? {
            id: source.id,
            name: source.name,
            audio: shareAudio && audioSupported,
            quality: screenShareQuality(setting),
          }
        : null
    );

  const visible = sources.filter((s) => s.id.startsWith(`${tab}:`));
  const chosen = sources.find((s) => s.id === selected) ?? null;

  const permissionHint = (
    <EmptyState
      icon={<MonitorIcon size={32} />}
      title={t('desktopPicker.noPermission')}
      action={
        <Button variant="secondary" onClick={() => void api?.openScreenCaptureSettings?.()}>
          {t('desktopPicker.openSettings')}
        </Button>
      }
    >
      {t('desktopPicker.noPermissionHint')}
    </EmptyState>
  );

  const body = noPermission ? (
    permissionHint
  ) : (
    <>
      <div className={css.tabs} role="tablist">
        {(['screen', 'window'] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className={tab === value ? css.tabActive : css.tab}
            onClick={() => setTab(value)}
          >
            {value === 'screen' ? t('desktopPicker.screens') : t('desktopPicker.windows')}
          </button>
        ))}
      </div>
      <div className={css.grid}>
        {visible.map((source) => (
          <button
            key={source.id}
            type="button"
            className={source.id === selected ? css.sourceSelected : css.source}
            onClick={() => setSelected(source.id)}
            onDoubleClick={() => finish(source)}
          >
            <img className={css.thumbnail} src={source.thumbnail.dataUrl} alt="" />
            <span className={css.sourceName}>
              {source.appIcon && <img className={css.appIcon} src={source.appIcon} alt="" />}
              <span className={css.sourceNameText}>
                <bdi>{source.name}</bdi>
              </span>
            </span>
          </button>
        ))}
      </div>
      <div className={css.options}>
        {audioSupported && (
          <label className={css.toggle}>
            <Toggle
              size="sm"
              checked={shareAudio}
              onChange={setShareAudio}
              ariaLabel={t('desktopPicker.shareAudio')}
            />
            {t('desktopPicker.shareAudio')}
          </label>
        )}
        <div className={css.quality}>
          <span id="share-quality-label">{t('call.shareQuality.title')}</span>
          <button
            ref={qualityRef}
            id="share-quality"
            type="button"
            className={selectCss.triggerMd}
            aria-labelledby="share-quality-label share-quality"
            aria-haspopup="menu"
            aria-expanded={qualityOpen}
            onClick={() => setQualityOpen((open) => !open)}
          >
            <span className={selectCss.value}>{t(`call.shareQuality.${setting.selected}`)}</span>
            <span className={selectCss.caret}>
              <CaretDownIcon size={16} />
            </span>
          </button>
        </div>
        <Popover
          open={qualityOpen}
          onClose={closeQuality}
          anchorRef={qualityRef}
          placement="top-start"
          role="menu"
          dense
        >
          <ScreenShareQualityMenu onDone={closeQuality} />
        </Popover>
      </div>
    </>
  );

  const footer = (
    <>
      <Button variant="secondary" onClick={() => finish(null)}>
        {t('common.cancel')}
      </Button>
      <Button variant="primary" disabled={!chosen} onClick={() => finish(chosen)}>
        {t('desktopPicker.share')}
      </Button>
    </>
  );

  return { load, finish, body, footer };
}
