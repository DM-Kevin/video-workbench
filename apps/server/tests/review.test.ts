import { withLayers } from "../../../packages/cli/src/layers";
import { effective } from "@workbench/schema";
import { withPreviews } from "../../../packages/cli/src/previews";
import { reviewChanges, type ReviewState } from "@workbench/schema";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  symlinkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { buildApp } from "../src/app";
import { ff } from "../src/media/ffmpeg";

const root = mkdtempSync(join(tmpdir(), "jingxu-steps-"));
const options = {
  projectsRoot: root,
  audioAssetsRoot: resolve("../../assets/audio"),
};
let app = buildApp(options);
const binary = { "content-type": "application/octet-stream" };
const fixture = (seconds: number) => readFileSync(join(root, seconds + ".mp4"));
beforeAll(async () => {
  for (const n of [1, 15, 17]) {
    await ff(
      "-f",
      "lavfi",
      "-i",
      "color=blue:s=96x54:d=" + n + ":r=25",
      "-f",
      "lavfi",
      "-i",
      "sine=d=" + n,
      "-c:v",
      "libx264",
      "-c:a",
      "aac",
      join(root, n + ".mp4"),
    );
  }
});
afterAll(async () => {
  await app.close();
  rmSync(root, { recursive: true, force: true });
});

async function start() {
  const response = await app.inject({
    method: "POST",
    url:
      "/api/projects?workflow=review&name=" +
      encodeURIComponent("中文测试.mp4"),
    headers: binary,
    payload: fixture(17),
  });
  expect(response.statusCode).toBe(200);
  const { projectId: id } = response.json();
  const path = "/api/projects/" + id + "/review";
  const status = async (): Promise<ReviewState> =>
    (await app.inject({ url: path })).json();
  const submit = (
    stage: string,
    revision: number,
    seconds: number,
    plan = stage === "rough" ? "&style=focus" : "",
  ) =>
    app.inject({
      method: "POST",
      url:
        path +
        "/submit?stage=" +
        stage +
        "&revision=" +
        revision +
        "&sourceDir=edits/test" +
        plan,
      headers: binary,
      payload: fixture(seconds),
    });
  const act = (s: ReviewState, action: string, more: object = {}) =>
    app.inject({
      method: "POST",
      url: path,
      payload: {
        action,
        revision: s.revision,
        versionId: s.versions.at(-1)?.id,
        ...more,
      },
    });
  const exports = () => readdirSync(join(root, id, "exports"));
  return { id, path, status, act, submit, exports };
}

it("只允许按顺序交片，批注按版本保存，多标签页和重启不丢记录", async () => {
  const { id, path, status, act, submit } = await start();
  expect((await status()).phase).toBe("working");
  expect((await submit("full", 0, 17)).statusCode).toBe(400);
  expect((await submit("rough", 0, 17)).statusCode).toBe(200);
  const v1 = await status();
  expect(v1.title).toBe("中文测试.mp4");
  expect((await submit("rough", v1.revision, 17)).statusCode).toBe(400);
  const note = {
    timeSec: 1.35,
    text: "留半拍",
    box: { x: 0.1, y: 0.25, width: 0.5, height: 0.6 },
  };
  expect((await act(v1, "note", { ...note, timeSec: 25 })).statusCode).toBe(
    400,
  );
  expect(
    (await act(v1, "note", { ...note, box: { ...note.box, width: 0.95 } }))
      .statusCode,
  ).toBe(400);
  await act(v1, "note", note);
  expect((await act(v1, "pass")).statusCode).toBe(412);
  await act(await status(), "note", { text: "先保留", timeSec: 0.5 });
  const marked = await status();
  expect(marked.versions[0].notes.map((n) => n.text)).toEqual([
    "先保留",
    "留半拍",
  ]);
  await act(marked, "remove", { noteId: marked.versions[0].notes[0].id });
  expect((await act(await status(), "pass")).statusCode).toBe(400);
  await act(await status(), "revise");
  await app.close();
  app = buildApp(options);
  const back = await status();
  expect(back.versions[0].notes[0]).toMatchObject(note);
  expect(back.phase).toBe("working");
  expect(back.stage).toBe("rough");
  const both = await Promise.all([
    submit("rough", back.revision, 17),
    submit("rough", back.revision, 17),
  ]);
  expect(both.map((x) => x.statusCode).sort()).toEqual([200, 412]);
  const v2 = await status();
  expect(v2.versions[1].number).toBe(2);
  expect(v2.versions[1].notes).toEqual([]);
  expect(readdirSync(join(root, id, "reviews"))).toHaveLength(2);
  expect(
    (await act(v2, "pass", { versionId: v1.versions[0].id })).statusCode,
  ).toBe(400);
  const playback = await app.inject({
    url: path + "/" + v1.versions[0].id + "/media",
    headers: { range: "bytes=0-99" },
  });
  expect(playback.statusCode).toBe(206);
  expect(playback.rawPayload.length).toBe(100);
});

