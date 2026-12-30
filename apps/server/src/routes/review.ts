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
function saveReview(d: string, s: ReviewState) {
  // 仅本地服务能提交，CLI 和页面走同一入口。任何耗时工作结束后都做一次版本比较；
  // 读版本与原子替换之间没有 await，两个标签页或两位导演无法互相覆盖。
  checkVersion(loadReview(d), s.revision);
  const tmp = join(d, "review-" + randomUUID() + ".tmp");
  s.revision++;
  s.updatedAt = Date.now();
  writeFileSync(tmp, JSON.stringify(s, null, 2), { flag: "wx" });
  renameSync(tmp, join(d, "review.json"));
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
    root: realpathSync(store.root),
  }));
  // 浏览器只读。写入交给本机技能，网页内容或第三方站点不能直接替用户添卡。
  app.get("/api/jingxu/styles", async (_r, reply) =>
    reply.header("Cache-Control", "no-store").send(readStyleLibrary()),
  );
  app.get(path, async (r: any, reply) =>
    reply
      .header("Cache-Control", "no-store")
      .send(loadReview(directory(r.params.id))),
  );
  app.get(path + "/:version/media", async (r: any, reply) => {
    const d = directory(r.params.id);
    const v = loadReview(d).versions.find((v) => v.id === r.params.version);
    if (!v) return reply.code(404).send({ message: "未找到此版" });
    mediaPath(d, v);
    return reply.sendFile(r.params.id + "/reviews/" + v.id + ".mp4");
  });

  // 仅修改设计时不接收新文件，不变更版本编号、原声、体检或任何媒体。校验旧页签和并行 Agent 的写入。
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
    if (JSON.stringify(v.visualPlan) === JSON.stringify(next))
      throw Error("方案未变化，请按本轮意见调整");
    (v.earlierDesigns ??= []).push({
      plan: v.visualPlan,
      feedback: v.designNote!,
      changedAt: Date.now(),
    });
    v.visualPlan = next;
    delete v.designNote;
    delete v.decision;
    delete v.decidedAt;
    s.phase = "review";
    return saveReview(d, s);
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
      const v: ReviewVersion = {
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
      saveReview(d, s);
      kept = true;
      return s;
    } finally {
      rmSync(temp, { force: true });
      if (!kept) rmSync(file, { force: true });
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
      if (s.stage !== "rough") throw Error("仅粗剪阶段可提整片风格意见");
      // 风格属于整片，不给它编造一个时间戳。空文字表示撤销已有的设计意见。
      if (a.text) v.designNote = a.text;
      else delete v.designNote;
    } else if (a.action === "note") {
      if (a.timeSec > v.check.durationSec) throw Error("批注时刻超出此版视频");
      v.notes.push({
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
