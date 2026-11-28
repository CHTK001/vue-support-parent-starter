/**
 * APM 告警 API（@repo/core）
 *
 * <p>顶栏告警角标的数据来源。与天气/台风不同，这类接口**不属于"可选增强"**：
 * 后端没引入 APM 时直接 404。因此这里刻意不登记到 BACKEND_CAPABILITIES，
 * 而是靠「app.yaml 的 other.toolbar.items 显式列出 alerts」作开关——
 * 应用写了就说明它的后端确实有 APM，不写则连请求都不会发。</p>
 *
 * <p>路径与返回结构对齐 {@code pages/apm/src/api/apmApi.ts} 的统一 APM 契约：
 * {@code GET /api/apm/v1/alerts?limit=N} → {@code { code, msg, data: ApmAlarm[] }}。
 * 页面层客户端带独立观测服务配置，顶栏只需要"当前同源后端的最新告警"，
 * 故在此用框架 http 重写最小实现并归一化，避免 theme 反向依赖 pages。</p>
 *
 * @since 4.0.0.43
 */
import { http } from "./index";
import type { ApiResult } from "./index";

/** 后端 APM 前缀（与页面层 APM_PREFIX 保持一致） */
export const APM_PREFIX = "/api/apm/v1";

/** 告警事件列表路径 */
export const APM_ALERTS_PATH = `${APM_PREFIX}/alerts`;

/** 告警状态机 */
export type ApmAlertStatus = "OPEN" | "ACKNOWLEDGED" | "MUTED" | "IGNORED";

/** 告警级别 */
export type ApmAlertSeverity = "WARNING" | "CRITICAL";

/** 一条告警事件（归一化后的顶栏模型） */
export interface ApmAlert {
  id: string | number;
  /** 触发时间戳（毫秒） */
  ts: number;
  /** 实体/指标名（统一 APM 接口可能只给 name） */
  metric?: string;
  /** 当前值（统一 APM 接口未提供时省略） */
  current?: number;
  /** 阈值（统一 APM 接口未提供时省略） */
  threshold?: number;
  severity?: ApmAlertSeverity;
  message: string;
  /** 状态机；统一 APM 接口未返回时按 OPEN 处理 */
  status?: ApmAlertStatus;
  statusTs?: number;
}

/** 统一 APM 接口的原始告警结构（与 pages/apm 的 ApmAlarm 对齐） */
interface ApmAlarmPayload {
  id: string | number;
  name?: string;
  message?: string | null;
  startTime?: number;
  tags?: Array<{ key?: string; value?: string | number | null }>;
}

/**
 * 拉取最新告警事件（新的在前）。
 *
 * <p>失败一律静默返回空数组：顶栏是增强信息，后端没有 APM、网络抖动、
 * 未登录都只应表现为"没有角标"，不该弹提示或打断用户。</p>
 *
 * @param limit 拉取条数（用于统计未处置数量，默认 50）
 * @returns 告警列表；请求失败时返回空数组
 */
export async function getApmAlerts(limit = 50): Promise<ApmAlert[]> {
  try {
    const res = await http()
      .get(APM_ALERTS_PATH)
      .query({ limit })
      // 后端未引入 APM 时是 404，属预期情况，不要弹全局提示
      .noToast(true)
      .then<ApiResult<ApmAlarmPayload[]>>((r) => r.data);
    const data = res?.data;
    if (!Array.isArray(data)) return [];
    return data.map((alarm) => {
      const severity = alarm.tags?.find((tag) => tag.key === "severity")?.value;
      return {
        id: alarm.id,
        ts: Number(alarm.startTime),
        metric: alarm.name,
        severity: String(severity ?? "").toUpperCase() === "CRITICAL" ? "CRITICAL" : undefined,
        message: alarm.message?.trim() || alarm.name || "APM 告警",
      };
    });
  } catch {
    return [];
  }
}

/**
 * 统计"需要人处理"的告警。
 *
 * <p>只有 OPEN（以及后端没给 status 的历史数据）才算待处置：
 * ACKNOWLEDGED 是"已认领但未恢复"，MUTED / IGNORED 是用户主动静音，
 * 这三种都不该继续在顶栏红着。</p>
 *
 * @param alerts 告警列表
 * @returns 待处置数量与最高级别
 */
export function summarizeAlerts(alerts: readonly ApmAlert[]): {
  open: number;
  critical: number;
  warning: number;
  maxSeverity: ApmAlertSeverity | null;
} {
  let critical = 0;
  let warning = 0;
  for (const alert of alerts) {
    const status = alert?.status ?? "OPEN";
    if (status !== "OPEN") continue;
    if (alert.severity === "CRITICAL") critical++;
    else warning++;
  }
  const open = critical + warning;
  return {
    open,
    critical,
    warning,
    maxSeverity: critical > 0 ? "CRITICAL" : warning > 0 ? "WARNING" : null,
  };
}
