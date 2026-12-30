import React, { useState, useRef } from "react";
import { ReviewExtras } from "./ReviewExtras";
import { StyleDemo } from "./StyleDemo";
import {
  styleLibrary,
  type VisualPlan,
  type ReviewVersion,
  type StyleEntry,
  type StyleCatalog,
} from "@workbench/schema";

function Swatches({ colors }: { colors?: string[] }) {
  if (!colors?.length) return null;
  return (
    <span className="jr-palette" aria-label={"参考配色 " + colors.join(" ")}>
      {colors.map((color) => (
        <i key={color} title={color} style={{ backgroundColor: color }} />
      ))}
    </span>
  );
}

function Guide({ guide }: { guide: NonNullable<VisualPlan["guide"]> }) {
  return (
    <dl className="jr-guide">
      {(
        [
          ["layout", "构图和文字"],
          ["motion", "动作"],
          ["rhythm", "节奏"],
          ["sound", "声音"],
          ["adapt", "换个题材"],
          ["avoid", "不适用时"],
        ] as const
      ).map(([key, label]) =>
        guide[key] ? (
          <div key={key}>
            <dt>{label}</dt>
            <dd>{guide[key]}</dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}

function at(seconds: number) {
  const min = Math.floor(seconds / 60);
  return (
    String(min).padStart(2, "0") +
    ":" +
    (seconds - min * 60).toFixed(1).padStart(4, "0")
  );
}

// 所有链接指向已核对的提交。上游后来改名、改动行号或更新星数时，这里的依据仍可定位。
function CodeEvidence({ code }: { code: NonNullable<StyleEntry["code"]> }) {
  const repo = "https://github.com/" + code.repo;
  const file = repo + "/blob/" + code.commit + "/" + code.path;
  return (
    <div className="jr-evidence">
      <small>源码观察 · 未核听原声</small>
      <a href={repo} target="_blank" rel="noopener noreferrer">
        {code.repo} ↗
      </a>
      <small>
        仓库 ★ {code.stars.toLocaleString("en-US")} · {code.license} ·{" "}
        {code.checked}
      </small>
      {code.lines.map(({ from, to, finding }) => (
        <div key={from + "-" + to}>
          <a
            href={file + "#L" + from + "-L" + to}
            target="_blank"
            rel="noopener noreferrer"
          >
            {code.path.split("/").pop()} · 第 {from}–{to} 行 ↗
          </a>
          <p>{finding}</p>
        </div>
      ))}
      <p className="jr-heard">试讲　{code.voice}</p>
      <p className="jr-heard">配声建议　{code.soundIdea}</p>
    </div>
  );
}

function StyleDetails({ entry }: { entry: StyleEntry }) {
  const { source, moments, guide, code } = entry;
  if (!guide) return null;
  return (
    <details className="jr-proof">
      <summary>
        {code
          ? "看源码、试讲与用法"
          : moments?.length
            ? "看 " + moments.length + " 处拆解与用法"
            : "查看用法"}
      </summary>
      {code && <CodeEvidence code={code} />}
      {source && (
        <div className="jr-evidence">
          <small>
            {source.basis === "notes" ? "既有看片笔记" : "看片记录"} ·{" "}
            {source.audio === "heard"
              ? "已核听"
              : source.audio === "silent"
                ? "原片静音"
                : "声音未核听"}
          </small>
          {source.url ? (
            <a href={source.url} target="_blank" rel="noopener noreferrer">
              {source.label} ↗
            </a>
          ) : (
            <p>{source.label}</p>
          )}
          {moments?.map((m, i) => (
            <div key={i}>
              <time>
                {at(m.start)} – {at(m.end)}
              </time>
              <b>{m.cue}</b>
              <p>{m.picture}</p>
              {m.sound && <p className="jr-heard">声音　{m.sound}</p>}
            </div>
          ))}
        </div>
      )}
      <Guide guide={guide} />
    </details>
  );
}

const groups = ["博主", "Remotion", "Vibe Motion"] as const;
function groupOf(entry: StyleEntry) {
  if (entry.origin !== "shared") return;
  return entry.code?.category ?? (entry.source ? "博主" : undefined);
}
function rank(entry: StyleEntry) {
  if (!entry.origin) return 5;
  if (entry.origin === "local") return 0;
  const group = groupOf(entry);
  return group ? groups.indexOf(group) + 1 : 4;
}
function categoryLabel(entry: StyleEntry) {
  if (!entry.origin) return "基础方向";
  if (entry.origin === "local") return "我的收藏";
  if (entry.code)
    return entry.code.category === "Remotion"
      ? "Remotion · 开源案例"
      : "Vibe Motion · " + entry.code.stack;
  return entry.source?.label.split(" · ")[0] ?? "共享方法";
}

export function StyleShelf({
  addToDraft,
}: { addToDraft?: (name: string) => void } = {}) {
  const [library, setLibrary] = useState<StyleCatalog>({
    cards: styleLibrary,
    pending: [],
    warnings: [],
  });
  const [keyword, search] = useState("");
  const [scope, filter] = useState("all");
  const [group, setGroup] = useState("");
  const [error, warn] = useState("");
  const latest = useRef(0);
  const panel = useRef<HTMLDetailsElement>(null);
  // 从使用说明直接打开风格库时展开并定位；审片页的内嵌库仍等用户手动展开。
  React.useEffect(() => {
    if (addToDraft || !panel.current) return;
    function focusShelf() {
      if (
        ["#styles", "#shared-styles"].includes(location.hash) &&
        panel.current
      ) {
        filter(location.hash === "#shared-styles" ? "shared" : "all");
        setGroup("");
        search("");
        panel.current.open = true;
        requestAnimationFrame(() =>
          panel.current?.scrollIntoView({ block: "start" }),
        );
      }
    }
    focusShelf();
    window.addEventListener("hashchange", focusShelf);
    return () => window.removeEventListener("hashchange", focusShelf);
  }, [addToDraft]);
  // 每次展开或刷新再读取本机风格库，保留搜索词。读失败时旧结果仍可浏览，避免用户误以为个人卡丢失。
  async function refresh() {
    const serial = ++latest.current;
    try {
      const r = await fetch("/api/jingxu/styles", { cache: "no-store" });
      const body = await r.json();
      if (!r.ok || !Array.isArray(body.cards)) throw Error();
      if (serial === latest.current) {
        setLibrary(body);
        warn("");
      }
    } catch {
      if (serial === latest.current)
        warn("本机风格库未更新，暂时显示已有方向。");
    }
  }
  const cards = [...library.cards].sort((a, b) => rank(a) - rank(b));
  const query = keyword.trim().toLowerCase();
  const shown = cards.filter(
    (c) =>
      (scope === "all" || (c.origin ?? "base") === scope) &&
      (!group || groupOf(c) === group) &&
      (!query || JSON.stringify(c).toLowerCase().includes(query)),
  );
  return (
    <details
      ref={panel}
      id={addToDraft ? undefined : "styles"}
      onToggle={(e) => {
        if (e.target === e.currentTarget && e.currentTarget.open)
          void refresh();
      }}
      className={addToDraft ? "jr-shelf jr-inline-shelf" : "jr-more jr-shelf"}
    >
      <summary>样片风格库</summary>
      <p>
        {addToDraft
          ? "点选只会写入草稿，保存前可自由修改。"
          : scope === "shared"
            ? "点播放看手法，拖动进度看细节。下方是原创无声示意，数据仅作演示。"
            : "发参考片给 Agent，说“把这条的风格收进库”。下次交粗剪时，它可以挑选、改造或原创。"}
      </p>
      <div className="jr-style-search">
        <input
          aria-label="搜索风格库"
          type="search"
          placeholder="搜教程、对比、博主或片名"
          value={keyword}
          onChange={(e) => search(e.target.value)}
        />
        <button onClick={refresh}>刷新</button>
      </div>
      <nav aria-label="风格来源">
        {(
          [
            ["all", "全部"],
            ["local", "我的"],
            ["shared", "共享"],
            ["base", "基础"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            aria-pressed={scope === id}
            onClick={() => {
              filter(id);
              setGroup("");
            }}
          >
            {label}{" "}
            {id === "all"
              ? cards.length
              : cards.filter((c) => (c.origin ?? "base") === id).length}
          </button>
        ))}
      </nav>
      {scope === "shared" && (
        <nav aria-label="共享示例分类" className="jr-example-nav">
          <button aria-pressed={!group} onClick={() => setGroup("")}>
            全部示例
          </button>
          {groups.map((g) => {
            const count = cards.filter((c) => groupOf(c) === g).length;
            return count || group === g ? (
              <button
                key={g}
                aria-pressed={group === g}
                onClick={() => setGroup(g)}
              >
                {g} {count}
              </button>
            ) : null;
          })}
        </nav>
      )}
      {error && <small role="status">{error}</small>}
      {library.warnings.map((warning, i) => (
        <small key={i}>{warning}</small>
      ))}
      {!addToDraft && library.pending.length > 0 && (
        <details className="jr-pending">
          <summary>待看片 · {library.pending.length} 条</summary>
          <p>
            这些链接还没有足够的画面证据，先保留在本机。给 Agent
            补发可看的片段就能继续。
          </p>
          {library.pending.map((p) => (
            <a
              key={p.id}
              href={p.url}
              rel="noopener noreferrer"
              target="_blank"
            >
              {p.url} ↗
            </a>
          ))}
        </details>
      )}
      {!shown.length && (
        <p>
          {scope === "local" && !query
            ? "个人库还是空的。让 Agent 收一条参考片后点刷新。"
            : "没有匹配的风格，换个词试试。"}
        </p>
      )}
      <div className="jr-card-grid">
        {shown.map((entry) => (
          <div key={entry.id} className="jr-style-item">
            <span className="jr-category">{categoryLabel(entry)}</span>
            {!addToDraft && <StyleDemo entry={entry} />}
            <div className="jr-line">
              <strong>{entry.name}</strong>
              <Swatches colors={entry.colors} />
            </div>
            <small>{entry.use}</small>
            <p>{entry.text}</p>
            <StyleDetails entry={entry} />
            {addToDraft && (
              <button
                onClick={(e) => {
                  // 写入意见草稿，让用户自己决定是否保存、何时提交。已有文字和视频批注都保留。
                  addToDraft(entry.name);
                  const shelf = e.currentTarget.closest("details");
                  if (shelf) shelf.open = false;
                  shelf?.parentElement?.querySelector("textarea")?.focus();
                }}
              >
                建议参考「{entry.name}」
              </button>
            )}
          </div>
        ))}
      </div>
    </details>
  );
}

type Props = {
  project: string;
  pause: () => void;
  version: ReviewVersion;
  plan?: VisualPlan;
  editable: boolean;
  blocked: boolean;
  draft?: string;
  change: (value?: string) => void;
  save: (text: string) => void;
};

// 展示实际交付的文字和颜色快照。旧版缺少记录时明确区分，不能按今天的库倒推一个历史方案。
export function VisualProposal({
  project,
  pause,
  version,
  plan,
  editable,
  blocked,
  draft,
  change,
  save,
}: Props) {
  const rough = version.stage === "rough";
  const attached = !!version.previews?.length;
  const subject = rough ? "风格意见" : "预览意见";
  if (!plan && !rough && !attached) return null;
  const history = version.earlierDesigns ?? [];
  const body = (
    <>
      {plan ? (
        <>
          <div className="jr-line jr-design-name">
            <strong>{plan.name}</strong>
            <Swatches colors={plan.colors} />
          </div>
          <p>{plan.text}</p>
          {plan.detail && <p className="jr-design-scene">{plan.detail}</p>}
          {plan.guide && (
            <details className="jr-proof">
              <summary>本版参考手法</summary>
              <Guide guide={plan.guide} />
            </details>
          )}
        </>
      ) : (
        <p>旧版没有附上样片构想，可请 Agent 补写。</p>
      )}
      {history.length > 0 && (
        <details className="jr-design-history">
          <summary>此前的方案 · {history.length}</summary>
          {history.map((item, i) => (
            <div key={i}>
              <p>
                {item.plan?.name}　{item.plan?.text} {item.plan?.detail}
              </p>
              <ReviewExtras
                project={project}
                pause={pause}
                items={item.previews}
              />
              <small>修改意见　{item.feedback}</small>
            </div>
          ))}
        </details>
      )}
    </>
  );
  const extra = (
    <>
      <ReviewExtras
        key={version.previews?.[0]?.path}
        project={project}
        pause={pause}
        items={version.previews}
      />
      {version.designNote && (
        <div className="jr-feedback">
          <small>{rough ? "整片风格意见" : "预览意见"}</small>
          <p>{version.designNote}</p>
        </div>
      )}
      {editable &&
        (draft === undefined ? (
          <div className="jr-design-tools">
            <button
              disabled={blocked}
              onClick={() => change(version.designNote ?? "")}
            >
              {version.designNote ? "编辑" : "提"}
              {subject}
            </button>
            {version.designNote && (
              <button disabled={blocked} onClick={() => save("")}>
                撤销{subject}
              </button>
            )}
          </div>
        ) : (
          <div className="jr-design-edit">
            {rough && (
              <StyleShelf
                addToDraft={(name) => {
                  const note = "希望参考「" + name + "」。";
                  if (!draft.includes(note))
                    change(draft + (draft ? "\n" : "") + note);
                }}
              />
            )}
            <textarea
              aria-label={rough ? "整片风格意见" : "预览意见"}
              autoFocus
              rows={3}
              value={draft}
              maxLength={1200}
              onChange={(e) => change(e.target.value)}
              placeholder={
                rough
                  ? "比如换成浅色背景，保留真实录屏，减少跳字。"
                  : "比如片头保留原声，封面标题再短一些。"
              }
            />
            {draft.length > 1200 && <small>请将意见缩短到 1200 字以内。</small>}
            <div className="jr-line">
              <button onClick={() => change()}>取消</button>
              <button
                className="jr-copy"
                disabled={!draft.trim() || draft.length > 1200}
                onClick={() => save(draft)}
              >
                保存{subject}
              </button>
            </div>
          </div>
        ))}
    </>
  );
  if (!rough)
    return (
      <>
        {plan && (
          <details className="jr-design">
            <summary>已确认的视觉方案 · {plan.name}</summary>
            {body}
          </details>
        )}
        {attached && (
          <div className="jr-design">
            <div className="jr-line">
              <h2>随样片预览</h2>
              <small>本轮一起审</small>
            </div>
            {extra}
          </div>
        )}
      </>
    );
  return (
    <div className="jr-design">
      <div className="jr-line">
        <h2>样片视觉方案</h2>
        <small>
          {plan?.styleId ? "风格库" : plan ? "原创方向" : "待补充"}
          {history.length > 0 ? " · 第 " + (history.length + 1) + " 稿" : ""}
        </small>
      </div>
      {body}
      {extra}
    </div>
  );
}
