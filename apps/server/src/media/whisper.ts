import {
  existsSync,
  readFileSync,
  mkdtempSync,
  renameSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { ff, run } from "./ffmpeg";
export type WordToken = {
  wordId: string;
  word: string;
  startSec: number;
  endSec: number;
};
// 新电脑可通过 .env.local 指定已安装的 Whisper。没有指定时优先保留原来
// 的 Homebrew 路径，其他安装方式再交给系统的 PATH 查找，无需修改仓库源码。
// 这里只返回一个可执行文件名，模型等参数由 execFile 单独传递，不执行命令字符串。
export function whisperBinary(override?: string) {
  const configured = override?.trim() || process.env.WHISPER_BIN?.trim();
  if (configured) return configured;
  const homebrew = "/opt/homebrew/bin/whisper";
  return existsSync(homebrew) ? homebrew : "whisper";
}

export type TranscriptionStatus = {
  engine?: "tinyasr" | "whisper";
  phase: "extract" | "prepare" | "download" | "recognize" | "save" | "failed";
  percent?: number;
  startedAt?: number;
  error?: string;
};

// Whisper 将模型下载和音频识别分别写到 stderr，两条进度条都从 0 走到 100。
// tqdm 用回车原地刷新，最后一段可能还没有换行，必须立即读它，否则首段识别会一直没提示。
function watchProgress(report: (status: TranscriptionStatus) => void) {
  let tail = "",
    previous = "";
  return (chunk: string) => {
    const lines = (tail + chunk).split(/[\r\n]/);
    tail = lines.at(-1)!.slice(-1024);
    for (const line of lines) {
      const match = /^\s*(\d{1,3})%\|/.exec(line);
      if (!match) continue;
      const percent = Number(match[1]);
      const phase = /frames/.test(line)
        ? "recognize"
        : /iB\b/.test(line)
          ? "download"
          : undefined;
      if (!phase || percent > 100 || previous === phase + percent) continue;
      previous = phase + percent;
      // 下载完仍要校验和加载模型。识别结束也须等张量对齐、结果读取和词表写入成功。
      if (percent === 100)
        report({ phase: phase === "download" ? "prepare" : "save" });
      else report({ phase, percent });
    }
  };
}

export async function runWhisperWordTimestamps(
  video: string,
  out: string,
  options: {
    model?: string;
    binary?: string;
    onProgress?: (status: TranscriptionStatus) => void;
  } = {},
): Promise<WordToken[]> {
  const wav = join(out, "speech.wav");
  await ff("-i", video, "-vn", "-ac", "1", "-ar", "16000", wav);
  options.onProgress?.({ phase: "prepare" });
  // 部分版本跳过失败的音频时也会以 0 退出，独立输出目录可避免把旧 speech.json 当成本次结果。
  const output = mkdtempSync(join(out, "whisper-"));
  try {
    const processResult = run(
      whisperBinary(options.binary),
      [
        wav,
        "--model",
        options.model ?? process.env.WHISPER_MODEL ?? "medium",
        "--word_timestamps",
        "True",
        "--language",
        "zh",
        "--output_format",
        "json",
        "--output_dir",
        output,
        "--verbose",
        "False",
      ],
      { maxBuffer: 16e6 },
    );
    if (options.onProgress)
      processResult.child.stderr
        ?.setEncoding("utf8")
        .on("data", watchProgress(options.onProgress));
    await processResult;
    const result = join(output, "speech.json");
    if (!existsSync(result))
      throw Error("Whisper 未生成逐字稿，请检查音频和模型。");
    const words = JSON.parse(readFileSync(result, "utf8"))
      .segments.flatMap((s: any) => s.words ?? [])
      .map((w: any, i: number) => ({
        wordId: "w_" + String(i + 1).padStart(4, "0"),
        word: w.word,
        startSec: w.start,
        endSec: w.end,
      }));
    if (!words.length) throw Error("未识别到人声，请检查原片声音后重试。");
    renameSync(result, join(out, "speech.json"));
    return words;
  } finally {
    rmSync(output, { recursive: true, force: true });
  }
}
