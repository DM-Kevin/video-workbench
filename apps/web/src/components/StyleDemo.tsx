import React, { useEffect, useState } from "react";
import type { StyleEntry } from "@workbench/schema";

// 这些小图只在风格库里解释一个动作。时间、数据和构图都是新设计的示意，
// 不读原片、不被渲染器引用，也不会随样片方案交给导演当成固定分镜。
type Scene = (t: number) => React.ReactNode;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
function ease(t: number, start: number, end: number) {
  const p = Math.max(0, Math.min(1, (t - start) / (end - start)));
  return p * p * (3 - 2 * p);
}
const white = "#f6f6f1",
  mint = "#73e6c1",
  gold = "#ffd17b",
  sky = "#88cfff",
  ink = "#172737";
function label(
  x: number,
  y: number,
  value: string,
  size = 13,
  fill = white,
  align: "start" | "middle" | "end" = "middle",
) {
  return (
    <text
      x={x}
      y={y}
      fill={fill}
      fontSize={size}
      textAnchor={align}
      fontWeight={size > 20 ? 750 : 580}
    >
      {value}
    </text>
  );
}
function box(x: number, y: number, w: number, h: number, fill: string, r = 6) {
  return <rect x={x} y={y} width={w} height={h} rx={r} fill={fill} />;
}

// 小普老师的“局部归位”。用一周安排做例子，始终保留同一张复盘卡片。
const whole: Scene = (t) => {
  const move = ease(t, 0.13, 0.58);
  return (
    <>
      <g opacity={ease(t, 0.36, 0.66)}>
        {label(19, 29, "本周日程", 14, white, "start")}
        {Array.from({ length: 21 }, (_, i) =>
          i === 9 ? null : (
            <g key={i}>
              {box(
                19 + (i % 7) * 44,
                43 + Math.floor(i / 7) * 36,
                38,
                30,
                i % 3 ? "#304560" : "#435981",
                4,
              )}
            </g>
          ),
        )}
      </g>
      <g
        transform={`translate(${mix(170, 126, move)} ${mix(84, 94, move)}) scale(${mix(3.85, 1, move)})`}
      >
        {box(-19, -15, 38, 30, sky, 4)}
        {label(0, 4, "复盘", 12, ink)}
      </g>
      <g opacity={ease(t, 0.63, 0.78)}>
        {label(320, 30, "1 / 21", 21, sky, "end")}
      </g>
    </>
  );
};

// 浙大猫学长的“差距和代价”。两条线共用一条解析曲线，折线顶点都取自它。
// 先让人看误差变小，随后在原图上强调为了缩小误差多走了几段。
const cost: Scene = (t) => {
  const pos = (i: number) => [
    24 + 292 * i,
    126 - 76 * Math.sin(i * Math.PI) ** 2 - 29 * i,
  ];
  const count = t < 0.3 ? 2 : t < 0.5 ? 4 : 8;
  const points = Array.from({ length: count + 1 }, (_, i) => pos(i / count));
  return (
    <>
      {label(22, 26, "逼近曲线", 13, white, "start")}
      {label(318, 28, count + " 段", 19, t > 0.67 ? gold : white, "end")}
      <polyline
        points={Array.from({ length: 101 }, (_, i) => pos(i / 100)).join(" ")}
        stroke="#fb8276"
        strokeWidth="5"
        fill="none"
      />
      <polyline
        points={points.join(" ")}
        fill="none"
        stroke={gold}
        strokeWidth="2"
      />
      {points.map(([cx, cy], i) => (
        <circle
          key={i}
          cx={cx}
          cy={cy}
          r={2.8 + 2.1 * ease(t, 0.55 + 0.03 * i, 0.64 + 0.03 * i)}
          fill={gold}
          stroke={ink}
          strokeWidth={1.5}
        />
      ))}
      {label(
        170,
        151,
        t > 0.67 ? "代价是分段更多" : "看两条线的距离",
        13,
        t > 0.67 ? gold : white,
      )}
    </>
  );
};

