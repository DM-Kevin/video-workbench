// @vitest-environment jsdom
import React from "react";
import { act, render, fireEvent, screen, cleanup } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import { StyleShelf } from "../components/VisualProposal";
import example from "../../../../styles/shared/example-to-whole.json";
import query from "../../../../styles/shared/query-to-result.json";
import tree from "../../../../styles/shared/branch-on-question.json";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it("风格库按来源筛选，可以找片名、查看声画证据和不适用情境，待看片单独显示", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        cards: [{ ...example, origin: "shared" }],
        warnings: [],
        pending: [{ id: "link", url: "https://v.douyin.com/test" }],
      }),
    ),
  );
  render(<StyleShelf />);
  fireEvent.click(screen.getByText("样片风格库"));
  await screen.findByText("让例子退回全貌");
  screen.getByText("待看片 · 1 条");
  fireEvent.click(screen.getByRole("button", { name: "我的 0" }));
  expect(screen.queryByText("让例子退回全貌")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "全部 1" }));
  fireEvent.change(screen.getByLabelText("搜索风格库"), {
    target: { value: "小普" },
  });
  fireEvent.click(screen.getByText(/看 3 处拆解与用法/));
  screen.getByText("既有看片笔记 · 已核听");
  screen.getByText(example.moments[0].picture);
  screen.getByText(example.guide.avoid);
  fireEvent.change(screen.getByLabelText("搜索风格库"), {
    target: { value: "无匹配" },
  });
  expect(screen.queryByText("让例子退回全貌")).toBeNull();
});

// 测试只用本机卡和模拟时钟，不请求第三方仓库，也不需要浏览器实际解码视频。
it("按案例分类检索，能拖动示意、定位源码，区分配声建议和核听", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        cards: [example, query, tree].map((c) => ({ ...c, origin: "shared" })),
        warnings: [],
        pending: [],
      }),
    ),
  );
  render(<StyleShelf />);
  fireEvent.click(screen.getByText("样片风格库"));
  await screen.findByText(tree.name);
  fireEvent.click(screen.getByRole("button", { name: "共享 3" }));
  fireEvent.click(screen.getByRole("button", { name: "Remotion 1" }));
  expect(screen.queryByText(tree.name)).toBeNull();
  const slider = screen.getByRole("slider", {
    name: query.name + "的示意进度",
  });
  fireEvent.change(slider, { target: { value: "0" } });
  expect(screen.getByText("例会纪要")).toBeTruthy();
  let tick: FrameRequestCallback = () => {};
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    tick = callback;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  fireEvent.click(
    screen.getByRole("button", { name: "播放「" + query.name + "」" }),
  );
  act(() => {
    tick(0);
    tick(2300);
  });
  expect((slider as HTMLInputElement).value).toBe("500");
  fireEvent.click(
    screen.getByRole("button", { name: "暂停「" + query.name + "」" }),
  );
  fireEvent.click(screen.getByText("看源码、试讲与用法"));
  screen.getByText("源码观察 · 未核听原声");
  screen.getByText(query.code.soundIdea, { exact: false });
  const ref = query.code.lines[0];
  expect(
    screen
      .getByRole("link", { name: /TypeAndFilter.tsx.*第 19/ })
      .getAttribute("href"),
  ).toBe(
    "https://github.com/" +
      query.code.repo +
      "/blob/" +
      query.code.commit +
      "/" +
      query.code.path +
      "#L" +
      ref.from +
      "-L" +
      ref.to,
  );
  fireEvent.click(screen.getByRole("button", { name: "Vibe Motion 1" }));
  expect(screen.queryByText(query.name)).toBeNull();
  screen.getByText(tree.name);
  fireEvent.click(screen.getByRole("button", { name: "全部 3" }));
  screen.getByText(query.name);
});

it("审片时保留选卡写意见的入口，个人同名编号不显示共享演示", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        cards: [{ ...tree, origin: "shared" }],
        warnings: [],
        pending: [],
      }),
    ),
  );
  const suggest = vi.fn();
  const { unmount } = render(<StyleShelf addToDraft={suggest} />);
  fireEvent.click(screen.getByText("样片风格库"));
  fireEvent.click(await screen.findByText("建议参考「" + tree.name + "」"));
  expect(suggest).toHaveBeenCalledWith(tree.name);
  expect(screen.queryByRole("slider")).toBeNull();
  unmount();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        cards: [{ ...example, origin: "local" }],
        warnings: [],
        pending: [],
      }),
    ),
  );
  render(<StyleShelf />);
  fireEvent.click(screen.getByText("样片风格库"));
  await screen.findByText(example.name);
  expect(screen.queryByRole("slider")).toBeNull();
});
