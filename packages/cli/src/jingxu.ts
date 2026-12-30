import {
  readStyleLibrary,
  styleCommand,
} from "../../../apps/server/src/store/style-library";
import { withLayers, revisionContext } from "./layers";
import { withPreviews, type PreviewInput } from "./previews";
import { recurringTopics } from "./recurring";
import { suggestRough } from "./rough-plan";
import type { RawTranscriptItem } from "../../../apps/server/src/media/transcript-cleaner";
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openAsBlob,
  openSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import {
  effective,
  type ReviewState,
  type PlanInput,
  currentPlan,
  reviewChanges,
  needsDesignOnly,
  visualSummary,
  makeVisualPlan,
  sampleTarget,
  stageNames,
  phaseNames,
} from "@workbench/schema";
import {
  type Keep,
  buildCutArollAndProxy,
  probeVideo,
} from "../../../apps/server/src/media/ffmpeg";
import { remapWordsToCutTimeline } from "../../../apps/server/src/media/transcript-cleaner";
import {
  safeId,
  read,
  write,
} from "../../../apps/server/src/store/project-store";

const root = resolve(import.meta.dirname, "../../.."),
  projects = join(root, "projects");
const api = "http://127.0.0.1:4310",
  ui = "http://localhost:5173";
const usage = [
  "pnpm jingxu style list [关键词] | show 编号 | save 卡片.json | queue 分享网址 | export 编号（只在本机写出精选方法）",
  "pnpm jingxu styles [关键词]  列出风格参考。每次交粗剪用 --design 描述自拟样片，或用 --style 名称，可同时给出本期细节",
  "pnpm jingxu design 项目编号 修订号 --design 本轮视觉方案  只在用户要求单改风格时使用",
  "pnpm jingxu start 原片 (--design 方案 或 --style 名称) [--script 稿件.txt] [--brief 需求] [--engine tinyasr|whisper|none]",
  "pnpm jingxu prepare 原片 [--script 稿件.txt] [--brief 需求] [--engine tinyasr|whisper|none]  仅建项目并生成可编辑粗剪方案，适合导演先判断删留",
  "pnpm jingxu plan 项目编号 [--engine whisper]  转写失败后原地重试",
  "pnpm jingxu rough 项目编号 修订号 保留段.json (--design 方案 或 --style 名称) [--summary 说明]",
  "pnpm jingxu status 项目编号  |  pnpm jingxu wait 项目编号 [--seconds 300]",
  "pnpm jingxu submit 项目编号 修订号 rough|sample|full 审片.mp4 --source 可编辑工程 [--summary 说明] [--layers 对象.json]",
  "pnpm jingxu preview 项目编号 修订号 制作片段.mp4 --summary 进展",
  "pnpm jingxu assets 项目编号 [关键词]",
  "粗剪、design 和样片可选附上 --frame 关键图.png（可重复）或 --cover 封面.jpg。样片另可附 --opening 片头.mp4，一起审",
  "pnpm jingxu recap 项目编号  从已有退回记录只读整理本期反馈和对应改动",
  "pnpm jingxu list  |  pnpm jingxu serve",
].join("\n");

async function connected(url: string) {
  let reply: Response;
  try {
    reply = await fetch(url + "/api/jingxu", {
      signal: AbortSignal.timeout(2000),
      redirect: "error",
    });
  } catch {
    return false;
  }
  const data = await reply.json().catch(() => null);
  if (
    !reply.ok ||
    data?.protocol !== 1 ||
    data.visualPlans !== true ||
    data.styleCards !== true ||
    data.reviewPreviews !== true ||
    data.filmLayers !== true ||
    data.root !== realpathSync(projects)
  )
    throw Error(
      "本机端口已被旧版本或另一份工作台占用，请先检查并关闭旧服务。没有发送素材。",
    );
  return true;
}
async function ensureServer() {
  mkdirSync(projects, { recursive: true });
  const server = await connected(api);
  if (server && (await connected(ui))) return;
  // 在没有现成服务时启动本仓库。日志、媒体都留在 projects 下，关闭对话不影响浏览器继续看片。
  const fd = openSync(join(projects, "review-server.log"), "a");
  try {
    const proc = spawn(
      "pnpm",
      server ? ["--filter", "@workbench/web", "dev", "--strictPort"] : ["dev"],
      { cwd: root, detached: true, stdio: ["ignore", fd, fd] },
    );
    proc.unref();
    for (let i = 0; i < 80; i++) {
      await sleep(300);
      if (proc.exitCode !== null) break;
      if ((await connected(api)) && (await connected(ui))) return;
    }
  } finally {
    closeSync(fd);
  }
  throw Error(
    "镜序未就绪，请查看 projects/review-server.log，确认端口 4310 和 5173。",
  );
}
async function request(path: string, body?: object | Blob) {
  const binary = body instanceof Blob;
  const r = await fetch(api + "/api/projects" + path, {
    redirect: "error",
    method: body ? "POST" : "GET",
    headers: body
      ? {
          "content-type": binary
            ? "application/octet-stream"
            : "application/json",
        }
      : undefined,
    body: body ? (binary ? body : JSON.stringify(body)) : undefined,
  });
  const result = await r.json();
  if (!r.ok) throw Error(result.message ?? "工作台请求失败");
  return result;
}
const reviewPath = (id: string) => "/" + safeId(id) + "/review";
const directory = (id: string) => join(projects, safeId(id));
const state = (id: string): Promise<ReviewState> => request(reviewPath(id));
function working(s: ReviewState, rev: string, stage: string) {
  if (s.phase !== "working" || s.stage !== stage || String(s.revision) !== rev)
    throw Error("交片任务已变化或正在等待本人审片，请重新读取 status");
}

