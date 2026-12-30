import {
  ToolIcon,
  Brand,
  FineTune,
  Movable,
  rect,
  type Adjust,
} from "./FilmTools";
import { effective, activeLayers, type FilmLayer } from "@workbench/schema";
import { ReviewRecap } from "./ReviewExtras";
import { StyleShelf, VisualProposal } from "./VisualProposal";
import React, { useEffect, useRef, useState } from "react";
import {
  reviewStages,
  currentPlan,
  needsDesignOnly,
  stageNames,
  phaseNames,
  type ReviewState,
  type ReviewVersion,
  type Region,
} from "@workbench/schema";
import { api, base } from "../api/client";
import { clockTime } from "./rough-cut";
import { DrawLayer, Selection } from "./CreativeDesk";
import "./review.css";

const stamp = (v: number) => clockTime(v, true);
const label = (v: ReviewVersion) => stageNames[v.stage] + " V" + v.number;
const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
const first =
  "请用镜序（jingxu-review）和 motion-director 剪这条口播。原片在「把这里换成视频路径」。先听原声，粗剪完成时先用文字讲讲样片准备怎么设计，再发我审片链接。每次等我在工作台通过再做下一步，最后由我决定是否导出。";
type ProjectItem = {
  projectId: string;
  title: string;
  review?: Pick<ReviewState, "stage" | "phase" | "updatedAt">;
};
function Copy({ text, children }: { text: string; children: React.ReactNode }) {
  const [copied, show] = useState(false),
    [manual, fallback] = useState(false);
  return (
    <>
      <button
        className="jr-copy"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            show(true);
            setTimeout(() => show(false), 1800);
          } catch {
            fallback(true);
          }
        }}
      >
        {copied ? "已复制" : children}
      </button>
      {manual && (
        <textarea
          aria-label="手动复制"
          readOnly
          value={text}
          onFocus={(e) => e.target.select()}
        />
      )}
    </>
  );
}
export function ReviewHome({
  list,
  children,
}: {
  list: ProjectItem[];
  children: React.ReactNode;
}) {
  const projects = list
    .filter((x) => x.review)
    .sort((a, b) => b.review!.updatedAt - a.review!.updatedAt);
  return (
    <div className="jr home-jr">
      <div className="jr-home-head">
        <svg
          className="jx-art"
          aria-hidden="true"
          viewBox="0 0 320 195"
          fill="none"
        >
          <g transform="translate(45 12) rotate(-9 107 82)">
            <rect
              x="20"
              y="19"
              width="212"
              height="136"
              rx="17"
              fill="#9997f4"
            />
            <rect
              x="10"
              y="11"
              width="212"
              height="136"
              rx="17"
              fill="#cbcafe"
            />
            <rect width="212" height="136" rx="17" fill="white" />
            <rect
              x="10"
              y="10"
              width="192"
              height="88"
              rx="10"
              fill="#5553d9"
            />
            <path
              d="M10 85 Q63 25 115 66 T202 37 V88Q202 98 192 98H20Q10 98 10 88Z"
              fill="#8582f1"
            />
            <circle cx="155" cy="34" r="11" fill="#ffdb8c" />
            <path
              d="M96 37V71L124 54Z"
              fill="white"
              stroke="white"
              strokeWidth="4"
              strokeLinejoin="round"
            />
            <path
              d="M20 116H78M86 116H142M150 116H191"
              stroke="#c6cafc"
              strokeWidth="10"
              strokeLinecap="round"
            />
            <path d="M72 105V129" stroke="#4450bd" strokeWidth="3" />
          </g>
          <g transform="translate(189 105) rotate(7)">
            <rect width="102" height="54" rx="13" fill="#2d9d8d" />
            {[9, 18, 12, 22, 31, 17, 10, 24, 33, 17, 21, 12].map((h, i) => (
              <path
                key={i}
                d={"M" + (13 + i * 7) + " " + (27 - h / 2) + "v" + h}
                stroke="white"
                strokeWidth="3"
                strokeLinecap="round"
              />
            ))}
          </g>
        </svg>
        <small>镜序　/　审片工作台</small>
        <h1>把口播交给 Agent</h1>
        <p>你负责看片、提意见、定稿。剪辑和返修交给 Agent。</p>
      </div>
      <div className="jr-steps">
        {["粗剪与视觉方案", "15 秒样片", "全片终审", "手动导出"].map(
          (name, i) => (
            <span key={name}>
              <b>0{i + 1}</b>
              {name}
            </span>
          ),
        )}
      </div>
      {projects.length > 0 && (
        <div className="jr-inbox">
          <h2>继续审片</h2>
          {projects.map((x) => (
            <a
              href={"?review=" + encodeURIComponent(x.projectId)}
              key={x.projectId}
            >
              <strong>{x.title}</strong>
              <span>{stageNames[x.review!.stage]}</span>
              <b>{phaseNames[x.review!.phase]}　→</b>
            </a>
          ))}
        </div>
      )}
      <div className="jr-start">
        <div className="jr-line">
          <h2>在 Codex 或 Antigravity 里这样说</h2>
          <Copy text={first}>复制指令</Copy>
        </div>
        <p>{first}</p>
      </div>
      <StyleShelf />
      <details className="jr-more">
        <summary>手动导入与旧版工具</summary>
        {children}
      </details>
    </div>
  );
}

