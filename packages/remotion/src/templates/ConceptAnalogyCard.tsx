import React from "react";
import { Img } from "remotion";
import { asset } from "../tokens";
import { card, shine } from "./Card";
export const ConceptAnalogyCard = card((p, c, f, k, base) => (
  <div
    style={{
      display: "grid",
      gridTemplateColumns: "1fr auto 1fr",
      alignItems: "center",
      gap: 15,
    }}
  >
    <div>
      <div style={shine(c)}>{p.leftIcon}</div>
      {p.left}
    </div>
    <div
      style={{
        color: c,
        transform: "translateX(" + Math.sin(f / 8) * 9 + "px)",
      }}
    >
      {p.arrow}
    </div>
    <div>
      <div style={shine(c)}>{p.rightIcon}</div>
      {p.right}
    </div>
  </div>
));
