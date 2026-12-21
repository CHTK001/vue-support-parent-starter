import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { uiExplicitAliases } from "../../turbo/vite/createVite";

const root = path.dirname(fileURLToPath(import.meta.url));
const workspace = path.resolve(root, "../..");
export default defineConfig({
  root,
  plugins: [vue()],
  resolve: {
    alias: [
      ...uiExplicitAliases(),
      { find: "@repo/core", replacement: path.resolve(workspace, "packages/core/src") },
      { find: "@repo/ui", replacement: path.resolve(workspace, "packages/ui/src") },
      { find: "@repo/utils", replacement: path.resolve(workspace, "packages/utils/src") },
    ],
  },
  build: {
    outDir: path.resolve(root, "dist"),
    lib: { entry: path.resolve(root, "src/index.ts"), formats: ["es"], fileName: () => "index.js" },
    rollupOptions: { external: ["vue", "vue-router", "element-plus", "@repo/core", "@repo/ui", "@repo/utils"] },
  },
});
