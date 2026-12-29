import { hasReview } from "./review";
import { existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { base, type Context } from "../app";
import { renderFinalMp4, renderSingleSceneAlpha } from "../render/renderer";
import { runHardRulesQa } from "../qa/rules-validator";
import { generateContactSheet, generateJoinStrips } from "../qa/contact-sheet";
import { analyzeRenderedPace } from "../qa/pace";
import { currentRender, recordEvidence } from "../qa/evidence";

export function exportsApi({ app, store, events }: Context) {
  // 同一项目内各输出使用固定文件名。避免两个 Agent 并发改写一套中间帧，
  // 也避免节奏分析进行期间被另一份导出覆盖源片。不同项目仍可并行。
  const busy = new Set<string>();
  async function exclusive<T>(key: string, job: () => Promise<T>) {
    if (busy.has(key))
      throw Error("同一项目的该项导出或检测正在进行，请稍后重试");
    busy.add(key);
    try {
      return await job();
    } finally {
      busy.delete(key);
    }
  }
  app.post(base + "/qa", async (r: any) =>
    runHardRulesQa(store.loadTimeline(r.params.id), store.dir(r.params.id)),
  );
  app.post(base + "/contact-sheet", async (r: any) => {
    const d = store.dir(r.params.id),
      t = store.loadTimeline(r.params.id);
    return exclusive(d + "/sheet", async () => {
      const result = await generateContactSheet(t, d);
      recordEvidence(result.contactSheetPath, t);
      return result;
    });
  });
  app.post(base + "/joins", async (r: any) => {
    const d = store.dir(r.params.id),
      t = store.loadTimeline(r.params.id);
    return exclusive(d + "/joins", async () => {
      const result = await generateJoinStrips(t, d);
      // 单镜头没有接缝，不将上一个版本遗留的接缝图登记为当前产物。
      if (result.joinsPath) recordEvidence(result.joinsPath, t);
      return result;
    });
  });
  app.post(base + "/pace", async (r: any) => {
    const d = store.dir(r.params.id);
    const t = store.loadTimeline(r.params.id);
    return exclusive(d + "/video", async () => {
      // 只评本版实际渲染的文件。允许先诊断粗剪，但它不含动效、字幕等，
      // 不能冒充最终合成画面的节奏报告进入 Agent 复核包。
      const rendered = currentRender(d, t);
      const target =
        rendered ??
        [t.source.previewProxyPath, t.source.cutVideoPath]
          .map((p) => resolve(d, p))
          .find((p) => p.startsWith(resolve(d) + "/") && existsSync(p));
      if (!target) throw Error("未找到本版视频，请先渲染样片或锁定粗剪");
      const report = {
        ...(await analyzeRenderedPace(target)),
        scope: !rendered
          ? "rough_cut"
          : rendered.endsWith("/full.mp4")
            ? "full"
            : "sample",
      };
      const path = d + "/qa/pace_report.json";
      writeFileSync(path, JSON.stringify(report, null, 2));
      if (rendered) recordEvidence(path, t, rendered);
      return report;
    });
  });
  app.post(base + "/render", async (r: any) => {
    const id = r.params.id,
      d = store.dir(id),
      t = store.loadTimeline(id),
      { mode, sceneId } = r.body;
    // 分阶段项目只能导出本人终审通过的那一版，旧时间线的渲染入口不参与交片。
    if (hasReview(d)) throw Error("请回到审片页，终审通过后手动导出");
    const onProgress = (p: object) =>
      events.send(id, "job:progress", { job: "render", ...p });
    if (mode === "scene_alpha" && sceneId) {
      onProgress({ progress: 0 });
      const result = await renderSingleSceneAlpha(t, sceneId, d);
      onProgress({ progress: 1 });
      return result;
    }
    if (!["full", "sample15s", "preview_half"].includes(mode))
      throw Error("未知导出模式或缺少镜头");
    if (mode === "full") {
      const report = runHardRulesQa(t, d);
      if (!report.passed)
        throw Error(
          "成片质检未通过，请先修复 " +
            report.errors.map((x) => x.code).join("、"),
        );
    }
    return exclusive(d + "/video", async () => {
      const result = await renderFinalMp4(t, d, {
        sampleOnly: mode === "sample15s" || mode === "preview_half",
        halfScale: mode === "preview_half",
        onProgress,
      });
      recordEvidence(result.mp4Path, t);
      return result;
    });
  });
}
