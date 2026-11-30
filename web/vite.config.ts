// Interfaz del visor. En desarrollo (npm run dev:web) Vite sirve la interfaz
// y le pasa /api al servidor local; armada (npm run build) la sirve el servidor.

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const apiPort = process.env["MNEMO_PORT"] ?? "4170";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // 127.0.0.1 y no localhost: en Windows, localhost prueba primero IPv6.
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: { "/api": `http://127.0.0.1:${apiPort}` },
  },
  build: {
    outDir: "../dist/web",
    emptyOutDir: true,
    // La interfaz se sirve desde la misma PC: el peso del paquete (Markdown y
    // 35 lenguajes de código) no pasa por internet, así que no vale la pena partirlo.
    chunkSizeWarningLimit: 1000,
  },
});
