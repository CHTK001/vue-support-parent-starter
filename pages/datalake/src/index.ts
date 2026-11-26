/**
 * @pages/datalake 包入口。
 *
 * 导出路由、管线选择器与类型；完整控制台按路由或嵌入入口懒加载。
 */
export { datalakeRoutes } from "./routes";
export { default as PipelineSelect } from "./components/PipelineSelect.vue";
export type {
  DatalakePipeline,
  DatalakePipelineDetail,
  DatalakeSink,
  DatalakeStats,
  DatalakeSubscriber,
} from "./types/datalake";
