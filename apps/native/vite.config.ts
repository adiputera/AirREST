import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import process from "node:process";
import pkg from "./package.json" with { type: "json" };
const host = process.env.TAURI_DEV_HOST;
const androidUpdateEndpoint = (process.env.AIRREST_ANDROID_UPDATE_ENDPOINT || '').trim();
const releasePageUrl = (process.env.AIRREST_RELEASE_PAGE_URL || '').trim();
const apiUrl = (process.env.AIRREST_API_URL || '').trim();
const allowCustomUrl = process.env.AIRREST_ALLOW_CUSTOM_URL !== 'false';
const androidReleaseRepository = process.env.AIRREST_ANDROID_RELEASE_REPOSITORY !== undefined
  ? process.env.AIRREST_ANDROID_RELEASE_REPOSITORY.trim()
  : (androidUpdateEndpoint ? '' : 'adiputera/AirREST');

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [react(), tailwindcss()],
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  define: {
    __AIRREST_ANDROID__: JSON.stringify(process.env.TAURI_ENV_PLATFORM === 'android'),
    __AIRREST_IOS__: JSON.stringify(process.env.TAURI_ENV_PLATFORM === 'ios'),
    __AIRREST_VERSION__: JSON.stringify(pkg.version),
    __AIRREST_API_URL__: JSON.stringify(apiUrl),
    __AIRREST_ALLOW_CUSTOM_URL__: JSON.stringify(allowCustomUrl),
    __AIRREST_ANDROID_RELEASE_REPOSITORY__: JSON.stringify(androidReleaseRepository),
    __AIRREST_ANDROID_UPDATE_ENDPOINT__: JSON.stringify(androidUpdateEndpoint),
    __AIRREST_RELEASE_PAGE_URL__: JSON.stringify(releasePageUrl),
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