it("十五秒体检按视频轨判断，终审和导出分离，拒绝用通过的记录导出被替换的文件", async () => {
  const { id, act, submit, status, exports } = await start();
  await submit("rough", 0, 17);
  await act(await status(), "pass");
  const sample = await status();
  expect(sample.stage).toBe("sample");
  expect((await submit("sample", sample.revision, 17)).statusCode).toBe(400);
  expect((await submit("sample", sample.revision, 15)).statusCode).toBe(200);
  expect((await status()).versions[1].check.peakDb).toBeLessThan(0);
  await act(await status(), "pass");
  const full = await status();
  expect(full.stage).toBe("full");
  await submit("full", full.revision, 17);
  expect((await act(await status(), "export")).statusCode).toBe(400);
  const oldRoute = await app.inject({
    method: "POST",
    url: "/api/projects/" + id + "/render",
    payload: { mode: "full" },
  });
  expect(oldRoute.statusCode).toBe(400);
  await act(await status(), "pass");
  expect((await status()).phase).toBe("approved");
  expect(exports()).toEqual([]);
  await act(await status(), "reopen");
  expect((await status()).phase).toBe("review");
  await act(await status(), "pass");
  const approved = await status();
  const movie = join(root, id, "reviews", approved.versions[2].id + ".mp4");
  writeFileSync(movie, fixture(1));
  expect((await act(approved, "export")).statusCode).toBe(400);
  expect(exports()).toEqual([]);
  writeFileSync(movie, fixture(17));
  expect((await act(approved, "export")).statusCode).toBe(200);
  const result = await status();
  expect(result.phase).toBe("exported");
  expect(readFileSync(result.exportedFile!).equals(fixture(17))).toBe(true);
  expect((await act(result, "export")).statusCode).toBe(400);
  expect(exports()).toHaveLength(1);
});

