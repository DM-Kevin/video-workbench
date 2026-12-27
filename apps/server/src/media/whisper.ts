import { existsSync, readFileSync } from "node:fs";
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

export async function runWhisperWordTimestamps(
  video: string,
  out: string,
  options: { model?: string; binary?: string } = {},
): Promise<WordToken[]> {
  const wav = join(out, "speech.wav");
  await ff("-i", video, "-vn", "-ac", "1", "-ar", "16000", wav);
  await run(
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
      out,
      "--verbose",
      "False",
    ],
    { maxBuffer: 16e6 },
  );
  return JSON.parse(readFileSync(join(out, "speech.json"), "utf8"))
    .segments.flatMap((s: any) => s.words ?? [])
    .map((w: any, i: number) => ({
      wordId: "w_" + String(i + 1).padStart(4, "0"),
      word: w.word,
      startSec: w.start,
      endSec: w.end,
    }));
}
