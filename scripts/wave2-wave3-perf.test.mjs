import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function findConsumerNodeModules(pkgNames) {
  const candidates = [
    path.join(REPO_ROOT, 'demo'),
    path.join(REPO_ROOT, 'examples', 'nextjs-production'),
  ];
  for (const consumerDir of candidates) {
    const pkgPath = path.join(consumerDir, 'package.json');
    const nmDir = path.join(consumerDir, 'node_modules');
    if (!fs.existsSync(pkgPath) || !fs.existsSync(nmDir)) continue;
    try {
      const req = createRequire(pkgPath);
      const allFound = pkgNames.every((pkg) => {
        try {
          req.resolve(pkg);
          return true;
        } catch {
          return false;
        }
      });
      if (allFound) return nmDir;
    } catch {
      // try next consumer
    }
  }
  return null;
}

function hasPythonModule(modName) {
  const res = spawnSync('python3', ['-c', `import ${modName}`], {
    encoding: 'utf8',
    timeout: 5000,
  });
  return res.status === 0;
}

/**
 * 在独立 NODE_PATH（指向 demo/node_modules 等）的子进程中运行 ESM snippets，
 * 使 addons/*.ts 内的裸包导入（如 `sharp`、`pixelmatch`）能够解析到工作区已有依赖。
 */
