import { loadConfig } from "./config.js";
import { projectApp } from "./workspace/projects.js";
const cfg = loadConfig();
projectApp(cfg).listen(cfg.PORT, "127.0.0.1", () =>
  console.log("CobaltAssist on http://127.0.0.1:" + cfg.PORT + "/projects"),
);
