import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
const script = fileURLToPath(new URL("../scripts/cue.mjs", import.meta.url));
const synthetic = () => ({
  meta: { canvas: { fps: 30 } },
  source: { cutSegments: [{ outEndFrame: 210 }] },
  scenes: [
    { id: "a", startFrame: 80, endFrame: 140 },
    { id: "b", startFrame: 60, endFrame: 110 },
  ],
  captions: [{ words: [{ wordId: "w1", startFrame: 96 }] }],
});
// 将虚构数据放在本次测试的唯一临时目录中，兼容没有 /dev/stdin 的系统。
function run(
  t,
  anchor = "--word w1",
  tail = "--lead 8 --settle 4 --hold 12",
  expected = 0,
) {
  const dir = mkdtempSync(join(tmpdir(), "计时 测试-"));
  const file = join(dir, "起点 时刻.json");
  let result;
  try {
    writeFileSync(file, JSON.stringify(t));
    result = spawnSync(
      process.execPath,
      [script, file, ...(anchor + " " + tail).split(" ")],
      { encoding: "utf8", cwd: dir },
    );
  } finally {
    // 只清理本函数创建的目录。即使断言失败也不留下测试时间线。
    rmSync(dir, { recursive: true, force: true });
  }
  assert.equal(result.status, expected, result.stderr + result.stdout);
  return JSON.parse(result.stdout);
}
test("不自动挑镜头，给定镜头时保留局部坐标", () => {
  const t = synthetic();
  const r = run(t);
  assert.equal(r.local, undefined);
  assert.deepEqual(r.global, {
    start: 88,
    hit: 96,
    settled: 100,
    endExclusive: 112,
  });
  assert.deepEqual(r.reviewFrames, [88, 95, 96, 97, 100, 111]);
  assert.deepEqual(run(t, "--frame 96 --scene a").local, {
    start: 8,
    hit: 16,
    settled: 20,
    endExclusive: 32,
  });
});
test("词移动18帧，整段动作同步移动，允许非整数帧率", () => {
  const t = synthetic();
  const r = run(t);
  t.captions[0].words[0].startFrame += 18;
  t.meta.canvas.fps = 23.976;
  const s = run(t);
  for (const k of Object.keys(r.global))
    assert.equal(s.global[k], r.global[k] + 18);
  assert.equal(s.seconds.hit, 114 / 23.976);
});
test("全片及镜头越界均不截断", () => {
  const t = synthetic();
  assert.equal(run(t, "--frame 4", undefined, 1).global.start, -4);
  assert.equal(run(t, "--frame 209", undefined, 1).global.endExclusive, 225);
  assert.equal(
    run(t, "--word w1 --scene b", undefined, 1).issues[0],
    "收稳或阅读空间不足 2 帧",
  );
});
test("找不到词、重复词、非法参数与重复选项都要拒绝", () => {
  const t = synthetic();
  for (const a of [
    "--word w2",
    "--word w1 --frame 55",
    "--word w1 --word w1",
    "--frame -2",
    "--frame 3.5",
    "--word w1 --scene n",
  ])
    assert.equal(run(t, a, undefined, 2).ok, false);
  t.captions.push(t.captions[0]);
  assert.match(run(t, undefined, undefined, 2).error, /重复/);
});
test("收稳当帧必须能看见，即使没有额外停留", () => {
  const t = synthetic();
  assert.equal(
    run(t, "--frame 209", "--lead 0 --settle 0 --hold 0").global.endExclusive,
    210,
  );
  assert.equal(
    run(t, "--frame 209", "--lead 0 --settle 1 --hold 0", 1).issues[0],
    "收稳或阅读空间不足 1 帧",
  );
});

test("独立合成无需字幕、粗剪或镜头，帧率取实际设置", () => {
  const t = { fps: 24, durationInFrames: 120 };
  const r = run(t, "--frame 96");
  assert.equal(r.seconds.hit, 4);
  assert.equal(r.bounds.endExclusive, 120);
  assert.equal(run(t, "--frame 117", undefined, 1).ok, false);
  for (const data of [
    {},
    { fps: 24 },
    { durationInFrames: 100 },
    { fps: 0, durationInFrames: 10 },
  ]) {
    assert.equal(run(data, "--frame 96", undefined, 2).ok, false);
  }
});

test("顶层词锚点允许中文编号，重复来源不猜测", () => {
  const t = {
    fps: 25,
    durationInFrames: 100,
    words: [{ id: "到达", startFrame: 50 }],
  };
  const r = run(t, "--word 到达");
  assert.equal(r.seconds.hit, 2);
  assert.deepEqual(r.global, run(t, "--frame 50").global);
  t.captions = [{ words: [{ wordId: "到达", startFrame: 48 }] }];
  assert.match(run(t, "--word 到达", undefined, 2).error, /重复/);
});
