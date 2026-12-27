// @vitest-environment jsdom
import React from "react";
import { it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { App } from "../App";
it("新项目不能跨过粗剪检查点，填写路径后可导入", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => [] })),
  );
  const view = render(<App />);
  expect(screen.getByText(/预览微调/).hasAttribute("disabled")).toBe(true);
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
