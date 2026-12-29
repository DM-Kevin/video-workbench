import { useState, useRef, useEffect } from "react";
import { TimelineProjectSchema, type TimelineProject } from "@workbench/schema";
import { api, ApiError, events, timelineRequest } from "../api/client";
export type Stage = 1 | 2 | 3 | 4;
type PendingChange = {
  action: "lock-cut" | `snapshots/${string}/rollback`;
  payload: object;
};
export function useWorkbenchStore() {
  const [project, setProject] = useState(""),
    [timeline, set] = useState<TimelineProject>(),
    [stage, change] = useState<Stage>(1),
    [selectedSceneId, select] = useState(""),
    [currentFrame, seek] = useState(0),
    [pendingTask, pending] = useState<any>(),
    [sseConnected, connect] = useState(false),
    [transcript, words] = useState<any>({ words: [] }),
    [progress, job] = useState<any>(),
    [auto, mode] = useState(false),
    [backup, keepBackup] = useState<
      TimelineProject & { pendingChange?: PendingChange }
    >(),
    [replacing, setReplacing] = useState(false),
    [conflict, warn] = useState(""),
    [snapshots, snaps] = useState<string[]>([]);
  const path = "/" + project + "/",
    timer = useRef<number>(0),
    active = useRef(""),
    sequence = useRef(0),
    transcriptSequence = useRef({ read: 0, event: 0 }),
    etag = useRef(""),
    current = useRef<TimelineProject>(undefined),
    dirty = useRef<TimelineProject>(undefined),
    blocked = useRef<ApiError>(undefined),
    changing = useRef(false),
    saving = useRef<Promise<void>>(undefined);

  function preserveConflict(e: unknown, pendingChange?: PendingChange) {
    if (!(e instanceof ApiError && e.status === 412)) throw e;
    clearTimeout(timer.current);
    blocked.current = e;
    // 粗剪勾选、回退目标尚未进入时间线，冲突时额外保留原请求，不自动重放破坏性操作。
    const draft = dirty.current ?? current.current;
    if (draft) keepBackup(pendingChange ? { ...draft, pendingChange } : draft);
    warn(e.message || "时间线已有新版本");
  }

  // 同一时间只发一个 PUT。请求未完成前保留草稿，新的编辑合并到下一笔，
  // 等上一笔返回新的 ETag 后才发送。任意一笔冲突都不得继续覆盖服务器。
  async function savePending() {
    while (dirty.current) {
      if (blocked.current) throw blocked.current;
      const draft = dirty.current;
      try {
        const saved = await timelineRequest(path, {
          draft,
          etag: etag.current,
        });
        etag.current = saved.etag;
        if (dirty.current === draft) dirty.current = undefined;
      } catch (e) {
        preserveConflict(e);
        throw e;
      }
    }
  }
  async function flush() {
    clearTimeout(timer.current);
    if (!saving.current && dirty.current)
      saving.current = savePending().finally(() => {
        saving.current = undefined;
      });
    await saving.current;
  }
  async function replaceTimeline(
    action: PendingChange["action"],
    payload: object,
  ) {
    if (
      blocked.current ||
      changing.current ||
      active.current !== project ||
      !timeline
    )
      return;
    // 先锁住当前界面，防止等待保存或转码时 SSE 把新版本号套到旧选择上。
    changing.current = true;
    setReplacing(true);
    sequence.current++;
    try {
      await flush();
      await api(path + action, payload, etag.current);
      await reload(false, true);
      if (
        action === "lock-cut" &&
        active.current === project &&
        current.current?.source.cutSegments.length
      )
        change(2);
    } catch (e) {
      preserveConflict(e, { action, payload });
    } finally {
      changing.current = false;
      setReplacing(false);
    }
  }
  function edit(t: TimelineProject) {
    if (blocked.current || changing.current) return;
    // 上传回调可能比 Agent 的更新晚到，不能用旧表单配上新版本号。
    if (timeline !== current.current || t.projectId !== active.current) {
      alert("时间线已更新，请在最新版本上重试此操作");
      return;
    }
    const parsed = TimelineProjectSchema.safeParse(t);
    if (!parsed.success) {
      alert(parsed.error.message);
      return;
    }
    sequence.current++;
    set(parsed.data);
    current.current = dirty.current = parsed.data;
    clearTimeout(timer.current);
    timer.current = window.setTimeout(
      () =>
        flush().catch((e) => {
          if (!blocked.current) alert(e);
        }),
      400,
    );
  }
  async function task(kind: string, args: object = {}) {
    await flush();
    const baseline = (await api(path + "snapshots"))[0];
    const r = await api(path + "tasks", {
      kind,
      ...args,
      runMode: auto ? "auto_api" : "agent_pack",
    });
    if (active.current !== project) return;
    pending(r.mode === "agent_pack_only" ? { ...r, baseline } : undefined);
    if (r.review) alert(JSON.stringify(r.review));
  }

  async function reload(recover = false, afterReplace = false) {
    // 文件监听可能先于 PUT 响应到达。等待保存完成，再读最新状态；
    // 请求序号同时挡住乱序返回、切换项目和读取期间产生的本地编辑。
    if (saving.current) await saving.current.catch(() => {});
    if (
      active.current !== project ||
      (changing.current && !afterReplace) ||
      ((blocked.current || dirty.current) && !recover)
    )
      return;
    const ticket = ++sequence.current;
    const [{ data, etag: next }, s] = await Promise.all([
      timelineRequest(path),
      api(path + "snapshots"),
    ]);
    if (ticket !== sequence.current) return;
    const t = TimelineProjectSchema.parse(data);
    snaps(s);
    // 刚保存的 edit 事件可能晚于任务创建，只有后续导演写回才能清除复制指令。
    pending((old: any) =>
      old && s[0] !== old.baseline && s[0]?.endsWith("_agent.json")
        ? undefined
        : old,
    );
    if (!recover && etag.current === next) return;
    if (!current.current || !t.source.cutSegments.length) {
      change(t.source.cutSegments.length ? 2 : 1);
      select(t.scenes[0]?.id ?? "");
    } else {
      select((id) =>
        t.scenes.some((s) => s.id === id) ? id : (t.scenes[0]?.id ?? ""),
      );
    }
    // 只有读到完整的最新版本后才退出冲突状态。备份仍可下载，直到用户主动关闭。
    if (recover) {
      dirty.current = blocked.current = undefined;
      warn("");
    }
    etag.current = next;
    current.current = t;
    set(t);
  }
  // 转写与时间线独立。切换项目、转写完成或 SSE 重连后，旧请求不得回写过时的进度。
  async function loadTranscript() {
    const version = transcriptSequence.current;
    const ticket = ++version.read,
      event = version.event;
    const data = await api(path + "transcript");
    if (active.current !== project || ticket !== version.read) return;
    // 读原稿的同时可能收到更新的进度，只舍弃旧进度，仍要显示原稿和媒体时长。
    const preserveStatus = event !== version.event;
    words((previous: typeof transcript) => ({
      ...data,
      transcription: preserveStatus
        ? previous.transcription
        : data.transcription,
      // 重新连接常常只改变进度。复用未变化的数组，避免编辑器把手动删留重置为系统建议。
      words:
        JSON.stringify(previous.words) === JSON.stringify(data.words)
          ? previous.words
          : data.words,
    }));
  }
  async function transcribe(
    referenceScript: string,
    engine: "tinyasr" | "whisper" = "tinyasr",
  ) {
    const starting = { phase: "extract", engine, startedAt: Date.now() };
    transcriptSequence.current.event++;
    words((old: typeof transcript) => ({ ...old, transcription: starting }));
    try {
      await api(path + "transcribe", { referenceScript, engine });
    } catch (e) {
      if (active.current !== project) return;
      if (!(e instanceof ApiError && e.status === 409)) {
        transcriptSequence.current.event++;
        words((old: typeof transcript) =>
          old.transcription === starting
            ? { ...old, transcription: { phase: "failed", error: String(e) } }
            : old,
        );
        return;
      }
    }
    // 另一页已提交时同样接上现有任务。首次点击也可能早于事件流连通。
    if (active.current === project) await loadTranscript();
  }
  useEffect(() => {
    active.current = project;
    current.current = undefined;
    etag.current = "";
    keepBackup(undefined);
    set(undefined);
    // 时间线和转写结果分两路加载，旧项目词表不得在新项目先到的画面上短暂出现。
    words({ words: [] });
    if (!project) return;
    let live = true;
    const stream = events(project);
    loadTranscript();
    reload();
    pending(undefined);
    job(undefined);
    seek(0);
    stream.onopen = () => {
      if (!live) return;
      connect(true);
      loadTranscript();
      reload();
    };
    stream.onerror = () => connect(false);
    stream.addEventListener("timeline:updated", () => reload());
    stream.addEventListener("assets:updated", () => reload());
    stream.addEventListener("job:progress", (e) => {
      if (!live) return;
      const p = JSON.parse(e.data);
      if (p.job === "transcribe") {
        if (p.progress === 1) loadTranscript();
        else {
          transcriptSequence.current.event++;
          words((old: typeof transcript) => ({ ...old, transcription: p }));
        }
        return;
      }
      job(p);
      if (p.error) alert(p.error);
    });
    return () => {
      live = false;
      transcriptSequence.current.read++;
      active.current = "";
      sequence.current++;
      clearTimeout(timer.current);
      stream.close();
      connect(false);
    };
  }, [project]);
  return {
    project,
    setProject,
    timeline,
    stage,
    change,
    selectedSceneId,
    select,
    currentFrame,
    seek,
    pendingTask,
    sseConnected,
    transcript,
    transcribe,
    progress,
    auto,
    mode,
    snapshots,
    task,
    edit,
    flush,
    path,
    reload,
    replaceTimeline,
    replacing,
    conflict,
    backup,
    dismissBackup: () => keepBackup(undefined),
  };
}
