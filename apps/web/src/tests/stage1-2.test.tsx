// @vitest-environment jsdom
import React from "react";
import { it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { Stage1TranscriptEditor } from "../components/Stage1TranscriptEditor";
import { Stage2StoryboardPanel } from "../components/Stage2StoryboardPanel";
import { StageStepper } from "../components/StageStepper";
import { AgentTaskBanner } from "../components/AgentTaskBanner";
afterEach(cleanup);
it("静音与手工删留", () => {
  const lock = vi.fn();
  render(
    <Stage1TranscriptEditor
      words={["今天", "静音", "学习"].map((word, i) => ({
        wordId: String(i),
        word,
        startSec: i,
        endSec: i + 1,
        suggestedCut: i === 1,
        reason: i === 1 ? "silence" : undefined,
      }))}
      onLock={lock}
      onTranscribe={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByText("今天"));
  fireEvent.click(screen.getByText("锁定粗剪"));
  expect(lock).toHaveBeenCalledWith([
    { id: "k0", srcStartSec: 2, srcEndSec: 3 },
  ]);
});
it("回退确认", () => {
  const change = vi.fn(),
    confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<StageStepper stage={2} change={change} locked />);
  fireEvent.click(screen.getByText(/逐字稿/));
  expect(confirm).toHaveBeenCalledWith(
    expect.stringContaining("重新粗剪将重新生成后续分镜"),
  );
  expect(change).not.toHaveBeenCalled();
});
it("事实核查与复制", () => {
  const edit = vi.fn();
  function Demo() {
    const [task, set] = React.useState<any>();
    return (
      <>
        <Stage2StoryboardPanel
          timeline={
            {
              scenes: [],
              audio: {},
              factsToVerify: [{ id: "f", claim: "今年", verified: false }],
            } as any
          }
          edit={edit}
          task={() => set({ taskPath: "a", copyPrompt: "处理" })}
          select={vi.fn()}
        />
        <AgentTaskBanner task={task} connected />
      </>
    );
  }
  render(<Demo />);
  fireEvent.click(screen.getByLabelText("今年"));
  expect(edit.mock.calls[0][0].factsToVerify[0].verified).toBe(true);
  fireEvent.click(screen.getByText("生成分镜任务"));
  expect(screen.getByText("一键复制给当前 Agent")).toBeTruthy();
});

it("把这期想讲清的内容交给当前导演，不强制片型", () => {
  const task = vi.fn();
  render(
    <Stage2StoryboardPanel
      timeline={{ scenes: [], audio: {}, factsToVerify: [] } as any}
      edit={vi.fn()}
      task={task}
      select={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText("创作意图（选填）"), {
    target: { value: "先让观众找到错位的字幕" },
  });
  fireEvent.click(screen.getByText("生成分镜任务"));
  expect(task).toHaveBeenCalledWith("plan_storyboard", {
    instruction: "先让观众找到错位的字幕",
  });
});

it("转写晚到时保留已输入或主动清空的草稿，换项目后重新接受原稿", () => {
  const renderOne = (id: string, script: string) => (
    <Stage1TranscriptEditor
      key={id}
      words={[]}
      script={script}
      onLock={vi.fn()}
      onTranscribe={vi.fn()}
    />
  );
  const { rerender } = render(renderOne("a", ""));
  const box = () =>
    screen.getByPlaceholderText(
      "粘贴原稿，校正专有名词",
    ) as HTMLTextAreaElement;
  fireEvent.change(box(), { target: { value: "刚写的草稿" } });
  rerender(renderOne("a", "较早的内容"));
  expect(box().value).toBe("刚写的草稿");
  fireEvent.change(box(), { target: { value: "" } });
  rerender(renderOne("a", "另一条响应"));
  expect(box().value).toBe("");
  rerender(renderOne("b", ""));
  rerender(renderOne("b", "下一条原稿"));
  expect(box().value).toBe("下一条原稿");
});
