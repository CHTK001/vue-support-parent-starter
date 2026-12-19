/**
 * ACME 证书独立页面路由（@pages/acme）
 *
 * <p>单页路由 {@code /acme}：账户、证书、订单在一个页面内按页签切分。
 * 后端业务已从 common-server 独立为 spring-api-support-common-acme-starter，
 * 端点保持 {@code /v1/cert/**}，因此前端不需要改接口路径。</p>
 *
 * @author CH
 * @since 4.0.0.52
 */
import type { RouteConfigsTable } from "@repo/core";

/** {@link createAcmeRoutes} 的可选项 */
export interface AcmeRoutesOptions {
  /** 是否进侧边栏（默认 true：证书是独立菜单项） */
  showLink?: boolean;
  /** 侧边栏高亮回指的路由路径（默认 /acme） */
  activeMenu?: string;
  /** 菜单排序（默认 14） */
  rank?: number;
}

/**
 * 生成 ACME 证书页面路由。
 *
 * @param options 可选项
 * @returns 可直接展开进宿主路由树的数组
 */
export function createAcmeRoutes(options: AcmeRoutesOptions = {}): RouteConfigsTable[] {
  return [
    {
      path: "/acme",
      name: "AcmeCert",
      component: () => import("../views/acme/index.vue"),
      meta: {
        title: "安全证书",
        icon: "Key",
        showLink: options.showLink ?? true,
        rank: options.rank ?? 14,
        activeMenu: options.activeMenu || "/acme",
      },
    },
  ];
}
