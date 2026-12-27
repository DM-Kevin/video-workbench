// @vitest-environment jsdom
import React from "react";
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { DEFAULT_LAYOUT, TEMPLATE_DICTIONARY } from "@workbench/schema";
import { ZodPropsInspector } from "../components/ZodPropsInspector";
import { MiniTrackBar } from "../components/MiniTrackBar";
import { PlayerCanvas } from "../components/PlayerCanvas";
import { Stage4QaExportPanel } from "../components/Stage4QaExportPanel";
vi.mock("@remotion/player", () => ({ Player: () => null }));
const timeline: any = {
  meta: {
    canvas: { width: 1080, height: 1920, fps: 30 },
    previewSampleSeconds: 15,
  },
  source: { cutSegments: [] },
  scenes: [
    {
      id: "s",
      kind: "motion_broll",
      templateId: "hook_title",
      props: TEMPLATE_DICTIONARY[0].exampleProps,
      layout: DEFAULT_LAYOUT,
      startFrame: 0,
      endFrame: 90,
    },
  ],
  audio: { sfxCues: [] },
  captions: [],
};
afterEach(cleanup);
it("滑块实时修改真实参数", () => {
  const edit = vi.fn();
  render(<ZodPropsInspector timeline={timeline} id="s" edit={edit} />);
  for (const key of [
    "offsetX",
    "offsetY",
    "scale",
    "accentColor",
    "title",
    "highlight",
  ])
    expect(screen.getByLabelText(key)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("scale"), {
    target: { value: "1.2" },
  });
  expect(edit.mock.calls[0][0].scenes[0].layout.scale).toBe(1.2);
});
function rect(el: HTMLElement) {
  el.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect;
  return el;
}
it("框选越界", () => {
  const task = vi.fn();
  render(
    <PlayerCanvas
      timeline={timeline}
      task={task}
      frame={17}
      selected="s"
      onFrame={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByText("框选批注"));
  const el = rect(screen.getByTestId("box"));
  fireEvent.mouseDown(el, { clientX: 20, clientY: 30 });
  fireEvent.mouseUp(el, { clientX: 140, clientY: 200 });
  fireEvent.change(screen.getByPlaceholderText("修改意见"), {
    target: { value: "放大" },
  });
  fireEvent.click(screen.getByText("提交批注"));
  expect(task).toHaveBeenCalledWith("apply_annotation", {
    sceneId: "s",
    frame: 17,
    instruction: "放大",
    box: { x: 0.2, y: 0.3, w: 0.8, h: 0.7 },
  });
});
it("中点跳转", () => {
  const seek = vi.fn();
  render(
    <MiniTrackBar
      timeline={timeline}
      totalFrames={90}
      onSeek={seek}
      frame={0}
    />,
  );
  fireEvent.click(rect(screen.getByTestId("tracks")), { clientX: 50 });
  expect(seek).toHaveBeenCalledWith(45);
});
it("阻止完整导出", () => {
  render(
    <Stage4QaExportPanel
      timeline={timeline}
      path="/test/"
      task={vi.fn()}
      flush={vi.fn()}
      qaReport={{
        passed: false,
        errors: [{ code: "FRAME_ZERO_EMPTY", message: "首帧" }],
        warnings: [],
      }}
    />,
  );
  expect(screen.getByText(/FRAME_ZERO_EMPTY/)).toBeTruthy();
  expect(screen.getByText(/导出完整成片/).hasAttribute("disabled")).toBe(true);
  expect(screen.getByText(/15s 样片 MP4/).hasAttribute("disabled")).toBe(false);
});
it("修改截图路径同步配图槽，不能被旧路径覆盖", () => {
  const edit = vi.fn();
  const s = {
    ...timeline.scenes[0],
    templateId: "screenshot_spotlight",
    imageAsset: { status: "uploaded", assetPath: "assets/old.png" },
    props: {
      ...TEMPLATE_DICTIONARY[6].exampleProps,
      imagePath: "assets/old.png",
    },
  };
  render(
    <ZodPropsInspector
      timeline={{ ...timeline, scenes: [s] }}
      id="s"
      edit={edit}
    />,
  );
  fireEvent.change(screen.getByLabelText("imagePath"), {
    target: { value: "assets/new.png" },
  });
  expect(edit.mock.calls[0][0].scenes[0].imageAsset.assetPath).toBe(
    "assets/new.png",
  );
});

it("预览画布可切换抖音安全区参考线，Stage 4 暴露转场接缝图与像素节奏检测", () => {
  render(
    <PlayerCanvas
      timeline={timeline}
      task={vi.fn()}
      frame={0}
      selected="s"
      onFrame={vi.fn()}
    />,
  );
  expect(screen.queryByTestId("safe-zone")).toBeNull();
  fireEvent.click(screen.getByText("抖音安全区"));
  expect(screen.getByTestId("safe-zone")).toBeTruthy();

  render(
    <Stage4QaExportPanel
      timeline={timeline}
      path="/test/"
      task={vi.fn()}
      flush={vi.fn()}
    />,
  );
  expect(screen.getByText("生成转场接缝图")).toBeTruthy();
  expect(screen.getByText("像素节奏检测")).toBeTruthy();
  expect(screen.getByText("快速 540p 样片")).toBeTruthy();
});
