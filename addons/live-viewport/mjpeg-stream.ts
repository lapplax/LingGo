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

const CRLF_BYTES = new Uint8Array([13, 10]);

function buildPartHeader(length: number, contentType: string, boundary: string): Uint8Array {
  return Buffer.from(
    `--${boundary}\r\nContent-Type: ${contentType}\r\nContent-Length: ${length}\r\n\r\n`,
    "ascii"
  );
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0 || signal.aborted) return Promise.resolve();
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
 * - 分片直推 Uint8Array 视图，避免每帧 Buffer.concat 整帧内存拷贝，并扣减抓帧耗时维持稳定帧率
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
      const enqueueFrame = (frame: Buffer, contentType: string): boolean => {
        if (closed || signal.aborted) return false;
        try {
          controller.enqueue(buildPartHeader(frame.length, contentType, boundary));
          controller.enqueue(new Uint8Array(frame.buffer, frame.byteOffset, frame.byteLength));
          controller.enqueue(CRLF_BYTES);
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
        enqueueFrame(initial.buffer, initial.contentType ?? "image/png");
      }

      while (!closed && !signal.aborted) {
        const busy = options.isBusy ? await options.isBusy() : false;
        if (busy) {
          const disk = await options.getDiskFrame();
          if (disk && disk.updatedAt !== lastDiskUpdatedAt) {
            lastDiskUpdatedAt = disk.updatedAt;
            enqueueFrame(disk.buffer, disk.contentType ?? "image/png");
          }
          await sleep(busyWaitMs, signal);
          continue;
        }

        const captureStartMs = Date.now();
        const live = await options.captureLiveFrame();
        if (live) {
          if (!enqueueFrame(live.buffer, live.contentType ?? "image/png")) {
            break;
          }
          const elapsedMs = Date.now() - captureStartMs;
          const remainingMs = Math.max(0, intervalMs - elapsedMs);
          if (remainingMs > 0) {
            await sleep(remainingMs, signal);
          }
        } else {
          const disk = await options.getDiskFrame();
          if (disk && disk.updatedAt !== lastDiskUpdatedAt) {
            lastDiskUpdatedAt = disk.updatedAt;
            enqueueFrame(disk.buffer, disk.contentType ?? "image/png");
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
