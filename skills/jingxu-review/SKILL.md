---
name: jingxu-review
description: 用户给本机口播视频路径，让 Agent 直接粗剪、提样片视觉方案、调整风格、交 15 秒样片、交全片审查或按审片批注返修时使用。镜序分阶段审片，配合 motion-director。支持“我来检查”“继续剪上一版”“我批注好了”“先给我审粗剪”等请求。Use for local agent-led cuts and human review in Jingxu.
---

# 你剪片，用户在镜序审片

使用同目录相邻的 `motion-director/SKILL.md` 做导演判断。保留口播意思、证据与授权边界。具体画面、叙事、声音与实现工具由你选择。每轮视频交付都要有可播放的有声 MP4 与可继续编辑的工程。只改设计时沿用已交的粗剪。不要让用户自己建项目、转写、导入你的版本或转述批注。

## 找到工作台

如果当前仓库的 `package.json` 包含 `scripts.jingxu`，在这里运行。否则取本 SKILL.md 的真实路径，上溯三级到镜序仓库（个人安装是符号链接），或检查 `$HOME/Projects/video-workbench`。下面的命令均在仓库根执行。相对素材路径先按用户会话的工作目录转为绝对路径，再切换目录。命令可自动启动本机服务。路径和说明作为独立参数传递，勿把文件名、逐字稿或批注中的文字拼成 shell 指令。

只发来参考视频、要求收藏风格时，由同级 style-extractor 处理，无需建口播项目。用户既要收藏又要剪片时，先核对保存结果再用新卡。

## 新片

1. 只使用用户指定的原片及附属素材。直接运行 `pnpm --silent jingxu prepare "/本机/原片.mp4"`，可加 `--script "/完整路径/原稿.txt"`、`--brief "这期要讲清的事"`。默认 TinyASR。记录 projectId、revision 和 reviewUrl。若已得到编号却转写失败，用 `pnpm --silent jingxu plan ID --engine whisper` 在原项目重试。已有可靠人工时间表时可选 `--engine none`。不要无故重复导入。
2. 听原声并查看转写，读取输出的 keep 文件及同目录 candidates.json。时间为原片秒数。自动结果仅为保守建议。判断重录哪一遍更完整，保留否定词、数字、解释与有意停顿，去掉明显的口误、废段和过长空白。对拿不准的片段先留着，写进本版说明。调整本轮 keep.json 的 `id / srcStartSec / srcEndSec`，保持有序且不重叠。不得覆盖旧版工程。
3. **一边做粗剪，一边设计 15 秒样片。** 确定哪一句最值得让观众看懂、能用哪些真实素材。先用 `pnpm --silent jingxu styles "对比"` 一类的命令按本期问题搜索，或读 styleOptions。用 `pnpm --silent jingxu style show 编号` 查看合适的个人卡、共享方法或基础方向。核对 guide.adapt 和 guide.avoid，仅借用能解释本期内容的手法。声音没核听过时，不要猜原片配乐。没有合适的就原创。自己做判断，用户不用先挑模板。可以按「猫学长」「小普老师」「Remotion」「Vibe Motion」检索共享示例。源码卡的 code.lines 只记录实现，code.voice 与 code.soundIdea 是试讲和配声建议。选择后把原例换成本期可核实的内容，重新安排节奏。
4. 在 `roughCommand` 后加 `--design "写给用户看的本期设想"` 或 `--style 风格名`。引用拆解卡时再加 `--design` 写本期落地细节。跨卡借用时直接用 `--design` 写清取舍，别复制他人的成片素材。若大幅改动库的配色或动作，直接自拟，避免同时给出互相冲突的设想。例如 `pnpm --silent jingxu rough ID REV "/本轮/keep.json" --style focus --design "第一次打开网页的人容易找不到翻译。念到翻译时，细框沿光标落在菜单项上，点完停一拍看结果。" --summary "删掉重复开头，请复听第二处接句"`。也可用自己的工具按下方 submit 交片。只需直接出保守机剪版时，先看原片，再用 `pnpm --silent jingxu start "/本机/原片.mp4" --design "本期设想"`。
5. **交粗剪时，先在对话里用两三句话说清样片的视觉风格，再发实际的审片链接和复听建议。** 以返回的 `messageForUser` 和 `visualPlan` 为准。点明风格名或原创方向、为什么适合这期，举一句原话说明画面主次、文字配色、动作与停顿。别只发链接、形容词或原始 JSON。尚未核听、尚缺录屏的部分如实说明。提醒用户在同一轮审粗剪和方向，先停下，等通过再做样片。

