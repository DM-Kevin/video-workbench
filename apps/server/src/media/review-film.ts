import {
  type FilmSource,
  type FilmLayer,
  type ReviewVersion,
  type Tweak,
  effective,
  FilmLayers,
} from "@workbench/schema";
import { join, extname } from "node:path";
import {
  lstatSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  realpathSync,
  renameSync,
} from "node:fs";
import { copyFile } from "node:fs/promises";
import { ff, probeVideo, run } from "./ffmpeg";
import { reviewDigest } from "../qa/review-check";
import { videoDurationSec } from "../qa/rules-validator";

// 所有来源均为当前项目的普通文件。先限定名称、真实父目录与容器，再读取；拒绝外链和伪装的播放列表。
function local(d: string, name: string) {
  const file = join(d, name);
  const st = lstatSync(file);
  if (
    !st.isFile() ||
    st.nlink !== 1 ||
    !st.size ||
    realpathSync(file) !== join(realpathSync(d), name)
  )
    throw Error("素材路径或文件无效");
  return file;
}
function mediaType(l: FilmLayer) {
  if (!("src" in l)) throw Error("此对象没有媒体文件");
  const ext = extname(l.src).toLowerCase();
  if (l.kind === "image" && /^\.(png|jpe?g|webp)$/.test(ext))
    return ext === ".png"
      ? "png_pipe"
      : ext === ".webp"
        ? "webp_pipe"
        : "jpeg_pipe";
  if (l.kind === "video" && ext === ".mp4") return "mov";
  if ((l.kind === "sfx" || l.kind === "music") && /^\.(wav|mp3|m4a)$/.test(ext))
    return ext === ".m4a" ? "mov" : ext.slice(1);
  throw Error("请核对 " + l.label + " 的素材格式");
}

export function fromVersion(v: ReviewVersion): FilmSource {
  const base = "reviews/" + v.id + ".mp4";
  return (
    v.film ?? {
      base,
      layers: [],
      tweaks: [],
      hashes: { [base]: v.digest },
      duration: v.check.durationSec,
    }
  );
}

export async function prepareFilm(
  d: string,
  id: string,
  temp: string,
  token: unknown,
  previous?: FilmSource,
  release?: unknown,
) {
  const tweaks = structuredClone(previous?.tweaks ?? []);
  // 只有明确点名的对象可解除保护。无关微调继续覆盖新底稿的对应字段。
  if (release !== undefined) {
    if (typeof release !== "string") throw Error("请逐个指定解除保护的对象");
    for (const key of release.split(",")) {
      const [name, field, ...rest] = key.split(".");
      const i = tweaks.findIndex((x) => x.id === name);
      if (i < 0 || rest.length) throw Error("找不到人工修改 " + key);
      if (field !== undefined) {
        const values = tweaks[i].values;
        if (!Object.hasOwn(values, field)) throw Error("找不到人工修改 " + key);
        Reflect.deleteProperty(values, field);
        if (Object.keys(values).length) continue;
      }
      tweaks.splice(i, 1);
    }
  }
  if (token === undefined && !tweaks.length) return;
  const folder = "reviews/" + id;
  const base = folder + "/base.mp4";
  const film: FilmSource = {
    base,
    layers: [],
    tweaks,
    hashes: {},
    duration: videoDurationSec(temp),
  };
  mkdirSync(join(d, folder));
  if (token !== undefined) {
    if (typeof token !== "string" || !/^layers-[a-zA-Z0-9]{6}$/.test(token))
      throw Error("对象清单编号无效");
    const src = "reviews/" + token + "/";
    const path = local(d, src + "layers.json");
    if (lstatSync(path).size > 4e6) throw Error("对象清单过大");
    film.layers = FilmLayers.parse(JSON.parse(readFileSync(path, "utf8")));
    for (const [i, l] of film.layers.entries()) {
      if (l.end > film.duration + 0.05 || l.start >= film.duration)
        throw Error(l.id + " 超出视频时长");
      if (!("src" in l)) continue;
      mediaType(l);
      if (l.src !== i + extname(l.src)) throw Error("素材编号无效");
      const name = folder + "/" + l.src;
      await copyFile(local(d, src + l.src), join(d, name));
      l.src = name;
      film.hashes[name] = await reviewDigest(join(d, name));
    }
  }
  for (const t of tweaks) {
    if (t.id === "$film") continue;
    const old = previous?.layers.find((l) => l.id === t.id);
    if (!old || film.layers.find((l) => l.id === t.id)?.kind !== old.kind)
      throw Error(
        "请保留人工微调对象 " +
          t.id +
          "。若新意见明确替换它，再用 --release 指定编号",
      );
    if ("src" in t.values && t.values.src)
      film.hashes[t.values.src] = previous!.hashes[t.values.src];
  }
  renameSync(temp, join(d, base));
  film.hashes[base] = await reviewDigest(join(d, base));
  await composite(d, film, temp);
  return film;
}

