import React from "react";
import { Img } from "remotion";
import { asset } from "../tokens";
import { card, shine } from "./Card";
export const ComparisonSplit = card((p, c, f, k, base) => (
  <div style={{ display: "flex", gap: 20 }}>
    {["left", "right"].map((s) => (
      <div
        key={s}
        style={{
          flex: 1,
          padding: 24,
          borderRadius: 28,
          background: p.winner === s ? c + "30" : "#ffffff0a",
          color: p.winner === s ? c : "#cdd7e8",
        }}
      >
        {p[s + "Title"]}
        {p[s + "Points"].map((v: string, i: number) => (
          <p key={i} style={{ fontSize: ".66em" }}>
            · {v}
          </p>
        ))}
      </div>
    ))}
  </div>
));
