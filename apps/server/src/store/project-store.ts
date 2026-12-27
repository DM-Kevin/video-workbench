import {
  existsSync,
  copyFileSync,
  constants,
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  unlinkSync,
} from "node:fs";
import { join, resolve, dirname } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { TimelineProjectSchema, type TimelineProject } from "@workbench/schema";
export class AsciiPathError extends Error {
  name = "AsciiPathError";
}
export function assertAsciiPath(p: string) {
  // 同时检查已有父目录，防止软链接绕过英文路径限制。
  let a = resolve(p);
  while (!existsSync(a)) a = dirname(a);
  if (/[^ -~]/.test(p + resolve(p) + realpathSync(a)))
    throw new AsciiPathError("请将工程和素材移动至纯英文路径");
}
export function safeId(id: string) {
  if (!/^[\w-]+$/.test(id)) throw Error("非法编号");
  return id;
}
export const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
export const write = (p: string, o: unknown) =>
  writeFileSync(p, JSON.stringify(o, null, 2));
// 对已通过 Zod 的时间线取摘要。格式化 JSON 不改变版本，任何实际内容变化都会让旧任务失效。
export function timelineRevision(t: TimelineProject) {
  return createHash("sha256").update(JSON.stringify(t)).digest("hex");
}
export class TimelineConflict extends Error {}

// 同时服务于网页和独立 CLI 进程。只做“读版本→比较→写入”仍有竞争窗口，
// 因此用本机文件系统的排他创建将读取、比较、快照和原子替换放在同一个临界区内。
export function save(
  d: string,
  input: unknown,
  reason: string,
  expectedRevision?: string,
) {
  assertAsciiPath(d);
  const t = TimelineProjectSchema.parse(input),
    timelinePath = join(d, "timeline.json");
  const lock = timelinePath + ".lock";
  try {
    writeFileSync(lock, String(process.pid), { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    // 不根据超时擅自抢锁，避免慢盘上的合法写入被覆盖。若进程意外退出，可据文件里的 PID 排查。
    throw new TimelineConflict(
      "另一个进程正在保存时间线，请重试。若持续失败，请检查 " +
        lock +
        " 中的进程号",
    );
  }
  try {
    const old = TimelineProjectSchema.parse(read(timelinePath));
    if (
      expectedRevision !== undefined &&
      timelineRevision(old) !== expectedRevision
    )
      throw new TimelineConflict(
        "时间线版本已变化，请重新读取项目并生成任务，当前修改未写入",
      );

    if (old.projectId !== t.projectId) throw Error("项目编号不符");
    const dir = join(d, "snapshots");
    mkdirSync(dir, { recursive: true });
    const snapshotId =
      String(
        Math.max(
          Date.now(),
          ...readdirSync(dir).map((n) => Number(n.split("_")[0]) + 1 || 0),
        ),
      ) +
      "_" +
      safeId(reason) +
      ".json";
    // 只有通过版本比对的粗剪或回滚才允许切换公共媒体别名，防止旧转码污染当前预览和逐字稿。
    if (reason === "rollback" || reason === "cut") restoreMedia(d, t);
    write(join(dir, snapshotId), old);
    const temp = timelinePath + "." + randomUUID();
    write(temp, t);
    renameSync(temp, timelinePath);
    return { timelinePath, snapshotId, revision: timelineRevision(t) };
  } finally {
    unlinkSync(lock);
  }
}
// 粗剪单向重建；保留每次粗剪的独立版本，回滚时绝不重算旧锚点。
export function restoreMedia(d: string, t: TimelineProject) {
  const name = t.source.cutVideoPath.split("/").pop()!;
  if (!/^cut-[a-f0-9-]+[.]mp4$/.test(name)) return;
  const key = name.slice(4, -4);
  for (const [src, dest] of [
    [name, "aroll_cut.mp4"],
    ["proxy-" + key + ".mp4", "aroll_proxy.mp4"],
    ["words-" + key + ".json", "transcript_cut.json"],
  ]) {
    copyFileSync(join(d, src), join(d, dest), constants.COPYFILE_FICLONE);
  }
}
export class ProjectStore {
  constructor(public root: string) {
    assertAsciiPath(root);
    mkdirSync(root, { recursive: true });
  }
  dir(id: string) {
    const d = resolve(this.root, safeId(id));
    assertAsciiPath(d);
    return d;
  }
  createProject(id: string, title: string) {
    const d = this.dir(id);
    mkdirSync(d);
    for (const name of ["assets", "snapshots", "requests", "qa", "exports"])
      mkdirSync(join(d, name));
    write(
      join(d, "timeline.json"),
      TimelineProjectSchema.parse({
        version: "1.0",
        projectId: id,
        meta: {
          title,
          stylePreset: "xiaopu-dark-vibe",
          canvas: { width: 1080, height: 1920, fps: 30 },
          previewSampleSeconds: 15,
        },
        source: {
          rawVideoPath: d + "/raw.mp4",
          cutVideoPath: d + "/aroll_cut.mp4",
          previewProxyPath: d + "/aroll_proxy.mp4",
          cutSegments: [],
        },
        scenes: [],
        captions: [],
        factsToVerify: [],
        audio: { voiceLufsTarget: -14, sfxCues: [] },
      }),
    );
    return d;
  }
  loadTimeline(id: string) {
    return TimelineProjectSchema.parse(read(this.dir(id) + "/timeline.json"));
  }
  saveTimeline(
    id: string,
    t: TimelineProject,
    reason: string,
    expectedRevision?: string,
  ) {
    return save(this.dir(id), t, reason, expectedRevision);
  }
  listSnapshots(id: string) {
    return readdirSync(this.dir(id) + "/snapshots")
      .filter((n) => n.endsWith(".json"))
      .sort()
      .reverse();
  }
  rollbackSnapshot(id: string, snap: string, expectedRevision?: string) {
    if (!this.listSnapshots(id).includes(snap)) throw Error("未知快照");
    const t = TimelineProjectSchema.parse(
      read(this.dir(id) + "/snapshots/" + snap),
    );
    return this.saveTimeline(id, t, "rollback", expectedRevision);
  }
}