it("只有短片可以用粗剪的实际时长交样，不允许未审核先交下一步", async () => {
  const { submit, status, act } = await start();
  await submit("rough", 0, 1);
  expect((await submit("sample", 1, 1)).statusCode).toBe(400);
  await act(await status(), "pass");
  expect((await submit("sample", 2, 15)).statusCode).toBe(400);
  expect((await submit("sample", 2, 1)).statusCode).toBe(200);
});
it("粗剪需要风格库或原创方向，单改方案复用原片、保留历史，过期交接不能改动当前设计", async () => {
  const { id, path, act, status, submit } = await start();
  expect((await submit("rough", 0, 17, "")).statusCode).toBe(400);
  expect((await submit("rough", 0, 17, "&style=ghost")).statusCode).toBe(400);
  const text = "讲到翻译时，把真实菜单放大半屏，点完留一拍。";
  await submit(
    "rough",
    0,
    17,
    "&" + new URLSearchParams({ style: "界面聚光", design: text }),
  );
  const original = await status(),
    v = original.versions[0];
  expect(v.visualPlan).toMatchObject({
    styleId: "focus",
    name: "界面聚光",
    detail: text,
  });
  expect(v.visualPlan?.colors?.length).toBe(3);
  const feedback = "想换暖色，真人多一点";
  await act(original, "design-note", { text: feedback });
  expect((await act(await status(), "pass")).statusCode).toBe(400);
  await act(await status(), "revise");
  const pending = await status();
  expect(pending.versions[0].designNote).toBe(feedback);
  expect((await submit("rough", pending.revision, 17)).statusCode).toBe(400);
  const change = (revision: number, input: object) =>
    app.inject({
      method: "POST",
      url: path + "/design",
      payload: { versionId: v.id, revision, ...input },
    });
  expect(
    (await change(original.revision, { style: "portrait" })).statusCode,
  ).toBe(412);
  expect(
    (await change(pending.revision, { style: "focus", design: text }))
      .statusCode,
  ).toBe(400);
  const design = "保留暖白真人画面，说到按钮才切入小窗，一笔圈出入口。";
  expect((await change(pending.revision, { design })).statusCode).toBe(200);
  const revised = await status();
  expect(revised.phase).toBe("review");
  expect(revised.versions).toHaveLength(1);
  expect(revised.versions[0]).toMatchObject({
    id: v.id,
    digest: v.digest,
    number: 1,
    visualPlan: { name: "本期原创", text: design },
    earlierDesigns: [{ plan: v.visualPlan, feedback }],
  });
  expect(revised.versions[0].designNote).toBeUndefined();
  expect(readdirSync(join(root, id, "reviews"))).toEqual([v.id + ".mp4"]);
  await act(revised, "pass");
  expect((await status()).stage).toBe("sample");
  expect(
    (await submit("sample", (await status()).revision, 15, "&style=paper"))
      .statusCode,
  ).toBe(400);
});
it("同一轮既改剪辑又改风格时，新版独立存档，旧版意见不会自动带进新版", async () => {
  const { act, status, submit } = await start();
  await submit(
    "rough",
    0,
    17,
    "&design=" + encodeURIComponent("用两种字重区分两人说的话。"),
  );
  await act(await status(), "design-note", { text: "去掉跳字" });
  await act(await status(), "note", { timeSec: 1.1, text: "停半秒" });
  await act(await status(), "revise");
  const pending = await status();
  expect(
    (await submit("rough", pending.revision, 17, "&style=split")).statusCode,
  ).toBe(200);
  const revised = await status();
  expect(revised.versions[0].designNote).toBe("去掉跳字");
  expect(revised.versions[1].designNote).toBeUndefined();
  expect(revised.versions[1].visualPlan?.styleId).toBe("split");
});

