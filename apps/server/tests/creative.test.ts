import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  existsSync,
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
import { ff } from "../src/media/ffmpeg";
import { ProjectStore, read, write } from "../src/store/project-store";
import { buildApp } from "../src/app";

let app: ReturnType<typeof buildApp>,
  store: ProjectStore,
  root: string,
  d: string,
  raw: string;
const prefix = "/api/projects/case/";
const list = async () => (await app.inject({ url: prefix + "assets" })).json();
const post = (payload: object) =>
  app.inject({ url: prefix + "creative-brief", method: "POST", payload });
const upload = (name: string, role?: string, body = readFileSync(raw)) =>
  app.inject({
    method: "POST",
    url:
      prefix +
      "assets?" +
      new URLSearchParams({
        name,
        usage: "视频用途",
        ...(role ? { role } : {}),
      }),
    headers: { "content-type": "application/octet-stream" },
    payload: body,
  });

beforeEach(async () => {
  // 测试只接触独立临时目录。音轨刻意长于画面，确保批注上限取视频轨实际时长。
  root = mkdtempSync(join(tmpdir(), "creative-test-"));
  store = new ProjectStore(root);
  d = store.createProject("case", "创作");
  raw = join(d, "raw.mp4");
  await ff(
    "-f",
    "lavfi",
    "-i",
    "color=red:s=64x64:r=25:d=1",
    "-f",
    "lavfi",
    "-i",
    "sine=d=1.5",
    raw,
  );
  write(join(d, "input.json"), { script: "这个例子里的实际口播" });
  app = buildApp({
    projectsRoot: root,
    audioAssetsRoot: resolve("../../assets/audio"),
  });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await app.close();
  rmSync(root, { recursive: true, force: true });
});

it("原片无需锁剪，无模板限制，仅读取点选素材，任务不调用外部执行器", async () => {
  vi.stubEnv("DIRECTOR_BASE_URL", "https://local.invalid/v1");
  vi.stubEnv("DIRECTOR_API_KEY", "test-only");
  const mock = vi.fn();
  vi.stubGlobal("fetch", mock);
  const file = (await upload("画面演示.MP4")).json().assetPath;
  writeFileSync(join(d, "assets/legacy.png"), "占位图");
  write(join(d, "assets/legacy.png.json"), { usage: "旧截图" });
  writeFileSync(join(d, "assets/other.mp3"), "其他内容");
  const items = await list();
  expect(items).toHaveLength(3);
  expect(items).toContainEqual({
    assetPath: file,
    name: "画面演示.MP4",
    role: "asset",
    usage: "视频用途",
    createdAt: expect.any(Number),
  });
  expect(items).toContainEqual(
    expect.objectContaining({
      assetPath: "assets/legacy.png",
      name: "legacy.png",
      usage: "旧截图",
      role: "asset",
    }),
  );
  const sourceBefore = readFileSync(join(d, "timeline.json"));
  const create = () =>
    post({ instruction: "按口播画一条能被认出来的路径", assets: [file] });
  const result = await create();
  expect(result.statusCode, result.body).toBe(200);
  const { taskPath, copyPrompt } = result.json();
  expect(copyPrompt).toContain(taskPath);
  expect(copyPrompt).toContain("/skills/motion-director/SKILL.md");
  expect(existsSync(resolve("../../skills/motion-director/SKILL.md"))).toBe(
    true,
  );
  const task = read(taskPath);
  expect(task.source).toEqual({ type: "raw", path: raw });
  expect(task.referenceScript).toBe("这个例子里的实际口播");
  expect(task.assets).toEqual([
    { assetPath: join(d, file), name: "画面演示.MP4", usage: "视频用途" },
  ]);
  expect(JSON.stringify(task)).not.toMatch(
    /legacy|other.mp3|template|timeline|stylePreset|allowedPatchModes|commands|beats|canvas|caption/,
  );
  expect((await create()).json().taskPath).not.toBe(taskPath);
  expect(mock).not.toHaveBeenCalled();
  expect(readFileSync(join(d, "timeline.json"))).toEqual(sourceBefore);
  expect(store.listSnapshots("case")).toEqual([]);
});

it("锁剪后传递锁定原声和秒级字幕，排除原片时间戳", async () => {
  write(join(d, "words.json"), [
    { wordId: "w", word: "转", startSec: 0.4, endSec: 0.5 },
  ]);
  const rawBrief = read(
    (await post({ instruction: "", assets: [] })).json().taskPath,
  );
  expect(rawBrief.transcript).toBe(join(d, "words.json"));
  const r = await app.inject({
    method: "POST",
    url: prefix + "lock-cut",
    payload: { keepSegments: [{ id: "s", srcStartSec: 0.2, srcEndSec: 0.8 }] },
  });
  expect(r.statusCode, r.body).toBe(200);
  const task = read(
    (await post({ instruction: "", assets: [] })).json().taskPath,
  );
  expect(task.source).toEqual({
    type: "locked",
    path: r.json().source.cutVideoPath,
  });
  expect(task.transcript).toBeUndefined();
  expect(task.captions[0].words[0]).toEqual({
    word: "转",
    startSec: 0.2,
    endSec: 0.3,
  });
});

