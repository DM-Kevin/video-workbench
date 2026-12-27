import React from "react";
import { Img } from "remotion";
import { asset } from "../tokens";
import { card, shine } from "./Card";
import { formatMetricValue } from "../motion";
export const DataMetricCard = card((p, c, f, k, base) => (
  <>
    <div
      style={{
        ...shine(c),
        // 等宽数字避免滚动计数时宽度来回抖动，且按目标精度取整不出现半截小数。
        fontVariantNumeric: "tabular-nums",
      }}
    >
      {formatMetricValue(p.value, Math.min(k, 1))}
      {p.unit}
    </div>
    <small>对照值　{p.comparison}</small>
    <div
      style={{
        height: 200,
        display: "flex",
        alignItems: "end",
        gap: 14,
        margin: "30px 0",
      }}
    >
      {p.bars.map((v: number, i: number) => (
        <div
          key={i}
          style={{
            flex: 1,
            height: 6 + ((190 * v) / Math.max(...p.bars, 1)) * k,
            background: "linear-gradient(" + c + "," + c + "22)",
            borderRadius: 10,
          }}
        />
      ))}
    </div>
    <div style={{ fontSize: ".48em" }}>{p.source}</div>
  </>
));
