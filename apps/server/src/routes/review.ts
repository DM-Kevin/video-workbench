import { run } from "../media/ffmpeg";
import { randomUUID } from "node:crypto";
import {
  createWriteStream,
  existsSync,
  lstatSync,
  mkdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
  linkSync,
} from "node:fs";
import { copyFile } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import {
  ReviewDecision,
  TuneRequest,
  activeLayers,
  UpdateDesign,
  needsDesignOnly,
  makeVisualPlan,
  sampleTarget,
  type ReviewState,
  type ReviewVersion,
} from "@workbench/schema";
import { base, type Context } from "../app";
import { read, TimelineConflict } from "../store/project-store";
import { readStyleLibrary } from "../store/style-library";
import { inspectDelivery, reviewDigest } from "../qa/review-check";
import { prepareFilm, applyChange } from "../media/review-film";
import { preparePreviews, verifyPreviews } from "../store/review-previews";

export const hasReview = (d: string) => existsSync(join(d, "review.json"));
export function initReview(
  d: string,
  projectId: string,
  title: string,
  brief: string,
) {
  mkdirSync(join(d, "reviews"));
  mkdirSync(join(d, "edits"));
  const s: ReviewState = {
    projectId,
    title,
    brief,
    stage: "rough",
    phase: "working",
    revision: 0,
    updatedAt: Date.now(),
    versions: [],
  };
  writeFileSync(join(d, "review.json"), JSON.stringify(s, null, 2), {
    flag: "wx",
  });
}

