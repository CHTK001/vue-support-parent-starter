/**
 * @pages/lowcode 包入口。
 *
 * 导出路由与类型；物料清单与 schema 工具供宿主或其它页面复用。
 */
export { lowcodeRoutes } from "./routes";
export { MATERIALS, materialOf, materialLabel } from "./materials";
export type {
  LowcodeNode,
  LowcodePage,
  LowcodePageStatus,
  LowcodePageType,
  LowcodeRenderResult,
  LowcodeSchema,
} from "./types";
