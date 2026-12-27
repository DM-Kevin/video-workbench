# 镜序 · 本地口播工作台

**[录完口播后怎么剪](docs/after-recording.md)**　·　[独立导演技能 ZIP](downloads/motion-director.zip)　·　[查看导演指南](skills/motion-director/SKILL.md)

用工作台保管素材、预览版本和给出修改意见。新片默认进入「自由创作」。[独立导演技能](skills/motion-director/SKILL.md)可交给任何能读文件的 Agent，也能单独用于已有剪辑项目。工作台内置时间线继续服务需要编辑镜头参数、核验数据及回滚的项目。

## 首次安装

已安装过的 Mac 可以直接双击仓库根目录的 `启动镜序.command`。第一次在新电脑上使用，请先准备以下工具，并用有私有仓库权限的 GitHub 账号克隆到全英文路径。用 Git 克隆可保留技能目录中的相对符号链接。

工作台本机环境使用 Node 22、pnpm 9、FFmpeg 和 ffprobe。跨设备打包另需 Python 3，内置渲染使用本机 Chrome 和中文字体，自动转写使用本机 Whisper CLI（优先 `/opt/homebrew/bin/whisper`，其次从 PATH 查找）。如需指定其他安装位置，在仓库根目录 `.env.local` 中设置 `WHISPER_BIN` 为可执行文件的完整路径后重启。仅使用独立技能设计分镜时无需这些依赖。首次转写会按需下载模型，默认 medium。可用 `WHISPER_MODEL=tiny pnpm dev` 做低资源测试，注意校对识别结果。

```sh
git clone https://github.com/DM-Kevin/video-workbench.git "$HOME/Projects/video-workbench"
cd "$HOME/Projects/video-workbench"
pnpm install --frozen-lockfile
pnpm dev
```

以后只需双击启动或在仓库根目录运行 `pnpm dev`。浏览器打开 Vite 打印的本地地址（通常为 http://localhost:5173）。API 仅监听 127.0.0.1:4310。此服务能读取本地视频，仅在本人电脑使用，勿对外转发端口。

## 自由创作

1. 导入视频后，选择要交给本期导演的图片、录屏、原声等，写下观众和创作需求。新片随简报提供原片。已有锁剪时使用锁剪及其秒级字幕。切回时间线即可选做转写、删留和锁剪。项目根路径保持纯 ASCII，中文文件用浏览器上传，展示名沿用原名。
2. 点「生成创作简报」。同机可复制给能访问素材的当前 Agent。换设备时，可选择「打包给其他设备」，解压后先读 START.md。包里有主干视频、已选素材、可用的转写、修改时指定的成片和技能。请确认素材可以交给接收方。两种操作都只在本机写文件，不会外发、调用模型或直接修改时间线。
3. 由 Agent 决定实现工具和剪法，另存可编辑工程与有声成片。点「导入成片」载入浏览器支持的 MP4，预览保留原有声音、画幅和字幕。按版本切换时尽量停在同一秒。旧版仍可预览与保存。
4. 在要改的地方暂停，需要时「框选批注」，写明要改和保留的内容，点「生成修改任务」。交接记录当前作品、秒数和相对于画面的区域。原生 MP4 无法拆回图层，若要精修图层，请保留对应源工程并让接手者能访问它。导入新版检查效果。

## 把导演技能单独带走

可下载[已打包的独立技能](downloads/motion-director.zip)，或复制整个 `skills/motion-director/` 目录。可复制到目标项目的 `.agents/skills/`，也能直接让 Agent 阅读里面的 `SKILL.md`。工具按需加载。与镜序的交接约定单独保留在 [时间线适配器](skills/workbench-director/SKILL.md)。仓库开发时从根目录执行下面的命令，生成新 ZIP 并检查引用、解压和依赖边界。

```sh
python3 scripts/pack-director.py motion-director.zip
node --test skills/motion-director/tests/cue.test.mjs
python3 -B -m unittest discover -s skills/motion-director/tests
```

仓库仅包含工作流、教学示例与随附音效等资源。每期的 `projects/`、本地配置、交接包与成片留在本机。独立技能包不含用户素材，和「打包给其他设备」生成的单期任务包用途不同。

## 可选的内置时间线

