import {
  measureDisplayChars,
  duration,
  type TimelineProject,
  type QaReport,
  type QaIssue,
} from "@workbench/schema";
import { execFileSync } from "node:child_process";
import { existsSync, statSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { assertAsciiPath, read } from "../store/project-store";

const audioRoot = resolve(import.meta.dirname, "../../../../assets/audio");

// 只认项目内的非空普通文件。目录、越界路径、失效链接或仅被创建的空占位文件
// 对渲染器都没有用。先检查再调用 FFmpeg，避免把错误的外部路径交给解码器。
function readyFile(root: string, path: string) {
  try {
    const target = resolve(root, path);
    if (!target.startsWith(resolve(root) + "/")) return false;
    assertAsciiPath(target);
    if (!realpathSync(target).startsWith(realpathSync(root) + "/"))
      return false;
    const stat = statSync(target);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

// 仅允许项目内的本地预渲染视频。拒绝绝对路径、URL、路径穿越、编码后的分隔符及软链接，
// 即使软链接指向项目内其他目录，也不能拿原片或上一次的成片充当 assets 素材。
export function localVideoPath(d: string, path: string) {
  const file = resolve(d, path);
  if (
    !path.startsWith("assets/") ||
    !/^assets\/(?:[a-zA-Z0-9_-][a-zA-Z0-9_. -]*\/)*[a-zA-Z0-9_-][a-zA-Z0-9_. -]*\.mp4$/i.test(
      path,
    ) ||
    !readyFile(d, file) ||
    realpathSync(file) !== resolve(realpathSync(d), path)
  )
    return;
  return file;
}

// 只读取首条非封面视频流。MP4 的容器总时长可能取决于更长的配乐，不能用于裁切判断。
// 限定本地文件协议和 MP4 解封装器，防止伪装的播放列表在校验时访问网络。
export function videoDurationSec(file: string) {
  const data = JSON.parse(
    execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-protocol_whitelist",
        "file",
        "-f",
        "mov",
        "-select_streams",
        "V:0",
        "-show_entries",
        "stream=codec_name,width,height,duration:format_tags=major_brand",
        "-of",
        "json",
        file,
      ],
      { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "pipe"] },
    ),
  );
  const stream = data.streams?.[0];
  const seconds = Number(stream?.duration);
  if (
    !data.format?.tags?.major_brand ||
    /^(?:qt|3g[p2]|heic|avif)/i.test(data.format.tags.major_brand) ||
    !stream?.codec_name ||
    !stream.width ||
    !stream.height ||
    !Number.isFinite(seconds) ||
    seconds <= 0
  )
    throw Error("需要有可用视频轨和时长的 MP4");
  return seconds;
}

export function videoBrollIssues(t: TimelineProject, d: string) {
  const errors: QaIssue[] = [];
  const durations = new Map<string, number>();
  const fps = t.meta.canvas.fps;
  for (const s of t.scenes) {
    if (s.kind !== "video_broll") continue;
    const file = localVideoPath(d, s.videoPath);
    if (!file) {
      errors.push({
        code: "VIDEO_PENDING",
        message: "视频不存在或路径无效，请使用 assets/ 下的本地 MP4",
        sceneId: s.id,
      });
      continue;
    }
    try {
      const sec = durations.get(file) ?? videoDurationSec(file);
      durations.set(file, sec);
      const needed =
        Math.round(s.trimStartSec * fps) + s.endFrame - s.startFrame;
      // ffprobe 秒数精度为小数点后六位，仅容忍微秒舍入误差，不吞掉缺失的一帧。
      if (needed / fps > sec + 1e-6)
        errors.push({
          code: "VIDEO_TOO_SHORT",
          message: "视频从指定入点开始的可用时长不足",
          sceneId: s.id,
        });
    } catch {
      errors.push({
        code: "VIDEO_INVALID",
        message: "无法读取有效 MP4 视频轨",
        sceneId: s.id,
      });
    }
  }
  return errors;
}

