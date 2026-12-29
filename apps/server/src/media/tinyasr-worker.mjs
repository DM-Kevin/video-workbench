// 识别在独立线程内完成。即使连续处理长口播，页面仍可以读取原片、订阅进度或打开其他项目。
// 仅模型首次安装需要联网，固定下载地址中永远不包含原稿、音频或用户目录。
import { parentPort, workerData } from "node:worker_threads";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash, randomUUID } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  rmSync,
  openSync,
  closeSync,
  readSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

// 官方固定版本的单线程 SIMD 运行时、中文模型和语音活动检测模型。二进制文件不放入项目仓库。
// https://github.com/dkaraush/tinyasr/tree/8bdecc4d2bdd3eb53f3c7961372f8b102ea86dd0
const version = "8bdecc4d2bdd3eb53f3c7961372f8b102ea86dd0";
const files = [
  [
    "web/tinyasr.wasm",
    885977,
    "feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7",
  ],
  [
    "models/silero_vad.onnx.gz",
    1936861,
    "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13",
  ],
  [
    "models/zh.tzf.gz",
    37248441,
    "5c381dab6ed388ac485c957835e3fe0d67edaebf00c98163b0666dabab478eea",
  ],
];
const cache =
  process.env.TINYASR_CACHE ||
  join(homedir(), ".cache", "jingxu", "tinyasr", version);
const report = (phase, percent) => parentPort.postMessage({ phase, percent });

async function loadFiles() {
  mkdirSync(cache, { recursive: true });
  const buffers = [];
  const total = files.reduce((n, [, size]) => n + size, 0);
  let done = 0;
  for (const [file, size, digest] of files) {
    const path = join(cache, file.split("/").pop());
    const valid = (bytes) =>
      bytes.length === size &&
      createHash("sha256").update(bytes).digest("hex") === digest;
    let bytes;
    try {
      bytes = readFileSync(path);
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    if (!bytes || !valid(bytes)) {
      let last = -1,
        received = 0;
      const update = () => {
        const percent = Math.min(
          99,
          Math.floor(((done + received) * 100) / total),
        );
        if (percent !== last) report("download", (last = percent));
      };
      update();
      try {
        // 使用系统 curl 以兼容 Mac 上已配置的代理。禁用用户配置文件，并限制下载体积、协议和超时。
        const result = promisify(execFile)(
          "curl",
          [
            "-q",
            "-fsSL",
            "--proto",
            "=https",
            "--connect-timeout",
            "12",
            "--max-time",
            "160",
            "--max-filesize",
            String(size),
            "https://raw.githubusercontent.com/dkaraush/tinyasr/" +
              version +
              "/" +
              file,
          ],
          { encoding: "buffer", maxBuffer: size + 1024 },
        );
        result.child.stdout.on("data", (chunk) => {
          received += chunk.length;
          update();
        });
        bytes = (await result).stdout;
      } catch {
        throw Error(
          "TinyASR 模型下载失败，请检查 GitHub 连接后重试，或手动选择 Whisper。",
        );
      }
      if (!valid(bytes))
        throw Error("TinyASR 文件校验失败，未加载该文件，请重试。");
      // 不同项目可能同时首次启动。只发布完整、校验通过的缓存，避免读取到半个模型。
      const temp = path + "." + randomUUID();
      try {
        writeFileSync(temp, bytes, { flag: "wx" });
        renameSync(temp, path);
      } finally {
        rmSync(temp, { force: true });
      }
    }
    buffers.push(bytes);
    done += size;
  }
  return buffers;
}

async function recognize() {
  const [wasm, vad, asr] = await loadFiles();
  report("prepare");
  const { exports: x } = new WebAssembly.Instance(
    new WebAssembly.Module(wasm),
    { env: { now: () => performance.now() / 1000 } },
  );
  // WASM 分配内存后可能更换底层缓冲区。每次拷入音频或读取 C 字符串都重新取得视图。
  const memory = () => new Uint8Array(x.memory.buffer);
  const put = (bytes) => {
    const ptr = x.tinyasr_alloc(bytes.length);
    memory().set(bytes, ptr);
    return [ptr, bytes.length];
  };
  const cstr = (ptr) => {
    const view = memory();
    return new TextDecoder().decode(view.subarray(ptr, view.indexOf(0, ptr)));
  };
  const error = x.tinyasr_alloc(512);
  const model = put(gunzipSync(asr)),
    detector = put(gunzipSync(vad));
  const engine = x.tinyasr_load(...model, ...detector, error, 512);
  x.tinyasr_dealloc(...model);
  x.tinyasr_dealloc(...detector);
  if (!engine) throw Error(cstr(error) || "TinyASR 模型加载失败");
  const lang = put(Buffer.from("zh-Hans\0"));
  const file = x.tinyasr_file_new(engine, lang[0], 4, error, 512);
  if (!file) throw Error(cstr(error) || "TinyASR 中文识别初始化失败");
  if (workerData.terms) {
    const context = put(Buffer.from(workerData.terms + "\0"));
    x.tinyasr_file_set_context(file, 0, 0, context[0], 0);
    x.tinyasr_dealloc(...context);
  }
  // FFmpeg 已按 16 kHz 单声道输出小端浮点数，每次只传 5 秒。以引擎实际解码的位置报告进度，
  // 不把已读取的音频长度当作已识别长度。最后再取出仍留在引擎中的尾句。
  const path = workerData.pcm;
  const duration = statSync(path).size / (16000 * 4);
  const block = Buffer.alloc(5 * 16000 * 4);
  const ptr = x.tinyasr_alloc(block.length);
  const words = [];
  const drain = () => {
    let json;
    while ((json = x.tinyasr_file_next(file))) {
      words.push(...JSON.parse(cstr(json)));
      report(
        "recognize",
        Math.min(
          99,
          Math.floor((100 * x.tinyasr_file_position(file)) / duration),
        ),
      );
    }
  };
  report("recognize", 0);
  const fd = openSync(path, "r");
  try {
    let n;
    while ((n = readSync(fd, block, 0, block.length, null))) {
      memory().set(block.subarray(0, n), ptr);
      x.tinyasr_file_push(file, ptr, n / 4);
      drain();
    }
    x.tinyasr_file_finish(file);
    drain();
    parentPort.postMessage({ words, duration });
  } finally {
    closeSync(fd);
    x.tinyasr_file_free(file);
    x.tinyasr_free(engine);
    // 线程随本次转写退出，连同独占的 WASM 实例释放剩余缓冲区。
  }
}
await recognize();