1. 导入视频，粘贴可选的参考稿，开始转写。检查建议删除的静音或重复词，点击切换删留，锁定粗剪。跳过转写会保留整段且没有自动字幕。重新锁定会替换主干媒体并重置后续分镜，每次粗剪保留独立的媒体版本，以便时间线回滚。
2. 生成分镜任务，写明受众与创作意图，复制指令给当前 Agent。审核分镜、事实和配图提示词，按需上传截图或选择背景音乐。确认后再生成配图任务。内置音频为本地合成 CC0 基线，清单见 assets/audio/manifest.json，可用 node assets/audio/generate.mjs 重新生成。
3. 选择镜头，试听前 15 秒或全片，拖动参数或点击轨道定位。框选批注后复制任务指令。修改通过 Zod 后自动保存，历史快照为每次写入前的版本。
4. 执行质检，点击九宫格查看原图，或生成视觉复核任务。检查事实、素材、字幕、首帧和静止区间；速度超限为告警。失败时仍可导出样片。通过后导出完整 MP4，选中模板镜头可导出透明 MOV。文件位于 projects/项目编号/exports。检查实际画面遮挡与原片内容仍需人工复核。

## 结构化任务的兼容入口

`.agents/skills/workbench-director/SKILL.md` 只负责镜序任务的权限与格式。只有选用内置分镜才受模板、字幕边界和现有时间线画幅约束。静音视频插片适合压在口播上的片段，可单镜换源、改入点或叠字。完整带声成片应使用「自由创作」预览。

### 交接和复核

从界面生成分镜任务，或运行 `pnpm workbench task projects/ep01 plan_storyboard`。有字幕时可按任务包的 `commands` 使用下列操作。路径替换为任务包中的实际路径。每个命令都在仓库根目录运行。

```sh
pnpm workbench direct TASK.json BEATS.json
pnpm workbench direct TASK.json BEATS.json --frames
pnpm workbench direct TASK.json BEATS.json --sample
pnpm workbench direct TASK.json BEATS.json --apply
pnpm workbench validate projects/ep01
pnpm workbench qa projects/ep01
```

默认只检查。`--frames` 逐镜检查构图，`--sample` 独立试剪开头。两者均在项目 exports 下新建目录，不改时间线。检查返回的 stale，过期时重建任务。只有确认整片重排时才用 `--apply`，它保存快照并替换镜头、音效和事实清单，保留粗剪、原声、字幕和已有配乐。需要沿用的事实须在新分镜重新登记。正式输出前必须核验。单镜修改请走框选批注及 `pnpm workbench apply PROJECT PATCH.json`。跨 Agent 接手前用 `visual_qa` 查看本版有哪些复核资料。像素变化少只提示回看，读图停留可能合理。

### 独立练习

- [创作简报与节奏拆解](skills/motion-director/references/direction.md) 提供从参考片转化为原创镜头的示例。
- [原理推演与接口测试](examples/director/README.md) 说明单镜头声路和预渲染动效的复用方式。
- 横屏教学对比片可从首页或 `?lesson=1` 进入。`pnpm workbench compare --examples --preview` 生成离线演示。按 `examples/receipts.json` 换题，使用 `pnpm workbench compare CASE.json --frames` 复核，`--render` 导出两条演示视频。此模块专用于文件操作教学模拟，只有提示音，演示时长不能作为效率证明。

可选自动执行器使用根目录 .env.local，复制 .env.example 后自行填写 DIRECTOR_BASE_URL（包含版本前缀）、DIRECTOR_API_KEY、DIRECTOR_MODEL，或开启 AUTO_RUN_CODEX_CLI=true 使用已登录的 codex exec。重启服务并在界面勾选自动执行。HTTP 模式会向配置的服务发送任务资料、逐字稿及相关画面；仅连接可信服务。无配置会退回任务包模式。默认生图由当前 Agent 完成。

## 验收

依次运行 `pnpm test`、`pnpm -r typecheck`、`pnpm build`、`pnpm test:e2e`。测试使用真实 FFmpeg、Remotion 与本机 Chrome。端到端验收用合成音视频和模拟导演补丁，不调用付费模型。测试目录 projects/vw-e2e-* 下保留可检查的原片、九宫格和导出文件；测试和打包缓存会占用磁盘，核对目录后可按需清理。
