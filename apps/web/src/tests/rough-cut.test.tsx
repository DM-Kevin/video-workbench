// @vitest-environment jsdom
import React from "react";
import { it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { Stage1TranscriptEditor } from "../components/Stage1TranscriptEditor";

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.restoreAllMocks();
});
const words = ["今天", "静音", "手动", "重复", "结束"].map((word, i) => ({
  wordId: "w" + i,
  word,
  startSec: i,
  endSec: i + 1,
  suggestedCut: i === 1 || i === 3,
  reason:
    i === 1
      ? ("silence" as const)
      : i === 3
        ? ("repeat_stumble" as const)
        : undefined,
}));
function open(
  extra: Partial<React.ComponentProps<typeof Stage1TranscriptEditor>> = {},
) {
  const lock = vi.fn(),
    transcribe = vi.fn();
  const view = render(
    <Stage1TranscriptEditor
      words={words}
      onLock={lock}
      onTranscribe={transcribe}
      duration={5}
      videoSrc="/test/raw.mp4"
      {...extra}
    />,
  );
  return {
    lock,
    transcribe,
    view,
    video: view.container.querySelector("video")!,
  };
}
const token = (word: string) => screen.getByRole("button", { name: word });
const chosen = (word: string) =>
  token(word).getAttribute("aria-pressed") === "true";
it("建议不直接删除，批量勾选和取消不影响手选词，锁剪取时间线的保留区间", () => {
  const { lock } = open();
  expect(chosen("静音")).toBe(false);
  fireEvent.click(token("手动"));
  const toggle = screen.getByRole("checkbox", { name: /勾选全部建议删除项/ });
  fireEvent.click(toggle);
  expect(["静音", "重复", "手动"].map(chosen)).toEqual([true, true, true]);
  expect(screen.getByText(/已选 2 \/ 2/)).toBeTruthy();
  fireEvent.click(toggle);
  expect(["静音", "重复", "手动"].map(chosen)).toEqual([false, false, true]);
  fireEvent.click(screen.getByText("锁定粗剪"));
  expect(lock).toHaveBeenCalledWith([
    { id: "k0", srcStartSec: 0, srcEndSec: 2 },
    { id: "k1", srcStartSec: 3, srcEndSec: 5 },
  ]);
});
it("点词暂停并精确跳到原片，拖动时间线与播放回写当前词且不改选择", () => {
  const { video } = open();
  fireEvent.click(token("重复"));
  expect(video.currentTime).toBe(3);
  expect(chosen("重复")).toBe(true);
  expect(token("重复").getAttribute("aria-current")).toBe("true");
  const slider = screen.getByRole("slider", {
    name: "原片时间线",
  }) as HTMLInputElement;
  expect(Number(slider.value)).toBe(3);
  fireEvent.change(slider, { target: { value: "1.35" } });
  expect(video.currentTime).toBeCloseTo(1.35);
  expect(token("静音").getAttribute("aria-current")).toBe("true");
  expect(chosen("静音")).toBe(false);
  video.currentTime = 4.32;
  fireEvent.timeUpdate(video);
  expect(Number(slider.value)).toBeCloseTo(4.32);
  expect(token("结束").getAttribute("aria-current")).toBe("true");
  expect(chosen("重复")).toBe(true);
  fireEvent.click(token("重复"));
  expect(video.currentTime).toBe(3);
  expect(chosen("重复")).toBe(false);
});
it("从锁剪返回只还原上次删留，未锁选择在本标签页保留，不跨版本", () => {
  const lockedSegments = [
    { id: "k0", srcStartSec: 0, srcEndSec: 3 },
    { id: "k1", srcStartSec: 4, srcEndSec: 5 },
  ];
  const { view } = open({ lockedSegments, draftKey: "a/v1" });
  expect(["静音", "重复"].map(chosen)).toEqual([false, true]);
  fireEvent.click(token("手动"));
  view.unmount();
  const next = open({ lockedSegments, draftKey: "a/v1" });
  expect(["静音", "重复", "手动"].map(chosen)).toEqual([false, true, true]);
  next.view.unmount();
  open({ draftKey: "a/v2" });
  expect(["静音", "重复", "手动"].map(chosen)).toEqual([false, false, false]);
});
it("历史稿显示来源，新的转写默认 TinyASR，也能显式改回 Whisper", () => {
  const { transcribe } = open({ words: [], script: "原稿" });
  const tool = screen.getByRole("combobox", {
    name: "转写工具",
  }) as HTMLSelectElement;
  expect(tool.value).toBe("tinyasr");
  fireEvent.click(screen.getByText("开始转写"));
  expect(transcribe).toHaveBeenLastCalledWith("原稿", "tinyasr");
  fireEvent.change(tool, { target: { value: "whisper" } });
  fireEvent.click(screen.getByText("开始转写"));
  expect(transcribe).toHaveBeenLastCalledWith("原稿", "whisper");
});

it("有旧稿时在页内确认重转，取消不发起任务，确认后沿用当前选择", () => {
  const { transcribe } = open({ script: "原稿", engine: "whisper" });
  expect(screen.getByText("当前稿 · Whisper")).toBeTruthy();
  fireEvent.click(token("手动"));
  fireEvent.click(token("重新转写"));
  fireEvent.click(token("取消"));
  expect(transcribe).not.toHaveBeenCalled();
  fireEvent.click(token("重新转写"));
  fireEvent.click(token("确认重新转写"));
  expect(transcribe).toHaveBeenCalledWith("原稿", "tinyasr");
  expect(chosen("手动")).toBe(true);
});
