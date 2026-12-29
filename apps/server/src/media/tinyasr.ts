import { Worker } from "node:worker_threads";
import { mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ff } from "./ffmpeg";
import type { TranscriptionStatus, WordToken } from "./whisper";

type Recognition = {
  words: { text: string; start: number; end: number }[];
  duration: number;
};

export async function runTinyASR(
  video: string,
  out: string,
  options: {
    script?: string;
    onProgress?: (s: TranscriptionStatus) => void;
  } = {},
): Promise<WordToken[]> {
  const temp = mkdtempSync(join(out, "tinyasr-"));
  try {
    const pcm = join(temp, "audio.f32");
    await ff(
      "-i",
      video,
      "-vn",
      "-ac",
      "1",
      "-ar",
      "16000",
      // 部分手机的音频轨有起始偏移。与波形使用同一时钟，避免首个词之后整体错位。
      "-af",
      "aresample=async=1:first_pts=0",
      "-f",
      "f32le",
      pcm,
    );
    options.onProgress?.({ phase: "prepare" });
    // 只给识别器提示稿件中的专有名词，不把整篇脚本当成实际说过的话。
    const terms = [...new Set(options.script?.match(/[A-Za-z][A-Za-z0-9-]+/g))]
      .join(" ")
      .slice(0, 2048);
    const result = await new Promise<Recognition>((resolve, reject) => {
      let recognized: Recognition | undefined;
      const worker = new Worker(
        new URL("./tinyasr-worker.mjs", import.meta.url),
        { workerData: { pcm, terms }, execArgv: [] },
      );
      worker.on("message", (message: Recognition | TranscriptionStatus) => {
        if ("words" in message) recognized = message;
        else options.onProgress?.(message);
      });
      worker.on("error", reject);
      // 收到结果后仍要等线程结束，确保它已关闭音频文件，再清理本次任务的临时目录。
      worker.on("exit", (code) => {
        if (code === 0 && recognized) resolve(recognized);
        else reject(Error("TinyASR 未返回结果，退出码 " + code));
      });
    });
    options.onProgress?.({ phase: "save" });
    const words: WordToken[] = [];
    for (const { text, start, end } of result.words) {
      if (!text.trim()) continue;
      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start < 0 ||
        end < start ||
        start >= result.duration ||
        start < (words.at(-1)?.startSec ?? 0)
      )
        throw Error("TinyASR 返回的时间戳异常，请检查原片。");
      words.push({
        wordId: "w_" + String(words.length + 1).padStart(4, "0"),
        word: text.trim(),
        startSec: start,
        endSec: Math.min(result.duration, end),
      });
    }
    if (!words.length) throw Error("未识别到人声，请检查原片声音后重试。");
    // 留下未做专有名词校正的原始识别结果，原有的 Whisper 文件不会被覆盖。
    const raw = join(temp, "tinyasr.json");
    writeFileSync(raw, JSON.stringify(result));
    renameSync(raw, join(out, "tinyasr.json"));
    return words;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
