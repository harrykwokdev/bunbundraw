import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve } from "path";

const SERVER_URL = process.env.SERVER_URL ?? "http://localhost:3001";

// Base path for assets. When building for GitHub Pages we serve under
// `https://<user>.github.io/bunbundraw/`, so all asset URLs must include
// that prefix. Local dev/prod-server keep the default `/`.
const BASE = process.env.VITE_BASE ?? "/";

export default defineConfig({
  base: BASE,
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": resolve(__dirname, "src"),
    },
  },
  server: {
    port: 3000,
    strictPort: true, // fail fast if 3000 is taken — never silently fall back to 3001 (Hono's port)
    proxy: {
      "/api": {
        target: SERVER_URL,
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes("/node_modules/tldraw/") ||
            id.includes("/node_modules/@tldraw/")
          ) {
            return "tldraw";
          }
          if (
            id.includes("/node_modules/react/") ||
            id.includes("/node_modules/react-dom/") ||
            id.includes("/node_modules/scheduler/")
          ) {
            return "react-vendor";
          }
          if (
            id.includes("/node_modules/react-markdown/") ||
            id.includes("/node_modules/remark-") ||
            id.includes("/node_modules/rehype-") ||
            id.includes("/node_modules/unified/") ||
            id.includes("/node_modules/micromark")
          ) {
            return "markdown";
          }
        },
      },
    },
  },
});
