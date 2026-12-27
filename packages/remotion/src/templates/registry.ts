import { SignalPath } from "./SignalPath";
import { HookTitleCard } from "./HookTitleCard";
import { KeywordCallout } from "./KeywordCallout";
import { ConceptAnalogyCard } from "./ConceptAnalogyCard";
import { StepFlowDiagram } from "./StepFlowDiagram";
import { DataMetricCard } from "./DataMetricCard";
import { ComparisonSplit } from "./ComparisonSplit";
import { ScreenshotSpotlight } from "./ScreenshotSpotlight";
import { CtaOutroCard } from "./CtaOutroCard";
import type { BuiltinTemplateId } from "@workbench/schema";
import type { CardProps } from "../tokens";
export const TEMPLATE_REGISTRY: Record<
  BuiltinTemplateId,
  React.FC<CardProps>
> = {
  hook_title: HookTitleCard,
  keyword_callout: KeywordCallout,
  concept_analogy: ConceptAnalogyCard,
  step_flow: StepFlowDiagram,
  data_metric: DataMetricCard,
  comparison_split: ComparisonSplit,
  screenshot_spotlight: ScreenshotSpotlight,
  cta_outro: CtaOutroCard,
  signal_path: SignalPath,
};
export interface CustomSlot {
  id: `custom:${string}`;
  component: React.FC<CardProps>;
}
