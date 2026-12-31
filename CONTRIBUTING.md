# 给镜序贡献模板

分享一张风格卡就能帮别人解决一个镜头问题。比如“怎么让观众看懂另存后原件还在？”可以让两个文件在同一屏上分开，原件一直留在原位。[打开完整示例 JSON](examples/styles/follow-a-file.json)

**公开前先检查。** 你自己的公开分支、提交说明、PR 标题、正文和附件都可能在合并前被看到。不要在这里粘贴内部资料、私人链接、录屏、原片、逐字稿、交接包、账户信息或密钥。

## 让 Agent 帮忙

先把允许分析的参考片交给 Agent。可参考[怎样收藏](docs/style-library.md)。已有个人卡时，直接这样说。

> 帮我把个人库的「卡片名」整理成一张可以公开的镜序风格卡。先用 style-extractor 将这一张导出到仓库外的临时目录，用虚构例子替换人名、部门、项目代号、实际数字和文件名。检查卡名、关键词、每段说明和文件名。运行 node scripts/style-check.mjs 检查准备投稿的 JSON。给我看全文和检查结果，先不上传。

自己设计的画面手法也可以直接从示例 JSON 改起。无需提供第三方视频。只分享你有权公开的文字和设计。

## 一张卡怎么写

| 字段 | 需要写清的内容 |
| --- | --- |
| `id` 和文件名 | 小写英文字母开头，后续可用小写字母、数字、短横线，最长 55 个字符。例为 `follow-a-file.json`，卡内编号不含扩展名 |
| `name`、`use` | 用动作命名，指出哪类口播适合用。请先在共享库查重 |
| `text` | 两三句能直接告诉审片人“准备怎么拍”的话 |
| `tags`、`colors` | 1 到 12 个检索词，可附不超过 6 个六位十六进制参考色 |
| `guide.layout`、`motion`、`rhythm` | 同一个 `guide` 内分别写哪里保持不动、哪些东西动、跟着哪个重音或停顿变化 |
| `guide.adapt`、`guide.avoid` | 换个题材怎么用，哪些情况下会让人误解 |
| `guide.sound` | 可省略。根据参考片整理时，只概括实际核听过的声音关系，别附音频 |

普通方法投稿不带 `source`、`moments`、`origin` 或 `code`。现有的博主和开源示例经过逐条来源复核，若你的材料需要保留署名或出处，请先和维护者商量授权和展示方式，不能去掉必须保留的署名。

## 本地检查

在[完整工作台](README.md#首次安装)根目录，下面这条命令可先检查随附示例。检查器只用 Node.js 22，不联网，也不读取你的个人库。

```sh
node scripts/style-check.mjs examples/styles/follow-a-file.json
```

如已有个人卡，可以按下面的方式导出。把第一行的 `my-card` 改成个人卡编号。也可以让 Agent 完成这些步骤。

```sh
id="my-card"
output_dir="$(mktemp -d)"
node skills/style-extractor/scripts/library.mjs export "$id" "$output_dir"
node scripts/style-check.mjs "$output_dir/$id.json"
```

看完导出文件的**全部文字**，改好后再检查一次。导出会去掉来源和片段，仍会保留正文中的人名和真实业务内容。检查器能发现格式、重名、常见联系方式和凭据等问题，无法判断一个项目名称能否对外公开。同编号的个人卡在你的电脑上有优先权，投稿时以实际导出的 JSON 为准。

## 用 GitHub 网页投稿

1. 登录 GitHub，打开[原仓库](https://github.com/DM-Kevin/video-workbench)，点 **Fork** 建自己的副本。已有副本时先同步主分支。
2. 在自己的副本创建投稿分支，进入 `styles/shared/`，通过 **Add file → Upload files** 只上传核对过的 JSON。确认文件名和内容，提交到自己的投稿分支。
3. 发起 **Pull Request**，目标设为 `DM-Kevin/video-workbench` 的 `main`，来源选你的投稿分支。写一句适用口播、预期效果，以及一个不适用的情形。
4. 在 **Files changed** 确认改动范围。维护者审核合并后，其他伙伴更新项目，在风格库点「刷新」即可使用。[GitHub 的投稿说明](https://docs.github.com/en/pull-requests/how-tos/create-pull-requests/creating-a-pull-request-from-a-fork)

## 用命令行投稿

在**自己 Fork 的克隆目录**里操作。先确认 `git remote -v` 的 origin 指向自己的副本，且当前分支没有其他未提交工作。下面沿用前一节导出时的 `id` 与 `output_dir`，请在同一终端执行。若同名文件已存在，请改名后重新检查。

```sh
git switch -c "style/$id"
cp -n "$output_dir/$id.json" "styles/shared/$id.json"
node scripts/style-check.mjs "styles/shared/$id.json"
git add -- "styles/shared/$id.json"
git diff --cached --name-only
git diff --cached -- "styles/shared/$id.json"
```

确认只有这一张卡、没有隐私信息，再执行下面两行，然后按网页步骤发起 PR。

```sh
git commit -m "共享风格卡 $id"
git push -u origin "style/$id"
```

## 合并后如何维护

- 普通卡只需一个 JSON，无固定镜头、字体、颜色或渲染工具要求。工作台直接读取 `styles/shared/`。可播放的交互示意由维护者另行设计。
- [精选索引](styles/shared/README.md)用于独立导演技能包。普通投稿不需要改它或重新打包，带有 `scripts/public_styles.py` 的独立导演可[按需查询已合并的卡](docs/style-library.md#让独立导演按需查最新公共收藏)。新增精选卡时同步调整 `scripts/pack-director.py` 的 `public_cases`、索引、打包测试和下载包，确认解释文字与公开出处一致。
- 提交技能更新时在干净副本运行[打包和验证命令](docs/advanced.md#把导演技能单独带走)，核对新 ZIP 的内容后再替换对应下载文件。公开下载包只含技能与获准分发的示例。
- 发布前确认自己有权按项目许可分享投稿。原创风格卡、示例文字和文档按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 分享，原创代码按 [MIT](LICENSE) 分享。第三方材料保留原授权，详见 [NOTICE](NOTICE)。
