import React, { useRef, useState } from "react";
import { Player, type PlayerRef } from "@remotion/player";
import { Freeze, useCurrentFrame } from "remotion";
import {
  LessonSchema,
  lessonPlan,
  lessonFps,
  type Lesson,
  type Side,
} from "@workbench/schema";
import { ComparisonLesson } from "../../../../packages/remotion/src/course/Lesson";
import { agentBrief } from "./agent";
import style from "./preview.css?inline";

type Screen = Side | "both";
type Props = { data: Lesson; mode: Screen; sounds: Record<string, string> };
function ScreenPair({ data, mode, sounds }: Props) {
  const frame = useCurrentFrame();
  if (mode !== "both")
    return <ComparisonLesson data={data} side={mode} sounds={sounds} />;
  const end = lessonPlan(data, "A").duration - 1;
  // 两边共用播放器的帧时钟。左片结束后保持末帧，双屏只播放右侧音效，避免同一声响叠两遍。
  return (
    <>
      <div style={{ position: "absolute", width: 1920, height: 1080 }}>
        <Freeze frame={end} active={frame > end}>
          <ComparisonLesson data={data} side="A" />
        </Freeze>
      </div>
      <div
        style={{ position: "absolute", left: 1920, width: 1920, height: 1080 }}
      >
        <ComparisonLesson data={data} side="B" sounds={sounds} />
      </div>
    </>
  );
}
const labels: Record<string, string> = {
  start: "查看原件",
  drag: "逐份上传",
  copy: "复制表格",
  paste: "粘贴数据",
  rename: "手动改名",
  choose: "授权目录",
  prompt: "说明要求",
  scan: "读取文件",
  extract: "提取字段",
  approve: "预览与确认",
  archive: "分类归档",
  folder: "查看副本",
  ledger: "打开台账",
  verify: "回查原件",
};
const clock = (f: number) =>
  [Math.floor(f / lessonFps / 60), Math.floor(f / lessonFps) % 60]
    .map((v) => String(v).padStart(2, "0"))
    .join(":");

