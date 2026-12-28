import { loadConfig } from "./config.js";
import { probe } from "./cobc/docker.js";
import { projectApp } from "./workspace/projects.js";
const cfg = loadConfig();
projectApp(cfg, undefined, console.warn).listen(cfg.PORT, "127.0.0.1", () =>
  console.log("CobaltAssist on http://127.0.0.1:" + cfg.PORT + "/projects"),
);
// Docker can be slow after an idle period. Wake it before the first person needs it.
if (cfg.COBALT_RUNNER_IMAGE)
  void probe(cfg.COBALT_RUNNER_IMAGE).then((r) =>
    console.log(
      r.isolatedRunnerOperational
        ? "Isolated runner ready"
        : "Isolated runner not ready (" + r.reason + "). Run pnpm check:env",
    ),
  );
