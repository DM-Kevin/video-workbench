import React from "react";
import type { Lesson, Shot } from "@workbench/schema";
import {
  arrive,
  blue,
  box,
  Button,
  center,
  Cursor,
  Doc,
  ease,
  Folder,
  hues,
  ink,
  type Key,
  Label,
  line,
  muted,
  Panel,
  pct,
  position,
  row,
  rust,
  teal,
} from "./ui";

export type SceneProps = { data: Lesson; shot: Shot; frame: number };
const times = (s: Shot) => s.events.map((e) => e.frame);
const groups = (d: Lesson) => [...new Set(d.rows.map((r) => r.group))];
const color = (d: Lesson, g: string) => hues[groups(d).indexOf(g)];
function Start({ data: d, shot, frame: f }: SceneProps) {
  const n = d.rows.length,
    cols = n > 12 ? 5 : n > 8 ? 4 : 3,
    h = 568 / Math.ceil(n / cols);
  return (
    <Panel
      icon={<Folder />}
      title={d.folder}
      info={n + " 个项目"}
      style={{ scale: 1 + 0.018 * ease(f, 0, shot.frames) }}
    >
      <div
        style={{
          ...box(35, 136, 1658),
          display: "grid",
          gridTemplateColumns: "repeat(" + cols + ", 1fr)",
        }}
      >
        {d.rows.map((r, i) => {
          const k = ease(f, i * 1.2, i * 1.2 + 17);
          return (
            <div
              key={r.source}
              style={{
                ...center,
                flexDirection: "column",
                gap: 9,
                height: h,
                opacity: 0.78 + 0.22 * k,
                translate: "0 " + (1 - k) * 15 + "px",
                scale: 0.92 + 0.08 * k,
              }}
            >
              <Doc color={hues[i % 4]} w={Math.min(116, h * 0.52)} />
              <Label width={1590 / cols} size={n > 12 ? 29 : 36}>
                {r.source}
              </Label>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function Drag({ data: d, shot, frame: f }: SceneProps) {
  const [a, b, c, send] = times(shot),
    drops = [a, b, c];
  const path: Key[] = [[1, 550, 570]];
  const lead = Math.round(32 * d.pace),
    hold = Math.round(20 * d.pace);
  drops.forEach((hit, i) =>
    path.push(
      [hit - lead, 308, 188 + i * 92],
      [hit - hold, 308, 188 + i * 92],
      [hit, 1115, 199 + i * 93],
      [hit + 4, 1115, 199 + i * 93],
    ),
  );
  path.push([send - 5, 1510, 620]);
  const [x, y] = position(f, path),
    drag = drops.findIndex((hit) => f >= hit - hold && f < hit),
    n = drops.filter((hit) => hit <= f).length;
  const prompt = "把这 3 份文件整理成表格。";
  return (
    <>
      <Panel title={d.folder} w={692} icon={<Folder />}>
        <div style={box(30, 142, 632)}>
          {d.rows.slice(0, 5).map((r, i) => (
            <div
              key={r.source}
              style={{
                ...row,
                paddingLeft: 25,
                height: 92,
                background:
                  i === drag ? "#dceaff" : i % 2 ? "#f4f7fb" : "white",
                borderRadius: 14,
              }}
            >
              <Doc w={49} />
              <Label width={507}>{r.source}</Label>
            </div>
          ))}
        </div>
        <div style={{ ...box(60, 633), fontSize: 30, color: muted }}>
          共 {d.rows.length} 份
        </div>
      </Panel>
      <Panel x={738} w={990} title={d.left} info="新对话">
        <div
          style={{
            ...box(52, 137, 886, 554),
            border: "3px " + (drag >= 0 ? "dashed " + blue : "solid " + line),
            borderRadius: 22,
            background: drag >= 0 ? "#f1f7ff" : "white",
          }}
        />
        {!n && (
          <div style={{ ...box(60, 226, 870, 120), ...center, color: muted }}>
            ＋　拖入文件
          </div>
        )}
        {d.rows.slice(0, n).map((r, i) => (
          <div
            key={r.source}
            style={{
              ...box(86, 153 + 93 * i, 805, 90),
              ...row,
              ...arrive(f, drops[i]),
            }}
          >
            <Doc w={43} />
            {r.source}
            <b style={{ marginLeft: "auto", color: teal }}>✓</b>
          </div>
        ))}
        <div
          style={{ ...box(90, 472), color: n < 3 ? muted : ink, fontSize: 40 }}
        >
          {n < 3
            ? "输入要求…"
            : prompt.slice(0, Math.floor(prompt.length * pct(f, c, send - 7)))}
        </div>
        <div style={{ ...box(90, 598), color: muted, fontSize: 31 }}>
          {n} 份附件
        </div>
        <Button x={670} y={577} w={220} done={f >= send}>
          {f >= send ? "✓ 已发送" : "发送 ↑"}
        </Button>
      </Panel>
      {drag >= 0 && (
        <div
          style={{
            ...box(x - 45, y - 76),
            ...row,
            padding: 18,
            background: "white",
            boxShadow: "0 12px 40px #143e6555",
            borderRadius: 15,
            rotate: "-5deg",
          }}
        >
          <Doc />
          {d.rows[drag].source}
        </div>
      )}
      <Cursor
        f={f}
        path={path}
        clicks={[...drops.map((x) => x - hold), send]}
      />
    </>
  );
}

// 三处表格使用同一组值。粘贴之前连文本节点都不创建，逐帧核查可发现“先出现结果、后点击”的错误。
function Table({ data: d, shot, frame: f }: SceneProps) {
  const copy = shot.id === "copy",
    paste = shot.id === "paste",
    ledger = shot.id === "ledger";
  const [first, hit] = times(shot),
    done = f >= hit;
  const lines = [
    ledger ? [...d.fields, "分类", "副本名"] : d.fields,
    ...d.rows
      .slice(0, ledger ? 6 : 3)
      .map((r) => (ledger ? [...r.values, r.group, r.copy] : r.values)),
  ];
  const widths = ledger ? [288, 255, 278, 261, 554] : [540, 554, 542];
  const top = ledger ? 126 : 237,
    h = ledger ? 75 : 99;
  return (
    <>
      <Panel
        title={copy ? d.left : d.ledger}
        info={copy ? "对话结果" : ledger ? "明细节选" : "本地工作表"}
        icon={copy ? undefined : <Doc table w={46} color={teal} />}
      >
        {!ledger && (
          <div style={{ ...box(52, 146), ...row, fontSize: 37 }}>
            {copy
              ? "已整理 3 份附件"
              : "A1　 │　 ƒx　" + (done ? d.fields[0] : "")}
          </div>
        )}
        {copy && (
          <Button x={1380} y={120} done={done}>
            {done ? "✓ 已复制" : "复制表格"}
          </Button>
        )}
        <div
          style={{
            ...box(46, top, 1636),
            outline:
              done && !ledger
                ? "4px solid " + (copy ? blue : teal)
                : "2px solid " + line,
            borderRadius: 6,
            overflow: "hidden",
          }}
        >
          {lines.map((cells, i) => (
            <div
              key={i}
              style={{
                ...row,
                gap: 0,
                background:
                  done && (ledger ? i === 1 : true)
                    ? copy
                      ? "#e7efff"
                      : "#d6f4eb"
                    : !i && ledger
                      ? teal
                      : i % 2
                        ? "white"
                        : "#f1f5f9",
                color: !i && ledger ? "white" : ink,
                fontWeight: !i || (ledger && done && i === 1) ? 680 : 500,
              }}
            >
              {cells.map((v, j) => (
                <div
                  key={j}
                  style={{
                    ...row,
                    width: widths[j],
                    height: h,
                    padding: "0 24px",
                    borderRight: "2px solid " + line,
                    borderBottom: "2px solid " + line,
                    justifyContent: j === 2 ? "end" : "start",
                    ...(paste ? {} : arrive(f, first - 12 + i * 8)),
                  }}
                >
                  {(!paste || done) && (
                    <Label width={widths[j] - 56} size={ledger ? 33 : 40}>
                      {v}
                    </Label>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
        {paste && f >= first && !done && (
          <div
            style={{
              ...box(46, top, widths[0], h),
              border: "5px solid " + teal,
            }}
          />
        )}
        <div style={{ ...box(50, 668), fontSize: 30, color: muted }}>
          {ledger
            ? "共 " +
              d.rows.length +
              " 行　 ·　 " +
              (done ? "已选中第 1 行" : "选择一行核对原件")
            : copy
              ? "只处理了上传的附件。"
              : done
                ? "已粘贴 3 行，原文件名未变。"
                : "选择起始单元格"}
        </div>
      </Panel>
      <Cursor
        f={f}
        clicks={paste ? [first, hit] : [hit]}
        path={
          copy
            ? [
                [first, 550, 666],
                [hit - 40, 1170, 483],
                [hit - 5, 1500, 168],
              ]
            : paste
              ? [
                  [1, 917, 526],
                  [first, 243, 295],
                  [hit, 243, 295],
                  [hit + 30, 865, 496],
                ]
              : [
                  [first, 1238, 676],
                  [hit - 38, 1120, 331],
                  [hit, 206, 258],
                  [shot.frames - 12, 1239, 258],
                ]
        }
      />
    </>
  );
}

function Rename({ data: d, shot, frame: f }: SceneProps) {
  const [pick, edit, hit] = times(shot),
    done = f >= hit,
    n = d.rows.length;
  const name = d.rows[0].copy;
  return (
    <>
      <Panel title={d.folder} icon={<Folder />} info={n + " 个项目"}>
        <div style={box(40, 139, 1020)}>
          {d.rows.slice(0, 5).map((r, i) => (
            <div
              key={r.source}
              style={{
                ...row,
                height: 104,
                paddingLeft: 36,
                borderRadius: 15,
                background:
                  !i && f >= pick ? "#e1efff" : i % 2 ? "#f6f8fc" : "white",
                fontSize: 41,
              }}
            >
              <Doc />
              {i || f < edit ? (
                r.source
              ) : done ? (
                name
              ) : (
                <span
                  style={{
                    background: "white",
                    border: "3px solid " + blue,
                    padding: "4px 14px",
                    borderRadius: 6,
                  }}
                >
                  {name.slice(
                    0,
                    Math.floor(name.length * pct(f, edit, hit - 12)),
                  )}
                  │
                </span>
              )}
              {!i && f >= edit && (
                <b
                  style={{
                    ...center,
                    color: done ? teal : "white",
                    fontSize: 33,
                    marginLeft: "auto",
                    marginRight: 30,
                    width: 182,
                    height: 70,
                    background: done ? "transparent" : blue,
                    borderRadius: 12,
                  }}
                >
                  {done ? "✓ 已改名" : "确认"}
                </b>
              )}
            </div>
          ))}
        </div>
        {f >= pick && f < edit && (
          <div
            style={{
              ...box(553, 197, 342),
              ...arrive(f, pick),
              padding: 14,
              borderRadius: 18,
              boxShadow: "0 10px 50px #1a335336",
              background: "white",
            }}
          >
            {["打开", "复制", "重新命名", "显示简介"].map((v, i) => (
              <div
                key={v}
                style={{
                  padding: "9px 25px",
                  borderRadius: 10,
                  color: i === 2 && f > edit - 20 ? "white" : ink,
                  background: i === 2 && f > edit - 20 ? blue : "white",
                }}
              >
                {v}
              </div>
            ))}
          </div>
        )}
        <div
          style={{
            ...box(1114, 172, 540, 472),
            ...center,
            flexDirection: "column",
            borderRadius: 25,
            background: "#fff3eb",
          }}
        >
          <div style={{ fontSize: 35, color: rust }}>手动改名</div>
          <div style={{ fontSize: 122, fontWeight: 760, lineHeight: 1.2 }}>
            {done ? 1 : 0}
            <span style={{ fontSize: 64, color: muted }}> / {n}</span>
          </div>
          <div
            style={{
              width: 380,
              height: 16,
              borderRadius: 8,
              background: "#ecd5c4",
            }}
          >
            <div
              style={{
                width: (380 * ease(f, hit, hit + 17)) / n,
                height: 16,
                borderRadius: 8,
                background: rust,
              }}
            />
          </div>
          <b style={{ fontSize: 45, color: rust, marginTop: 12 }}>
            {"还剩 " + (n - Number(done)) + " 份"}
          </b>
        </div>
      </Panel>
      <Cursor
        f={f}
        path={[
          [4, 957, 617],
          [pick, 518, 193],
          [edit - 13, 752, 384],
          [edit, 752, 384],
          [edit + 16, 914, 196],
          [hit, 914, 196],
          [hit + 42, 1215, 554],
        ]}
        clicks={[pick, edit, hit]}
      />
    </>
  );
}

function Choose({ data: d, shot, frame: f }: SceneProps) {
  const [pick, allow] = times(shot);
  return (
    <>
      <Panel title={d.right} info="本地工作空间">
        <div
          style={{
            ...box(45, 135, 612, 565),
            ...center,
            flexDirection: "column",
            background: "#f1f7fb",
            borderRadius: 18,
          }}
        >
          <Folder w={256} color={blue} open={ease(f, pick, pick + 15)} />
          <b>{d.folder}</b>
          <span style={{ color: muted }}>{d.rows.length} 份文件</span>
        </div>
        <b style={{ ...box(743, 189), fontSize: 46 }}>选择可访问的文件夹</b>
        <div
          style={{
            ...box(743, 292, 906, 118),
            ...row,
            padding: "0 36px",
            border: "3px solid " + (f >= pick ? teal : line),
            background: f >= pick ? "#e2f6ef" : "white",
            borderRadius: 18,
          }}
        >
          <Folder />
          {d.folder}
          {f >= pick && <b style={{ marginLeft: "auto", color: teal }}>✓</b>}
        </div>
        <div style={{ ...box(743, 462), fontSize: 34, color: muted }}>
          仅此文件夹及其子目录
        </div>
        <Button done={f >= allow}>
          {f >= allow ? "✓ 已允许" : "允许访问"}
        </Button>
      </Panel>
      <Cursor
        f={f}
        path={[
          [8, 844, 575],
          [pick - 8, 1050, 350],
          [pick + 25, 1050, 350],
          [allow - 12, 1535, 651],
        ]}
        clicks={[pick, allow]}
      />
    </>
  );
}
function Prompt({ data: d, shot, frame: f }: SceneProps) {
  const cues = times(shot),
    sent = f >= cues[3];
  const lines = [
    "读完文件，先列出原名、副本名和分类。",
    "等我确认后，再按分类另存副本，保留原件。",
    "把" + d.fields.join("、") + "写入台账。",
  ];
  return (
    <>
      <Panel title={d.right} info="新任务">
        <div
          style={{
            ...box(56, 146, 1616, 556),
            border: "3px solid " + (sent ? teal : line),
            borderRadius: 25,
          }}
        />
        <div style={{ ...box(106, 198), ...row, color: teal }}>
          <Folder w={55} />
          {d.folder}
        </div>
        {lines.map((s, i) => {
          const k = pct(f, cues[i], cues[i + 1] - 10);
          return (
            <div
              key={i}
              style={{
                ...box(110, 295 + i * 94),
                fontWeight: 630,
                color: i === 1 ? teal : ink,
              }}
            >
              <Label width={1495} size={51}>
                {s.slice(0, Math.round(s.length * k)) +
                  (k > 0 && k < 1 ? "│" : "")}
              </Label>
            </div>
          );
        })}
        <Button x={1356} y={587} done={sent}>
          {sent ? "✓ 已发送" : "发送 ↑"}
        </Button>
      </Panel>
      <Cursor
        f={f}
        path={[
          [cues[3] - 35, 1150, 519],
          [cues[3] - 5, 1487, 623],
        ]}
        clicks={[cues[3]]}
      />
    </>
  );
}

function Scan({ data: d, shot, frame: f }: SceneProps) {
  const [start, finish, open] = times(shot),
    n = d.rows.length;
  const progress = pct(f, start, finish),
    read = Math.floor(n * progress),
    cols = n > 12 ? 10 : Math.min(6, n);
  return (
    <>
      <Panel title={d.right} info={d.folder}>
        <div
          style={{
            ...box(76, 149, 1576),
            ...row,
            fontSize: 42,
            fontWeight: 630,
          }}
        >
          {read === n ? "读取完成" : "读取文件内容"}
          <span style={{ marginLeft: "auto", color: teal }}>
            {read} / {n}
          </span>
        </div>
        <div
          style={{
            ...box(76, 229, 1576, 15),
            borderRadius: 12,
            background: line,
          }}
        >
          <div
            style={{
              width: progress * 100 + "%",
              height: "100%",
              background: teal,
              borderRadius: 12,
            }}
          />
        </div>
        <div
          style={{
            ...box(76, 274, 1576, 280),
            display: "grid",
            gridTemplateColumns: "repeat(" + cols + ",1fr)",
          }}
        >
          {d.rows.map((r, i) => (
            <div
              key={r.source}
              style={{
                ...center,
                position: "relative",
                opacity: i <= read ? 1 : 0.25,
                scale: i === read ? 1.13 : 1,
              }}
            >
              <Doc w={n > 6 ? 85 : 125} color={i < read ? teal : blue} />
              {i < read && (
                <div
                  style={{
                    ...center,
                    position: "absolute",
                    background: teal,
                    color: "white",
                    width: 46,
                    height: 46,
                    borderRadius: 30,
                    margin: "55px 0 0 55px",
                  }}
                >
                  ✓
                </div>
              )}
            </div>
          ))}
        </div>
        <div
          style={{
            ...box(76, 583, 1576, 94),
            ...center,
            fontSize: 39,
            fontWeight: 600,
            color: teal,
            background: "#e5f6f0",
            borderRadius: 15,
          }}
        >
          {f >= open
            ? "✓ 已打开　"
            : read === n
              ? "抽看第一份　"
              : "正在读取　"}
          {d.rows[read % n].source}
        </div>
      </Panel>
      <Cursor
        f={f}
        path={[
          [finish, 1403, 480],
          [open - 6, 1021, 637],
        ]}
        clicks={[open]}
      />
    </>
  );
}

function Match({ data: d, shot, frame: f }: SceneProps) {
  const r = d.rows[0],
    values = [...r.values, r.group],
    fields = [...d.fields, "分类"],
    events = times(shot);
  const verify = shot.id === "verify",
    finished = verify && f >= events[4];
  return (
    <>
      {[0, 1].map((i) => (
        <Panel
          key={i}
          x={i * 964}
          w={764}
          title={i ? (verify ? d.ledger : d.right) : r.source}
          icon={<Doc w={45} table={!!i} color={i ? teal : blue} />}
        >
          <b style={{ ...box(47, 135), fontSize: 41 }}>
            {i ? (verify ? "台账 · 第 1 行" : "提取的字段") : "原始文件"}
          </b>
          {values.map((v, j) => {
            const hit = events[j],
              shown = f >= hit;
            return (
              <div
                key={j}
                style={{
                  ...box(39, 226 + j * 100, 686, 88),
                  ...row,
                  padding: "0 24px",
                  background:
                    f >= hit - 13 && !i
                      ? "#fff2c8"
                      : shown && i
                        ? "#e0f6ef"
                        : "#f5f8fb",
                  borderRadius: 12,
                }}
              >
                <span style={{ width: 218, color: muted }}>
                  <Label width={207} size={34}>
                    {fields[j]}
                  </Label>
                </span>
                {(!i || shown || verify) && (
                  <span
                    style={{ fontWeight: 650, color: shown && i ? teal : ink }}
                  >
                    <Label width={330} size={40}>
                      {v}
                    </Label>
                  </span>
                )}
                {shown && !!i && (
                  <b
                    style={{
                      marginLeft: "auto",
                      color: teal,
                      ...arrive(f, hit),
                    }}
                  >
                    ✓
                  </b>
                )}
              </div>
            );
          })}
          <div
            style={{
              ...box(54, 657),
              fontSize: 31,
              fontWeight: 620,
              color: finished ? teal : muted,
            }}
          >
            {finished
              ? i
                ? "其余 " + (d.rows.length - 1) + " 份仍需核对"
                : "抽查 1 份相符"
              : i
                ? verify
                  ? "按字段逐项比对"
                  : "根据内容填写"
                : "保留原件"}
          </div>
        </Panel>
      ))}
      <svg width={200} height={730} style={box(764, 0)}>
        {values.map((_, j) => {
          const k = ease(f, events[j] - 13, events[j]),
            x = 22 + 153 * k;
          return (
            <g
              key={j}
              transform={"translate(0 " + (270 + j * 100) + ")"}
              opacity={k}
            >
              <path
                d={"M22 0H" + x + "m-17 -16l17 16 -17 16"}
                stroke={teal}
                strokeWidth={8}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </g>
          );
        })}
      </svg>
    </>
  );
}

function Approve({ data: d, shot, frame: f }: SceneProps) {
  const events = times(shot),
    hit = events[3],
    done = f >= hit,
    active = f < events[0] ? -1 : f < events[1] ? 0 : f < events[2] ? 1 : 2;
  const items = [
    ["原文件名", "副本名", "存入目录"],
    ...d.rows.slice(0, 4).map((r) => [r.source, r.copy, r.group]),
  ];
  return (
    <>
      <Panel
        title={d.right}
        info={"预览 " + (items.length - 1) + " / " + d.rows.length + " 份"}
      >
        <div
          style={{
            ...box(48, 126, 1632),
            border: "2px solid " + line,
            borderRadius: 16,
            overflow: "hidden",
          }}
        >
          {items.map((cells, i) => (
            <div key={i} style={{ ...row, gap: 0, ...arrive(f, i * 6) }}>
              {cells.map((v, j) => (
                <div
                  key={j}
                  style={{
                    ...row,
                    background:
                      i === 0
                        ? "#edf2f6"
                        : j === active && !done
                          ? "#fff4d5"
                          : done
                            ? "#e0f6ef"
                            : i % 2
                              ? "white"
                              : "#f6f9fb",
                    paddingLeft: 25,
                    width: [610, 610, 410][j],
                    height: i ? 92 : 76,
                    borderBottom: "2px solid " + line,
                    fontWeight: i ? 520 : 650,
                    color: j === 1 && i ? teal : ink,
                  }}
                >
                  {j === 2 && !!i && <Folder w={52} color={color(d, v)} />}
                  <Label width={j === 2 ? 288 : 553} size={36}>
                    {v}
                  </Label>
                </div>
              ))}
            </div>
          ))}
        </div>
        <span
          style={{ ...box(58, 632), fontSize: 34, color: done ? teal : muted }}
        >
          保留全部原件　·　{done ? "开始另存副本" : "等待确认，尚未写入"}
        </span>
        <Button done={done}>{done ? "✓ 已确认" : "确认执行 →"}</Button>
      </Panel>
      <Cursor
        f={f}
        path={[
          [3, 176, 535],
          [events[0], 363, 275],
          [events[1] - 37, 418, 461],
          [events[1], 901, 271],
          [events[2] - 47, 927, 465],
          [events[2], 1487, 270],
          [hit - 47, 1487, 459],
          [hit - 5, 1537, 650],
        ]}
        clicks={[hit]}
      />
    </>
  );
}

function Archive({ data: d, shot, frame: f }: SceneProps) {
  const gs = groups(d),
    n = d.rows.length,
    events = times(shot),
    count = events.filter((hit) => f >= hit).length;
  const cols = Math.min(5, Math.ceil(n / 3) + 1),
    cellH = Math.min(150, 345 / Math.ceil(n / cols));
  const origin = (i: number) => [
      119 + (i % cols) * 119,
      289 + Math.floor(i / cols) * cellH,
    ],
    dest = (g: string) => [1207, 238 + gs.indexOf(g) * 104];
  const current = d.rows[Math.max(0, count - 1)];
  return (
    <Panel
      title={d.folder}
      icon={<Folder />}
      info={count === n ? "副本已归档" : "正在另存副本"}
    >
      <b style={{ ...box(79, 146), fontSize: 36 }}>原件保留　{n} 份</b>
      <b style={{ ...box(1157, 121), fontSize: 36 }}>分类目录</b>
      <svg width={1728} height={562} style={box(0, 0)}>
        {gs.map((g) => (
          <path
            key={g}
            d={"M652 369 C 900 369 940 " + dest(g)[1] + " 1160 " + dest(g)[1]}
            fill="none"
            stroke={color(d, g)}
            opacity={0.46}
            strokeWidth={4}
            strokeDasharray="6 12"
          />
        ))}
      </svg>
      {gs.map((g) => (
        <div key={g} style={{ ...box(1160, dest(g)[1] - 47, 505, 94), ...row }}>
          <Folder
            color={color(d, g)}
            open={current.group === g && count ? 1 : 0}
            w={90}
          />
          <Label width={258} size={37}>
            {g}
          </Label>
          <b style={{ marginLeft: "auto", color: color(d, g) }}>
            {d.rows.slice(0, count).filter((r) => r.group === g).length}
          </b>
        </div>
      ))}
      {d.rows.map((r, i) => {
        const [x, y] = origin(i),
          [X, Y] = dest(r.group),
          hit = events[i],
          p = pct(f, hit - Math.round(shot.frames * 0.108), hit),
          k = ease(p, 0, 1);
        // 原件始终留在左边，只有副本沿曲线移动，到达目标目录当帧才增加对应计数。
        return (
          <React.Fragment key={r.source}>
            <div
              style={{ ...box(x - 35, y - 41), opacity: f >= hit ? 0.54 : 1 }}
            >
              <Doc w={61} />
            </div>
            {p > 0 && p < 1 && (
              <div
                style={{
                  ...box(
                    x + (X - x) * k - 34,
                    y + (Y - y) * k - 76 * Math.sin(Math.PI * k) - 40,
                  ),
                  rotate: (k - 0.5) * 18 + "deg",
                }}
              >
                <Doc w={72} color={color(d, r.group)} />
              </div>
            )}
          </React.Fragment>
        );
      })}
      <div
        style={{
          ...box(53, 603, 1622, 93),
          ...row,
          padding: "0 34px",
          background: "#e0f5ef",
          color: teal,
          fontWeight: 650,
          borderRadius: 16,
        }}
      >
        <Label width={1356} size={36}>
          {count ? current.source + "　→　" + current.copy : "准备另存副本"}
        </Label>
        <span style={{ marginLeft: "auto" }}>
          {count} / {n}
        </span>
      </div>
    </Panel>
  );
}

function Directory({ data: d, shot, frame: f }: SceneProps) {
  const [open, find, click] = times(shot),
    g = d.rows[0].group;
  return (
    <>
      <Panel
        title={d.folder + "　/　分类副本"}
        icon={<Folder />}
        info="本地文件"
      >
        <div
          style={{
            ...box(0, 92, 695, 648),
            background: "#f4f7fa",
            padding: "33px 42px",
          }}
        >
          {groups(d).map((v, i) => (
            <div
              key={v}
              style={{
                ...row,
                height: 105,
                paddingLeft: 28,
                borderRadius: 14,
                background: !i && f >= open ? "#dcedff" : "transparent",
              }}
            >
              <Folder
                w={79}
                color={color(d, v)}
                open={i ? 0 : ease(f, open, open + 15)}
              />
              {v}
            </div>
          ))}
          <div
            style={{
              ...box(42, 492, 600, 104),
              ...row,
              paddingLeft: 24,
              borderRadius: 16,
              background: f >= click ? "#d6f3e6" : "white",
              color: teal,
              fontWeight: 650,
            }}
          >
            <Doc w={55} table color={teal} />
            <Label width={480}>{d.ledger}</Label>
          </div>
        </div>
        {f >= open && (
          <div style={{ ...box(755, 147, 912), ...arrive(f, open) }}>
            <b>{g}　·　副本节选</b>
            {d.rows
              .filter((r) => r.group === g)
              .slice(0, 4)
              .map((r, i) => (
                <div
                  key={i}
                  style={{
                    ...box(0, 92 + i * 106, 915, 102),
                    ...row,
                    paddingLeft: 20,
                    borderRadius: 15,
                    background: !i && f >= find ? "#fff2cf" : "white",
                    ...arrive(f, open + i * 5),
                  }}
                >
                  <Doc />
                  {r.copy}
                </div>
              ))}
          </div>
        )}
      </Panel>
      <Cursor
        f={f}
        path={[
          [4, 554, 484],
          [open, 225, 179],
          [find, 1204, 287],
          [click - 51, 1204, 287],
          [click - 5, 416, 635],
        ]}
        clicks={[open, click]}
      />
    </>
  );
}
const scenes: Record<string, React.FC<SceneProps>> = {
  start: Start,
  drag: Drag,
  copy: Table,
  paste: Table,
  rename: Rename,
  choose: Choose,
  prompt: Prompt,
  scan: Scan,
  extract: Match,
  approve: Approve,
  archive: Archive,
  folder: Directory,
  ledger: Table,
  verify: Match,
};
export function LessonScene(props: SceneProps) {
  const C = scenes[props.shot.id];
  return <C {...props} />;
}
