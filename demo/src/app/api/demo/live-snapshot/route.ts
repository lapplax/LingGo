import { renderLiveFrameJpeg } from '@/lib/demo-live-frame';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const theme = new URL(req.url).searchParams.get('theme') === 'light' ? 'light' : 'dark';
  const buf = await renderLiveFrameJpeg(Math.floor(Date.now() / 1000) % 1000, theme);
  return new Response(new Uint8Array(buf), {
    status: 200,
    headers: {
      'Content-Type': 'image/jpeg',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    },
  });
}
