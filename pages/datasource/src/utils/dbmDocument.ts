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
 * <p>旧版后端可能仍拒绝应用主库（datasourceId=0），这里提示更新后端。
 * 当前后端已通过主库连接池支持文档采集，其余错误保留原始原因。</p>
 *
 * @param e 异常
 * @returns 可直接展示的文案
 */
export function documentErrorMessage(e: unknown): string {
  const raw = String((e as Error)?.message ?? e);
  if (raw.includes("必须显式指定数据源")) {
    return "当前后端尚未支持应用主库文档，请更新后端后重试";
  }
  return raw;
}
