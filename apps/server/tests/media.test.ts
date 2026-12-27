import { it, expect, vi } from "vitest";
import { existsSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { probeVideo, buildCutArollAndProxy } from "../src/media/ffmpeg";
import {
  detectSilenceAndRepeats,
  alignScriptTerms,
  remapWordsToCutTimeline,
} from "../src/media/transcript-cleaner";
import { whisperBinary } from "../src/media/whisper";

it("转写程序可按调用参数、本机配置或安装位置查找", () => {
  try {
    vi.stubEnv("WHISPER_BIN", "/tools/voice tools/whisper");
    expect(whisperBinary()).toBe("/tools/voice tools/whisper");
    expect(whisperBinary("/other/whisper")).toBe("/other/whisper");
    vi.stubEnv("WHISPER_BIN", " ");
    const local = "/opt/homebrew/bin/whisper";
    expect(whisperBinary()).toBe(existsSync(local) ? local : "whisper");
  } finally {
    vi.unstubAllEnvs();
  }
});

it("静音、重复和术语", () => {
  const w = ["吉特哈布", "给特哈布", "Remoshun", "啊", "啊"].map((word, i) => ({
    wordId: String(i),
    word,
    startSec: i,
    endSec: i + 0.25,
  }));
  expect(
    alignScriptTerms(w, "用 GitHub 和 Remotion")
      .slice(0, 3)
      .map((x) => x.word),
  ).toEqual(["GitHub", "GitHub", "Remotion"]);
  expect(
    detectSilenceAndRepeats(w)
      .filter((x) => x.suggestedCut)
      .map((x) => x.reason),
  ).toEqual(expect.arrayContaining(["silence", "repeat_stumble"]));
});
it("实剪和词映射", async () => {
  const d = mkdtempSync("../../projects/media-"),
    p = d + "/raw.mp4";
  execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=blue:s=1080x1920:r=30:d=6",
    "-f",
    "lavfi",
    "-i",
    "sine=f=1000:d=6,volume=enable='between(t,2,3.5)':volume=0",
    p,
  ]);
  expect(await probeVideo(p)).toEqual({
    width: 1080,
    height: 1920,
    fps: 30,
    durationSec: 6,
    hasAudio: true,
  });
  const r = await buildCutArollAndProxy(
    p,
    [
      { id: "a", srcStartSec: 0, srcEndSec: 2 },
      { id: "b", srcStartSec: 3.5, srcEndSec: 5.5 },
    ],
    d,
  );
  expect(
    Math.abs((await probeVideo(r.cutVideoPath)).durationSec - 4),
  ).toBeLessThan(0.1);
  expect((await probeVideo(r.previewProxyPath)).width).toBe(720);
  expect(
    remapWordsToCutTimeline(
      [{ wordId: "w", word: "好", startSec: 4, endSec: 4.3 }],
      r.mappedSegments,
    )[0].startFrame,
  ).toBe(75);
});
it("手机旋转矩阵按展示方向返回宽高", async () => {
  const d = mkdtempSync("../../projects/rotate-");
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=blue:s=640x360:d=1",
    d + "/a.mp4",
  ]);
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-display_rotation",
    "90",
    "-i",
    d + "/a.mp4",
    "-c",
    "copy",
    d + "/b.mov",
  ]);
  expect(await probeVideo(d + "/b.mov")).toMatchObject({
    width: 360,
    height: 640,
  });
});
