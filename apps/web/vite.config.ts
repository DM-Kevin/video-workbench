import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
const proxy = { "/api": { target: "http://127.0.0.1:4310", timeout: 0 } };
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { proxy, strictPort: true },
  preview: { proxy },
  resolve: { dedupe: ["react", "react-dom", "remotion", "zod"] },
});
