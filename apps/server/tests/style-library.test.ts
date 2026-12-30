import { spawnSync } from "node:child_process";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  symlinkSync,
  rmSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { buildApp } from "../src/app";
import { styleCommand, readStyleLibrary } from "../src/store/style-library";
import { makeVisualPlan } from "@workbench/schema";
import {
  catalog,
  queue,
  cleanUrl,
  saveCard,
  exportGuide,
  validateCard,
} from "../../../skills/style-extractor/scripts/library.mjs";

let root: string;
const card = {
  id: "compare-proof",
  name: "左右对读",
  use: "说明差别",
  tags: ["教程", "前后变化"],
  text: "保持原文和译文的位置稳定，随口播高亮动词。",
  guide: {
    layout: "左右是原句和译句",
    motion: "只动一行",
    rhythm: "读完再换",
    adapt: "切换到代码差异",
    avoid: "屏幕容不下两行时",
  },
  source: {
    label: "本地观摩样本",
    basis: "viewed",
    audio: "unavailable",
    url: "https://youtu.be/abcdefghijkl?si=unused",
  },
  moments: [
    {
      start: 2.5,
      end: 4.3,
      cue: "两边有什么变化",
      picture: "两句话里相应的词先后变亮",
    },
  ],
};
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "style-check-"));
  vi.stubEnv("JINGXU_STYLE_DIR", join(root, "personal"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe("模板投稿前检查", () => {
  function check(path: string) {
    return spawnSync(
      process.execPath,
      [resolve("../../scripts/style-check.mjs"), path],
      { encoding: "utf8" },
    );
  }

  it("示例可以离线校验，个人原卡同名不影响公开副本", () => {
    const example = resolve("../../examples/styles/follow-a-file.json");
    expect(check(example).status).toBe(0);
    saveCard(card);
    const exported = exportGuide(card.id, join(root, "out"));
    expect(check(exported.path).status).toBe(0);
  });

  it("阻止误交原卡、同名或含联络信息的卡，报错不回显正文", () => {
    const path = join(root, card.id + ".json");
    writeFileSync(path, JSON.stringify(card));
    expect(check(path).status).not.toBe(0);
    const clean = JSON.parse(
      readFileSync(resolve("../../examples/styles/follow-a-file.json"), "utf8"),
    );
    for (const override of [
      { id: "wrong-filename" },
      { name: "让例子退回全貌" },
      { tags: ["contact@example.invalid"] },
      { text: "查看 https://example.invalid/example" },
      { guide: { ...clean.guide, adapt: "从 /home/demo/project 拷贝" } },
      { use: "密码=test-only" },
    ]) {
      writeFileSync(
        path,
        JSON.stringify({ ...clean, id: card.id, ...override }),
      );
      const rejected = check(path);
      expect(rejected.status).toBe(1);
      expect(rejected.stderr).not.toMatch(
        /example\.invalid|\/home\/demo|test-only/,
      );
    }
  });
});

describe("共享示例的来源", () => {
  it("两个博主可以用常用称呼找到，源码可按制作方式查证，方案只交接手法", () => {
    const { cards, warnings } = readStyleLibrary();
    expect(warnings).toEqual([]);
    for (const name of ["猫学长", "小普老师"]) {
      const record = cards.find((c) => c.source?.label.includes(name));
      expect(record?.source?.audio).toBe("heard");
      expect(record?.moments?.length).toBeGreaterThan(0);
    }
    for (const kind of ["Remotion", "Vibe Motion"]) {
      const records = cards.filter((c) => c.code?.category === kind);
      expect(records.length).toBeGreaterThanOrEqual(4);
      for (const c of records) {
        expect(c.origin).toBe("shared");
        expect(c.code!.lines.length).toBeGreaterThan(0);
        const plan = makeVisualPlan(
          { style: c.id, design: "按本期材料重新构图" },
          cards,
        );
        expect(plan.guide).toEqual(c.guide);
        expect(plan).not.toHaveProperty("code");
        expect(plan.guide).not.toHaveProperty("sound");
      }
    }
  });

  it("拒绝把源码混为原声笔记，校验固定提交、路径、日期和行号", () => {
    const { origin, ...example } = readStyleLibrary().cards.find(
      (c) => c.id === "query-to-result",
    )!;
    expect(origin).toBe("shared");
    expect(validateCard(example, true)).toEqual(example);
    expect(() => saveCard(example)).toThrow();
    expect(() =>
      validateCard(
        { ...example, source: card.source, moments: card.moments },
        true,
      ),
    ).toThrow();
    expect(() =>
      validateCard(
        { ...example, guide: { ...example.guide, sound: "猜测的原声" } },
        true,
      ),
    ).toThrow();
    for (const override of [
      { repo: "https://other.invalid/x" },
      { path: "../clip.tsx" },
      { path: "src/test.tsx?access=test" },
      { commit: "main" },
      { checked: "2026-02-31" },
      { stars: -1 },
      { lines: [] },
      { lines: [{ from: 4, to: 3, finding: "行号倒置" }] },
    ])
      expect(() =>
        validateCard(
          { ...example, code: { ...example.code, ...override } },
          true,
        ),
      ).toThrow();
  });
});

describe("本机风格库", () => {
  it("只保留作品地址，短链和常见平台链接不带追踪信息", () => {
    expect(cleanUrl("https://v.douyin.com/Z9Test/?share=123")).toBe(
      "https://v.douyin.com/Z9Test",
    );
    expect(
      cleanUrl(
        "https://www.xiaohongshu.com/discovery/item/test567?xsec_token=private",
      ),
    ).toBe("https://www.xiaohongshu.com/explore/test567");
    expect(cleanUrl("https://xhslink.com/a/Test123?xsec_token=private")).toBe(
      "https://xhslink.com/a/Test123",
    );
    expect(cleanUrl("https://youtube.com/shorts/abcdefghijkl?si=abc")).toBe(
      cleanUrl(card.source.url),
    );
    expect(() => queue("file:///home/abc.mp4")).toThrow();
    expect(() =>
      queue("https://douyin.com.example.invalid/video/998"),
    ).toThrow();
  });
  it("待看片条目不能提前选用，补片后去重且不覆盖旧卡", () => {
    queue(card.source.url);
    queue(cleanUrl(card.source.url));
    expect(catalog().pending).toHaveLength(1);
    expect(() =>
      makeVisualPlan({ style: card.id }, readStyleLibrary().cards),
    ).toThrow();
    const result = saveCard(card);
    expect(catalog().pending).toHaveLength(0);
    expect(readFileSync(result.path!, "utf8")).not.toContain("unused");
    expect(saveCard(card).saved).toBe(false);
    expect(() => saveCard({ ...card, text: "另一个方向" })).toThrow();
    expect(() => saveCard({ ...card, name: "重复卡", id: "other" })).toThrow();
    expect(() => saveCard({ ...card, id: "../unsafe" })).toThrow();
    expect(catalog().cards).toHaveLength(1);
  });
  it("没有画面证据、编造核听结果或时段倒置时拒绝入库", () => {
    expect(() => saveCard({ ...card, moments: [] })).toThrow();
    expect(() =>
      validateCard({ ...card, guide: { ...card.guide, sound: "有声" } }),
    ).toThrow();
    expect(() =>
      validateCard({ ...card, source: { ...card.source, audio: "heard" } }),
    ).toThrow();
    expect(() =>
      validateCard({ ...card, moments: [{ ...card.moments[0], start: 7 }] }),
    ).toThrow();
    expect(() =>
      saveCard({
        ...card,
        source: { ...card.source, audio: "silent" },
        moments: [{ ...card.moments[0], sound: "无依据" }],
      }),
    ).toThrow();
  });
  it("共享导出剔除个人来源和片段，不自动写回个人库，不允许覆盖或误写私人路径", () => {
    saveCard(card);
    const dir = join(root, "share");
    const out = exportGuide(card.id, dir);
    const data = JSON.parse(readFileSync(out.path, "utf8"));
    expect(data).not.toHaveProperty("source");
    expect(data).not.toHaveProperty("moments");
    expect(data.guide).toEqual(card.guide);
    expect(catalog(dir, join(root, "empty")).cards[0].origin).toBe("shared");
    expect(catalog(dir).cards).toHaveLength(1);
    expect(() => exportGuide(card.id, dir)).toThrow();
    saveCard({
      ...card,
      id: "leak",
      name: "敏感信息",
      text: "https://example.invalid/test",
      source: { ...card.source, url: undefined },
    });
    expect(() => exportGuide("leak", dir)).toThrow();
  });
  it("正在运行的审片服务能读另一 Agent 新增的卡。损坏记录和软链接不参与检索", async () => {
    const app = buildApp({
      projectsRoot: root,
      audioAssetsRoot: resolve("../../assets/audio"),
    });
    try {
      const get = async () =>
        (await app.inject({ url: "/api/jingxu/styles" })).json();
      const before = await get();
      expect(before.cards.some((c: any) => c.id === "gap-to-cost")).toBe(true);
      const file = join(root, "draft.json");
      writeFileSync(file, JSON.stringify(card));
      styleCommand("save", file);
      writeFileSync(join(root, "personal", "bad.json"), "{");
      symlinkSync(file, join(root, "personal", "unsafe.json"));
      const after = await get();
      expect(after.cards).toHaveLength(before.cards.length + 1);
      expect(after.warnings).toHaveLength(2);
      expect((styleCommand("show", card.id) as any).origin).toBe("local");
      expect((styleCommand("list", "左右对读") as any).cards).toHaveLength(1);
      const plan = makeVisualPlan(
        { style: card.name, design: "迁移到这一句" },
        after.cards,
      );
      expect(plan.guide).toEqual(card.guide);
      expect(plan).not.toHaveProperty("source");
      expect(plan).not.toHaveProperty("moments");
      after.cards.find((c: any) => c.id === card.id).guide.motion = "后续改变";
      expect(plan.guide?.motion).toBe("只动一行");
      expect(
        (
          await app.inject({
            method: "POST",
            url: "/api/jingxu/styles",
            payload: card,
          })
        ).statusCode,
      ).toBe(404);
    } finally {
      await app.close();
    }
  });
});
