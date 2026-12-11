/**
 * Server entry point. Binds to 127.0.0.1 only.
 */
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { WorkspaceManager } from "./workspace/manager.js";

const cfg = loadConfig();
const manager = new WorkspaceManager(cfg.COBALT_HOME);
manager.create(cfg.DEMO_REPO, "demo");
createApp({ cfg, manager }).listen(cfg.PORT, "127.0.0.1", () => {
  console.log(`CobaltAssist server on http://127.0.0.1:${cfg.PORT}`);
});
