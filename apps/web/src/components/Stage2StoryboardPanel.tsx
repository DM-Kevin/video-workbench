import React from "react";
import {
  TEMPLATE_DICTIONARY,
  DEFAULT_LAYOUT,
  type TimelineProject,
  computeBeatFrames,
  duration,
} from "@workbench/schema";
import { api } from "../api/client";
import manifest from "../../../../assets/audio/manifest.json";
export function Stage2StoryboardPanel({
  timeline: t,
  edit,
  task,
  select,
  selected,
}: {
  timeline: TimelineProject;
  edit: (t: TimelineProject) => void;
  task: (kind: string, args?: object) => void;
  select: (s: string) => void;
  selected?: string;
}) {
  // 创作意图随这一次任务交给当前导演，不改主时间线，也不预选镜头数量或片型。
  const [brief, setBrief] = React.useState("");
  const [uploading, setUploading] = React.useState(false);
  const [notice, setNotice] = React.useState("");
  function change(fn: (n: TimelineProject) => void) {
    const n = structuredClone(t);
    fn(n);
    edit(n);
  }
  function bgm(assetPath: string, bpm?: number, user = false) {
    change(
      (n) =>
        (n.audio.bgm = assetPath
          ? {
              assetPath,
              bpm,
              firstBeatOffsetSec: 0,
              sourceType: user ? "user_upload" : "bundled_cc0",
              baseVolumeDb: -18,
              duckedVolumeDb: -26,
              beatFrames: bpm ? computeBeatFrames(bpm, 0, duration(n), 30) : [],
            }
          : undefined),
    );
  }
  const upload = async (file: File) =>
    api(
      "/" +
        t.projectId +
        "/assets?name=" +
        encodeURIComponent(file.name) +
        "&usage=" +
        encodeURIComponent(prompt("素材用途") ?? ""),
      file,
    );
  return (
    <>
      <h2>分镜 · {t.scenes.length}</h2>
      <label>
        创作意图（选填）
        <textarea
          rows={4}
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
          placeholder="给谁看？要看懂什么？哪些画面必须保留？可写参考片的片段和喜欢的节奏。"
        />
      </label>
      <details>
        <summary>补充录屏、动效或截图</summary>
        <input
          aria-label="上传参考素材"
          type="file"
          accept=".mp4,.jpg,.jpeg,.png,.webp"
          disabled={uploading}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            e.target.value = "";
            setUploading(true);
            setNotice("正在上传");
            try {
              const { assetPath } = await upload(file);
              setNotice("已加入本项目，生成任务后由导演选用");
              setBrief((current) =>
                [current, assetPath].filter(Boolean).join("\n"),
              );
            } catch (error) {
              setNotice(String(error));
            } finally {
              setUploading(false);
            }
          }}
        />
        <small role="status">{notice}</small>
      </details>
      <button
        className="active"
        disabled={uploading}
        onClick={() =>
          task(
            "plan_storyboard",
            brief.trim() ? { instruction: brief.trim() } : {},
          )
        }
      >
        生成分镜任务
      </button>
      <button onClick={() => task("generate_images")}>生成配图任务</button>
      <h3>事实核查</h3>
      {t.factsToVerify.map((f, i) => (
        <label key={f.id}>
          <input
            type="checkbox"
            checked={f.verified}
            onChange={() =>
              change((n) => (n.factsToVerify[i].verified = !f.verified))
            }
          />
          {f.claim}
        </label>
      ))}
      {t.scenes.map((s, i) => (
        <article
          className={s.id === selected ? "selected" : ""}
          key={s.id}
          onClick={() => select(s.id)}
        >
          <small>
            {s.id}　{(s.startFrame / 30).toFixed(1)} –{" "}
            {(s.endFrame / 30).toFixed(1)} 秒
          </small>
          <select
            value={"templateId" in s ? s.templateId : ""}
            onChange={(e) => {
              const item = TEMPLATE_DICTIONARY.find(
                (x) => x.id === e.target.value,
              )!;
              change(
                (n) =>
                  (n.scenes[i] = {
                    ...("templateId" in s
                      ? s
                      : {
                          id: s.id,
                          startFrame: s.startFrame,
                          endFrame: s.endFrame,
                          kind: "motion_broll",
                          layout: DEFAULT_LAYOUT,
                          mode: "fullscreen",
                          transitionIn: "zoom_in",
                        }),
                    templateId: item.id,
                    props: item.exampleProps,
                  }),
              );
            }}
          >
            <option disabled value="">
              口播 / 视频
            </option>
            {TEMPLATE_DICTIONARY.map((x) => (
              <option key={x.id} value={x.id}>
                {x.nameZh}
              </option>
            ))}
          </select>
          {s.kind === "motion_broll" && (
            <>
              <textarea
                placeholder="填写配图提示词"
                value={s.imageAsset?.prompt ?? ""}
                onChange={(e) =>
                  change((n) => {
                    const a = n.scenes[i];
                    if (a.kind === "motion_broll")
                      a.imageAsset = e.target.value
                        ? { status: "prompt_draft", prompt: e.target.value }
                        : undefined;
                  })
                }
              />
              <label>
                上传截图
                <input
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const { assetPath } = await upload(f);
                    change((n) => {
                      const a = n.scenes[i];
                      if (a.kind === "motion_broll") {
                        a.imageAsset = { status: "uploaded", assetPath };
                        if (a.templateId === "screenshot_spotlight")
                          a.props.imagePath = assetPath;
                      }
                    });
                  }}
                />
              </label>
            </>
          )}
        </article>
      ))}
      <h3>背景音乐</h3>
      <select
        value={t.audio.bgm?.assetPath ?? ""}
        onChange={(e) =>
          bgm(
            e.target.value,
            manifest.bgm.find((x) => x.assetPath === e.target.value)?.bpm,
          )
        }
      >
        <option value="">无配乐</option>
        {manifest.bgm.map((x) => (
          <option key={x.id} value={x.assetPath}>
            {x.id} · {x.bpm} BPM
          </option>
        ))}
        {t.audio.bgm?.sourceType === "user_upload" && (
          <option value={t.audio.bgm.assetPath}>本地配乐</option>
        )}
      </select>
      <input
        type="file"
        accept="audio/*"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f)
            bgm(
              (await upload(f)).assetPath,
              Number(prompt("BPM（可留空）")) || undefined,
              true,
            );
        }}
      />
    </>
  );
}
