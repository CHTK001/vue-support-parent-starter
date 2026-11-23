/**
 * 【临时文件·验收专用】19096 隔离缓存 vite 配置。
 *
 * 仅由 temp/ai-import-accept/start-vite-iso.cmd 通过
 * `vite --config vite.config.accept-19096.ts --port 19096 --strictPort` 引用；
 * 验收结束后整文件删除。
 *
 * 存在原因：cacheDir 在 createVite 里按 appName 固化为
 * `pages/ai/node_modules/.vite/vue-support-ai-starter`，同一应用的多个 dev
 * 实例（本会话 19096 与他会话 15689）会共用同一份 deps 缓存，互相触发
 * re-bundle，提交时 rename deps 目录在 Windows 上 EPERM，页面随即
 * `optimized dependencies changed. reloading` → 动态导入失败（2026-11-23 实证）。
 * 本包装只把 cacheDir 指到 temp 下的独立目录，其余配置与生产 vite.config.ts
 * 完全一致（代理目标仍读 AI_API_TARGET）。
 */
import base from "./vite.config";

const resolved = await Promise.resolve(base);

export default {
  ...resolved,
  cacheDir: "D:/ch/project/temp/ai-import-accept/.vite-cache-accept19096",
};
