import type { CommonTemplateLayout } from "@workbench/schema";
export const font = '"PingFang SC", "Hiragino Sans GB", sans-serif';
export type StyleTokens = {
  font: string;
  base: string;
  glass: string;
  grid: string;
};
export const STYLE_TOKENS: Record<"xiaopu-dark-vibe", StyleTokens> = {
  "xiaopu-dark-vibe": {
    font,
    base: "#070B14",
    glass: "1px solid #ffffff38",
    grid: "#ffffff0a",
  },
};
export type CardProps = {
  props: any;
  layout: CommonTemplateLayout;
  durationInFrames: number;
  tokens: StyleTokens;
  assetBaseUrl?: string;
  image?: string;
  transition?: string;
};
export const asset = (base = "", p: string) =>
  (base.startsWith("/media-") ? window.location.origin + base : base) +
  "/" +
  (p.includes("/assets/")
    ? "assets/" + p.split("/assets/").pop()
    : p.startsWith("/")
      ? p.split("/").pop()
      : p);
