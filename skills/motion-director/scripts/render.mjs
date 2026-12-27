#!/usr/bin/env node
// 可选的独立单合成入口。只处理调用者信任的本地项目，既不负责安装，也不定义画面、字幕和声音。
import { createRequire } from "node:module";
import {
  existsSync,
  readFileSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
  mkdirSync,
  copyFileSync,
  constants,
  lstatSync,
} from "node:fs";
import { resolve, join, dirname, basename } from "node:path";
import { tmpdir } from "node:os";

const help =
  "node render.mjs <项目> --check | <项目> <新文件.mp4> [--mute] [--test] | <项目> <新文件.png> --still 帧号";
function canvas(dir) {
  const { width, height, durationInFrames, fps } = JSON.parse(
    readFileSync(join(dir, "meta.json"), "utf8"),
  );
  if (
    ![width, height, durationInFrames].every(
      (n) => Number.isSafeInteger(n) && n > 0,
    ) ||
    !Number.isFinite(fps) ||
    fps <= 0
  )
    throw Error("请检查 meta.json 中的画幅、帧率和总帧数");
  if (!lstatSync(join(dir, "Film.tsx")).isFile())
    throw Error("请准备本地 Film.tsx");
  return { width, height, durationInFrames, fps };
}

async function main([folder, output, ...flags]) {
  if (!folder || !output) throw Error(help);
  const dir = resolve(folder),
    check = output === "--check",
    still = flags[0] === "--still";
  if (
    (check && flags.length) ||
    (still &&
      (flags.length !== 2 ||
        !/^\d+$/.test(flags[1]) ||
        !/\.png$/i.test(output))) ||
    (!check &&
      !still &&
      (!/\.mp4$/i.test(output) ||
        flags.some((x) => !["--mute", "--test"].includes(x))))
  )
    throw Error(help);
  const meta = canvas(dir),
    dest = resolve(output);
  if (still && Number(flags[1]) >= meta.durationInFrames)
    throw Error("帧号超出范围，第一帧为 0");
  if (!check && existsSync(dest)) throw Error("文件已存在，请指定新版本");
  if (!check && !still && (meta.width % 2 || meta.height % 2))
    throw Error("H.264 输出需要偶数宽高");
  // 从本片项目解析依赖。不会向用户的全局目录写入依赖，也不要求把项目复制到技能目录。
  const local = createRequire(join(dir, "package.json"));
  const deps = [
    "react",
    "react-dom",
    "remotion",
    "@remotion/bundler",
    "@remotion/renderer",
  ];
  for (const name of deps) {
    try {
      local.resolve(name);
    } catch {
      throw Error("项目缺少 " + name + "，请查阅 references/render.md");
    }
  }
  if (check) {
    console.log(
      JSON.stringify({ entry: "Film.tsx", ...meta, dependencies: deps }),
    );
    return;
  }
  const { bundle } = local("@remotion/bundler");
  const { renderMedia, renderStill, selectComposition } =
    local("@remotion/renderer");
  const temp = mkdtempSync(join(tmpdir(), "motion-render-"));
  try {
    const entryPoint = join(temp, "index.tsx");
    // 只向动态入口写入已检查的数值和 JSON 编码路径，不把说明文字拼成可执行代码。
    writeFileSync(
      entryPoint,
      [
        'import React from "react";',
        'import {registerRoot,Composition} from "remotion";',
        "import Film from " + JSON.stringify(join(dir, "Film.tsx")) + ";",
        "const meta = " + JSON.stringify(meta) + ";",
        'registerRoot(()=> <Composition id="Film" component={Film} {...meta}/>);',
      ].join("\n"),
    );
    const publicDir = join(dir, "public");
    const serveUrl = await bundle({
      entryPoint,
      rootDir: dir,
      publicDir: existsSync(publicDir) ? publicDir : null,
      outDir: join(temp, "bundle"),
      enableCaching: false,
      // 临时入口与项目可能不在同一棵目录树，二者必须解析到同一份 React。
      webpackOverride(config) {
        const prev = config.resolve ?? {};
        return {
          ...config,
          resolve: {
            ...prev,
            modules: [
              join(dir, "node_modules"),
              ...(prev.modules ?? ["node_modules"]),
            ],
          },
        };
      },
    });
    const env = { serveUrl },
      composition = await selectComposition({ ...env, id: "Film" });
    const common = { ...env, composition, overwrite: false };
    // 使用临时成片，成功后独占创建目标。失败不冒充交付，亦不会在并发时覆盖另一版。
    const result = join(temp, still ? "still.png" : "film.mp4");
    if (still)
      await renderStill({
        ...common,
        frame: Number(flags[1]),
        output: result,
        imageFormat: "png",
      });
    else
      await renderMedia({
        ...common,
        outputLocation: result,
        codec: "h264",
        pixelFormat: "yuv420p",
        muted: flags.includes("--mute"),
        ...(flags.includes("--test") ? { isProduction: false } : {}),
      });
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(result, dest, constants.COPYFILE_EXCL);
    console.log(
      JSON.stringify({ output: dest, entry: basename(folder), ...meta }),
    );
  } finally {
    // 回收本进程刚创建的入口、缓存和中间文件，不碰项目、原素材和旧版本。
    rmSync(temp, { recursive: true, force: true });
  }
}
main(process.argv.slice(2)).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
