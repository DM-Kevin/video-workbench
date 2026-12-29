// @vitest-environment jsdom
import React from "react";
import { it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { App } from "../App";
it("首页提示交给 Agent 粗剪，也可手动填写路径导入", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => [] })),
  );
  const view = render(<App />);
  expect(screen.getByText("把口播交给 Agent")).toBeTruthy();
  expect(screen.queryByText(/预览微调/)).toBeNull();
  expect(screen.getByText("导入视频").hasAttribute("disabled")).toBe(true);
  fireEvent.change(screen.getByPlaceholderText("粘贴本机英文视频路径"), {
    target: { value: "/tmp/clip.mp4" },
  });
  await waitFor(() =>
    expect(screen.getByText("导入视频").hasAttribute("disabled")).toBe(false),
  );
  view.unmount();
  vi.unstubAllGlobals();
});
import { renderHook, act } from "@testing-library/react";
import { useWorkbenchStore } from "../state/useWorkbenchStore";
it("延迟保存事件保留复制按钮，回退空快照返回逐字稿", async () => {
  const stream = new EventTarget();
  vi.stubGlobal(
    "EventSource",
    class {
      constructor() {
        return stream;
      }
    },
  );
  Object.assign(stream, { close: vi.fn() });
  let snaps = ["1_edit.json"];
  const timeline = {
    version: "1.0",
    projectId: "demo",
    meta: {
      title: "测试",
      stylePreset: "xiaopu-dark-vibe",
      canvas: { width: 1080, height: 1920, fps: 30 },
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
    factsToVerify: [],
    captions: [],
    scenes: [],
    audio: { voiceLufsTarget: -14, sfxCues: [] },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => ({
      ok: true,
      headers: new Headers({
        ETag:
          '"' +
          (timeline.source.cutSegments.length ? "a" : "b").repeat(64) +
          '"',
      }),
      json: async () =>
        path.endsWith("timeline")
          ? timeline
          : path.endsWith("snapshots")
            ? snaps
            : { mode: "agent_pack_only", taskPath: "a", copyPrompt: "处理" },
    })),
  );
  const v = renderHook(() => useWorkbenchStore());
  try {
    await act(async () => v.result.current.setProject("demo"));
    await act(async () => v.result.current.task("plan_storyboard"));
    const send = async () => {
      await act(async () => {
        stream.dispatchEvent(new Event("timeline:updated"));
      });
    };
    await send();
    expect(v.result.current.pendingTask?.copyPrompt).toBe("处理");
    snaps = ["2_agent.json", ...snaps];
    await send();
    expect(v.result.current.pendingTask).toBeUndefined();
    timeline.source.cutSegments = [];
    await send();
    expect(v.result.current.stage).toBe(1);
  } finally {
    v.unmount();
    vi.unstubAllGlobals();
  }
});

it("转写进度随事件更新，断线期间完成也能补读词表，重连不重置手工删留", async () => {
  const stream = Object.assign(new EventTarget(), {
    close: vi.fn(),
    onopen: () => {},
  });
  vi.stubGlobal(
    "EventSource",
    class {
      constructor() {
        return stream;
      }
    },
  );
  let data: object = { words: [], transcription: { phase: "prepare" } };
  const timeline = {
    version: "1.0",
    projectId: "demo",
    meta: {
      title: "测试",
      stylePreset: "xiaopu-dark-vibe",
      canvas: { width: 1080, height: 1920, fps: 30 },
      previewSampleSeconds: 15,
    },
    source: {
      rawVideoPath: "raw.mp4",
      cutVideoPath: "cut.mp4",
      previewProxyPath: "proxy.mp4",
      cutSegments: [],
    },
    factsToVerify: [],
    captions: [],
    scenes: [],
    audio: { voiceLufsTarget: -14, sfxCues: [] },
  };
  vi.stubGlobal("fetch", async (path: string) =>
    Response.json(
      path.endsWith("timeline")
        ? timeline
        : path.endsWith("transcript")
          ? data
          : [],
      { headers: { ETag: '"' + "a".repeat(64) + '"' } },
    ),
  );
  const v = renderHook(useWorkbenchStore);
  try {
    await act(async () => v.result.current.setProject("demo"));
    const notify = (p: object) =>
      stream.dispatchEvent(
        new MessageEvent("job:progress", {
          data: JSON.stringify({ job: "transcribe", ...p }),
        }),
      );
    // 同一瞬间既收到重连的原稿，又收到更晚的识别进度，二者都必须保留。
    data = {
      script: "已存原稿",
      words: [],
      transcription: { phase: "prepare" },
    };
    await act(async () => {
      stream.onopen();
      notify({ phase: "recognize", percent: 30 });
    });
    expect(v.result.current.transcript.script).toBe("已存原稿");
    expect(v.result.current.transcript.transcription.percent).toBe(30);
    data = {
      words: [
        {
          wordId: "w_0001",
          word: "今天",
          startSec: 0,
          endSec: 0.5,
          suggestedCut: false,
        },
      ],
    };
    await act(async () => stream.onopen());
    expect(v.result.current.transcript.transcription).toBeUndefined();
    const words = v.result.current.transcript.words;
    expect(words[0].word).toBe("今天");
    await act(async () => stream.onopen());
    expect(v.result.current.transcript.words).toBe(words);
  } finally {
    v.unmount();
    vi.unstubAllGlobals();
  }
});
