/**
 * 数据源运行时管理页核心共享状态（A1 页签拆分）。
 *
 * <p>模块级单例 store：概览 / 联邦 / 分片规则清单、台账、列表筛选、手动刷新、
 * 行内启停、删除、健康检查、成员连接测试等跨页签共享的数据与操作都收敛在这里。
 * 各页签面板组件通过 useDsHubCore() 取同一份状态，行为与拆分前的单文件实现一致。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
import { computed, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { fetchDataSources, type DataSourceInfo } from "@pages/datasource/src/api";
import {
  deleteFederation,
  deleteShardingRule,
  federationHealth,
  fetchOverview,
  listFederations,
  listShardingRules,
  refreshFederations,
  refreshSharding,
  saveFederation,
  saveShardingRule,
  testConnection,
  type DsCalciteFederation,
  type DsRuntimeOverview,
  type DsShardingRule,
  type FederationHealthRow,
  type FederationMember,
  type ShardingDbMember,
} from "../api/dsHubApi";
import { errMsg, escapeRegExp, isConcurrencyConflict } from "../dsHubUtils";

/** 页签清单（顺序即展示顺序） */
export const TAB_NAMES = ["overview", "calcite", "sharding", "tables", "materialized", "partition"] as const;

/** 页签名 */
export type TabName = (typeof TAB_NAMES)[number];

/** 路由 query.tab → 合法页签名（非法值回落概览） */
export function normalizeTab(v: unknown): TabName {
  return TAB_NAMES.includes(v as TabName) ? (v as TabName) : "overview";
}

/** 联邦成员编辑行（台账选择带出 sourceId） */
export interface FedMemberRow extends FederationMember {
  sourceId?: number | null;
}

/** 分库成员编辑行（台账选择带出 sourceId） */
export interface RuleDbRow extends ShardingDbMember {
  sourceId?: number | null;
}

// ==================== 模块级单例状态 ====================
const activeTab = ref<TabName>("overview");
const overview = ref<DsRuntimeOverview | null>(null);
const federations = ref<DsCalciteFederation[]>([]);
const rules = ref<DsShardingRule[]>([]);
const listLoading = ref(false);
const togglingKey = ref("");
const saving = ref(false);
const testingKey = ref("");
const healthChecking = ref(false);
const healthRows = ref<FederationHealthRow[]>([]);
const refreshing = ref<"calcite" | "sharding" | "">("");
/** 物理表页签当前选中的分片规则 id（删除规则时同步清空，编辑器状态由 TablesPanel 响应重置） */
const ptRuleId = ref<number | null>(null);

// 台账（惰性加载，联邦 / 分片成员编辑弹窗共用）
const ledger = ref<DataSourceInfo[]>([]);
let ledgerLoaded = false;

async function ensureLedger(): Promise<DataSourceInfo[]> {
  if (!ledgerLoaded) {
    ledger.value = await fetchDataSources();
    ledgerLoaded = true;
  }
  return ledger.value;
}

// ==================== 加载 ====================
async function loadOverview() {
  try {
    overview.value = await fetchOverview();
  } catch (e) {
    ElMessage.error(`加载概览失败：${errMsg(e)}`);
  }
}

async function loadFederations() {
  try {
    federations.value = await listFederations();
  } catch (e) {
    ElMessage.error(`加载联邦配置失败：${errMsg(e)}`);
  }
}

async function loadRules() {
  try {
    rules.value = await listShardingRules();
  } catch (e) {
    ElMessage.error(`加载分片规则失败：${errMsg(e)}`);
  }
}

async function loadAll() {
  listLoading.value = true;
  try {
    await Promise.all([loadOverview(), loadFederations(), loadRules()]);
  } finally {
    listLoading.value = false;
  }
}