function runAddonSnippetWithNodePath(nodeModulesDir, scriptCode) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'linggo-addon-test-'));
  try {
    fs.symlinkSync(nodeModulesDir, path.join(tmpDir, 'node_modules'));
    fs.mkdirSync(path.join(tmpDir, 'vision-locate'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'vision-diff'), { recursive: true });
    fs.copyFileSync(
      path.join(REPO_ROOT, 'addons/vision-locate/slice-matcher.ts'),
      path.join(tmpDir, 'vision-locate/slice-matcher.ts')
    );
    fs.copyFileSync(
      path.join(REPO_ROOT, 'addons/vision-diff/pixel-diff.ts'),
      path.join(tmpDir, 'vision-diff/pixel-diff.ts')
    );
    const runnerPath = path.join(tmpDir, 'runner.mjs');
    const resolvedScript = scriptCode
      .replace('__SLICE_MATCHER_URL__', pathToFileURL(path.join(tmpDir, 'vision-locate/slice-matcher.ts')).href)
      .replace('__PIXEL_DIFF_URL__', pathToFileURL(path.join(tmpDir, 'vision-diff/pixel-diff.ts')).href);
    fs.writeFileSync(runnerPath, resolvedScript, 'utf8');
    const res = spawnSync(process.execPath, [runnerPath], {
      cwd: tmpDir,
      encoding: 'utf8',
      timeout: 30000,
    });
    if (res.status !== 0) {
      throw new Error(`Addon subprocess failed (${res.status}):\n${res.stderr || res.stdout}`);
    }
    return JSON.parse(res.stdout.trim());
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

// ============================================================================
// Wave 2 Tests
// ============================================================================

test('Wave 2: splitMarkdownBlocks keeps fences, tables, lists, blockquotes, and HRs intact incrementally', async () => {
  const modUrl = pathToFileURL(
    path.join(REPO_ROOT, 'src/components/linggo/markdown-blocks.ts')
  ).href;
  const { splitMarkdownBlocks } = await import(modUrl);

  const sample = [
    '# Title Heading',
    '',
    '```ts',
    'const a = 1;',
    '',
    'const b = 2;',
    '```',
    '',
    '| ColA | ColB |',
    '| --- | ---: |',
    '| x | 10 |',
    '| y | 20 |',
    '',
    '> Quote line 1',
    '> Quote line 2',
    '',
    '---',
    '',
    '- item 1',
    '- item 2',
    '',
    '1. step one',
    '2. step two',
    '',
    'Tail paragraph.',
  ].join('\n');

  const fullBlocks = splitMarkdownBlocks(sample);
  assert.equal(fullBlocks.length, 8);
  assert.equal(fullBlocks[0], '# Title Heading');
  assert.match(fullBlocks[1], /^```ts\nconst a = 1;\n\nconst b = 2;\n```$/);
  assert.match(fullBlocks[2], /^\| ColA \| ColB \|[\s\S]*\| y \| 20 \|$/);
  assert.equal(fullBlocks[3], '> Quote line 1\n> Quote line 2');
  assert.equal(fullBlocks[4], '---');
  assert.equal(fullBlocks[5], '- item 1\n- item 2');
  assert.equal(fullBlocks[6], '1. step one\n2. step two');
  assert.equal(fullBlocks[7], 'Tail paragraph.');

  // 未闭合代码围栏仍应聚为单一块（内部空行不能拆裂代码块）
  const unclosed = '# H\n\n```py\nprint(1)\n\nprint(2)';
  const unclosedBlocks = splitMarkdownBlocks(unclosed);
  assert.equal(unclosedBlocks.length, 2);
  assert.equal(unclosedBlocks[1], '```py\nprint(1)\n\nprint(2)');

  // 逐步流式增长后，最终完整结果应与全量切分严格一致
  let streamPrefix = '';
  let prevPrefixBlockCount = 0;
  for (let i = 0; i < sample.length; i += 7) {
    streamPrefix = sample.slice(0, i);
    const cur = splitMarkdownBlocks(streamPrefix);
    assert.ok(cur.length >= 0);
    // 已闭合的非尾部块数量只增不减（回退只允许发生在边界符号未闭合前）
    if (cur.length > 1) {
      assert.ok(cur.length >= prevPrefixBlockCount - 1);
      prevPrefixBlockCount = cur.length;
    }
  }
  assert.deepEqual(splitMarkdownBlocks(sample), fullBlocks);
});

test('Wave 2: LingGoStreamingStore batches rAF deltas, flushes synchronously on tool/done events, and isolates reset', async () => {
  const modUrl = pathToFileURL(
    path.join(REPO_ROOT, 'src/components/linggo/streaming-store.ts')
  ).href;
  const { LingGoStreamingStore } = await import(modUrl);

  const origWindow = globalThis.window;
  let nextRafId = 1;
  const rafQueue = new Map();
  let cancelCount = 0;

  globalThis.window = {
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      if (rafQueue.delete(id)) cancelCount++;
    },
  };

  try {
    const store = new LingGoStreamingStore();
    let notifications = 0;
    const unsub = store.subscribe(() => {
      notifications++;
    });

    // 多段 text_delta 与 thinking_delta 应在同一个 rAF 帧内合批提交，仅触发 1 次订阅通知
    store.appendThinkingDelta('step 1 ');
    store.appendThinkingDelta('step 2');
    store.appendTextDelta('Hello ');
    store.appendTextDelta('World');

    assert.equal(notifications, 0, 'before rAF fires, React listeners should not re-render');
    assert.equal(store.getSnapshot().text, '');
    assert.equal(store.getCurrentText(), 'Hello World');
    assert.equal(rafQueue.size, 1);

    const [[id, cb]] = Array.from(rafQueue.entries());
    rafQueue.delete(id);
    cb(16);

    assert.equal(notifications, 1);
    assert.equal(store.getSnapshot().text, 'Hello World');
    assert.equal(store.getSnapshot().timeline.length, 1);
    assert.equal(store.getSnapshot().timeline[0].kind, 'thinking');
    assert.equal(store.getSnapshot().timeline[0].content, 'step 1 step 2');

    // 工具事件到来前若有挂起的 delta，必须立即取消 rAF 并同步提交
    store.appendTextDelta('!');
    assert.equal(rafQueue.size, 1);
    store.pushToolStart({
      callId: 'c1',
      name: 'lookup_item',
      title: 'Lookup Item',
      status: 'running',
    });
    assert.equal(rafQueue.size, 0);
    assert.ok(cancelCount >= 1);
    assert.equal(store.getSnapshot().text, 'Hello World!');
    assert.equal(store.getSnapshot().timeline.length, 2);
    assert.equal(store.getSnapshot().timeline[1].kind, 'tools');

    store.updateToolResult({
      callId: 'c1',
      name: 'lookup_item',
      title: 'Lookup Item',
      status: 'done',
      ok: true,
      summary: 'ok',
    });
    assert.equal(store.getCurrentTools().length, 1);
    assert.equal(store.getCurrentTools()[0].status, 'done');

    store.pushPendingAction({
      id: 'pa1',
      toolName: 'danger_op',
      title: 'Confirm',
      args: {},
      risk: 'confirm',
      reason: 'Need confirmation',
    });
    assert.equal(store.getSnapshot().pending.length, 1);

    store.reset(0);
    assert.equal(store.getSnapshot().text, '');
    assert.equal(store.getSnapshot().timeline.length, 0);
    assert.equal(store.getSnapshot().pending.length, 0);
    assert.equal(store.getCurrentTools().length, 0);

    // 幂等 reset 不应多发无意义通知
    const beforeIdempotent = notifications;
    store.reset(0);
    assert.equal(notifications, beforeIdempotent);

    unsub();
  } finally {
    if (origWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = origWindow;
    }
  }
});