const query: Scene = (t) => {
  const out = ease(t, 0.27, 0.47),
    up = ease(t, 0.44, 0.66),
    focus = ease(t, 0.7, 0.91);
  return (
    <>
      {box(0, 0, 340, 168, "#f6f3e9", 0)}
      <g
        transform={`translate(${mix(-15, 0, out) - 18 * focus} ${mix(17, 0, out) - 14 * focus}) scale(${mix(1.7, 1, out) + 0.17 * focus})`}
      >
        {box(26, 18, 288, 35, "#dbeae2")}
        <circle
          cx="44"
          cy="34"
          r="6"
          fill="none"
          stroke="#127459"
          strokeWidth="2"
        />
        <path d="M48 39l6 6" stroke="#127459" strokeWidth="2" />
        {label(
          65,
          41,
          (t < 0.1 ? "" : t < 0.21 ? "周" : "周报") + (t < 0.33 ? "|" : ""),
          16,
          ink,
          "start",
        )}
        <g opacity={1 - ease(t, 0.34, 0.48)}>
          {label(43, 84, "例会纪要", 15, ink, "start")}
          {label(43, 114, "选题记录", 15, ink, "start")}
        </g>
        <g transform={`translate(0 ${60 * (1 - up)})`}>
          {box(26, 62, 288, 31, "#14725b")}
          {label(42, 83, "周报  /  第 12 周", 15, white, "start")}
          {label(296, 83, "↗", 18, white, "end")}
        </g>
        <path
          opacity={up}
          transform={`translate(${mix(270, 197, focus)} ${mix(136, 82, focus)})`}
          d="M0 0 L5 22 10 15 17 25 22 21 15 12 24 10Z"
          fill={ink}
          stroke="white"
          strokeWidth="1.5"
        />
      </g>
    </>
  );
};

const dots: Scene = (t) => {
  const colors = [mint, sky, gold];
  return (
    <>
      {label(20, 26, "12 条审片意见", 14, white, "start")}
      <g opacity={ease(t, 0.56, 0.73)}>
        <path d="M20 123H320" stroke="#6e8396" />
        {["字幕  6", "画面  4", "声音  2"].map((v, i) => (
          <g key={v}>{label(71 + 99 * i, 146, v, 14, colors[i])}</g>
        ))}
      </g>
      {Array.from({ length: 12 }, (_, i) => {
        const g = i < 6 ? 0 : i < 10 ? 1 : 2,
          n = i - [0, 6, 10][g],
          x = 71 + 99 * g;
        const group = ease(t, 0.12 + i * 0.009, 0.4 + i * 0.009),
          sort = ease(t, 0.47 + n * 0.024, 0.72 + n * 0.024);
        const angle = (n * 2 * Math.PI) / [6, 4, 2][g];
        const cx = mix(
          mix(63 + ((i * 5) % 6) * 43, x + 24 * Math.cos(angle), group),
          x + ((n % 2) - 0.5) * 24,
          sort,
        );
        const cy = mix(
          mix(63 + Math.floor(i / 6) * 43, 84 + 24 * Math.sin(angle), group),
          109 - Math.floor(n / 2) * 24,
          sort,
        );
        return <circle key={i} cx={cx} cy={cy} r="9" fill={colors[g]} />;
      })}
    </>
  );
};

const rewrite: Scene = (t) => {
  const strike = ease(t, 0.16, 0.33),
    rise = ease(t, 0.32, 0.49);
  return (
    <>
      {box(0, 0, 340, 168, "#f8f1e4", 0)}
      {label(22, 27, "修改留言", 13, "#8b6750", "start")}
      <path d="M22 134H318" stroke="#ccc5b9" />
      <g opacity={1 - 0.58 * rise} transform={`translate(0 ${-34 * rise})`}>
        {label(170, 95, "尽快给我", 27, ink)}
        <path
          d={`M111 88l${118 * strike} ${-5 * strike}`}
          stroke="#ba4328"
          strokeWidth="3"
        />
      </g>
      {["周五前", "交", "初稿"].map((v, i) => {
        const reveal = ease(t, 0.46 + i * 0.12, 0.58 + i * 0.12);
        return (
          <g key={v} opacity={reveal}>
            {label(
              [79, 179, 218][i],
              117 + 10 * (1 - reveal),
              v,
              30,
              i === 0 ? "#2c57bd" : ink,
              "start",
            )}
          </g>
        );
      })}
    </>
  );
};

const bars: Scene = (t) => (
  <>
    {label(19, 21, "同一份文件  /  秒", 13, white, "start")}
    <path d="M16 132H324" stroke="#8a9ab1" />
    {[8, 5, 3].map((v, i) => {
      const x = 71 + i * 99,
        value = v * ease(t, 0.05 + 0.15 * i, 0.44 + 0.15 * i),
        y = 132 - value * 10;
      return (
        <g key={i}>
          {box(x - 25, y, 50, 132 - y, i === 2 ? gold : "#8fa6ff", 3)}
          {label(x, y - 8, String(Math.round(value)), 19)}
          {label(x, 153, ["第一次", "第二次", "第三次"][i], 12, "#bed0e5")}
        </g>
      );
    })}
  </>
);

