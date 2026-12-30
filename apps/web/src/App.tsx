import { Brand } from "./components/FilmTools";
import { ReviewHome, ReviewRoom } from "./components/ReviewRoom";
import { ZodPropsInspector } from "./components/ZodPropsInspector";
import { CreativeDesk } from "./components/CreativeDesk";
import { PlayerCanvas } from "./components/PlayerCanvas";
import { Stage4QaExportPanel } from "./components/Stage4QaExportPanel";
import React, { useEffect, useState } from "react";
import { useWorkbenchStore } from "./state/useWorkbenchStore";
import { api, base, ApiError } from "./api/client";
import { AgentTaskBanner } from "./components/AgentTaskBanner";
import { StageStepper } from "./components/StageStepper";
import { Stage1TranscriptEditor } from "./components/Stage1TranscriptEditor";
import { Stage2StoryboardPanel } from "./components/Stage2StoryboardPanel";
export function App() {
  const w = useWorkbenchStore(),
    t = w.timeline,
    [list, setList] = useState<any[]>([]),
    [creative, showCreative] = useState(false),
    [path, input] = useState("");
  const reviewId = new URLSearchParams(location.search).get("review");
  useEffect(() => {
    if (reviewId) return;
    // 在 Agent 对话里建好项目后切回已打开的页面，列表也要能接上这次交片。
    const refreshList = () => {
      api().then(setList);
    };
    refreshList();
    window.addEventListener("focus", refreshList);
    const error = (e: PromiseRejectionEvent) => {
      // 手动触发的保存遇到冲突时，保留页面上的恢复入口即可，避免再弹一次相同错误。
      if (e.reason instanceof ApiError && e.reason.status === 412)
        e.preventDefault();
      else alert(e.reason);
    };
    window.addEventListener("unhandledrejection", error);
    return () => {
      window.removeEventListener("focus", refreshList);
      window.removeEventListener("unhandledrejection", error);
    };
  }, [w.project, reviewId]);
  async function open(id: string) {
    await w.flush();
    if (list.some((p) => p.projectId === id && p.review)) {
      location.assign("?review=" + encodeURIComponent(id));
      return;
    }
    w.setProject(id);
  }
  async function add(body: object) {
    // 文件流不含原名，另传文件名作为展示标题，真实落盘位置仍由服务端分配。
    const query =
      body instanceof File
        ? "?" + new URLSearchParams({ name: body.name })
        : "";
    await open((await api(query, body)).projectId);
    // 新片直接进入素材和作品区。已有项目仍可按原入口编辑时间线。
    showCreative(true);
  }
  if (reviewId) return <ReviewRoom id={reviewId} />;
  const details = t && (
    <>
      <h2>{t.meta.title}</h2>
      <p>
        {t.meta.canvas.width} × {t.meta.canvas.height}　30 FPS
      </p>
      <label>
        <input
          type="checkbox"
          checked={w.auto}
          onChange={(e) => w.mode(e.target.checked)}
        />
        启用已配置的自动执行器
      </label>
      <AgentTaskBanner task={w.pendingTask} connected={w.sseConnected} />
    </>
  );
  return (
    <>
      <header inert={!!w.conflict || w.replacing}>
        <Brand />
        {t && (
          <button
            className="creative-switch"
            aria-pressed={creative}
            onClick={() => showCreative(!creative)}
          >
            {creative ? "返回时间线" : "自由创作"}
          </button>
        )}
        {t && !creative && (
          <StageStepper
            stage={w.stage}
            change={w.change}
            locked={!!t?.source.cutSegments.length}
          />
        )}
        {t && !creative && (
          <select
            value=""
            onChange={(e) =>
              w.replaceTimeline(`snapshots/${e.target.value}/rollback`, {})
            }
          >
            <option disabled value="">
              历史快照
            </option>
            {w.snapshots.map((id) => (
              <option key={id} value={id}>
                {new Date(Number(id.split("_")[0])).toLocaleString()} ·{" "}
                {id.split("_")[1]}
              </option>
            ))}
          </select>
        )}
        <select
          aria-label="选择项目"
          value={w.project}
          onChange={(e) => open(e.target.value)}
        >
          <option value="">项目首页</option>
          {list.map((x) => (
            <option value={x.projectId} key={x.projectId}>
              {x.title} · {x.projectId.slice(0, 5)}
            </option>
          ))}
        </select>
      </header>
      {w.replacing && (
        <aside className="draft" role="status">
          正在更新项目，请稍候…
        </aside>
      )}
      {w.backup && (
        <aside className="draft" role={w.conflict ? "alert" : "status"}>
          {w.conflict
            ? "保存冲突，已暂停自动保存。" + w.conflict
            : "已加载最新版本。冲突时的草稿仍可下载，切换项目或刷新后清除。"}
          <a
            download={w.backup.projectId + "-draft.json"}
            href={
              "data:application/json;charset=utf-8," +
              encodeURIComponent(JSON.stringify(w.backup, null, 2))
            }
          >
            下载本地草稿
          </a>
          {w.conflict ? (
            <button onClick={() => w.reload(true)}>加载最新版本</button>
          ) : (
            <button onClick={w.dismissBackup}>关闭</button>
          )}
        </aside>
      )}
      {!t ? (
        <ReviewHome list={list}>
          <p>使用原来的逐字稿、自由创作和手动时间线。</p>
          <input
            placeholder="粘贴本机英文视频路径"
            value={path}
            onChange={(e) => input(e.target.value)}
          />
          <button
            className="active"
            disabled={!path}
            onClick={() =>
              add({ rawVideoPath: path, title: path.split("/").pop() })
            }
          >
            导入视频
          </button>
          <label>
            或选择本机文件
            <input
              type="file"
              accept="video/*"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) add(f);
              }}
            />
          </label>
          <a href="?lesson=1">打开横屏教学对比片 →</a>
        </ReviewHome>
      ) : (
        <>
          <CreativeDesk
            key={t.projectId + "-" + t.source.cutVideoPath}
            project={t.projectId}
            lockedFile={
              t.source.cutSegments.length
                ? t.source.cutVideoPath.split("/").pop()
                : undefined
            }
            title={t.meta.title}
            visible={creative}
            blocked={!!w.conflict || w.replacing}
          />
          {/* 保留旧编辑器的未保存逐字稿和分镜意图。切换模式时卸载播放区，避免两路人声同时播放。 */}
          <main
            className={w.stage === 1 ? "rough-layout" : undefined}
            hidden={creative}
            inert={creative || !!w.conflict || w.replacing}
          >
            {w.stage === 1 ? (
              <Stage1TranscriptEditor
                key={t.projectId + "-" + t.source.cutVideoPath}
                {...w.transcript}
                draftKey={
                  t.projectId + "/" + t.source.cutVideoPath.split("/").pop()
                }
                lockedSegments={t.source.cutSegments}
                videoSrc={
                  creative ? undefined : base + w.path + "media/raw.mp4"
                }
                waveformPath={
                  !creative && w.transcript.info?.hasAudio
                    ? w.path + "waveform"
                    : undefined
                }
                duration={w.transcript.info?.durationSec}
                onTranscribe={w.transcribe}
                onLock={(keepSegments) =>
                  w.replaceTimeline("lock-cut", { keepSegments })
                }
              >
                {details}
              </Stage1TranscriptEditor>
            ) : (
              <>
                <section>
                  <Stage2StoryboardPanel
                    key={t.projectId}
                    timeline={t}
                    edit={w.edit}
                    task={w.task}
                    select={w.select}
                    selected={w.selectedSceneId}
                  />
                </section>
                {!creative && (
                  <center>
                    {w.stage >= 3 ? (
                      <PlayerCanvas
                        timeline={t}
                        frame={w.currentFrame}
                        selected={w.selectedSceneId}
                        onFrame={w.seek}
                        task={w.task}
                      />
                    ) : (
                      <video
                        key={w.path + w.stage}
                        controls
                        src={
                          base +
                          w.path +
                          "media/" +
                          t.source.previewProxyPath.split("/").pop()
                        }
                      />
                    )}
                  </center>
                )}
                <section>
                  {details}
                  {w.stage === 3 && (
                    <ZodPropsInspector
                      timeline={t}
                      id={w.selectedSceneId}
                      edit={w.edit}
                    />
                  )}
                  {w.stage === 4 && (
                    <Stage4QaExportPanel
                      timeline={t}
                      path={w.path}
                      task={w.task}
                      flush={w.flush}
                      id={w.selectedSceneId}
                      progress={
                        w.progress?.job === "render"
                          ? w.progress.progress
                          : undefined
                      }
                    />
                  )}
                  {w.progress &&
                    !w.progress.error &&
                    w.progress.progress < 1 && (
                      <p>
                        {w.progress.job} ·{" "}
                        {Math.round(w.progress.progress * 100)}%
                      </p>
                    )}
                </section>
              </>
            )}
          </main>
        </>
      )}
    </>
  );
}
