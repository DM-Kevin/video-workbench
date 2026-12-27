import { z } from "zod";
export const hex = z.string().regex(/^#[a-fA-F0-9]{6}$/);
export const CommonTemplateLayoutSchema = z
  .object({
    offsetX: z.number().min(-300).max(300),
    offsetY: z.number().min(-500).max(500),
    scale: z.number().min(0.5).max(1.5),
    safeArea: z.enum(["top", "center", "upper-mid", "lower-third"]),
    accentColor: hex,
    fontSizeScale: z.number().min(0.8).max(1.4),
    bgOpacity: z.number().min(0).max(1),
    entranceSpeed: z.enum(["snappy", "normal", "smooth"]),
  })
  .strict();
export type CommonTemplateLayout = z.infer<typeof CommonTemplateLayoutSchema>;
export const DEFAULT_LAYOUT: CommonTemplateLayout = {
  offsetX: 0,
  offsetY: 0,
  scale: 1,
  safeArea: "center",
  accentColor: "#38BDF8",
  fontSizeScale: 1,
  bgOpacity: 0.9,
  entranceSpeed: "snappy",
};

// 创作方向独立于旧工程的 stylePreset。未传入时保持原有画面，不强制任何片型。
export const VisualDirectionSchema = z
  .object({
    backdrop: z.enum(["grid", "studio", "blueprint", "solid"]).optional(),
    caption: z.enum(["spoken", "plain", "keywords"]).optional(),
    captionColor: hex.optional(),
  })
  .strict();
export type VisualDirection = z.infer<typeof VisualDirectionSchema>;
