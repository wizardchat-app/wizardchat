import { useAtom, useAtomValue } from 'jotai';
import { useTranslation } from 'react-i18next';
import { CheckIcon } from '@phosphor-icons/react';
import {
  SCREEN_SHARE_FPS,
  SCREEN_SHARE_HEIGHTS,
  SCREEN_SHARE_MBPS,
  SCREEN_SHARE_PRESETS,
  automaticMbps,
  screenShareQuality,
  type CustomScreenShareQuality,
  type ScreenSharePreset,
  type ScreenShareSetting,
} from '@/call/screenShareQuality';
import { callSessionAtom, screenShareSettingAtom } from '@/app/store/atoms/call';
import { ChoiceRow, useFlyout } from './DeviceMenu';
import * as css from './DeviceMenu.css';

const PRESETS = Object.keys(SCREEN_SHARE_PRESETS) as ScreenSharePreset[];
const AUTOMATIC = 'automatic';

function QualityItem({
  label,
  detail,
  checked,
  onClick,
}: {
  label: string;
  detail: string;
  checked: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={checked}
      className={css.item}
      onClick={onClick}
    >
      <span className={css.rowText}>
        <span className={css.itemLabel}>{label}</span>
        <span className={css.rowCurrent}>{detail}</span>
      </span>
      {checked && <CheckIcon size={16} weight="bold" className={css.check} />}
    </button>
  );
}

export function ScreenShareQualityMenu({ onDone }: { onDone: () => void }) {
  const { t, i18n } = useTranslation();
  const session = useAtomValue(callSessionAtom);
  const [setting, setSetting] = useAtom(screenShareSettingAtom);
  const flyout = useFlyout();
  const { selected, custom } = setting;

  const apply = (next: ScreenShareSetting) => {
    setSetting(next);
    void session?.setScreenShareQuality(screenShareQuality(next));
  };
  const change = (patch: Partial<CustomScreenShareQuality>) =>
    apply({ selected: 'custom', custom: { ...custom, ...patch } });

  const detail = ({ height, fps }: { height: number; fps: number }) =>
    t('call.streamQuality', { height, fps });
  const mbps = (value: number) =>
    t('call.shareQuality.mbps', { value: value.toLocaleString(i18n.language) });

  return (
    <div className={css.menu} role="group" aria-label={t('call.shareQuality.title')}>
      {PRESETS.map((preset) => (
        <QualityItem
          key={preset}
          label={t(`call.shareQuality.${preset}`)}
          detail={detail(SCREEN_SHARE_PRESETS[preset])}
          checked={selected === preset}
          onClick={() => {
            apply({ selected: preset, custom });
            onDone();
          }}
        />
      ))}
      <div className={css.divider} role="separator" />
      <QualityItem
        label={t('call.shareQuality.custom')}
        detail={detail(custom)}
        checked={selected === 'custom'}
        onClick={() => change({})}
      />
      {selected === 'custom' && (
        <>
          <ChoiceRow
            heading={t('call.shareQuality.resolution')}
            options={SCREEN_SHARE_HEIGHTS.map((height) => ({
              value: String(height),
              label: `${height}p`,
            }))}
            selected={String(custom.height)}
            {...flyout('resolution')}
            onSelect={(value) =>
              change({ height: SCREEN_SHARE_HEIGHTS.find((height) => String(height) === value) })
            }
          />
          <ChoiceRow
            heading={t('call.streamFrameRate')}
            options={SCREEN_SHARE_FPS.map((fps) => ({
              value: String(fps),
              label: t('call.streamFps', { fps }),
            }))}
            selected={String(custom.fps)}
            {...flyout('fps')}
            onSelect={(value) =>
              change({ fps: SCREEN_SHARE_FPS.find((fps) => String(fps) === value) })
            }
          />
          <ChoiceRow
            heading={t('call.shareQuality.maxBitrate')}
            options={[
              {
                value: AUTOMATIC,
                label: t('call.shareQuality.automatic', {
                  bitrate: mbps(automaticMbps(custom.height, custom.fps)),
                }),
              },
              ...SCREEN_SHARE_MBPS.map((value) => ({ value: String(value), label: mbps(value) })),
            ]}
            selected={custom.mbps === null ? AUTOMATIC : String(custom.mbps)}
            {...flyout('bitrate')}
            onSelect={(value) => change({ mbps: value === AUTOMATIC ? null : Number(value) })}
          />
        </>
      )}
    </div>
  );
}
