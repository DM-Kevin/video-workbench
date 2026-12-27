import { it, expect } from "vitest";
import { ProjectStore } from "../src/store/project-store";
import { mkdtempSync } from "node:fs";
import { runHardRulesQa } from "../src/qa/rules-validator";
import { DEFAULT_LAYOUT, TEMPLATE_DICTIONARY } from "@workbench/schema";
it("首帧、透明、静止区间、混排、事实及素材门禁", () => {
  const store = new ProjectStore(mkdtempSync("../../projects/qa-")),
    d = store.createProject("qa", "质检"),
    t = store.loadTimeline("qa");
  const qa = () => runHardRulesQa(t, d);
  t.scenes = [
    {
      id: "s",
      kind: "aroll_camera",
      startFrame: 1,
      endFrame: 75,
      easing: "smooth",
      zoomFrom: 1,
      zoomTo: 1,
    },
  ];
  expect(qa().errors.map((e) => e.code)).toContain("FRAME_ZERO_EMPTY");
  t.scenes[0].startFrame = 0;
  expect(qa().errors).toContainEqual(
    expect.objectContaining({
      code: "STATIC_GAP_EXCEEDED",
      startFrame: 0,
      endFrame: 75,
    }),
  );
  t.scenes = [
    {
      id: "m",
      startFrame: 0,
      endFrame: 90,
      kind: "motion_broll",
      mode: "fullscreen",
      templateId: "hook_title",
      layout: DEFAULT_LAYOUT,
      props: TEMPLATE_DICTIONARY[0].exampleProps,
      transitionIn: "zoom_in",
      imageAsset: { status: "prompt_draft" },
    },
  ];
  Object.assign(t.scenes[0], { opacity: 0 });
  expect(qa().errors.map((e) => e.code)).toContain("FRAME_ZERO_EMPTY");
  Reflect.deleteProperty(t.scenes[0], "opacity");
  t.captions = ["GitHub 和 Remotion 一键生成长标题", "字".repeat(20)].map(
    (text, i) => ({
      id: "c" + i,
      text,
      startFrame: 0,
      endFrame: 60,
      words: [],
      highlightWords: [],
    }),
  );
  t.factsToVerify = [{ id: "n", sceneId: "m", claim: "数据", verified: false }];
  const r = qa();
  expect(r.errors.map((e) => e.code)).toEqual(
    expect.arrayContaining(["UNVERIFIED_FACTS", "IMAGE_NOT_MATERIALIZED"]),
  );
  for (const id of ["c0", "c1"]) {
    expect(r.errors).toContainEqual(
      expect.objectContaining({ code: "CAPTION_OVERFLOW", captionId: id }),
    );
    expect(r.warnings).toContainEqual(
      expect.objectContaining({ code: "CAPTION_TOO_FAST", captionId: id }),
    );
  }
});
import { check } from "../src/render/renderer";
import { analyzeRenderedPace } from "../src/qa/pace";
import { execFileSync } from "node:child_process";
it("首帧实际纯黑与相邻相同景别不能绕过门禁", () => {
  const store = new ProjectStore(mkdtempSync("../../projects/qa-")),
    d = store.createProject("qa", "纯黑"),
    t = store.loadTimeline("qa");
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=black:r=30:d=3",
    t.source.cutVideoPath,
  ]);
  t.scenes = [0, 1].map((i) => ({
    id: "s" + i,
    kind: "aroll_camera",
    startFrame: 45 * i,
    endFrame: 45 * i + 45,
    zoomFrom: 1,
    zoomTo: 1,
    easing: "smooth",
  }));
  expect(runHardRulesQa(t, d).errors.map((x) => x.code)).toEqual(
    expect.arrayContaining(["STATIC_GAP_EXCEEDED", "FRAME_ZERO_EMPTY"]),
  );
});
it("渲染前检查全部素材路径", () => {
  const store = new ProjectStore(mkdtempSync("../../projects/qa-")),
    d = store.createProject("qa", "路径"),
    t = store.loadTimeline("qa");
  t.audio.bgm = {
    assetPath: "assets/背景.wav",
    sourceType: "user_upload",
    baseVolumeDb: -18,
    duckedVolumeDb: -26,
  };
  expect(() => check(t, d)).toThrow(/英文/);
  t.audio.bgm.assetPath = "../escape.wav";
  expect(() => check(t, d)).toThrow();
});

