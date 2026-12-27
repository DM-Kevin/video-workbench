import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame, Easing } from "remotion";

// 让音频与字幕共用一把尺。只移动波形，观众能直接读出两个起点的差值。
// 原录音第 5 秒 → 删除开头 2 秒 → 新录音第 3 秒。帧 80 正好是第二句的起点。
export function TimeShiftExample() {
  const frame = useCurrentFrame();
  const move = interpolate(frame, [50, 80], [0, 1], {
    easing: Easing.inOut(Easing.cubic),
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const reveal = interpolate(frame, [80, 91], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const x = (s: number) => 112 + 128 * s;
  const wave = x(5 - 2 * move);
  const mint = "#48e8c4",
    coral = "#ff8f78",
    dim = "#97adc9",
    ink = "#f3f7ff";
  return (
    <AbsoluteFill
      style={{
        background: "radial-gradient(ellipse at 60% 30%,#14273e,#070b14 75%)",
        color: ink,
        fontFamily: '"PingFang SC",sans-serif',
      }}
    >
      <svg
        viewBox="0 0 1080 1920"
        style={{ width: "100%", height: "100%", fontWeight: 600 }}
      >
        <g fill={ink}>
          <rect x="108" y="238" width="52" height="7" rx="3" fill={mint} />
          <text x="181" y="255" fontSize="36" fill={mint} letterSpacing={4}>
            时间轴实验
          </text>
          <text x="104" y="383" fontSize="80" fontWeight="800">
            {move === 1 ? "人声提前了两秒" : "同一句话，两个起点"}
          </text>
          <text x="110" y="477" fontSize="42" fill={dim}>
            {move === 1 ? "字幕还留在原来的位置" : "只剪口播，保留原字幕"}
          </text>
          {Array.from({ length: 7 }, (_, i) => (
            <g key={i}>
              <text
                x={x(i)}
                y="620"
                textAnchor="middle"
                fontSize="38"
                fill={i === 5 ? ink : dim}
              >
                {i}s
              </text>
              <line
                x1={x(i)}
                x2={x(i)}
                y1="649"
                y2="1090"
                stroke="#39526c"
                strokeWidth={2}
                strokeDasharray="8 9"
              />
              {i < 6 &&
                [1, 2, 3].map((j) => (
                  <path
                    key={j}
                    d={`M${x(i + j / 4)} 649v13`}
                    stroke="#657f99"
                    strokeWidth={2}
                  />
                ))}
            </g>
          ))}
          <path d="M112 649H880" stroke="#57728a" strokeWidth={2} />
          <text x="112" y="735" fontSize="38" fill={mint}>
            口播
          </text>
          <rect
            x="112"
            y="762"
            width="768"
            height="114"
            rx={12}
            fill={mint}
            fillOpacity={0.09}
          />
          <rect
            x="112"
            y="762"
            width={256 * (1 - move)}
            height="114"
            fill={coral}
            fillOpacity={0.2}
          />
          <text
            x="240"
            y="832"
            fontSize="38"
            textAnchor="middle"
            fill={coral}
            opacity={1 - Math.min(1, move * 4)}
          >
            剪掉 2 秒
          </text>
          <g transform={`translate(${wave},0)`}>
            {Array.from({ length: 13 }, (_, i) => (
              <path
                key={i}
                stroke={mint}
                strokeLinecap="round"
                strokeWidth={6}
                d={`M${i * 9 + 9} ${819 - amp(i)}v${amp(i) * 2}`}
              />
            ))}
            <path d="M0 654V887" stroke={mint} strokeWidth={4} />
            <text x="-15" y="736" fill={mint} fontSize={44} textAnchor="end">
              {move === 0 ? "5" : (5 - 2 * move).toFixed(move === 1 ? 0 : 1)} s
            </text>
          </g>
          <text x="112" y="960" fontSize="38" fill={coral}>
            字幕
          </text>
          <rect x={x(5)} y="986" width="128" height="96" rx={10} fill={coral} />
          <text
            x={x(5.5)}
            y="1050"
            fontSize="44"
            fill="#291a18"
            textAnchor="middle"
          >
            Aa
          </text>
          <path d={`M${x(5)} 913V1093`} stroke={coral} strokeWidth={4} />
          <text
            x={x(5) - 15}
            y="960"
            fill={coral}
            fontSize="44"
            textAnchor="end"
          >
            5 s
          </text>
          <g opacity={reveal}>
            <path
              d={`M${x(3)} 890V1160h256v-57`}
              fill="none"
              stroke={ink}
              strokeWidth={3}
            />
            <circle cx={x(3)} cy="1160" r="7" fill={mint} />
            <circle cx={x(5)} cy="1160" r="7" fill={coral} />
            <text
              x={x(4)}
              y={1268 + (1 - reveal) * 30}
              textAnchor="middle"
              fontSize="66"
              fontWeight="800"
            >
              字幕晚了 <tspan fill={coral}>2 秒</tspan>
            </text>
          </g>
        </g>
      </svg>
    </AbsoluteFill>
  );
}
// 固定包络而非随机柱高，保证单帧复核、并行渲染与完整播放一致。
function amp(i: number) {
  return [10, 16, 27, 41, 24, 15, 20, 36, 39, 25, 16, 9, 5][i]!;
}
