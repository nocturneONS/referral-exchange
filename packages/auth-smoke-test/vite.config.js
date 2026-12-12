import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  base: process.env.VITE_BASE_PATH || (process.env.GITHUB_PAGES === "true" ? "/referral-exchange/" : "/"),
  build: { outDir: "dist", emptyOutDir: true },
});
