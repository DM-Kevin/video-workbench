import { it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { resolve } from "node:path";
import { LessonSchema } from "@workbench/schema";
import sample from "../../../examples/receipts.json";
import other from "../../../examples/work-orders.json";
import { renderLesson } from "../src/render/course";
import { probeVideo, run } from "../src/media/ffmpeg";
it("教学演示无需原视频，两套案例可独立抽帧，短片实际包含点击声", async () => {
  const d = mkdtempSync(resolve("../../projects/lesson-test-"));
  for (const [side, example] of [
    ["A", sample],
    ["B", other],
  ] as const) {
    const data = LessonSchema.parse(example);
    const { sheet, mp4 } = await renderLesson(data, side, d, "test");
    expect((await probeVideo(sheet)).width).toBe(1280);
    expect(await probeVideo(mp4!)).toMatchObject({
      width: 1920,
      height: 1080,
      fps: 30,
      hasAudio: true,
    });
    const { stderr } = await run("ffmpeg", [
      "-i",
      mp4!,
      "-af",
      "volumedetect",
      "-f",
      "null",
      "-",
    ]);
    expect(stderr).toMatch(/max_volume: -?[0-9.]+ dB/);
    expect(Number(stderr.match(/max_volume: ([-0-9.]+)/)?.[1])).toBeGreaterThan(
      -55,
    );
  }
});