it("像素级节奏检测应区分死静视频与持续运动视频并标出最弱片段", async () => {
  const dir = mkdtempSync("../../projects/pace-");
  const stillMp4 = dir + "/still.mp4";
  const movingMp4 = dir + "/moving.mp4";
  // 4 秒纯静止蓝屏
  execFileSync("ffmpeg", [
    "-y",
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=c=0x184567:s=360x640:r=30:d=4",
    "-pix_fmt",
    "yuv420p",
    stillMp4,
  ]);
  // 4 秒持续滚动测试图（全画幅持续运动）
  execFileSync("ffmpeg", [
    "-y",
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=s=360x640:r=30:d=4",
    "-pix_fmt",
    "yuv420p",
    movingMp4,
  ]);

  const stillReport = await analyzeRenderedPace(stillMp4, { tailSec: 0.5 });
  expect(stillReport.stillRatio).toBeGreaterThan(0.8);
  expect(stillReport.quietRuns.length).toBeGreaterThanOrEqual(1);
  expect(stillReport.weakestPassages.length).toBeGreaterThanOrEqual(1);

  const movingReport = await analyzeRenderedPace(movingMp4, { tailSec: 0.5 });
  expect(movingReport.stillRatio).toBeLessThan(0.2);
  expect(movingReport.quietRuns).toHaveLength(0);
});

import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildApp } from "../src/app";
import { TimelineProjectSchema } from "@workbench/schema";

// 用真实的一秒小片作为所有时间边界的共同基线；最后一帧下标 29，合法区间为 [0, 30)。
function qaFixture() {
  const store = new ProjectStore(mkdtempSync(resolve("../../projects/qa-")));
  const d = store.createProject("case", "质检边界");
  const t = store.loadTimeline("case");
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=blue:s=64x64:r=30:d=1",
    "-f",
    "lavfi",
    "-i",
    "anullsrc=d=1",
    t.source.cutVideoPath,
  ]);
  t.source.cutSegments = [
    {
      id: "cut",
      srcStartSec: 0,
      srcEndSec: 1,
      outStartFrame: 0,
      outEndFrame: 30,
    },
  ];
  t.scenes = [
    {
      kind: "motion_broll",
      id: "hero",
      transitionIn: "zoom_in",
      mode: "fullscreen",
      startFrame: 0,
      endFrame: 30,
      templateId: "hook_title",
      props: { ...TEMPLATE_DICTIONARY[0].exampleProps },
      layout: DEFAULT_LAYOUT,
    },
  ];
  t.audio.sfxCues = [{ id: "pop", frame: 29, sfxId: "pop", volumeDb: -14 }];
  t.captions = [0, 1].map((i) => ({
    id: "c" + i,
    startFrame: i * 15,
    endFrame: (i + 1) * 15,
    text: "示例",
    words: [
      {
        wordId: "w" + i,
        word: "示例",
        startFrame: i * 15,
        endFrame: (i + 1) * 15,
      },
    ],
    highlightWords: [],
  }));
  const qa = () => runHardRulesQa(TimelineProjectSchema.parse(t), d);
  return { d, t, store, qa, codes: () => qa().errors.map((x) => x.code) };
}

it("帧区间左闭右开，跨界镜头、字幕、词和音效必须一次报全", () => {
  const { t, qa, codes } = qaFixture();
  expect(qa().passed).toBe(true);
  t.scenes[0].endFrame = 31;
  t.captions[1].endFrame = 31;
  t.captions[0].words[0].endFrame = 16;
  t.audio.sfxCues[0].frame = 30;
  expect(codes()).toEqual(
    expect.arrayContaining([
      "SCENE_OUT_OF_RANGE",
      "CAPTION_OUT_OF_RANGE",
      "WORD_OUT_OF_RANGE",
      "SFX_OUT_OF_RANGE",
    ]),
  );
});

it("单行字幕不能互相遮蔽，倒序输入的相邻字幕仍然合法", () => {
  const { t, qa, codes } = qaFixture();
  t.captions.reverse();
  expect(qa().passed).toBe(true);
  t.captions[0].startFrame = 14;
  expect(codes()).toContain("CAPTION_OVERLAP");
  t.captions[0].startFrame = 30;
  expect(codes()).toContain("CAPTION_OUT_OF_RANGE");
});

it("过期词锚点、悬空事实和未登记的数据卡不能因空清单或勾选而通过", () => {
  const { t, qa, codes } = qaFixture();
  Object.assign(t.scenes[0], {
    anchorWordIds: ["w9"],
    templateId: "data_metric",
    props: TEMPLATE_DICTIONARY.find((x) => x.id === "data_metric")!
      .exampleProps,
  });
  t.factsToVerify = [
    { id: "f", sceneId: "deleted", claim: "示例 85%", verified: true },
  ];
  expect(codes()).toEqual(
    expect.arrayContaining([
      "UNKNOWN_WORD_ANCHOR",
      "UNKNOWN_FACT_SCENE",
      "MISSING_METRIC_FACT",
    ]),
  );
  t.factsToVerify[0].sceneId = "hero";
  t.scenes[0].anchorWordIds = ["w0"];
  expect(qa().passed).toBe(true);
});

