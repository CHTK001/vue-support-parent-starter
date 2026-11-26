/**
 * 复制表进度浮层的状态文案。
 *
 * <p>从 {@code DatabaseManagerView.vue} 抽出的纯函数：把后端给的步骤状态码翻成
 * 中文标签（后端没给 {@code statusLabel} 时兜底）。只读入参，不碰页面状态。</p>
 *
 * @author CH
 * @since 4.0.0
 */

/**
 * 步骤状态中文标签（后端没给 statusLabel 时的兜底）。
 *
 * @param status 后端状态码
 * @returns 中文标签；未知状态按「待执行」处理
 */
export function copyStepStateLabel(status?: string): string {
  switch (status) {
    case "SUCCESS":
      return "已完成";
    case "SKIPPED":
      return "已跳过";
    case "ERROR":
    case "FAILED":
      return "失败";
    case "CANCELLED":
      return "已取消";
    case "RUNNING":
      return "进行中";
    default:
      return "待执行";
  }
}