async function describe(s: ReviewState) {
  const d = directory(s.projectId),
    last = s.versions.at(-1);
  const proposal = currentPlan(s),
    redesign = needsDesignOnly(s);
  const todo = redesign
    ? "只更新样片方案和必要的示意图，不重新剪片。先向用户说明哪些地方改变，仍需等审。"
    : s.phase !== "working"
      ? phaseNames[s.phase] + "，停在这里，不能代替用户操作"
      : last?.decision === "revise"
        ? "只修改本阶段退回版，逐条回应批注，保留其余部分"
        : s.stage === "rough"
          ? "先听原片，交回粗剪及样片视觉方案。先用文字告诉用户准备怎么做，再给审片链接。"
          : s.stage === "sample"
            ? "遵循确认的 visualPlan，基于通过的粗剪制作一段带原声的代表性样片"
            : "沿用已通过的粗剪和样片方向制作全片，交回终审";
  const assets = await request("/" + s.projectId + "/assets");
  return {
    projectId: s.projectId,
    reviewUrl: ui + "/?review=" + s.projectId,
    stage: s.stage,
    phase: s.phase,
    revision: s.revision,
    task: todo,
    revisionContext:
      s.phase === "working" && last?.decision === "revise"
        ? await revisionContext(d, last)
        : undefined,
    progress: s.progress,
    protectedEdits: last?.stage === s.stage ? last.film?.tweaks : undefined,
    layerHint:
      s.phase === "working" && s.stage !== "rough"
        ? "可选 --layers 对象.json。保留稳定编号，底片不要重复烘焙叠层和人工微调。仅当新意见明确替换时用 --release 指定对应编号。"
        : undefined,
    // 跨期只返回重复主题的计数，供新片自查。旧片的原话、偏好和路径不进入新任务。
    ...(s.phase === "working" && s.stage === "rough" && !last
      ? {
          recurringChecks: recurringTopics(projects, s.projectId),
        }
      : {}),
    previewHint:
      s.phase === "working" && s.stage !== "full"
        ? "有助判断时同轮附 --frame 关键图.png 或 --cover 封面.jpg，样片还可附 --opening 片头.mp4。附件不计入主片时长，无需另审。"
        : undefined,
    visualPlan: proposal,
    // 以同一份文字作为对话和工作台的事实来源，接手的 Agent 也能读到原方案与整片意见。
    messageForUser:
      s.stage === "rough" && s.phase === "review" && proposal
        ? visualSummary(proposal) +
          "\n请一起检查粗剪和样片方向。审片链接 " +
          ui +
          "/?review=" +
          s.projectId
        : undefined,
    designCommand: redesign
      ? "pnpm jingxu design " + s.projectId + " " + s.revision
      : undefined,
    designHint:
      s.stage === "rough" && s.phase === "working"
        ? "在命令后加 --design 写给用户看的本期样片设想，或加 --style 指定风格库名称。提交后先向用户说清 messageForUser 中的方向，再等审片。"
        : undefined,
    styleOptions:
      s.stage === "rough" && s.phase === "working"
        ? readStyleLibrary().cards.map((x) => ({
            name: x.name,
            id: x.id,
            use: x.use,
            // 只附分类和工具供筛选。具体源码、示意口播和配声建议由 Agent 按需查阅。
            tags: x.code
              ? [...new Set([x.code.category, x.code.stack, ...(x.tags ?? [])])]
              : x.tags,
          }))
        : undefined,
    brief: s.brief,
    dir: d,
    raw: join(d, "raw.mp4"),
    edits: join(d, "edits"),
    words: existsSync(join(d, "words.json"))
      ? join(d, "words.json")
      : undefined,
    director: join(root, "skills/motion-director/SKILL.md"),
    targetSeconds: s.stage === "sample" ? sampleTarget(s) : undefined,
    materials: assets
      .filter((m: any) => m.role === "asset")
      .map((m: any) => ({
        path: join(d, m.assetPath),
        name: m.name,
        usage: m.usage,
      })),
    versions: s.versions.map((v) => ({
      stage: v.stage,
      number: v.number,
      file: join(d, "reviews", v.id + ".mp4"),
      source: v.sourceDir,
      manual: v.manual,
      film: v.film && { ...v.film, base: join(d, v.film.base) },
      previews: v.previews?.map((p) => ({
        kind: p.kind,
        file: join(d, p.path),
      })),
      summary: v.summary,
      visualPlan: v.visualPlan,
      designNote: v.designNote,
      earlierDesigns: v.earlierDesigns,
      decision: v.decision,
      notes: v.notes,
      check: v.check,
    })),
    submit:
      s.phase === "working" && !redesign
        ? "pnpm jingxu submit " +
          s.projectId +
          " " +
          s.revision +
          " " +
          s.stage +
          " 审片.mp4 --source 可编辑工程"
        : undefined,
    exportedFile: s.exportedFile,
  };
}

