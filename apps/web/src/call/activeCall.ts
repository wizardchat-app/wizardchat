import type { CallMedia } from './media';

export type ActiveCall = { [K in keyof CallMedia]: CallMedia[K] } & {
  readonly inBrowser?: boolean;
  showWindow?(): void;
};
