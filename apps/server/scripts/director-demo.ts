import { mkdirSync, mkdtempSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { ProjectStore, write } from "../src/store/project-store";
import { createAgentTaskPack } from "../src/tasks/task-pack";
import { renderFinalMp4 } from "../src/render/renderer";
import { direct } from "../../../packages/cli/src/direct";

// 固定声轨与素材，分开存放两份试剪。每次都创建新目录，不读写任何现有工程。
// 可选第三个参数是完整 13 秒的练习旁白。没有声音文件时以空白底片加静音轨测试画面。
if (!process.argv[2]) throw Error("需要时间轴动画 MP4，可另传练习旁白 WAV");
mkdirSync("projects", { recursive: true });
const root = mkdtempSync(resolve("projects/director-"));
const store = new ProjectStore(root);
console.log(root);
execFileSync("ffmpeg", [
  "-loglevel",
  "error",
  "-f",
  "lavfi",
  "-i",
  "color=c=0x070b14:s=540x960:r=30:d=13",
  ...(process.argv[3]
    ? ["-i", resolve(process.argv[3])]
    : ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono"]),
  "-c:v",
  "libx264",
  "-pix_fmt",
  "yuv420p",
  "-c:a",
  "aac",
  "-t",
  "13",
  root + "/voice.mp4",
]);
for (const id of ["antigravity", "codex"]) {
  const d = store.createProject(id, "字幕为何慢两秒");
  const t = store.loadTimeline(id);
  for (const p of [
    t.source.rawVideoPath,
    t.source.cutVideoPath,
    t.source.previewProxyPath,
  ])
    copyFileSync(root + "/voice.mp4", p);
  copyFileSync(resolve(process.argv[2]), d + "/assets/shift.mp4");
  t.source.cutSegments = [
    {
      id: "cut",
      srcStartSec: 0,
      srcEndSec: 13,
      outStartFrame: 0,
      outEndFrame: 390,
    },
  ];
  const frames = [0, 53, 105, 185, 255, 300, 345, 390];
  t.captions = [
    "剪掉开头两秒",
    "字幕怎么就慢了",
    "原来第五秒说的这句话",
    "现在第三秒就说了",
    "先剪口播",
    "再对字幕",
    "最后卡动效",
  ].map((text, i) => ({
    id: "c" + i,
    text,
    highlightWords: [],
    startFrame: frames[i],
    endFrame: frames[i + 1],
    words: [
      {
        wordId: "line" + i,
        word: text,
        startFrame: frames[i],
        endFrame: frames[i + 1],
      },
    ],
  }));
  write(
    d + "/transcript_cut.json",
    t.captions.flatMap((c) => c.words),
  );
  store.saveTimeline(id, t, "fixture");
  const { taskPath } = await createAgentTaskPack(d, {
    kind: "plan_storyboard",
  });
  const file = resolve("examples/director/" + id + ".json");
  const plan = await direct(taskPath, file);
  console.log(id, plan.qa);
  await direct(taskPath, file, true);
  console.log(
    await renderFinalMp4(store.loadTimeline(id), d, { sampleOnly: true }),
  );
}
