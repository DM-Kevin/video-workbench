# 从内容选择镜头

[echo.json](echo.json) 演示单个连续镜头。一次会议回声的可能路径为说话人 → 对方外放 → 对方麦克风 → 说话人。四句练习字幕 ID 是 c0 到 c3，开始帧为 0、78、162、240，片尾为第 330 帧。声音每走完一段路径就点亮接收端。不需要切换画面时可以让一个镜头讲完整件事。

[brief.txt](brief.txt) 是受约束的兼容性测试输入。[antigravity.json](antigravity.json) 与 [codex.json](codex.json) 由两个客户端分别根据它生成。为检验解析、剪辑和渲染，测试预设了三段时间与镜头类型，不能用于判断哪个 Agent 更擅长自由创作，也不应把此顺序套到新选题。

在仓库根目录运行以下命令，先生成示意动画，再以新建的练习工程验证两份旧分镜。首条命令需要新的输出文件名，第二条命令每次都创建新目录。练习不调用模型。默认静音底片加模板提示音。如已有与 brief 对齐的 13 秒练习旁白，可在第二行末尾追加其 WAV 路径。

```sh
node --import tsx apps/server/scripts/render-shift.ts projects/shift.mp4
node --import tsx apps/server/scripts/director-demo.ts projects/shift.mp4
```

[TimeShift.tsx](../../packages/remotion/src/examples/TimeShift.tsx) 示范如何用一个坐标系解释剪辑前后差异。换题时可自制新的独立 Remotion 动画，将渲染好的 MP4 放入本项目 assets。保持同画幅，时长覆盖镜头。插片保留原声，避免重复混入旁白。练习中的算式仍由人核验。
