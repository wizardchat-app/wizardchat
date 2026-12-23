export const SCREEN_SHARE_HEIGHTS = [720, 1080, 1440] as const;
export const SCREEN_SHARE_FPS = [15, 30, 60] as const;
export const SCREEN_SHARE_MBPS = [1, 2, 3, 5, 8, 10, 12, 15] as const;

export type ScreenShareHeight = (typeof SCREEN_SHARE_HEIGHTS)[number];
export type ScreenShareFps = (typeof SCREEN_SHARE_FPS)[number];

export interface ScreenShareQuality {
  height: ScreenShareHeight;
  fps: ScreenShareFps;
  mbps: number;
}

export interface CustomScreenShareQuality {
  height: ScreenShareHeight;
  fps: ScreenShareFps;
  /** null picks one that fits the resolution and frame rate */
  mbps: number | null;
}

const AUTOMATIC_MBPS: Record<ScreenShareHeight, Record<ScreenShareFps, number>> = {
  720: { 15: 1.5, 30: 2, 60: 4 },
  1080: { 15: 2.5, 30: 5, 60: 8 },
  1440: { 15: 5, 30: 8, 60: 12 },
};

export const automaticMbps = (height: ScreenShareHeight, fps: ScreenShareFps) =>
  AUTOMATIC_MBPS[height][fps];

const preset = (height: ScreenShareHeight, fps: ScreenShareFps): ScreenShareQuality => ({
  height,
  fps,
  mbps: automaticMbps(height, fps),
});

export const SCREEN_SHARE_PRESETS = {
  dataSaver: preset(720, 30),
  standard: preset(1080, 30),
  text: preset(1440, 15),
  smooth: preset(1080, 60),
};

export type ScreenSharePreset = keyof typeof SCREEN_SHARE_PRESETS;

export interface ScreenShareSetting {
  selected: ScreenSharePreset | 'custom';
  custom: CustomScreenShareQuality;
}

export function screenShareQuality({ selected, custom }: ScreenShareSetting): ScreenShareQuality {
  if (selected !== 'custom') return SCREEN_SHARE_PRESETS[selected];
  return { ...custom, mbps: custom.mbps ?? automaticMbps(custom.height, custom.fps) };
}