it("整片素材保留完整音画字节和原名，按该版本的时间和局部框生成修改简报", async () => {
  const cut = await upload("独立成片.mp4", "cut");
  expect(cut.statusCode, cut.body).toBe(200);
  const file = cut.json().assetPath;
  expect(await list()).toEqual([
    {
      assetPath: file,
      name: "独立成片.mp4",
      role: "cut",
      usage: "视频用途",
      createdAt: expect.any(Number),
    },
  ]);
  const media = await app.inject({ url: prefix + "media/" + file });
  expect(media.rawPayload).toEqual(readFileSync(raw));
  const review = {
    assetPath: file,
    timeSec: 0.351,
    box: { x: 0.15, y: 0.2, width: 0.6, height: 0.8 },
  };
  const r = await post({
    instruction: "让画面里的小车晚一点刹车",
    assets: [],
    review,
  });
  expect(r.statusCode, r.body).toBe(200);
  const brief = read(r.json().taskPath);
  expect(brief.review).toMatchObject({ ...review, assetPath: join(d, file) });
  expect(brief.deliverables.join(" ")).toMatch(/保留.*另存/);
  expect(store.listSnapshots("case")).toEqual([]);
});

it("拒绝非法上传、自动执行、路径越界、软链及无效或过期的批注", async () => {
  for (const result of [
    await upload("伪装.mp4", "cut", Buffer.from("非视频")),
    await upload("图.png", "cut"),
    await upload("演示.mp4", "unknown"),
    await upload("../原片.mp4", "asset"),
  ])
    expect(result.statusCode).toBe(400);
  expect(readdirSync(join(d, "assets"))).toEqual([]);
  const assetPath = (await upload("成片.mp4", "cut")).json().assetPath;
  const normal = (await upload("演示.mp4")).json().assetPath;
  const item = { assetPath, timeSec: 0.5 };
  const ask = { instruction: "改这一段", assets: [] };
  symlinkSync(raw, join(d, "assets/link.mp4"));
  // 即使有普通素材借成片的说明文件，也不能把自己伪装成可批注的版本。
  renameSync(join(d, normal + ".json"), join(d, normal + ".bak"));
  symlinkSync(join(d, assetPath + ".json"), join(d, normal + ".json"));
  expect(await list()).toHaveLength(2);
  expect(
    (await list()).find((a: { assetPath: string }) => a.assetPath === normal)
      .role,
  ).toBe("asset");
  const media = await app.inject({ url: prefix + "media/assets/link.mp4" });
  expect(media.statusCode).toBe(404);
  for (const bad of [
    { ...ask, runMode: "auto_api" },
    { ...ask, assets: [assetPath] },
    { ...ask, assets: [normal, normal] },
    ...[
      "assets/link.mp4",
      "assets/../raw.mp4",
      raw,
      "https://local.invalid/v.mp4",
      "missing.mp4",
    ].map((key) => ({ ...ask, assets: [key] })),
    ...[
      { assetPath: normal },
      { timeSec: -1 },
      { timeSec: 1.2 },
      { timeSec: "0.1" },
      { box: { x: 0, y: 0, width: 0, height: 1 } },
      { box: { x: 0.2, y: 0, width: 1, height: 0.4 } },
      { box: { x: 0, y: 0, width: 1, height: 1, command: "run" } },
    ].map((change) => ({ ...ask, review: { ...item, ...change } })),
  ])
    expect((await post(bad)).statusCode, JSON.stringify(bad)).toBe(400);
  writeFileSync(join(d, assetPath), "已损坏");
  expect((await post({ ...ask, review: item })).statusCode).toBe(400);
  expect(readdirSync(join(d, "requests"))).toEqual([]);
  renameSync(join(d, "requests"), join(d, "other"));
  symlinkSync(join(d, "other"), join(d, "requests"));
  expect((await post(ask)).statusCode).toBe(400);
  expect(readdirSync(join(d, "other"))).toEqual([]);
});

it("用上传原名区分项目，内部媒体仍使用固定名", async () => {
  const name = "河南话 · 实录 01.mp4";
  const response = await app.inject({
    url: "/api/projects?" + new URLSearchParams({ name }),
    method: "POST",
    headers: { "content-type": "application/octet-stream" },
    payload: readFileSync(raw),
  });
  expect(response.statusCode).toBe(200);
  const data = response.json();
  expect(data.title).toBe(name);
  expect(store.loadTimeline(data.projectId).source.rawVideoPath).toBe(
    join(root, data.projectId, "raw.mp4"),
  );
});
