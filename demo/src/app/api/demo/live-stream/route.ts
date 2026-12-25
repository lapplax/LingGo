import { renderLiveFrameJpeg } from '@/lib/demo-live-frame';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request) {
  const theme = new URL(req.url).searchParams.get('theme') === 'light' ? 'light' : 'dark';
  const boundary = 'linggo-frame';
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | null = null;
  let closed = false;
  let frameIndex = 0;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const pushFrame = async () => {
        if (closed) return;
        try {
          const jpg = await renderLiveFrameJpeg(frameIndex++, theme);
          if (closed) return;
          const header = encoder.encode(
            `--${boundary}\r\nContent-Type: image/jpeg\r\nContent-Length: ${jpg.length}\r\n\r\n`
          );
          const footer = encoder.encode('\r\n');
          controller.enqueue(header);
          controller.enqueue(new Uint8Array(jpg));
          controller.enqueue(footer);
        } catch {
          closed = true;
          if (timer) clearInterval(timer);
          try {
            controller.close();
          } catch {
            // already closed
          }
        }
      };

      await pushFrame();
      timer = setInterval(() => {
        void pushFrame();
      }, 650);

      req.signal.addEventListener('abort', () => {
        closed = true;
        if (timer) clearInterval(timer);
        try {
          controller.close();
        } catch {
          // already closed
        }
      });
    },
    cancel() {
      closed = true;
      if (timer) clearInterval(timer);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': `multipart/x-mixed-replace; boundary=${boundary}`,
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      Connection: 'keep-alive',
    },
  });
}
