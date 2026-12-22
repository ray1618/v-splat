import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

// Tauri v2 expects a fixed port for the dev server
const host = process.env.TAURI_DEV_HOST || "localhost";
const port = 1420;

export default defineConfig({
  plugins: [preact()],
  define: {
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  // lucide-preact altijd pre-bundelen (anders lege iconen als de dep later is toegevoegd)
  optimizeDeps: {
    include: ["lucide-preact"],
  },
  clearScreen: false,
  server: {
    host,
    port,
    strictPort: true,
  },
  envPrefix: ["VITE_", "TAURI_ENV_*"],
  build: {
    target: "esnext",
    minify: !process.env.TAURI_ENV_DEBUG ? "esbuild" : false,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
  },
});
