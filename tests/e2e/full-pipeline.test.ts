import { it, expect } from "vitest";
import { resolve } from "node:path";
import { mkdtempSync, statSync, existsSync } from "node:fs";
import { buildApp } from "../../apps/server/src/app";
import { ff, run, probeVideo } from "../../apps/server/src/media/ffmpeg";
import { write, read } from "../../apps/server/src/store/project-store";
import {
  DEFAULT_LAYOUT,
  TEMPLATE_DICTIONARY,
  computeBeatFrames,
  groupWordsToCaptions,
} from "../../packages/schema/src";
it("真实口播链路与外部导演热更新", async () => {
  const projectsRoot = mkdtempSync(resolve("projects/vw-e2e-")),
    rawVideoPath = projectsRoot + "/speech.mp4";
  await ff(
    "-f",
    "lavfi",
    "-i",
    "color=c=0x184567:s=1080x1920:r=30:d=16,drawgrid=w=160:h=160:t=4:c=white@0.4",
    "-f",
    "lavfi",
    "-i",
    "sine=f=440:d=16,volume=enable='between(t,7,8)':volume=0",
    "-preset",
    "ultrafast",
    rawVideoPath,
  );
  const app = buildApp({
    projectsRoot,
    audioAssetsRoot: resolve("assets/audio"),
  });
  const url = await app.listen({ port: 0, host: "127.0.0.1" }),
    ac = new AbortController();
  let path = "/api/projects";
  async function post(route: string, payload: object = {}) {
    const r = await app.inject({ method: "POST", url: path + route, payload });
    expect(r.statusCode, r.body.slice(0, 300)).toBe(200);
    return r.json();
  }
  try {
    const { projectId } = await post("", { rawVideoPath, title: "端到端验收" });
    path += "/" + projectId;
    const d = projectsRoot + "/" + projectId;
    console.log("项目", d);
    const t = await post("/lock-cut", {
      keepSegments: [
        { id: "a", srcStartSec: 0, srcEndSec: 7 },
        { id: "b", srcStartSec: 8, srcEndSec: 16 },
      ],
    });
    for (const name of [
      "aroll_cut.mp4",
      "aroll_proxy.mp4",
      "transcript_cut.json",
    ])
      expect(existsSync(d + "/" + name)).toBe(true);
    const pack = await post("/tasks", { kind: "plan_storyboard" });
    const stream = (
      await fetch(url + path + "/events", { signal: ac.signal })
    ).body!.getReader();
    await stream.read();
    const apply = async (task: string, patch: object) => {
      const p = read(task).patchPath;
      write(p, patch);
      await run("pnpm", ["workbench", "apply", d, p]);
      expect(new TextDecoder().decode((await stream.read()).value)).toContain(
        "timeline:updated",
      );
    };
    t.scenes = [
      ...[0, 2].map((j, i) => ({
        id: "s" + i,
        kind: "motion_broll",
        mode: "fullscreen",
        startFrame: i * 45,
        endFrame: i * 45 + 45,
        templateId: TEMPLATE_DICTIONARY[j].id,
        props: TEMPLATE_DICTIONARY[j].exampleProps,
        layout: DEFAULT_LAYOUT,
        transitionIn: "zoom_in",
      })),
      { ...t.scenes[0], startFrame: 90 },
    ];
    t.captions = groupWordsToCaptions([
      { wordId: "w", word: "学会 GitHub", startFrame: 0, endFrame: 44 },
    ]);
    t.audio = {
      voiceLufsTarget: -14,
      sfxCues: [{ id: "fx", frame: 45, sfxId: "pop", volumeDb: -12 }],
      bgm: {
        assetPath: "bgm/pulse.wav",
        sourceType: "bundled_cc0",
        baseVolumeDb: -18,
        duckedVolumeDb: -26,
        bpm: 120,
        firstBeatOffsetSec: 0,
        beatFrames: computeBeatFrames(120, 0, 450, 30),
      },
    };
    await apply(pack.taskPath, { mode: "replace_full", timeline: t });
    const a = await post("/tasks", {
      kind: "apply_annotation",
      sceneId: "s0",
      frame: 15,
      box: { x: 0.1, y: 0.3, w: 0.8, h: 0.4 },
      instruction: "上移",
    });
    expect(statSync(read(a.taskPath).annotatedPng).size).toBeGreaterThan(1000);
    await apply(a.taskPath, {
      mode: "update_scene_props",
      sceneId: "s0",
      layout: { offsetY: -80 },
    });
    expect(read(d + "/timeline.json").scenes[0].layout.offsetY).toBe(-80);
    expect((await post("/qa")).passed).toBe(true);
    const sheet = await post("/contact-sheet");
    expect(sheet.sampledFrames).toHaveLength(9);
    expect(await probeVideo(sheet.contactSheetPath)).toMatchObject({
      width: 1080,
      height: 1920,
    });
    console.log("九宫格完成");
    const { mp4Path } = await post("/render", { mode: "sample15s" });
    const info = await probeVideo(mp4Path);
    expect(info).toMatchObject({
      width: 1080,
      height: 1920,
      fps: 30,
      hasAudio: true,
    });
    expect(info.durationSec).toBeCloseTo(15, 1);
    const { movPath } = await post("/render", {
      mode: "scene_alpha",
      sceneId: "s0",
    });
    const probe = async (p: string) =>
      (await run("ffprobe", ["-v", "error", "-show_streams", p])).stdout;
    expect(await probe(mp4Path)).toContain("codec_name=h264");
    expect(await probe(movPath)).toMatch(/pix_fmt=yuva444p(10|12)le/);
    expect(await probe(movPath)).toContain("profile=4444");
  } finally {
    ac.abort();
    await app.close();
  }
}, 600000);
