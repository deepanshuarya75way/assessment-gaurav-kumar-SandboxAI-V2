import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // allow this for quick tunnel so use this not localhost 
  server:{
    allowedHosts:['.trycloudflare.com',true]
  }
});
