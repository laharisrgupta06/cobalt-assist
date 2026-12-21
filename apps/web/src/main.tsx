import "@fontsource-variable/atkinson-hyperlegible-next";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource/barlow-semi-condensed/500.css";
import "@fontsource/barlow-semi-condensed/600.css";
import "@xyflow/react/dist/style.css";
import "./index.css";
import "./monaco/setup";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { IdeApp } from "./components/ide/IdeApp";
import { bootDisplay } from "./theme/prefs";

bootDisplay();

const root = document.getElementById("root");
if (!root) throw new Error("#root missing");
createRoot(root).render(
  <StrictMode>
    {/* The earlier workbench stays reachable at ?legacy while the IDE replaces it. */}
    {new URLSearchParams(location.search).has("legacy") ? <App /> : <IdeApp />}
  </StrictMode>,
);
