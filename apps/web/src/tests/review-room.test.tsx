// @vitest-environment jsdom
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { ReviewRoom } from "../components/ReviewRoom";
import { makeVisualPlan, type ReviewState } from "@workbench/schema";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function setup(stage: "rough" | "full") {
  const state: ReviewState = {
    stage,
    projectId: "example",
    title: "测试口播",
    brief: "",
    phase: "review",
    revision: 3,
    updatedAt: 1,
    versions: [
      {
        id: "version1",
        number: 1,
        stage,
        summary: "",
        visualPlan:
          stage === "rough"
            ? makeVisualPlan({
                style: "focus",
                design: "说到翻译时，先给出菜单的位置。",
              })
            : undefined,
        sourceDir: "edit",
        digest: "",
        submittedAt: 1,
        notes: [],
        check: {
          durationSec: 19,
          width: 640,
          height: 360,
          peakDb: -6,
          fps: 30,
          findings: [{ timeSec: 3.25, label: "静音" }],
        },
      },
    ],
  };
  const sent: any[] = [];
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, request?: RequestInit) => {
      if (path.endsWith("/assets")) return Response.json([]);
      if (request?.body) {
        const body = JSON.parse(String(request.body));
        sent.push(body);
        state.revision++;
        if (body.action === "note")
          state.versions[0].notes.push({ ...body, id: "a" });
        if (body.action === "design-note")
          state.versions[0].designNote = body.text || undefined;
        if (body.action === "revise") {
          state.phase = "working";
          state.versions[0].decision = "revise";
        }
        if (body.action === "pass") state.phase = "approved";
        if (body.action === "export") {
          state.phase = "exported";
          state.exportedFile = "/demo/exports/final.mp4";
        }
      }
      return Response.json(state);
    }),
  );
  render(<ReviewRoom id="example" />);
  return sent;
}
it("体检定位后保存本版意见，退回之前不能向下一步交片", async () => {
  const sent = setup("rough");
  fireEvent.click(await screen.findByText(/00:03.25.*静音/));
  expect(
    (screen.getByLabelText("审片播放器") as HTMLVideoElement).currentTime,
  ).toBe(3.25);
  fireEvent.change(screen.getByLabelText("批注意见"), {
    target: { value: "这里再留半秒" },
  });
  expect(
    screen.getByText("通过，制作 15 秒样片").hasAttribute("disabled"),
  ).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "＋ 保存批注" }));
  fireEvent.click(await screen.findByText("退回修改 · 1 条"));
  await screen.findByText("等待粗剪返修");
  expect(sent).toEqual([
    {
      revision: 3,
      action: "note",
      versionId: "version1",
      text: "这里再留半秒",
      timeSec: 3.25,
    },
    { revision: 4, action: "revise", versionId: "version1" },
  ]);
  expect(screen.queryByText("终审通过")).toBeNull();
});
it("终审后仍需用户再点一次才写入正式文件", async () => {
  const sent = setup("full");
  fireEvent.click(await screen.findByText("终审通过"));
  const exportButton = await screen.findByText("确认导出 MP4");
  expect(sent.map((x) => x.action)).toEqual(["pass"]);
  expect(screen.queryByText("下载 MP4")).toBeNull();
  fireEvent.click(exportButton);
  await waitFor(() =>
    expect(screen.getByText("下载 MP4").getAttribute("href")).toBe(
      "/api/projects/example/media/exports/final.mp4",
    ),
  );
  expect(sent.map((x) => x.action)).toEqual(["pass", "export"]);
});

it("可从风格库添加建议，先填草稿，保存后仍可撤销", async () => {
  const sent = setup("rough");
  fireEvent.click(await screen.findByText("提风格意见"));
  const edit = screen.getByLabelText("整片风格意见") as HTMLTextAreaElement;
  fireEvent.change(edit, { target: { value: "不要做旧。" } });
  fireEvent.click(screen.getByText(/样片风格库/));
  fireEvent.click(screen.getByText("建议参考「纸上推演」"));
  expect(edit.value).toBe("不要做旧。\n希望参考「纸上推演」。");
  expect(sent).toHaveLength(0);
  fireEvent.click(screen.getByText("保存风格意见"));
  fireEvent.click(await screen.findByText("撤销风格意见"));
  await screen.findByText("通过，制作 15 秒样片");
  expect(sent.map((x) => x.text)).toEqual([
    "不要做旧。\n希望参考「纸上推演」。",
    "",
  ]);
});
it("样片方案与粗剪一起审，整片风格意见不绑定任何时间码", async () => {
  const sent = setup("rough");
  await screen.findByText("界面聚光");
  screen.getByText("说到翻译时，先给出菜单的位置。");
  fireEvent.click(screen.getByRole("button", { name: "提风格意见" }));
  const text = "减少跳字，菜单看清再切走";
  fireEvent.change(screen.getByLabelText("整片风格意见"), {
    target: { value: text },
  });
  expect(
    screen.getByText("通过，制作 15 秒样片").hasAttribute("disabled"),
  ).toBe(true);
  fireEvent.click(screen.getByText("保存风格意见"));
  const revise = await screen.findByText("只改方案，保留粗剪");
  expect(screen.queryByText("通过，制作 15 秒样片")).toBeNull();
  fireEvent.click(revise);
  await screen.findByText("等待更新视觉方案");
  expect(sent).toEqual([
    { revision: 3, action: "design-note", versionId: "version1", text },
    { revision: 4, action: "revise", versionId: "version1" },
  ]);
});