it("主干、配乐和实际配图都须为非空文件，视频占位不可交付", () => {
  const { t, d, codes } = qaFixture();
  t.source.cutVideoPath = d + "/missing.mp4";
  t.audio.bgm = {
    sourceType: "bundled_cc0",
    assetPath: "bgm/gone.wav",
    baseVolumeDb: -16,
    duckedVolumeDb: -22,
  };
  writeFileSync(d + "/assets/empty.png", "");
  Object.assign(t.scenes[0], {
    imageAsset: { status: "ready", assetPath: "assets/empty.png" },
  });
  t.scenes.push({
    id: "pending",
    kind: "video_broll",
    startFrame: 1,
    endFrame: 2,
    videoPath: "assets/pending.mp4",
    trimStartSec: 0,
    muted: true,
  });
  expect(codes()).toEqual(
    expect.arrayContaining([
      "CUT_MISSING",
      "BGM_MISSING",
      "IMAGE_NOT_MATERIALIZED",
      "VIDEO_PENDING",
    ]),
  );
});

it("量化宣传语未登记时给出定位提醒，不因 3D、版本号等普通数字误拦", () => {
  const { t, qa } = qaFixture();
  if (!("props" in t.scenes[0])) throw Error("需要模板");
  t.scenes[0].props.title = "效果提升100倍";
  expect(qa().warnings).toContainEqual(
    expect.objectContaining({
      code: "NUMERIC_CLAIM_REVIEW",
      sceneId: "hero",
    }),
  );
  t.scenes[0].props.title = "3D 入门 V2.0";
  expect(qa().warnings).toHaveLength(0);
});

it("节奏检测拒绝复用无版本凭证的旧成片，粗剪检测不能当作新成片的证据", async () => {
  const { t, d, store } = qaFixture();
  store.saveTimeline("case", t, "test");
  writeFileSync(d + "/exports/full.mp4", "上版成片占位");
  const app = buildApp({
    projectsRoot: store.root,
    audioAssetsRoot: resolve("../../assets/audio"),
  });
  try {
    const r = await app.inject({
      method: "POST",
      url: "/api/projects/case/pace",
    });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().file).toBe("aroll_cut.mp4");
    const { currentEvidence } = await import("../src/qa/evidence");
    expect(currentEvidence(d, t).paceReport).toBeUndefined();
  } finally {
    await app.close();
  }
});

it("当前版证据可以交给下个 Agent，重剪、覆盖文件和升级源视频后使旧凭证失效", async () => {
  const { t, d } = qaFixture();
  const { recordEvidence, currentEvidence, currentRender } =
    await import("../src/qa/evidence");
  const sheet = d + "/qa/contact_sheet.png",
    joins = d + "/qa/joins_strip.png";
  const sample = d + "/exports/sample.mp4",
    pace = d + "/qa/pace_report.json";
  for (const p of [sheet, joins, sample]) {
    writeFileSync(p, "本版");
    recordEvidence(p, t);
  }
  writeFileSync(pace, "{}");
  recordEvidence(pace, t, sample);
  expect(currentRender(d, t)).toBe(sample);
  expect(currentEvidence(d, t)).toEqual({
    contactSheet: sheet,
    joinsStrip: joins,
    paceReport: pace,
  });
  const t2 = structuredClone(t);
  t2.captions[0].text = "换稿";
  expect(currentRender(d, t2)).toBeUndefined();
  expect(currentEvidence(d, t2).contactSheet).toBeUndefined();
  writeFileSync(joins, "外部已替换文件");
  expect(currentEvidence(d, t).joinsStrip).toBeUndefined();
  const full = d + "/exports/full.mp4";
  writeFileSync(full, "成片");
  recordEvidence(full, t);
  expect(currentRender(d, t)).toBe(full);
  expect(currentEvidence(d, t).paceReport).toBeUndefined();
});

