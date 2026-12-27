import { useEffect, useRef } from 'react';

type Layer = { onEscape: () => void };

const layers: Layer[] = [];

window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  if (e.repeat) {
    e.preventDefault();
    return;
  }
  const top = layers.at(-1);
  if (!top) return;
  e.preventDefault();
  top.onEscape();
});

export function useEscape(active: boolean, onEscape: () => void): void {
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  useEffect(() => {
    if (!active) return;
    const layer: Layer = { onEscape: () => onEscapeRef.current() };
    layers.push(layer);
    return () => {
      layers.splice(layers.indexOf(layer), 1);
    };
  }, [active]);
}
