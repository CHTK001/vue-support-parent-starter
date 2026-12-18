import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { uiExplicitAliases } from "../../turbo/vite/createVite";

const root = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(root, "../..");

/** 共享包源码直连，避免依赖各包的构建产物（与 pages/filesystem 同口径） */
const REPO_ALIAS: Record<string, string> = {
  "@repo/core": path.resolve(WORKSPACE_ROOT, "packages/core/src"),
  "@repo/ui": path.resolve(WORKSPACE_ROOT, "packages/ui/src"),
  "@repo/utils": path.resolve(WORKSPACE_ROOT, "packages/utils/src"),
};

/**
 * @pages/docker —— Docker 独立页面包
 *
 * <p>库模式构建：宿主 app 通过 {@code createDockerRoutes()} 挂载，
 * 产物不打包 vue / element-plus / @repo/*（由宿主提供单实例）。</p>
 */
export default defineConfig({
  root,
  plugins: [vue()],
  resolve: {
    // `@repo/ui/re-*` 走组件目录索引（单一来源），再回落到 `@repo/ui` 前缀直连源码。
    alias: [
      ...uiExplicitAliases(),
      ...Object.entries(REPO_ALIAS).map(([find, replacement]) => ({ find, replacement })),
    ],
  },
  build: {
    outDir: path.resolve(root, "dist"),
    emptyOutDir: true,
    lib: {
      entry: path.resolve(root, "src/index.ts"),
      formats: ["es"],
      fileName: () => "index.js",
    },
    rollupOptions: {
      external: ["vue", "vue-router", "element-plus", "@repo/core", "@repo/ui", "@repo/utils"],
    },
  },
});
