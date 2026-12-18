/**
 * LingGo 视觉与动效层统一入口（纯前端组件，零 AI 业务依赖、零路由框架依赖）
 *
 * 适合仅需要灵构点阵风格与动效的项目（如独立前端应用）按需引入；
 * 后续若接入完整 AI 助手，直接复用于同一套视觉语言即可。
 */
export {
  default as LingGoDotPerimeterOverlay,
  type DotPerimeterOverlayProps,
} from './LingGoDotPerimeterOverlay';

export {
  default as LingGoDotWipeOverlay,
  DotWipeOverlay,
  DOT_WIPE_EVENT,
  DOT_TRANSITION_MS,
  triggerDotWipe,
  type LingGoDotWipeOverlayProps,
} from './LingGoDotWipeOverlay';

export {
  default as LingGoDotTransitionShell,
  LingGoDynamicSkeletonOverlay,
  DotTransitionProvider,
  useDotTransition,
  useDotMatrixLoadingState,
  HexDotWaveCanvas,
  DotSkeletonBox,
  FloatingDotSyncPill,
  DotMatrixInlineLoader,
  type LingGoDynamicSkeletonOverlayProps,
  type LingGoDotTransitionShellProps,
} from './LingGoDynamicSkeleton';

export { default as LingGoMark } from './LingGoMark';
