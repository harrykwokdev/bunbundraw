import { createRoot } from "react-dom/client";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import App from "./App";
import "./styles/globals.css";

// Note: Intentionally NOT wrapped in <StrictMode>. tldraw 5's <Tldraw> editor
// holds internal store/listener state that breaks under StrictMode's dev-mode
// double-mount (mount → unmount → mount): the second editor instance gets the
// DOM, but our drop-handler closures still point at the first editor that was
// already destroyed, so editor.createShape() silently fails. The original
// Next.js setup did not use StrictMode either.

const root = document.getElementById("root");
if (!root) throw new Error("Root element #root not found");

createRoot(root).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
