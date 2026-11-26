import { computed, reactive, ref, type Ref } from "vue";
import { message } from "@repo/core";
import {
  DB_FILTER_OPS,
  dbFilterNeedsValue2,
  dbFilterTakesNoValue,
  dbFilterTakesMultipleValues,
  type DbColumnInfo,
  type DbFilterCondition,
  type DbTableDataResult,
} from "../api/manageConsoles";
import type { Tab } from "../types/dbmTab";

/** 筛选只借用页面的数据上下文、元数据缓存与重载入口，不另建请求或缓存。 */
interface DbmTableFiltersContext {
  tableData: DbTableDataResult;
  activeTabObj: Readonly<Ref<Tab | undefined>>;
  activeDatabase: Readonly<Ref<string>>;
  loadTableColumnsCached: (db: string, table: string, force?: boolean) => Promise<DbColumnInfo[]>;
  loadTableData: (tab: Tab | undefined, page?: number) => Promise<void>;
  persistTablePref: () => void;
}

/** 表数据的排序、自由 WHERE、全表搜索和高级筛选共用同一份响应式状态。 */
export function useDbmTableFilters({
  tableData, activeTabObj, activeDatabase, loadTableColumnsCached, loadTableData, persistTablePref,
}: DbmTableFiltersContext) {
  /** WHERE 过滤条件（已应用值） */
  const filterWhere = ref("");
  /**
   * 全表搜索关键词（任意列 LIKE，Navicat 式）。
   *
   * <p>与 {@link filterWhere} 独立：搜索框只是把「关键词 → OR 条件」这件事
   * 收进一个输入框，最终仍拼进同一条 where 通道（后端 sanitizeWhere 只拦
   * 语句分隔符与注释符，LIKE / OR / 括号全部放行，见 DbConsoleController）。</p>
   */
  const tableSearchQuery = ref("");

  /**
   * 合并「自由 WHERE + 全表搜索」为最终下发的 where 条件。
   *
   * <p>两者都是自由文本通道：回到 {@code loadTableData} 时只认一个 where 参数，
   * 这里把搜索词展开成 {@code (col1 LIKE '%q%' OR col2 LIKE '%q%' …)} 再与
   * 用户手写的 WHERE 按 AND 组合。列名取自已加载的真实列（tableData.columns
   * 或本次行的键），不猜表结构；空结果返回 undefined（不过滤）。</p>
   *
   * @returns 合并后的 WHERE；无任何条件时返回 undefined
   */
  function combinedWhere(): string | undefined {
    const parts: string[] = [];
    const kw = tableSearchQuery.value.trim();
    if (kw) {
      const cols = tableData.columns.length ? tableData.columns : (tableData.rows[0] ? Object.keys(tableData.rows[0]) : []);
      if (cols.length > 0) {
        // LIKE 里的单引号按 SQL 字面量规则转义；% / _ 留给用户当通配符
        const esc = kw.replace(/'/g, "''");
        parts.push(`(${cols.map(c => `\`${c}\` LIKE '%${esc}%'`).join(" OR ")})`);
      }
    }
    if (filterWhere.value.trim()) {
      parts.push(`(${filterWhere.value.trim()})`);
    }
    return parts.length > 0 ? parts.join(" AND ") : undefined;
  }
  /**
   * 数据过滤抽屉是否打开。
   *
   * <p>原先是网格上方的一条过滤横条（默认折叠、过滤中自动撑开）；
   * 现在过滤能力整体收进顶栏「过滤」按钮后面的抽屉，网格上方不再占一整行。
   * 「过滤是否生效」改由按钮上的条件计数徽标表达（{@link filterConditionCount}）——
   * 数据被筛过这件事仍摆在明面上，但不自动弹开任何界面打断浏览。</p>
   */
  const filterDrawerOpen = ref(false);
  /** 当前排序（服务器端） */
  const sortState = reactive<{ prop: string; order: "ASC" | "DESC" | "" }>({ prop: "", order: "" });

  /**
   * 清空排序与过滤条件。
   *
   * <p>这三个是**共享状态**，不是页签私有：切表时若不清，会把上一张表的 {@code ORDER BY} 列名
   * 或高级筛选条件发给新表。新表没有该列时后端直接报错，而 {@code loadTableData} 的 catch
   * 只弹一条提示、**不会清空 {@code tableData}**，于是网格静默保留上一张表的列与数据——现象就是
   * 「页签已切到新表，表头却还是旧表的列」，并连带 {@code pkColumns} 也是旧的，
   * 造成「主键列不可编辑」误判。2026-10-02 JDBC 工作台验收实测复现（无主键表 + score 排序）。</p>
   *
   * <p><b>原实现漏了 {@code activeFilters}</b>（2026-10-05 F5 期间发现）：
   * 手动点「清除过滤」会清它，但切表这条路不会 ——
   * 于是给 A 表设了高级筛选后切到 B 表，B 表的加载请求带着 A 表的列名过去，
   * 必然报错且网格停在旧数据。{@link clearFilter} 的注释里已经写明
   * 「必须同时清掉 filterWhere 与 activeFilters」，这里就是漏了同一处。</p>
   */
  function resetTableQueryState() {
    sortState.prop = "";
    sortState.order = "";
    filterWhere.value = "";
    tableSearchQuery.value = "";
    activeFilters.value = [];
    filterDraft.value = [];
  }

  /**
   * 应用排序（表头点击与表头右键菜单**共用同一入口**）。
   *
   * <p>两处各写一套 `sortState = ...; refresh()` 的后果是「点表头排了序、
   * 菜单里却看不到勾、再点一次也不取消」—— 两个入口各自维护同一份状态，
   * 必然错位。收成一个函数后，联动是结构上成立的，不靠人记。</p>
   *
   * @param prop  排序列；空串表示取消排序
   * @param order 方向；空串表示取消排序
   */
  function applySortState(prop: string, order: "ASC" | "DESC" | ""): void {
    sortState.prop = order ? prop : "";
    sortState.order = order;
    const tab = activeTabObj.value;
    if (!tab) return;
    tableData.page = 1;
    void loadTableData(tab, 1);
  }

  /**
   * 列头排序（服务器端）：切换升/降/取消并重载
   * @param payload ReTable 排序事件
   */
  function onSortChange(payload: { prop: string; order: string | null }): void {
    if (!payload?.prop) return;
    if (!payload.order) {
      applySortState(payload.prop, "");
      return;
    }
    applySortState(payload.prop, payload.order === "descending" ? "DESC" : "ASC");
  }

  /** 应用 WHERE 过滤（回到第一页） */
  function applyFilter(): void {
    const tab = activeTabObj.value;
    if (!tab) return;
    tableData.page = 1;
    // 条件变了就落盘：用户配好筛选条件后最小化的下一个动作就是刷新页面，
    // 那时候还在内存里的条件等于没配。
    persistTablePref();
    void loadTableData(tab, 1);
  }

  /**
   * 清除过滤。
   *
   * <p>必须**同时**清掉 {@link filterWhere} 与 {@link activeFilters}：
   * 只清文本框的话，「清除过滤」清不掉高级筛选设的条件，
   * 而工具条上「N 个条件」标识还亮着 —— 按钮名与实际效果对不上。</p>
   */
  function clearFilter(): void {
    filterWhere.value = "";
    tableSearchQuery.value = "";
    activeFilters.value = [];
    filterDraft.value = [];
    applyFilter();
  }

  /**
   * 抽屉底栏的「清空条件」：清完全部条件后顺手收抽屉。
   *
   * <p>条件清空的同时网格已在背后重查，抽屉没必要再挡着 ——
   * 让用户直接看到干净的网格，比「清完了还要再点一次关闭」少一步。</p>
   */
  function clearDrawerFilters(): void {
    clearFilter();
    filterDrawerOpen.value = false;
  }

  /**
   * 已生效的结构化筛选条件。
   *
   * <p>与 {@link filterWhere}（自由文本）是**两套独立机制**，同时给出时按 AND 组合：
   * 前者的列名过标识符白名单、值走 PreparedStatement 绑定；
   * 后者只能靠「拒绝分隔符」的黑名单。两条路径各自的安全性不该互相依赖。</p>
   */
  const activeFilters = ref<DbFilterCondition[]>([]);
  /**
   * 是否存在生效中的过滤（自由文本或结构化条件任一）。
   *
   * <p>两套机制独立（见上），但对「过滤条该不该自己弹开」这件事是一回事：
   * 只要数据被过滤了，条件就必须摆在明面上。</p>
   */
  const filterActive = computed(() => filterWhere.value.trim() !== "" || tableSearchQuery.value.trim() !== "" || activeFilters.value.length > 0);

  /**
   * 生效中的过滤条件数：WHERE 一条 + 全表搜索一条 + 高级筛选 N 条。
   *
   * <p>顶栏「过滤」按钮上的徽标用它：0 不显示，>0 按钮进入激活态。
   * 折叠横条时代靠「过滤中」两个字提示，现在压缩成一个数字。</p>
   */
  const filterConditionCount = computed(
    () => (filterWhere.value.trim() ? 1 : 0) + (tableSearchQuery.value.trim() ? 1 : 0) + activeFilters.value.length,
  );
  /** 弹窗里正在编辑的草稿（点「取消」不影响已生效的条件） */
  const filterDraft = ref<DbFilterCondition[]>([]);
  /**
   * 筛选面板的列候选。
   *
   * <p>刻意**不复用** `designColumns`：那个只在「设计视图」加载，
   * 在数据页签下是空的，于是筛选面板的列下拉会「能打开但一个选项都没有」——
   * 面板正常、点得开、就是没东西可选，从界面上完全看不出哪里错了。
   * 这里独立拉一次列，筛选与设计视图互不依赖。</p>
   */
  const filterColumns = ref<{ name: string; type?: string; remark?: string }[]>([]);

  /**
   * 加载筛选面板用的列候选。
   *
   * @param tab 当前表页签
   */
  async function loadFilterColumns(tab: Tab): Promise<void> {
    if (!tab.tableName) return;
    try {
      // 筛选面板要的列名 / 类型 / 注释，和表头用的是同一份元数据，直接复用缓存
      const cols = await loadTableColumnsCached(tab.database || activeDatabase.value, tab.tableName);
      filterColumns.value = cols.map(c => ({ name: c.name, type: c.type, remark: c.remark }));
    } catch {
      filterColumns.value = [];
      message.error("加载列信息失败，筛选面板没有可选列");
    }
  }

  /** 打开数据过滤抽屉：高级筛选草稿初始化为已生效条件的副本，列候选随开随拉 */
  function openFilterDrawer(): void {
    const tab = activeTabObj.value;
    if (!tab?.tableName) {
      message.info("先打开一张表再过滤");
      return;
    }
    void loadFilterColumns(tab);
    filterDraft.value = activeFilters.value.map(f => ({ ...f }));
    if (filterDraft.value.length === 0) {
      filterDraft.value.push({ column: "", op: "=", value: "", value2: "" });
    }
    filterDrawerOpen.value = true;
  }

  /**
   * 移除一条已生效的高级筛选条件并立即按剩余条件重新查询（回到第一页）。
   *
   * <p>抽屉「已生效条件」区里的 × 用：条件少了一条，网格必须马上跟上，
   * 不能等用户再点一次「应用」。</p>
   */
  function removeActiveFilter(index: number): void {
    activeFilters.value.splice(index, 1);
    applyFilter();
  }

  /**
   * 应用高级筛选。
   *
   * <p>无列名的行按「跳过」处理而不是拼进 SQL：用户在多行编辑时留一行空是常态，
   * 直接提交会让整条筛选失败并报「列名非法」，而界面上看不出是哪一行的问题。</p>
   */
  function applyDrawerFilters(): void {
    // 有行却一列都没选：当作「还没填完」而不是「清空全部条件」。
    // 否则用户不小心点掉列下拉再点应用，会**静默丢掉所有已生效的筛选**，
    // 表现是「我明明设了条件，怎么全表出来了」。
    if (filterDraft.value.length > 0 && filterDraft.value.every(f => !f.column.trim().length)) {
      message.warning("至少给一条条件选择列名");
      return;
    }
    const usable = filterDraft.value.filter(f => f.column.trim().length > 0);
    const bad = usable.find(f => !DB_FILTER_OPS.includes(f.op as (typeof DB_FILTER_OPS)[number]));
    if (bad) {
      message.warning(`运算符「${bad.op}」不可用`);
      return;
    }
    const missingValue = usable.find(f =>
      !dbFilterTakesNoValue(f.op)
      && (!f.value || !f.value.trim().length)
      && !(dbFilterTakesMultipleValues(f.op) && f.value));
    if (missingValue) {
      message.warning(`条件「${missingValue.column} ${missingValue.op}」还没填值`);
      return;
    }
    const betweenMissing = usable.find(f => dbFilterNeedsValue2(f.op) && !(f.value2 || "").trim().length);
    if (betweenMissing) {
      message.warning(`区间条件「${betweenMissing.column}」缺上界`);
      return;
    }
    activeFilters.value = usable.map(f => ({ ...f }));
    // 应用即收抽屉：条件已生效，网格马上会刷新，抽屉不必再挡着数据。
    filterDrawerOpen.value = false;
    const tab = activeTabObj.value;
    if (tab) {
      tableData.page = 1;
      // 必须落盘。这个函数**不走** applyFilter()（高级筛选在抽屉底栏应用、
      // WHERE 是抽屉输入框回车，两条路径），早先只在 applyFilter 里调
      // persistTablePref()，结果「高级筛选配好的条件刷新即丢」——
      // 而 WHERE 那条却正常，现象上像是「高级筛选功能有 bug」。
      persistTablePref();
      void loadTableData(tab, 1);
    }
  }

  return {
    filterWhere, tableSearchQuery, combinedWhere, filterDrawerOpen, sortState, resetTableQueryState,
    applySortState, onSortChange, applyFilter, clearFilter, clearDrawerFilters, activeFilters,
    filterActive, filterConditionCount, filterDraft, filterColumns, openFilterDrawer, removeActiveFilter,
    applyDrawerFilters,
  };
}
