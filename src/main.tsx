import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/instrument-sans";
import "@fontsource/dm-mono/400.css";
import "@fontsource/dm-mono/500.css";
import "./index.css";
import App from "./App";

const container = document.getElementById("root");
if (!container) throw new Error("All For One Tool: #root element is missing.");

// BASE_URL is "/" locally and "/pulp/" on GitHub Pages; the router basename
// drops the trailing slash so deep links resolve in both places.
const basename = import.meta.env.BASE_URL.replace(/\/+$/, "") || "/";

createRoot(container).render(
  <StrictMode>
    <BrowserRouter basename={basename}>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
