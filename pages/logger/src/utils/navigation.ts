/**
 * 日志中心页内导航：宿主路由带 /logger 前缀，独立运行为短路径。
 * 从 SearchView.goTrace 抽公共，供控制台 / 应用实例等视图复用。
 */
import type { Router } from "vue-router";

/** 解析日志中心路由：优先宿主 /logger 前缀路径，未注册时回退独立运行短路径 */
export function loggerPath(router: Router, shortPath: string): string {
  const prefixed = `/logger${shortPath}`;
  return router.resolve(prefixed).matched.length > 0 ? prefixed : shortPath;
}

/** 跳转链路追踪页（?traceId= 直达） */
export function goTrace(router: Router, traceId: string): void {
  if (!traceId) return;
  router.push({ path: loggerPath(router, "/trace"), query: { traceId } });
}

/** 检索页预置条件（空值不进 query） */
export interface SearchPreset {
  app?: string;
  instance?: string;
  /** 逗号分隔多值，如 "ERROR,WARN" */
  level?: string;
  keyword?: string;
  traceId?: string;
  /** 精确 Logger 名 */
  logger?: string;
  /** 只看带有效链路标识的事件 */
  hasTrace?: boolean | string;
}

/** 跳转日志检索页（带预置查询条件，SearchView 挂载时回填） */
export function goSearch(router: Router, preset: SearchPreset): void {
  const query: Record<string, string> = {};
  for (const [key, value] of Object.entries(preset)) {
    if (value != null && value !== "") {
      query[key] = value;
    }
  }
  router.push({ path: loggerPath(router, "/search"), query });
}
