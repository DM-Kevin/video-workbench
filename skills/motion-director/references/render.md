# 从空目录制作一条 Remotion 短片

已有剪辑项目就沿用现有入口、依赖、预览方式和导出命令。其他引擎、剪辑软件或纯文字方案可以跳过本页。在没有现成项目且需要做出 Remotion 成片时，下面的[本地入口](../scripts/render.mjs)省去注册合成的工作。它不提供预设画面，支持任意时长、构图、动画和项目内的自定义组件。

## 放好本片自己的文件

在一个新的可写项目中准备下列文件，技能目录可只读。只运行自己写的或已核查可信的工程，渲染会执行工程代码。

- `Film.tsx` 默认导出一个 React 函数组件，按创意编写。可以导入任意本地模块。用 `useCurrentFrame()` 和 `useVideoConfig()` 驱动动作。确保暂停、拖动、逐帧和并行导出得到同一时刻的画面，别把墙上时钟或无种子的随机值当作动画时间。
- `meta.json` 只需给出本片的 `width`、`height`、`fps`、`durationInFrames`。总帧数取正整数，第 0 帧可见，最后可见帧为总帧数减一。H.264 要求偶数宽高。例子 `{"width":1280,"height":720,"fps":25,"durationInFrames":125}` 演示 5 秒的换算，制作时按真实输入或用户要求决定。
- 有媒体时放进 `public/`，用 `staticFile()` 引用。用原有音视频轨时默认保留声音。选择单独混音时才使用静音导出。不要同时在视频组件和另一条声音轨重复同一个人声。

## 依赖与验证

在项目目录使用 Node.js 和包管理器，需要同版本的 remotion、@remotion/bundler 和 @remotion/renderer，以及相互匹配的 react 和 react-dom。下面是已测试版本示例，适合全新项目，不要重置已有项目。首次渲染可能需要 Remotion 下载浏览器和平台组件。测试渲染用 `--test`，正式交付依照使用者的 Remotion 许可与正常生产配置导出。

```sh
npm init -y
npm install --save-exact react@19.3.1 react-dom@19.3.1 remotion@4.0.550 @remotion/bundler@4.0.550 @remotion/renderer@4.0.550
```

下列命令从本片项目运行，示例假设技能在项目的 .agents/skills 下，按实际位置替换。也可以从任意目录传入脚本和项目的完整路径。预检只检查文件和模块可解析性，实际渲染才会编译、加载媒体并启动浏览器。

```sh
node .agents/skills/motion-director/scripts/render.mjs . --check
node .agents/skills/motion-director/scripts/render.mjs . out/detail.png --still 24
node .agents/skills/motion-director/scripts/render.mjs . out/proof.mp4 --test
node .agents/skills/motion-director/scripts/render.mjs . out/final.mp4
```

独立混音时为画面导出命令添加 `--mute`，用新文件名，参见[声音设计](sound.md)。检查最终成片的真实声轨、字形、首尾和动作前后。若需要其他编码、透明视频、多合成、动态参数或现成编辑器，使用原生工程和引擎对应命令。不能运行本地工具时交付已有源文件及尚需执行的步骤，说明实际验证到哪里。
