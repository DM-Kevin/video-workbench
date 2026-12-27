import React from "react";
import { z } from "zod";
import {
  CommonTemplateLayoutSchema,
  TemplatePropSchemas,
  type TimelineProject,
} from "@workbench/schema";
function initial(s: z.ZodTypeAny): any {
  if (s instanceof z.ZodOptional) return undefined;
  if (s instanceof z.ZodObject)
    return Object.fromEntries(
      Object.entries(s.shape).map(([k, x]) => [k, initial(x as z.ZodTypeAny)]),
    );
  if (s instanceof z.ZodNumber) return s.minValue ?? 0;
  if (s instanceof z.ZodEnum) return s.options[0];
  return "新项";
}
function fields(
  s: z.ZodTypeAny,
  v: any,
  set: (x: any) => void,
  name = "",
): React.ReactNode {
  // 没有显式指定步骤帧时由模板计算，不把数组当成颜色字符串渲染。
  if (
    s instanceof z.ZodOptional &&
    v == null &&
    s.unwrap() instanceof z.ZodArray
  )
    return null;
  if (s instanceof z.ZodOptional)
    return fields(
      s.unwrap(),
      v ??
        (s.unwrap() instanceof z.ZodNumber
          ? 1
          : name === "glowColor"
            ? "#2563EB"
            : ""),
      set,
      name,
    );
  if (s instanceof z.ZodObject)
    return Object.entries(s.shape).map(([k, x]) => (
      <div key={k}>
        {fields(x as z.ZodTypeAny, v[k], (a) => set({ ...v, [k]: a }), k)}
      </div>
    ));
  if (s instanceof z.ZodArray)
    return (
      <article>
        {name}
        {v.map((x: any, i: number) => (
          <div key={i}>
            {fields(
              s.element,
              x,
              (a) => set(v.map((y: any, j: number) => (j === i ? a : y))),
              String(i + 1),
            )}
            <button
              disabled={v.length <= (s._def.minLength?.value ?? 0)}
              onClick={() => set(v.filter((_: any, j: number) => j !== i))}
            >
              删除
            </button>
          </div>
        ))}
        <button
          disabled={v.length >= (s._def.maxLength?.value ?? Infinity)}
          onClick={() => set([...v, initial(s.element)])}
        >
          添加
        </button>
      </article>
    );
  if (s instanceof z.ZodNumber)
    return (
      <label>
        {name}　{v}
        <input
          aria-label={name}
          type={s.minValue != null && s.maxValue != null ? "range" : "number"}
          min={s.minValue ?? undefined}
          max={s.maxValue ?? undefined}
          step={s.isInt ? 1 : 0.01}
          value={v}
          onChange={(e) => set(Number(e.target.value))}
        />
      </label>
    );
  if (s instanceof z.ZodEnum)
    return (
      <label>
        {name}
        <select
          aria-label={name}
          value={v}
          onChange={(e) => set(e.target.value)}
        >
          {s.options.map((x: string) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
    );
  return (
    <label>
      {name}
      <input
        aria-label={name}
        type={
          s instanceof z.ZodString &&
          s._def.checks.some((c) => c.kind === "regex")
            ? "color"
            : "text"
        }
        value={v}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
}
export function ZodPropsInspector({
  timeline: t,
  id,
  edit,
}: {
  timeline: TimelineProject;
  id: string;
  edit: (t: TimelineProject) => void;
}) {
  const s = t.scenes.find((s) => s.id === id);
  if (!s || !("templateId" in s)) return <p>选择动效镜头调整参数</p>;
  return (
    <div className="inspector">
      <h2>镜头参数</h2>
      {(["layout", "props"] as const).map((key) => (
        <article key={key}>
          {fields(
            key === "layout"
              ? CommonTemplateLayoutSchema
              : TemplatePropSchemas[s.templateId],
            s[key],
            (v) =>
              edit({
                ...t,
                scenes: t.scenes.map((x) =>
                  x.id === id
                    ? {
                        ...s,
                        [key]: v,
                        ...(key === "props" &&
                        s.kind === "motion_broll" &&
                        s.templateId === "screenshot_spotlight" &&
                        v.imagePath !== s.props.imagePath
                          ? {
                              imageAsset: v.imagePath
                                ? {
                                    status: "uploaded" as const,
                                    assetPath: v.imagePath,
                                  }
                                : undefined,
                            }
                          : {}),
                      }
                    : x,
                ),
              }),
          )}
        </article>
      ))}
    </div>
  );
}