export async function applyChange(
  d: string,
  v: ReviewVersion,
  t: Tweak,
  out: string,
) {
  const f = structuredClone(fromVersion(v));
  const existing = f.tweaks.find((item) => item.id === t.id);
  if (!Object.keys(t.values).length) throw Error("没有微调内容");
  if (existing) Object.assign(existing.values, t.values);
  else f.tweaks.push(t);
  const target = f.layers.find((l) => l.id === t.id);
  if (t.id !== "$film" && "src" in t.values && t.values.src) {
    if (
      !/^assets\/[a-f0-9-]{36}\.(png|jpg|jpeg|webp|mp3|wav|m4a|mp4)$/.test(
        t.values.src,
      )
    )
      throw Error("请先添加本期素材");
    f.hashes[t.values.src] = await reviewDigest(local(d, t.values.src));
  }
  // 纯声音改动复用上一版已经核验的画面，混音始终从原始声音开始，防止增益叠加。
  const sound =
    t.id === "$film"
      ? !("head" in t.values || "tail" in t.values)
      : target?.kind === "music" || target?.kind === "sfx";
  await composite(
    d,
    f,
    out,
    sound ? join(d, "reviews", v.id + ".mp4") : undefined,
  );
  return f;
}

async function composite(
  d: string,
  f: FilmSource,
  out: string,
  reuse?: string,
) {
  const { layers, head, tail, gain } = effective(f);
  const duration = f.duration - head - tail;
  if (duration <= 0 || ((head || tail) && duration < 0.25))
    throw Error("请至少保留 0.25 秒");
  const verified = async (name: string) => {
    const file = local(d, name);
    if (!f.hashes[name] || (await reviewDigest(file)) !== f.hashes[name])
      throw Error("原始素材已变化，无法继续微调");
    return file;
  };
  const base = await verified(f.base);
  const { width, height, hasAudio } = await probeVideo(base);
  if (!hasAudio) throw Error("审片需要带声音的底片");
  const work = mkdtempSync(join(d, "reviews", "render-"));
  try {
    const args = ["-nostdin", "-xerror", "-filter_complex_threads", "2"];
    const filters: string[] = [];
    let count = 0;
    function input(file: string, fmt: string) {
      args.push(
        "-protocol_whitelist",
        "file",
        "-f",
        fmt,
        "-threads",
        "2",
        "-i",
        file,
      );
      return count++;
    }
    input(base, "mov");
    let video = reuse ? input(reuse, "mov") + ":V:0" : "0:V:0",
      voice = "0:a:0";
    const mix: string[] = [],
      jobs: object[] = [];
    for (const l of layers) {
      if (l.kind === "region" || l.hidden || (reuse && "x" in l)) continue;
      const file =
        "src" in l ? await verified(l.src) : join(work, count + ".png");
      const n = input(file, "src" in l ? mediaType(l) : "png_pipe");
      if (!("x" in l)) {
        // 人声作侧链，只有明确标注 duck 的背景音乐才做避让，停顿时自然恢复。
        const delay = Math.round(l.start * 1000);
        filters.push(
          "[" +
            n +
            ":a:0]atrim=duration=" +
            (l.end - l.start) +
            ",asetpts=PTS-STARTPTS,volume=" +
            l.gain +
            "dB,adelay=" +
            delay +
            ":all=1[m" +
            n +
            "]",
        );
        if (l.kind === "music" && l.duck) {
          filters.push(
            "[" + voice + "]asplit=2[voice" + n + "][key" + n + "]",
            "[m" +
              n +
              "][key" +
              n +
              "]sidechaincompress=threshold=0.035:ratio=5:attack=22:release=350[duck" +
              n +
              "]",
          );
          voice = "voice" + n;
          mix.push("[duck" + n + "]");
        } else mix.push("[m" + n + "]");
        continue;
      }
      const w = Math.max(1, Math.round(width * l.w)),
        h = Math.max(1, Math.round(height * l.h));
      if (l.kind === "text") {
        if (w * h > 34000000) throw Error("文本框尺寸过大");
        jobs.push({
          file,
          w,
          h,
          px: Math.max(1, Math.round(l.size * height)),
          text: l.text,
          color: l.color,
        });
      }
      const x = Math.round(width * l.x),
        y = Math.round(height * l.y);
      // 图像等比包含于对象框。静帧在区间内保持，视频播放完自然消失，不取画中画的声音。
      const timing =
        l.kind === "video" ? ",setpts=PTS-STARTPTS+" + l.start + "/TB" : "";
      filters.push(
        "[" +
          n +
          ":V:0]format=rgba,scale=" +
          w +
          ":" +
          h +
          ":force_original_aspect_ratio=decrease" +
          timing +
          "[p" +
          n +
          "]",
        "[" +
          video +
          "][p" +
          n +
          "]overlay=x=" +
          x +
          "+(" +
          w +
          "-w)/2:y=" +
          y +
          "+(" +
          h +
          "-h)/2:enable='gte(t," +
          l.start +
          ")*lt(t," +
          l.end +
          ")'" +
          (l.kind === "video" ? ":eof_action=pass" : "") +
          "[v" +
          n +
          "]",
      );
      video = "v" + n;
    }
    if (jobs.length) {
      const job = join(work, "text.json");
      writeFileSync(job, JSON.stringify(jobs));
      try {
        await run(
          "python3",
          ["-E", "-B", join(import.meta.dirname, "text-layer.py"), job],
          { cwd: work, timeout: 45000 },
        );
      } catch (e: any) {
        throw Error(
          e.stderr?.includes("文字放不下")
            ? "文字放不下，请减小字号、换行或放大文本框"
            : "无法绘制文字，请检查 Python 3、Pillow 和中文字体",
        );
      }
    }
    // 没有实际叠层时原样保留文件。裁头裁尾按帧剪，并同步重置音视频时间戳。
    if (!reuse && !filters.length && !head && !tail && !gain) {
      await copyFile(base, out);
      return;
    }
    if (mix.length) {
      filters.push(
        "[" +
          voice +
          "]" +
          mix.join("") +
          "amix=inputs=" +
          (mix.length + 1) +
          ":duration=first:normalize=0:dropout_transition=0[mixed]",
      );
      voice = "mixed";
    }
    if (head || tail) {
      if (!reuse) {
        filters.push(
          "[" +
            video +
            "]trim=start=" +
            head +
            ":duration=" +
            duration +
            ",setpts=PTS-STARTPTS[cut]",
        );
        video = "cut";
      }
      filters.push(
        "[" +
          voice +
          "]atrim=start=" +
          head +
          ":duration=" +
          duration +
          ",asetpts=PTS-STARTPTS[acut]",
      );
      voice = "acut";
    }
    if (gain || mix.length) {
      filters.push(
        "[" +
          voice +
          "]volume=" +
          gain +
          "dB,alimiter=limit=0.95:latency=1:level=0[aout]",
      );
      voice = "aout";
    }
    if (filters.length) args.push("-filter_complex", filters.join(";"));
    function map(name: string, ...encode: string[]) {
      const passthrough = name.includes(":");
      args.push(
        "-map",
        passthrough ? name : "[" + name + "]",
        encode[0],
        ...(passthrough ? ["copy"] : encode.slice(1)),
      );
    }
    map(
      video,
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "16",
      "-pix_fmt",
      "yuv420p",
    );
    map(voice, "-c:a", "aac", "-b:a", "192k");
    await ff(...args, "-movflags", "+faststart", "-f", "mp4", out);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
