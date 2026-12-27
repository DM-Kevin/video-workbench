import React from "react";
import type { SceneItem, TimelineProject } from "@workbench/schema";
import { STYLE_TOKENS } from "../tokens";
import { TEMPLATE_REGISTRY } from "../templates/registry";
export type AlphaProps = {
  scene: SceneItem;
  canvas: TimelineProject["meta"]["canvas"];
  assetBaseUrl?: string;
};
export function SingleSceneAlpha({ scene: s, assetBaseUrl }: AlphaProps) {
  if (!("templateId" in s)) return null;
  const C = TEMPLATE_REGISTRY[s.templateId],
    image = s.kind === "motion_broll" ? s.imageAsset?.assetPath : undefined;
  return (
    <C
      props={
        s.templateId === "screenshot_spotlight" && image
          ? { ...s.props, imagePath: image }
          : s.props
      }
      layout={s.layout}
      durationInFrames={s.endFrame - s.startFrame}
      assetBaseUrl={assetBaseUrl}
      image={image}
      transition={s.kind === "motion_broll" ? s.transitionIn : undefined}
      tokens={STYLE_TOKENS["xiaopu-dark-vibe"]}
    />
  );
}
