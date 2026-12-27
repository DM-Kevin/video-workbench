import React from "react";
import { Img } from "remotion";
import { asset } from "../tokens";
import { card, shine } from "./Card";
export const CtaOutroCard = card((p, c, f, k, base) => (
  <>
    <div
      style={{
        ...shine(c),
        transform: "translateY(" + Math.sin(f / 6) * 12 + "px)",
      }}
    >
      {p.icon}
    </div>
    <div
      style={{
        background: c,
        color: "#071020",
        padding: 18,
        borderRadius: 80,
        margin: "30px 0",
      }}
    >
      {p.action}
    </div>
    <small>{p.subtitle}</small>
  </>
));