async function submit(
  s: ReviewState,
  path: string,
  source: string,
  summary: string,
  planInput: PlanInput = {},
  extras: PreviewInput & { layers?: string; release?: string } = {},
) {
  const video = realpathSync(resolve(path)),
    edit = realpathSync(resolve(source));
  if (
    !statSync(video).isFile() ||
    !video.toLowerCase().endsWith(".mp4") ||
    video === edit
  )
    throw Error("请交付 MP4 和单独的可编辑工程路径");
  const query = new URLSearchParams({
    stage: s.stage,
    revision: String(s.revision),
    sourceDir: edit,
    ...(planInput.style ? { style: planInput.style } : {}),
    ...(planInput.design ? { design: planInput.design } : {}),
    summary,
  });
  return withPreviews(
    directory(s.projectId),
    s.stage,
    extras,
    async (preview) => {
      if (preview) query.set("preview", preview);
      return withLayers(
        directory(s.projectId),
        extras.layers,
        async (token) => {
          if (token) query.set("layers", token);
          if (extras.release) query.set("release", extras.release);
          return (await request(
            reviewPath(s.projectId) + "/submit?" + query,
            await openAsBlob(video),
          )) as ReviewState;
        },
      );
    },
  );
}

// 自动方案只压缩有明确词间隙的长停顿，保留两侧呼吸。重录、强调、语义改口留给 Agent 结合上下文判断。
async function plan(s: ReviewState, engine: string, script?: string) {
  working(s, String(s.revision), "rough");
  const id = s.projectId;
  const d = directory(id),
    input = read(join(d, "input.json"));
  let words: RawTranscriptItem[] = [];
  if (engine !== "none") {
    if (!input.info.hasAudio) throw Error("未找到口播音轨，请检查原片");
    await request("/" + id + "/transcribe", {
      engine,
      referenceScript: script,
    });
    for (;;) {
      await sleep(800);
      const data = await request("/" + id + "/transcript");
      if (data.transcription?.phase === "failed")
        throw Error(
          data.transcription.error +
            "，可改用 pnpm jingxu plan " +
            id +
            " --engine whisper",
        );
      if (!data.transcription) {
        words = data.words;
        break;
      }
    }
  }
  const peaks = words.length
    ? (await request("/" + id + "/waveform")).peaks
    : [];
  const keep = suggestRough(input.info.durationSec, words, peaks);
  const work = mkdtempSync(join(d, "edits", "plan-"));
  write(join(work, "candidates.json"), words);
  write(join(work, "keep.json"), keep);
  return join(work, "keep.json");
}

