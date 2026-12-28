import { createHash } from "node:crypto"
import { readdirSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// The files the 3D world loads by name, with a hash of their content for their address (src/lib/asset.ts).
const PUBLIC = resolve(import.meta.dirname, "public")
const files = Object.fromEntries(
  ["models/world", "world", "runs"].flatMap((dir) =>
    readdirSync(resolve(PUBLIC, dir), { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => {
        const path = resolve(f.parentPath, f.name)
        const data = readFileSync(path)
        return [path.slice(PUBLIC.length + 1).replaceAll("\\", "/"), [createHash("sha256").update(data).digest("hex").slice(0, 8), data.length]]
      }),
  ),
)
// The site's public address, for the picture that chats and social sites show (index.html). They want it in full.
// Vercel says it in VERCEL_PROJECT_PRODUCTION_URL, without https://.
const { VERCEL_PROJECT_PRODUCTION_URL: vercel } = process.env
process.env.VITE_SITE_URL ??= vercel ? `https://${vercel}` : ""

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { __FILES__: JSON.stringify(files) },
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
