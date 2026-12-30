# 按口播要解决的问题找示例

先从这句话里找出观众需要看清的关系。挑一个手法，说明哪句话触发变化、哪些东西要留在同一位置、什么时候让人读完。再针对这期的素材重新构图和定时。可以混用、改造，也可以全部舍弃。

## 两条博主参考

| 口播在解释什么 | 借鉴方法 | 看片笔记出处 |
| --- | --- | --- |
| 误差缩小要付出什么代价 | [从差距看到代价](gap-to-cost.json) · 固定基准，先看间隙，再数步数 | [浙大猫学长 · 流匹配](https://www.douyin.com/video/7696854989146164543) 01:05–01:11、01:16–01:23 |
| 这个例子在全片中占多少 | [让例子退回全貌](example-to-whole.json) · 同一个片段缩到总时间线里 | [小普老师 · AI 写代码做动画](https://www.douyin.com/video/7713169611063069993) 00:13.8–00:21.9 内的三处片段 |

只在 `moments` 所列时段有历史声画笔记。这些记录只说明对应片段，不能概括创作者的全部作品。

## 八个开源案例

本批选择 2026-12-30（UTC）在 GitHub 有至少 1,000 颗星、明确开源许可和可定位实现的仓库。星数按仓库统计，用于初筛。点案例名读卡，点源码文件查看固定提交的对应行。配色、试讲和配声建议均为本库的新设计。

### Remotion

| 说到哪句 | 手法 | 仓库与本次星数 | 源码与许可 |
| --- | --- | --- | --- |
| 输入“周报”，第一条就是我们要的文件。 | [跟着搜索词找到结果](query-to-result.json) | [video-shotcraft](https://github.com/Vincentwei1021/video-shotcraft) · 29,853 | [TypeAndFilter.tsx](https://github.com/Vincentwei1021/video-shotcraft/blob/7c8f06b6720833a48809f2201d8085b78fa4a486/demos/interaction/type-and-filter/TypeAndFilter.tsx#L19-L147) · Apache-2.0 |
| 十二条意见，分成三类，字幕占了一半。 | [让同一批点重新排队](dots-regroup.json) | [video-shotcraft](https://github.com/Vincentwei1021/video-shotcraft) · 29,853 | [UnitDotSwarmRegroupV2.tsx](https://github.com/Vincentwei1021/video-shotcraft/blob/7c8f06b6720833a48809f2201d8085b78fa4a486/demos/data/chart-live-moves/UnitDotSwarmRegroupV2.tsx#L28-L197) · Apache-2.0 |
| 把“尽快给我”写具体，周五前交初稿。 | [让改动落在原句里](rewrite-in-place.json) | [cinetic](https://github.com/Leonxlnx/cinetic) · 15,818 | [Film.tsx](https://github.com/Leonxlnx/cinetic/blob/07e41b240ad41e3831732b2257e491882b6c4ef3/skills/cinetic/kit/src/films/inkwell/Film.tsx#L57-L248) · MIT |
| 同一份文件，三次用时分别是八秒、五秒、三秒。 | [让柱高和数字一起停](bars-in-sync.json) | [html-video](https://github.com/nexu-io/html-video) · 5,087 | [DataRollup.tsx](https://github.com/nexu-io/html-video/blob/016f888f19478e8a6df374b52f06e566da2e89a3/templates/frame-data-rollup/source/DataRollup.tsx#L66-L137) · Apache-2.0 |

### Vibe Motion

这里按 Agent 写代码编排动效的创作方式归类。示例分别采用 HyperFrames 搭配 GSAP、Three.js。可以把相同的镜头逻辑移到 Remotion。

| 说到哪句 | 手法 | 仓库与本次星数 | 源码与许可 |
| --- | --- | --- | --- |
| 录音有几条？这次有一整批，我们按顺序编号。 | [问清条件再分岔](branch-on-question.json) | [hyperframes](https://github.com/heygen-com/hyperframes) · 116,401 | [decision_tree.html](https://github.com/heygen-com/hyperframes/blob/9dd7dfd7f4d0064192bbf8950b463722376b0615/registry/examples/decision-tree/compositions/decision_tree.html#L280-L349) · Apache-2.0 |
| 看到一条消息，先找原文，再核日期。 | [让关键词接住重音](phrase-by-phrase.json) | [hyperframes](https://github.com/heygen-com/hyperframes) · 116,401 | [main-graphics.html](https://github.com/heygen-com/hyperframes/blob/9dd7dfd7f4d0064192bbf8950b463722376b0615/registry/examples/kinetic-type/compositions/main-graphics.html#L505-L537) · Apache-2.0 |
| 拆开这段成片，字幕、画面、声音可以分别修改。 | [拆开之后再标注](layers-apart.json) | [claude-animation-skills](https://github.com/artemnovitckii/claude-animation-skills) · 4,499 | [template.html](https://github.com/artemnovitckii/claude-animation-skills/blob/e225238a715e5533c0c8f1579eb159a2b849760a/skills/breakdown/template.html#L178-L237) · MIT |
| 文稿从草稿箱出发，交给同事审阅，最后归档。 | [跟着路线走，再看全程](trace-and-reveal.json) | [claude-animation-skills](https://github.com/artemnovitckii/claude-animation-skills) · 4,499 | [template.html](https://github.com/artemnovitckii/claude-animation-skills/blob/e225238a715e5533c0c8f1579eb159a2b849760a/skills/map-route/template.html#L240-L269) · MIT |

## Agent 怎么使用

- 先看 `use`、`guide.adapt` 和 `guide.avoid`，判断这期的画面证据能否支持这种解释。再按原始口播的重音、停顿和素材选择动作，重做标题、配色和声画节奏。
- `code.lines` 记录具体文件、行号所能证实的动作和顺序。`code.voice` 是原创试讲，`code.soundIdea` 是配声建议。这八张卡未核听原声。源码里的帧数与时间只描述原例。
- 例如讲“周报里一半意见集中在字幕”，先确认原始意见能否逐条归类。如果观众疑惑统计口径，就用点分组展示同一批意见怎样被归类。如果观众找不到入口，就改用真实录屏，跟着查询词进入周报。
- 本目录只含方法、例句、公开作品链接和简短观察。无需联网或运行第三方代码即可使用。需要引入外部代码、字体、素材时，单独核对对应文件的许可。
