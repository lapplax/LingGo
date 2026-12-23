import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const toolPath = join(repoRoot, 'scripts/dot-logo-tool.py');
const logoMarkPath = join(repoRoot, 'ui/assets/logo-mark.png');
const brandDotTsxPath = join(repoRoot, 'ui/components/BrandDotLogo.tsx');

function runTool(args) {
  return spawnSync('python3', [toolPath, ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
}

test('dot-logo-tool sample: 对 logo-mark.png 执行多阶 7x7 面积采样并检测细缝', () => {
  const workDir = mkdtempSync(join(tmpdir(), 'linggo-dot-sample-'));
  try {
    const res = runTool([
      'sample',
      logoMarkPath,
      '--grids',
      '19,23',
      '--out-dir',
      workDir,
      '--json',
    ]);
    assert.equal(res.status, 0, res.stderr);
    const data = JSON.parse(res.stdout);
    assert.equal(data.command, 'sample');
    assert.equal(data.grids.length, 2);
    assert.ok(data.slit_hints.vertical_slits.length >= 1, '应检测到至少一条竖直细缝');
    assert.ok(existsSync(data.preview), '应生成 preview_sample.png');
    assert.ok(readFileSync(data.preview).subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])));

    for (const g of data.grids) {
      assert.ok(existsSync(g.matrix_file));
      const rows = readFileSync(g.matrix_file, 'utf8').trim().split('\n');
      assert.equal(rows.length, g.n);
      assert.ok(rows.every((r) => r.length === g.n && /^[.#]+$/.test(r)));
      assert.ok(g.metrics.iou >= 65.0, `IoU 过低: ${g.metrics.iou}`);
      assert.ok(g.metrics.dice >= 78.0, `Dice 过低: ${g.metrics.dice}`);
    }
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('dot-logo-tool eval: 验证现有 23x23 BrandDotLogo 保真指标与预览图生成', () => {
  const workDir = mkdtempSync(join(tmpdir(), 'linggo-dot-eval-'));
  const previewPath = join(workDir, 'eval.png');
  try {
    const res = runTool([
      'eval',
      logoMarkPath,
      brandDotTsxPath,
      '--out',
      previewPath,
      '--json',
    ]);
    assert.equal(res.status, 0, res.stderr);
    const data = JSON.parse(res.stdout);
    assert.equal(data.metrics.n, 23);
    assert.equal(data.metrics.lit_count, 248);
    assert.equal(data.metrics.unlit_count, 281);
    assert.equal(data.metrics.bbox.h, 21);
    assert.ok(data.metrics.iou >= 83.0, `期望 IoU >= 83.0，实际 ${data.metrics.iou}`);
    assert.ok(data.metrics.dice >= 90.5, `期望 Dice >= 90.5，实际 ${data.metrics.dice}`);
    assert.ok(existsSync(previewPath));
    assert.ok(readFileSync(previewPath).subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])));
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('dot-logo-tool emit: 导出与 BrandDotLogo 一致的零 Mantine TSX 与独立 SVG', () => {
  const workDir = mkdtempSync(join(tmpdir(), 'linggo-dot-emit-'));
  const svgOut = join(workDir, 'out.svg');
  const tsxOut = join(workDir, 'OutLogo.tsx');
  try {
    const res = runTool([
      'emit',
      brandDotTsxPath,
      '--svg',
      svgOut,
      '--tsx',
      tsxOut,
      '--name',
      'OutLogo',
      '--label',
      'Test Logo',
      '--json',
    ]);
    assert.equal(res.status, 0, res.stderr);
    const data = JSON.parse(res.stdout);
    assert.equal(data.geometry.pad, 8.8);
    assert.equal(data.geometry.r_lit, 1.59);
    assert.equal(data.geometry.r_unlit, 0.56);

    const svg = readFileSync(svgOut, 'utf8');
    assert.match(svg, /viewBox="0 0 100 100"/);
    assert.match(svg, /rx="21\.875"/);
    assert.equal((svg.match(/r="1\.59"/g) || []).length, 248);
    assert.equal((svg.match(/r="0\.56"/g) || []).length, 281);

    const tsx = readFileSync(tsxOut, 'utf8');
    assert.match(tsx, /^"use client";/m);
    assert.match(tsx, /export default function OutLogo/);
    assert.match(tsx, /accent\?: "mono" \| "gold"/);
    assert.match(tsx, /aria-label=\{label\}/);
    assert.doesNotMatch(tsx, /@mantine\//);

    // 往返评估一致性
    const evalRes = runTool(['eval', logoMarkPath, tsxOut, '--json']);
    assert.equal(evalRes.status, 0, evalRes.stderr);
    const evalData = JSON.parse(evalRes.stdout);
    assert.equal(evalData.metrics.iou, 83.5);
    assert.equal(evalData.metrics.dice, 91.0);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('dot-logo-tool 错误处理: 非法矩阵或缺少输出目标时清晰报错退出', () => {
  const workDir = mkdtempSync(join(tmpdir(), 'linggo-dot-err-'));
  const badMatrix = join(workDir, 'bad.txt');
  try {
    writeFileSync(badMatrix, '.....\n..#..\n....\n.....\n.....\n', 'utf8');

    const r1 = runTool(['emit', badMatrix, '--svg', join(workDir, 'x.svg')]);
    assert.notEqual(r1.status, 0);
    assert.match(r1.stderr, /N×N 方阵/);

    const r2 = runTool(['emit', brandDotTsxPath]);
    assert.notEqual(r2.status, 0);
    assert.match(r2.stderr, /--svg|--tsx/);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});
