import { defineConfig } from "vite";

export default defineConfig({
  build: {
    target: "es2022",
    sourcemap: false,
    assetsInlineLimit: 0,
    rollupOptions: { input: { main: "index.html", results: "results.html" } },
  },
  server: { host: "127.0.0.1" },
});
