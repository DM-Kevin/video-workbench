import React from "react";
import {
  styleLibrary,
  type VisualPlan,
  type ReviewVersion,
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

export function StyleShelf({
  addToDraft,
}: { addToDraft?: (name: string) => void } = {}) {
  return (
    <details
      className={addToDraft ? "jr-shelf jr-inline-shelf" : "jr-more jr-shelf"}
    >
      <summary>样片风格库 · {styleLibrary.length} 个方向</summary>
      <p>
        {addToDraft
          ? "点选只会写入草稿，保存前可自由修改。"
          : "可以告诉 Agent 你喜欢哪种处理，也可以让它从这期素材出发重新设计。"}
      </p>
      <div>
        {styleLibrary.map((entry) => (
          <div key={entry.id} className="jr-style-item">
            <div className="jr-line">
              <strong>{entry.name}</strong>
              <Swatches colors={entry.colors} />
            </div>
            <small>{entry.use}</small>
            <p>{entry.text}</p>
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
  version,
  plan,
  editable,
  blocked,
  draft,
  change,
  save,
}: Props) {
  const rough = version.stage === "rough";
  if (!plan && !rough) return null;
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
              <small>修改意见　{item.feedback}</small>
            </div>
          ))}
        </details>
      )}
      {version.designNote && (
        <div className="jr-feedback">
          <small>整片风格意见</small>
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
              {version.designNote ? "编辑风格意见" : "提风格意见"}
            </button>
            {version.designNote && (
              <button disabled={blocked} onClick={() => save("")}>
                撤销风格意见
              </button>
            )}
          </div>
        ) : (
          <div className="jr-design-edit">
            <StyleShelf
              addToDraft={(name) => {
                const note = "希望参考「" + name + "」。";
                if (!draft.includes(note))
                  change(draft + (draft ? "\n" : "") + note);
              }}
            />
            <textarea
              aria-label="整片风格意见"
              autoFocus
              rows={3}
              value={draft}
              maxLength={1200}
              onChange={(e) => change(e.target.value)}
              placeholder="比如换成浅色背景，保留真实录屏，减少跳字。"
            />
            {draft.length > 1200 && <small>请将意见缩短到 1200 字以内。</small>}
            <div className="jr-line">
              <button onClick={() => change()}>取消</button>
              <button
                className="jr-copy"
                disabled={!draft.trim() || draft.length > 1200}
                onClick={() => save(draft)}
              >
                保存风格意见
              </button>
            </div>
          </div>
        ))}
    </>
  );
  if (!rough)
    return (
      <details className="jr-design">
        <summary>已确认的视觉方案 · {plan?.name}</summary>
        {body}
      </details>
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
    </div>
  );
}
