# 镜序 · 本地口播工作台

把原片路径告诉 Codex、Antigravity 或其他能读写本机文件的 Agent。它负责剪片，你在浏览器里检查粗剪、15 秒样片和全片，直接在要改的位置写意见。**由你决定何时导出 MP4。**

[下载](#下载) · [首次安装](#首次安装) · [剪第一条口播](#剪第一条口播) · [浏览风格示例](styles/shared/README.md) · [贡献模板](#贡献模板)

![工作台的粗剪审片页面，左侧选版本，中间看片，右侧看样片设想并提意见。画面使用合成测试素材](docs/visual-review.png)

## 下载

| 你想做什么 | 下载哪个 | 拿到后怎么用 |
| --- | --- | --- |
| 从原片剪到成片，边看边改 | [完整工作台 ZIP](https://github.com/DM-Kevin/video-workbench/archive/refs/heads/main.zip) | 含三个技能、工作台和共享库。按下面的步骤安装，长期使用推荐 Git 克隆 |
| 已有剪辑工程，只想让 Agent 学会设计镜头 | [导演技能 ZIP](https://raw.githubusercontent.com/DM-Kevin/video-workbench/main/downloads/motion-director.zip) | 解压后把整个 `motion-director` 文件夹交给 Agent，让它先读 `SKILL.md` |
| 想从喜欢的视频收集手法 | [风格提取技能 ZIP](https://raw.githubusercontent.com/DM-Kevin/video-workbench/main/downloads/style-extractor.zip) | 解压后让 Agent 读 `style-extractor/SKILL.md`。存取卡片用 Node.js 22，辅助取样还需 FFmpeg 和 ffprobe |

下载不需要 GitHub 账号。独立技能包可直接给其他 Agent 阅读。在工作台中分阶段审片请安装完整项目。独立包里没有你的任何项目素材。导演包内置离线精选，想看新案例时可让 Agent [按需查最新公共收藏](docs/style-library.md#让独立导演按需查最新公共收藏)。旧包更新一次即可，日常新增共享卡无需重新安装。

## 首次安装

**想让 Agent 帮忙装**，把下面这段交给能在本机执行命令的 Agent。

> 请从 https://github.com/DM-Kevin/video-workbench 安装镜序。先检查是否已有同一仓库、Node.js 22、pnpm 9、FFmpeg 和 ffprobe。按 README 安装并连接三个技能，保留已有项目和同名技能。启动本机工作台，打开共享风格库，确认能搜到“猫学长”后发我链接。先不用导入视频。

**自己安装**，以下为 macOS 上验证过的步骤。先准备 [Node.js 22](https://nodejs.org/en/download)、[pnpm 9](https://pnpm.io/installation) 和 [FFmpeg](https://ffmpeg.org/download.html)（含 ffprobe）。使用 Git 方式还要安装 Git。内置渲染用本机 Chrome 和中文字体，跨设备打包需 Python 3。请使用全英文项目路径，口播文件名可以用中文。

**1. 获取源码，任选一种。**

- 用 Git，打开终端执行下面三行，之后可直接更新项目。

```sh
mkdir -p "$HOME/Projects"
git clone https://github.com/DM-Kevin/video-workbench.git "$HOME/Projects/video-workbench"
cd "$HOME/Projects/video-workbench"
```

- 用 ZIP，完整解压，把解压出的 `video-workbench-main` 文件夹移到方便长期保留的位置。在终端输入 `cd `，把这个文件夹拖进终端再回车。确认能看到 `package.json` 和 `scripts/`。

**2. 安装并连接技能。** 在刚才的项目目录里执行。

```sh
pnpm install --frozen-lockfile
node scripts/install-review-skills.mjs
```

脚本将 `jingxu-review`（审片）、`motion-director`（导演）和 `style-extractor`（参考片收藏）链接到当前用户的 Codex 和 Antigravity 技能目录。只装了其中一个 Agent 也能用。同名目录冲突时脚本会停止并保留原内容。可先在项目中直接让 Agent 阅读 [审片技能](skills/jingxu-review/SKILL.md) 和 [导演技能](skills/motion-director/SKILL.md)。不要删除安装目录。

**3. 打开工作台。** 新开一个 Agent 会话。Mac 可以双击 `启动镜序.command`，也可以在项目目录执行 `pnpm dev`，保留终端窗口。打开 [本机共享风格库](http://localhost:5173/#shared-styles)，搜“猫学长”，能播放示意就说明工作台已加载示例。手动启动的服务用 Control+C 关闭。

> 浏览器里的 localhost 只指向你自己的电脑。首次转写会下载并校验约 38 MB 的 TinyASR 运行文件和模型。工作台的默认转写在本机完成，无需配置项目 API 密钥。剪片还需要你自己的 Agent 具备文件、音视频处理与命令执行能力。

## 剪第一条口播

把原片拖进 Agent 对话，或者替换下方路径。有逐字稿、演示录屏或必须保留的段落，可以一起告诉它。

> 我的口播在「/替换成原片路径/第一期.mov」。请用 jingxu-review 和 motion-director 剪辑。先去掉口误、重录和多余停顿，保留自然换气。交粗剪时先说清样片准备怎么设计画面和声音，再给我审片链接。每一步等我通过，最后由我决定导出。

| 什么时候 | 看什么 | 下一步 |
| --- | --- | --- |
| 粗剪和样片构想 | 删留是否准确、接句是否自然、视觉方向是否合适 | 只换风格可选「只改方案，保留粗剪」。都满意后通过，制作 15 秒样片 |
| 样片 | 字幕、动效与口播重音是否对齐，配乐有没有盖住人声 | 看完「本版体检」再决定是否制作全片 |
| 全片 | 从头听看，核对表述、画面和片尾 | 有意见退回修改，满意后点「终审通过」 |
| 已终审 | 确认要交付的版本 | 点「确认导出 MP4」，在项目的 `exports/` 里取文件 |

**预览和复盘**　粗剪方案可以带关键图，样片可以同时看封面和独立片头。它们都在同一轮审，不用再点一次通过。终审后可展开本期返修回顾。新片只提示多期重复提到的主题，供 Agent 自查，风格由这期内容决定。

**返修**时暂停视频，框选画面或直接写意见，点「保存批注」。全部标完后点「退回修改」。保存批注本身不会触发返修。Agent 等待超时就回对话说“继续”。换 Agent 时可用「复制接续指令」。[看完整图文操作](docs/after-recording.md)

**指出要改的地方**　点时间、框选、选区间或选中可用对象后写一句话。由 Agent 负责返修。全片里也可直接微调独立文字、画面和声音，普通 MP4 可调音量、裁首尾。生成新稿后能对照旧版，确认后按原流程导出。详见[微调与返修](docs/after-recording.md#只想改一点时)。

## 收藏喜欢的剪法

把能公开访问的抖音、小红书、YouTube、B 站作品或有权使用的本地片段交给 Agent。

> 把这条收进我的风格库。重点看说到哪个词才动、什么时候停下来给人读、声音怎样配合。下次讲软件操作时借用这个节奏，画面根据我的内容重新设计。

个人收藏默认在 `~/.jingxu/styles/`。只获取到标题或封面时，链接先进入待看片。导演可以只借一段节奏、组合几种手法，也可以完全原创。[收片与复用说明](docs/style-library.md)

- [共享库](styles/shared/README.md) 有浙大猫学长、小普老师的两张看片卡，以及八个从 Remotion、Vibe Motion 开源实现拆解的案例。工作台里的动态示意为原创无声演示。
- [基础方向](skills/motion-director/references/styles.json) 包含界面聚光、纸上推演等六种思路。
- [本机风格库](http://localhost:5173/#styles) 可按名称或问题检索，也能在审片时把喜欢的方向写入意见草稿。

## 贡献模板

这里的一张模板是一种可以换题材使用的剪法。比如“同一份文件另存后，原件和副本怎样同时给观众看清”。无需上传原视频，也不要求写动画代码。

1. 让 Agent 从个人库导出一张分享版，或从[示例 JSON](examples/styles/follow-a-file.json)改起。每张卡单独保存，文件名用 `卡片编号.json`。
2. **首次上传前**把人名、内部项目和业务数字换成虚构例子。运行 `node scripts/style-check.mjs 卡片路径`，再人工读完全文。公开分支和 PR 在合并前就可能被看到。
3. 登录 GitHub，Fork 本仓库。把检查后的 JSON 放进自己副本的 `styles/shared/`，向本仓库 `main` 发起 Pull Request，写明适用情境和不适用条件。只提交选好的卡片。
4. 合并后更新项目，在工作台的共享库点「刷新」。新卡会以文字方法出现。可播放示意和独立 ZIP 中的精选案例由维护者另外更新。

[查看投稿步骤，含给 Agent 的指令、网页上传及命令行方法](CONTRIBUTING.md)

## 更新与排错

- **用 Git 安装的伙伴**在项目目录执行 `git pull --ff-only` 和 `pnpm install --frozen-lockfile`，然后重启工作台。若提示本地改动冲突，先备份自己的修改。
- **用 ZIP 安装的伙伴**先备份 `projects/`、`.env.local` 及外部可编辑工程，下载新包后在原安装位置更新代码并重装依赖。保留个人数据，别把它们上传到仓库。
- **网页打不开**时先检查工作台是否启动，端口 5173 和 4310 是否被旧服务占用。**转写遇到问题**时可检查首次下载或改用本机 Whisper，见[进阶说明](docs/advanced.md)。
- [手动导入与跨设备交接](docs/manual-workflow.md) · [命令行、可选执行器和开发验证](docs/advanced.md)

## 隐私和授权

- 本地服务可访问你指定的文件，请勿暴露到公网。项目、逐字稿、批注、成片和个人收藏不随代码分发。单期交接 ZIP 可能含原片，不能当成安装包分享。
- 使用外部 Agent 及可选 HTTP 模型服务时，先确认素材允许交给该服务。启用 HTTP 自动执行后，任务、逐字稿或相关画面可能发往配置的服务。
- 原创代码采用 [MIT](LICENSE)，原创文档、技能说明和风格卡采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。随附自制合成音频标注为 CC0。第三方材料按各自许可使用，详见 [NOTICE](NOTICE)。团队采用 Remotion 前，请按组织情况核对 [Remotion 许可](https://www.remotion.dev/docs/license)。