async function rough(
  s: ReviewState,
  path: string,
  planInput: PlanInput,
  summary?: string,
  extras: PreviewInput = {},
) {
  const d = directory(s.projectId),
    raw = join(d, "raw.mp4");
  const keep: Keep[] = read(resolve(path));
  if (
    !Array.isArray(keep) ||
    !keep.length ||
    keep.some(
      (k, i) =>
        !k ||
        typeof k.id !== "string" ||
        !k.id.trim() ||
        !Number.isFinite(k.srcStartSec) ||
        !Number.isFinite(k.srcEndSec) ||
        k.srcStartSec < 0 ||
        k.srcEndSec <= k.srcStartSec ||
        (i > 0 && keep[i - 1].srcEndSec > k.srcStartSec),
    ) ||
    new Set(keep.map((k) => k.id)).size !== keep.length
  )
    throw Error("保留段需按原片顺序排列，编号唯一，时间范围有效且不重叠");
  const edit = mkdtempSync(join(d, "edits", "rough-"));
  write(join(edit, "keep.json"), keep);
  const result = await buildCutArollAndProxy(raw, keep, edit);
  write(join(edit, "segments.json"), result.mappedSegments);
  const words = join(d, "words.json");
  if (existsSync(words)) {
    const aligned = remapWordsToCutTimeline(read(words), result.mappedSegments);
    write(
      join(edit, "words.json"),
      aligned.map((w) => ({
        ...w,
        startSec: w.startFrame / 30,
        endSec: w.endFrame / 30,
      })),
    );
  }
  const duration = (await probeVideo(raw)).durationSec;
  const reduced = Math.max(0, duration - result.durationFrames / 30);
  const message =
    summary ||
    "原片 " +
      duration.toFixed(1) +
      " 秒 · 保留 " +
      keep.length +
      " 段 · 剪去 " +
      reduced.toFixed(1) +
      " 秒";
  return submit(s, result.cutVideoPath, edit, message, planInput, extras);
}

