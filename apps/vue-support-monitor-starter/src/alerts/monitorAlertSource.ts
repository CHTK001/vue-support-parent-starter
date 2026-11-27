/**
 * monitor 告警事件 → 顶栏告警数据源适配器
 *
 * <p>只做「取数 + 字段归一化」：角标/轮询/tooltip/跳转等 UI 机制全部由
 * koi 的 ReAlerts 组件封装，本文件不含任何组件或 Vue API。
 * 注册入口见 main.ts（registerHeaderAlertSource）。</p>
 *
 * @author CH
 * @since 4.0.0
 */
import {
  alarmLevel,
  fetchAlarmEvents,
  isUnhandled,
  type AlarmEvent,
} from "@pages/monitor/src/api/monitorApi";
import type {
  HeaderAlertItem,
  HeaderAlertSnapshot,
} from "@repo/theme/koi/layouts/components/Header/components/alertSourceRegistry";

/** 触发时间文本 → 毫秒时间戳（解析失败给 0，组件按 HH:mm 展示时显示为空） */
function timeOf(v: unknown): number {
  const d = new Date(String(v ?? "").replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? 0 : d.getTime();
}

/** P0/P1 → critical；P2 → warning；P3/P4 → info（与告警中心级别色一致） */
function severityOf(level: string): HeaderAlertItem["severity"] {
  if (level === "P0" || level === "P1") return "critical";
  if (level === "P2") return "warning";
  return "info";
}

/** monitor 告警数据源：未处理（NEW）事件 → 角标快照 */
export const monitorAlertSource = {
  /**
   * 点角标直接进「告警中心」（Vue 页 {@code /alarms}）。
   *
   * <p>路由写在数据源里而不是 app.yaml：monitor 未声明 toolbar.items，
   * 一旦声明就会顶掉整张内置顶栏清单（搜索/刷新/主题/头像等全不渲染），
   * 为一个跳转目标付这个代价不值。</p>
   */
  to: "/alarms",
  async load(limit: number): Promise<HeaderAlertSnapshot> {
    const list = await fetchAlarmEvents();
    const open = (Array.isArray(list) ? list : []).filter(isUnhandled);
    // 按触发时间倒序（新的在前），最多回 detail 用 limit 条（角标数字用全量 count）
    const sorted = [...open].sort(
      (a, b) => timeOf(b.msMonitorAlarmEventTriggerTime) - timeOf(a.msMonitorAlarmEventTriggerTime),
    );
    const items: HeaderAlertItem[] = sorted.slice(0, Math.max(limit, 5)).map((e) => ({
      id: e.id,
      message: `${e.msMonitorAlarmEventMonitorName || "—"} · ${e.msMonitorAlarmEventMetricName || "—"}`,
      time: timeOf(e.msMonitorAlarmEventTriggerTime),
      severity: severityOf(alarmLevel(e)),
    }));
    const tone: HeaderAlertSnapshot["tone"] = items.some((i) => i.severity === "critical")
      ? "critical"
      : items.some((i) => i.severity === "warning")
        ? "warning"
        : "idle";
    return { count: open.length, tone, items };
  },
};
