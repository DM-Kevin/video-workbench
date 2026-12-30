// @vitest-environment jsdom
import React from "react";
import { render, fireEvent, screen, cleanup } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import { StyleShelf } from "../components/VisualProposal";
import example from "../../../../styles/shared/example-to-whole.json";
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