it("关键图与粗剪同时送审，单改方案保留旧图，不把片头挤进样片时长", async () => {
  const { id, path, submit, status, act } = await start();
  const dir = join(root, id),
    image = join(root, "方案 1.png");
  await ff("-i", join(root, "1.mp4"), "-frames:v", "1", image);
  const rough = await withPreviews(dir, "rough", { frame: [image] }, (token) =>
    submit("rough", 0, 17, "&style=focus&preview=" + token),
  );
  expect(rough.statusCode, rough.body).toBe(200);
  const first = (await status()).versions[0];
  const ref = first.previews![0];
  expect(ref.kind).toBe("frame");
  const url = "/api/projects/" + id + "/media/" + ref.path;
  expect((await app.inject({ url })).statusCode).toBe(200);
  await act(await status(), "design-note", { text: "换个背景" });
  await act(await status(), "revise");
  const updated = await withPreviews(dir, "rough", { cover: image }, (token) =>
    app.inject({
      method: "POST",
      url: path + "/design",
      payload: {
        revision: 3,
        versionId: first.id,
        design: "用浅灰背景",
        preview: token,
      },
    }),
  );
  expect(updated.statusCode, updated.body).toBe(200);
  const revised = await status();
  expect(revised.versions[0]).toMatchObject({
    id: first.id,
    digest: first.digest,
    earlierDesigns: [{ previews: [ref] }],
    previews: [{ kind: "cover" }],
  });
  expect((await app.inject({ url })).statusCode).toBe(200);
  expect(reviewChanges(revised)[0]).toMatchObject({
    scope: "方案",
    text: "换个背景",
    response: "用浅灰背景",
  });
  expect((await act(revised, "pass")).statusCode).toBe(200);
  const sample = await withPreviews(
    dir,
    "sample",
    { cover: image, opening: join(root, "1.mp4") },
    (token) => submit("sample", 5, 15, "&preview=" + token),
  );
  expect(sample.statusCode, sample.body).toBe(200);
  const v = (await status()).versions[1];
  expect(v.previews?.map((p) => p.kind)).toEqual(["cover", "opening"]);
  expect(v.check.durationSec).toBe(15);
  const clip = join(dir, v.previews![1].path);
  writeFileSync(clip, fixture(15));
  expect((await act(await status(), "pass")).statusCode).toBe(400);
  writeFileSync(clip, fixture(1));
  await act(await status(), "design-note", { text: "封面再简练些，片头保留" });
  expect((await act(await status(), "pass")).statusCode).toBe(400);
  await act(await status(), "revise");
  const s = await status();
  expect(s.stage).toBe("sample");
  expect(reviewChanges(s)[1]).toMatchObject({
    scope: "预览",
    topics: ["封面与开场"],
  });
  expect((await submit("sample", s.revision, 15)).statusCode).toBe(200);
  expect((await status()).versions[2].previews).toBeUndefined();
  expect((await act(await status(), "pass")).statusCode).toBe(200);
  expect((await status()).stage).toBe("full");
});

it("附件拒绝路径越界、符号链接和错误阶段，暂存失败不会污染下一版", async () => {
  const { id, submit, status } = await start();
  const d = join(root, id),
    reviews = join(d, "reviews");
  const dir = join(reviews, "draft-123456");
  mkdirSync(dir);
  symlinkSync(join(root, "1.mp4"), join(dir, "cover.jpg"));
  for (const token of ["../edits", "draft-123456"]) {
    expect(
      (await submit("rough", 0, 17, "&style=focus&preview=" + token))
        .statusCode,
    ).toBe(400);
  }
  await expect(
    withPreviews(d, "rough", { opening: join(root, "1.mp4") }, async () => 0),
  ).rejects.toThrow();
  await expect(
    withPreviews(d, "sample", { cover: join(root, "1.mp4") }, async () => 0),
  ).rejects.toThrow();
  expect(readdirSync(reviews)).toEqual(["draft-123456"]);
  expect((await status()).revision).toBe(0);
  expect((await submit("rough", 0, 17)).statusCode).toBe(200);
});