// ============================================================================
// Wave 3 Tests
// ============================================================================

test('Wave 3: live-viewport mjpeg-stream frames multipart parts accurately without corruption and handles AbortSignal', async () => {
  const modUrl = pathToFileURL(
    path.join(REPO_ROOT, 'addons/live-viewport/mjpeg-stream.ts')
  ).href;
  const { createMjpegStreamResponse } = await import(modUrl);

  const ac = new AbortController();
  const initialBuf = Buffer.from('INITIAL_PNG_DATA');
  const liveBuf = Buffer.from('LIVE_PNG_FRAME_DATA_XYZ');
  let liveCount = 0;

  const resp = createMjpegStreamResponse(ac.signal, {
    boundary: 'testbound',
    intervalMs: 10,
    getDiskFrame: async () => ({
      buffer: initialBuf,
      updatedAt: 't0',
      contentType: 'image/png',
    }),
    captureLiveFrame: async () => {
      liveCount++;
      if (liveCount >= 2) {
        setTimeout(() => ac.abort(), 5);
      }
      return { buffer: liveBuf, contentType: 'image/jpeg' };
    },
  });

  assert.equal(resp.status, 200);
  assert.match(resp.headers.get('content-type') || '', /multipart\/x-mixed-replace;\s*boundary=testbound/);

  const reader = resp.body.getReader();
  const chunks = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(Buffer.from(value));
  }
  const merged = Buffer.concat(chunks).toString('latin1');
  assert.ok(merged.includes('--testbound\r\nContent-Type: image/png\r\nContent-Length: 16\r\n\r\nINITIAL_PNG_DATA\r\n'));
  assert.ok(merged.includes('--testbound\r\nContent-Type: image/jpeg\r\nContent-Length: 23\r\n\r\nLIVE_PNG_FRAME_DATA_XYZ\r\n'));
});

