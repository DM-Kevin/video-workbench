// @vitest-environment jsdom
import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "../App";
import { CreativeDesk } from "../components/CreativeDesk";

const project = {
  version: "1.0",
  projectId: "demo",
  meta: {
    title: "练习",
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
  scenes: [],
  captions: [],
  factsToVerify: [],
  audio: { voiceLufsTarget: -14, sfxCues: [] },
};
const demo = (
  <CreativeDesk project="demo" title="练习" visible blocked={false} />
);
const sample = (
  path: string,
  name: string,
  role: string,
  createdAt: number,
) => ({ assetPath: path, name, role, usage: "", createdAt });

// 仅返回内存构造的素材记录，保证新模式没有暗中发送旧的自动任务和时间线写请求。
function setup() {
  const items = [
    sample("assets/frame.png", "图一", "asset", 1),
    sample("assets/card.png", "图二", "asset", 2),
  ];
  const briefs = vi.fn((_b: unknown) =>
    Response.json({ taskPath: "brief.json", copyPrompt: "仅本地读取本项目" }),
  );
  const bundles = vi.fn(async (_b: unknown) =>
    Response.json({ bundlePath: "/demo/requests/project.zip" }),
  );
  const upload = vi.fn((url: URL, body: File) => {
    if (body.name === "出错.mp4")
      return Response.json({ message: "无法导入" }, { status: 400 });
    const key = "assets/" + items.length + ".mp4";
    items.push(
      sample(key, body.name, url.searchParams.get("role")!, items.length + 1),
    );
    return Response.json({ assetPath: key });
  });
  const requests = vi.fn(async (url: string, r: RequestInit) => {
    const u = new URL(url, "http://localhost");
    const p = u.pathname;
    if (p.endsWith("/projects"))
      return Response.json([{ title: "练习", projectId: "demo" }]);
    if (p.endsWith("/assets"))
      return r.method === "POST"
        ? upload(u, r.body as File)
        : Response.json(items);
    if (p.endsWith("/creative-bundle"))
      return bundles(JSON.parse(String(r.body)));
    if (p.endsWith("/creative-brief"))
      return briefs(JSON.parse(String(r.body)));
    if (p.endsWith("/timeline") && r.method === "GET")
      return Response.json(project, {
        headers: { ETag: '"' + "a".repeat(64) + '"' },
      });
    if (p.endsWith("/transcript")) return Response.json({ words: [] });
    if (p.endsWith("/snapshots")) return Response.json([]);
    throw Error("出现预期以外的请求 " + url);
  });
  vi.stubGlobal("fetch", requests);
  vi.stubGlobal(
    "EventSource",
    class extends EventTarget {
      close() {}
    },
  );
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  return { requests, upload, briefs, bundles };
}
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("未锁粗剪可以打开自由创作，单独传递用户勾选的素材，两个模式切换保留草稿", async () => {
  const { requests, briefs } = setup();
  render(<App />);
  await screen.findByText(/练习 · demo/);
  fireEvent.change(screen.getByLabelText("选择项目"), {
    target: { value: "demo" },
  });
  fireEvent.change(
    await screen.findByPlaceholderText("粘贴原稿，校正专有名词"),
    { target: { value: "原稿草案" } },
  );
  expect(screen.getByText(/预览微调/).hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByText("自由创作"));
  fireEvent.click(await screen.findByLabelText("附上 图二"));
  fireEvent.change(screen.getByLabelText("创作需求"), {
    target: { value: "只看右边的斜线" },
  });
  fireEvent.click(screen.getByText("生成创作简报"));
  expect(
    ((await screen.findByLabelText("交接内容")) as HTMLTextAreaElement).value,
  ).toBe("仅本地读取本项目");
  expect(briefs).toHaveBeenCalledWith({
    instruction: "只看右边的斜线",
    assets: ["assets/card.png"],
  });
  expect(
    requests.mock.calls
      .filter(([, r]) => r.method !== "GET")
      .map(([url]) => url),
  ).toEqual(["/api/projects/demo/creative-brief"]);
  fireEvent.click(screen.getByText("复制给 Agent"));
  await screen.findByText("请手动复制下面的内容");
  fireEvent.click(screen.getByText("返回时间线"));
  expect(screen.getByDisplayValue("原稿草案")).toBeTruthy();
  fireEvent.click(screen.getByText("自由创作"));
  expect(screen.getByDisplayValue("只看右边的斜线")).toBeTruthy();
  fireEvent.click(await screen.findByLabelText("附上 图一"));
  expect(screen.queryByLabelText("交接内容")).toBeNull();
});

it("同名成片不互相覆盖，按实际播放秒与归一化区域生成修改任务，切换版本移除旧选框", async () => {
  const { briefs, upload, bundles } = setup();
  render(demo);
  await screen.findByText("图一");
  const clip = () => new File(["clip"], "新片.mp4", { type: "video/mp4" });
  fireEvent.change(screen.getByLabelText("导入成片"), {
    target: { files: [clip(), clip()] },
  });
  await screen.findByText("V2");
  await waitFor(() => expect(screen.getByText("成片预览")).toBeTruthy());
  expect(
    upload.mock.calls.map(([url]) => url.searchParams.get("role")),
  ).toEqual(["cut", "cut"]);
  const player = screen.getByLabelText("当前视频") as HTMLVideoElement;
  expect(player.src).toMatch(/media\/assets\/3.mp4$/);
  expect(player.muted).toBe(false);
  fireEvent.loadedMetadata(player);
  player.currentTime = 8.12345;
  fireEvent.click(screen.getByText("框选批注"));
  const layer = screen.getByTestId("creative-draw");
  // 模拟右下往左上反向拖动，起点和终点换算至视频画幅，越界坐标只能到画面边缘。
  Object.assign(layer, {
    getBoundingClientRect: () => ({
      left: 100,
      top: 50,
      width: 400,
      height: 200,
    }),
    setPointerCapture: vi.fn(),
  });
  const drag = (type: string, clientX: number, clientY: number) =>
    fireEvent(
      layer,
      Object.assign(new MouseEvent(type, { clientX, clientY, bubbles: true }), {
        isPrimary: true,
        pointerId: 1,
      }),
    );
  drag("pointerdown", 400, 200);
  drag("pointermove", 270, 170);
  drag("pointerup", 70, 100);
  fireEvent.change(screen.getByLabelText("修改意见"), {
    target: { value: "向右留白" },
  });
  fireEvent.click(screen.getByText("生成修改任务"));
  await screen.findByLabelText("交接内容");
  expect(briefs).toHaveBeenCalledWith({
    instruction: "向右留白",
    assets: [],
    review: {
      assetPath: "assets/3.mp4",
      timeSec: 8.12345,
      box: { x: 0, y: 0.25, width: 0.75, height: 0.5 },
    },
  });
  expect(screen.getByText(/ZIP 包含原片、所选素材、审核版成片/)).toBeTruthy();
  // 播放器当前值与简报登记值有差异时，打包必须使用简报中已截取的原始秒数。
  player.currentTime = 8.13;
  fireEvent.click(screen.getByText("打包给其他设备"));
  await screen.findByLabelText("压缩包路径");
  expect(bundles.mock.calls[0][0]).toStrictEqual(briefs.mock.calls[0][0]);
  player.currentTime = 8.12345;
  fireEvent.click(screen.getByText("V1"));
  expect(screen.queryByLabelText("压缩包路径")).toBeNull();
  expect(screen.queryByLabelText("交接内容")).toBeNull();
  expect(screen.queryByText("清除框选")).toBeNull();
  expect(screen.queryByDisplayValue("向右留白")).toBeNull();
  const first = screen.getByLabelText("当前视频") as HTMLVideoElement;
  Object.defineProperty(first, "duration", { value: 30 });
  fireEvent.loadedMetadata(first);
  expect(first.currentTime).toBe(8.12345);
  fireEvent.change(screen.getByLabelText("修改意见"), {
    target: { value: "声音太响" },
  });
  fireEvent.click(screen.getByText("生成修改任务"));
  await screen.findByLabelText("交接内容");
  expect(briefs).toHaveBeenLastCalledWith({
    instruction: "声音太响",
    assets: [],
    review: { assetPath: "assets/2.mp4", timeSec: 8.12345 },
  });
});

it("批量导入中途失败仍显示已上传的素材，附上用途，选中的视频不会自动当作作品", async () => {
  const { upload, briefs } = setup();
  render(demo);
  await screen.findByText("图一");
  fireEvent.change(screen.getByLabelText("素材用途"), {
    target: { value: "展示拖动方向" },
  });
  fireEvent.change(screen.getByLabelText("添加素材"), {
    target: {
      files: [new File(["x"], "图解.mp4"), new File(["y"], "出错.mp4")],
    },
  });
  await screen.findByText("无法导入");
  expect(upload.mock.calls[0][0].searchParams.get("usage")).toBe(
    "展示拖动方向",
  );
  expect(
    (screen.getByLabelText("附上 图解.mp4") as HTMLInputElement).checked,
  ).toBe(true);
  fireEvent.click(screen.getByText("生成创作简报"));
  await screen.findByLabelText("交接内容");
  expect(briefs).toHaveBeenCalledWith({
    instruction: "",
    assets: ["assets/2.mp4"],
  });
});

it("有锁定粗剪时预览与简报使用同一版本，仍可查看未剪原片", async () => {
  setup();
  render(
    <CreativeDesk
      project="demo"
      title="练习"
      visible
      blocked={false}
      lockedFile="cut-123.mp4"
    />,
  );
  await screen.findByText("图一");
  expect((screen.getByLabelText("当前视频") as HTMLVideoElement).src).toMatch(
    /media\/cut-123.mp4$/,
  );
  fireEvent.click(screen.getByText("查看未剪原片"));
  expect((screen.getByLabelText("当前视频") as HTMLVideoElement).src).toMatch(
    /media\/raw.mp4$/,
  );
  expect(screen.getByText(/简报会附上锁定粗剪/)).toBeTruthy();
});

it("只有主动选择跨设备交接才打包，锁定版可复制本机路径，修改素材立即清理交接信息", async () => {
  const { briefs, bundles } = setup();
  const writeText = vi.fn(async (_text: string) => {});
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
  try {
    render(
      <CreativeDesk
        project="demo"
        title="练习"
        visible
        blocked={false}
        lockedFile="cut-3.mp4"
      />,
    );
    fireEvent.click(await screen.findByLabelText("附上 图一"));
    fireEvent.change(screen.getByLabelText("创作需求"), {
      target: { value: "保留动作的连续性" },
    });
    fireEvent.click(screen.getByText("生成创作简报"));
    await screen.findByText(/ZIP 包含锁定粗剪、所选素材、简报和导演技能/);
    expect(bundles).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("打包给其他设备"));
    await screen.findByText(/START.md/);
    expect(bundles.mock.calls[0][0]).toStrictEqual(briefs.mock.calls[0][0]);
    fireEvent.click(screen.getByText("复制路径"));
    await screen.findByText("路径已复制");
    expect(writeText).toHaveBeenCalledWith("/demo/requests/project.zip");
    fireEvent.click(screen.getByLabelText("附上 图二"));
    expect(screen.queryByLabelText("交接内容")).toBeNull();
    expect(screen.queryByLabelText("压缩包路径")).toBeNull();
  } finally {
    Reflect.deleteProperty(navigator, "clipboard");
  }
});

it("打包失败可以重试，旧请求迟到时不覆盖修改后的新简报", async () => {
  const { bundles } = setup();
  render(demo);
  await screen.findByText("图一");
  fireEvent.click(screen.getByText("生成创作简报"));
  bundles.mockResolvedValueOnce(
    Response.json({ message: "磁盘空间不足" }, { status: 400 }),
  );
  fireEvent.click(await screen.findByText("打包给其他设备"));
  await screen.findByText("磁盘空间不足");
  let finish!: (response: Response) => void;
  bundles.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  fireEvent.click(screen.getByText("打包给其他设备"));
  await screen.findByText("正在本机打包…");
  fireEvent.change(screen.getByLabelText("创作需求"), {
    target: { value: "换一个想法" },
  });
  expect(screen.queryByLabelText("交接内容")).toBeNull();
  fireEvent.click(screen.getByText("生成创作简报"));
  await screen.findByText("打包给其他设备");
  await act(async () => finish(Response.json({ bundlePath: "/旧版.zip" })));
  expect(screen.queryByLabelText("压缩包路径")).toBeNull();
  expect(screen.getByLabelText("交接内容")).toBeTruthy();
});
