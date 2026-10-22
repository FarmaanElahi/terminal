import { mountApp } from "./ui/ui.js";

const chart = mountApp(document.getElementById("app"));
// Exposed for the reference harness and manual inspection; not part of the public API.
window.__chart = chart;
