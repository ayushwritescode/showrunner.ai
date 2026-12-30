import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
// The finished page goes beside the packed server, so that Showrunner Local starts without installing anything.
export default defineConfig({ root: fileURLToPath(new URL(".", import.meta.url)), envDir: false, plugins: [react()], base: "./",
  build: { outDir: fileURLToPath(new URL("../../plugins/showrunner/app/page", import.meta.url)), emptyOutDir: true, chunkSizeWarningLimit: 900, assetsInlineLimit: 0, minify: false, /* everybody who installs it can read it */ rollupOptions: { output: { entryFileNames: "page.js", chunkFileNames: "[name].js", assetFileNames: "page[extname]" } } } });