test('Wave 3: net_observer.py decodes binary pcap streams, wakes Condition immediately, and caches protocol-map', () => {
  const pyScript = `
import io
import json
import struct
import tempfile
import threading
import time
from pathlib import Path
import sys

sys.path.insert(0, ${JSON.stringify(path.join(REPO_ROOT, 'addons/net-observer'))})
import net_observer

def build_eth_ipv4_tcp(src_port, dst_port, tcp_payload, seq=1):
    tcp_hdr = struct.pack(">HHIIHHHH", src_port, dst_port, seq, 1, (5 << 12) | 0x18, 65535, 0, 0)
    total_len = 20 + len(tcp_hdr) + len(tcp_payload)
    ip_hdr = struct.pack(">BBHHHBBH4s4s", 0x45, 0, total_len, 1, 0, 64, 6, 0, b"\\x0a\\x00\\x00\\x01", b"\\x0a\\x00\\x00\\x02")
    eth_hdr = b"\\x00" * 12 + b"\\x08\\x00"
    pkt = eth_hdr + ip_hdr + tcp_hdr + tcp_payload
    pkt_hdr = struct.pack("<IIII", 1700000000, 123456, len(pkt), len(pkt))
    return pkt_hdr + pkt

# C2S: uint16 len(6+4=10), uint16 msg_id=0x0102, uint32 seq=42, body=4 bytes
c2s_payload = struct.pack(">HHI", 10, 0x0102, 42) + b"abcd"
# S2C: uint32 len(6+5=11), uint16 msg_id=0x0102, uint32 seq=42, protobuf field1=7, field2="ok"
s2c_body = b"\\x08\\x07\\x12\\x02ok"
s2c_payload = struct.pack(">IHI", 6 + len(s2c_body), 0x0102, 42) + s2c_body

ghdr = struct.pack("<IHHiIII", 0xa1b2c3d4, 2, 4, 0, 0, 65535, 1)
pcap_bytes = ghdr + build_eth_ipv4_tcp(55555, 17001, c2s_payload) + build_eth_ipv4_tcp(17001, 55555, s2c_payload)

frames = list(net_observer.parse_pcap_stream(io.BytesIO(pcap_bytes), game_port=17001))
assert len(frames) == 2, f"expected 2 frames, got {len(frames)}"
assert frames[0].direction == "C2S" and frames[0].msg_id == 0x0102 and frames[0].seq == 42
assert frames[1].direction == "S2C" and frames[1].field1 == 7 and "ok" in frames[1].strings

# Condition wakeup benchmark (should wake shortly after push + 80ms grace, far less than 1.5s timeout)
obs = net_observer.NetObserver(game_port=17001, interface="lo0")
obs.available = True
obs._running = True
since = time.time() - 0.01

def feed():
    time.sleep(0.03)
    with obs._cond:
        obs._frames.append(net_observer.GameFrame(ts=time.time(), ts_str="00:00:01", direction="C2S", msg_id=0x0201, seq=9, body_len=4))
        obs._frames.append(net_observer.GameFrame(ts=time.time(), ts_str="00:00:01", direction="S2C", msg_id=0x0201, seq=9, body_len=4, field1=0))
        obs._cond.notify_all()

t = threading.Thread(target=feed, daemon=True)
t.start()
t0 = time.monotonic()
res = obs.wait_for_click_ack(since_ts=since, timeout=1.5)
elapsed_ms = (time.monotonic() - t0) * 1000.0
assert res["acked"] is True and len(res["exchanges"]) == 1
assert elapsed_ms < 400.0, f"Condition wakeup took too long: {elapsed_ms:.1f}ms"

# protocol-map cache + atomic update check
with tempfile.TemporaryDirectory() as td:
    mp = Path(td) / "protocol-map.json"
    ack_payload = {
        "available": True,
        "triggered": True,
        "acked": True,
        "exchanges": [{"msg_id_hex": "0x0201", "field1": 0, "push_msg_ids": ["0x0202"]}],
        "pushes": [],
    }
    net_observer.record_step_protocol("click_shop", ack_payload, map_path=mp, detail="Shop")
    net_observer.record_step_protocol("click_shop", ack_payload, map_path=mp, detail="Shop")
    data = json.loads(mp.read_text(encoding="utf-8"))
    assert data["click_shop"]["count"] == 2
    assert data["click_shop"]["acked_count"] == 2
    assert data["click_shop"]["msg_ids"] == ["0x0201"]
    assert data["click_shop"]["push_msg_ids"] == ["0x0202"]

print(json.dumps({"ok": True, "elapsed_ms": round(elapsed_ms, 2)}))
`;
  const out = execFileSync('python3', ['-c', pyScript], { encoding: 'utf8', timeout: 10000 });
  const parsed = JSON.parse(out.trim());
  assert.equal(parsed.ok, true);
});

