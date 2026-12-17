/**
 * @pages/engine 能力门户页面包
 *
 * 只承载「平台能力」域：四个通用门户的 SPI 目录与幂等执行验证。
 * 后端 = spring-support-common-starter 的 `/v2/engine/**`。
 */
import { registerMenuViewModules } from "@repo/core";

registerMenuViewModules({
  "views/engine/portal/index.vue": () => import("./views/EnginePortalView.vue"),
});

export { engineRoutes, engineMenus } from "./routes";
export * from "./api/engineApi";
