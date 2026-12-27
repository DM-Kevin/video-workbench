/// <reference types="vite/client" />
import React from "react";
import { createRoot } from "react-dom/client";
import { LessonSchema } from "@workbench/schema";
import { Preview } from "./Preview";
import click from "../../../../assets/audio/sfx/click.wav?inline";
import tick from "../../../../assets/audio/sfx/tick.wav?inline";
import pop from "../../../../assets/audio/sfx/pop.wav?inline";
import chime from "../../../../assets/audio/sfx/chime.wav?inline";
import receipts from "../../../../examples/receipts.json";
import workOrders from "../../../../examples/work-orders.json";

const embedded = document.getElementById("lesson-data")?.textContent;
const examples = LessonSchema.array()
  .min(1)
  .parse(embedded ? JSON.parse(embedded) : [receipts, workOrders]);
document.title = "镜序 · " + examples[0].topic;
createRoot(document.getElementById("root")!).render(
  <Preview examples={examples} sounds={{ click, tick, pop, chime }} />,
);
