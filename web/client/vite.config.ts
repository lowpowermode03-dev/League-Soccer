import { resolve } from "node:path";
import { defineConfig } from "vite";

const clientRoot = __dirname;
const webRoot = resolve(clientRoot, "..");

export default defineConfig({
  server: {
    host: "0.0.0.0",
    allowedHosts: true,
    fs: {
      // The client intentionally reuses the Wasm package's TypeScript ABI
      // reader instead of maintaining a second copy of the state layout.
      allow: [webRoot],
    },
  },
  preview: {
    host: "0.0.0.0",
    allowedHosts: true,
  },
  build: {
    target: "es2022",
    sourcemap: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/three/build/three.module.js")) return "three-renderer";
          if (id.includes("node_modules/three/build/")) return "three-core";
          if (id.includes("node_modules/three/examples/jsm/")) return "three-addons";
          return undefined;
        },
      },
    },
  },
});
