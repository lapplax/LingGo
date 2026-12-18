export interface ClientMeasuredRectPx {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ClientMeasuredElement {
  key: string;
  widgetId?: string;
  widgetType?: string;
  part?: string;
  slideIndex?: number;
  active?: boolean;
  rectPx: ClientMeasuredRectPx;
}

export interface ClientInteractionCheck {
  action: string;
  passed: boolean;
  detail: string;
}

export interface ClientVerifyResultPayload {
  ok: boolean;
  error?: string;
  target: string;
  viewportWidthPx: number;
  containerSizePx?: { width: number; height: number };
  elements: ClientMeasuredElement[];
  screenshotDataUrl?: string;
  interactions?: ClientInteractionCheck[];
}

interface PendingVerifyEntry {
  ownerSub: string;
  siteId: number;
  resolve: (payload: ClientVerifyResultPayload) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const globalStore = globalThis as typeof globalThis & {
  __linggoClientVerifyBroker?: Map<string, PendingVerifyEntry>;
};

function getBrokerMap(): Map<string, PendingVerifyEntry> {
  if (!globalStore.__linggoClientVerifyBroker) {
    globalStore.__linggoClientVerifyBroker = new Map();
  }
  return globalStore.__linggoClientVerifyBroker;
}

export function createClientVerifyWaiter(params: {
  requestId: string;
  ownerSub: string;
  siteId: number;
  timeoutMs?: number;
}): Promise<ClientVerifyResultPayload> {
  const map = getBrokerMap();
  const timeoutMs = params.timeoutMs ?? 25_000;

  return new Promise<ClientVerifyResultPayload>((resolve, reject) => {
    const timer = setTimeout(() => {
      map.delete(params.requestId);
      reject(new Error('等待后台浏览器回传实测结果超时（25s），请确认编辑器页面处于打开状态。'));
    }, timeoutMs);

    map.set(params.requestId, {
      ownerSub: params.ownerSub,
      siteId: params.siteId,
      resolve,
      reject,
      timer,
    });
  });
}

export function resolveClientVerifyWaiter(params: {
  requestId: string;
  ownerSub: string;
  siteId: number;
  payload: ClientVerifyResultPayload;
}): { ok: boolean; reason?: string } {
  const map = getBrokerMap();
  const entry = map.get(params.requestId);
  if (!entry) {
    return { ok: false, reason: '未找到对应的验收请求或已超时' };
  }
  if (entry.ownerSub !== params.ownerSub || entry.siteId !== params.siteId) {
    return { ok: false, reason: '验收请求归属校验失败' };
  }
  clearTimeout(entry.timer);
  map.delete(params.requestId);
  entry.resolve(params.payload);
  return { ok: true };
}
