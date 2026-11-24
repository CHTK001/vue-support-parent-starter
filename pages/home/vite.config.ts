/**
 * AI 图像生成工作台（@pages/home）Vite 配置。
 *
 * <p>代理与 {@code pages/ai} 同口径：/v2（业务接口）与 /api（管理接口）统一转给
 * AI_API_TARGET（默认 http://127.0.0.1:8787，可用环境变量覆盖），转发前剥掉
 * 浏览器 Origin 头（后端 CORS 白名单制，陌生源 POST 一律 403）。/login 只代理
 * POST，GET 302 回 / 交给 SPA 登录页路由。</p>
 *
 * <p>端口 15789：避开保留端口（8848 / 15689 / 19093 / 19096 等）；本应用按需
 * 临时启动验收，用完即关，不作为常驻服务。</p>
 */
import { createVite, WORKSPACE_ROOT } from "../../turbo/vite/createVite";
import path from "node:path";
import type { ProxyOptions } from "vite";

const apiTarget = process.env.AI_API_TARGET ?? "http://127.0.0.1:8787";

/** dev 代理公共处理：转发前剥掉浏览器的 Origin 头（详见 pages/ai/vite.config.ts 同名说明） */
const withoutBrowserOrigin: Pick<ProxyOptions, "configure"> = {
  configure: (proxy) => {
    proxy.on("proxyReq", (proxyReq) => proxyReq.removeHeader("origin"));
  },
};

export default createVite({
  appName: "vue-support-home",
  title: "AI 图像工作台",
  alias: { "@": path.join(WORKSPACE_ROOT, "pages", "home", "src") },
  server: {
    host: "0.0.0.0",
    port: 15789,
    strictPort: true,
    proxy: {
      "/v2": {
        target: apiTarget,
        changeOrigin: true,
        ...withoutBrowserOrigin,
      },
      "/api": {
        target: apiTarget,
        changeOrigin: true,
        ...withoutBrowserOrigin,
      },
      "/login": {
        target: apiTarget,
        changeOrigin: true,
        ...withoutBrowserOrigin,
        bypass: (req, res) => {
          if (req.method === "GET") {
            res.statusCode = 302;
            res.setHeader("Location", "/");
            res.end();
            return "/";
          }
          return undefined;
        },
      },
      "/logout": {
        target: apiTarget,
        changeOrigin: true,
        ...withoutBrowserOrigin,
      },
    },
  },
});
