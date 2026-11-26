/**
 * 数据库文档导出的错误文案。
 *
 * <p>从 {@code DatabaseManagerView.vue} 抽出的纯函数：把后端报文翻成用户能照做的一句
 * 提示。只读入参，不碰页面状态。</p>
 *
 * @author CH
 * @since 4.0.0
 */

/**
 * 文档导出/预览失败的友好文案。
 *
 * <p>后端对「主数据源（datasourceId=0）」一律抛
 * {@code 本操作必须显式指定数据源}，HTTP 层再包一层 500/409 + JSON。
 * 原样抛给用户就是一段看不懂的报文，这里翻成一句可执行的提示。</p>
 *
 * @param e 异常
 * @returns 可直接展示的文案
 */
export function documentErrorMessage(e: unknown): string {
  const raw = String((e as Error)?.message ?? e);
  if (raw.includes("必须显式指定数据源")) {
    return "主数据源不支持文档导出/预览，请从数据源中心的具体数据源进入后再试";
  }
  return raw;
}
