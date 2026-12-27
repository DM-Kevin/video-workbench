import { buildApp } from "./app";
import { root, audioRoot } from "./render/renderer";
import { existsSync } from "node:fs";
if (existsSync(root + "/.env.local")) process.loadEnvFile(root + "/.env.local");
const app = buildApp({
  projectsRoot: root + "/projects",
  audioAssetsRoot: audioRoot,
});
console.log(await app.listen({ host: "127.0.0.1", port: 4310 }));
