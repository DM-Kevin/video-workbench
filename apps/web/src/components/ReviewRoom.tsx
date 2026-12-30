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
        <small>镜序　/　审片工作台</small>
        <h1>把口播交给 Agent</h1>
        <p>
          发一次原片路径。先听 Agent
          讲样片怎么设计，再打开同一个链接看片、标注意见。
        </p>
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
  const canEdit = last && data?.phase === "review" && !busy;
  // 每次返回的是独立的不可变影片。轮询只更新流程状态，不能让延迟返回的旧数据回滚审片意见。
  const accept = (next: ReviewState) =>
    load((old) => (!old || next.revision > old.revision ? next : old));
  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const next = await api(path);
        if (active) {
          accept(next);
          warn((e) => (e.startsWith("连接失败") ? "" : e));
        }
      } catch (e) {
        if (active) warn("连接失败 · " + message(e));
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
    const saved = restore.current;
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
    draw(false);
    setBox(undefined);
    display(b);
  }
  function switchTo(id: string) {
    if (id === picked) return;
    if (
      (draft.trim() || designDraft?.text.trim()) &&
      !confirm("当前批注还没保存，放弃这段草稿并切换？")
    )
      return;
    write("");
    writeDesign(undefined);
    restore.current = current.current;
    select(id);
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
    blocked = busy || !!draft.trim() || drawing || !!box || !!designDraft,
    feedbackCount = notes.length + Number(!!version?.designNote);
  const onlyStyle = !!version?.designNote && !notes.length;
  const resume =
    "请用镜序审片技能继续项目 " +
    id +
    "。先在镜序根目录运行 pnpm --silent jingxu status " +
    id +
    "，读取本轮阶段、视觉方案、全部批注和已通过的工程。若有 designCommand，只更新文字方案，保留原粗剪。交回后等我审核。";
  const prev =
    last && recent
      ? data.versions
          .slice(0, -1)
          .reverse()
          .find((v) => v.stage === recent.stage)
      : undefined;
  const duration = check?.durationSec || 1;
  const src = version ? base + path + "/" + version.id + "/media" : undefined;
  return (
    <div className="jr jr-room">
      <div className="jr-top">
        <a href="/" title="返回项目首页">
          <b>◩</b> 镜序
        </a>
        <div className="jr-title" title={data.title}>
          {data.title}
        </div>
        <div className="jr-progress">
          {["粗剪", "15 秒样片", "全片终审", "导出"].map((t, i) => (
            <span
              key={t}
              className={i === index ? "now" : i < index ? "done" : ""}
            >
              <i>{i < index ? "✓" : i + 1}</i>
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
            <h2>审片版本</h2>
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
                key={v.id}
                onClick={() => switchTo(v.id === recent?.id ? "" : v.id)}
              >
                <span>
                  <b>{label(v)}</b>
                  <time>{clockTime(v.check.durationSec)}</time>
                </span>
                <small>
                  {v.decision === "pass"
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
          <Materials project={id} />
        </div>
        <div className="jr-player">
          <div className="jr-line">
            <h2>{version ? label(version) : "等待第一版"}</h2>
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
                      "min(100%, calc((100dvh - 398px) * " +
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
                {notes.map((n) => (
                  <button
                    title={n.text}
                    aria-label={"定位批注 " + stamp(n.timeSec)}
                    style={{ left: (100 * n.timeSec) / duration + "%" }}
                    key={n.id}
                    onClick={() => seek(n.timeSec, n.box)}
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
                    −1 帧
                  </button>
                  <button
                    title="下一帧"
                    onClick={() =>
                      seek(Math.min(duration, time + 1 / check.fps))
                    }
                  >
                    +1 帧
                  </button>
                </div>
                {canEdit && (
                  <button
                    disabled={!!designDraft}
                    className={drawing ? "marked" : ""}
                    onClick={() => {
                      pause();
                      display(undefined);
                      setBox(undefined);
                      draw(!drawing);
                    }}
                  >
                    {drawing ? "取消框选" : box ? "重新框选" : "框选批注"}
                  </button>
                )}
              </div>
              <div className="jr-check">
                <div className="jr-line">
                  <h3>本版体检</h3>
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
            {version && (
              <VisualProposal
                key={version.id}
                version={version}
                plan={
                  version.stage === "rough"
                    ? version.visualPlan
                    : currentPlan(data)
                }
                editable={canEdit && version.stage === "rough"}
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
                记录已更新，请核对旧的风格草稿后再提交。{designDraft.text}
                <button onClick={() => writeDesign(undefined)}>关闭草稿</button>
              </p>
            )}
            <div className="jr-line">
              <h2>审片批注</h2>
              <small>{notes.length} 条</small>
            </div>
            {version?.summary && (
              <p className="jr-summary">{version.summary}</p>
            )}
            {canEdit && !designDraft && (
              <div className="jr-editor">
                <div className="jr-line">
                  <time>{stamp(time)}</time>
                  {box ? (
                    <button onClick={() => setBox(undefined)}>移除框选</button>
                  ) : (
                    <small>
                      {drawing ? "在画面上拖动" : "写意见时自动暂停"}
                    </small>
                  )}
                </div>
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
                  disabled={stale || !draft.trim() || drawing}
                  onClick={() => {
                    pause();
                    act("note", {
                      text: draft,
                      timeSec: Math.min(current.current, duration),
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
                  <button onClick={() => seek(n.timeSec, n.box)}>
                    {stamp(n.timeSec)}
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
                {prev.designNote && <p>风格　{prev.designNote}</p>}
                {prev.notes.map((n) => (
                  <p key={n.id}>
                    {stamp(n.timeSec)}　{n.text}
                  </p>
                ))}
              </details>
            )}
          </div>
          <div className="jr-actions">
            {issue && <p role="alert">{issue}</p>}
            {phase === "working" ? (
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
              <button className="jr-primary" onClick={() => switchTo("")}>
                返回当前版本
              </button>
            ) : phase === "review" ? (
              <>
                <p>
                  {editingDesign
                    ? "请先保存或取消风格意见。"
                    : blocked
                      ? "请先保存批注或清空草稿。"
                      : onlyStyle
                        ? "仅更新视觉方案，保留当前粗剪和时间码。"
                        : feedbackCount
                          ? "已保存的意见会一起交给 Agent，同阶段重审。"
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