async function main() {
  const {
    values,
    positionals: [cmd, arg, rev, stage, file],
  } = parseArgs({
    allowPositionals: true,
    options: {
      engine: { type: "string", default: "tinyasr" },
      brief: { type: "string" },
      script: { type: "string" },
      summary: { type: "string" },
      design: { type: "string" },
      style: { type: "string" },
      frame: { type: "string", multiple: true },
      cover: { type: "string" },
      opening: { type: "string" },
      layers: { type: "string" },
      release: { type: "string" },
      source: { type: "string" },
      seconds: { type: "string" },
      help: { type: "boolean" },
    },
  });
  if (!cmd || values.help) {
    console.log(usage);
    return;
  }
  if (
    (values.frame ||
      values.cover !== undefined ||
      values.opening !== undefined) &&
    !["submit", "rough", "design", "start"].includes(cmd)
  )
    throw Error("仅在交片或更新方案时附预览");
  if (
    (values.layers !== undefined || values.release !== undefined) &&
    (cmd !== "submit" || stage === "rough")
  )
    throw Error("仅随样片或全片提交分层信息");
  if (values.opening !== undefined && !(cmd === "submit" && stage === "sample"))
    throw Error("仅在交样片时附片头");
  if (cmd === "assets" && arg) {
    await ensureServer();
    const s = await state(arg),
      d = directory(arg);
    const all = await request("/" + arg + "/assets");
    const query = (rev ?? "").toLowerCase();
    const index = all
      .filter((m: any) => m.role === "asset")
      .map((m: any) => ({
        name: m.name,
        usage: m.usage,
        file: join(d, m.assetPath),
      }));
    // 关联当前对象及其素材，保留人工替换后的实际指向。
    const film = s.versions.at(-1)?.film;
    if (film)
      for (const l of effective(film).layers)
        index.push({
          name: l.label,
          kind: l.kind,
          id: l.id,
          start: l.start,
          end: l.end,
          cue: l.cue,
          file: "src" in l ? join(d, l.src) : undefined,
          text: l.kind === "text" ? l.text : undefined,
        });
    return index.filter((item: object) =>
      JSON.stringify(item).toLowerCase().includes(query),
    );
  }
  if (cmd === "recap" && arg) {
    const d = directory(arg);
    const file = join(d, "review.json");
    if (realpathSync(file) !== join(realpathSync(projects), arg, "review.json"))
      throw Error("项目审片记录路径无效");
    const data: ReviewState = read(file);
    if (data.projectId !== arg) throw Error("项目编号不符");
    return {
      changes: reviewChanges(data),
      recurringChecks: recurringTopics(projects, arg),
    };
  }
  // 采集、查询和导出可独立工作，不必启动审片服务或创建项目。保留原 styles 返回数组的约定。
  if (cmd === "style") return styleCommand(arg, rev);
  if (cmd === "styles") {
    const { cards, warnings } = readStyleLibrary();
    if (warnings.length) console.error(warnings.join("\n"));
    return arg
      ? cards.filter((c) =>
          JSON.stringify(c).toLowerCase().includes(arg.toLowerCase()),
        )
      : cards;
  }
  if (
    ![
      "design",
      "start",
      "prepare",
      "plan",
      "status",
      "rough",
      "submit",
      "preview",
      "wait",
      "list",
      "serve",
    ].includes(cmd)
  )
    throw Error(usage);
  if (!["tinyasr", "whisper", "none"].includes(values.engine))
    throw Error("未知转写方式");
  const input = { style: values.style, design: values.design };
  // 在导入原片或耗时转码之前检查交片参数，漏写方案时不产生半成品项目。
  if (
    ["start", "rough", "design"].includes(cmd) ||
    (cmd === "submit" && stage === "rough")
  )
    makeVisualPlan(input, readStyleLibrary().cards);
  else if (input.design !== undefined || input.style !== undefined)
    throw Error("仅在提交粗剪或单改方案时传 --design 或 --style");
  await ensureServer();
  if (cmd === "serve") return { url: ui };
  if (cmd === "list")
    return (await request(""))
      .filter((x: any) => x.review)
      .map((x: any) => ({
        ...x,
        label: stageNames[x.review.stage as ReviewState["stage"]],
      }));
  if (!arg) throw Error(usage);
  const script = values.script
    ? readFileSync(resolve(values.script), "utf8")
    : undefined;
  if (cmd === "start" || cmd === "prepare" || cmd === "plan") {
    let id = arg;
    if (cmd !== "plan") {
      const file = realpathSync(resolve(arg));
      if (!statSync(file).isFile()) throw Error("请提供本机口播视频文件");
      await probeVideo(file);
      const query = new URLSearchParams({
        workflow: "review",
        name: basename(file),
        brief: values.brief ?? "",
      });
      id = (await request("?" + query, await openAsBlob(file))).projectId;
      console.error("项目已建立 " + id + "，如需重试请沿用此编号。");
    }
    const s = await state(id);
    const keep = await plan(s, values.engine, script);
    if (cmd === "start")
      return describe(await rough(s, keep, input, values.summary, values));
    return {
      ...(await describe(s)),
      keep,
      roughCommand:
        "pnpm jingxu rough " +
        id +
        " " +
        s.revision +
        " " +
        JSON.stringify(keep),
    };
  }
  let s = await state(arg);
  if (cmd === "preview" && stage) {
    working(s, rev, s.stage);
    const query = new URLSearchParams({
      revision: rev,
      summary: values.summary ?? "制作中",
    });
    await request(
      reviewPath(arg) + "/progress?" + query,
      await openAsBlob(realpathSync(resolve(stage))),
    );
    return describe(await state(arg));
  }
  if (cmd === "wait") {
    const seconds = Number(values.seconds ?? 300);
    if (!Number.isFinite(seconds) || seconds < 0)
      throw Error("等待时长应为非负秒数");
    const until = Date.now() + seconds * 1000;
    while (s.phase === "review" && Date.now() < until) {
      await sleep(1800);
      s = await state(arg);
    }
  } else if (cmd === "design" && rev) {
    working(s, rev, "rough");
    if (!needsDesignOnly(s))
      throw Error("请先核对最新审片任务，当前不需要单独改风格");
    s = await withPreviews(directory(arg), s.stage, values, (preview) =>
      request(reviewPath(arg) + "/design", {
        revision: s.revision,
        versionId: s.versions.at(-1)!.id,
        ...input,
        preview,
      }),
    );
  } else if (cmd === "rough" && stage) {
    working(s, rev, "rough");
    if (needsDesignOnly(s))
      throw Error("请用 jingxu design 更新方案，保留原粗剪");
    s = await rough(s, stage, input, values.summary, values);
  } else if (cmd === "submit" && file && values.source) {
    working(s, rev, stage);
    s = await submit(
      s,
      file,
      values.source,
      values.summary ?? "",
      input,
      values,
    );
  } else if (cmd !== "status") throw Error(usage);
  return describe(s);
}
main()
  .then((data) => {
    if (data) console.log(JSON.stringify(data, null, 2));
  })
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
