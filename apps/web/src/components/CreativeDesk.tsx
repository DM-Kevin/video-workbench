import React, { useEffect, useRef, useState } from "react";
import { api, base } from "../api/client";
import "./creative.css";

type Asset = {
  assetPath: string;
  name: string;
  usage: string;
  role: "asset" | "cut";
  createdAt: number;
};
type Box = { x: number; y: number; width: number; height: number };
type Brief = {
  instruction: string;
  assets: string[];
  review?: { assetPath: string; timeSec: number; box?: Box };
};
type Prompt = { copyPrompt: string; taskPath: string; request: Brief };
const raw = "raw.mp4";
// 先取整至百分之一秒，再拆分分秒，避免跨分钟出现 00:60.00。提交时仍保留真实播放时刻。
const time = (sec: number) => {
  const cs = Math.round(sec * 100);
  return (
    String(Math.floor(cs / 6000)).padStart(2, "0") +
    ":" +
    ((cs % 6000) / 100).toFixed(2).padStart(5, "0")
  );
};
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

// 这里的坐标始终相对视频自身。容器只包住画面，窗口变化和横竖屏切换不改变选区含义。
export function DrawLayer({
  box,
  change,
  finish,
}: {
  box?: Box;
  change: (b?: Box) => void;
  finish: () => void;
}) {
  const start = useRef<{ x: number; y: number; id: number } | undefined>(
    undefined,
  );
  const point = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const clamp = (n: number) => Math.max(0, Math.min(1, n));
    return {
      x: clamp((e.clientX - r.left) / r.width),
      y: clamp((e.clientY - r.top) / r.height),
    };
  };
  function draw(e: React.PointerEvent<HTMLDivElement>) {
    const a = start.current;
    if (!a || e.pointerId !== a.id) return;
    const b = point(e);
    const rect = {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      width: Math.abs(a.x - b.x),
      height: Math.abs(a.y - b.y),
    };
    change(rect.width > 0 && rect.height > 0 ? rect : undefined);
    return rect.width > 0 && rect.height > 0;
  }
  return (
    <div
      data-testid="creative-draw"
      className="cd-draw"
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { ...point(e), id: e.pointerId };
        change();
      }}
      onPointerMove={draw}
      onPointerCancel={() => {
        start.current = undefined;
        change();
      }}
      onPointerUp={(e) => {
        if (start.current?.id !== e.pointerId) return;
        const done = draw(e);
        start.current = undefined;
        if (done) finish();
      }}
    >
      {box && <Selection box={box} />}
    </div>
  );
}
export function Selection({ box }: { box: Box }) {
  return (
    <span
      className="cd-rect"
      style={{
        left: box.x * 100 + "%",
        top: box.y * 100 + "%",
        width: box.width * 100 + "%",
        height: box.height * 100 + "%",
      }}
    />
  );
}

// 压缩包路径与这一次简报绑定。父组件清除结果或切换任务后组件就卸载，晚到的回复不会出现在下一版。
function Bundle({
  path,
  sourceLabel,
  request,
}: {
  path: string;
  sourceLabel: string;
  request: Brief;
}) {
  const [pending, setPending] = useState(false);
  const [file, setFile] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  async function pack() {
    setPending(true);
    setError("");
    try {
      // 保留提交简报那一刻的播放秒数、选区、意见与文件列表，不能重新读播放器或当前表单。
      const output = await api(path + "creative-bundle", request);
      setFile(output.bundlePath);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="cd-bundle">
      {file ? (
        <>
          <small>将 ZIP 传到另一台设备，解压后让 Agent 先读 START.md。</small>
          <textarea
            aria-label="压缩包路径"
            rows={3}
            readOnly
            value={file}
            onFocus={(e) => e.currentTarget.select()}
          />
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(file);
                setNotice("路径已复制");
              } catch {
                setNotice("请手动复制上方路径");
              }
            }}
          >
            复制路径
          </button>
          <span role="status">{notice}</span>
        </>
      ) : (
        <>
          <small>
            ZIP 包含{sourceLabel}、所选素材、
            {request.review ? "审核版成片、" : ""}
            简报和导演技能。文件较大，仅保存到本机。
          </small>
          <button disabled={pending} onClick={pack}>
            {pending ? "正在本机打包…" : "打包给其他设备"}
          </button>
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </div>
  );
}

