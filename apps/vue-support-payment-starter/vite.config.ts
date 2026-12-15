/**
 * vue-support-payment-starter Vite 配置 —— 支付管理控制台宿主壳。
 *
 * <p>业务真身（视图 / 路由 / API / 样式）在 @pages/payment，本壳只做 Vite 启动壳
 * （与 ai-starter 深导入 @pages/ai/main.js 同款）。后端为
 * spring-support-payment-starter（19127 宿主，控制器路径无 /api 前缀）：
 * 浏览器侧统一带 /api 前缀，代理转发前 rewrite 剥掉并剥 Origin
 * （后端 CORS 白名单制，陌生源 POST 一律 403）。代理目标可用 PAYMENT_API_TARGET 覆盖。</p>
 *
 * <p>端口 15793：避开保留端口（8848 / 15689 / 19093 / 19096 等）；本应用按需
 * 临时启动验收，用完即关，不作为常驻服务。</p>
 */
import { createVite } from "../../turbo/vite/createVite.ts";
import type { ProxyOptions } from "vite";

const apiTarget = process.env.PAYMENT_API_TARGET ?? "http://127.0.0.1:19127";

/** dev 代理公共处理：转发前剥掉浏览器的 Origin 头（后端 CORS 白名单制） */
const withoutBrowserOrigin: Pick<ProxyOptions, "configure"> = {
  configure: (proxy) => {
    proxy.on("proxyReq", (proxyReq) => proxyReq.removeHeader("origin"));
  },
};

export default createVite({
  appName: "vue-support-payment-starter",
  title: "支付管理控制台",
  // 语言包/资源包不得进依赖预构建：预构建会把 @repo/languages 内联成第二份实例，
  // 主题层 getMenuLanguage 拿到空 messages 后标题显示 menu.* 原文（与 monitor 壳同口径）。
  config: {
    optimizeDeps: {
      exclude: ["@repo/assets", "@repo/languages"],
    },
  },
  alias: {
    "@": "apps/vue-support-payment-starter/src",
    // 页面包（pages/payment）：壳入口深导入 @pages/payment/main.ts。
    // createVite 内置 REPO_ALIAS 未登记 @pages/payment，必须在此显式指向 src。
    "@pages/payment": "pages/payment/src",
  },
  server: {
    host: "0.0.0.0",
    port: 15793,
    strictPort: true,
    proxy: {
      "/api": {
        target: apiTarget,
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api/, ""),
        ...withoutBrowserOrigin,
      },
      // /v2：登录、菜单、引导设置等平台端点（不剥前缀）。缺这条时 /v2/user/login 会 404，
      // 关闭 local-admin-fallback 后必须走真实登录，因此 dev 必须代理 /v2。
      // 商品图片等 /v2/file/view/** 同属此前缀，一并覆盖。
      "/v2": {
        target: apiTarget,
        changeOrigin: true,
        ...withoutBrowserOrigin,
      },
      // 支付实时推送：SSE 连接端点（后端 SseSocketController，路径 /sse/connect 不剥前缀）
      "/sse": {
        target: apiTarget,
        changeOrigin: true,
        ...withoutBrowserOrigin,
      },
    },
  },
});
