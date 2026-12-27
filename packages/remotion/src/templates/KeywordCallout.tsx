import React from "react";
import { Img } from "remotion";
import { asset } from "../tokens";
import { card, shine } from "./Card";
export const KeywordCallout = card((p, c, f, k, base) => (
  <div style={{ textAlign: "left" }}>
    <span style={{ color: c }}>{p.icon}　</span>
    {p.keyword}
    <div style={{ fontSize: ".65em", marginTop: 20, color: "#bfd1e9" }}>
      {p.description}
    </div>
  </div>
));
