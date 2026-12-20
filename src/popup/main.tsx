
/*
 * File: main.tsx
 * Purpose: Entry point of the Swarm Rebuild popup.
 * Initializes React and renders the main App component.
 */

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

// Creates the React root and renders the popup application.
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
