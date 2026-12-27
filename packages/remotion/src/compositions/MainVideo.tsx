import React from "react";
import {
  AbsoluteFill,
  useCurrentFrame,
  Sequence,
  OffthreadVideo,
  Audio,
  getRemotionEnvironment,
} from "remotion";
import {
  SFX_HIT_OFFSET_MS,
  calcSfxPlacement,
  type TimelineProject,
} from "@workbench/schema";
import { asset, font } from "../tokens";
import { ChineseCaptionBar } from "../components/ChineseCaptionBar";
import { ArollLayer } from "../components/ArollLayer";
import { VibeBackdrop } from "../components/VibeBackdrop";
import { SingleSceneAlpha } from "./SingleSceneAlpha";
export type MainProps = {
  timeline: TimelineProject;
  assetBaseUrl?: string;
  previewMode?: "sample15s" | "full";
};
export function MainVideo({
  timeline: t,
  assetBaseUrl: b = "",
  previewMode,
}: MainProps) {
  const f = useCurrentFrame(),
    render = getRemotionEnvironment().isRendering;
  if (previewMode === "sample15s" && f >= t.meta.previewSampleSeconds * 30)
    return null;
  const active = t.scenes.filter((s) => s.startFrame <= f && s.endFrame > f),
    bg = t.audio.bgm;
  return (
    <AbsoluteFill style={{ background: "#070B14" }}>
      <ArollLayer
        src={asset(
          b,
          render ? t.source.cutVideoPath : t.source.previewProxyPath,
        )}
        active={active}
      />
      {t.scenes.map((s) =>
        s.kind === "aroll_camera" ? null : (
          <Sequence
            key={s.id}
            from={s.startFrame}
            durationInFrames={s.endFrame - s.startFrame}
            style={{
              overflow: "hidden",
              height:
                s.kind === "motion_broll" && s.mode !== "fullscreen"
                  ? "50%"
                  : "100%",
            }}
          >
            {s.kind === "motion_broll" && (
              <VibeBackdrop
                style={t.meta.direction?.backdrop}
                color={s.layout.accentColor}
              />
            )}
            {s.kind === "video_broll" ? (
              <>
                {/* 只替换画面，保留下层口播的连续人声和原有字幕。Sequence 负责出点，
                    trimBefore 以合成帧为单位，和服务端时长检查共用四舍五入规则。 */}
                {/^assets\/(?:[a-zA-Z0-9_-][a-zA-Z0-9_. -]*\/)*[a-zA-Z0-9_-][a-zA-Z0-9_. -]*\.mp4$/i.test(
                  s.videoPath,
                ) && (
                  <OffthreadVideo
                    src={
                      asset(b, "assets") +
                      "/" +
                      s.videoPath
                        .slice(7)
                        .split("/")
                        .map(encodeURIComponent)
                        .join("/")
                    }
                    trimBefore={Math.round(s.trimStartSec * t.meta.canvas.fps)}
                    muted
                    style={{
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                      objectPosition: "center",
                    }}
                  />
                )}
                {s.overlayCaption && (
                  <div
                    style={{
                      position: "absolute",
                      top: "12%",
                      left: "7%",
                      maxWidth: "77%",
                      boxSizing: "border-box",
                      color: "white",
                      background: "#040715d9",
                      fontFamily: font,
                      fontWeight: 700,
                      fontSize: 44,
                      borderLeft: "6px solid #38BDF8",
                      padding: "12px 24px",
                      lineHeight: 1.3,
                      overflowWrap: "anywhere",
                    }}
                  >
                    {s.overlayCaption}
                  </div>
                )}
              </>
            ) : (
              <SingleSceneAlpha
                scene={s}
                canvas={t.meta.canvas}
                assetBaseUrl={b}
              />
            )}
          </Sequence>
        ),
      )}
      <ChineseCaptionBar captions={t.captions} direction={t.meta.direction} />
      {t.audio.sfxCues.map((x) => {
        // 按每个内置音效的真实听觉攻击点提前起播，确保声音冲击精准落在画面事件帧。
        const { fromFrame, trimStartFrames } = calcSfxPlacement(
          x.frame,
          SFX_HIT_OFFSET_MS[x.sfxId] ?? 0,
          t.meta.canvas.fps,
        );
        return (
          <Sequence key={x.id} from={fromFrame}>
            <Audio
              src={asset(b, "audio/sfx/" + x.sfxId + ".wav")}
              startFrom={trimStartFrames}
              volume={10 ** (x.volumeDb / 20)}
            />
          </Sequence>
        );
      })}
      {!render && bg && (
        <Audio
          loop
          src={asset(
            b,
            (bg.sourceType === "bundled_cc0" ? "audio/" : "") + bg.assetPath,
          )}
          volume={
            10 **
            ((t.captions.some((c) => c.startFrame <= f && c.endFrame > f)
              ? bg.duckedVolumeDb
              : bg.baseVolumeDb) /
              20)
          }
        />
      )}
    </AbsoluteFill>
  );
}
