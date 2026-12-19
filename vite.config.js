import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

export default defineConfig({
  root: "public",
  publicDir: fileURLToPath(new URL("./public/static", import.meta.url)),
  envDir: "..",
  plugins: [
    {
      name: "constituency-clean-url",
      configureServer(server) {
        server.middlewares.use((request, _response, next) => {
          if (new URL(request.url || "/", "http://localhost").pathname === "/ap-175-constituencies") {
            request.url = "/ap-175-constituencies.html";
          }
          next();
        });
      },
      configurePreviewServer(server) {
        server.middlewares.use((request, _response, next) => {
          if (new URL(request.url || "/", "http://localhost").pathname === "/ap-175-constituencies") {
            request.url = "/ap-175-constituencies.html";
          }
          next();
        });
      }
    }
  ],
  server: {
    host: "127.0.0.1",
    port: 4173
  },
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("./public/index.html", import.meta.url)),
        constituencies: fileURLToPath(new URL("./public/ap-175-constituencies.html", import.meta.url))
      },
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/three")) return "three";
          if (id.includes("node_modules/@supabase")) return "supabase";
        }
      }
    },
    chunkSizeWarningLimit: 700
  }
});