const branch: Scene = (t) => (
  <>
    {box(0, 0, 340, 168, "#f6f3e9", 0)}
    {box(98, 10, 144, 34, ink)}
    {label(170, 33, "录音有几条？", 16)}
    {["单条", "多条"].map((v, i) => {
      const x = 88 + 164 * i;
      const chosen = i === 1 && t > 0.74;
      return (
        <g key={v}>
          <path
            d={`M170 44 V58 H${x} V99`}
            fill="none"
            stroke={chosen ? "#126550" : "#899894"}
            strokeWidth="2"
            pathLength="1"
            strokeDasharray="1"
            strokeDashoffset={1 - ease(t, 0.17, 0.5)}
          />
          <g opacity={ease(t, 0.33, 0.48)}>
            {box(x - 21, 65, 42, 23, "#f6f3e9", 1)}
            {label(x, 81, v, 13, ink)}
          </g>
          <g opacity={ease(t, 0.45 + 0.09 * i, 0.6 + 0.09 * i)}>
            {box(x - 63, 99, 126, 41, chosen ? "#126550" : "#d7e4df")}
            {label(
              x,
              125,
              ["直接改名", "批量编号"][i],
              17,
              chosen ? white : ink,
            )}
          </g>
        </g>
      );
    })}
    <path
      d="M200 148H304"
      pathLength="1"
      strokeDasharray="1"
      strokeDashoffset={1 - ease(t, 0.71, 0.9)}
      stroke="#d47742"
      strokeWidth="4"
    />
  </>
);

const words: Scene = (t) => (
  <>
    {box(0, 0, 340, 168, "#ffda55", 0)}
    {label(20, 32, "看到一条消息", 15, ink, "start")}
    <path d="M21 48H319" stroke={ink} strokeWidth="1.5" />
    {["找原文", "核日期"].map((word, i) => {
      const k = ease(t, 0.14 + 0.34 * i, 0.33 + 0.34 * i);
      return (
        <g
          key={word}
          opacity={k}
          transform={`translate(${21 + 161 * i} ${(1 - k) * 23})`}
        >
          {label(0, 76, "0" + (i + 1), 13, ink, "start")}
          {label(-2, 126, word, 40, ink, "start")}
        </g>
      );
    })}
    <path
      d="M182 139l119 -3"
      stroke="#c64022"
      strokeWidth="5"
      pathLength="1"
      strokeDasharray="1"
      strokeDashoffset={1 - ease(t, 0.69, 0.85)}
    />
  </>
);

// 简化为斜投影，名称始终留在同一列。每根线的起点随对应层运动，避免指错。
const layers: Scene = (t) => (
  <>
    {["声音", "画面", "字幕"].map((word, i) => {
      const e = ease(t, 0.12 + 0.06 * (2 - i), 0.6 + 0.06 * (2 - i)),
        show = ease(t, 0.47 + 0.115 * (2 - i), 0.64 + 0.115 * (2 - i));
      const x = 169 - e * 57,
        y = 84 + (1 - i) * (6 + 40 * e),
        color = [gold, sky, mint][i];
      return (
        <g key={word}>
          <path
            d={`M${x - 88} ${y} l80 -25 98 18 v6 l-80 25 -98 -18 Z`}
            fill={color}
            opacity=".48"
          />
          <path
            d={`M${x - 88} ${y} l80 -25 98 18 -80 25 Z`}
            fill={color}
            stroke={ink}
          />
          <path
            d={`M${x - 44} ${y}l30 -10 52 9 -30 10Z`}
            fill={ink}
            opacity=".33"
          />
          <g opacity={show}>
            <path
              d={`M${x + 75} ${y - 6} H256`}
              stroke={color}
              strokeDasharray="1"
              pathLength="1"
              strokeDashoffset={1 - show}
            />
            <circle cx={x + 75} cy={y - 6} r="3.2" fill={ink} stroke={white} />
            {label(268, y, word, 16, color, "start")}
          </g>
        </g>
      );
    })}
  </>
);

