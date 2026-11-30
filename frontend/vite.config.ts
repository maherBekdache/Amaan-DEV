import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// In dev, the API runs on 127.0.0.1:8000 and is proxied so the browser only
// ever talks to one local origin. In production the backend serves dist/.
const api = process.env.AMAAN_API ?? "http://127.0.0.1:8000";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: "./", // relative asset paths: the backend serves the build from any folder
  // Arabic analysis texts shared with the phone app (one file, no dependencies; the Dockerfile copies it).
  resolve: {
    alias: { "@amaan/localize": fileURLToPath(new URL("../packages/core/src/localize.ts", import.meta.url)) },
  },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    // Every backend route the web app calls (see src/lib/api.ts).
    proxy: Object.fromEntries(
      ["/analyze", "/health", "/import", "/whatsapp", "/ai", "/phone"].map((p) => [p, { target: api, changeOrigin: true }]),
    ),
  },
  build: {
    sourcemap: false,
    // Fonts stay separate files: the page's CSP has font-src 'self', which does not allow data: URLs.
    assetsInlineLimit: (file) => (/\.(woff2?|ttf)$/.test(file) ? false : undefined),
  },
});