function Stage({ data, mode, sounds }: Props) {
  const player = useRef<PlayerRef>(null),
    [frame, seek] = useState(0);
  const plan = React.useMemo(
      () => lessonPlan(data, mode === "A" ? "A" : "B"),
      [data, mode],
    ),
    dual = mode === "both";
  const inputs = React.useMemo(
    () => ({ data, mode, sounds }),
    [data, mode, sounds],
  );
  const [playing, play] = useState(false),
    [muted, mute] = useState(false),
    [full, expand] = useState(false);
  const active =
    plan.shots.find((s) => s.from + s.frames > frame) ?? plan.shots.at(-1)!;
  const hit = active.from + active.events.at(-1)!.frame;
  React.useEffect(() => {
    const p = player.current;
    const update = ({ detail }: { detail: { frame: number } }) =>
      seek(detail.frame);
    const start = () => play(true),
      stop = () => play(false),
      volume = () => mute(p?.isMuted() ?? false),
      fullscreen = () => expand(p?.isFullscreen() ?? false);
    volume();
    p?.addEventListener("frameupdate", update);
    p?.addEventListener("play", start);
    p?.addEventListener("pause", stop);
    p?.addEventListener("ended", stop);
    p?.addEventListener("mutechange", volume);
    p?.addEventListener("fullscreenchange", fullscreen);
    return () => {
      p?.removeEventListener("frameupdate", update);
      p?.removeEventListener("play", start);
      p?.removeEventListener("pause", stop);
      p?.removeEventListener("ended", stop);
      p?.removeEventListener("mutechange", volume);
      p?.removeEventListener("fullscreenchange", fullscreen);
    };
  }, []);
  function go(target: number) {
    player.current?.pause();
    player.current?.seekTo(target);
    seek(target);
  }
  return (
    <div className={dual ? "layout dual" : "layout"}>
      <div className="view">
        <div className="screen">
          <Player
            component={ScreenPair}
            ref={player}
            inputProps={inputs}
            compositionWidth={dual ? 3840 : 1920}
            compositionHeight={1080}
            fps={lessonFps}
            durationInFrames={plan.duration}
            controls={full}
            clickToPlay
            spaceKeyToPlayOrPause
            doubleClickToFullscreen
            moveToBeginningWhenEnded={false}
            style={{ width: "100%" }}
          />
        </div>
        <div className="transport">
          <button onClick={(e) => player.current?.toggle(e)}>
            {playing ? "暂停" : "播放"}
          </button>
          <input
            type="range"
            aria-label="播放进度"
            min={0}
            max={plan.duration - 1}
            value={frame}
            onChange={(e) => player.current?.seekTo(Number(e.target.value))}
          />
          <time>
            {clock(frame)} / {clock(plan.duration)}
          </time>
          <button
            onClick={() =>
              muted ? player.current?.unmute() : player.current?.mute()
            }
          >
            {muted ? "开声音" : "静音"}
          </button>
          <button onClick={() => player.current?.requestFullscreen()}>
            全屏
          </button>
        </div>
        <div className="review">
          <div>
            <strong>{labels[active.id]}</strong>　<span>{frame} 帧</span>
          </div>
          <div className="buttons">
            <button onClick={() => go(hit - 1)}>动作前</button>
            <button onClick={() => go(hit)}>动作当帧</button>
            <button
              onClick={() =>
                go(Math.min(hit + 17, active.from + active.frames - 1))
              }
            >
              动作后
            </button>
          </div>
        </div>
        <div className="ask">
          <span>课堂提问</span>
          {data.question}
        </div>
      </div>
      <div className="chapters">
        <div className="caption">
          {dual ? "右屏分镜" : "分镜"}　/　{clock(plan.duration)}
        </div>
        <div className="items">
          {plan.shots.map((s, i) => (
            <button
              key={s.id}
              aria-current={active.id === s.id}
              onClick={() => go(s.from)}
            >
              <small>{String(i + 1).padStart(2, "0")}</small>
              {labels[s.id]}
              <time>{clock(s.from)}</time>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function Preview({
  examples,
  sounds,
}: {
  examples: Lesson[];
  sounds: Props["sounds"];
}) {
  const [data, load] = useState(examples[0]),
    [mode, select] = useState<Screen>("A"),
    [error, warn] = useState(""),
    [session, reset] = useState(0);
  function change(next: Lesson) {
    load(next);
    warn("");
    reset((s) => s + 1);
    document.title = "镜序 · " + next.topic;
  }
  async function upload(file?: File) {
    if (!file) return;
    try {
      if (file.size > 256 * 1024)
        throw Error("案例超过 256 KB，请只保留演示字段。");
      const checked = LessonSchema.safeParse(JSON.parse(await file.text()));
      if (!checked.success)
        throw Error(
          checked.error.issues
            .slice(0, 3)
            .map((i) => i.path.join(".") + "　" + i.message)
            .join(" / "),
        );
      change(checked.data);
    } catch (e) {
      warn((e as Error).message);
    }
  }
  return (
    <div className="lesson">
      <style>{style}</style>
      <div className="top">
        <div className="brand">
          <i>◩</i> 镜序<span>课堂演示</span>
        </div>
        <div className="tools">
          {examples.length > 1 && (
            <select
              aria-label="案例"
              value={examples.indexOf(data)}
              onChange={(e) => change(examples[Number(e.target.value)])}
            >
              {examples.indexOf(data) < 0 && (
                <option value={-1}>本地案例</option>
              )}
              {examples.map((e, i) => (
                <option key={i} value={i}>
                  {e.topic}
                </option>
              ))}
            </select>
          )}
          <a
            download="给Agent的换题说明.txt"
            href={
              "data:text/plain;charset=utf-8," + encodeURIComponent(agentBrief)
            }
          >
            给 Agent 的说明
          </a>
          <a
            download="case.json"
            href={
              "data:application/json;charset=utf-8," +
              encodeURIComponent(JSON.stringify(data, null, 2))
            }
          >
            下载案例
          </a>
          <label>
            载入 JSON
            <input
              hidden
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                void upload(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        </div>
      </div>
      {error && <div role="alert">载入失败，仍保留原案例。{error}</div>}
      <div className="heading">
        <h1>{data.topic}</h1>
        <div className="modes">
          {(["A", "B", "both"] as const).map((m) => (
            <button key={m} aria-pressed={mode === m} onClick={() => select(m)}>
              {m === "both"
                ? "双屏对照"
                : m + "　" + (m === "A" ? data.left : data.right)}
            </button>
          ))}
        </div>
      </div>
      <Stage key={session + mode} data={data} mode={mode} sounds={sounds} />
      <div className="note">
        {data.sourceNote}　
        {mode === "both"
          ? "双屏播放右侧音效，左片结束后定格。"
          : "操作音效版。"}
        片长仅供演示，不能据此推算节省的时间。
      </div>
    </div>
  );
}
