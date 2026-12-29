import { afterAll, beforeAll, expect, it } from "vitest";
import {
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
import type { ReviewState } from "@workbench/schema";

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
  const submit = (stage: string, revision: number, seconds: number) =>
    app.inject({
      method: "POST",
      url:
        path +
        "/submit?stage=" +
        stage +
        "&revision=" +
        revision +
        "&sourceDir=edits/test",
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
