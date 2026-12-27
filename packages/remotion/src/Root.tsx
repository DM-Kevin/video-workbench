import { TimeShiftExample } from "./examples/TimeShift";
import React from "react";
import { Composition } from "remotion";
import { ComparisonLesson, type LessonProps } from "./course/Lesson";
import sample from "../../../examples/receipts.json";
import { duration, LessonSchema, lessonPlan } from "@workbench/schema";
import { MainVideo, type MainProps } from "./compositions/MainVideo";
import {
  SingleSceneAlpha,
  type AlphaProps,
} from "./compositions/SingleSceneAlpha";
export function Root() {
  return (
    <>
      <Composition
        id="TimeShiftExample"
        component={TimeShiftExample}
        width={1080}
        height={1920}
        fps={30}
        durationInFrames={150}
      />
      <Composition
        id="ComparisonLesson"
        width={1920}
        height={1080}
        fps={30}
        component={ComparisonLesson}
        defaultProps={{ data: LessonSchema.parse(sample), side: "A" }}
        calculateMetadata={({ props }: { props: LessonProps }) => ({
          durationInFrames: lessonPlan(props.data, props.side).duration,
        })}
      />
      <Composition
        id="MainVideo"
        defaultProps={{} as MainProps}
        component={MainVideo}
        calculateMetadata={({ props }: { props: MainProps }) => ({
          ...props.timeline.meta.canvas,
          durationInFrames: Math.min(
            duration(props.timeline),
            props.previewMode === "sample15s"
              ? 30 * props.timeline.meta.previewSampleSeconds
              : Infinity,
          ),
        })}
      />
      <Composition
        id="SingleSceneAlpha"
        defaultProps={{} as AlphaProps}
        component={SingleSceneAlpha}
        calculateMetadata={({ props }: { props: AlphaProps }) => ({
          ...props.canvas,
          durationInFrames: props.scene.endFrame - props.scene.startFrame,
        })}
      />
    </>
  );
}
