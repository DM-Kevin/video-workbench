import { it, expect } from "vitest";
import {
  mkdtempSync,
  writeFileSync,
  mkdirSync,
  symlinkSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { reviewChanges, type ReviewState } from "@workbench/schema";
import { recurringTopics } from "../src/recurring";

it("按期统计退回主题，不跨期泄露原话，不把重复批注、草稿和在做项目算作偏好", () => {
  const root = mkdtempSync(join(tmpdir(), "review-notes-"));
  try {
    const save = (id: string, phase: string) => {
      mkdirSync(join(root, id));
      const state = {
        projectId: id,
        phase,
        versions: [
          {
            id: "1",
            stage: "rough",
            notes: [],
            earlierDesigns: [
              { feedback: "想改封面" },
              { plan: { text: "方案二" }, feedback: "封面不放姓名" },
            ],
            visualPlan: { text: "方案三" },
            decision: "pass",
          },
          {
            id: "2",
            stage: "sample",
            notes: [{ text: "封面换图", timeSec: 0 }],
            decision: "revise",
          },
          {
            id: "3",
            stage: "sample",
            notes: [],
            decision: "pass",
            summary: "已换图",
          },
          {
            id: "4",
            stage: "full",
            notes: [{ text: "假设这条字幕是草稿", timeSec: 3 }],
          },
        ],
      } as unknown as ReviewState;
      writeFileSync(join(root, id, "review.json"), JSON.stringify(state));
      return state;
    };
    const first = save("first", "exported");
    expect(reviewChanges(first).map((c) => c.response)).toEqual([
      "方案二",
      "方案三",
      "已换图",
    ]);
    save("pending", "review");
    save("current", "approved");
    mkdirSync(join(root, "broken"));
    writeFileSync(join(root, "broken", "review.json"), "???");
    symlinkSync(join(root, "first"), join(root, "alias"));
    expect(recurringTopics(root, "current")).toEqual([]);
    save("second", "approved");
    expect(recurringTopics(root, "current")).toEqual([
      { topic: "封面与开场", projects: 2 },
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
