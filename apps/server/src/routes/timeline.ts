import { randomUUID } from "node:crypto";
import { timelineRevision } from "../store/project-store";
import { base, expectedRevision, type Context } from "../app";
import { createAgentTaskPack } from "../tasks/task-pack";
import { optionalRunner } from "../ai/optional-runner";
import { stills } from "../render/renderer";
import { AgentTaskRequestSchema, duration } from "@workbench/schema";
export function timeline({ app, store }: Context) {
  app.get(base + "/timeline", async (r: any, reply) => {
    const t = store.loadTimeline(r.params.id);
    return reply.header("ETag", '"' + timelineRevision(t) + '"').send(t);
  });
  app.put(base + "/timeline", async (r: any, reply) => {
    // 保留老客户端无请求头的保存方式。新客户端携带上次 GET 或 PUT 的 ETag，
    // 在用户调整控件后的等待期内，若另一位导演已提交，返回 412 让页面展示冲突。
    const result = store.saveTimeline(
      r.params.id,
      r.body,
      "edit",
      expectedRevision(r.headers["if-match"]),
    );
    return reply.header("ETag", '"' + result.revision + '"').send(result);
  });
  app.get(base + "/snapshots", async (r: any) =>
    store.listSnapshots(r.params.id),
  );
  app.post(base + "/snapshots/:snapId/rollback", async (r: any, reply) => {
    const result = store.rollbackSnapshot(
      r.params.id,
      r.params.snapId,
      expectedRevision(r.headers["if-match"]),
    );
    return reply.header("ETag", '"' + result.revision + '"').send(result);
  });
  app.post(base + "/tasks", async (r: any) => {
    const d = store.dir(r.params.id),
      t = store.loadTimeline(r.params.id),
      a = AgentTaskRequestSchema.parse(r.body);
    let still;
    if (a.kind === "apply_annotation") {
      if (a.frame! >= duration(t)) throw Error("帧越界");
      still = d + "/requests/still_" + randomUUID() + ".png";
      await stills(t, d, [a.frame!], [still]);
    }
    const pack = await createAgentTaskPack(d, a, still, timelineRevision(t));
    return {
      ...pack,
      ...(a.runMode === "auto_api"
        ? await optionalRunner(pack.taskPath, pack.copyPrompt)
        : { mode: "agent_pack_only" }),
    };
  });
}
