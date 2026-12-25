export function normalizeDemoTheme(value) {
  return value === 'light' ? 'light' : 'dark';
}

export function renderLiveViewportSvg({
  frameIndex = 0,
  theme = 'dark',
  runtimeLabel = 'Local Node',
} = {}) {
  const isLight = normalizeDemoTheme(theme) === 'light';
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  const pulseX = 200 + ((frameIndex * 53) % 900);
  const loadPct = 18 + ((frameIndex * 7) % 45);
  const p = isLight
    ? {
        bgStart: '#f8fafc',
        bgEnd: '#f1f5f9',
        dot: '#0f172a',
        dotOpacity: '0.08',
        cardFill: '#ffffff',
        cardFillOpacity: '1',
        cardStroke: '#e2e8f0',
        cardStrokeOpacity: '1',
        leftFill: '#ffffff',
        leftFillOpacity: '1',
        leftStroke: '#2563eb',
        leftStrokeOpacity: '0.28',
        trackFill: '#f8fafc',
        trackFillOpacity: '1',
        trackStroke: '#e2e8f0',
        trackStrokeOpacity: '1',
        title: '#0f172a',
        muted: '#475569',
        telemetry: '#334155',
        pulse: '#2563eb',
        pulseRing: '#3b82f6',
        btnFill: '#2563eb',
        btnText: '#ffffff',
        statusFill: '#ecfdf5',
        statusFillOpacity: '1',
        statusStroke: '#10b981',
        statusText: '#047857',
      }
    : {
        bgStart: '#0b0c10',
        bgEnd: '#171923',
        dot: '#ffffff',
        dotOpacity: '0.08',
        cardFill: '#ffffff',
        cardFillOpacity: '0.05',
        cardStroke: '#ffffff',
        cardStrokeOpacity: '0.12',
        leftFill: '#0f172a',
        leftFillOpacity: '0.75',
        leftStroke: '#3b82f6',
        leftStrokeOpacity: '0.35',
        trackFill: '#ffffff',
        trackFillOpacity: '0.04',
        trackStroke: '#ffffff',
        trackStrokeOpacity: '0.08',
        title: '#f8fafc',
        muted: '#94a3b8',
        telemetry: '#cbd5e1',
        pulse: '#3b82f6',
        pulseRing: '#60a5fa',
        btnFill: '#2563eb',
        btnText: '#ffffff',
        statusFill: '#10b981',
        statusFillOpacity: '0.15',
        statusStroke: '#10b981',
        statusText: '#34d399',
      };

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1920 1080">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${p.bgStart}"/>
      <stop offset="100%" stop-color="${p.bgEnd}"/>
    </linearGradient>
    <pattern id="dots" width="32" height="32" patternUnits="userSpaceOnUse">
      <circle cx="4" cy="4" r="1.4" fill="${p.dot}" fill-opacity="${p.dotOpacity}"/>
    </pattern>
  </defs>
  <rect width="1920" height="1080" fill="url(#bg)"/>
  <rect width="1920" height="1080" fill="url(#dots)"/>
  <rect x="84" y="76" width="1752" height="110" rx="18" fill="${p.cardFill}" fill-opacity="${p.cardFillOpacity}" stroke="${p.cardStroke}" stroke-opacity="${p.cardStrokeOpacity}"/>
  <circle cx="144" cy="131" r="11" fill="#10b981"/>
  <text x="174" y="140" font-family="sans-serif" font-size="34" font-weight="700" fill="${p.title}">LingGo Live Viewport · ${runtimeLabel}</text>
  <text x="1780" y="139" text-anchor="end" font-family="monospace" font-size="24" fill="${p.muted}">${now} · FRAME #${frameIndex}</text>
  <rect x="84" y="226" width="1140" height="760" rx="22" fill="${p.leftFill}" fill-opacity="${p.leftFillOpacity}" stroke="${p.leftStroke}" stroke-opacity="${p.leftStrokeOpacity}" stroke-width="2"/>
  <text x="140" y="320" font-family="sans-serif" font-size="42" font-weight="700" fill="${p.title}">LingGo Live Viewport Telemetry</text>
  <text x="140" y="376" font-family="sans-serif" font-size="24" fill="${p.muted}">点击任意位置拾取 1920×1080 逻辑坐标，兼容静态快照降级与大图预览</text>
  <rect x="140" y="450" width="1028" height="220" rx="16" fill="${p.trackFill}" fill-opacity="${p.trackFillOpacity}" stroke="${p.trackStroke}" stroke-opacity="${p.trackStrokeOpacity}"/>
  <circle cx="${pulseX}" cy="560" r="24" fill="${p.pulse}"/>
  <circle cx="${pulseX}" cy="560" r="46" fill="none" stroke="${p.pulseRing}" stroke-width="2" stroke-opacity="0.45"/>
  <text x="144" y="756" font-family="monospace" font-size="22" fill="${p.telemetry}">Runtime: ${runtimeLabel}  |  Load: ${loadPct}%  |  Registry Ref: v1.8.0</text>
  <rect x="1264" y="226" width="572" height="760" rx="22" fill="${p.cardFill}" fill-opacity="${p.cardFillOpacity}" stroke="${p.cardStroke}" stroke-opacity="${p.cardStrokeOpacity}"/>
  <text x="1312" y="310" font-family="sans-serif" font-size="30" font-weight="700" fill="${p.title}">控制校验面板</text>
  <rect x="1312" y="368" width="476" height="96" rx="14" fill="${p.btnFill}"/>
  <text x="1550" y="426" text-anchor="middle" font-family="sans-serif" font-size="28" font-weight="600" fill="${p.btnText}">开始视觉定位采样</text>
  <rect x="1312" y="494" width="476" height="96" rx="14" fill="${p.statusFill}" fill-opacity="${p.statusFillOpacity}" stroke="${p.statusStroke}"/>
  <text x="1550" y="552" text-anchor="middle" font-family="sans-serif" font-size="26" font-weight="600" fill="${p.statusText}">STATUS: READY</text>
</svg>`;
}

export const DEMO_VISION_SAMPLE_URLS = {
  designUrl: '/uploads/demo-samples/design.png',
  diffUrl: '/uploads/demo-samples/screenshot-diff.png',
  ctaSliceUrl: '/uploads/demo-samples/slice-cta.png',
  badgeSliceUrl: '/uploads/demo-samples/slice-badge.png',
};

export const DEMO_VISION_SAMPLE_SVGS = {
  designSvg: `<svg width="640" height="360" xmlns="http://www.w3.org/2000/svg">
    <rect width="640" height="360" fill="#111110"/>
    <rect x="28" y="24" width="584" height="56" rx="12" fill="#1e1e1c" stroke="#3a3a36"/>
    <text x="52" y="59" font-family="sans-serif" font-size="22" font-weight="700" fill="#f5f5f4">LingGo Vision Lab</text>
    <rect x="468" y="38" width="124" height="28" rx="14" fill="#2563eb"/>
    <text x="530" y="57" text-anchor="middle" font-family="sans-serif" font-size="13" fill="#ffffff">LIVE READY</text>
    <rect x="28" y="104" width="380" height="224" rx="14" fill="#181816" stroke="#2f2f2b"/>
    <text x="56" y="156" font-family="sans-serif" font-size="28" font-weight="700" fill="#ffffff">1px Precision Match</text>
    <text x="56" y="192" font-family="sans-serif" font-size="15" fill="#a8a29e">Sharp + Pixelmatch deterministic verification</text>
    <rect x="56" y="244" width="160" height="48" rx="10" fill="#2563eb"/>
    <text x="136" y="274" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="600" fill="#ffffff">START CHECK</text>
    <rect x="432" y="104" width="180" height="224" rx="14" fill="#181816" stroke="#2f2f2b"/>
    <circle cx="522" cy="186" r="40" fill="#0f172a" stroke="#3b82f6" stroke-width="4"/>
    <text x="522" y="193" text-anchor="middle" font-family="sans-serif" font-size="20" font-weight="700" fill="#60a5fa">OK</text>
    <text x="522" y="268" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#d6d3d1">Baseline Frame</text>
  </svg>`,
  diffSvg: `<svg width="640" height="360" xmlns="http://www.w3.org/2000/svg">
    <rect width="640" height="360" fill="#111110"/>
    <rect x="28" y="24" width="584" height="56" rx="12" fill="#1e1e1c" stroke="#3a3a36"/>
    <text x="52" y="59" font-family="sans-serif" font-size="22" font-weight="700" fill="#f5f5f4">LingGo Vision Lab</text>
    <rect x="468" y="38" width="124" height="28" rx="14" fill="#16a34a"/>
    <text x="530" y="57" text-anchor="middle" font-family="sans-serif" font-size="13" fill="#ffffff">LIVE READY</text>
    <rect x="28" y="104" width="380" height="224" rx="14" fill="#181816" stroke="#2f2f2b"/>
    <text x="56" y="156" font-family="sans-serif" font-size="28" font-weight="700" fill="#ffffff">1px Precision Match</text>
    <text x="56" y="192" font-family="sans-serif" font-size="15" fill="#a8a29e">Sharp + Pixelmatch deterministic verification</text>
    <rect x="66" y="244" width="160" height="48" rx="10" fill="#2563eb"/>
    <text x="146" y="274" text-anchor="middle" font-family="sans-serif" font-size="16" font-weight="600" fill="#ffffff">START CHECK</text>
    <rect x="432" y="104" width="180" height="224" rx="14" fill="#181816" stroke="#2f2f2b"/>
    <circle cx="522" cy="186" r="40" fill="#0f172a" stroke="#3b82f6" stroke-width="4"/>
    <text x="522" y="193" text-anchor="middle" font-family="sans-serif" font-size="20" font-weight="700" fill="#60a5fa">OK</text>
    <text x="522" y="268" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#d6d3d1">Shifted +10px</text>
  </svg>`,
};
