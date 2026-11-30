import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Fonts are bundled with the app (no font CDN: the page's CSP allows only this server).
import "@fontsource-variable/readex-pro";
import "@fontsource/ibm-plex-sans-arabic/400.css";
import "@fontsource/ibm-plex-sans-arabic/500.css";
import "@fontsource/ibm-plex-sans-arabic/600.css";
import App from "./App";
import { LangProvider } from "./lib/i18n";
import { applyInitialTheme } from "./lib/theme";
import { ToastProvider } from "./lib/toast";
import "./index.css";

applyInitialTheme();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <LangProvider>
      <ToastProvider>
        <App />
      </ToastProvider>
    </LangProvider>
  </StrictMode>,
);
