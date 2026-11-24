/**
 * 状态 / 任务态 → Element Plus tag 类型的统一映射
 *
 * 语义与旧静态页 badge 一致：
 *   ok   → success（已最新 / 已更新）
 *   warn → warning（有新版本 / 需人工）
 *   err  → danger（检查失败 / 下载失败）
 *   info → info（已安装 / 演练跳过 / 未知）
 */

export type TagType = "success" | "warning" | "danger" | "info" | "primary";

/** 软件状态 → tag 类型 */
export function statusTagType(status?: string): TagType {
  switch (status) {
    case "UP_TO_DATE":
    case "UPDATED":
      return "success";
    case "NEW_VERSION_AVAILABLE":
    case "NEEDS_MANUAL":
      return "warning";
    case "CHECK_FAILED":
    case "DOWNLOAD_FAILED":
      return "danger";
    case "INSTALLED":
    case "SKIPPED_DRY_RUN":
      return "info";
    default:
      return "info";
  }
}

/** 任务状态 → tag 类型 */
export function jobStateTagType(state?: string): TagType {
  switch (state) {
    case "DONE":
      return "success";
    case "FAILED":
      return "danger";
    case "RUNNING":
      return "primary";
    default:
      return "info";
  }
}

/** 任务是否可取消（排队 / 运行中） */
export function jobCancellable(state?: string): boolean {
  return state === "QUEUED" || state === "RUNNING";
}

/** 软件状态 → 中文文案（未识别状态原样显示，空值 '-'） */
export function statusText(status?: string): string {
  switch (status) {
    case "NEW_VERSION_AVAILABLE":
      return "有新版本";
    case "DOWNLOAD_FAILED":
      return "下载失败";
    case "CHECK_FAILED":
      return "检查失败";
    case "NEEDS_MANUAL":
      return "需人工";
    case "UP_TO_DATE":
      return "已最新";
    case "UPDATED":
      return "已更新";
    case "INSTALLED":
      return "已安装";
    case "SKIPPED_DRY_RUN":
      return "演练跳过";
    default:
      return status || "-";
  }
}

/** 软件状态 → 状态圆点类名（配色定义在 styles/common.css 的 koi 令牌段） */
export function statusDot(status?: string): string {
  switch (status) {
    case "UP_TO_DATE":
    case "UPDATED":
      return "st-ok";
    case "NEW_VERSION_AVAILABLE":
    case "NEEDS_MANUAL":
      return "st-warn";
    case "CHECK_FAILED":
    case "DOWNLOAD_FAILED":
      return "st-err";
    case "INSTALLED":
    case "SKIPPED_DRY_RUN":
      return "st-info";
    default:
      return "st-off";
  }
}

/** 任务状态 → 中文文案 */
export function jobStateText(state?: string): string {
  switch (state) {
    case "QUEUED":
      return "排队中";
    case "RUNNING":
      return "运行中";
    case "DONE":
      return "已完成";
    case "FAILED":
      return "失败";
    case "CANCELLED":
      return "已取消";
    default:
      return state || "-";
  }
}

/** 任务状态 → 状态圆点类名 */
export function jobStateDot(state?: string): string {
  switch (state) {
    case "RUNNING":
      return "st-info";
    case "DONE":
      return "st-ok";
    case "FAILED":
      return "st-err";
    case "CANCELLED":
      return "st-warn";
    default:
      return "st-off";
  }
}

/** ISO 时间 → 本地展示（YYYY-MM-DD HH:mm:ss），空值返回 '-' */
export function fmtTime(iso?: string): string {
  if (!iso) return "-";
  return iso.replace("T", " ").slice(0, 19);
}

/** 日期部分（YYYY-MM-DD），空值返回 '-' */
export function fmtDate(iso?: string): string {
  if (!iso) return "-";
  return iso.slice(0, 10);
}
