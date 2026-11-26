import { ref, type Ref } from "vue";
import { message } from "@repo/core";
import { ElMessageBox } from "element-plus";
import type { Tab } from "../types/dbmTab";
import type { QueryHistoryItem, SqlTemplateItem } from "../types/dbmTable";
import { HISTORY_KEY, HISTORY_LIMIT, TPL_KEY, TPL_LIMIT } from "../constants/dbmConstants";
import { promptValue } from "../utils/dbmDom";

/** 查询历史与 SQL 模板共用当前编辑器上下文，面板显示互斥。 */
export function useDbmSqlLibrary(activeTabObj: Readonly<Ref<Tab | undefined>>) {
  /**
   * 从 localStorage 读历史。
   *
   * <p>存储损坏（被别的标签页写坏、手工改坏）时返回空数组而不是抛错 ——
   * 历史是便利功能，不该因为它坏了就打不开查询页签。</p>
   */
  function loadQueryHistory(): QueryHistoryItem[] {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as QueryHistoryItem[]) : [];
    } catch {
      return [];
    }
  }
  const queryHistory = ref<QueryHistoryItem[]>(loadQueryHistory());
  const historyVisible = ref(false);
  /** 切换历史面板显示（与模板面板互斥，避免两个面板叠在一起） */
  function toggleHistory(): void {
    historyVisible.value = !historyVisible.value;
    if (historyVisible.value) templatesVisible.value = false;
  }
  /** 记一条执行历史（最新在前；同一段 SQL 不重复记） */
  function pushQueryHistory(sql: string, summary: string): void {
    const text = sql.trim();
    if (!text) return;
    const at = new Date().toLocaleTimeString("zh-CN", { hour12: false });
    const rest = queryHistory.value.filter(h => h.sql !== text);
    queryHistory.value = [{ at, sql: text, summary }, ...rest].slice(0, HISTORY_LIMIT);
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(queryHistory.value));
    } catch {
      // 配额满 / 隐私模式禁写：历史降级为「仅本次会话」，不影响查询功能
      message.warning("查询历史无法持久化（浏览器存储不可用），本次会话内仍可回看");
    }
  }
  /** 点历史条目把 SQL 回填编辑器 */
  function loadFromHistory(sql: string): void {
    const tab = activeTabObj.value;
    if (!tab) return;
    tab.sql = sql;
    historyVisible.value = false;
  }
  /** 清空历史（localStorage 也要清，否则刷新后又回来） */
  function clearQueryHistory(): void {
    queryHistory.value = [];
    try {
      localStorage.removeItem(HISTORY_KEY);
    } catch {
      // 同上：清不了就只清内存，提示一次
    }
    message.success("查询历史已清空");
  }

  /**
   * 从 localStorage 读模板。
   *
   * <p>存储损坏时返回空数组而不是抛错 —— 模板是便利功能，
   * 不该因为它坏了就打不开查询页签（与历史同一策略）。</p>
   *
   * @returns 模板列表
   */
  function loadSqlTemplates(): SqlTemplateItem[] {
    try {
      const raw = localStorage.getItem(TPL_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as SqlTemplateItem[]) : [];
    } catch {
      return [];
    }
  }
  const sqlTemplates = ref<SqlTemplateItem[]>(loadSqlTemplates());
  const templatesVisible = ref(false);
  /** 持久化模板（配额满 / 隐私模式降级为仅本次会话，与历史同策略） */
  function persistSqlTemplates(): void {
    try {
      localStorage.setItem(TPL_KEY, JSON.stringify(sqlTemplates.value));
    } catch {
      message.warning("SQL 模板无法持久化（浏览器存储不可用），本次会话内仍可使用");
    }
  }
  /** 切换模板面板显示（与查询历史互斥） */
  function toggleTemplates(): void {
    templatesVisible.value = !templatesVisible.value;
    if (templatesVisible.value) historyVisible.value = false;
  }
  /** 把当前编辑器 SQL 存为模板（同名覆盖，走 prompt 与重命名表同款归一化） */
  async function saveSqlTemplate(): Promise<void> {
    const tab = activeTabObj.value;
    const sql = (tab?.sql || "").trim();
    if (!sql) {
      message.warning("当前编辑器没有可保存的 SQL");
      return;
    }
    try {
      const res = await ElMessageBox.prompt("模板名称（同名将覆盖）", "保存 SQL 模板", {
        inputValue: "",
        inputPlaceholder: "如：近 7 天订单汇总",
        inputValidator: (v: string) => (v && v.trim() ? true : "请输入模板名称"),
      });
      const name = promptValue(res);
      if (!name) return;
      const at = new Date().toLocaleString("zh-CN", { hour12: false });
      const rest = sqlTemplates.value.filter(t => t.name !== name);
      sqlTemplates.value = [{ name, sql, at }, ...rest].slice(0, TPL_LIMIT);
      persistSqlTemplates();
      message.success(`模板「${name}」已保存`);
    } catch {
      // 用户取消 prompt（reject 是正常路径，不提示）
    }
  }
  /** 点模板条目把 SQL 回填编辑器 */
  function loadSqlTemplate(t: SqlTemplateItem): void {
    const tab = activeTabObj.value;
    if (!tab) return;
    tab.sql = t.sql;
    templatesVisible.value = false;
    message.success(`已载入模板「${t.name}」`);
  }
  /** 删一个模板（localStorage 同步清） */
  function removeSqlTemplate(name: string): void {
    sqlTemplates.value = sqlTemplates.value.filter(t => t.name !== name);
    persistSqlTemplates();
  }

  return {
    queryHistory, historyVisible, toggleHistory, pushQueryHistory, loadFromHistory, clearQueryHistory,
    sqlTemplates, templatesVisible, toggleTemplates, saveSqlTemplate, loadSqlTemplate, removeSqlTemplate,
  };
}
