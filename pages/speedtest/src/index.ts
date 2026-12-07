/**
 * @pages/speedtest 包根入口。
 *
 * <p>只做「导出收敛」：把本包的路由工厂与测速 API 暴露给宿主 app，
 * 宿主按需深导入（{@code @pages/speedtest/src/...}）即可。</p>
 *
 * <p>路由工厂：{@link speedTestRoutes}（视图与 API 同源）。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
export {
  speedTestRoutes,
} from "./routes";
export {
  fetchSpeedTestCapability,
  fetchSpeedTestTargets,
  runSpeedTest,
  type SpeedTestCapability,
  type SpeedTestCategory,
  type SpeedTestDirection,
  type SpeedTestItemStatus,
  type SpeedTestMode,
  type SpeedTestReport,
  type SpeedTestResult,
  type SpeedTestRunRequest,
  type SpeedTestSummary,
  type SpeedTestTarget,
} from "./api/speedtestApi";