import { it, expect } from "vitest";
import { ProjectStore } from "../src/store/project-store";
import { mkdtempSync, statSync } from "node:fs";
import { renderFinalMp4, renderSingleSceneAlpha } from "../src/render/renderer";
import {
  generateContactSheet,
  generateJoinStrips,
} from "../src/qa/contact-sheet";
import { ff, probeVideo, run } from "../src/media/ffmpeg";
import { DEFAULT_LAYOUT, TEMPLATE_DICTIONARY } from "@workbench/schema";
it("真实九宫格、样片及透明视频", async () => {
  const store = new ProjectStore(mkdtempSync("../../projects/render-")),
    d = store.createProject("render", "渲染"),
    t = store.loadTimeline("render");
  expect(() => renderFinalMp4(t, "/tmp/中文", {})).toThrow(/英文/);
  await ff(
    "-f",
    "lavfi",
    "-i",
    "color=blue:s=360x640:r=30:d=3",
    "-f",
    "lavfi",
    "-i",
    "sine=f=330:d=3",
    t.source.cutVideoPath,
  );
  t.scenes = [0, 2].map((j, i) => ({
    id: "s" + i,
    startFrame: i * 45,
    endFrame: (i + 1) * 45,
    kind: "motion_broll",
    mode: "fullscreen",
    templateId: TEMPLATE_DICTIONARY[j].id,
    layout: DEFAULT_LAYOUT,
    props: TEMPLATE_DICTIONARY[j].exampleProps,
    transitionIn: "zoom_in",
  }));
  t.audio.bgm = {
    assetPath: "bgm/orbit.wav",
    sourceType: "bundled_cc0",
    baseVolumeDb: -18,
    duckedVolumeDb: -26,
  };
  store.saveTimeline("render", t, "test");
  const sheet = await generateContactSheet(t, d);
  expect(sheet.sampledFrames).toHaveLength(9);
  expect(statSync(sheet.contactSheetPath).size).toBeGreaterThan(1000);
  const joins = await generateJoinStrips(t, d);
  expect(joins.joinFrames).toEqual([45]);
  expect(statSync(joins.joinsPath).size).toBeGreaterThan(1000);
  const half = await renderFinalMp4(t, d, {
    sampleOnly: true,
    halfScale: true,
  });
  expect(await probeVideo(half.mp4Path)).toMatchObject({
    width: 540,
    height: 960,
    fps: 30,
    hasAudio: true,
  });
  const { mp4Path } = await renderFinalMp4(t, d, { sampleOnly: true });
  expect(await probeVideo(mp4Path)).toMatchObject({
    width: 1080,
    height: 1920,
    fps: 30,
    hasAudio: true,
  });
  const { movPath } = await renderSingleSceneAlpha(t, "s0", d);
  const info = async (p: string) =>
    (await run("ffprobe", ["-v", "error", "-show_streams", p])).stdout;
  expect(await info(mp4Path)).toContain("codec_name=h264");
  expect(await info(movPath)).toMatch(/pix_fmt=yuva444p(10|12)le/);
});

