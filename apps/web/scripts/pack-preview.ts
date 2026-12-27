import { build } from "vite";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Lesson } from "@workbench/schema";

// 复用工作台播放器打包成可单独发送的课件。JSON 放在非执行节点中，转义左尖括号，
// 避免案例中的示例文本被浏览器解释为 script 结束标签。绝不加入用户原始文件或本地路径。
export async function packPreview(examples: Lesson[], path: string) {
  const root = resolve(import.meta.dirname, "..");
  const result = await build({
    configFile: false,
    root,
    publicDir: false,
    logLevel: "error",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    resolve: { dedupe: ["react", "react-dom", "remotion", "zod"] },
    build: {
      write: false,
      lib: {
        entry: root + "/src/course/standalone.tsx",
        formats: ["iife"],
        name: "LessonPreview",
      },
      rollupOptions: { output: { inlineDynamicImports: true } },
    },
  });
  const artifacts = (Array.isArray(result) ? result : [result]).flatMap((r) =>
    "output" in r ? r.output : [],
  );
  const [js] = artifacts;
  if (artifacts.length !== 1 || js.type !== "chunk")
    throw Error("出现外部依赖，无法生成单文件预览");
  const json = JSON.stringify(examples).replaceAll("<", "\\u003c");
  const script = js.code.replace(/<\/script/gi, "<\\/script");
  const html =
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><link rel="icon" href="data:,"><meta name="viewport" content="width=device-width,initial-scale=1"><title>镜序 · 课堂演示</title><body><div id="root"></div><script id="lesson-data" type="application/json">' +
    json +
    "</script><script>" +
    script +
    "</script></body></html>";
  writeFileSync(path, html, { flag: "wx" });
}
