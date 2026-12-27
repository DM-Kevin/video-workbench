import { it, expect, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { resolve } from "node:path";
import { ff } from "../src/media/ffmpeg";
import { buildApp } from "../src/app";
import { write, read } from "../src/store/project-store";
import { applyTimelinePatchFile } from "../../../packages/cli/src/apply-patch";
it("导入、真实事件流、红框和范围读取", async () => {
  const projectsRoot = mkdtempSync(resolve("../../projects/api-")),
    rawVideoPath = projectsRoot + "/test.mp4";
  await ff(
    "-f",
    "lavfi",
    "-i",
    "color=blue:r=30:d=1",
    "-f",
    "lavfi",
    "-i",
    "sine=d=1",
    rawVideoPath,
  );
  const app = buildApp({
    projectsRoot,
    audioAssetsRoot: resolve("../../assets/audio"),
  });
  const url = await app.listen({ port: 0, host: "127.0.0.1" });
  const ac = new AbortController();
  try {
    const post = async (path: string, payload: object) =>
      (
        await app.inject({
          method: "POST",
          url: "/api/projects" + path,
          payload,
        })
      ).json();
    const { projectId: id } = await post("", { rawVideoPath, title: "测试" });
    expect(id).toBeTruthy();
    const d = projectsRoot + "/" + id;
    await post("/" + id + "/lock-cut", {
      keepSegments: [{ id: "a", srcStartSec: 0, srcEndSec: 1 }],
    });
    const stream = (
      await fetch(url + "/api/projects/" + id + "/events", {
        signal: ac.signal,
      })
    ).body!.getReader();
    await stream.read();
    const patch = d + "/patch.json";
    write(patch, {
      mode: "upsert_scenes",
      scenes: [
        {
          id: "s",
          kind: "aroll_camera",
          startFrame: 0,
          endFrame: 30,
          zoomFrom: 1,
          zoomTo: 1.1,
          easing: "smooth",
        },
      ],
    });
    const start = Date.now();
    await applyTimelinePatchFile(d, patch);
    expect(
      await Promise.race([
        stream.read().then((r) => new TextDecoder().decode(r.value)),
        new Promise((r) => setTimeout(r, 1000)),
      ]),
    ).toContain("timeline:updated");
    expect(Date.now() - start).toBeLessThan(1000);
    const r = await post("/" + id + "/tasks", {
      kind: "apply_annotation",
      frame: 3,
      sceneId: "s",
      box: { x: 0.1, y: 0.2, w: 0.2, h: 0.3 },
      instruction: "标注",
    });
    expect(r.taskPath, JSON.stringify(r)).toBeTruthy();
    expect(r.annotatedPngUrl).toContain(".png");
    expect(r.copyPrompt).toContain(r.taskPath);
    const b = await app.inject({
      url: "/api/projects/" + id + "/media/aroll_proxy.mp4",
      headers: { range: "bytes=0-1023" },
    });
    expect(b.statusCode).toBe(206);
    expect(b.rawPayload.length).toBe(1024);
  } finally {
    ac.abort();
    await app.close();
  }
});
import { probeVideo } from "../src/media/ffmpeg";
import { ProjectStore } from "../src/store/project-store";
it("重新粗剪后回滚同时恢复旧媒体", async () => {
  const projectsRoot = mkdtempSync(resolve("../../projects/rollback-")),
    rawVideoPath = projectsRoot + "/test.mp4";
  await ff(
    "-f",
    "lavfi",
    "-i",
    "color=blue:r=30:d=2",
    "-f",
    "lavfi",
    "-i",
    "sine=d=2",
    rawVideoPath,
  );
  const app = buildApp({
      projectsRoot,
      audioAssetsRoot: resolve("../../assets/audio"),
    }),
    store = new ProjectStore(projectsRoot);
  const post = async (path: string, payload: object) =>
    (
      await app.inject({ method: "POST", url: "/api/projects" + path, payload })
    ).json();
  const { projectId: id } = await post("", { rawVideoPath, title: "测试" });
  for (const end of [2, 1])
    await post("/" + id + "/lock-cut", {
      keepSegments: [{ id: "a", srcStartSec: 0, srcEndSec: end }],
    });
  await post(
    "/" + id + "/snapshots/" + store.listSnapshots(id)[0] + "/rollback",
    {},
  );
  const { source } = store.loadTimeline(id);
  expect((await probeVideo(source.previewProxyPath)).durationSec).toBeCloseTo(
    2,
    1,
  );
  await app.close();
});

it("网页按版本保存，拒绝覆盖另一位导演已提交的时间线", async () => {
  const projectsRoot = mkdtempSync(resolve("../../projects/api-"));
  const store = new ProjectStore(projectsRoot);
  store.createProject("test", "初稿");
  const app = buildApp({
    projectsRoot,
    audioAssetsRoot: resolve("../../assets/audio"),
  });
  try {
    const url = "/api/projects/test/timeline";
    const original = await app.inject({ method: "GET", url });
    const tag = original.headers.etag;
    expect(tag).toMatch(/^"[a-f0-9]{64}"$/);
    const submit = (title: string) => {
      const t = original.json();
      t.meta.title = title;
      return app.inject({
        method: "PUT",
        url,
        headers: { "if-match": String(tag) },
        payload: t,
      });
    };
    const saved = await submit("已确认");
    expect(saved.statusCode).toBe(200);
    expect(saved.headers.etag).toBe('"' + saved.json().revision + '"');
    expect(saved.headers.etag).not.toBe(tag);
    expect((await submit("过期")).statusCode).toBe(412);
    expect(store.loadTimeline("test").meta.title).toBe("已确认");
    expect(store.listSnapshots("test")).toHaveLength(1);
  } finally {
    await app.close();
  }
});

it("粗剪转码中途发生新提交时保留最新稿与三个媒体别名，旧版重剪和回滚均被拒绝", async () => {
  const projectsRoot = mkdtempSync(resolve("../../projects/rollback-"));
  const store = new ProjectStore(projectsRoot);
  const d = store.createProject("test", "初稿");
  const app = buildApp({
    projectsRoot,
    audioAssetsRoot: resolve("../../assets/audio"),
  });
  const media = await import("../src/media/ffmpeg");
  const aliases = ["aroll_cut.mp4", "aroll_proxy.mp4", "transcript_cut.json"];
  for (const file of aliases) write(d + "/" + file, "原版");
  const transcode = vi
    .spyOn(media, "buildCutArollAndProxy")
    .mockImplementation(async (_raw, _keep, out) => {
      // 在处理函数已读初稿、尚未提交的确定时刻插入另一位导演的写入，避免依靠计时重现竞争。
      const newer = store.loadTimeline("test");
      newer.meta.title = "新版";
      store.saveTimeline("test", newer, "agent");
      const cutVideoPath = out + "/aroll_cut.mp4",
        previewProxyPath = out + "/aroll_proxy.mp4";
      write(cutVideoPath, "过期粗剪");
      write(previewProxyPath, "过期代理");
      return {
        cutVideoPath,
        previewProxyPath,
        mappedSegments: [],
        durationFrames: 30,
      };
    });
  try {
    const path = "/api/projects/test/";
    const old = (await app.inject({ url: path + "timeline" })).headers.etag;
    const post = (op: string, tag?: string) =>
      app.inject({
        method: "POST",
        url: path + op,
        headers: tag ? { "if-match": tag } : {},
        payload: { keepSegments: [] },
      });
    expect((await post("lock-cut")).statusCode).toBe(412);
    expect((await post("lock-cut", old)).statusCode).toBe(412);
    expect(transcode).toHaveBeenCalledTimes(1);
    const snaps = store.listSnapshots("test");
    expect(snaps).toHaveLength(1);
    expect(
      (await post("snapshots/" + snaps[0] + "/rollback", old)).statusCode,
    ).toBe(412);
    expect(store.loadTimeline("test").meta.title).toBe("新版");
    for (const file of aliases) expect(read(d + "/" + file)).toBe("原版");
  } finally {
    transcode.mockRestore();
    await app.close();
  }
});
