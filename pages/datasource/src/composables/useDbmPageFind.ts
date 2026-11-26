import { computed, nextTick, ref, watch } from "vue";
import type { DbTableDataResult } from "../api/manageConsoles";
import type { FindMatch } from "../types/dbmTable";
import { formatCellValue } from "../utils/dbmCellFormat";

/** 当前已加载页的查找状态、命中定位与键盘操作；不请求表数据。 */
export function useDbmPageFind(tableData: Pick<DbTableDataResult, "rows" | "columns">) {
  const findOpen = ref(false);
  const findQuery = ref("");
  const findCursor = ref(0);

  /** 当前页里命中查询的单元格（按行序、列序） */
  const findMatches = computed<FindMatch[]>(() => {
    const q = findQuery.value.trim().toLowerCase();
    if (!q) return [];
    const out: FindMatch[] = [];
    tableData.rows.forEach((row, rowIndex) => {
      for (const column of tableData.columns) {
        if (formatCellValue(row[column]).toLowerCase().includes(q)) {
          out.push({ rowIndex, column, row });
        }
      }
    });
    return out;
  });

  /** 当前定位到的命中项（用于高亮） */
  const findHit = computed(() => findMatches.value[findCursor.value] ?? null);

  watch(findQuery, () => {
    findCursor.value = 0;
  });

  /** 打开查找条并聚焦输入框 */
  function openFind(): void {
    findOpen.value = true;
    void nextTick(() => {
      document.querySelector<HTMLInputElement>('[data-testid="dbm-find-input"] input')?.focus();
    });
  }

  /** 关闭查找条并清掉高亮 */
  function closeFind(): void {
    findOpen.value = false;
    findQuery.value = "";
    findCursor.value = 0;
  }

  /**
   * 跳到下 / 上一个命中项并把它滚进视野。
   *
   * @param step 1=下一个，-1=上一个
   */
  function stepFind(step: number): void {
    const total = findMatches.value.length;
    if (!total) return;
    findCursor.value = (findCursor.value + step + total) % total;
    void nextTick(() => {
      const hit = findHit.value;
      if (!hit) return;
      document.querySelectorAll(".vxe-body--row")[hit.rowIndex]
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
  }

  /** 查找框里的 Enter：Shift 反向 */
  function onFindEnter(e: KeyboardEvent): void {
    stepFind(e.shiftKey ? -1 : 1);
  }

  return { findOpen, findQuery, findCursor, findMatches, findHit, openFind, closeFind, stepFind, onFindEnter };
}
