/**
 * 同步任务展示纯逻辑：状态归类、cron 文案、时间与数值格式化。
 *
 * <p>页面只负责响应式状态、接口编排与表格渲染；这里不依赖 Vue，
 * 语义与拆分前逐字一致（含 cron 只解析既有形状、其它形状回空串）。
 * 需要页面状态的判定（是否执行中、数据源名）改由参数传入，不在模块内偷读全局状态。</p>
 *
 * @author CH
 * @since 4.0.0.43
 */
import type { SyncTask, SyncTaskRunLogItem } from "../../api/syncTaskApi";

/** 状态分段（不含「全部」筛选键） */
export type SyncStatusKey = "running" | "success" | "failed" | "disabled";

/**
 * 任务状态归类：执行中优先于启用态。
 *
 * <p>停用只代表没有定时调度，手动「立即执行」照常可跑，因此停用任务执行期间
 * 也必须计入「运行中」，否则 KPI 与分段计数会漏掉它。启用但从未执行统一归入
 * 成功之外的既有口径（保持拆分前行为，不新增状态）。</p>
 */
export function statusOf(row: SyncTask, runningIds: ReadonlySet<number>): SyncStatusKey {
  if (runningIds.has(row.id)) return "running";
  if (row.syncTaskEnabled !== 1) return "disabled";
  if (row.syncTaskLastStatus === "SUCCESS") return "success";
  if (row.syncTaskLastStatus) return "failed";
  return "success";
}

/** 解析后端的时间字符串（yyyy-MM-dd HH:mm:ss 或 ISO），无法解析返回 null */
export function parseRunTime(v?: string | null): number | null {
  if (!v) return null;
  const t = Date.parse(v.includes("T") ? v : v.replace(" ", "T"));
  return Number.isNaN(t) ? null : t;
}

/**
 * Spring 6 段 cron → 中文一句话（定时列第二行，UI 图里的「每 5 分钟」）。
 *
 * <p>只解析既有形状（秒 分 时 日 月 周），不追求完整 cron 语义；
 * 其它形状返回空串，不伪造中文。</p>
 */
export function cronDesc(expr?: string | null): string {
  const raw = (expr || "").trim().split(/\s+/);
  // Quartz/Spring 常见第 7 段是年份（如 "2099"）：中文描述只看前 6 段的调度语义
  const parts = raw.length === 7 ? raw.slice(0, 6) : raw;
  if (parts.length !== 6) return "";
  const [sec, min, hour, dom, mon, dow] = parts;
  if (sec === "0" && dom === "*" && mon === "*" && dow === "?") {
    if (min !== "*" && hour === "*") {
      const stepMin = /^0\/(\d+)$/.exec(min);
      if (stepMin) return `每 ${stepMin[1]} 分钟`;
    }
    if (/^\d+$/.test(min) && hour === "*") return `每 1 小时`;
    if (/^\d+$/.test(min) && /^\d+$/.test(hour)) return `每天 ${hour.padStart(2, "0")}:${min.padStart(2, "0")}`;
    if (/^\d+$/.test(min) && /^0\/(\d+)$/.test(hour)) return `每 ${/^0\/(\d+)$/.exec(hour)![1]} 小时`;
  }
  if (sec === "0" && /^\d+$/.test(min) && /^\d+$/.test(hour) && /^\d+$/.test(dom) && mon === "*" && dow === "?") {
    return `每月 ${dom} 日 ${hour.padStart(2, "0")}:${min.padStart(2, "0")}`;
  }
  if (sec === "0" && /^\d+$/.test(min) && /^\d+$/.test(hour) && dom === "?" && mon === "*" && /^\d+$/.test(dow)) {
    return `每周${"日一二三四五六"[Number(dow) % 7]} ${hour.padStart(2, "0")}:${min.padStart(2, "0")}`;
  }
  return "";
}

/**
 * cron 显示用短式：7 段（带年份）只显示前 6 段调度语义，全文落在 title。
 */
export function cronShort(expr?: string | null): string {
  const raw = (expr || "").trim().split(/\s+/);
  return (raw.length === 7 ? raw.slice(0, 6) : raw).join(" ");
}

/** 写入模式标签色：追加=success / 覆盖=warning / Upsert=primary / 其它=info */
export function writeModeTagType(code?: string | null): "success" | "warning" | "primary" | "info" {
  const c = (code || "").toUpperCase();
  if (c === "INSERT") return "success";
  if (c === "OVERWRITE" || c === "REPLACE") return "warning";
  if (c === "UPSERT") return "primary";
  return "info";
}

/** 耗时文本：ms → 人类可读（秒级 + 两位小数） */
export function formatCost(ms?: number | null): string {
  if (ms == null) return "—";
  const v = Number(ms);
  if (!Number.isFinite(v)) return "—";
  if (v < 1000) return `${Math.round(v)}ms`;
  if (v < 60_000) return `${(v / 1000).toFixed(2)}s`;
  return `${Math.floor(v / 60_000)}m${Math.round((v % 60_000) / 1000)}s`;
}

/** 源类型中文标签（用于拓扑/工作台的源侧副标题） */
export function sourceTypeLabel(row: SyncTask): string {
  const t = (row.syncTaskSourceType || "JDBC").toUpperCase();
  switch (t) {
    case "JDBC": return "数据源";
    case "FILE": return "文件";
    case "DIR": return "文件夹";
    case "HTTP_JSON": return "HTTP-JSON";
    case "HTTP_HTML": return "HTTP-HTML";
    default: return t;
  }
}