test('Wave 3: game-qa-kit state_engine.py classifies rules and enforces input/coordinate safety guards', () => {
  const pyScript = `
import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, ${JSON.stringify(path.join(REPO_ROOT, 'addons/game-qa-kit'))})
import state_engine

boxes = [
    state_engine.OcrBox(text="进入游戏", confidence=0.95, cx=960, cy=820),
    state_engine.OcrBox(text="区服 101", confidence=0.90, cx=500, cy=300),
]
rules = [
    {"name": "SERVER_SELECT", "all_groups": [["区服"], ["进入游戏"]], "target_keywords": ["进入游戏"]},
]
res = state_engine.classify_by_rules(boxes, rules)
assert res["state"] == "SERVER_SELECT"
assert res["suggested_target"] == {"text": "进入游戏", "x": 960, "y": 820}

with tempfile.TemporaryDirectory() as td:
    runner = state_engine.GuardedDeviceRunner(
        {"device": {"adb_bin": "/bin/echo", "serial": "emu-test", "expected_resolution": [1920, 1080]}, "safety": {"allow_input": False}},
        Path(td) / "frames",
        Path(td) / "evidence",
    )
    try:
        runner.safe_tap(100, 100, "test")
        raise AssertionError("expected RuntimeError when allow_input=false")
    except RuntimeError:
        pass

    runner2 = state_engine.GuardedDeviceRunner(
        {"device": {"adb_bin": "/bin/echo", "serial": "emu-test", "expected_resolution": [1920, 1080]}, "safety": {"allow_input": True}},
        Path(td) / "frames2",
        Path(td) / "evidence2",
    )
    try:
        runner2.safe_tap(2500, 100, "oob")
        raise AssertionError("expected ValueError for out-of-bounds tap")
    except ValueError:
        pass
    runner2.close()

print(json.dumps({"ok": True}))
`;
  const out = execFileSync('python3', ['-c', pyScript], { encoding: 'utf8', timeout: 10000 });
  assert.equal(JSON.parse(out.trim()).ok, true);
});

test('Wave 3: vision-hybrid pixel_match.py FFT+NumPy matches template coords, red dots, and color ratios accurately', (t) => {
  if (!hasPythonModule('PIL')) {
    t.skip('Pillow not installed in python3');
    return;
  }

  const pyScript = `
import json
import sys
import tempfile
import time
from pathlib import Path
from PIL import Image, ImageDraw

sys.path.insert(0, ${JSON.stringify(path.join(REPO_ROOT, 'addons/vision-hybrid'))})
import pixel_match

with tempfile.TemporaryDirectory() as td:
    d = Path(td)
    scene_path = d / "scene.png"
    tpl_path = d / "tpl.png"
    dots_path = d / "dots.png"

    # Build a rich gradient scene with a unique 48x48 pattern at (320, 180)
    scene = Image.new("RGB", (640, 360), (20, 30, 50))
    px = scene.load()
    for y in range(360):
        for x in range(640):
            px[x, y] = ((x * 3) % 120, (y * 5) % 120, ((x + y) * 2) % 120)

    tpl = Image.new("RGB", (48, 48))
    tpx = tpl.load()
    for y in range(48):
        for x in range(48):
            val = (250 - x * 3, 40 + y * 4, 180 if (x ^ y) & 4 else 60)
            tpx[x, y] = val
            px[320 + x, 180 + y] = val

    scene.save(scene_path)
    tpl.save(tpl_path)

    t0 = time.perf_counter()
    res = pixel_match.match_template(scene_path, tpl_path, max_diff=12.0)
    match_ms = (time.perf_counter() - t0) * 1000.0
    assert res["matched"] is True, res
    assert abs(res["rect"]["x"] - 320) <= 1 and abs(res["rect"]["y"] - 180) <= 1, res

    # Red dot detector + region_color_ratio
    dots_img = Image.new("RGB", (300, 200), (15, 25, 45))
    draw = ImageDraw.Draw(dots_img)
    draw.ellipse((110, 70, 124, 84), fill=(235, 30, 30))
    dots_img.save(dots_path)

    dots = pixel_match.find_red_dots(dots_path)
    assert len(dots) == 1, dots
    assert abs(dots[0]["x"] - 117) <= 3 and abs(dots[0]["y"] - 77) <= 3, dots

    ratio = pixel_match.region_color_ratio(
        dots_path,
        (112, 72, 122, 82),
        rgb_min=(215, 10, 10),
        rgb_max=(255, 50, 50),
    )
    assert ratio > 0.9, ratio

    print(json.dumps({"ok": True, "has_numpy": pixel_match.np is not None, "match_ms": round(match_ms, 2), "score_diff": res["score_diff"]}))
`;
  const out = execFileSync('python3', ['-c', pyScript], { encoding: 'utf8', timeout: 20000 });
  const parsed = JSON.parse(out.trim());
  assert.equal(parsed.ok, true);
});

