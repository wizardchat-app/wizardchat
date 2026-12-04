import { useAtom } from 'jotai';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MagnifyingGlassMinusIcon, MagnifyingGlassPlusIcon } from '@phosphor-icons/react';
import { imageCropAtom } from '@/app/store/atoms';
import { Modal } from '@/app/components/Modal/Modal';
import { Button } from '@/app/components/Button/Button';
import * as sliderCss from '@/app/components/Slider/Slider.css';
import * as css from './ImageCropModal.css';

const STAGE = 300;
const MAX_ZOOM = 4;
const MAX_OUTPUT = 1024;

interface Size {
  width: number;
  height: number;
}

interface Point {
  x: number;
  y: number;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function ImageCropModal() {
  const { t } = useTranslation();
  const [state, setState] = useAtom(imageCropAtom);
  const [size, setSize] = useState<Size | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 });
  const image = useRef<HTMLImageElement | null>(null);
  const drag = useRef<{ pointer: number; start: Point; from: Point } | null>(null);

  // The whole image fits the stage; the crop touches its short sides at the lowest zoom
  const fitScale = size ? STAGE / Math.max(size.width, size.height) : 1;
  const crop = size ? Math.min(size.width, size.height) * fitScale : STAGE;
  const cropStart = (STAGE - crop) / 2;
  const scale = fitScale * zoom;

  /** Keeps the crop area inside the image */
  const clampOffset = useCallback(
    (next: Point, at: number): Point => {
      if (!size) return next;
      return {
        x: clamp(next.x, cropStart + crop - size.width * at, cropStart),
        y: clamp(next.y, cropStart + crop - size.height * at, cropStart),
      };
    },
    [size, crop, cropStart]
  );

  useEffect(() => {
    setSize(null);
    setZoom(1);
    if (!state.open || !state.src) return;
    const img = new Image();
    img.onload = () => {
      image.current = img;
      const natural = { width: img.naturalWidth, height: img.naturalHeight };
      const fit = STAGE / Math.max(natural.width, natural.height);
      setSize(natural);
      setOffset({
        x: (STAGE - natural.width * fit) / 2,
        y: (STAGE - natural.height * fit) / 2,
      });
    };
    img.src = state.src;
  }, [state.open, state.src]);

  const zoomTo = useCallback(
    (next: number, anchor: Point = { x: STAGE / 2, y: STAGE / 2 }) => {
      if (!size) return;
      const target = clamp(next, 1, MAX_ZOOM);
      const before = fitScale * zoom;
      const after = fitScale * target;
      setZoom(target);
      setOffset((current) =>
        clampOffset(
          {
            x: anchor.x - ((anchor.x - current.x) / before) * after,
            y: anchor.y - ((anchor.y - current.y) / before) * after,
          },
          after
        )
      );
    },
    [size, fitScale, zoom, clampOffset]
  );

  const close = (blob: Blob | null) => {
    state.resolve?.(blob);
    setState({ open: false });
  };

  const apply = () => {
    const img = image.current;
    if (!img || !size) return;
    const sourceSize = crop / scale;
    const output = Math.max(1, Math.round(Math.min(MAX_OUTPUT, sourceSize)));
    const canvas = document.createElement('canvas');
    canvas.width = output;
    canvas.height = output;
    const context = canvas.getContext('2d');
    if (!context) return close(null);
    context.imageSmoothingQuality = 'high';
    context.drawImage(
      img,
      (cropStart - offset.x) / scale,
      (cropStart - offset.y) / scale,
      sourceSize,
      sourceSize,
      0,
      0,
      output,
      output
    );
    const keepAlpha = state.type === 'image/png' || state.type === 'image/webp';
    canvas.toBlob((blob) => close(blob), keepAlpha ? 'image/png' : 'image/jpeg', 0.9);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { pointer: e.pointerId, start: { x: e.clientX, y: e.clientY }, from: offset };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.pointer !== e.pointerId) return;
    setOffset(
      clampOffset(
        {
          x: current.from.x + e.clientX - current.start.x,
          y: current.from.y + e.clientY - current.start.y,
        },
        scale
      )
    );
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointer === e.pointerId) drag.current = null;
  };

  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    zoomTo(zoom * Math.exp(-e.deltaY / 500), { x: e.clientX - rect.left, y: e.clientY - rect.top });
  };

  return (
    <Modal
      open={state.open}
      onClose={() => close(null)}
      title={t('imageCrop.title')}
      size="sm"
      zIndex={8000}
      footer={
        <>
          <Button variant="secondary" size="md" onClick={() => close(null)}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" size="md" onClick={apply} disabled={!size}>
            {t('common.apply')}
          </Button>
        </>
      }
    >
      <div className={css.body}>
        <div
          className={css.stage}
          style={{ width: STAGE, height: STAGE }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onWheel={onWheel}
        >
          {size && state.src && (
            <>
              <img
                className={css.image}
                src={state.src}
                alt=""
                draggable={false}
                style={{
                  width: size.width * scale,
                  height: size.height * scale,
                  transform: `translate(${offset.x}px, ${offset.y}px)`,
                }}
              />
              <div
                className={state.shape === 'rounded' ? css.maskRounded : css.maskCircle}
                style={{ left: cropStart, top: cropStart, width: crop, height: crop }}
                aria-hidden
              />
            </>
          )}
        </div>
        <p className={css.hint}>{t('imageCrop.hint')}</p>
        <div className={css.zoomRow}>
          <button
            type="button"
            className={css.zoomButton}
            onClick={() => zoomTo(zoom / 1.25)}
            aria-label={t('mediaLightbox.zoomOut')}
          >
            <MagnifyingGlassMinusIcon size={20} />
          </button>
          <input
            type="range"
            className={sliderCss.input}
            min={1}
            max={MAX_ZOOM}
            step={0.01}
            value={zoom}
            onChange={(e) => zoomTo(Number(e.target.value))}
            aria-label={t('imageCrop.zoom')}
            aria-valuetext={`${Math.round(zoom * 100)}%`}
          />
          <button
            type="button"
            className={css.zoomButton}
            onClick={() => zoomTo(zoom * 1.25)}
            aria-label={t('mediaLightbox.zoomIn')}
          >
            <MagnifyingGlassPlusIcon size={20} />
          </button>
        </div>
      </div>
    </Modal>
  );
}
