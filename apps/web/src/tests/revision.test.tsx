// @vitest-environment jsdom
import React from "react";
import { it, expect, vi, afterEach } from "vitest";
import {
  render,
  renderHook,
  act,
  fireEvent,
  screen,
  cleanup,
} from "@testing-library/react";
import { useWorkbenchStore } from "../state/useWorkbenchStore";
import { App } from "../App";
import { Stage4QaExportPanel } from "../components/Stage4QaExportPanel";

const first = '"' + "a".repeat(64) + '"',
  second = '"' + "b".repeat(64) + '"';
const project = (title: string) =>
  ({
    version: "1.0",
    projectId: "demo",
    meta: {
      title,
      stylePreset: "xiaopu-dark-vibe",
      canvas: { width: 1920, height: 1080, fps: 30 },
      previewSampleSeconds: 15,
    },
    source: {
      rawVideoPath: "raw.mp4",
      cutVideoPath: "cut.mp4",
      previewProxyPath: "proxy.mp4",
      cutSegments: [
        {
          id: "a",
          srcStartSec: 0,
          srcEndSec: 1,
          outStartFrame: 0,
          outEndFrame: 30,
        },
      ],
    },
    factsToVerify: [{ id: "f", claim: "金额", sceneId: "x", verified: false }],
    captions: [],
    scenes: [],
    audio: { voiceLufsTarget: -14, sfxCues: [] },
  }) as const;
const reply = (body: unknown, revision = first, status = 200) =>
  Response.json(body, { status, headers: { ETag: revision } });

function setup() {
  const stream = new EventTarget();
  Object.assign(stream, { close: vi.fn() });
  vi.stubGlobal(
    "EventSource",
    class {
      constructor() {
        return stream;
      }
    },
  );
  const post = vi.fn(async (_url: string, _r: RequestInit) =>
    reply({}, second),
  );
  const put = vi.fn(async (_r: RequestInit) => reply({}, second));
  const get = vi.fn(async () => reply(project("起点")));
  vi.stubGlobal("fetch", async (url: string, options: RequestInit) => {
    if (url.endsWith("/lock-cut") || url.endsWith("/rollback"))
      return post(url, options);
    if (url.endsWith("/timeline"))
      return options.method === "PUT" ? put(options) : get();
    if (url.endsWith("/transcript")) return reply({ words: [] });
    return reply(url.endsWith("/projects") ? [project("起点")] : []);
  });
  return {
    put,
    post,
    get,
    notify: () => stream.dispatchEvent(new Event("timeline:updated")),
  };
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("保存途中再编辑时串行提交，第二次使用首次保存返回的版本，过期刷新不能覆盖新稿", async () => {
  const { put, get, notify } = setup();
  const { result } = renderHook(useWorkbenchStore);
  await act(async () => result.current.setProject("demo"));
  let finishRead!: (r: Response) => void;
  get.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishRead = resolve;
      }),
  );
  await act(async () => {
    notify();
  });
  let finishWrite!: (r: Response) => void;
  put.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finishWrite = resolve;
      }),
  );
  const edit = (title: string) =>
    act(() =>
      result.current.edit({
        ...result.current.timeline!,
        meta: { ...result.current.timeline!.meta, title },
      }),
    );
  edit("一");
  const writing = result.current.flush();
  await act(async () => {});
  edit("二");
  const again = result.current.flush();
  await act(async () => {
    finishWrite(reply({}, second));
    await Promise.all([writing, again]);
  });
  await act(async () => finishRead(reply(project("旧稿"))));
  expect(
    put.mock.calls.map(([r]) => new Headers(r.headers).get("If-Match")),
  ).toEqual([first, second]);
  expect(result.current.timeline?.meta.title).toBe("二");
});

it("412 后暂停写入并保留可下载的草稿，手动加载最新后按最新版本继续编辑", async () => {
  const { put, get, notify } = setup();
  put.mockResolvedValueOnce(
    reply({ message: "其他 Agent 已保存" }, second, 412),
  );
  get
    .mockResolvedValueOnce(reply(project("起点")))
    .mockImplementation(async () => reply(project("他人更新"), second));
  render(<App />);
  await screen.findByText(/demo/);
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "demo" } });
  fireEvent.click(await screen.findByLabelText("金额"));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "其他 Agent 已保存",
  );
  await act(async () => {
    notify();
  });
  expect(screen.getByText("起点")).toBeTruthy();
  fireEvent.click(screen.getByText("加载最新版本"));
  await screen.findByText("他人更新");
  const href = screen.getByText("下载本地草稿").getAttribute("href")!;
  expect(
    JSON.parse(decodeURIComponent(href.split(",")[1])).factsToVerify[0]
      .verified,
  ).toBe(true);
  expect(put).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByLabelText("金额"));
  await vi.waitFor(() => expect(put).toHaveBeenCalledTimes(2));
  expect(new Headers(put.mock.calls[1][0].headers).get("If-Match")).toBe(
    second,
  );
});