// 元数据和媒体分开管理。所有可播放路径均由服务端分配，备注和可编辑工程说明只用作文本展示。
export function loadReview(d: string): ReviewState {
  const path = join(d, "review.json");
  if (!lstatSync(path, { throwIfNoEntry: false })?.isFile())
    throw Error("此项目没有分阶段审片记录");
  return read(path);
}
function checkVersion(s: ReviewState, rev: number) {
  if (s.revision !== rev)
    throw new TimelineConflict("审片记录已更新，请刷新并核对当前版本");
}
function saveReview(
  d: string,
  s: ReviewState,
  preview?: Awaited<ReturnType<typeof preparePreviews>>,
) {
  // 仅本地服务能提交，CLI 和页面走同一入口。任何耗时工作结束后都做一次版本比较；
  // 读版本与原子替换之间没有 await，两个标签页或两位导演无法互相覆盖。
  checkVersion(loadReview(d), s.revision);
  const tmp = join(d, "review-" + randomUUID() + ".tmp");
  s.revision++;
  s.updatedAt = Date.now();
  writeFileSync(tmp, JSON.stringify(s, null, 2), { flag: "wx" });
  // 先完成并发检查和临时文件写入，再将附件与本次版本一起发布。失败时恢复暂存目录。
  try {
    preview?.move();
    try {
      renameSync(tmp, join(d, "review.json"));
    } catch (error) {
      preview?.undo();
      throw error;
    }
  } finally {
    rmSync(tmp, { force: true });
  }
  return s;
}
function mediaPath(d: string, v: ReviewVersion) {
  if (!/^[a-f0-9-]{36}$/.test(v.id)) throw Error("未知版本");
  const file = join(d, "reviews", v.id + ".mp4");
  if (!lstatSync(file).isFile()) throw Error("审片文件不完整");
  return file;
}
export function reviewRoutes({ app, store }: Context) {
  const path = base + "/review";
  const directory = (id: string) => {
    const d = store.dir(id);
    if (
      realpathSync(d) !== join(realpathSync(store.root), id) ||
      !lstatSync(join(d, "reviews")).isDirectory()
    )
      throw Error("审片目录无效");
    return d;
  };
  // 自动启动时核对工程实例，避免同机另一个工作台恰巧占用默认端口，收到用户原片。
  app.get("/api/jingxu", async () => ({
    protocol: 1,
    // 旧版服务会忽略附带的视觉方案。让新版客户端在发送原片前就能识别。
    visualPlans: true,
    styleCards: true,
    reviewPreviews: true,
    filmLayers: true,
    root: realpathSync(store.root),
  }));
  // 浏览器只读。写入交给本机技能，网页内容或第三方站点不能直接替用户添卡。
  app.get("/api/jingxu/styles", async (_r, reply) =>
    reply.header("Cache-Control", "no-store").send(readStyleLibrary()),
  );
  app.get(path, async (r: any, reply) => {
    const d = directory(r.params.id),
      s = loadReview(d);
    if (s.phase === "working") {
      const file = join(d, "reviews", "progress.json");
      if (lstatSync(file, { throwIfNoEntry: false })?.isFile()) {
        const p = read(file);
        if (p.revision === s.revision) s.progress = p;
      }
    }
    return reply.header("Cache-Control", "no-store").send(s);
  });
  // 制作中的片段不占正式版本号，不覆盖上次交付。仅保留当前预览，避免每次刷新都积累视频。
  app.post(path + "/progress", async (r: any) => {
    const d = directory(r.params.id),
      s = loadReview(d);
    const { summary, revision } = r.query;
    checkVersion(s, Number(revision));
    if (
      s.phase !== "working" ||
      needsDesignOnly(s) ||
      typeof summary !== "string" ||
      summary.length > 300 ||
      typeof r.body?.pipe !== "function"
    )
      throw Error("当前无法发布制作预览");
    const id = randomUUID(),
      dir = join(d, "reviews"),
      file = join(dir, "progress-" + id + ".mp4"),
      meta = join(dir, "progress.json"),
      tmp = file + ".tmp";
    try {
      await pipeline(r.body, createWriteStream(file, { flags: "wx" }));
      await inspectDelivery(file);
      checkVersion(loadReview(d), s.revision);
      const old = lstatSync(meta, { throwIfNoEntry: false })?.isFile()
        ? read(meta)
        : null;
      const result = { id, revision: s.revision, summary };
      writeFileSync(tmp, JSON.stringify(result), { flag: "wx" });
      renameSync(tmp, meta);
      if (old && /^[0-9a-f-]{36}$/.test(old.id))
        rmSync(join(dir, "progress-" + old.id + ".mp4"), { force: true });
      return result;
    } catch (e) {
      rmSync(file, { force: true });
      throw e;
    } finally {
      rmSync(tmp, { force: true });
    }
  });
  // 缩略图来自该版本实际画面。浏览器按可见性加载和缓存，老项目无需迁移，也不用同时加载多条完整视频。
  app.get(path + "/:version/poster", async (r: any, reply) => {
    const d = directory(r.params.id);
    const v = loadReview(d).versions.find((x) => x.id === r.params.version);
    if (!v) return reply.code(404).send();
    const { stdout } = await run(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-threads",
        "1",
        "-protocol_whitelist",
        "file",
        "-f",
        "mov",
        "-ss",
        String(Math.min(0.4, v.check.durationSec / 3)),
        "-i",
        mediaPath(d, v),
        "-map",
        "0:V:0",
        "-frames:v",
        "1",
        "-vf",
        "scale=144:144:force_original_aspect_ratio=decrease",
        "-threads",
        "1",
        "-f",
        "image2pipe",
        "-vcodec",
        "mjpeg",
        "-",
      ],
      { encoding: "buffer", timeout: 12000 },
    );
    return reply
      .type("image/jpeg")
      .header("Cache-Control", "private, max-age=86400, immutable")
      .send(stdout);
  });
  app.get(path + "/:version/media", async (r: any, reply) => {
    const d = directory(r.params.id);
    const v = loadReview(d).versions.find((v) => v.id === r.params.version);
    if (!v) return reply.code(404).send({ message: "未找到此版" });
    mediaPath(d, v);
    return reply.sendFile(r.params.id + "/reviews/" + v.id + ".mp4");
  });

  // 单改方案可更新示意图，但不变更粗剪编号、原声、时间码和体检。旧图随历史方案保留。
  app.post(path + "/design", async (r: any) => {
    const d = directory(r.params.id),
      s = loadReview(d);
    const change = UpdateDesign.parse(r.body);
    checkVersion(s, change.revision);
    const v = s.versions.at(-1);
    if (!needsDesignOnly(s) || !v || v.id !== change.versionId)
      throw Error("当前没有仅修改样片方案的任务");
    const next = makeVisualPlan(
      { style: change.style, design: change.design },
      readStyleLibrary().cards,
    );
    const preview = await preparePreviews(d, "rough", change.preview);
    const sameImages =
      (preview?.items ?? []).map((x) => x.kind + ":" + x.digest).join() ===
      (v.previews ?? []).map((x) => x.kind + ":" + x.digest).join();
    if (JSON.stringify(v.visualPlan) === JSON.stringify(next) && sameImages)
      throw Error("方案未变化，请按本轮意见调整");
    (v.earlierDesigns ??= []).push({
      plan: v.visualPlan,
      previews: v.previews,
      feedback: v.designNote!,
      changedAt: Date.now(),
    });
    v.visualPlan = next;
    v.previews = preview?.items;
    delete v.designNote;
    delete v.decision;
    delete v.decidedAt;
    s.phase = "review";
    return saveReview(d, s, preview);
  });

  // 交片只能发生在 Agent 回合。样片、全片和返修各自绑定接到任务时的阶段与修订号。
  app.post(path + "/submit", async (r: any) => {
    const d = directory(r.params.id);
    const s = loadReview(d);
    const {
      stage,
      revision,
      summary = "",
      sourceDir = "",
      style,
      design,
    } = r.query;
    if (!/^\d+$/.test(revision)) throw Error("缺少交片任务编号");
    checkVersion(s, Number(revision));
    if (stage !== s.stage || s.phase !== "working")
      throw Error("请等待用户在工作台审核，不能跳步或替换待审版本");
    if (needsDesignOnly(s))
      throw Error("本轮只改样片方案，请保留当前粗剪，使用 jingxu design");
    if (stage !== "rough" && (style !== undefined || design !== undefined))
      throw Error("样片和全片请遵循用户确认的视觉方向");
    const visualPlan =
      stage === "rough"
        ? makeVisualPlan({ style, design }, readStyleLibrary().cards)
        : undefined;
    if (
      typeof summary !== "string" ||
      summary.length > 1200 ||
      typeof sourceDir !== "string" ||
      sourceDir.length > 1200 ||
      !sourceDir.trim()
    )
      throw Error("请保留可编辑工程并附上位置");
    if (typeof r.body?.pipe !== "function") throw Error("请提交有声 MP4 文件");
    const id = randomUUID(),
      temp = join(d, "reviews", id + ".upload"),
      file = join(d, "reviews", id + ".mp4");
    let kept = false;
    try {
      await pipeline(r.body, createWriteStream(temp, { flags: "wx" }));
      if (stage === "rough" && r.query.layers !== undefined)
        throw Error("请在样片或全片交接对象");
      const last = s.versions.at(-1);
      const film = await prepareFilm(
        d,
        id,
        temp,
        r.query.layers,
        last?.stage === stage ? last?.film : undefined,
        r.query.release,
      );
      const check = await inspectDelivery(
        temp,
        stage === "sample" ? sampleTarget(s) : undefined,
      );
      const rough = s.versions.find(
        (v) => v.stage === "rough" && v.decision === "pass",
      );
      if (
        stage === "full" &&
        rough &&
        Math.abs(rough.check.durationSec - check.durationSec) >
          Math.max(1, rough.check.durationSec * 0.05)
      )
        check.findings.push({
          timeSec: 0,
          label: "全片和通过的粗剪时长不同，请核对有没有漏段或多余片尾",
        });
      const preview = await preparePreviews(d, s.stage, r.query.preview);
      const v: ReviewVersion = {
        film,
        previews: preview?.items,
        id,
        stage,
        number: 1 + s.versions.filter((v) => v.stage === stage).length,
        submittedAt: Date.now(),
        summary,
        sourceDir,
        visualPlan,
        digest: await reviewDigest(temp),
        check,
        notes: [],
      };
      renameSync(temp, file);
      s.versions.push(v);
      s.phase = "review";
      saveReview(d, s, preview);
      kept = true;
      return s;
    } finally {
      rmSync(temp, { force: true });
      if (!kept) {
        rmSync(file, { force: true });
        rmSync(join(d, "reviews", id), { recursive: true, force: true });
      }
    }
  });

  // 只在没有待处理意见的全片终审中开放微调。恢复也生成独立的新版本，旧版意见与决策留在原处。
  app.post(path + "/tune", async (r: any) => {
    const d = directory(r.params.id),
      s = loadReview(d),
      v = s.versions.at(-1);
    const a = TuneRequest.parse(r.body);
    checkVersion(s, a.revision);
    if (
      s.phase !== "review" ||
      s.stage !== "full" ||
      !v ||
      a.versionId !== v.id ||
      v.notes.length ||
      v.designNote
    )
      throw Error("请在无待处理意见的全片终审中微调");
    const src = a.restore
      ? s.versions.find(
          (x) => x.id === a.restore && x.stage === "full" && x.id !== v.id,
        )
      : v;
    if (!src) throw Error("请选择本期另一版全片");
    const media = mediaPath(d, src);
    if ((await reviewDigest(media)) !== src.digest)
      throw Error("原版本文件已变化");
    const id = randomUUID(),
      file = join(d, "reviews", id + ".mp4");
    try {
      const film = a.change
        ? await applyChange(d, v, a.change, file)
        : src.film;
      if (!a.change) await copyFile(media, file);
      const digest = await reviewDigest(file);
      if (!a.change && digest !== src.digest) throw Error("恢复的文件已变化");
      if (digest === v.digest) throw Error("与当前版本相同");
      const check = await inspectDelivery(file);
      const label =
        a.change?.id === "$film"
          ? "整片"
          : film?.layers.find((l) => l.id === a.change?.id)?.label;
      const manual = a.change ? "微调 · " + label : "恢复 V" + src.number;
      v.superseded = true;
      s.versions.push({
        id,
        stage: "full",
        number: v.number + 1,
        submittedAt: Date.now(),
        summary: manual,
        manual,
        sourceDir: src.sourceDir,
        film,
        digest,
        check,
        notes: [],
      });
      return saveReview(d, s);
    } catch (e) {
      rmSync(file, { force: true });
      throw e;
    }
  });

  // 通过终审只会开启导出按钮。真正导出仅复制本次看过、校验过的字节，不重新渲染。
  app.post(path, async (r: any) => {
    const d = directory(r.params.id),
      s = loadReview(d);
    const a = ReviewDecision.parse(r.body);
    checkVersion(s, a.revision);
    const v = s.versions.at(-1);
    if (!v || v.id !== a.versionId || v.stage !== s.stage)
      throw Error("只可操作当前待审版");
    if (a.action === "export" || a.action === "reopen") {
      if (s.stage !== "full" || s.phase !== "approved" || v.decision !== "pass")
        throw Error("终审通过后才能导出");
      if (a.action === "reopen") {
        delete v.decision;
        delete v.decidedAt;
        s.phase = "review";
        return saveReview(d, s);
      }
      const out = join(d, "exports");
      if (!lstatSync(out).isDirectory()) throw Error("导出目录无效");
      const name = "final-v" + v.number + "-" + v.id.slice(0, 8) + ".mp4";
      const pending = join(out, "." + randomUUID() + ".pending"),
        dest = join(out, name);
      try {
        await copyFile(mediaPath(d, v), pending);
        if ((await reviewDigest(pending)) !== v.digest)
          throw Error("送审文件已变化，已取消导出，请重新提交");
        checkVersion(loadReview(d), a.revision);
        linkSync(pending, dest);
        s.exportedFile = dest;
        s.phase = "exported";
        try {
          return saveReview(d, s);
        } catch (error) {
          rmSync(dest, { force: true });
          throw error;
        }
      } finally {
        rmSync(pending, { force: true });
      }
    }
    if (s.phase !== "review") throw Error("当前没有待审版本");
    if (a.action === "design-note") {
      if (s.stage !== "rough" && !(s.stage === "sample" && v.previews?.length))
        throw Error("仅粗剪方案或样片附带预览可以单独提意见");
      // 方案、附图和片头不在主片时间轴上。空文字表示撤销已有的意见。
      if (a.text) v.designNote = a.text;
      else delete v.designNote;
    } else if (a.action === "note") {
      if (a.timeSec > v.check.durationSec) throw Error("批注时刻超出此版视频");
      if (
        a.endSec !== undefined &&
        (a.endSec <= a.timeSec || a.endSec > v.check.durationSec)
      )
        throw Error("批注区间无效");
      if (
        a.targetId &&
        !activeLayers(v.film, a.timeSec, a.endSec).some(
          (l) => l.id === a.targetId,
        )
      )
        throw Error("此时没有选中的对象");
      v.notes.push({
        endSec: a.endSec,
        targetId: a.targetId,
        id: randomUUID(),
        timeSec: a.timeSec,
        text: a.text,
        box: a.box,
      });
      v.notes.sort((x, y) => x.timeSec - y.timeSec);
    } else if (a.action === "remove") {
      if (!v.notes.some((n) => n.id === a.noteId)) throw Error("批注不存在");
      v.notes = v.notes.filter((n) => n.id !== a.noteId);
    } else if (a.action === "revise") {
      if (!v.notes.length && !v.designNote)
        throw Error("请先写一条需要修改的意见");
      v.decision = "revise";
      v.decidedAt = Date.now();
      s.phase = "working";
    } else {
      if (v.notes.length || v.designNote)
        throw Error("仍有修改意见，请先退回修改或撤销意见");
      await verifyPreviews(d, v.previews);
      if ((await reviewDigest(mediaPath(d, v))) !== v.digest)
        throw Error("送审文件已变化，无法通过，请退回重交");
      v.decision = "pass";
      v.decidedAt = Date.now();
      if (s.stage === "full") s.phase = "approved";
      else {
        s.stage = s.stage === "rough" ? "sample" : "full";
        s.phase = "working";
      }
    }
    return saveReview(d, s);
  });
}