// 只提示有计量单位的疑似宣传数字。版本号、步骤号、镜头缩放参数均不能直接推断为事实。
// 递归覆盖左右对比栏和步骤数组，素材路径和颜色值不作为文案扫描。
function hasNumericClaim(value: unknown): boolean {
  if (typeof value === "string")
    return /\d+(?:[.,]\d+)*\s*(?:[%％]|倍|万元|亿元|元|万人|万次|年)/u.test(
      value,
    );
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(
    ([key, item]) =>
      key !== "imagePath" && key !== "glowColor" && hasNumericClaim(item),
  );
}

// 时间线的词可由人工录入；若有粗剪后逐字稿，以逐字稿为锚点来源，避免重剪后旧词 ID 残留。
// 只校验明确声明的锚点，保留无字幕和手工字幕工程的可用性。
function wordIds(t: TimelineProject, d: string) {
  const path = resolve(d, "transcript_cut.json");
  if (existsSync(path)) {
    const transcript = read(path);
    if (Array.isArray(transcript) && transcript.length)
      return new Set(transcript.map((w) => w.wordId));
  }
  return new Set(t.captions.flatMap((c) => c.words.map((w) => w.wordId)));
}

export function runHardRulesQa(t: TimelineProject, d: string): QaReport {
  const { errors, warnings }: QaReport = {
    errors: [],
    warnings: [],
    passed: false,
  };
  const n = duration(t);
  // 时长由锁定的粗剪决定，不能通过在末尾插入镜头、音效来悄悄延长它。
  for (const [i, segment] of t.source.cutSegments.entries()) {
    const previousEnd = t.source.cutSegments[i - 1]?.outEndFrame ?? 0;
    if (
      segment.srcEndSec <= segment.srcStartSec ||
      segment.outStartFrame !== previousEnd ||
      segment.outEndFrame <= segment.outStartFrame
    )
      errors.push({
        code: "INVALID_CUT_RANGE",
        message: "粗剪区间为空或输出帧不连续：" + segment.id,
      });
  }
  const bgm = t.audio.bgm;
  if (
    bgm &&
    !readyFile(bgm.sourceType === "bundled_cc0" ? audioRoot : d, bgm.assetPath)
  )
    errors.push({
      code: "BGM_MISSING",
      message: "背景音乐不存在、为空或路径不可用",
    });
  for (const cue of t.audio.sfxCues) {
    if (cue.frame >= n)
      errors.push({
        code: "SFX_OUT_OF_RANGE",
        message: "音效命中帧超出粗剪：" + cue.id,
        startFrame: cue.frame,
        endFrame: cue.frame + 1,
      });
  }
  for (const id of new Set(t.audio.sfxCues.map((x) => x.sfxId))) {
    if (!readyFile(audioRoot, "sfx/" + id + ".wav"))
      errors.push({ code: "SFX_MISSING", message: "缺少内置音效：" + id });
  }
  errors.push(...videoBrollIssues(t, d));
  // 视频铺满时要检测实际入点，不要拿被遮住的口播首帧判断画面是否纯黑。
  const visible = t.scenes.filter((s) => s.startFrame === 0);
  let black = false;
  const raw = resolve(d, t.source.cutVideoPath);
  const hasCut = readyFile(d, raw);
  if (!hasCut)
    errors.push({
      code: "CUT_MISSING",
      message: "粗剪母版不存在、为空或路径不可用，请先锁定粗剪",
    });
  const foreground = visible.filter((s) => s.kind !== "aroll_camera").at(-1);
  const firstClip = foreground?.kind === "video_broll" ? foreground : undefined;
  const clipPath =
    firstClip && !errors.some((e) => e.sceneId === firstClip.id)
      ? localVideoPath(d, firstClip.videoPath)
      : undefined;
  if (
    visible.length &&
    (clipPath || visible.every((s) => s.kind === "aroll_camera")) &&
    !firstClip?.overlayCaption &&
    !t.captions.some((c) => c.startFrame === 0) &&
    hasCut
  ) {
    try {
      const pixels = execFileSync(
        "ffmpeg",
        [
          "-v",
          "error",
          ...(firstClip
            ? [
                "-ss",
                String(
                  Math.round(firstClip.trimStartSec * t.meta.canvas.fps) /
                    t.meta.canvas.fps,
                ),
              ]
            : []),
          "-i",
          clipPath ?? raw,
          "-frames:v",
          "1",
          "-vf",
          "scale=64:64",
          "-pix_fmt",
          "rgb24",
          "-f",
          "rawvideo",
          "-",
        ],
        { timeout: 5000 },
      );
      black = !pixels.some((v) => v > 12);
    } catch {
      black = true;
    }
  }
  if (
    black ||
    !t.scenes.some(
      (s: any) =>
        s.startFrame === 0 &&
        s.endFrame > 0 &&
        s.opacity !== 0 &&
        s.layout?.opacity !== 0 &&
        s.transitionIn !== "fade_in",
    )
  )
    errors.push({
      code: "FRAME_ZERO_EMPTY",
      message: "首帧无可见画面",
      startFrame: 0,
      endFrame: 1,
    });
  const sceneIds = new Set(t.scenes.map((s) => s.id));
  const factScenes = new Set(t.factsToVerify.map((fact) => fact.sceneId));
  const anchors = wordIds(t, d);
  for (const fact of t.factsToVerify) {
    if (!sceneIds.has(fact.sceneId))
      errors.push({
        code: "UNKNOWN_FACT_SCENE",
        message: "事实指向不存在的镜头：" + fact.id,
        sceneId: fact.sceneId,
      });
  }
  for (const s of t.scenes) {
    if (s.endFrame > n || s.endFrame <= s.startFrame)
      errors.push({
        code: "SCENE_OUT_OF_RANGE",
        message: "镜头区间为空或超出粗剪",
        sceneId: s.id,
        startFrame: s.startFrame,
        endFrame: s.endFrame,
      });
    if (s.anchorWordIds?.some((id) => !anchors.has(id)))
      errors.push({
        code: "UNKNOWN_WORD_ANCHOR",
        message: "镜头引用的词锚点不存在",
        sceneId: s.id,
      });
    if (
      s.kind === "video_broll" &&
      !factScenes.has(s.id) &&
      hasNumericClaim(s.overlayCaption)
    )
      warnings.push({
        code: "NUMERIC_CLAIM_REVIEW",
        message: "视频说明含未登记的数字，请复核来源",
        sceneId: s.id,
      });
    if (s.kind === "motion_broll" || s.kind === "pip_overlay") {
      // 数据卡按设计必须登记事实。其他模板仍需人审，不能用正则表达式代替事实查证。
      if (!factScenes.has(s.id)) {
        if (s.templateId === "data_metric")
          errors.push({
            code: "MISSING_METRIC_FACT",
            message: "数据卡缺少对应的待核验事实",
            sceneId: s.id,
          });
        else if (hasNumericClaim(s.props))
          warnings.push({
            code: "NUMERIC_CLAIM_REVIEW",
            message: "文案含未登记的数字，请复核来源",
            sceneId: s.id,
          });
      }
      const a = s.kind === "motion_broll" ? s.imageAsset : undefined,
        path =
          a?.assetPath ??
          (s.templateId === "screenshot_spotlight"
            ? String(s.props.imagePath)
            : undefined);
      if (
        a?.status === "prompt_draft" ||
        ((a || s.templateId === "screenshot_spotlight") &&
          (!path || !readyFile(resolve(d, "assets"), resolve(d, path))))
      )
        errors.push({
          code: "IMAGE_NOT_MATERIALIZED",
          sceneId: s.id,
          message: "配图未就绪",
        });
    }
  }
  if (t.factsToVerify.some((x) => !x.verified))
    errors.push({ code: "UNVERIFIED_FACTS", message: "存在未确认的事实" });
  const changes = new Set<number>();
  // 字幕组件只显示命中的第一条，因此重叠会丢字。对副本按开始帧排序，
  // 保留此前最晚结束帧，即使较短的字幕完全嵌在长字幕内也不会漏检。
  let lastEnd = 0;
  for (const c of [...t.captions].sort((a, b) => a.startFrame - b.startFrame)) {
    if (c.endFrame > n || c.endFrame <= c.startFrame)
      errors.push({
        code: "CAPTION_OUT_OF_RANGE",
        message: "字幕区间为空或超出粗剪",
        captionId: c.id,
        startFrame: c.startFrame,
        endFrame: c.endFrame,
      });
    if (c.startFrame < lastEnd)
      errors.push({
        code: "CAPTION_OVERLAP",
        message: "单行字幕与前一条重叠",
        captionId: c.id,
        startFrame: c.startFrame,
        endFrame: Math.min(c.endFrame, lastEnd),
      });
    lastEnd = Math.max(lastEnd, c.endFrame);
    if (c.anchorWordIds?.some((id) => !anchors.has(id)))
      errors.push({
        code: "UNKNOWN_WORD_ANCHOR",
        message: "字幕引用的词锚点不存在",
        captionId: c.id,
      });
    for (const word of c.words) {
      if (
        word.startFrame < c.startFrame ||
        word.endFrame > c.endFrame ||
        word.endFrame <= word.startFrame ||
        word.endFrame > n
      )
        errors.push({
          code: "WORD_OUT_OF_RANGE",
          message: "词时码为空或超出所在字幕、粗剪区间：" + word.wordId,
          captionId: c.id,
          startFrame: word.startFrame,
          endFrame: word.endFrame,
        });
    }
    const width = measureDisplayChars(c.text);
    if (width > 14)
      errors.push({
        code: "CAPTION_OVERFLOW",
        captionId: c.id,
        message: "字幕超过14字",
      });
    if (width * 30 > 7 * (c.endFrame - c.startFrame))
      warnings.push({
        code: "CAPTION_TOO_FAST",
        captionId: c.id,
        message: "字幕超过每秒7字",
      });
    for (const x of [c, ...c.words]) {
      changes.add(x.startFrame);
      changes.add(x.endFrame);
    }
  }
  // 两个相邻事件之间的“是否有运动镜头”恒定；只扫事件边界，避免畸长的错误
  // 帧号导致同步质检逐帧阻塞。仍计入末尾静止段，并允许连续相同景别跨镜头累计。
  const edges = new Set([0, n, ...changes]);
  for (const s of t.scenes) {
    edges.add(s.startFrame);
    edges.add(s.endFrame);
  }
  let start = 0,
    wasMoving = false;
  for (const f of [...edges].sort((a, b) => a - b)) {
    if (f > n) break;
    if (wasMoving) start = f;
    const active = t.scenes.filter((s) => s.startFrame <= f && s.endFrame > f);
    const moving = active.some(
      (s) => s.kind !== "aroll_camera" || s.zoomFrom !== s.zoomTo,
    );
    if (
      f === n ||
      moving ||
      changes.has(f) ||
      active.some(
        (s) =>
          s.startFrame === f &&
          (s.kind !== "aroll_camera" ||
            !t.scenes.some(
              (prev) =>
                prev.kind === "aroll_camera" &&
                prev.endFrame === f &&
                prev.zoomTo === s.zoomFrom,
            )),
      )
    ) {
      if (f - start > 60)
        errors.push({
          code: "STATIC_GAP_EXCEEDED",
          message: "静止超过两秒",
          startFrame: start,
          endFrame: f,
        });
      start = f;
    }
    wasMoving = moving;
  }
  return { passed: !errors.length, errors, warnings };
}