it("低变化仅提示回看，显示实际检测文件，检测期间不沿用上次导出进度", async () => {
  let finish!: (r: Response) => void;
  vi.stubGlobal(
    "fetch",
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  render(
    <Stage4QaExportPanel
      timeline={project("片") as any}
      path="/demo/"
      task={vi.fn()}
      flush={vi.fn()}
      progress={1}
    />,
  );
  await act(async () => {
    fireEvent.click(screen.getByText("像素节奏检测"));
  });
  expect(screen.getByRole("progressbar").hasAttribute("value")).toBe(false);
  await act(async () =>
    finish(
      reply({
        file: "preview-half.mp4",
        stillRatio: 0.8679,
        quietRuns: [],
        weakestPassages: [],
      }),
    ),
  );
  expect(screen.getByText(/低变化采样占比/).textContent).toContain("86.8%");
  expect(screen.getByText(/preview-half.mp4/)).toBeTruthy();
  expect(screen.getByText(/不代表.*不合格/)).toBeTruthy();
});

it("首笔冲突时不发送排队稿，保留最新编辑，保存期间的 SSE 也不能替换草稿", async () => {
  const { put, notify } = setup();
  const { result } = renderHook(useWorkbenchStore);
  await act(async () => result.current.setProject("demo"));
  let finish!: (r: Response) => void;
  put.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const edit = (title: string) =>
    act(() =>
      result.current.edit({
        ...result.current.timeline!,
        meta: { ...result.current.timeline!.meta, title },
      }),
    );
  edit("初稿");
  const writing = result.current.flush();
  edit("新稿");
  const again = result.current.flush();
  await act(async () => {
    notify();
    finish(reply({ message: "发现冲突" }, second, 412));
    const outcomes = await Promise.allSettled([writing, again]);
    expect(outcomes.map((x) => x.status)).toEqual(["rejected", "rejected"]);
  });
  expect(put).toHaveBeenCalledTimes(1);
  expect(result.current.timeline?.meta.title).toBe("新稿");
  expect(result.current.backup?.meta.title).toBe("新稿");
});

it("只测到粗剪时提示检测范围，合成后不再展示旧粗剪结果", async () => {
  vi.stubGlobal("fetch", async (url: string) =>
    url.endsWith("/pace")
      ? reply({
          scope: "rough_cut",
          file: "proxy.mp4",
          stillRatio: 0.8,
          quietRuns: [],
          weakestPassages: [],
        })
      : reply({ mp4Path: "/demo/exports/sample.mp4" }),
  );
  render(
    <Stage4QaExportPanel
      timeline={project("片") as any}
      path="/demo/"
      task={vi.fn()}
      flush={vi.fn()}
    />,
  );
  await act(async () => {
    fireEvent.click(screen.getByText("像素节奏检测"));
  });
  expect(screen.getByText(/粗剪.*不含/)).toBeTruthy();
  await act(async () => {
    fireEvent.click(screen.getByText("15s 样片 MP4"));
  });
  expect(screen.queryByText(/proxy.mp4/)).toBeNull();
});

it.each(["lock-cut", "snapshots/1_edit.json/rollback"] as const)(
  "%s 沿用保存后的版本，冲突保留待操作内容，重读后方可继续",
  async (action) => {
    const { put, post, get, notify } = setup();
    const { result } = renderHook(useWorkbenchStore);
    await act(async () => result.current.setProject("demo"));
    act(() =>
      result.current.edit({
        ...result.current.timeline!,
        meta: { ...result.current.timeline!.meta, title: "新稿" },
      }),
    );
    const payload =
      action === "lock-cut"
        ? { keepSegments: [{ id: "k0", srcStartSec: 0, srcEndSec: 1 }] }
        : {};
    post.mockImplementationOnce(async () => {
      notify();
      return reply({ message: "检测到新版本" }, first, 412);
    });
    await act(async () => result.current.replaceTimeline(action, payload));
    expect(put).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][1].method).toBe("POST");
    expect(new Headers(post.mock.calls[0][1].headers).get("If-Match")).toBe(
      second,
    );
    expect(result.current.conflict).toContain("检测到新版本");
    expect(result.current.backup?.pendingChange).toEqual({ action, payload });
    get.mockImplementation(async () => reply(project("其他人的修改")));
    await act(async () => {
      notify();
    });
    expect(result.current.timeline?.meta.title).toBe("新稿");
    await act(async () => result.current.reload(true));
    expect(result.current.timeline?.meta.title).toBe("其他人的修改");
    get.mockImplementation(async () => reply(project("操作已完成"), second));
    await act(async () => result.current.replaceTimeline(action, payload));
    expect(new Headers(post.mock.calls[1][1].headers).get("If-Match")).toBe(
      first,
    );
    expect(result.current.timeline?.meta.title).toBe("操作已完成");
  },
);
