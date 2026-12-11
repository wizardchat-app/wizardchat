import { luminance, mix } from './customTheme';

const HEX = /^#[0-9a-f]{6}$/i;

export const isHexColor = (color: string) => HEX.test(color);

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

export function readableOn(color: string, background: string, min = 4.5): string {
  if (!isHexColor(color) || !isHexColor(background)) return color;
  const toward = luminance(background) < 0.2 ? '#ffffff' : '#000000';
  let shown = color.toLowerCase();
  for (let i = 0; i < 20 && contrast(shown, background) < min; i++) {
    shown = mix(shown, toward, 0.1);
  }
  return shown;
}
