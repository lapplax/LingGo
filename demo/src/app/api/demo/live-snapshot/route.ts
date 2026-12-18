import sharp from 'sharp';

export const dynamic = 'force-dynamic';

export async function renderLiveFrameJpeg(frameIndex = 0): Promise<Buffer> {
  const now = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  const pulseX = 160 + ((frameIndex * 72) % 920);
  const svg = `<svg width="1280" height="720" xmlns="http://www.w3.org/2000/svg">
    <rect width="1280" height="720" fill="#0d0d0c"/>
    <g stroke="#1f1f1c" stroke-width="1">
      <line x1="0" y1="180" x2="1280" y2="180"/>
      <line x1="0" y1="360" x2="1280" y2="360"/>
      <line x1="0" y1="540" x2="1280" y2="540"/>
      <line x1="320" y1="0" x2="320" y2="720"/>
      <line x1="640" y1="0" x2="640" y2="720"/>
      <line x1="960" y1="0" x2="960" y2="720"/>
    </g>
    <rect x="44" y="38" width="290" height="50" rx="25" fill="#171715" stroke="#33332e"/>
    <circle cx="74" cy="63" r="8" fill="${frameIndex % 2 === 0 ? '#22c55e' : '#4ade80'}"/>
    <text x="96" y="70" font-family="sans-serif" font-size="22" font-weight="600" fill="#f5f5f4">LIVE · ${now}</text>
    <text x="1236" y="70" text-anchor="end" font-family="monospace" font-size="20" fill="#a8a29e">FRAME #${frameIndex} · 1920x1080</text>
    <rect x="96" y="160" width="1088" height="380" rx="18" fill="#141412" stroke="#2c2c27" stroke-width="2"/>
    <text x="640" y="290" text-anchor="middle" font-family="sans-serif" font-size="44" font-weight="700" fill="#fafaf9">LingGo Live Viewport Addon</text>
    <text x="640" y="346" text-anchor="middle" font-family="sans-serif" font-size="24" fill="#a8a29e">Click anywhere inside this viewport to pick logical (x, y) coordinates</text>
    <rect x="${pulseX}" y="420" width="180" height="54" rx="12" fill="#2563eb"/>
    <text x="${pulseX + 90}" y="454" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="600" fill="#ffffff">TARGET</text>
    <rect x="96" y="590" width="320" height="72" rx="12" fill="#171715" stroke="#2f2f2b"/>
    <text x="124" y="634" font-family="monospace" font-size="22" fill="#d6d3d1">Mode: MJPEG / Snapshot</text>
    <rect x="444" y="590" width="392" height="72" rx="12" fill="#171715" stroke="#2f2f2b"/>
    <text x="472" y="634" font-family="monospace" font-size="22" fill="#d6d3d1">Safe Lock: Yields on pending</text>
    <rect x="864" y="590" width="320" height="72" rx="12" fill="#171715" stroke="#2f2f2b"/>
    <text x="892" y="634" font-family="monospace" font-size="22" fill="#60a5fa">Click Pick Enabled</text>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 80 }).toBuffer();
}

export async function GET() {
  const buf = await renderLiveFrameJpeg(Math.floor(Date.now() / 1000) % 1000);
  return new Response(new Uint8Array(buf), {
    status: 200,
    headers: {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    },
  });
}