// ==================== A3：列表筛选 ====================
/** 联邦列表按 Schema 名 / 备注关键字筛选 */
const fedKeyword = ref("");
const fedFiltered = computed(() => {
  const kw = fedKeyword.value.trim().toLowerCase();
  if (!kw) return federations.value;
  return federations.value.filter((f) =>
    f.schemaName?.toLowerCase().includes(kw) || f.remark?.toLowerCase().includes(kw));
});

/** 分片规则列表筛选：关键字（逻辑表 / 分片列 / 备注）+ 算法 + 状态 */
const ruleKeyword = ref("");
const ruleAlgorithmFilter = ref<string | null>(null);
const ruleStatusFilter = ref<string | null>(null);
const rulesFiltered = computed(() => {
  const kw = ruleKeyword.value.trim().toLowerCase();
  return rules.value.filter((r) => {
    if (ruleAlgorithmFilter.value && r.algorithm !== ruleAlgorithmFilter.value) return false;
    if (ruleStatusFilter.value && String(r.enabled ?? 1) !== ruleStatusFilter.value) return false;
    if (!kw) return true;
    return r.logicTable?.toLowerCase().includes(kw) || r.shardingColumn?.toLowerCase().includes(kw)
      || r.remark?.toLowerCase().includes(kw);
  });
});

// ==================== 手动刷新 / 健康检查 ====================
async function doRefresh(kind: "calcite" | "sharding") {
  // 高危确认：刷新会按当前配置重建运行时数据源与路由
  try {
    await ElMessageBox.confirm(
      kind === "calcite"
        ? "刷新将按当前启用配置重建 Calcite 联邦数据源与路由，过程中联邦 SQL 试跑可能短暂失败。确定继续？"
        : "刷新将按当前启用规则重建分片数据源与路由，过程中分片查询可能短暂失败。确定继续？",
      "手动刷新", { type: "warning", confirmButtonText: "刷新", cancelButtonText: "取消" },
    );
  } catch {
    return; // 用户取消
  }
  refreshing.value = kind;
  try {
    const res = kind === "calcite" ? await refreshFederations() : await refreshSharding();
    ElMessage.success(`刷新完成：${res.message || "OK"}`);
    await loadAll();
  } catch (e) {
    ElMessage.error(`刷新失败：${errMsg(e)}`);
  } finally {
    refreshing.value = "";
  }
}

// B1：联邦成员健康检查
async function doFederationHealth() {
  healthChecking.value = true;
  try {
    healthRows.value = await federationHealth();
  } catch (e) {
    healthRows.value = [];
    ElMessage.error(`健康检查失败：${errMsg(e)}`);
  } finally {
    healthChecking.value = false;
  }
}

// ==================== 行内启停（翻转 enabled 直接保存生效） ====================
async function toggleFederation(row: DsCalciteFederation, next: boolean) {
  if (!row.id || togglingKey.value) return;
  togglingKey.value = `f-${row.id}`;
  try {
    await saveFederation({ ...row, enabled: next ? 1 : 0 });
    ElMessage.success(`联邦「${row.schemaName}」已${next ? "启用" : "停用"}`);
    await loadAll();
  } catch (e) {
    if (isConcurrencyConflict(e)) {
      ElMessage.warning(`启停失败：${errMsg(e)}`);
      await loadAll();
    } else {
      ElMessage.error(`启停失败：${errMsg(e)}`);
    }
  } finally {
    togglingKey.value = "";
  }
}

async function toggleRule(row: DsShardingRule, next: boolean) {
  if (!row.id || togglingKey.value) return;
  togglingKey.value = `s-${row.id}`;
  try {
    await saveShardingRule({ ...row, enabled: next ? 1 : 0 });
    ElMessage.success(`分片规则「${row.logicTable}」已${next ? "启用" : "停用"}`);
    await loadAll();
  } catch (e) {
    if (isConcurrencyConflict(e)) {
      ElMessage.warning(`启停失败：${errMsg(e)}`);
      await loadAll();
    } else {
      ElMessage.error(`启停失败：${errMsg(e)}`);
    }
  } finally {
    togglingKey.value = "";
  }
}