it("同一份过长镜头由 CLI、网页质检和完整导出同时拦截，不启动渲染器", async () => {
  const { t, d, store } = qaFixture();
  t.scenes[0].endFrame = 31;
  store.saveTimeline("case", t, "test");
  const { spawnSync } = await import("node:child_process");
  // 直接执行工作台的 CLI 入口，避免测试依赖包管理器开子进程、联网或创建命名管道。
  const cli = spawnSync(
    process.execPath,
    ["--import", "tsx", "packages/cli/src/index.ts", "qa", d],
    { cwd: resolve("../.."), encoding: "utf8" },
  );
  expect(cli.status, cli.stderr).toBe(1);
  expect(cli.stdout + cli.stderr).toContain("SCENE_OUT_OF_RANGE");

  const app = buildApp({
    projectsRoot: store.root,
    audioAssetsRoot: resolve("../../assets/audio"),
  });
  try {
    const qa = await app.inject({
      method: "POST",
      url: "/api/projects/case/qa",
    });
    expect(qa.json().errors.map((e: { code: string }) => e.code)).toContain(
      "SCENE_OUT_OF_RANGE",
    );
    const response = await app.inject({
      method: "POST",
      url: "/api/projects/case/render",
      payload: { mode: "full" },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().message).toContain("SCENE_OUT_OF_RANGE");
  } finally {
    await app.close();
  }
});

it("本地视频镜头仅认 assets 内可用的 MP4，按视频轨而非较长的音轨核算剩余时间", async () => {
  const { t, d, qa, codes, store } = qaFixture();
  const file = d + "/assets/demo.mp4";
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=orange:s=64x64:r=30:d=1.5",
    "-f",
    "lavfi",
    "-i",
    "sine=f=660:d=3",
    file,
  ]);
  const s = {
    id: "custom",
    kind: "video_broll" as const,
    videoPath: "assets/demo.mp4",
    trimStartSec: 0.5,
    muted: true as const,
    startFrame: 0,
    endFrame: 30,
  };
  t.scenes = [s];
  expect(qa().passed).toBe(true);
  expect(() => check(t, d)).not.toThrow();
  s.trimStartSec += 1 / 30;
  expect(codes()).toContain("VIDEO_TOO_SHORT");
  expect(() => check(t, d)).toThrow(/VIDEO_TOO_SHORT/);
  s.trimStartSec = 0;
  const { symlinkSync, readFileSync } = await import("node:fs");
  symlinkSync(t.source.cutVideoPath, d + "/assets/link.mp4");
  writeFileSync(d + "/assets/fake.mp4", "伪装文件");
  for (const videoPath of [
    file,
    "https://example.invalid/demo.mp4",
    "assets/../aroll_cut.mp4",
    "assets/link.mp4",
    "assets/demo.mov",
    "assets/fake.mp4",
    "assets/missing.mp4",
  ]) {
    s.videoPath = videoPath;
    expect(qa().passed, videoPath).toBe(false);
    expect(() => check(t, d), videoPath).toThrow(/VIDEO_/);
  }
  // API 上传后仍须可在浏览器通过项目内媒体路径进行范围读取。
  const app = buildApp({
    projectsRoot: store.root,
    audioAssetsRoot: resolve("../../assets/audio"),
  });
  try {
    const bad = await app.inject({
      method: "POST",
      url: "/api/projects/case/assets?name=fake.mp4",
      headers: { "content-type": "application/octet-stream" },
      payload: Buffer.from("不是真正的视频"),
    });
    expect(bad.statusCode).toBe(400);
    const res = await app.inject({
      method: "POST",
      url: "/api/projects/case/assets?name=scene.mp4",
      headers: { "content-type": "application/octet-stream" },
      payload: readFileSync(file),
    });
    expect(res.statusCode, res.body).toBe(200);
    s.videoPath = res.json().assetPath;
    expect(qa().passed).toBe(true);
    const r = await app.inject({
      url: "/api/projects/case/media/" + s.videoPath,
      headers: { range: "bytes=0-127" },
    });
    expect(r.statusCode).toBe(206);
    expect(r.rawPayload).toEqual(readFileSync(file).subarray(0, 128));
  } finally {
    await app.close();
  }
});

it("视频开场采样实际入点，长于两秒的动态片段不误判为静止", () => {
  const { t, d, codes, qa } = qaFixture();
  t.source.cutSegments = [];
  t.captions = [];
  const path = "assets/intro.mp4";
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=s=64x64:r=30:d=3,drawbox=color=black:t=fill:enable='lt(n,6)'",
    d + "/" + path,
  ]);
  const s = {
    kind: "video_broll" as const,
    id: "intro",
    startFrame: 0,
    endFrame: 75,
    trimStartSec: 0,
    videoPath: path,
    muted: true as const,
  };
  t.scenes = [s];
  expect(codes()).toContain("FRAME_ZERO_EMPTY");
  s.trimStartSec = 0.2;
  expect(qa().errors).toEqual([]);
});
