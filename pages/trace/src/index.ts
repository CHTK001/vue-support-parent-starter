/**
 * @pages/trace 包出口：日志中心各页的路由与 API 封装。
 *
 * <p>页面不提供独立应用壳：路由由 koi 宿主（monitor）注册后嵌入主内容区，
 * 与其它页面包（pages/job、pages/collect）同一形态；包内不再有 App/main/vite 配置。</p>
 */
export { fetchApps, fetchEvents, fetchStats, fetchBlockedTraces, unblockTrace, clearEvents, openLogStream, normLevel, LOG_LEVELS } from "./api/logger";
export type { LoggerEvent, LoggerAppInfo, LoggerStats, LoggerEventsPage, FetchEventsParams, LoggerBlockedEntry } from "./api/logger";