it("本地横屏 B-Roll 按入点裁切、竖屏铺满，出点回口播且只保留主干声音", async () => {
  const store = new ProjectStore(mkdtempSync("../../projects/render-"));
  const d = store.createProject("custom", "本地动效");
  const t = store.loadTimeline("custom");
  await ff(
    "-f",
    "lavfi",
    "-i",
    "color=blue:s=180x320:r=30:d=1",
    "-f",
    "lavfi",
    "-i",
    "sine=f=440:d=1",
    t.source.cutVideoPath,
  );
  // B 片前 12 帧为红色，中间窄条从第 12 帧变黄。按短边居中放大后，黄色应覆盖竖屏四角。
  await ff(
    "-f",
    "lavfi",
    "-i",
    "color=red:s=320x180:r=30:d=1,drawbox=x=100:y=0:w=120:h=180:color=yellow:t=fill:enable='gte(n,12)'",
    "-f",
    "lavfi",
    "-i",
    "sine=f=880:d=1",
    d + "/assets/demo.mp4",
  );
  t.scenes = [
    {
      id: "a",
      kind: "aroll_camera",
      startFrame: 0,
      endFrame: 30,
      easing: "smooth",
      zoomFrom: 1,
      zoomTo: 1,
    },
    {
      id: "b",
      kind: "video_broll",
      startFrame: 6,
      endFrame: 24,
      videoPath: "assets/demo.mp4",
      trimStartSec: 0.4,
      muted: true,
      overlayCaption: "演示镜头",
    },
  ];
  const { mp4Path } = await renderFinalMp4(t, d, { halfScale: true });
  const { execFileSync } = await import("node:child_process");
  const pixels = execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-i",
      mp4Path,
      "-vf",
      "scale=90:160",
      "-pix_fmt",
      "rgb24",
      "-f",
      "rawvideo",
      "-",
    ],
    { maxBuffer: 2e6 },
  );
  const pixel = (f: number, x: number, y: number) =>
    Array.from(
      pixels.subarray(
        (f * 160 * 90 + y * 90 + x) * 3,
        (f * 160 * 90 + y * 90 + x) * 3 + 3,
      ),
    );
  for (const f of [5, 24]) expect(pixel(f, 45, 80)[2]).toBeGreaterThan(200);
  for (const f of [6, 23])
    for (const [x, y] of [
      [2, 2],
      [88, 2],
      [2, 158],
      [88, 158],
      [45, 80],
    ]) {
      const [r, g, b] = pixel(f, x, y);
      expect(Math.min(r, g)).toBeGreaterThan(200);
      expect(b).toBeLessThan(40);
    }
  // 黄底测试素材没有白色像素，左上安全区的白字来自 overlayCaption。
  const label = execFileSync("ffmpeg", [
    "-v",
    "error",
    "-ss",
    "0.4",
    "-i",
    mp4Path,
    "-frames:v",
    "1",
    "-vf",
    "crop=140:60:34:110",
    "-pix_fmt",
    "rgb24",
    "-f",
    "rawvideo",
    "-",
  ]);
  let whitePixels = 0;
  for (let i = 0; i < label.length; i += 3) {
    if (Math.min(label[i], label[i + 1], label[i + 2]) > 185) whitePixels++;
  }
  expect(whitePixels).toBeGreaterThan(100);
  // 取 B 片播放中的连续 0.4 秒，计算两个已知频率的幅值。仅检查“存在音轨”不能排除串音。
  const wave = execFileSync("ffmpeg", [
    "-v",
    "error",
    "-ss",
    "0.3",
    "-i",
    mp4Path,
    "-t",
    "0.4",
    "-ac",
    "1",
    "-ar",
    "8000",
    "-f",
    "f32le",
    "-",
  ]);
  function strength(hz: number) {
    let x = 0,
      y = 0;
    for (let i = 0; i < wave.length / 4; i++) {
      const theta = (2 * Math.PI * hz * i) / 8000;
      const v = wave.readFloatLE(i * 4);
      x += v * Math.cos(theta);
      y += v * Math.sin(theta);
    }
    return Math.hypot(x, y) / (wave.length / 4);
  }
  expect(strength(440)).toBeGreaterThan(0.01);
  expect(strength(880)).toBeLessThan(strength(440) * 0.02);
});

it("两位导演基于同一份粗剪独立出样，不覆盖主时间线和网页样片", async () => {
  const { direct } = await import("../../../packages/cli/src/direct");
  const { createAgentTaskPack } = await import("../src/tasks/task-pack");
  const { write, read } = await import("../src/store/project-store");
  const store = new ProjectStore(mkdtempSync("../../projects/audition-"));
  const d = store.createProject("same", "共用底片");
  const t = store.loadTimeline("same");
  await ff(
    "-f",
    "lavfi",
    "-i",
    "color=blue:s=180x320:r=30:d=1",
    "-f",
    "lavfi",
    "-i",
    "sine=f=330:d=1",
    t.source.cutVideoPath,
  );
  t.source.cutSegments = [
    {
      id: "s",
      srcStartSec: 0,
      srcEndSec: 1,
      outStartFrame: 0,
      outEndFrame: 30,
    },
  ];
  t.captions = [
    {
      id: "a",
      text: "剪掉两秒",
      startFrame: 0,
      endFrame: 30,
      words: [],
      highlightWords: [],
    },
  ];
  store.saveTimeline("same", t, "fixture");
  write(d + "/exports/sample.mp4", { sentinel: true });
  const candidates = [];
  for (const color of ["#36E3C3", "#F59E0B"]) {
    const { taskPath } = await createAgentTaskPack(d, {
      kind: "plan_storyboard",
    });
    const { directorPlanPath } = read(taskPath);
    write(directorPlanPath, {
      accentColor: color,
      beats: [
        {
          from: "a",
          through: "a",
          intent: "说明剪掉开头的后果",
          templateId: "hook_title",
          props: { badge: "口播", title: "人声提前", highlight: "字幕没动" },
        },
      ],
    });
    const result = await direct(taskPath, directorPlanPath, "sample");
    if (!("candidate" in result)) throw Error("未得到候选");
    expect(result.stale).toBe(false);
    expect(read(result.candidate).accentColor).toBe(color);
    expect((await probeVideo(result.mp4Path)).durationSec).toBeCloseTo(1);
    candidates.push(result.mp4Path);
  }
  expect(candidates[0]).not.toBe(candidates[1]);
  expect(read(d + "/exports/sample.mp4")).toEqual({ sentinel: true });
  expect(store.loadTimeline("same")).toEqual(t);
});
