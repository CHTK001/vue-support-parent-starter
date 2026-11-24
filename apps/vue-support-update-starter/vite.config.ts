/**
 * vue-support-update-starter Vite 配置
 *
 * UpdateProvider Web 控制台：软件清单 / 搜索下载版本 / 提供商配置 /
 * 已安装软件 / 任务定时 / 系统设置。
 * 代理 /api -> update-provider 后端（WebServerMain，默认 127.0.0.1:8765）。
 */
import { createVite } from "../../turbo/vite/createVite.ts";

/**
 * 后端地址。update-provider 的 WebServerMain 默认绑定 127.0.0.1:8765，
 * 与 geo 同款可覆盖模式：
 *   UPDATE_API_TARGET=http://update-host:8765 pnpm dev
 */
const updateApiTarget = process.env.UPDATE_API_TARGET ?? "http://127.0.0.1:8765";

export default createVite({
  appName: "vue-support-update-starter",
  title: "UpdateProvider",
  alias: {
    "@": "apps/vue-support-update-starter/src",
  },
  server: {
    port: 8790,
    strictPort: true,
    host: "0.0.0.0",
    /**
     * 启动预热：dev server 起动即爬取入口模块图并预转换（含路由懒加载的视图），
     * 把「首次访问付全量 transform」挪到「server 启动时付」。本应用模块图大头是
     * koi 壳（theme 布局族 + @repo/ui 组件库 + core），冷启动首访可省数秒。
     */
    warmup: {
      clientFiles: ["src/main.ts", "src/views/*.vue"],
    },
    proxy: {
      "/api": {
        target: updateApiTarget,
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 8790,
    strictPort: true,
    host: "0.0.0.0",
    proxy: {
      "/api": {
        target: updateApiTarget,
        changeOrigin: true,
      },
    },
  },
});
