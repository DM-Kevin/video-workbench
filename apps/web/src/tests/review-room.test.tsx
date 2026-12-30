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
function setup(stage: ReviewState["stage"], init?: (s: ReviewState) => void) {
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
  init?.(state);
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

it("片头与封面同轮可看，意见不挂到样片时间轴，也不误进只改方案分支", async () => {
  const sent = setup("sample", (s) => {
    s.versions[0].previews = [
      { kind: "cover", path: "reviews/stills/cover.jpg", digest: "a" },
      { kind: "opening", path: "reviews/stills/opening.mp4", digest: "b" },
    ];
  });
  await screen.findByRole("button", { name: "查看封面" });
  screen.getByRole("button", { name: "查看片头" });
  expect(screen.getByText("通过，制作全片").hasAttribute("disabled")).toBe(
    false,
  );
  fireEvent.click(screen.getByText("提预览意见"));
  fireEvent.change(screen.getByLabelText("预览意见"), {
    target: { value: "片头短一点" },
  });
  fireEvent.click(screen.getByText("保存预览意见"));
  fireEvent.click(await screen.findByText("退回修改 · 1 条"));
  await screen.findByText("等待15 秒样片返修");
  expect(sent[0]).toEqual({
    revision: 3,
    action: "design-note",
    versionId: "version1",
    text: "片头短一点",
  });
  expect(sent[1].action).toBe("revise");
});
it("终审后原流程直接导出，复盘收起并可回看旧版意见", async () => {
  const sent = setup("full", (s) => {
    s.phase = "approved";
    const v = s.versions[0];
    s.versions = [
      {
        ...v,
        id: "prev",
        decision: "revise",
        notes: [{ id: "n", text: "字幕别压着图", timeSec: 1 }],
      },
      { ...v, number: 2, decision: "pass", summary: "已移到下方" },
    ];
  });
  const recap = await screen.findByText(/本期返修回顾/);
  expect(recap.closest("details")?.open).toBe(false);
  screen.getByText("确认导出 MP4");
  fireEvent.click(recap);
  screen.getByText("已移到下方", { selector: "article p" });
  fireEvent.click(screen.getByText(/全片 V1.*00:01/));
  await screen.findByText("返回当前版本");
  const player = screen.getByLabelText("审片播放器") as HTMLVideoElement;
  // jsdom 不解码 MP4，需模拟元数据事件实际带来的时长，否则播放器会把定位点截到零秒。
  Object.defineProperty(player, "duration", { value: 19 });
  fireEvent.loadedMetadata(player);
  expect(player.currentTime).toBe(1);
  expect(sent).toHaveLength(0);
});

it("可同时指向对象与区间，草稿不允许误过审", async () => {
  const sent = setup("full", (s) => {
    s.versions[0].film = {
      base: "reviews/test.mp4",
      duration: 19,
      hashes: {},
      tweaks: [],
      layers: [
        {
          id: "caption",
          kind: "text",
          label: "片头字",
          text: "题目",
          size: 0.05,
          x: 0.1,
          y: 0.3,
          w: 0.8,
          h: 0.3,
          start: 0,
          end: 6,
          hidden: false,
          color: "#ffffff",
        },
      ],
    };
  });
  fireEvent.click(await screen.findByText("选对象"));
  fireEvent.click(screen.getByRole("button", { name: "选中片头字" }));
  fireEvent.click(screen.getByText("微调"));
  fireEvent.click(screen.getByText("取消"));
  expect(screen.getByText("终审通过").hasAttribute("disabled")).toBe(false);
  fireEvent.click(await screen.findByText("选区间"));
  expect(screen.getByText("终审通过").hasAttribute("disabled")).toBe(true);
  fireEvent.change(screen.getByLabelText("定位播放秒数"), {
    target: { value: "2.75" },
  });
  fireEvent.click(screen.getByText("选对象"));
  fireEvent.click(screen.getByRole("button", { name: "选中片头字" }));
  fireEvent.change(screen.getByLabelText("批注意见"), {
    target: { value: "多停半秒" },
  });
  fireEvent.click(screen.getByText("＋ 保存批注"));
  await screen.findByText("退回修改 · 1 条");
  expect(sent[0]).toMatchObject({
    timeSec: 0,
    endSec: 2.75,
    targetId: "caption",
    text: "多停半秒",
  });
  expect(screen.queryByText("微调")).toBeNull();
});

it("旧片只有主动打开微调才展示整片工具，取消不改记录", async () => {
  const sent = setup("full");
  fireEvent.click(await screen.findByText("微调"));
  expect(screen.queryByText("终审通过")).toBeNull();
  screen.getByText(/这一版没有独立图层/);
  fireEvent.click(screen.getByText("取消"));
  screen.getByText("终审通过");
  expect(sent).toEqual([]);
});
