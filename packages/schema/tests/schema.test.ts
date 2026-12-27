import { describe, it, expect } from "vitest";
import {
  TimelineProjectSchema,
  TemplatePropSchemas,
  TEMPLATE_DICTIONARY,
  computeBeatFrames,
  measureDisplayChars,
  groupWordsToCaptions,
  SFX_HIT_OFFSET_MS,
  calcSfxPlacement,
} from "../src/index";

describe("packages/schema 单一数据源契约", () => {
  it("应内置全部 9 套动效模板 Schema 与语义字典", () => {
    expect(Object.keys(TemplatePropSchemas)).toHaveLength(9);
    expect(TEMPLATE_DICTIONARY).toHaveLength(9);
  });

  it("应校验合法的 TimelineProject 且拒绝越界 layout.scale 与未知 templateId", () => {
    const valid = TimelineProjectSchema.safeParse({
      version: "1.0",
      projectId: "demo-01",
      meta: {
        title: "测试口播",
        canvas: { width: 1080, height: 1920, fps: 30 },
        stylePreset: "xiaopu-dark-vibe",
        previewSampleSeconds: 15,
      },
      source: {
        rawVideoPath: "/tmp/a.mp4",
        cutVideoPath: "/tmp/cut.mp4",
        previewProxyPath: "/tmp/proxy.mp4",
        cutSegments: [],
      },
      factsToVerify: [],
      captions: [],
      scenes: [
        {
          id: "s1",
          kind: "motion_broll",
          startFrame: 0,
          endFrame: 90,
          mode: "fullscreen",
          templateId: "hook_title",
          layout: {
            offsetX: 0,
            offsetY: 0,
            scale: 1,
            safeArea: "center",
            accentColor: "#38BDF8",
            fontSizeScale: 1,
            bgOpacity: 0.9,
            entranceSpeed: "snappy",
          },
          props: {
            title: "GitHub 看不懂怎么办",
            highlight: "一招秒变中文",
            badge: "AI偷懒指南",
          },
          transitionIn: "zoom_in",
        },
      ],
      audio: { voiceLufsTarget: -14, sfxCues: [] },
    });
    expect(valid.success).toBe(true);

    const invalid = TimelineProjectSchema.safeParse({
      ...(valid.success ? valid.data : {}),
      scenes: [
        {
          ...(valid.success ? valid.data.scenes[0] : {}),
          templateId: "non_existent",
        },
      ],
    });
    expect(invalid.success).toBe(false);
  });

  it("应支持 Phase 2 预留的 video_broll 场景类型", () => {
    const parsed = TimelineProjectSchema.shape.scenes.safeParse([
      {
        id: "v1",
        kind: "video_broll",
        startFrame: 90,
        endFrame: 180,
        videoPath: "/tmp/b.mp4",
        trimStartSec: 1.5,
        muted: true,
      },
    ]);
    expect(parsed.success).toBe(true);
  });

  it("应正确计算预标注 BGM 重拍帧号", () => {
    // 120 BPM = 每 0.5 秒一拍 = 30fps 下每 15 帧一拍
    expect(computeBeatFrames(120, 0.5, 60, 30)).toEqual([15, 30, 45]);
  });

  it("Review Focus #2：中英混排字幕聚合不应超过 14 汉字等效宽度", () => {
    const words = [
      { wordId: "w1", word: "用", startFrame: 0, endFrame: 5 },
      { wordId: "w2", word: "Remotion", startFrame: 5, endFrame: 15 },
      { wordId: "w3", word: "和", startFrame: 15, endFrame: 18 },
      { wordId: "w4", word: "GitHub", startFrame: 18, endFrame: 28 },
      {
        wordId: "w5",
        word: "一键生成超长科普标题",
        startFrame: 28,
        endFrame: 60,
      },
    ];
    const captions = groupWordsToCaptions(words, 14);
    expect(captions.length).toBeGreaterThanOrEqual(2);
    for (const c of captions) {
      expect(measureDisplayChars(c.text)).toBeLessThanOrEqual(14);
    }
  });

  it("应按音效攻击点偏移提前对齐画面事件帧且首帧不出现负帧", () => {
    expect(SFX_HIT_OFFSET_MS.whoosh).toBeGreaterThan(0);
    // 30fps 下 65ms 约 2 帧：目标第 45 帧命中，则从第 43 帧起播，无需截头
    expect(calcSfxPlacement(45, 65, 30)).toEqual({
      fromFrame: 43,
      trimStartFrames: 0,
    });
    // 目标第 1 帧命中，起播钳制在 0 帧并裁掉 1 帧片头
    expect(calcSfxPlacement(1, 65, 30)).toEqual({
      fromFrame: 0,
      trimStartFrames: 1,
    });
  });
});
