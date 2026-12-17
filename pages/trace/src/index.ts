/**
 * @pages/trace — 链路追踪共享页
 *
 * 只承载链路追踪（`/v2/logger/**` 真实端点）：链路列表、Span 详情、链路日志。
 * 数据全部来自宿主后端，前端不内置任何示例数据。
 */
export { traceRoutes } from "./routes";
export * from "./api/traceApi";
