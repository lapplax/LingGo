export interface DiskFrameSnapshot {
  buffer: Buffer;
  updatedAt: string;
  contentType?: string;
}

export interface MjpegStreamOptions {
  /** 读取磁盘最新帧（用于首帧秒开与锁让路期间回退） */
  getDiskFrame: () => Promise<DiskFrameSnapshot | null>;
  /** 抓取实时帧（例如通过 ADB screencap），失败时返回 null */
  captureLiveFrame: () => Promise<{ buffer: Buffer; contentType?: string } | null>;
  /** 是否存在独占锁（如 pending.json），返回 true 时自动让路不抢硬件/ADB */
  isBusy?: () => Promise<boolean>;
  /** 正常抓帧间隔（毫秒），默认 350ms */
  intervalMs?: number;
  /** 锁让路期间检查间隔（毫秒），默认 1000ms */
  busyWaitMs?: number;
  /** 抓帧失败重试间隔（毫秒），默认 1200ms */
  retryWaitMs?: number;
  boundary?: string;
}

function buildChunk(frame: Buffer, contentType: string, boundary: string): Buffer {
  const header = Buffer.from(
    `--${boundary}\r\nContent-Type: ${contentType}\r\nContent-Length: ${frame.length}\r\n\r\n`,
    "ascii"
  );
  return Buffer.concat([header, frame, Buffer.from("\r\n", "ascii")]);
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * 创建按需 MJPEG 直播流 HTTP Response（适用于 Next.js App Router Route Handler）
 * - 客户端连上才开始抓帧，断开立刻停止
 * - 首帧优先发磁盘最新截图实现秒开
 * - isBusy() 为 true 时自动让路，改读磁盘帧不抢设备锁
 */
export function createMjpegStreamResponse(
  signal: AbortSignal,
  options: MjpegStreamOptions
): Response {
  const boundary = options.boundary ?? "frame";
  const intervalMs = options.intervalMs ?? 350;
  const busyWaitMs = options.busyWaitMs ?? 1000;
  const retryWaitMs = options.retryWaitMs ?? 1200;
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const safeEnqueue = (chunk: Buffer) => {
        if (closed || signal.aborted) return false;
        try {
          controller.enqueue(new Uint8Array(chunk));
          return true;
        } catch {
          closed = true;
          return false;
        }
      };

      const safeClose = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // ignore
        }
      };

      signal.addEventListener("abort", safeClose, { once: true });

      let lastDiskUpdatedAt = "";
      const initial = await options.getDiskFrame();
      if (initial) {
        lastDiskUpdatedAt = initial.updatedAt;
        safeEnqueue(buildChunk(initial.buffer, initial.contentType ?? "image/png", boundary));
      }

      while (!closed && !signal.aborted) {
        const busy = options.isBusy ? await options.isBusy() : false;
        if (busy) {
          const disk = await options.getDiskFrame();
          if (disk && disk.updatedAt !== lastDiskUpdatedAt) {
            lastDiskUpdatedAt = disk.updatedAt;
            safeEnqueue(buildChunk(disk.buffer, disk.contentType ?? "image/png", boundary));
          }
          await sleep(busyWaitMs, signal);
          continue;
        }

        const live = await options.captureLiveFrame();
        if (live) {
          if (!safeEnqueue(buildChunk(live.buffer, live.contentType ?? "image/png", boundary))) {
            break;
          }
          await sleep(intervalMs, signal);
        } else {
          const disk = await options.getDiskFrame();
          if (disk && disk.updatedAt !== lastDiskUpdatedAt) {
            lastDiskUpdatedAt = disk.updatedAt;
            safeEnqueue(buildChunk(disk.buffer, disk.contentType ?? "image/png", boundary));
          }
          await sleep(retryWaitMs, signal);
        }
      }

      safeClose();
    },
    cancel() {
      closed = true;
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": `multipart/x-mixed-replace; boundary=${boundary}`,
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      Pragma: "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
