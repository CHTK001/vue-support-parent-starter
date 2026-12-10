/**
 * @pages/software 包根入口。
 *
 * <p>只做「导出收敛」：把本包的路由工厂与 API / 类型暴露给宿主应用；
 * 宿主按需深导入（{@code @pages/software/src/...}）即可。</p>
 *
 * <p>路由工厂：{@link softwareRoutes}（视图与 API 同源）。</p>
 *
 * @since 4.0.0.51
 */
export { softwareRoutes } from "./routes";
export { softwareCommands } from "./commands";
export * from "./api/softwareApi";
export { useSoftwareEvents, isSoftwareEventConnected } from "./api/softwareEvents";
export type { SoftwareEventHandlers, SoftwareEventPayload } from "./api/softwareEvents";
export type {
  DirectoryProbe,
  PagedData,
  ProviderPageQuery,
  SoftwareSettingDef,
  SoftwareSettingView,
  SwDirectory,
  SwJob,
  SwJobState,
  SwJobType,
  SwProvider,
  SwSoftware,
  SwVersion,
} from "./types/software";