test('Wave 3: vision_ocr.swift compiles/typechecks with swiftc', (t) => {
  const swiftCheck = spawnSync('which', ['swiftc'], { encoding: 'utf8' });
  if (swiftCheck.status !== 0) {
    t.skip('swiftc not available in this environment');
    return;
  }
  const swiftPath = path.join(REPO_ROOT, 'addons/vision-hybrid/vision_ocr.swift');
  const res = spawnSync('swiftc', ['-typecheck', swiftPath], {
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.equal(res.status, 0, `swiftc -typecheck failed:\n${res.stderr}`);
});

test('Wave 3: vision-locate slice-matcher & vision-diff pixel-diff locate crops and short-circuit identical frames', (t) => {
  const nodeModulesDir = findConsumerNodeModules(['sharp', 'pixelmatch']);
  if (!nodeModulesDir) {
    t.skip('sharp / pixelmatch not installed in consumer workspace (e.g. git archive)');
    return;
  }

  const snippet = `
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { cropRgba, matchSlicesBatch } from '__SLICE_MATCHER_URL__';
import { runPixelmatchOnBuffers } from '__PIXEL_DIFF_URL__';

const W = 240, H = 160;
const rgba = Buffer.alloc(W * H * 4);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    rgba[i] = (x * 7 + y) & 0xff;
    rgba[i + 1] = (y * 5 + x * 2) & 0xff;
    rgba[i + 2] = ((x ^ y) * 3) & 0xff;
    rgba[i + 3] = 255;
  }
}
const rawRef = { data: rgba, width: W, height: H };
const cropped = cropRgba(rawRef, 90, 50, 32, 24);
assert.equal(cropped.width, 32);
assert.equal(cropped.height, 24);
assert.equal(cropped.data.length, 32 * 24 * 4);

const refPng = await sharp(rgba, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
const slicePng = await sharp(cropped.data, { raw: { width: 32, height: 24, channels: 4 } }).png().toBuffer();

const batchRes = await matchSlicesBatch({
  refBuf: refPng,
  slices: [{ url: 'slice.png', buf: slicePng }],
});
assert.equal(batchRes.matches.length, 1);
const best = batchRes.matches[0];
assert.equal(best.matched, true, JSON.stringify(best));
assert.ok(Math.abs(best.boxPx.left - 90) <= 1 && Math.abs(best.boxPx.top - 50) <= 1, JSON.stringify(best));

const identicalZero = await runPixelmatchOnBuffers({ baselineBuf: refPng, actualBuf: refPng, emitDiffImage: false });
assert.equal(identicalZero.mismatchPixels, 0);
assert.equal(identicalZero.mismatchPct, 0);
assert.equal(identicalZero.diffPngBuf.length, 0);

const identicalWithPng = await runPixelmatchOnBuffers({ baselineBuf: refPng, actualBuf: refPng });
assert.equal(identicalWithPng.mismatchPixels, 0);
assert.ok(identicalWithPng.diffPngBuf.length > 0);

const modified = Buffer.from(rgba);
for (let i = 0; i < 400; i += 4) {
  modified[i] = 255 - modified[i];
}
const modifiedPng = await sharp(modified, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
const diffRes = await runPixelmatchOnBuffers({ baselineBuf: refPng, actualBuf: modifiedPng });
assert.ok(diffRes.mismatchPixels > 0);
assert.ok(diffRes.diffPngBuf.length > 0);

console.log(JSON.stringify({ ok: true, mad: best.mad, mismatchPixels: diffRes.mismatchPixels }));
`;

  const result = runAddonSnippetWithNodePath(nodeModulesDir, snippet);
  assert.equal(result.ok, true);
});
