# 进阶用法与开发验证

回到[首次安装](../README.md#首次安装) · [录完口播怎么剪](after-recording.md) · [贡献模板](../CONTRIBUTING.md)

新转写默认使用 [TinyASR 简体中文](https://github.com/dkaraush/tinyasr/tree/8bdecc4d2bdd3eb53f3c7961372f8b102ea86dd0)。首次使用通过系统 curl 从 GitHub 下载并校验约 38 MB 的运行文件和模型，缓存在 `~/.cache/jingxu/tinyasr/版本号`，可用 `TINYASR_CACHE` 指定缓存目录。音频和原稿在本地处理。现有逐字稿仍可使用，重新转写成功后旧词表备份在项目的 `transcripts/` 目录。

如需使用 Whisper，在逐字稿页选择它。默认调用本机 Whisper CLI（优先 `/opt/homebrew/bin/whisper`，其次从 PATH 查找）。可在仓库根目录 `.env.local` 中设置 `WHISPER_BIN` 指向可执行文件，或用 `WHISPER_MODEL` 更改 Whisper 的模型（默认 medium），修改后重启。

## Agent 如何交片

同机运行时，命令会自动启动工作台并返回本期链接。也可手动双击 `启动镜序.command`，或在根目录运行 `pnpm dev`。默认页面为 http://localhost:5173 ，接口仅监听 127.0.0.1:4310。本地服务能读取指定文件，请勿转发到公网。

- **拿到路径**　`pnpm --silent jingxu prepare "原片.mov"` 创建项目、转写并输出可编辑的保留区间。导演核准删留后在 roughCommand 后加视觉方案交回粗剪。原片可含中文名，仓库自身路径仍需纯 ASCII。
- **说清样片风格**　`pnpm --silent jingxu styles` 可查个人卡、共享方法和[基础方向](../skills/motion-director/references/styles.json)。交粗剪时用 `--design "本期原创设想"` 或 `--style 界面聚光`，两者可并用。用 messageForUser 先向用户说明这期的构想，再发链接。只需保守机剪且已确定方向时，可用 `pnpm --silent jingxu start "原片.mov" --style 真人留白`。
- **只改方案**　status 返回 designCommand 时，按最后一版 designNote 重新提案。执行 `pnpm --silent jingxu design ID REV --design "调整后的完整方案"` 即可保留原视频和时间码。若同时有剪辑意见，则交下一版视频和方案。
- **可选预览**　粗剪、只改方案或样片都可随同一条命令追加 `--frame "布局.png" --frame "结果.jpg" --cover "封面.png"`。关键帧按参数顺序展示，最多六张。支持 PNG、JPEG、WebP，送审缩略副本转 JPEG。样片可再加 `--opening "片头.mp4"`，使用浏览器能播的 H.264 MP4。附件与当稿绑定，重交时重新列出仍要展示的文件。片头可以无声，不占用 15 秒代表段。附件不会自动拼接进全片，也不会作为独立成品导出。
- **复盘**　`pnpm --silent jingxu recap ID` 从当期记录配对正式退回意见与紧接着的方案或版本说明，不修改项目。新片的 `prepare` 会自动返回 `recurringChecks`，只列其他至少两期已终审或已导出的项目共同提及的主题与期数，按关键词概括，一期内去重。不会跨期传递原话、路径或媒体。无需为此写复盘、提交偏好或调整审批。
- **跟进审片**　`pnpm --silent jingxu wait ID --seconds 300` 等待工作台的决定。等待已结束，下一轮会话用 `pnpm --silent jingxu status ID` 恢复。只在 working 状态制作本轮。仅保存批注时不能抢先动工。
- **提交视频**　按 status 给出的阶段与修订号执行 `pnpm --silent jingxu submit ID REV STAGE "审片.mp4" --source "对应工程" --summary "本次改动"`。仅 rough 阶段需追加上述视觉方案参数。样片和全片按已通过的 visualPlan 制作。可以用任意剪辑工具制作有声 MP4。版本体检使用本次实际视频，检查视频时长、可听音轨、峰值、静音和黑场。样片目标为通过的粗剪长度与 15 秒之间的较小值。
- **定稿**　审核记录写在 `projects/ID/review.json`，版本、可编辑工程和导出文件分别位于 `reviews/`、`edits/` 和 `exports/`。外部工程按提交路径另行保留。各阶段都要等用户决定，没有启动的 Agent 无法被网页自动唤醒。

完整操作和异常处理见 [jingxu-review](../skills/jingxu-review/SKILL.md)。以下命令在仓库根目录执行。兼容功能可用于手动导入和历史项目。

## 可选的对象交接

- `pnpm --silent jingxu preview ID REV 片段.mp4 --summary "进展"` 在制作中发布有声片段。会覆盖上次进度，不会推进审片。不能在仅改视觉方案时发布。
- 在样片或全片 submit 命令后加 `--layers 对象.json`。具体字段、底片和局部替换示例见[对象清单](../skills/motion-director/references/layers.md)。清单为数组，编号使用中文、英文、数字、下划线或短横线，最多 64 个字符。最多 1500 个对象，其中快捷合成不超过 64 层。更多或复杂图层继续使用源工程。文本层需 Python 3、Pillow 及中文字体。macOS 使用系统黑体，Linux 使用 Noto Sans CJK。图片、声音和定位标记不依赖 Pillow。独立的混音工具仍需 NumPy。
- `pnpm --silent jingxu assets ID [关键词]` 查询本期素材、关联对象、台词和时间。退回后 status 会为前 12 个批注尝试生成 JPEG 定位图，其余意见照常保留。定位图只在本机项目中使用。
- 全片人工微调仅在当前待审且没有待处理意见时开放。每次生成独立新稿，恢复旧稿也会追加版本。重新提交同阶段时按稳定对象编号重放人工改动。若新意见明确要求放弃某个对象的修改，先把仍要保留的字段写回底稿，只变一个字段时用 `--release title.text`，要更换整个对象再用 `--release 编号`，多个编号用英文逗号分隔。整片音量与首尾对应 `'$film'`。放行终审后不再重渲染。
- 制作预览、定位帧、分层副本与送审版本都在本期 reviews 目录，导出仍以最终审核文件的摘要为准。无需安装 OpenFilm 或加载外部网页和脚本。

## 手动导入与自由创作

1. 导入视频后，选择要交给本期导演的图片、录屏、原声等，写下观众和创作需求。新片随简报提供原片。已有锁剪时使用锁剪及其秒级字幕。切回时间线即可选做转写、删留和锁剪。项目根路径保持纯 ASCII，中文文件用浏览器上传，展示名沿用原名。
2. 点「生成创作简报」。同机可复制给能访问素材的当前 Agent。换设备时，可选择「打包给其他设备」，解压后先读 START.md。包里有主干视频、已选素材、可用的转写、修改时指定的成片和技能。请确认素材可以交给接收方。两种操作都只在本机写文件，不会外发、调用模型或直接修改时间线。
3. 由 Agent 决定实现工具和剪法，另存可编辑工程与有声成片。点「导入成片」载入浏览器支持的 MP4，预览保留原有声音、画幅和字幕。按版本切换时尽量停在同一秒。旧版仍可预览与保存。
4. 在要改的地方暂停，需要时「框选批注」，写明要改和保留的内容，点「生成修改任务」。交接记录当前作品、秒数和相对于画面的区域。原生 MP4 无法拆回图层，若要精修图层，请保留对应源工程并让接手者能访问它。导入新版检查效果。

## 把导演技能单独带走

[独立技能 ZIP](../downloads/motion-director.zip) 包含十张离线精选和[公共收藏查询脚本](style-library.md#让独立导演按需查最新公共收藏)。新增普通公共卡无须重新打包。也可只复制 `skills/motion-director/` 目录使用基础方向，需要公开示例时可选读项目里的 `styles/shared/README.md`。可复制到目标项目的 `.agents/skills/`，也能直接让 Agent 阅读里面的 `SKILL.md`。工具按需加载。与镜序的交接约定单独保留在 [时间线适配器](../skills/workbench-director/SKILL.md)。仓库开发时从根目录执行下面的命令，生成新 ZIP 并检查引用、解压和依赖边界。

```sh
python3 scripts/pack-director.py motion-director.zip
python3 scripts/pack-style-extractor.py style-extractor.zip
node --test skills/motion-director/tests/cue.test.mjs
python3 -B -m unittest discover -s skills/motion-director/tests
```

仓库仅包含工作流、教学示例与随附音效等资源。每期的 `projects/`、本地配置、交接包与成片留在本机。独立技能包不含用户素材，和「打包给其他设备」生成的单期任务包用途不同。

## 可选的内置时间线

1. 导入视频，粘贴可选的参考稿，开始转写。可一键勾选建议删除的静音或重复词，点词定位并切换删留。拖动原片波形、点段落时间或待删片段只定位。确认后锁定粗剪。跳过转写会保留整段且没有自动字幕。重新锁定会替换主干媒体并重置后续分镜，每次粗剪保留独立的媒体版本，以便时间线回滚。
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

- [创作简报与节奏拆解](../skills/motion-director/references/direction.md) 提供从参考片转化为原创镜头的示例。
- [原理推演与接口测试](../examples/director/README.md) 说明单镜头声路和预渲染动效的复用方式。
- 横屏教学对比片可从首页或 `?lesson=1` 进入。`pnpm workbench compare --examples --preview` 生成离线演示。按 `examples/receipts.json` 换题，使用 `pnpm workbench compare CASE.json --frames` 复核，`--render` 导出两条演示视频。此模块专用于文件操作教学模拟，只有提示音，演示时长不能作为效率证明。

可选自动执行器使用根目录 .env.local，复制 .env.example 后自行填写 DIRECTOR_BASE_URL（包含版本前缀）、DIRECTOR_API_KEY、DIRECTOR_MODEL，或开启 AUTO_RUN_CODEX_CLI=true 使用已登录的 codex exec。重启服务并在界面勾选自动执行。HTTP 模式会向配置的服务发送任务资料、逐字稿及相关画面。仅连接可信服务。无配置会退回任务包模式。默认生图由当前 Agent 完成。

## 验收

依次运行 `pnpm test`、`pnpm -r typecheck`、`pnpm build`、`pnpm test:e2e`。测试使用真实 FFmpeg、Remotion 与本机 Chrome。端到端验收用合成音视频和模拟导演补丁，不调用付费模型。测试目录 projects/vw-e2e-* 下保留可检查的原片、九宫格和导出文件；测试和打包缓存会占用磁盘，核对目录后可按需清理。