// 作品在独立的媒体区保留原始声音、画幅、时长和字幕。交接只生成本地简报，不触发旧的自动执行器。
export function CreativeDesk({
  project,
  lockedFile,
  title,
  visible,
  blocked,
}: {
  project: string;
  lockedFile?: string;
  title: string;
  visible: boolean;
  blocked: boolean;
}) {
  const path = "/" + project + "/";
  const video = useRef<HTMLVideoElement>(null);
  const [items, setItems] = useState<Asset[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  // 与简报中的主片一致。已锁剪的工程可单独回看原片，但原片不重复交接。
  const source = lockedFile || raw;
  const sourceLabel = lockedFile ? "锁定粗剪" : "原片";
  const [focus, setFocus] = useState(source);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [result, setResult] = useState<Prompt>();
  const [copy, setCopy] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [usage, setUsage] = useState("");
  const [drawing, setDrawing] = useState(false);
  const [box, setBox] = useState<Box>();
  const [seconds, setSeconds] = useState(0);
  const [ready, setReady] = useState(false);
  const sequence = useRef(0);
  const promptRevision = useRef(0);
  const jump = useRef(0);
  const current = items.find((a) => a.assetPath === focus);
  const cut = current?.role === "cut";
  const src =
    base + path + "media/" + focus.split("/").map(encodeURIComponent).join("/");
  const materials = items.filter((a) => a.role === "asset");
  const versions = items
    .filter((a) => a.role === "cut")
    .sort((a, b) => a.createdAt - b.createdAt);
  const instruction = notes[cut ? focus : raw] ?? "";
  function clearPrompt() {
    promptRevision.current++;
    setResult(undefined);
    setCopy("");
  }
  function unmark() {
    setBox(undefined);
    setDrawing(false);
  }
  function preview(file = source) {
    // 多版来回对比时尽量保持观看位置，绝不把上一版的框和修改意见套给下一版。
    if (file !== focus) {
      jump.current =
        cut && items.some((a) => a.assetPath === file && a.role === "cut")
          ? (video.current?.currentTime ?? 0)
          : 0;
      setReady(false);
      setSeconds(0);
      setFocus(file);
    }
    unmark();
    clearPrompt();
    setError("");
  }
  async function refresh() {
    const ticket = ++sequence.current;
    const data: Asset[] = await api(path + "assets");
    if (ticket !== sequence.current) return;
    setItems(data);
    if (
      selected.some(
        (key) => !data.some((a) => a.role === "asset" && a.assetPath === key),
      )
    )
      clearPrompt();
    setSelected((list) =>
      list.filter((key) =>
        data.some((a) => a.role === "asset" && a.assetPath === key),
      ),
    );
    if (
      !data.some((a) => a.assetPath === focus) &&
      focus !== raw &&
      focus !== source
    )
      preview();
  }
  useEffect(() => {
    if (!visible) {
      setReady(false);
      clearPrompt();
      unmark();
      return;
    }
    refresh().catch((e) => setError(errorText(e)));
    return () => {
      sequence.current++;
    };
  }, [visible]);

  async function perform(label: string, work: () => Promise<void>) {
    setError("");
    setBusy(label);
    try {
      await work();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  }
  async function upload(files: File[], role: Asset["role"]) {
    if (!files.length) return;
    clearPrompt();
    let latest = "";
    try {
      for (const file of files) {
        const params = new URLSearchParams({
          role,
          name: file.name,
          usage: role === "asset" ? usage : "",
        });
        const { assetPath } = await api(
          path + "assets?" + params.toString(),
          file,
        );
        latest = assetPath;
        if (role === "asset") setSelected((list) => [...list, assetPath]);
      }
    } finally {
      // 批量上传中途失败，也要让已经写入的文件可见，避免用户重复添加。
      await refresh();
      if (latest) preview(latest);
    }
    if (role === "asset") setUsage("");
  }
  function uploadButton(role: Asset["role"], label: string) {
    return (
      <label className="cd-add">
        <input
          aria-label={label}
          type="file"
          multiple
          disabled={!!busy}
          accept={
            role === "cut"
              ? ".mp4"
              : ".png,.jpg,.jpeg,.webp,.mp4,.mp3,.m4a,.wav"
          }
          onChange={(e) => {
            const files = Array.from(e.currentTarget.files ?? []);
            e.currentTarget.value = "";
            void perform("正在导入", () => upload(files, role));
          }}
        />
        + {label}
      </label>
    );
  }
  function pin() {
    const player = video.current;
    if (!player) return 0;
    player.pause();
    setSeconds(player.currentTime);
    return player.currentTime;
  }
  async function create() {
    clearPrompt();
    const review = cut ? { assetPath: focus, timeSec: pin(), box } : undefined;
    const revision = promptRevision.current;
    const request: Brief = {
      instruction: instruction.trim(),
      assets: [...selected],
      review,
    };
    const prompt = await api(path + "creative-brief", request);
    if (revision === promptRevision.current) setResult({ ...prompt, request });
  }
  if (!visible) return null;
  return (
    <main className="cd" inert={blocked}>
      <section className="cd-library">
        <div className="cd-row">
          <h2>项目素材</h2>
          <button
            className="cd-link"
            disabled={!!busy}
            onClick={() => void perform("正在刷新", refresh)}
          >
            刷新
          </button>
        </div>
        <button
          className="cd-source"
          aria-pressed={focus === source}
          disabled={!!busy}
          onClick={() => preview()}
        >
          <b>{sourceLabel}</b>
          <span>{title}</span>
          <small>自动附在简报中</small>
        </button>
        {lockedFile && (
          <button
            className="cd-link"
            disabled={!!busy}
            onClick={() => preview(raw)}
          >
            查看未剪原片
          </button>
        )}
        <div className="cd-row">
          <h3>配套素材</h3>
          <span>
            {selected.length} / {materials.length} 已选
          </span>
        </div>
        {materials.map((a) => (
          <div className="cd-item" key={a.assetPath}>
            <input
              type="checkbox"
              checked={selected.includes(a.assetPath)}
              aria-label={"附上 " + a.name}
              disabled={!!busy}
              onChange={(e) => {
                setSelected(
                  e.target.checked
                    ? [...selected, a.assetPath]
                    : selected.filter((k) => k !== a.assetPath),
                );
                clearPrompt();
              }}
            />
            <button
              aria-pressed={focus === a.assetPath}
              disabled={!!busy}
              onClick={() => preview(a.assetPath)}
            >
              {a.name}
              {a.usage && <small>{a.usage}</small>}
            </button>
          </div>
        ))}
        <input
          aria-label="素材用途"
          type="text"
          placeholder="素材用途（选填）"
          disabled={!!busy}
          value={usage}
          onChange={(e) => setUsage(e.target.value)}
        />
        {uploadButton("asset", "添加素材")}
        <small>勾选图片、视频或音频，供导演选用。</small>
        <div className="cd-row">
          <h3>作品版本</h3>
          <span>{versions.length} 版</span>
        </div>
        {versions.map((v, i) => (
          <button
            className="cd-version"
            key={v.assetPath}
            disabled={!!busy}
            aria-pressed={focus === v.assetPath}
            onClick={() => preview(v.assetPath)}
          >
            <b>V{i + 1}</b>
            <span>{v.name}</span>
          </button>
        ))}
        {uploadButton("cut", "导入成片")}
        <small>保留每版 MP4 的原始画幅和声音。</small>
      </section>
      <section className="cd-monitor" inert={!!busy}>
        <div className="cd-row">
          <h2>
            {cut
              ? "成片预览"
              : current
                ? "素材预览"
                : focus === raw
                  ? "原片预览"
                  : "粗剪预览"}
          </h2>
          <span>{current?.name ?? title}</span>
        </div>
        <div className="cd-stage">
          {/\.(png|jpe?g|webp)$/i.test(focus) ? (
            <img src={src} alt={current?.name} />
          ) : /\.(mp3|wav|m4a)$/i.test(focus) ? (
            <audio src={src} controls />
          ) : (
            <div className="cd-view">
              <video
                key={focus}
                aria-label="当前视频"
                controls={!drawing}
                playsInline
                ref={video}
                src={src}
                onLoadedMetadata={(e) => {
                  const player = e.currentTarget;
                  if (jump.current > 0 && jump.current < player.duration)
                    player.currentTime = jump.current;
                  jump.current = 0;
                  setReady(true);
                }}
                onError={() => {
                  setReady(false);
                  setError("当前视频无法播放，请确认浏览器支持该编码。");
                }}
                onPlay={() => {
                  unmark();
                  if (cut) clearPrompt();
                }}
                onSeeking={() => {
                  unmark();
                  if (cut) clearPrompt();
                }}
                onTimeUpdate={(e) => setSeconds(e.currentTarget.currentTime)}
              />
              {drawing ? (
                <DrawLayer
                  box={box}
                  change={setBox}
                  finish={() => setDrawing(false)}
                />
              ) : (
                box && <Selection box={box} />
              )}
            </div>
          )}
        </div>
        {cut && (
          <div className="cd-controls">
            <time>{time(seconds)}</time>
            <button
              disabled={!!busy || !ready}
              onClick={() => {
                pin();
                setBox(undefined);
                setDrawing(!drawing);
                clearPrompt();
              }}
            >
              {drawing ? "取消框选" : box ? "重新框选" : "框选批注"}
            </button>
            {box && !drawing && (
              <button
                disabled={!!busy}
                onClick={() => {
                  unmark();
                  clearPrompt();
                }}
              >
                清除框选
              </button>
            )}
            <a href={src} download={current?.name}>
              保存此版
            </a>
          </div>
        )}
        {drawing && <small>在画面上拖动，圈出希望调整的位置。</small>}
      </section>
      <section className="cd-brief">
        <h2>{cut ? "修改意见" : "创作简报"}</h2>
        {cut ? (
          <p>
            意见将定位到 {time(seconds)}
            。可以框选局部，也可以直接写下要改动的声音或节奏。
          </p>
        ) : (
          <p>
            简报会附上{sourceLabel}和勾选的素材。镜头、动效与声音由你指定的
            Agent 自由设计。
          </p>
        )}
        <textarea
          aria-label={cut ? "修改意见" : "创作需求"}
          rows={6}
          disabled={!!busy}
          value={instruction}
          placeholder={
            cut
              ? "这里希望观众先注意什么？哪些细节需要保留？"
              : "给谁看？看完希望他们明白什么？可写参考片段或必须保留的原声。"
          }
          onFocus={() => {
            if (cut) pin();
          }}
          onChange={(e) => {
            setNotes({ ...notes, [cut ? focus : raw]: e.target.value });
            clearPrompt();
          }}
        />
        <button
          className="active"
          disabled={
            !!busy || drawing || (cut && (!ready || !instruction.trim()))
          }
          onClick={() => void perform("正在生成", create)}
        >
          {cut ? "生成修改任务" : "生成创作简报"}
        </button>
        <small>只在本机生成。复制后交给能访问本项目的 Agent。</small>
        {busy && <p role="status">{busy}…</p>}
        {error && <p role="alert">{error}</p>}
        {result && (
          <div className="cd-result">
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(result.copyPrompt);
                  setCopy("已复制");
                } catch {
                  setCopy("请手动复制下面的内容");
                }
              }}
            >
              复制给 Agent
            </button>
            <span role="status">{copy}</span>
            <textarea
              aria-label="交接内容"
              readOnly
              rows={6}
              value={result.copyPrompt}
              onFocus={(e) => e.currentTarget.select()}
            />
            <small>{result.taskPath}</small>
            <Bundle
              key={result.taskPath}
              path={path}
              sourceLabel={sourceLabel}
              request={result.request}
            />
          </div>
        )}
      </section>
    </main>
  );
}