const trace: Scene = (t) => {
  // 曲线的参数均匀增加时实际走过的长度并不均匀。线和头部共用同一组采样坐标。
  const points = Array.from({ length: 91 }, (_, i) => [
    36 + i * 3,
    92 + 33 * Math.sin((i * Math.PI) / 45),
  ]);
  const front = Math.floor(90 * ease(t, 0.08, 0.76)),
    [x, y] = points[front],
    exit = ease(t, 0.61, 0.9);
  const [cx, cy] = points[Math.max(0, front - 3)],
    scale = mix(1.43, 1, exit);
  return (
    <>
      <g
        transform={`translate(${(170 - cx) * (1 - exit) * 0.66} ${(84 - cy) * (1 - exit)}) translate(170 84) scale(${scale}) translate(-170 -84)`}
      >
        {Array.from({ length: 10 }, (_, i) => (
          <path
            key={i}
            d={`M${i * 40 - 30} 0v168 M0 ${i * 22} h340`}
            stroke="#ffffff13"
          />
        ))}
        <polyline
          points={points.join(" ")}
          stroke="#70859b"
          strokeDasharray="3 4"
          strokeWidth="1.5"
          fill="none"
        />
        <polyline
          points={points.slice(0, front + 1).join(" ")}
          stroke={sky}
          strokeWidth="4"
          strokeLinecap="round"
          fill="none"
        />
        {[0, 45, 90].map((index, i) => {
          const [a, b] = points[index];
          return (
            <g key={index}>
              <circle
                cx={a}
                cy={b}
                r="5"
                fill={front >= index ? sky : ink}
                stroke={white}
              />
              {label(
                a,
                b + (i === 2 ? 29 : -18),
                ["草稿", "审阅", "归档"][i],
                14,
                front >= index ? white : "#a9bed0",
              )}
            </g>
          );
        })}
        <circle cx={x} cy={y} r="12" fill={gold} opacity=".23" />
        <circle cx={x} cy={y} r="6" fill={gold} />
        <path
          opacity={exit}
          d="M-6 4L-1 9L9 -4"
          transform={`translate(306 ${mix(16, 62, exit)})`}
          fill="none"
          stroke={gold}
          strokeWidth="4"
        />
      </g>
    </>
  );
};

const demos = new Map<string, Scene>([
  ["example-to-whole", whole],
  ["gap-to-cost", cost],
  ["query-to-result", query],
  ["dots-regroup", dots],
  ["rewrite-in-place", rewrite],
  ["bars-in-sync", bars],
  ["branch-on-question", branch],
  ["phrase-by-phrase", words],
  ["layers-apart", layers],
  ["trace-and-reveal", trace],
]);

// 只在点击后播放一次，初始封面展示关键画面。暂停或筛选掉卡片时释放计时器。
// 未注册演示的共享卡照常展示文本。个人卡即使编号相同，也不能带上别人的演示。
export function StyleDemo({ entry }: { entry: StyleEntry }) {
  const draw = entry.origin === "shared" ? demos.get(entry.id) : undefined;
  const [position, setPosition] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const progress = position ?? 0.88;
  useEffect(() => {
    if (!playing) return;
    let handle: number, start: number | undefined;
    function tick(now: number) {
      start ??= now;
      const next = Math.min(1, (position ?? 0) + (now - start) / 4600);
      setPosition(next);
      if (next < 1) handle = requestAnimationFrame(tick);
      else setPlaying(false);
    }
    handle = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(handle);
  }, [playing]);
  if (!draw) return null;
  const action = playing
    ? "暂停"
    : position === 1
      ? "重播"
      : position
        ? "继续"
        : "播放";
  return (
    <div className="jr-demo">
      <svg
        role="img"
        aria-label={entry.name + "的原创示意"}
        viewBox="0 0 340 168"
      >
        {draw(progress)}
      </svg>
      <div>
        <button
          type="button"
          aria-label={action + "「" + entry.name + "」"}
          onClick={() => {
            if (!playing && (position === null || position === 1))
              setPosition(0);
            setPlaying(!playing);
          }}
        >
          {action}
        </button>
        <input
          type="range"
          min={0}
          max={1000}
          aria-label={entry.name + "的示意进度"}
          value={Math.round((position ?? 0) * 1000)}
          aria-valuetext={
            position === null
              ? "关键画面预览，播放时从头开始"
              : Math.round(position * 100) + "%"
          }
          onChange={(event) => {
            setPlaying(false);
            setPosition(Number(event.target.value) / 1000);
          }}
        />
        <small>无声示意</small>
      </div>
    </div>
  );
}
