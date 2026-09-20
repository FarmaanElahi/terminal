import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { handleOAuthRedirect } from "./lib/kite/kite-oauth.js";
import "./styles/globals.css";

// Check if window is handling a Kite OAuth redirect callback
const isOAuthPopup = handleOAuthRedirect();

if (!isOAuthPopup) {
  const root = document.getElementById("root");
  if (!root) throw new Error("Missing #root element");

  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
