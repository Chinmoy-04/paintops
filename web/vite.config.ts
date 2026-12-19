import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Same job as the nginx config (web/nginx/): the dev server forwards the Demo view's
  // scenario calls to the API and adds the key, which stays out of the browser bundle.
  // Plain process.env (no VITE_ prefix) is never copied into client code.
  server: {
    proxy: {
      "/api/scenarios/": {
        target: process.env.PAINTOPS_API_PROXY ?? "http://localhost:8000",
        headers: { "X-PaintOps-Key": process.env.PAINTOPS_API_KEY ?? "paintops-dev-key" },
      },
      // Phase 11: image upload (POST /api/events only; the stream stays on the API).
      "^/api/events$": {
        target: process.env.PAINTOPS_API_PROXY ?? "http://localhost:8000",
        headers: { "X-PaintOps-Key": process.env.PAINTOPS_API_KEY ?? "paintops-dev-key" },
      },
    },
  },
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "./src"),
    },
  },
})
