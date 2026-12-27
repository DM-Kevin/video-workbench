import React from "react";
import { it, expect } from "vitest";
import { renderToStaticMarkup as html } from "react-dom/server";
import { LessonSchema, lessonPlan } from "@workbench/schema";
import sample from "../../../examples/receipts.json";
import { LessonScene } from "../src/course/Scene";
const data = LessonSchema.parse(sample);
function frame(id: string, index: number, delta = 0) {
  const shot = [
    ...lessonPlan(data, "A").shots,
    ...lessonPlan(data, "B").shots,
  ].find((s) => s.id === id)!;
  return html(
    <LessonScene
      data={data}
      shot={shot}
      frame={shot.events.at(index)!.frame + delta}
    />,
  );
}
it("复制、粘贴和确认均在点击帧切换，不能提前显示成功", () => {
  for (const [id, label] of [
    ["copy", "已复制"],
    ["paste", "780.00"],
    ["scan", "已打开"],
    ["approve", "已确认"],
    ["rename", "还剩 5 份"],
    ["verify", "抽查 1 份相符"],
  ]) {
    expect(frame(id, -1, -1)).not.toContain(label);
    expect(frame(id, -1)).toContain(label);
  }
});
it("归档与抽查使用同一条源记录，不能把一条相符扩大为全部通过", () => {
  expect(frame("archive", 0)).toContain(data.rows[0].copy);
  expect(frame("verify", -1)).toContain(data.rows[0].source);
  expect(frame("verify", -1).split("780.00")).toHaveLength(3);
  expect(frame("verify", -1)).toContain("其余 5 份");
});