it("预览不抢修订号，分层微调从底片生成并在返修中保护，恢复与导出字节一致", async () => {
  const { id, path, status, submit, act } = await start();
  const progress = await app.inject({
    method: "POST",
    url: path + "/progress?revision=0&summary=demo",
    headers: binary,
    payload: fixture(1),
  });
  expect(progress.statusCode, progress.body).toBe(200);
  expect((await status()).progress?.summary).toBe("demo");
  await submit("rough", 0, 17);
  expect((await status()).progress).toBeUndefined();
  await act(await status(), "pass");
  await submit("sample", 2, 15);
  await act(await status(), "pass");
  const dir = join(root, id);
  const manifest = join(root, "film.json");
  const title = {
    id: "title",
    label: "标题",
    kind: "text",
    start: 0,
    end: 4,
    x: 0.1,
    y: 0,
    w: 0.8,
    h: 0.5,
    text: "镜序",
    size: 0.2,
  };
  const sound = {
    id: "sound",
    label: "配乐",
    kind: "music",
    src: "sound.wav",
    gain: -15,
    duck: true,
    start: 0,
    end: 1,
  };
  const image = {
    id: "img",
    label: "配图",
    kind: "image",
    src: "card.png",
    start: 1,
    end: 5,
    x: 0.2,
    y: 0.5,
    w: 0.5,
    h: 0.4,
  };
  await ff(
    "-i",
    join(root, "1.mp4"),
    "-frames:v",
    "1",
    join(root, "card.png"),
    join(root, "sound.wav"),
  );
  writeFileSync(
    manifest,
    JSON.stringify([
      title,
      sound,
      image,
      { ...image, id: "me", kind: "video", src: "1.mp4" },
    ]),
  );
  const deliver = async (revision: number) =>
    withLayers(dir, manifest, (token) =>
      submit("full", revision, 17, "&layers=" + token),
    );
  const delivered = await deliver(4);
  expect(delivered.statusCode, delivered.body).toBe(200);
  const initial = await status();
  const tune = async (s: ReviewState, patch: object, code = 200) => {
    const res = await app.inject({
      method: "POST",
      url: path + "/tune",
      payload: {
        revision: s.revision,
        versionId: s.versions.at(-1)?.id,
        ...patch,
      },
    });
    expect(res.statusCode, res.body).toBe(code);
    return status();
  };
  const change = { id: "title", values: { text: "新字", color: "#ef5021" } };
  await tune(
    initial,
    { change: { id: "img", values: { src: "../../raw.mp4" } } },
    400,
  );
  await tune(initial, { change: { id: "title", values: { x: 0.8 } } }, 400);
  const v2 = await tune(initial, { change });
  await tune(initial, { change }, 412);
  const v3 = await tune(v2, {
    change: { id: "sound", values: { hidden: true } },
  });
  const v4 = await tune(v3, {
    change: { id: "$film", values: { head: 0.5, tail: 0.5 } },
  });
  expect(v4.versions.at(-1)?.check.durationSec).toBeCloseTo(16, 1);
  const note = {
    timeSec: 1,
    endSec: 2,
    targetId: "title",
    text: "请保留标题，换背景",
  };
  for (const bad of [
    { endSec: 0.8 },
    { endSec: 17 },
    { targetId: "unknown" },
    { timeSec: 4, endSec: 5 },
  ])
    expect((await act(v4, "note", { ...note, ...bad })).statusCode).toBe(400);
  await act(v4, "note", note);
  await tune(await status(), { change }, 400);
  await act(await status(), "revise");
  const next = await status();
  expect(next.versions.at(-1)?.notes[0]).toMatchObject(note);
  expect((await submit("full", next.revision, 17)).statusCode).toBe(400);
  writeFileSync(manifest, JSON.stringify([{ ...title, y: 0.1 }, sound]));
  const retry = await deliver(next.revision);
  expect(retry.statusCode, retry.body).toBe(200);
  const final = await status();
  expect(effective(final.versions.at(-1)!.film!).layers[0]).toMatchObject({
    ...change.values,
    y: 0.1,
  });
  // 同一对象只改文字，手调的颜色仍须保留，旧版本的原始记录也不可被修改。
  await act(final, "note", { ...note, text: "只改标题文字，保留颜色" });
  await act(await status(), "revise");
  const changed = await status();
  const unlocked = await withLayers(dir, manifest, (token) =>
    submit(
      "full",
      changed.revision,
      17,
      "&layers=" + token + "&release=title.text",
    ),
  );
  expect(unlocked.statusCode, unlocked.body).toBe(200);
  const after = await status();
  expect(effective(after.versions.at(-1)!.film!).layers[0]).toMatchObject({
    text: title.text,
    color: change.values.color,
  });
  expect(effective(after.versions.at(-2)!.film!).layers[0]).toMatchObject(
    change.values,
  );
  const restored = await tune(after, { restore: v2.versions.at(-1)!.id });
  expect(restored.versions.at(-1)?.digest).toEqual(v2.versions.at(-1)?.digest);
  await act(restored, "pass");
  await act(await status(), "export");
  expect(readFileSync((await status()).exportedFile!)).toEqual(
    readFileSync(join(dir, "reviews", v2.versions.at(-1)!.id + ".mp4")),
  );
}, 60000);
