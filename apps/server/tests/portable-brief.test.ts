import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { buildApp } from "../src/app";
import { ff } from "../src/media/ffmpeg";
import { ProjectStore, write } from "../src/store/project-store";

let root: string, d: string, app: ReturnType<typeof buildApp>;
const endpoint = "/api/projects/test/";
const bundle = (payload: object) =>
  app.inject({ url: endpoint + "creative-bundle", method: "POST", payload });
const digest = (path: string) =>
  createHash("sha256").update(readFileSync(path)).digest("hex");
function inspect(path: string) {
  // 只读 ZIP，校验文件清单、校验和与跨设备引用，不运行压缩包内任何脚本。
  return JSON.parse(
    execFileSync(
      "python3",
      [
        "-I",
        "-B",
        "-c",
        `
import sys,hashlib,json,zipfile
with zipfile.ZipFile(sys.argv[1]) as z:
    assert z.testzip() is None
    print(json.dumps({"brief":json.loads(z.read("brief.json")),"start":z.read("START.md").decode(),
        "files":{p:hashlib.sha256(z.read(p)).hexdigest() for p in z.namelist()}}))
`,
        path,
      ],
      { encoding: "utf-8" },
    ),
  );
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "portable-test-"));
  const store = new ProjectStore(root);
  d = store.createProject("test", "跨设备剪辑");
  await ff(
    "-f",
    "lavfi",
    "-i",
    "color=pink:s=64x64:r=30:d=1",
    "-f",
    "lavfi",
    "-i",
    "sine=d=1",
    join(d, "raw.mp4"),
  );
  write(join(d, "input.json"), { script: "署名信息" });
  write(join(d, "words.json"), [
    { wordId: "w", word: "先", startSec: 0.2, endSec: 0.4 },
  ]);
  writeFileSync(join(d, "assets/selected.png"), "已选择");
  write(join(d, "assets/selected.png.json"), {
    name: "选择.png",
    usage: "原作者甲，署名许可",
  });
  writeFileSync(join(d, "assets/private.png"), "未选择");
  app = buildApp({
    projectsRoot: root,
    audioAssetsRoot: resolve("../../assets/audio"),
  });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await app.close();
  rmSync(root, { recursive: true, force: true });
});

it("本地 ZIP 只带本次简报与勾选内容、审核成片、独立技能和原声转写，媒体字节不变", async () => {
  const mock = vi.fn();
  vi.stubGlobal("fetch", mock);
  const cut = await app.inject({
    url: endpoint + "assets?role=cut&name=review.mp4",
    method: "POST",
    headers: { "content-type": "application/octet-stream" },
    payload: readFileSync(join(d, "raw.mp4")),
  });
  const payload = {
    instruction: "让这里稍作停顿",
    assets: ["assets/selected.png"],
    review: { assetPath: cut.json().assetPath, timeSec: 0.12 },
  };
  const response = await bundle(payload);
  expect(response.statusCode, response.body).toBe(200);
  const { bundlePath } = response.json();
  expect(bundlePath.startsWith(join(d, "requests/"))).toBe(true);
  const { brief, files, start } = inspect(bundlePath);
  expect(start).toContain(".agents/skills/motion-director/SKILL.md");
  // 安装包与跨设备创作包都从同一个公开清单取卡。手工导入的私人记录不应跟随任务离开本机。
  const shared = ".agents/skills/motion-director/references/shared/";
  for (const name of ["LICENSE", "NOTICE"]) {
    expect(files[".agents/skills/motion-director/" + name]).toBe(
      digest(resolve("../..", name)),
    );
  }
  for (const name of [
    "README.md",
    "gap-to-cost.json",
    "example-to-whole.json",
    "layers-apart.json",
    "query-to-result.json",
  ]) {
    expect(files[shared + name]).toBe(
      digest(resolve("../../styles/shared", name)),
    );
  }
  expect(
    Object.keys(files).filter((path) => path.startsWith(shared)),
  ).toHaveLength(11);
  expect(start).not.toContain(payload.instruction);
  expect(JSON.stringify(brief)).not.toContain(root);
  expect(brief.assets[0].usage).toContain("原作者甲");
  expect(brief.referenceScript).toContain("署名信息");
  expect(files[brief.assets[0].assetPath]).toBe(
    digest(join(d, "assets/selected.png")),
  );
  expect(files[brief.review.assetPath]).toBe(
    digest(join(d, cut.json().assetPath)),
  );
  expect(files[brief.source.path]).toBe(digest(join(d, "raw.mp4")));
  expect(files[brief.transcript]).toBe(digest(join(d, "words.json")));
  for (const entry of [
    "SKILL.md",
    "scripts/render.mjs",
    "scripts/public_styles.py",
    "references/direction.md",
    "references/gemini.md",
    "assets/sounds/manifest.json",
    "assets/sounds/tick.wav",
  ])
    expect(files[".agents/skills/motion-director/" + entry]).toBe(
      digest(resolve("../../skills/motion-director", entry)),
    );
  expect(
    Object.keys(files)
      .filter((path) => !path.startsWith(".agents/skills/motion-director/"))
      .sort(),
  ).toEqual(
    [
      "START.md",
      "brief.json",
      brief.source.path,
      brief.transcript,
      brief.assets[0].assetPath,
      brief.review.assetPath,
    ].sort(),
  );
  expect((await bundle(payload)).json().bundlePath).not.toBe(bundlePath);
  expect(readdirSync(join(d, "requests"))).toHaveLength(2);
  expect(mock).not.toHaveBeenCalled();
});

it("锁剪只带锁定版和对应秒级字幕，不夹带原声文件、原始转写或项目数据", async () => {
  const res = await app.inject({
    url: endpoint + "lock-cut",
    method: "POST",
    payload: { keepSegments: [{ id: "s", srcStartSec: 0.1, srcEndSec: 0.9 }] },
  });
  const result = await bundle({ instruction: "", assets: [] });
  const { brief, files } = inspect(result.json().bundlePath);
  expect(brief.source.type).toBe("locked");
  expect(files[brief.source.path]).toBe(digest(res.json().source.cutVideoPath));
  expect(Object.values(files)).not.toContain(digest(join(d, "raw.mp4")));
  expect(brief.captions[0].words[0].startSec).toBe(0.1);
  expect(brief.transcript).toBeUndefined();
  expect(files["transcript.json"]).toBeUndefined();
});

it("不接受客户端指定的文件路径、命令、额外字段、不合法批注与软链接，失败不发布包", async () => {
  const defaults = { instruction: "核对", assets: [] };
  symlinkSync(join(d, "raw.mp4"), join(d, "assets/link.mp4"));
  for (const payload of [
    { ...defaults, command: "禁止执行" },
    { ...defaults, bundlePath: "other.zip" },
    { ...defaults, review: { assetPath: "assets/selected.png", timeSec: 0 } },
    ...[
      "assets/link.mp4",
      "assets/../raw.mp4",
      join(d, "raw.mp4"),
      "../timeline.json",
    ].map((key) => ({ ...defaults, assets: [key] })),
  ])
    expect((await bundle(payload)).statusCode).toBe(400);
  renameSync(join(d, "raw.mp4"), join(root, "external.mp4"));
  symlinkSync(join(root, "external.mp4"), join(d, "raw.mp4"));
  expect((await bundle(defaults)).statusCode).toBe(400);
  expect(readdirSync(join(d, "requests"))).toEqual([]);
});
