import { reviewRoutes } from "./routes/review";
import Fastify, { type FastifyInstance } from "fastify";
import serve from "@fastify/static";
import { ProjectStore, TimelineConflict } from "./store/project-store";
import { Events } from "./store/file-watcher";
import { projects } from "./routes/projects";
import { timeline } from "./routes/timeline";
import { exportsApi } from "./routes/export";
export type Context = {
  app: FastifyInstance;
  store: ProjectStore;
  events: Events;
  audioAssetsRoot: string;
};
export const base = "/api/projects/:id";
// HTTP 采用带双引号的强 ETag，也接受 CLI 直接传入十六进制版本号。
export const expectedRevision = (tag?: string) =>
  tag?.replace(/^"([a-f0-9]{64})"$/, "$1");
export function buildApp(o: { projectsRoot: string; audioAssetsRoot: string }) {
  const app = Fastify({ bodyLimit: 20e6 }),
    store = new ProjectStore(o.projectsRoot),
    events = new Events();
  app.register(serve, { root: o.projectsRoot, serve: false });
  app.addContentTypeParser("application/octet-stream", (_r, p, done) =>
    done(null, p),
  );
  app.addHook("onRequest", async (r, reply) => {
    const origin = r.headers.origin;
    if (
      !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(r.headers.host ?? "") ||
      (origin && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))
    )
      return reply.code(403).send({ message: "仅限本机" });
  });
  app.setErrorHandler((err: Error, _r, reply) =>
    reply
      .code(err instanceof TimelineConflict ? 412 : 400)
      .send({ message: err.message }),
  );
  app.get<{ Params: { id: string } }>(base + "/events", async (r, reply) => {
    const id = r.params.id,
      d = store.dir(id);
    store.loadTimeline(id);
    reply.hijack();
    await events.connect(id, d, reply.raw);
  });
  for (const register of [projects, timeline, exportsApi, reviewRoutes])
    register({ app, store, events, audioAssetsRoot: o.audioAssetsRoot });
  return app;
}
