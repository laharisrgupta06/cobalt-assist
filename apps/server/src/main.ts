/**
 * Server entry point. Binds to 127.0.0.1 only.
 */
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createServices } from "./services.js";

const cfg = loadConfig();
const services = createServices(cfg);
createApp(services).listen(cfg.PORT, "127.0.0.1", () => {
  console.log(
    `CobaltAssist server on http://127.0.0.1:${cfg.PORT} (AI: ${services.llm.configured ? services.llm.providerId : "not configured"})`,
  );
});
