/**
 * 数据库管理页的 DOM 侧小工具。
 *
 * <p>从 {@code DatabaseManagerView.vue} 抽出的零状态函数：落盘下载、取 {@code prompt}
 * 返回值、读网格框选区域、判定事件目标是否是输入控件或加载中元素。全部只读入参
 * 与 DOM，不持有页面状态。</p>
 *
 * @author CH
 * @since 4.0.0
 */

/**
 * 把后端返回的内容落盘为文件。
 *
 * @param filename 文件名
 * @param content  文件内容
 * @param mime     MIME 类型
 */
export function downloadText(filename: string, content: string, mime: string): void {
  // CSV 带 BOM，Excel 打开中文才不乱码
  const needsBom = mime.includes("csv");
  const blob = new Blob([needsBom ? "\ufeff" : "", content], { type: `${mime};charset=utf-8;` });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

/**
 * 归一化 ElMessageBox.prompt 的返回值。
 *
 * <p>Element Plus 不同版本 prompt 的 resolve 结果可能是字符串，也可能是
 * {@code { value, action }}；统一取出并 trim，避免 {@code .trim is not a function}。</p>
 *
 * @param res prompt 结果
 */
export function promptValue(res: unknown): string {
  const raw = typeof res === "string" ? res : (res as { value?: unknown } | null)?.value;
  return raw == null ? "" : String(raw).trim();
}

/**
 * 读取网格里框选区域的文本（TSV，可直接粘进 Excel）。
 *
 * <p>vxe 的区域选择只画一层 overlay（{@code .vxe-table--cell-area}），并且把
 * 复制实现挂在表格实例的可选方法上（{@code handleCyClAreaEvent}），本仓这套
 * 构建里并不存在 —— 所以这里按几何关系自己取：把 overlay 的矩形和每个单元格
 * 的矩形求交。</p>
 *
 * <p>单格点选（1×1）返回 null：Ctrl+C 在那种情况下仍应保持原来的
 * 「复制整张表」语义，否则用户随手点一下单元格就会改变老习惯。</p>
 *
 * @returns TSV 文本；没有多格框选时返回 null
 */
export function readGridAreaText(): string | null {
  const main = document.querySelector<HTMLElement>(".vxe-table--cell-area .vxe-table--cell-main-area");
  if (!main) return null;
  const area = main.getBoundingClientRect();
  if (area.width < 2 || area.height < 2) return null;
  const table = main.closest(".vxe-table");
  if (!table) return null;
  const lines: string[] = [];
  let picked = 0;
  for (const row of table.querySelectorAll<HTMLElement>(".vxe-body--row")) {
    const values: string[] = [];
    for (const cell of row.querySelectorAll<HTMLElement>(".vxe-body--column")) {
      const r = cell.getBoundingClientRect();
      const hit = r.right > area.left && r.left < area.right && r.bottom > area.top && r.top < area.bottom;
      if (!hit) continue;
      values.push((cell.querySelector<HTMLElement>(".dbm-cell-value, .dbm-cell-blob-text")?.innerText ?? "").trim());
      picked += 1;
    }
    if (values.length) lines.push(values.join("\t"));
  }
  return picked >= 2 ? lines.join("\n") : null;
}

/**
 * 判断键盘事件是否落在文本输入控件里（页面级快捷键要给它们让路）。
 *
 * @param target 事件目标
 * @returns 是否在输入类控件里
 */
export function isTextEditingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.closest !== "function") return false;
  if (el.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) return true;
  return Boolean(el.closest(".cm-editor, .CodeMirror, .vxe-cell--edit, .dbm-sql-editor"));
}

/**
 * 右键目标是否落在「加载中」的元素上。
 *
 * 加载动画（占位文字 + 转圈 + 全屏/半屏遮罩）没有右键语义：业务菜单里此时什么都没有选中，
 * 弹出去只有不可用的项；浏览器菜单的「粘贴/全选/.reload」对动画也没有意义。
 *
 * 已覆盖的场景：
 *  - 连接树端：懒加载库/表/字段/对象分类时的 `.dbm-tree-loading`（`dbm-spinner` 在这片里）
 *  - 数据层：表格层 v-loading / vxe-loading 的全屏遮罩
 *  - 预览/同步：数据导入预览、文档预览、结构同步比较的载载入层
 *
 * @param target 右键事件的目标节点
 * @returns 是否是加载中元素
 */
export function isDbmLoadingTarget(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  if (target.closest(".dbm-tree-loading")) return true;
  if (target.closest(".dbm-sync-compare-mask, .dbm-import-preview-hint, .dbm-doc-preview-loading")) return true;
  if (target.closest(".el-loading-mask, .vxe-loading")) return true;
  return false;
}
