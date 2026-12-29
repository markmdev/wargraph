import { defineConfig } from "vite"

export default defineConfig({
  build: { target: "es2022", rollupOptions: { input: ["index.html","draft.html"] } },
  server: { host: "127.0.0.1" },
  preview: { host: "127.0.0.1" }
})
