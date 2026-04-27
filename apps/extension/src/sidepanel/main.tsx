import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "../styles/globals.css";
import { App } from "./App.js";

const rootEl = document.getElementById("root");
if (rootEl === null) throw new Error("Root element not found");

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