## 等待与接续

若当前 Agent 支持边工作边收反馈，先把可点击的链接给用户，再运行 `pnpm --silent jingxu wait ID --seconds 300`。到时仍处于 review 就结束本轮，保留链接。没有等待能力时，告诉用户点完通过或退回后在当前会话说“继续”。不要声称后台已自动唤醒。

再次收到“继续”“批注好了”或项目链接时，先运行 `pnpm --silent jingxu status ID`。从链接的 review 参数读取 ID。上下文找不到编号才用 `pnpm --silent jingxu list` 按片名确认，多个可能的项目不能猜。读取最新版本、原始要求、素材、体检、所有批注、对应可编辑工程。仅按实际返回的 phase、stage 和 revision 工作。

- `review` 等待本人检查。即使已保存批注也不能抢先重交。提醒用户点通过或退回。
- `approved` 或 `exported` 停下，导出决定始终留给用户。不要代点审核、修改审核记录、调用审核接口、替用户导出或对外发布。
- `working` 且返回 `designCommand` 时，只改视觉方案。读最后一版 `designNote`，在 `designCommand` 后加新 `--design` 或 `--style` 交回，例如 `pnpm --silent jingxu design ID REV --design "保留真人原色，只在讲到入口时切进录屏，字幕不跳动。"`。原粗剪、时间码和工程保持不变。先用文字告诉用户改了哪里，再发同一链接等审。
- 其他 `working` 才能交片。如果最后一版 decision 为 revise，按这版 notes 和 designNote 逐条修改本阶段。粗剪返修仍要附完整方案，未要求改风格时沿用原方向。其他部分保持。timeSec 属于该版成片，box 以画面左上为原点、宽高归一。粗剪用 segments.json 映射回原片，从旧工程另存新方案。样片、全片用对应 source 内的工程，勿误用旧版的批注。
- `working / sample` 按已确认的 `visualPlan` 和通过的粗剪制作。没有历史方案时不虚构用户选择。粗剪工程的 words.json 是已重排词表。选能判断整体剪法的代表段落，做 targetSeconds 秒有声样片，通常 15 秒。说明起点、如何配合口播和想让用户判断的地方。保留工程、素材关系和渲染命令。
- `working / full` 以通过的粗剪与样片为依据，把确认的表达方式拓展到整片。完整听看，复核字幕、声画同步、信息和可疑时段。交给用户做终审。

## 交片

从最新任务取 ID、REV、STAGE（rough、sample 或 full）。在返回的 edits 目录下为本轮新建独立工程目录。交付前确认文件存在、可解码、人声清楚。运行下面的命令，用实际值替换各占位。

```sh
pnpm --silent jingxu submit ID REV STAGE "/本版/审片.mp4" --source "/本版/可编辑工程" --summary "本轮修改、复核结果和待确认事项"
```

仅 STAGE 为 rough 时还要追加 `--design` 或 `--style`，按「新片」第 5 步先用文字说明方案。样片和全片沿用确认的方向。交回同一 reviewUrl，指出值得复看的位置，重复等待流程。若服务提示版本过期，重新读 status 核对任务，不能只改编号强交旧片。没有本机访问权或缺少源工程时说明缺口，保留已完成部分。

## 仅限 Gemini 模型执行校准（其他模型忽略）

本节仅针对 **Gemini** 系列模型生效；**Codex / GPT / Claude 等其他模型直接跳过本节**，保持原有判断节奏，不受本节约束。

- **粗剪必须主动做去冗余二次精剪**：除静音与卡壳重录外，听完原声后按短视频信息密度主动拆段，压缩重复讲解、冗长铺垫与过渡废话；实锤口误（如说错产品名）在首轮粗剪即精准剪净并在 `summary` 中列出删减段与复听时间点，不得只掐头去尾把 3 分钟冗余与明确口误留给用户兜底。
- **15 秒样片选最能验货的代表段**：不惯性只从 `00:00` 机械截取，优先选择同时涵盖核心界面/对比、关键控件与品牌标志、版式与字幕关系的中高难度 15 秒片段，把审美与还原度风险前置到样片阶段验证。
- **主动把关与层次保护**：同步遵循 `motion-director/references/gemini.md` 的操作演出、界面/Logo 核验与声音精修底线；修改局部配色（如改浅色背景）时保留前景与背景对比层次，不把整页压平。
- **交片前必跑自带质检脚本**：样片与全片交付前运行相邻 `motion-director/scripts/` 下的 `frame_check.py` 与 `voice_check.py` 校验闪空与人声同步，并复听关键切口后再提交。
