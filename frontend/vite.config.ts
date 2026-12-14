import { resolve } from "node:path";
import { defineConfig } from "vite";
import { nodePolyfills } from "vite-plugin-node-polyfills";

export default defineConfig({
  plugins: [
    nodePolyfills({
      globals: {
        Buffer: false,
        global: false,
        process: false,
      },
      overrides: {
        buffer: resolve(import.meta.dirname, "node_modules/buffer/index.js"),
      },
    }),
  ],
  envDir: "..",
  envPrefix: [
    "VITE_",
    "INDEXER_URL",
    "YACI_ADMIN_URL",
    "BLOCKFROST_PROJECT_ID",
    "BLOCKFROST_URL",
    "CARDANO_NETWORK",
    "CHAIN_PROVIDER",
  ],
  resolve: {
    alias: {
      "@revora/off-chain": resolve(import.meta.dirname, "../off-chain/src/revora.ts"),
    },
  },
  server: {
    port: 5180,
    fs: { allow: [".."] },
    proxy: {
      "/api/koios": {
        target: "https://preprod.koios.rest/api/v1",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/koios\/preprod/, ""),
      },
    },
  },
});
