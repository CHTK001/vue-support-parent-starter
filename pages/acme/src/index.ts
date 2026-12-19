/**
 * @pages/acme —— ACME 证书独立页面包
 *
 * <p>页面唯一入口 {@code views/acme/index.vue}（路由 {@code /acme}）：账户 / 证书 / 订单
 * 三块在同页按页签切分；签发、续签、部署进度经后端 SSE/Socket 推送。</p>
 *
 * <p>对外导出：路由工厂 {@link createAcmeRoutes}（宿主装配用）、页面组件与 API/类型。</p>
 *
 * @author CH
 * @since 4.0.0.52
 */
export { default as AcmeView } from "./views/acme/index.vue";
export { default as AccountDialog } from "./views/acme/components/AccountDialog.vue";
export { default as ApplyCertDialog } from "./views/acme/components/ApplyCertDialog.vue";
export { default as CertDetailDialog } from "./views/acme/components/CertDetailDialog.vue";
export { default as DownloadDialog } from "./views/acme/components/DownloadDialog.vue";
export { default as CertRowActions } from "./views/acme/CertRowActions.vue";

export { createAcmeRoutes } from "./routes";
export type { AcmeRoutesOptions } from "./routes";

export * from "./api/acmeApi";
