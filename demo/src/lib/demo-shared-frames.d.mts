export type DemoTheme = 'light' | 'dark';

export interface LiveViewportSvgOptions {
  frameIndex?: number;
  theme?: DemoTheme | string | null;
  runtimeLabel?: string;
}

export function normalizeDemoTheme(value: unknown): DemoTheme;

export function renderLiveViewportSvg(options?: LiveViewportSvgOptions): string;

export const DEMO_VISION_SAMPLE_URLS: {
  readonly designUrl: string;
  readonly diffUrl: string;
  readonly ctaSliceUrl: string;
  readonly badgeSliceUrl: string;
};

export const DEMO_VISION_SAMPLE_SVGS: {
  readonly designSvg: string;
  readonly diffSvg: string;
};
