import { expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { buildApp } from "../src/app";
import { ff } from "../src/media/ffmpeg";
import { ProjectStore, write } from "../src/store/project-store";
import { Events } from "../src/store/file-watcher";

it("下载和识别分开上报，重连能读取进度，连点不能覆盖原稿，只有新词表落盘才算完成", async () => {
  const projectsRoot = mkdtempSync(resolve("../../projects/transcribe-"));
  const dir = new ProjectStore(projectsRoot).createProject("demo", "测试");
  const app = buildApp({
    projectsRoot,
    audioAssetsRoot: resolve("../../assets/audio"),
  });
  const send = vi.spyOn(Events.prototype, "send");
  const path = "/api/projects/demo/";
  const start = (referenceScript: string) =>
    app.inject({
      method: "POST",
      url: path + "transcribe",
      payload: { referenceScript, engine: "whisper" },
    });
  const get = async () =>
    (await app.inject({ url: path + "transcript" })).json();
  try {
    write(dir + "/input.json", { script: "" });
    await ff("-f", "lavfi", "-i", "sine=d=0.5", dir + "/raw.mp4");
    // 用一个可控的本机命令模拟 Whisper 的两条 tqdm 进度条。真正执行提取音频、启动进程和读写项目。
    const binary = projectsRoot + "/whisper";
    vi.stubEnv("WHISPER_BIN", binary);
    writeFileSync(
      binary,
      `#!/bin/sh
cd "$(dirname "$1")" || exit 1
for arg do
  if test "$arg" = "--output_dir"; then shift; output="$1"; break; fi
  shift
done
printf '\\r 42%%|###| 41.0MiB/98.0MiB [00:01<00:02, 20.0MiB/s]\\r100%%|###| 98.0MiB/98.0MiB [00:04<00:00, 20.0MiB/s]\\n' >&2
printf '\\r  0%%|   | 0/5000 [00:00<?, ?frames/s]\\r 30%%|#  | 1500/5000 [00:02<00:04, 750frames/s]' >&2
for i in $(seq 1 100); do test -e finish && break; sleep 0.04; done
printf '\\r100%%|###| 5000/5000 [00:06<00:00, 800frames/s]\\n' >&2
echo '{"segments":[{"words":[{"word":"今天","start":0,"end":0.5}]}]}' > "$output/speech.json"
`,
      { mode: 0o700 },
    );
    expect((await start("第一份")).json().started).toBe(true);
    expect((await start("第二份")).statusCode).toBe(409);
    await vi.waitFor(
      async () =>
        expect(await get()).toMatchObject({
          script: "第一份",
          words: [],
          transcription: { phase: "recognize", percent: 30 },
        }),
      { timeout: 3000 },
    );
    expect(send).toHaveBeenCalledWith(
      "demo",
      "job:progress",
      expect.objectContaining({
        job: "transcribe",
        phase: "download",
        percent: 42,
      }),
    );
    expect(send).not.toHaveBeenCalledWith(
      "demo",
      "job:progress",
      expect.objectContaining({ progress: 1 }),
    );
    writeFileSync(dir + "/finish", "");
    await vi.waitFor(
      async () => expect((await get()).words[0]?.word).toBe("今天"),
      { timeout: 3000 },
    );
    expect(send).toHaveBeenCalledWith(
      "demo",
      "job:progress",
      expect.objectContaining({ job: "transcribe", progress: 1 }),
    );
    // Whisper 跳过坏音频时可能以零退出。保留原来的词表，同时把失败状态交给页面重试。
    writeFileSync(binary, "#!/bin/sh\nexit 0\n");
    expect((await start("重试")).json().started).toBe(true);
    await vi.waitFor(
      async () => expect((await get()).transcription?.error).toBeTruthy(),
      { timeout: 3000 },
    );
    expect((await get()).words[0]?.word).toBe("今天");
  } finally {
    send.mockRestore();
    vi.unstubAllEnvs();
    await app.close();
    rmSync(projectsRoot, { recursive: true, force: true });
  }
});

it("默认使用 TinyASR，保存真实时间和引擎来源，未知引擎不能触发转写或改稿", async () => {
  const projectsRoot = mkdtempSync(resolve("../../projects/asr-default-"));
  const dir = new ProjectStore(projectsRoot).createProject("demo", "测试");
  const app = buildApp({
    projectsRoot,
    audioAssetsRoot: resolve("../../assets/audio"),
  });
  const path = "/api/projects/demo/";
  const get = async () =>
    (await app.inject({ url: path + "transcript" })).json();
  try {
    write(dir + "/input.json", { script: "旧稿" });
    expect((await get()).defaultEngine).toBe("tinyasr");
    expect(
      (
        await app.inject({
          method: "POST",
          url: path + "transcribe",
          payload: { engine: "other", referenceScript: "覆盖" },
        })
      ).statusCode,
    ).toBe(400);
    expect((await get()).script).toBe("旧稿");
    // 只代替会下载外部资源的识别过程。路由、脚本校正、状态与结果落盘照常运行。
    const tiny = await import("../src/media/tinyasr");
    vi.spyOn(tiny, "runTinyASR").mockResolvedValue([
      { wordId: "w_0001", word: "第一", startSec: 1.12, endSec: 1.48 },
    ]);
    const response = await app.inject({
      method: "POST",
      url: path + "transcribe",
      payload: { referenceScript: "第一段" },
    });
    expect(response.json()).toMatchObject({ started: true, engine: "tinyasr" });
    await vi.waitFor(async () =>
      expect(await get()).toMatchObject({
        engine: "tinyasr",
        script: "第一段",
        words: [
          { reason: "silence" },
          { word: "第一", startSec: 1.12, endSec: 1.48 },
        ],
      }),
    );
  } finally {
    vi.restoreAllMocks();
    await app.close();
    rmSync(projectsRoot, { recursive: true, force: true });
  }
});

it("粗剪波形按原片秒数对齐，左侧静音和右侧人声位置可区分", async () => {
  const projectsRoot = mkdtempSync(resolve("../../projects/waveform-"));
  const dir = new ProjectStore(projectsRoot).createProject("demo", "测试");
  const app = buildApp({
    projectsRoot,
    audioAssetsRoot: resolve("../../assets/audio"),
  });
  try {
    write(dir + "/input.json", { info: { hasAudio: true, durationSec: 2 } });
    await ff(
      "-f",
      "lavfi",
      "-i",
      "sine=f=330:d=2,volume=enable='lt(t,1)':volume=0",
      dir + "/raw.mp4",
    );
    const response = await app.inject({ url: "/api/projects/demo/waveform" });
    expect(response.statusCode).toBe(200);
    const { peaks } = response.json();
    expect(peaks.length).toBeGreaterThan(600);
    expect(Math.max(...peaks.slice(0, peaks.length * 0.35))).toBe(0);
    expect(Math.max(...peaks.slice(peaks.length * 0.65))).toBeGreaterThan(0.8);
  } finally {
    await app.close();
    rmSync(projectsRoot, { recursive: true, force: true });
  }
});