function Materials({ project }: { project: string }) {
  const [assets, setAssets] = useState<
      { role: string; assetPath: string; name: string }[]
    >([]),
    [notice, info] = useState("");
  const path = "/" + project + "/assets";
  async function refresh() {
    setAssets(await api(path));
  }
  useEffect(() => {
    refresh().catch((e) => info(message(e)));
  }, [project]);
  return (
    <div className="jr-material">
      <div className="jr-line">
        <h3>本期补充素材</h3>
        <label>
          ＋ 添加
          <input
            hidden
            type="file"
            multiple
            accept=".png,.jpg,.jpeg,.webp,.mp4,.m4a,.mp3,.wav"
            onChange={async (e) => {
              const files = Array.from(e.currentTarget.files ?? []);
              e.currentTarget.value = "";
              try {
                for (const f of files) {
                  info("正在添加 " + f.name);
                  await api(
                    path +
                      "?" +
                      new URLSearchParams({ name: f.name, role: "asset" }),
                    f,
                  );
                }
                info("");
                await refresh();
              } catch (error) {
                info(message(error));
              }
            }}
          />
        </label>
      </div>
      <small>{notice || "仅添加允许用于本期的配图、录屏或声音。"}</small>
      {assets
        .filter((x) => x.role === "asset")
        .map((x) => (
          <a
            key={x.assetPath}
            href={base + "/" + project + "/media/" + x.assetPath}
            target="_blank"
            rel="noreferrer"
          >
            {x.name}
          </a>
        ))}
    </div>
  );
}

