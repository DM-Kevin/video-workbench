import { it, expect } from "vitest";
import { LessonSchema, lessonPlan } from "../src";
import example from "../../../examples/receipts.json";
it("两条教学片同源，镜头不断档，审核时间与音效共用帧号", () => {
  const data = LessonSchema.parse(example);
  const a = lessonPlan(data, "A"),
    b = lessonPlan(data, "B");
  expect([a.duration, b.duration]).toEqual([900, 2700]);
  expect([a.shots.length, b.shots.length]).toEqual([5, 10]);
  for (const { shots, duration } of [a, b]) {
    let cursor = 0;
    for (const s of shots) {
      expect(s.from).toBe(cursor);
      for (const mark of s.events) {
        expect(mark.frame).toBeGreaterThanOrEqual(0);
        expect(mark.frame).toBeLessThan(s.frames);
      }
      cursor += s.frames;
    }
    expect(cursor).toBe(duration);
  }
  const approval = b.shots.find((s) => s.id === "approve")!;
  expect(approval.from + approval.events.at(-1)!.frame).toBe(
    Math.round(51.55 * 30),
  );
  const fast = lessonPlan({ ...data, pace: 0.8 }, "B");
  expect(fast.duration).toBe(2160);
  expect(fast.shots[5].from + fast.shots[5].events.at(-1)!.frame).toBe(
    Math.round(51.55 * 24),
  );
});
it("拒绝重复或改名冲突、不可读的列宽、越界参数、真实路径和额外字段", () => {
  const check = (change: object) =>
    expect(LessonSchema.safeParse({ ...example, ...change }).success).toBe(
      false,
    );
  for (const bad of [
    { source: example.rows[1].source },
    { copy: example.rows[1].copy },
    { copy: example.rows[1].source },
    { source: "../x" },
    { group: "非常非常非常非常长的组名" },
    { values: ["1", "2"] },
  ]) {
    check({ rows: [{ ...example.rows[0], ...bad }, ...example.rows.slice(1)] });
  }
  check({ fields: ["日期", "分类", "副本名"] });
  check({ pace: 0.1 });
  check({ rows: example.rows.slice(0, 2) });
  check({ verified: true });
});