/** 源侧完整描述（拓扑节点 / 工作台副标题的 title）；数据源名由页面解析后传入 */
export function sourceFull(row: SyncTask, dsNameOf: (id?: number | null) => string): string {
  return sourceLabel(row, dsNameOf);
}

/** 任务源的一句话描述（按源类型给不同内容）；数据源名由页面解析后传入 */
export function sourceLabel(row: SyncTask, dsNameOf: (id?: number | null) => string): string {
  const type = (row.syncTaskSourceType || "JDBC").toUpperCase();
  switch (type) {
    case "JDBC":
      return `${dsNameOf(row.syncTaskSourceDatasourceId)} · ${row.syncTaskSourceSql || "-"}`;
    case "FILE":
      return `文件 · ${row.syncTaskSourcePath || "-"}`;
    case "DIR":
      return `文件夹 · ${row.syncTaskSourcePath || "-"}`;
    case "HTTP_JSON":
      return `HTTP-JSON · ${row.syncTaskSourcePath || "-"}`;
    case "HTTP_HTML":
      return `HTTP-HTML · ${row.syncTaskSourcePath || "-"}`;
    default:
      return "-";
  }
}

/** 源侧名称（数据流向 chip 的正文）；数据源名由页面解析后传入 */
export function sourceTableName(row: SyncTask, dsNameOf: (id?: number | null) => string): string {
  const t = (row.syncTaskSourceType || "JDBC").toUpperCase();
  if (t === "JDBC") {
    // 从 SELECT ... FROM x 里取表名，取不到就退回数据源名
    const m = /from\s+[`"]?([\w.]+)[`"]?/i.exec(row.syncTaskSourceSql || "");
    return m ? m[1] : dsNameOf(row.syncTaskSourceDatasourceId);
  }
  const p = row.syncTaskSourcePath || "";
  const seg = p.split(/[\\/]/).filter(Boolean);
  return seg.length ? seg[seg.length - 1] : sourceTypeLabel(row);
}

/** 求和（跳过 null：存量日志行没有计数） */
export function sumNum(values: Array<number | null | undefined>): number {
  return values.reduce<number>((acc, v) => acc + (v == null ? 0 : Number(v) || 0), 0);
}

/** 千分位；null 显示「—」 */
export function fmtNum(v?: number | null): string {
  return v == null ? "—" : v.toLocaleString();
}

/** 百分位（P95 用；空数组返回 null，不伪造 0） */
export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

/** 后端时间串统一成 "yyyy-MM-dd HH:mm:ss"（兼容 ISO 的 T 分隔） */
export function normTime(v?: string | null): string {
  return (v || "").replace("T", " ");
}

/** MM-DD HH:mm（工作台「最近执行」用） */
export function shortTime(v?: string | null): string {
  const s = normTime(v);
  return s.length >= 16 ? s.slice(5, 16) : s || "—";
}

/** HH:mm:ss（流水行时刻） */
export function timeOf(v?: string | null): string {
  const s = normTime(v);
  return s.length >= 19 ? s.slice(11, 19) : s || "—";
}

/** 目标表节点的 Schema 徽标（表名带库前缀时取前缀） */
export function targetSchemaOf(row: SyncTask): string {
  const table = row.syncTaskTargetTable || "";
  const dot = table.indexOf(".");
  return dot > 0 ? table.slice(0, dot).toUpperCase() : "TABLE";
}

/** 拓扑任务节点的耗时：只给「有信息量」的三种状态；停用 / 未执行已有灰点与标签，不再重复占宽 */
export function laneCostText(row: SyncTask, runningIds: ReadonlySet<number>): string {
  const st = statusOf(row, runningIds);
  if (st === "running") return "执行中";
  if (st === "disabled") return "";
  if (!row.syncTaskLastStatus) return "";
  return formatCost(row.syncTaskLastCostMs);
}

/** 状态文案（拓扑 / 工作台 / 待处理共用一套） */
export function statusText(row: SyncTask, runningIds: ReadonlySet<number>): string {
  const st = statusOf(row, runningIds);
  if (st === "running") return "运行中";
  if (st === "failed") return "失败";
  if (st === "disabled") return "停用";
  return row.syncTaskLastStatus ? "成功" : "未执行";
}

/** 状态标签色调（与 statusText 同源推导，不另算一套） */
export function statusTagTone(row: SyncTask, runningIds: ReadonlySet<number>): string {
  const st = statusOf(row, runningIds);
  if (st === "failed") return "err";
  if (st === "running") return "info";
  if (st === "disabled") return "muted";
  return row.syncTaskLastStatus ? "success" : "muted";
}

/** 流水行进度条占比（横向口径由调用方给最大值） */
export function evBarPctOf(ev: SyncTaskRunLogItem, maxCost: number): number {
  return Math.min(100, Math.max(3, Math.round(((ev.costMs ?? 0) / maxCost) * 100)));
}

/**
 * 流水行的附加说明：成功给行数概览；失败优先用任务行的最新错误
 * （仅当这条就是最新一次）。存量记录没有读写行数时不再补噪音行。
 * 任务回查由页面传入已解析的任务行。
 */
export function evMessageOf(ev: SyncTaskRunLogItem, task: SyncTask | undefined): string {
  const rows = ev.readCount == null && ev.writeCount == null
    ? ""
    : `读 ${ev.readCount ?? "—"} / 写 ${ev.writeCount ?? "—"} 行`;
  if (ev.status === "SUCCESS") return rows || "执行成功";
  const msg = task && normTime(task.syncTaskLastRunTime) === normTime(ev.runTime) && task.syncTaskLastMessage
    ? task.syncTaskLastMessage
    : "执行失败";
  return rows ? `${msg} · ${rows}` : msg;
}
