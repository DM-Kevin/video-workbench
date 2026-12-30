import { FilmLayers, effective, type ReviewVersion } from "@workbench/schema";
import { run } from "../../../apps/server/src/media/ffmpeg";
import { reviewDigest } from "../../../apps/server/src/qa/review-check";
import { basename, dirname, extname, join, resolve } from "node:path";
import {
  constants,
  copyFileSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";

// 引用路径只由本机命令行解析，相对于清单。服务端只接触编号后的副本，既不执行导演工程，也不接受任意路径。
export async function withLayers<T>(
  dir: string,
  manifest: string | undefined,
  send: (token?: string) => Promise<T>,
) {
  if (manifest === undefined) return send();
  const file = resolve(manifest);
  const layers = FilmLayers.parse(JSON.parse(readFileSync(file, "utf8")));
  const parent = join(dir, "reviews");
  if (!lstatSync(dir).isDirectory() || !lstatSync(parent).isDirectory())
    throw Error("审片目录无效");
  const temp = mkdtempSync(join(parent, "layers-"));
  try {
    for (const [i, l] of layers.entries()) {
      if (!("src" in l)) continue;
      const src = resolve(dirname(file), l.src);
      const ext = extname(src).toLowerCase();
      if (
        !lstatSync(src).isFile() ||
        !/^\.(mp4|png|webp|jpe?g|wav|m4a|mp3)$/.test(ext)
      )
        throw Error("请使用本地图片、MP4 或音频素材");
      l.src = i + ext;
      copyFileSync(src, join(temp, l.src));
    }
    writeFileSync(join(temp, "layers.json"), JSON.stringify(layers), {
      flag: "wx",
    });
    return await send(basename(temp));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

// 只为本轮退回的意见提取定位图，不碰用户工程。图和对象仅提供上下文，不把框选近似命中当成指令。
export async function revisionContext(dir: string, v: ReviewVersion) {
  const film = v.film ? effective(v.film) : { head: 0, layers: [] };
  if (!v.notes.length) return;
  const info = v.notes.map((n) => {
    const start = n.timeSec + film.head,
      end = (n.endSec ?? n.timeSec) + film.head;
    const b = n.box;
    const candidates = film.layers.filter(
      (l) =>
        (l.start <= start || l.start < end) &&
        l.end > start &&
        (!b ||
          ("x" in l &&
            b.x < l.x + l.w &&
            b.y < l.y + l.h &&
            b.x + b.width > l.x &&
            b.y + b.height > l.y)),
    );
    return {
      ...n,
      sourceStart: start,
      sourceEnd: n.endSec === undefined ? undefined : end,
      target: film.layers.find((l) => l.id === n.targetId),
      nearby: candidates
        .map((l) => ({ id: l.id, label: l.label, cue: l.cue }))
        .slice(0, 24),
      frame: undefined as string | undefined,
    };
  });
  const folder = join(dir, "reviews");
  if (
    !/^[a-f0-9-]{36}$/.test(v.id) ||
    !lstatSync(dir).isDirectory() ||
    !lstatSync(folder).isDirectory()
  )
    throw Error("审片记录目录无效");
  const file = join(folder, v.id + ".mp4");
  if (!lstatSync(file).isFile() || (await reviewDigest(file)) !== v.digest)
    throw Error("退回版已发生变化，请先核对原件");
  // 大量批注不必重复解码整片。先给最早的十二个定位图，其他意见仍完整保留。
  for (const n of info.slice(0, 12)) {
    if (!/^[a-f0-9-]{36}$/.test(n.id)) continue;
    const dest = join(folder, "note-" + n.id + ".jpg");
    if (!lstatSync(dest, { throwIfNoEntry: false })) {
      const tmp = mkdtempSync(join(folder, "frame-"));
      try {
        const shot = join(tmp, "image.jpg");
        const t = Math.max(
          0,
          Math.min(n.timeSec, v.check.durationSec - 1 / v.check.fps),
        );
        await run(
          "ffmpeg",
          [
            "-v",
            "error",
            "-nostdin",
            "-protocol_whitelist",
            "file",
            "-ss",
            String(t),
            "-f",
            "mov",
            "-i",
            file,
            "-frames:v",
            "1",
            "-map",
            "0:V:0",
            "-vf",
            "scale=960:960:force_original_aspect_ratio=decrease",
            "-q:v",
            "3",
            "-update",
            "1",
            shot,
          ],
          { timeout: 15000 },
        );
        copyFileSync(shot, dest, constants.COPYFILE_EXCL);
      } catch {
        // 某些可变帧率片尾没有完整帧，仍然把原始时间码和指向对象交给导演。
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    }
    if (lstatSync(dest, { throwIfNoEntry: false })?.isFile()) n.frame = dest;
  }
  return info;
}
