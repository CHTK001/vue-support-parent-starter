// 仅用于「主机历史页」取证构建的临时配置：把 pages/task 里已删除但 index.ts 仍引用的
// 两个模块指向空桩（他人重构在途），构建后立即删除本文件。
import { defineConfig } from "vite";
import base from "./vite.config";

const EXT = "file:///D:/ch/project/temp/argus-accept/";

export default defineConfig(async (env) => {
  const cfg = typeof base === "function" ? await (base as any)(env) : await (base as any);
  const out: any = { ...cfg };
  out.resolve = {
    ...(cfg.resolve || {}),
    alias: [
      { find: /^\.\/views\/DispatchManage\.vue$/, replacement: EXT + "stub-vue.vue" },
      { find: /^\.\/api\/taskApi$/, replacement: EXT + "stub-empty.ts" },
      ...(((cfg.resolve || {}).alias) || []),
    ],
  };
  return out;
});
