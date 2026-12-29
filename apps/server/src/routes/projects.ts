import { hasReview, initReview, loadReview } from "./review";
import { audioPeaks } from "../media/waveform";
import { runTinyASR } from "../media/tinyasr";
import { creativeRoutes } from "./creative";
import { base, expectedRevision, type Context } from "../app";
import {
  createWriteStream,
  existsSync,
  readdirSync,
  realpathSync,
  copyFileSync,
  mkdirSync,
  renameSync,
  rmSync,
} from "node:fs";
import { resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";
import {
  timelineRevision,
  TimelineConflict,
  write,
  read,
  assertAsciiPath,
} from "../store/project-store";
import { localVideoPath } from "../qa/rules-validator";
import { probeVideo, buildCutArollAndProxy } from "../media/ffmpeg";
import {
  runWhisperWordTimestamps,
  type TranscriptionStatus,
} from "../media/whisper";
import {
  alignScriptTerms,
  detectSilenceAndRepeats,
  remapWordsToCutTimeline,
} from "../media/transcript-cleaner";
import { groupWordsToCaptions } from "@workbench/schema";
export function projects({ app, store, events, audioAssetsRoot }: Context) {
  app.get("/api/projects", async () =>
    readdirSync(store.root)
      .filter(
        (id) =>
          /^[\w-]+$/.test(id) &&
          existsSync(store.root + "/" + id + "/timeline.json"),
      )
      .map((id) => {
        const item = {
          projectId: id,
          title: store.loadTimeline(id).meta.title,
        };
        const d = store.dir(id);
        if (!hasReview(d)) return item;
        const { stage, phase, updatedAt } = loadReview(d);
        return { ...item, review: { stage, phase, updatedAt } };
      }),
  );
  app.post("/api/projects", async (r: any) => {
    const b = r.body,
      // 上传文件名只用于展示，绝不拼进读写路径。保留旧客户端的默认标题。
      fileName =
        typeof r.query?.name === "string"
          ? r.query.name
              .replace(/^.*[\/\\]/, "")
              .replace(/[\x00-\x1f]/g, "")
              .trim()
              .slice(0, 240)
          : "",
      id = randomUUID(),
      d = store.createProject(id, b.title || fileName || "新口播"),
      t = store.loadTimeline(id);
    if (b.rawVideoPath) {
      assertAsciiPath(b.rawVideoPath);
      if (!/\.(mp4|mov|mkv|webm|m4v)$/i.test(b.rawVideoPath))
        throw Error("不支持的视频格式");
      copyFileSync(b.rawVideoPath, t.source.rawVideoPath);
    } else await pipeline(b, createWriteStream(t.source.rawVideoPath));
    const info = await probeVideo(t.source.rawVideoPath);
    if (info.width > info.height)
      t.meta.canvas = { width: 1920, height: 1080, fps: 30 };
    write(d + "/timeline.json", t);
    write(d + "/input.json", { info, script: b.referenceScript ?? "" });
    if (r.query?.workflow === "review") {
      initReview(
        d,
        id,
        t.meta.title,
        typeof r.query.brief === "string" ? r.query.brief.slice(0, 2000) : "",
      );
    }
    return { projectId: id, ...t.meta, info };
  });
  creativeRoutes({ app, store });
  app.get(base + "/media/*", async (r: any, reply) => {
    const n = r.params["*"],
      bundled = n.startsWith("audio/"),
      dir = bundled ? audioAssetsRoot : store.dir(r.params.id);
    const path = realpathSync(resolve(dir, bundled ? n.slice(6) : n));
    if (
      !path.startsWith(realpathSync(dir) + "/") ||
      // 预览与素材清单采用相同的非软链边界，避免图片或音频借链接冒充另一个文件。
      (n.startsWith("assets/") &&
        (path !== resolve(realpathSync(dir), n) ||
          (/\.mp4$/i.test(n) && !localVideoPath(dir, n)))) ||
      !(
        /\.(png|jpe?g|webp|wav|mp3|mp4|mov|m4a)$/i.test(path) ||
        (bundled && n === "audio/manifest.json")
      )
    )
      return reply.code(404).send();
    return reply.sendFile(path.slice(realpathSync(dir).length + 1), dir);
  });
  app.get(base + "/waveform", async (r: any, reply) => {
    const d = store.dir(r.params.id);
    const { info } = read(d + "/input.json");
    // 项目原片导入后不再替换。波形单独加载，提取失败也不阻塞逐字稿与视频。
    const peaks = info?.hasAudio
      ? await audioPeaks(d + "/raw.mp4", info.durationSec)
      : [];
    return reply
      .header("Cache-Control", "private, max-age=86400")
      .send({ peaks });
  });
  const defaultEngine = "tinyasr";
  // 每个项目只有一套 speech.wav 和 words.json。把任务状态放在当前服务实例中，
  // 既防止两个标签页同时提交，也能在浏览器重连时补回错过的事件。
  const transcriptions = new Map<string, TranscriptionStatus>();
  app.get(base + "/transcript", async (r: any) => {
    const d = store.dir(r.params.id);
    const input = read(d + "/input.json");
    const hasWords = existsSync(d + "/words.json");
    return {
      ...input,
      defaultEngine,
      // 旧版逐字稿全部由 Whisper 生成。切换默认工具只影响新任务，不改写历史数据。
      engine: hasWords ? (input.engine ?? "whisper") : undefined,
      transcription: transcriptions.get(r.params.id),
      words: hasWords ? detectSilenceAndRepeats(read(d + "/words.json")) : [],
    };
  });
  app.post(base + "/transcribe", async (r: any, reply) => {
    const id = r.params.id,
      d = store.dir(id);
    const current = transcriptions.get(id);
    if (current && current.phase !== "failed")
      return reply.code(409).send({ message: "本项目正在转写，请等待完成。" });
    const engine = r.body?.engine ?? defaultEngine;
    if (engine !== "tinyasr" && engine !== "whisper")
      throw Error("不支持的转写工具");
    const video = store.loadTimeline(id).source.rawVideoPath;
    const info = read(d + "/input.json");
    info.script = r.body?.referenceScript ?? info.script;
    write(d + "/input.json", info);
    const startedAt = Date.now();
    const report = (status: TranscriptionStatus) => {
      const data = { ...status, startedAt, engine };
      transcriptions.set(id, data);
      events.send(id, "job:progress", { job: "transcribe", ...data });
    };
    report({ phase: "extract" });
    const transcription =
      engine === "tinyasr"
        ? runTinyASR(video, d, { script: info.script, onProgress: report })
        : runWhisperWordTimestamps(video, d, { onProgress: report });
    transcription
      .then((words) => {
        // 先写临时文件，存储空间不足等错误不能破坏上一份可用词表。
        write(d + "/words.json.tmp", alignScriptTerms(words, info.script));
        // 保存原词表和对应引擎，以便重转后仍能找回含原始时间戳的逐字稿。
        if (existsSync(d + "/words.json")) {
          const archive = d + "/transcripts";
          mkdirSync(archive, { recursive: true });
          write(archive + "/" + startedAt + ".json", {
            engine: info.engine ?? "whisper",
            words: read(d + "/words.json"),
          });
        }
        renameSync(d + "/words.json.tmp", d + "/words.json");
        write(d + "/input.json", { ...info, engine });
        transcriptions.delete(id);
        events.send(id, "job:progress", { job: "transcribe", progress: 1 });
      })
      .catch((e) => {
        // 大模型下载的进度输出可能很长，只向界面展示最后一行错误。
        const message = String(e.stderr?.trim() || e.message)
          .split(/[\r\n]/)
          .at(-1)!
          .slice(-320);
        report({ phase: "failed", error: message });
      });
    return { started: true, engine };
  });
  app.post(base + "/lock-cut", async (r: any, reply) => {
    const id = r.params.id,
      d = store.dir(id),
      t = store.loadTimeline(id);
    const transcription = transcriptions.get(id);
    if (transcription && transcription.phase !== "failed")
      return reply.code(409).send({ message: "请等转写结束再锁定粗剪。" });
    // 转码不占写锁。即使旧客户端未发送 If-Match，也要记录开始版本并在提交时原子复查。
    const version = timelineRevision(t);
    const expected = expectedRevision(r.headers["if-match"]);
    if (expected !== undefined && expected !== version)
      throw new TimelineConflict("时间线已更新，请重新加载后再锁定粗剪");
    const key = randomUUID(),
      dir = d + "/cutting-" + key;
    mkdirSync(dir);
    const { mappedSegments, durationFrames } = await buildCutArollAndProxy(
      t.source.rawVideoPath,
      r.body.keepSegments,
      dir,
    );
    t.source.cutVideoPath = d + "/cut-" + key + ".mp4";
    t.source.previewProxyPath = d + "/proxy-" + key + ".mp4";
    renameSync(dir + "/aroll_cut.mp4", t.source.cutVideoPath);
    renameSync(dir + "/aroll_proxy.mp4", t.source.previewProxyPath);
    rmSync(dir, { recursive: true });
    const aligned = remapWordsToCutTimeline(
      existsSync(d + "/words.json") ? read(d + "/words.json") : [],
      mappedSegments,
    );
    write(d + "/words-" + key + ".json", aligned);
    t.source.cutSegments = mappedSegments;
    t.captions = groupWordsToCaptions(aligned);
    t.scenes = [
      {
        kind: "aroll_camera",
        id: "base",
        startFrame: 0,
        endFrame: durationFrames,
        zoomFrom: 1,
        zoomTo: 1.12,
        easing: "smooth",
      },
    ];
    t.factsToVerify = [];
    t.audio = { voiceLufsTarget: -14, sfxCues: [] };
    try {
      const result = store.saveTimeline(id, t, "cut", version);
      return reply.header("ETag", '"' + result.revision + '"').send(t);
    } catch (error) {
      // 冲突时这轮 UUID 对应的文件从未被任何时间线或历史快照引用，仅清理本轮临时产物。
      if (error instanceof TimelineConflict) {
        for (const file of [
          t.source.cutVideoPath,
          t.source.previewProxyPath,
          d + "/words-" + key + ".json",
        ])
          rmSync(file, { force: true });
      }
      throw error;
    }
  });
}
