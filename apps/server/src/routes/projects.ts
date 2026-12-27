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
import { runWhisperWordTimestamps } from "../media/whisper";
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
      .map((id) => ({
        projectId: id,
        title: store.loadTimeline(id).meta.title,
      })),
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
  app.get(base + "/transcript", async (r: any) => {
    const d = store.dir(r.params.id);
    return {
      ...read(d + "/input.json"),
      words: existsSync(d + "/words.json")
        ? detectSilenceAndRepeats(read(d + "/words.json"))
        : [],
    };
  });
  app.post(base + "/transcribe", async (r: any) => {
    const id = r.params.id,
      d = store.dir(id),
      info = read(d + "/input.json");
    info.script = r.body?.referenceScript ?? info.script;
    write(d + "/input.json", info);
    const send = (data: object) =>
      events.send(id, "job:progress", { job: "transcribe", ...data });
    send({ progress: 0 });
    runWhisperWordTimestamps(store.loadTimeline(id).source.rawVideoPath, d)
      .then((words) => {
        write(d + "/words.json", alignScriptTerms(words, info.script));
        send({ progress: 1 });
      })
      .catch((e) => send({ error: e.message }));
    return { started: true };
  });
  app.post(base + "/lock-cut", async (r: any, reply) => {
    const id = r.params.id,
      d = store.dir(id),
      t = store.loadTimeline(id);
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
