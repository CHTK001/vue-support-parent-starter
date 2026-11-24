/**
 * SQL 试跑控制台组合式函数（数据源运行时管理，A1 抽取 + B2 书签）。
 *
 * <p>联邦 / 分片两个页签的 SQL 试跑控制台共用同一套状态机：输入、结果、错误、
 * 执行态、会话内试跑历史（最近 {@link SQL_HISTORY_LIMIT} 条，选择回填）与
 * SQL 书签（B2，localStorage 持久化，收藏 / 回填 / 删除）。
 * 每个控制台调用一次 {@link useSqlConsole}，互不共享状态。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
import { reactive, ref, type ComputedRef } from "vue";
import { ElMessage } from "element-plus";
import type { DsQueryResult } from "../api/dsHubApi";
import { errMsg, exportQueryCsv } from "../dsHubUtils";

/** 试跑历史条目（会话内最近 N 条成功记录，不落库） */
export interface SqlHistoryItem {
  sql: string;
  at: number;
  rowCount: number;
  elapsedMs: number;
}

/** B2：SQL 书签条目（localStorage 持久化） */
export interface SqlBookmark {
  sql: string;
  at: number;
}

/** 历史上限（仅会话内） */
const SQL_HISTORY_LIMIT = 20;

/** 书签上限（localStorage 持久化，超出淘汰最旧） */
const SQL_BOOKMARK_LIMIT = 50;

/** 控制台类别（同时用于书签的 localStorage 键） */
export type SqlConsoleKind = "calcite" | "sharding";

/**
 * 创建一个 SQL 试跑控制台。
 *
 * @param kind 控制台类别（决定书签存储键）
 * @param exec 试跑执行器（联邦 / 分片查询接口）
 * @param sample 示例 SQL（无可用示例时为空串，「填入示例」按钮禁用）
 * @param consoleName 导出 CSV 文件名前缀
 */
export function useSqlConsole(
  kind: SqlConsoleKind,
  exec: (sql: string) => Promise<DsQueryResult>,
  sample: ComputedRef<string>,
  consoleName: string,
) {
  const storageKey = `ds-hub:sql-bookmarks:${kind}`;

  const sql = ref("");
  const result = ref<DsQueryResult | null>(null);
  const error = ref("");
  const running = ref(false);

  // A2：试跑历史（会话内，选择回填）
  const history = ref<SqlHistoryItem[]>([]);
  const historyPick = ref<number | null>(null);

  // B2：SQL 书签（localStorage 持久化，收藏 / 回填 / 删除）
  const bookmarks = ref<SqlBookmark[]>(loadBookmarks());
  const bookmarkPick = ref<number | null>(null);

  function loadBookmarks(): SqlBookmark[] {
    try {
      const raw = localStorage.getItem(storageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed)
        ? parsed.filter((b) => b && typeof b.sql === "string").slice(0, SQL_BOOKMARK_LIMIT)
        : [];
    } catch {
      return [];
    }
  }

  function persistBookmarks() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(bookmarks.value));
    } catch {
      // 存储不可用（隐私模式 / 超出配额）时静默降级为会话内书签
    }
  }

  function pushHistory(s: string, r: DsQueryResult) {
    history.value = [{ sql: s, at: Date.now(), rowCount: r.rowCount, elapsedMs: r.elapsedMs },
      ...history.value.filter((h) => h.sql !== s)].slice(0, SQL_HISTORY_LIMIT);
  }

  /** 选择历史记录回填输入框 */
  function applyHistory(index: unknown) {
    const item = history.value[Number(index)];
    if (!item) return;
    sql.value = item.sql;
    historyPick.value = null;
  }

  /** 填入示例 SQL */
  function fillSample() {
    if (sample.value) {
      sql.value = sample.value;
    }
  }

  async function runQuery() {
    if (!sql.value.trim()) {
      ElMessage.warning("请输入 SQL");
      return;
    }
    running.value = true;
    error.value = "";
    try {
      const s = sql.value.trim();
      result.value = await exec(s);
      pushHistory(s, result.value);
    } catch (e) {
      result.value = null;
      error.value = errMsg(e);
      ElMessage.error(`试跑失败：${errMsg(e)}`);
    } finally {
      running.value = false;
    }
  }

  /** B2：收藏当前输入的 SQL（按原文去重，最新在前，超上限淘汰最旧） */
  function addBookmark() {
    const s = sql.value.trim();
    if (!s) return;
    if (bookmarks.value.some((b) => b.sql === s)) {
      ElMessage.info("该 SQL 已在书签中");
      return;
    }
    bookmarks.value = [{ sql: s, at: Date.now() }, ...bookmarks.value].slice(0, SQL_BOOKMARK_LIMIT);
    persistBookmarks();
    ElMessage.success("已收藏当前 SQL");
  }

  /** B2：删除书签（删除后清空选择，避免残留失效索引） */
  function removeBookmark(index: number) {
    bookmarks.value = bookmarks.value.filter((_, i) => i !== Number(index));
    bookmarkPick.value = null;
    persistBookmarks();
  }

  /** B2：选择书签回填输入框（保留选中项，「删书签」按钮据此保持可用） */
  function applyBookmark(index: unknown) {
    const item = bookmarks.value[Number(index)];
    if (!item) return;
    sql.value = item.sql;
  }

  /** A2：导出当前结果 CSV */
  function exportCsv() {
    exportQueryCsv(result.value, consoleName);
  }

  /** 书签下拉选项的单行摘要（压平空白 + 截断） */
  function excerpt(s: string): string {
    const t = s.replace(/\s+/g, " ").trim();
    return t.length > 42 ? `${t.slice(0, 42)}…` : t;
  }

  return reactive({
    sql,
    result,
    error,
    running,
    history,
    historyPick,
    sample,
    bookmarks,
    bookmarkPick,
    runQuery,
    applyHistory,
    fillSample,
    addBookmark,
    removeBookmark,
    applyBookmark,
    exportCsv,
    excerpt,
  });
}

/** SQL 试跑控制台实例（reactive 包装，模板内直接访问属性即自动解包） */
export type SqlConsole = ReturnType<typeof useSqlConsole>;
