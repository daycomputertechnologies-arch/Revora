import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  envDir: "..",
  envPrefix: [
    "VITE_",
    "INDEXER_URL",
    "YACI_ADMIN_URL",
    "BLOCKFROST_PROJECT_ID",
    "CARDANO_NETWORK",
  ],
  resolve: {
    alias: {
      "@revora/off-chain": resolve(import.meta.dirname, "../off-chain/src/revora.ts"),
    },
  },
  server: {
    port: 5180,
    fs: { allow: [".."] },
  },
});
