/**
 * 支付管理控制台（@pages/payment）Vite 配置。
 *
 * <p>后端为 spring-support-payment-starter（19127 宿主，控制器路径无 /api 前缀）。
 * 浏览器侧请求统一带 /api 前缀，代理转发前 rewrite 剥掉，如
 * {@code /api/order/list} → 后端 {@code /order/list}；转发前剥掉浏览器 Origin
 * 头（后端 CORS 白名单制，陌生源 POST 一律 403）。</p>
 *
 * <p>端口 15793：避开保留端口（8848 / 15689 / 19093 / 19096 等）；本应用按需
 * 临时启动验收，用完即关，不作为常驻服务。代理目标可用 PAYMENT_API_TARGET 覆盖。</p>
 */
import { createVite, WORKSPACE_ROOT } from "../../turbo/vite/createVite";
import path from "node:path";
import type { ProxyOptions } from "vite";

const apiTarget = process.env.PAYMENT_API_TARGET ?? "http://127.0.0.1:19127";

/** dev 代理公共处理：转发前剥掉浏览器的 Origin 头（后端 CORS 白名单制） */
const withoutBrowserOrigin: Pick<ProxyOptions, "configure"> = {
  configure: (proxy) => {
    proxy.on("proxyReq", (proxyReq) => proxyReq.removeHeader("origin"));
  },
};

export default createVite({
  appName: "vue-support-payment",
  title: "支付管理控制台",
  alias: { "@": path.join(WORKSPACE_ROOT, "pages", "payment", "src") },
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
    },
  },
});