export function ReviewRoom({ id }: { id: string }) {
  const [data, load] = useState<ReviewState>(),
    [issue, warn] = useState(""),
    [busy, setBusy] = useState(false);
  const [anchor, mark] = useState<number>();
  const [target, point] = useState("");
  const [adjust, tune] = useState<Adjust>();
  const [choosing, choose] = useState(false);
  const [picked, select] = useState(""),
    [time, setTime] = useState(0),
    [draft, write] = useState("");
  const [designDraft, writeDesign] = useState<{
    id: string;
    revision: number;
    text: string;
  }>();
  const [box, setBox] = useState<Region>(),
    [drawing, draw] = useState(false),
    [previewBox, display] = useState<Region>();
  const video = useRef<HTMLVideoElement>(null),
    current = useRef(0),
    restore = useRef(0),
    editor = useRef<HTMLTextAreaElement>(null);
  const path = "/" + encodeURIComponent(id) + "/review";
  const recent = data?.versions.at(-1);
  const version = data?.versions.find((v) => v.id === picked) ?? recent;
  const last = !!version && version.id === recent?.id;
  const canEdit = last && data?.phase === "review" && !busy && !adjust;
  // 只在换版时验证分层清单，播放进度更新时只查当前区间，长片也不会逐帧重算全部对象。
  const timeline = React.useMemo(
    () => (version?.film ? effective(version.film) : undefined),
    [version?.film],
  );
  const active =
    timeline?.layers.filter(
      (l) =>
        !("hidden" in l && l.hidden) &&
        l.start <= time + timeline.head &&
        time + timeline.head < l.end,
    ) ?? [];
  const object = active.find((l) => l.id === target);
  const moving = active.find((l) => l.id === adjust?.id);
  function resetTools() {
    mark(undefined);
    point("");
    tune(undefined);
    choose(false);
  }
  // 每次返回的是独立的不可变影片。轮询只更新流程状态，不能让延迟返回的旧数据回滚审片意见。
  const accept = (next: ReviewState) =>
    load((old) =>
      !old ||
      next.revision > old.revision ||
      (next.revision === old.revision && next.progress?.id !== old.progress?.id)
        ? next
        : old,
    );
  useEffect(() => {
    let active = true,
      refreshing = false;
    async function refresh() {
      if (refreshing) return;
      refreshing = true;
      try {
        const next = await api(path);
        if (active) {
          accept(next);
          warn((e) => (e.startsWith("连接失败") ? "" : e));
        }
      } catch (e) {
        if (active) warn("连接失败 · " + message(e));
      } finally {
        refreshing = false;
      }
    }
    refresh();
    const timer = window.setInterval(refresh, 2500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [path]);
  useEffect(() => {
    resetTools();
    const saved = Math.min(restore.current, version?.check.durationSec ?? 0);
    restore.current = 0;
    current.current = saved;
    setTime(saved);
    draw(false);
    setBox(undefined);
    display(undefined);
    if (video.current && video.current.readyState >= 1)
      video.current.currentTime = saved;
    else restore.current = saved;
  }, [version?.id]);
  // 旧版可回看。若另一窗口正好交了新版，草稿不能悄悄挂到新画面上。
  const draftVersion = useRef("");
  const stale = !!draft && draftVersion.current !== version?.id;
  function pause() {
    video.current?.pause();
    current.current = video.current?.currentTime ?? 0;
    setTime(current.current);
  }
  function seek(t: number, b?: Region) {
    const p = video.current;
    if (!p) return;
    p.pause();
    p.currentTime = t;
    setTime(t);
    current.current = t;
    choose(false);
    point("");
    draw(false);
    setBox(undefined);
    display(b);
  }
  function targetObject(l?: FilmLayer) {
    pause();
    draw(false);
    setBox(undefined);
    display(undefined);
    choose(false);
    point(l?.id ?? "");
    if (window.matchMedia?.("(pointer:fine)").matches) editor.current?.focus();
  }
  function switchTo(id: string, at?: number) {
    // 复盘里的定位只使用原批注所对应的那一版，重剪后不把旧时间硬套到新片。
    if (busy) return;
    if (id === picked) {
      if (at !== undefined) seek(at);
      return;
    }
    if (
      (draft.trim() || designDraft?.text.trim() || adjust) &&
      !confirm("有更改还没应用，放弃并切换版本？")
    )
      return;
    resetTools();
    write("");
    writeDesign(undefined);
    restore.current = at ?? current.current;
    select(id);
  }
  async function apply(fields: { change?: Adjust; restore?: string }) {
    if (!data || !recent || busy) return;
    setBusy(true);
    warn("");
    pause();
    try {
      const next = await api(path + "/tune", {
        revision: data.revision,
        versionId: recent.id,
        ...fields,
      });
      restore.current = current.current;
      resetTools();
      select("");
      accept(next);
    } catch (e) {
      warn(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function act(action: string, fields: Record<string, unknown> = {}) {
    if (!data || !version || busy) return;
    warn("");
    setBusy(true);
    try {
      const next = await api(path, {
        action,
        revision: data.revision,
        versionId: version.id,
        ...fields,
      });
      accept(next);
      resetTools();
      select("");
      write("");
      writeDesign(undefined);
      setBox(undefined);
      draw(false);
      display(undefined);
    } catch (e) {
      warn(message(e));
    } finally {
      setBusy(false);
    }
  }
  if (!data)
    return (
      <div className="jr jr-loading">
        <a href="/">← 回到项目</a>
        <p>{issue || "正在读取审片记录…"}</p>
      </div>
    );
  const phase = data.phase;
  const index =
    phase === "exported" || phase === "approved"
      ? 3
      : reviewStages.indexOf(data.stage);
  const reviewName = stageNames[data.stage],
    check = version?.check;
  const notes = version?.notes ?? [],
    editingDesign =
      !!designDraft &&
      designDraft.id === version?.id &&
      designDraft.revision === data.revision,
    blocked =
      busy ||
      !!draft.trim() ||
      drawing ||
      !!box ||
      !!designDraft ||
      !!adjust ||
      anchor !== undefined ||
      !!object ||
      choosing,
    feedbackCount = notes.length + Number(!!version?.designNote);
  const onlyStyle =
    version?.stage === "rough" && !!version?.designNote && !notes.length;
  const resume =
    "请用镜序审片技能继续项目 " +
    id +
    "。先在镜序根目录运行 pnpm --silent jingxu status " +
    id +
    "，读取本轮阶段、视觉方案、全部批注和已通过的工程。若有 designCommand，只更新方案及配图，保留原粗剪。交回后等我审核。";
  const prev =
    last && recent
      ? data.versions
          .slice(0, -1)
          .reverse()
          .find((v) => v.stage === recent.stage)
      : undefined;
  const duration = check?.durationSec || 1;
  const canTune =
    canEdit &&
    object?.kind !== "region" &&
    version?.stage === "full" &&
    !feedbackCount &&
    !draft.trim() &&
    !designDraft &&
    !box &&
    !drawing &&
    anchor === undefined;
  const range =
    anchor !== undefined
      ? [Math.min(time, anchor), Math.max(time, anchor)]
      : undefined;
  const stageVersions = data.versions.filter((v) => v.stage === version?.stage);
  const compare = last ? prev : stageVersions.at(-1);
  const noteLabel = (n: ReviewVersion["notes"][number]) =>
    stamp(n.timeSec) +
    (n.endSec ? " – " + stamp(n.endSec) : "") +
    (n.targetId
      ? " · " +
        (version?.film?.layers.find((l) => l.id === n.targetId)?.label ??
          n.targetId)
      : "");
  const src = version ? base + path + "/" + version.id + "/media" : undefined;
  return (
    <div className="jr jr-room">
      <div className="jr-top">
        <a href="/" title="返回项目首页">
          <Brand />
        </a>
        <div className="jr-title" title={data.title}>
          {data.title}
        </div>
        <div className="jr-progress">
          {["粗剪", "15 秒样片", "全片终审", "导出"].map((t, i) => (
            <span
              key={t}
              className={
                phase === "exported"
                  ? "done"
                  : i === index
                    ? "now"
                    : i < index
                      ? "done"
                      : ""
              }
            >
              <i>{i < index || phase === "exported" ? "✓" : i + 1}</i>
              {t}
            </span>
          ))}
        </div>
        <span className="jr-status">
          {busy ? "保存中…" : phaseNames[phase]}
        </span>
      </div>
      <div className="jr-grid">
        <div className="jr-sidebar">
          <div className="jr-line">
            <h2>
              <ToolIcon icon="layers" />
              审片版本
            </h2>
            <small>{data.versions.length} 版</small>
          </div>
          {data.versions
            .slice()
            .reverse()
            .map((v) => (
              <button
                className={
                  "jr-version " + (v.id === version?.id ? "chosen" : "")
                }
                data-phase={v.superseded ? "old" : (v.decision ?? "review")}
                key={v.id}
                onClick={() => switchTo(v.id === recent?.id ? "" : v.id)}
              >
                <img
                  className="jx-cover"
                  alt=""
                  loading="lazy"
                  src={base + path + "/" + v.id + "/poster"}
                  onError={(e) => {
                    e.currentTarget.hidden = true;
                  }}
                />
                <span>
                  <b>
                    {label(v)}
                    {v.manual ? " · 手改" : ""}
                  </b>
                  <time>{clockTime(v.check.durationSec)}</time>
                </span>
                <small>
                  {v.superseded
                    ? "已存档"
                    : v.decision === "pass"
                      ? "已通过"
                      : v.decision === "revise"
                        ? "已退回"
                        : "待审核"}
                  　·　{v.notes.length + Number(!!v.designNote)} 条批注
                </small>
              </button>
            ))}
          <a
            className="jr-raw"
            href={base + "/" + id + "/media/raw.mp4"}
            target="_blank"
            rel="noreferrer"
          >
            ↗　回看原片
          </a>
          {data.brief && (
            <div className="jr-brief">
              <h3>本期要求</h3>
              <p>{data.brief}</p>
            </div>
          )}
          {(phase === "approved" || phase === "exported") && (
            <ReviewRecap data={data} select={switchTo} />
          )}
          <Materials project={id} />
        </div>
        <div className="jr-player">
          <div className="jr-line jx-titlebar">
            <h2>{version ? label(version) : "等待第一版"}</h2>
            {compare &&
              compare.id !== version?.id &&
              compare.stage === version?.stage && (
                <button
                  title="保留当前位置，切换同阶段版本"
                  disabled={busy}
                  onClick={() => switchTo(last ? compare.id : "")}
                >
                  <ToolIcon icon="compare" />
                  {last ? "对比 V" + compare.number : "回到 V" + compare.number}
                </button>
              )}
            <small>
              {check
                ? check.width +
                  " × " +
                  check.height +
                  "　" +
                  check.fps.toFixed(1) +
                  " fps"
                : ""}
            </small>
          </div>
          {version && check ? (
            <>
              <div className="jr-screen">
                <div
                  className="jr-film"
                  style={{
                    aspectRatio: check.width + "/" + check.height,
                    width:
                      "min(100%, calc((100dvh - 354px) * " +
                      check.width / check.height +
                      "))",
                  }}
                >
                  <video
                    key={version.id}
                    ref={video}
                    controls
                    playsInline
                    src={src}
                    aria-label="审片播放器"
                    preload="metadata"
                    onPlay={() => {
                      choose(false);
                      point("");
                      display(undefined);
                      setBox(undefined);
                      draw(false);
                    }}
                    onTimeUpdate={(e) => {
                      current.current = e.currentTarget.currentTime;
                      setTime(current.current);
                    }}
                    onLoadedMetadata={(e) => {
                      const t = restore.current;
                      restore.current = 0;
                      e.currentTarget.currentTime = Math.min(
                        t,
                        e.currentTarget.duration || 0,
                      );
                    }}
                    onError={() =>
                      warn(
                        "此版无法播放。请检查视频，必要时退回 Agent 转为 H.264 / AAC。",
                      )
                    }
                  />
                  {adjust && moving && (
                    <Movable
                      layer={{ ...moving, ...adjust.values } as FilmLayer}
                      update={(patch) =>
                        tune({
                          ...adjust,
                          values: { ...adjust.values, ...patch },
                        })
                      }
                    />
                  )}
                  {choosing &&
                    canEdit &&
                    active.map(
                      (l) =>
                        "x" in l && (
                          <button
                            key={l.id}
                            className="jx-hit"
                            style={{
                              left: l.x * 100 + "%",
                              top: l.y * 100 + "%",
                              width: l.w * 100 + "%",
                              height: l.h * 100 + "%",
                            }}
                            title={l.label}
                            aria-label={"选中" + l.label}
                            onClick={() => targetObject(l)}
                          />
                        ),
                    )}
                  {object && rect(object) && !adjust && (
                    <Selection box={rect(object)!} />
                  )}
                  {drawing && canEdit ? (
                    <DrawLayer
                      box={box}
                      change={setBox}
                      finish={() => {
                        draw(false);
                        editor.current?.focus();
                      }}
                    />
                  ) : (box ?? previewBox) ? (
                    <Selection box={(box ?? previewBox)!} />
                  ) : null}
                </div>
              </div>
              <div className="jr-ruler">
                <input
                  type="range"
                  aria-label="定位播放秒数"
                  min={0}
                  max={duration}
                  step={0.01}
                  value={Math.min(duration, time)}
                  onChange={(e) => seek(+e.target.value)}
                />
                {range && (
                  <i
                    className="jx-range"
                    style={{
                      left: (100 * range[0]) / duration + "%",
                      width: (100 * (range[1] - range[0])) / duration + "%",
                    }}
                  />
                )}
                {notes.map((n) => (
                  <button
                    title={n.text}
                    aria-label={"定位批注 " + stamp(n.timeSec)}
                    style={{ left: (100 * n.timeSec) / duration + "%" }}
                    key={n.id}
                    onClick={() =>
                      seek(
                        n.timeSec,
                        n.box ??
                          rect(
                            activeLayers(version.film, n.timeSec).find(
                              (l) => l.id === n.targetId,
                            ),
                          ),
                      )
                    }
                  />
                ))}
              </div>
              <div className="jr-line jr-transport">
                <time>
                  {stamp(time)} <small>/ {stamp(duration)}</small>
                </time>
                <div>
                  <button
                    title="上一帧"
                    onClick={() => seek(Math.max(0, time - 1 / check.fps))}
                  >
                    <ToolIcon icon="prev" />
                  </button>
                  <button
                    title="下一帧"
                    onClick={() =>
                      seek(Math.min(duration, time + 1 / check.fps))
                    }
                  >
                    <ToolIcon icon="next" />
                  </button>
                </div>
                {canEdit && !designDraft && (
                  <div className="jx-tools">
                    {active.length > 0 && (
                      <button
                        className={choosing ? "marked" : ""}
                        onClick={() => {
                          pause();
                          point("");
                          draw(false);
                          setBox(undefined);
                          choose(!choosing);
                        }}
                      >
                        <ToolIcon icon="select" />
                        {choosing ? "取消点选" : "选对象"}
                      </button>
                    )}
                    <button
                      className={range ? "marked" : ""}
                      title="标记起点，再拖动进度条至终点"
                      onClick={() => {
                        pause();
                        point("");
                        mark(
                          anchor === undefined ? current.current : undefined,
                        );
                      }}
                    >
                      <ToolIcon icon="range" />
                      {range ? "取消区间" : "选区间"}
                    </button>
                    <button
                      disabled={!!designDraft}
                      className={drawing ? "marked" : ""}
                      onClick={() => {
                        pause();
                        display(undefined);
                        setBox(undefined);
                        choose(false);
                        point("");
                        draw(!drawing);
                      }}
                    >
                      <ToolIcon icon="box" />
                      {drawing ? "取消框选" : box ? "重新框选" : "框选批注"}
                    </button>
                    {canTune && (
                      <button
                        className="jx-fine"
                        onClick={() => {
                          pause();
                          choose(false);
                          tune({
                            id: object ? object.id : "$film",
                            values: {},
                          });
                        }}
                      >
                        <ToolIcon icon="tune" />
                        微调
                      </button>
                    )}
                  </div>
                )}
              </div>
              <div className="jr-check">
                <div className="jr-line">
                  <h3>
                    <ToolIcon icon="wave" />
                    本版体检
                  </h3>
                  <small>
                    有声　·　峰值 {check.peakDb} dB　·　{check.findings.length}{" "}
                    处提醒
                  </small>
                </div>
                {check.findings.map((f, i) => (
                  <button key={i} onClick={() => seek(f.timeSec)}>
                    {stamp(f.timeSec)}　{f.label} ↗
                  </button>
                ))}
                <p>
                  {check.findings.length
                    ? "点提醒跳转复听。"
                    : "未发现明显黑场或长静音。"}
                  {version.stage === "rough"
                    ? "留意误删、接句和呼吸。"
                    : version.stage === "sample"
                      ? "检查风格、动效、字速与人声。"
                      : "复核事实、口型、遮挡和结尾。"}
                </p>
              </div>
            </>
          ) : (
            <div className="jr-empty">Agent 交片后，这里会自动显示视频。</div>
          )}
        </div>
        <div className="jr-notes">
          <div className="jr-scroll">
            {phase === "working" && data.progress && (
              <div className="jx-progress">
                <h3>制作预览 · 非送审版</h3>
                <video
                  src={
                    base +
                    "/" +
                    id +
                    "/media/reviews/progress-" +
                    data.progress.id +
                    ".mp4"
                  }
                  controls
                  playsInline
                  preload="metadata"
                  onPlay={pause}
                />
                <p>{data.progress.summary}</p>
              </div>
            )}
            {adjust && last && version && phase === "review" ? (
              <FineTune
                v={version}
                project={id}
                set={tune}
                adjust={adjust}
                busy={busy}
                cancel={() => {
                  resetTools();
                  warn("");
                }}
                save={(change) => apply({ change })}
                seek={seek}
              />
            ) : (
              <>
                {version && (
                  <VisualProposal
                    key={version.id}
                    version={version}
                    plan={
                      version.stage === "rough"
                        ? version.visualPlan
                        : currentPlan(data)
                    }
                    editable={
                      canEdit &&
                      (version.stage === "rough" ||
                        (version.stage === "sample" &&
                          !!version.previews?.length))
                    }
                    project={id}
                    pause={pause}
                    blocked={blocked}
                    draft={editingDesign ? designDraft?.text : undefined}
                    change={(text) => {
                      pause();
                      writeDesign(
                        text === undefined
                          ? undefined
                          : { id: version.id, revision: data.revision, text },
                      );
                    }}
                    save={(text) => act("design-note", { text })}
                  />
                )}
                {designDraft && !editingDesign && !busy && (
                  <p>
                    记录已更新，请核对旧的意见草稿后再提交。{designDraft.text}
                    <button onClick={() => writeDesign(undefined)}>
                      关闭草稿
                    </button>
                  </p>
                )}
                <div className="jr-line">
                  <h2>
                    <ToolIcon icon="note" />
                    审片批注
                  </h2>
                  <small>{notes.length} 条</small>
                </div>
                {version?.summary && (
                  <p className="jr-summary">{version.summary}</p>
                )}
                {canEdit && !designDraft && (
                  <div className="jr-editor">
                    <div className="jr-line">
                      <time>
                        {range
                          ? stamp(range[0]) + " – " + stamp(range[1])
                          : stamp(time)}
                      </time>
                      {box ? (
                        <button onClick={() => setBox(undefined)}>
                          移除框选
                        </button>
                      ) : (
                        <small>
                          {drawing ? "在画面上拖动" : "写意见时自动暂停"}
                        </small>
                      )}
                    </div>
                    {range && range[1] === range[0] && (
                      <small>拖动播放进度，选到片段末尾。</small>
                    )}
                    {(choosing || object) && (
                      <div className="jx-choice">
                        {choosing && (
                          <small>点画面里的框，或在这里选对象</small>
                        )}
                        {choosing ? (
                          active.map((l) => (
                            <button key={l.id} onClick={() => targetObject(l)}>
                              {l.label}
                            </button>
                          ))
                        ) : (
                          <button onClick={() => point("")}>
                            {object?.label} ×
                          </button>
                        )}
                      </div>
                    )}
                    <textarea
                      ref={editor}
                      aria-label="批注意见"
                      rows={3}
                      value={draft}
                      placeholder="这里需要改什么？哪些要保留？"
                      maxLength={2000}
                      onFocus={pause}
                      onChange={(e) => {
                        draftVersion.current = version!.id;
                        write(e.target.value);
                      }}
                    />
                    {stale && <small>已换版，核对画面后再编辑这段草稿。</small>}
                    <button
                      className="jr-add"
                      disabled={
                        stale ||
                        !draft.trim() ||
                        drawing ||
                        choosing ||
                        !!(range && range[1] === range[0])
                      }
                      onClick={() => {
                        pause();
                        act("note", {
                          text: draft,
                          timeSec: range
                            ? Math.min(anchor!, current.current)
                            : Math.min(current.current, duration),
                          endSec: range
                            ? Math.min(
                                duration,
                                Math.max(anchor!, current.current),
                              )
                            : undefined,
                          targetId: object?.id,
                          box,
                        });
                      }}
                    >
                      ＋ 保存批注
                    </button>
                  </div>
                )}
                {notes.map((n) => (
                  <div key={n.id} className="jr-note">
                    <div className="jr-line">
                      <button
                        onClick={() =>
                          seek(
                            n.timeSec,
                            n.box ??
                              rect(
                                activeLayers(version?.film, n.timeSec).find(
                                  (l) => l.id === n.targetId,
                                ),
                              ),
                          )
                        }
                      >
                        {noteLabel(n)}
                        {n.box ? "　已框选" : ""}
                      </button>
                      {canEdit && (
                        <button
                          disabled={blocked}
                          onClick={() => act("remove", { noteId: n.id })}
                        >
                          撤销
                        </button>
                      )}
                    </div>
                    <div>{n.text}</div>
                  </div>
                ))}
                {prev && (prev.notes.length > 0 || !!prev.designNote) && (
                  <details className="jr-old">
                    <summary>
                      上一版修改意见 ·{" "}
                      {prev.notes.length + Number(!!prev.designNote)} 条
                    </summary>
                    {prev.designNote && (
                      <p>
                        {prev.stage === "sample" ? "预览" : "风格"}　
                        {prev.designNote}
                      </p>
                    )}
                    {prev.notes.map((n) => (
                      <p key={n.id}>
                        {noteLabel(n)}　{n.text}
                      </p>
                    ))}
                  </details>
                )}
              </>
            )}
          </div>
          <div className="jr-actions">
            {issue && <p role="alert">{issue}</p>}
            {adjust && last && phase === "review" ? (
              <small>也可取消微调，直接写意见给 Agent。</small>
            ) : phase === "working" ? (
              <>
                <h3>
                  {needsDesignOnly(data)
                    ? "等待更新视觉方案"
                    : recent?.decision === "revise"
                      ? "等待" + reviewName + "返修"
                      : "等待 Agent 交付 " + reviewName}
                </h3>
                <p>
                  任务已保存。若 Agent
                  没在等待，回原对话发“继续”或复制指令。新版会自动出现。
                </p>
                <Copy text={resume}>复制接续指令</Copy>
              </>
            ) : !last ? (
              <>
                <button
                  className="jr-primary"
                  disabled={busy}
                  onClick={() => switchTo("")}
                >
                  返回当前版本
                </button>
                {phase === "review" &&
                  version?.stage === "full" &&
                  !recent?.notes.length && (
                    <button
                      disabled={busy}
                      onClick={() => apply({ restore: version.id })}
                    >
                      将此版恢复为新稿
                    </button>
                  )}
              </>
            ) : phase === "review" ? (
              <>
                <p>
                  {editingDesign
                    ? "请先保存或取消当前意见。"
                    : blocked
                      ? "保存意见或取消选择后，可继续审核。"
                      : onlyStyle
                        ? "仅更新视觉方案，保留当前粗剪和时间码。"
                        : feedbackCount
                          ? "已保存的意见会一起交给 Agent，同阶段重审。"
                          : data.stage === "full"
                            ? "通过后即可导出 MP4。"
                            : data.stage === "rough" && version?.visualPlan
                              ? "通过即确认粗剪和样片方向。"
                              : "通过后才会开放下一步。"}
                </p>
                {feedbackCount ? (
                  <button
                    className="jr-return"
                    disabled={blocked}
                    onClick={() => act("revise")}
                  >
                    {onlyStyle
                      ? "只改方案，保留粗剪"
                      : "退回修改 · " + feedbackCount + " 条"}
                  </button>
                ) : (
                  <button
                    className="jr-primary"
                    disabled={blocked}
                    onClick={() => act("pass")}
                  >
                    {data.stage === "rough"
                      ? "通过，制作 15 秒样片"
                      : data.stage === "sample"
                        ? "通过，制作全片"
                        : "终审通过"}
                  </button>
                )}
              </>
            ) : phase === "approved" ? (
              <>
                <p>已通过终审，尚未导出。可稍后再决定。</p>
                <button
                  className="jr-primary"
                  disabled={busy}
                  onClick={() => act("export")}
                >
                  确认导出 MP4
                </button>
                <button disabled={busy} onClick={() => act("reopen")}>
                  继续批注
                </button>
              </>
            ) : (
              <>
                <h3>已导出本版</h3>
                <p>{data.exportedFile}</p>
                <a
                  className="jx-download"
                  download={
                    "镜序-" +
                    data.title.replace(/\.[^.]+$/, "") +
                    "-V" +
                    version?.number +
                    ".mp4"
                  }
                  href={
                    base +
                    "/" +
                    id +
                    "/media/exports/" +
                    data.exportedFile?.split("/").at(-1)
                  }
                >
                  下载 MP4
                </a>
                <Copy text={data.exportedFile!}>复制文件路径</Copy>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