// ==================== 删除（高危确认） ====================
async function removeFederation(row: DsCalciteFederation) {
  try {
    await ElMessageBox.prompt(
      `高危操作：将删除联邦「${row.schemaName}」，立即生效且不可恢复。请输入 Schema 名「${row.schemaName}」确认：`,
      "删除联邦", {
        type: "warning", confirmButtonText: "确认删除", cancelButtonText: "取消",
        inputPattern: new RegExp(`^${escapeRegExp(row.schemaName)}$`),
        inputErrorMessage: `输入与「${row.schemaName}」不一致，未执行删除`,
      });
  } catch {
    return; // 用户取消
  }
  try {
    await deleteFederation(row.id!);
    ElMessage.success("联邦已删除并即时生效");
    await loadAll();
  } catch (e) {
    ElMessage.error(`删除失败：${errMsg(e)}`);
  }
}

/** 删除分片规则；成功返回被删规则 id（供物理表页签清空当前选中），失败/取消返回 null */
async function removeRule(row: DsShardingRule): Promise<number | null> {
  try {
    await ElMessageBox.prompt(
      `高危操作：将删除分片规则「${row.logicTable}」，立即生效且不可恢复。请输入逻辑表名「${row.logicTable}」确认：`,
      "删除分片规则", {
        type: "warning", confirmButtonText: "确认删除", cancelButtonText: "取消",
        inputPattern: new RegExp(`^${escapeRegExp(row.logicTable)}$`),
        inputErrorMessage: `输入与「${row.logicTable}」不一致，未执行删除`,
      });
  } catch {
    return null; // 用户取消
  }
  try {
    await deleteShardingRule(row.id!);
    ElMessage.success("分片规则已删除并即时生效");
    // 物理表页签正选中该规则时同步清空（TablesPanel watch ptRuleId 重置编辑器）
    if (ptRuleId.value === row.id) {
      ptRuleId.value = null;
    }
    await loadAll();
    return row.id ?? null;
  } catch (e) {
    ElMessage.error(`删除失败：${errMsg(e)}`);
    return null;
  }
}

// ==================== 成员连接测试（保存前预检，不落库） ====================
/** 测试单个成员连接（联邦成员 / 分库成员通用） */
async function testMemberConn(kind: "fed" | "rule", row: FedMemberRow | RuleDbRow, index: number) {
  const url = row.url?.trim();
  if (!url) {
    ElMessage.warning("请先填写该成员的 JDBC URL（URL 留空的引用型分库成员由后端按已注册数据源解析）");
    return;
  }
  const key = `${kind}-${index}`;
  testingKey.value = key;
  try {
    const r = await testConnection({
      url,
      username: row.username || null,
      password: row.password || null,
      driverClassName: row.driverClassName || null,
    });
    if (r.ok) {
      ElMessage.success(`连接成功：${r.server ?? "unknown"} ${r.version ?? ""} · ${r.latencyMs}ms`);
    } else {
      ElMessage.error(`连接失败：${r.message}`);
    }
  } catch (e) {
    ElMessage.error(`连接测试失败：${errMsg(e)}`);
  } finally {
    testingKey.value = "";
  }
}

/** 页签面板共享的核心状态与操作（模块级单例，多次调用返回同一份） */
export function useDsHubCore() {
  return {
    activeTab,
    overview,
    federations,
    rules,
    listLoading,
    refreshing,
    togglingKey,
    saving,
    testingKey,
    healthChecking,
    healthRows,
    ledger,
    fedKeyword,
    fedFiltered,
    ruleKeyword,
    ruleAlgorithmFilter,
    ruleStatusFilter,
    rulesFiltered,
    ensureLedger,
    loadAll,
    doRefresh,
    doFederationHealth,
    ptRuleId,
    toggleFederation,
    toggleRule,
    removeFederation,
    removeRule,
    testMemberConn,
  };
}
