import { loadConfig } from "@cobalt/server";
import { projectApp } from "../apps/server/src/workspace/projects.js";
const cfg = loadConfig();
projectApp(cfg, undefined, console.warn).listen(
  cfg.PORT,
  process.env.CONTAINER_MODE === "1" ? "0.0.0.0" : "127.0.0.1",
  () => console.log("Project API on 127.0.0.1:" + cfg.PORT),
);
