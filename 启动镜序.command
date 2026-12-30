#!/bin/zsh
set -eu

# 双击 .command 时启动目录可能是用户主目录。始终以脚本的真实位置为准，避免启动另一份工程。
cd "${0:A:h}"
# Finder 启动的终端有时没有加载 Homebrew 和 nvm。只补充常用目录，优先使用已经配好的工具。
path+=(/opt/homebrew/bin /usr/local/bin "$HOME"/.nvm/versions/node/v22.*/bin(N/On))
for tool in node pnpm ffmpeg ffprobe; do
  if ! command -v "$tool" >/dev/null; then
    print -u2 "找不到 $tool，请先按 README.md 的「首次安装」准备环境。"
    exit 1
  fi
done
if [[ ! -x apps/web/node_modules/.bin/vite || ! -x node_modules/.bin/tsx ]]; then
  print -u2 "请先在 $PWD 执行 pnpm install --frozen-lockfile，然后再双击。"
  exit 1
fi

# 后端端口固定，若 Vite 换到另一端口又连上旧服务，会让用户误以为正在操作新工程。
url=http://localhost:5173
if /usr/sbin/lsof -nP -iTCP:4310 -iTCP:5173 -sTCP:LISTEN >/dev/null 2>&1; then
  # Agent 可能已经在后台启动了当前项目。先核对服务实例，再复用，不去关闭别人的进程。
  if node --input-type=module -e '
    import {realpathSync} from "node:fs";
    const r=await fetch("http://localhost:5173/api/jingxu",{signal:AbortSignal.timeout(3000),redirect:"error"});
    const data=await r.json();
    if(!r.ok || data.protocol!==1 || data.visualPlans!==true || data.styleCards!==true || data.reviewPreviews!==true || data.filmLayers!==true || data.root!==realpathSync("projects"))process.exit(1);
  ' 2>/dev/null; then
    print "镜序已在运行 $url"
    if [[ "${WORKBENCH_NO_OPEN:-0}" != 1 ]]; then /usr/bin/open "$url"; fi
    exit 0
  fi
  print -u2 "端口 4310 或 5173 已占用。请检查占用端口的程序。若是旧版镜序，请关闭旧服务并重新启动。"
  exit 1
fi
print "镜序启动后请保留这个窗口。浏览器地址为 $url ，使用完按 Control+C 停止。"
# 等到页面和项目接口都已就绪再启动浏览器。无图形环境也可仅启动服务，手动访问上方地址。
if [[ "${WORKBENCH_NO_OPEN:-0}" != 1 ]]; then
  (
    for attempt in {1..60}; do
      if /usr/bin/curl --noproxy '*' -fs --max-time 2 "$url/" | /usr/bin/grep -Fq '<title>镜序' &&
        /usr/bin/curl --noproxy '*' -fs --max-time 2 "$url/api/projects" -o /dev/null; then
        /usr/bin/open "$url" || print "请手动打开 $url"
        exit 0
      fi
      sleep 0.5
    done
    print "页面尚未就绪，请检查终端中的启动信息。"
  ) &
fi
exec pnpm dev
