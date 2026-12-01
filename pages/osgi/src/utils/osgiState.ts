/**
 * OSGi bundle 状态展示口径。
 *
 * <p>模块清单、生命周期状态带与架构预览共用同一套配色/中文名，
 * 避免同一状态在页面不同区域出现两种颜色或两种叫法。</p>
 */

/**
 * 状态 → 配色（LED、状态带与架构预览节点共用）。
 *
 * <p>ACTIVE=--status-success、STARTING=--status-warning、RESOLVED=--brand-500、
 * STOPPING=--brand-400、INSTALLED=--metric-net、UNINSTALLED=--status-error。</p>
 *
 * @param state OSGi bundle 状态
 * @return CSS 颜色值（var(...) 形式）
 */
export function stateColor(state: string): string {
  switch (state) {
    case "ACTIVE":
      return "var(--status-success)";
    case "STARTING":
      return "var(--status-warning)";
    case "RESOLVED":
      return "var(--brand-500)";
    case "STOPPING":
      return "var(--brand-400)";
    case "INSTALLED":
      return "var(--metric-net)";
    case "UNINSTALLED":
      return "var(--status-error)";
    default:
      return "var(--text-tertiary)";
  }
}

/**
 * 状态中文名，未知状态原样返回。
 *
 * @param state OSGi bundle 状态
 * @return 展示文本
 */
export function stateText(state: string): string {
  const labels: Record<string, string> = {
    ACTIVE: "运行中",
    RESOLVED: "已解析",
    INSTALLED: "已安装",
    STARTING: "启动中",
    STOPPING: "停止中",
    UNINSTALLED: "已卸载",
  };
  return labels[state] ?? state;
}
