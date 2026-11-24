/**
 * 数据源运行时管理 API（/ms/ds-runtime/**）。
 *
 * <p>复用 @pages/datasource 的私有请求客户端（带 token、逐层解信封、401 会话失效），
 * 不再抄一份。路径是相对 API 基址的，客户端已拼 context-path。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
import { del, get, post } from "@pages/datasource/src/api/request";

/** 运行时管理接口根路径（相对 API 基址） */
const base = "/ms/ds-runtime";

/** 写入/刷新类接口超时：保存/删除会触发后端重建 ShardingSphere/Calcite 运行时，首次初始化可能远超默认 15s */
const REFRESH_TIMEOUT = 120000;

/** 查询与受限 DDL 执行超时：冷启动后首查、跨库 DDL 也可能偏慢 */
const EXEC_TIMEOUT = 60000;

// ==================== 类型（与后端 runtime.model 一一对应） ====================

/** Calcite 联邦成员连接参数（后端 FederationMember） */
export interface FederationMember {
  schemaName: string;
  url: string;
  username?: string | null;
  password?: string | null;
  driverClassName?: string | null;
}

/** Calcite 联邦配置（后端 DsCalciteFederation） */
export interface DsCalciteFederation {
  id?: number;
  schemaName: string;
  defaultSchema?: string | null;
  /** 0 停用 1 启用 */
  enabled?: number;
  /** 成员 JSON（后端回显；提交时后端以 memberList 为准序列化） */
  members?: string | null;
  remark?: string | null;
  createdAt?: number | null;
  updatedAt?: number | null;
  /** 反序列化后的成员列表（页面读写用） */
  memberList?: FederationMember[] | null;
}

/** 分库成员连接参数（后端 ShardingDbMember） */
export interface ShardingDbMember {
  /** 分库逻辑名（数据节点前缀）；url 留空表示引用已注册数据源名 */
  name: string;
  url?: string | null;
  username?: string | null;
  password?: string | null;
  driverClassName?: string | null;
}

/** 分库分表规则（后端 DsShardingRule） */
export interface DsShardingRule {
  id?: number;
  logicTable: string;
  shardingColumn: string;
  /** MOD / INTERVAL */
  algorithm: string;
  /** MOD 分片数 */
  shardCount?: number;
  /** INTERVAL 时间粒度：YEAR/QUARTER/MONTH/WEEK/DAY/HOUR */
  timeUnit?: string | null;
  timeLower?: string | null;
  timeUpper?: string | null;
  /** 分库成员 JSON（后端回显） */
  databases?: string | null;
  enabled?: number;
  remark?: string | null;
  createdAt?: number | null;
  updatedAt?: number | null;
  /** 反序列化后的分库成员（页面读写用） */
  dbMemberList?: ShardingDbMember[] | null;
}

/** 运行时概览（后端 overview 的 LinkedHashMap） */
export interface DsRuntimeOverview {
  federationTotal: number;
  federationEnabled: number;
  shardingTotal: number;
  shardingEnabled: number;
  calciteLastRefreshAt?: string | null;
  calciteLastRefreshResult?: string | null;
  shardingLastRefreshAt?: string | null;
  shardingLastRefreshResult?: string | null;
  activeCalciteMembers: number;
  activeShardingTables: number;
  /** 生效联邦成员 schema 名（去重，概览下钻明细用） */
  activeFederationSchemas?: string[];
  /** 生效分片逻辑表名（去重，概览下钻明细用） */
  activeRuleTables?: string[];
  /** 物理化注解声明点数（只读盘点，后端盘点失败时缺失） */
  materializedRoutes?: number;
  /** 物化缓存数据源数（只读盘点，后端盘点失败时缺失） */
  materializedCaches?: number;
  /** 分区源表数（只读盘点，后端盘点失败时缺失） */
  partitionSources?: number;
  /** 分区表总数（只读盘点，后端盘点失败时缺失） */
  partitionTables?: number;
}

/** SQL 试跑结果（后端 query 的 LinkedHashMap） */
export interface DsQueryResult {
  columns: string[];
  rows: unknown[][];
  rowCount: number;
  truncated: boolean;
  elapsedMs: number;
}

/** 物理 DDL 单步结果（后端 preview/apply 的 List<Map>，键 db/table/sql/type/success/message/skipped/skipReason） */
export interface DdlStepResult {
  db: string;
  table?: string;
  sql?: string;
  type?: string;
  success?: boolean;
  message?: string;
  skipped?: boolean;
  skipReason?: string | null;
}

/** 手动刷新结果 */
export interface RefreshResult {
  schemas?: string[];
  logicTables?: string[];
  refreshAt?: string | null;
  message?: string | null;
}

// ==================== 概览 ====================

/** 运行时概览 */
export const fetchOverview = () => get<DsRuntimeOverview>(`${base}/overview`);

// ==================== Calcite 联邦 ====================

/** 联邦配置清单（含停用） */
export const listFederations = () => get<DsCalciteFederation[]>(`${base}/calcite`);

/** 保存联邦配置并立即刷新（不重启生效） */
export const saveFederation = (data: DsCalciteFederation) =>
  post<DsCalciteFederation>(`${base}/calcite`, data, undefined, { timeoutMs: REFRESH_TIMEOUT });

/** 删除联邦配置并立即刷新 */
export const deleteFederation = (id: number) =>
  del<void>(`${base}/calcite/${id}`, undefined, { timeoutMs: REFRESH_TIMEOUT });

/** 手动刷新全部联邦 */
export const refreshFederations = () =>
  post<RefreshResult>(`${base}/calcite/refresh`, undefined, undefined, { timeoutMs: REFRESH_TIMEOUT });

/** 联邦 SQL 试跑（仅 SELECT/WITH/SHOW/EXPLAIN，限 200 行） */
export const queryFederation = (sql: string) =>
  post<DsQueryResult>(`${base}/calcite/query`, { sql }, undefined, { timeoutMs: EXEC_TIMEOUT });

// ==================== 分库分表 ====================

/** 分片规则清单（含停用） */
export const listShardingRules = () => get<DsShardingRule[]>(`${base}/sharding`);

/** 保存分片规则并立即刷新（不重启生效） */
export const saveShardingRule = (data: DsShardingRule) =>
  post<DsShardingRule>(`${base}/sharding`, data, undefined, { timeoutMs: REFRESH_TIMEOUT });

/** 删除分片规则并立即刷新 */
export const deleteShardingRule = (id: number) =>
  del<void>(`${base}/sharding/${id}`, undefined, { timeoutMs: REFRESH_TIMEOUT });

/** 手动刷新分片数据源 */
export const refreshSharding = () =>
  post<RefreshResult>(`${base}/sharding/refresh`, undefined, undefined, { timeoutMs: REFRESH_TIMEOUT });

/** 分片 SQL 试跑（SELECT 类，限 200 行） */
export const querySharding = (sql: string) =>
  post<DsQueryResult>(`${base}/sharding/query`, { sql }, undefined, { timeoutMs: EXEC_TIMEOUT });

// ==================== 分片物理表（受限 DDL） ====================

/** 查看某规则在各分库已存在的物理表（键=分库名） */
export const listPhysicalTables = (ruleId: number) => get<Record<string, string[]>>(`${base}/tables/${ruleId}`);

/** 补建分片表 DDL 预览（不执行） */
export const previewCreate = (ruleId: number, sampleDdl: string) =>
  post<DdlStepResult[]>(`${base}/tables/preview-create`, { ruleId, sampleDdl });

/** 执行补建分片表（幂等 CREATE TABLE IF NOT EXISTS） */
export const applyCreate = (ruleId: number, sampleDdl: string) =>
  post<DdlStepResult[]>(`${base}/tables/apply-create`, { ruleId, sampleDdl }, undefined, { timeoutMs: EXEC_TIMEOUT });

/** 追加列 DDL 预览（已存在同名列标记 skipped） */
export const previewAddColumn = (ruleId: number, columnDdl: string) =>
  post<DdlStepResult[]>(`${base}/tables/preview-add-column`, { ruleId, columnDdl });

/** 执行追加列（已存在同名列自动跳过） */
export const applyAddColumn = (ruleId: number, columnDdl: string) =>
  post<DdlStepResult[]>(`${base}/tables/apply-add-column`, { ruleId, columnDdl }, undefined, { timeoutMs: EXEC_TIMEOUT });

// ==================== 连接测试 / 路由预览 ====================

/** 连接测试结果（后端 DsConnectionTestService） */
export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  server?: string | null;
  version?: string | null;
  message: string;
}

/** 连接测试（联邦成员/分库成员保存前预检，不落库；5 秒登录超时） */
export const testConnection = (params: {
  url: string;
  username?: string | null;
  password?: string | null;
  driverClassName?: string | null;
}) => post<ConnectionTestResult>(`${base}/test-connection`, params, undefined, { timeoutMs: EXEC_TIMEOUT });

/** 分片路由预览结果（后端 ShardingRuleManager.routePreview） */
export interface RoutePreviewResult {
  logicTable: string;
  algorithm: string;
  shardingColumn?: string | null;
  shardCount?: number | null;
  dbMembers: string[];
  physicalTable: string;
  tableIndex: number | string;
  dbIndex?: number | null;
  dbMember?: string | null;
  note?: string | null;
}

/** 分片路由预览：传 ruleId 按已保存规则，或传 rule 草稿在保存前预览；value 为示例分片值 */
export const routePreview = (params: { ruleId?: number; rule?: DsShardingRule; value: string }) =>
  post<RoutePreviewResult>(`${base}/sharding/route-preview`, params, undefined, { timeoutMs: EXEC_TIMEOUT });

// ==================== SQL 物理化（物化视图，只读盘点） ====================

/** 物理化配置快照（后端 materialized/config） */
export interface MaterializedConfig {
  enabled: boolean;
  defaultThreshold: number;
  refreshIntervalSeconds: number;
  skipQueryInTransaction: boolean;
  cacheDataSourcePrefix: string;
}

/** 物理化注解声明点（后端 materialized/routes） */
export interface MaterializedRoutePoint {
  beanName: string;
  className: string;
  /** 类级声明时为空串 */
  method: string;
  classLevel: boolean;
  annotations: string[];
  /** 注解未指定时为 null（使用全局默认阈值） */
  threshold?: number | null;
  dataSource?: string | null;
}

/** 物化缓存数据源（后端 materialized/caches） */
export interface MaterializedCache {
  name: string;
  cacheKey: string;
  dataSourceClass: string;
}

/** 刷新能力应答（当前实现为安全降级骨架，supported=false 并附原因） */
export interface MaterializedRefreshResult {
  supported: boolean;
  message: string;
}

/** 物理化配置快照 */
export const fetchMaterializedConfig = () => get<MaterializedConfig>(`${base}/materialized/config`);

/** 注解声明点清单 */
export const listMaterializedRoutes = () => get<MaterializedRoutePoint[]>(`${base}/materialized/routes`);

/** 物化缓存数据源清单 */
export const listMaterializedCaches = () => get<MaterializedCache[]>(`${base}/materialized/caches`);

/** 尝试触发物化副本刷新（当前实现如实返回不支持） */
export const refreshMaterialized = () =>
  post<MaterializedRefreshResult>(`${base}/materialized/refresh`, undefined, undefined, { timeoutMs: EXEC_TIMEOUT });

// ==================== 分区路由（只读盘点 + 预览） ====================

/** 分区盘点行（后端 partition/tables） */
export interface PartitionTableInfo {
  sourceTable: string;
  partitionPrefix: string;
  /** 配置表模式下为布尔值；information_schema 回退模式无该信息，为 null */
  autoCreateEnabled?: boolean | null;
  partitionTables: string[];
}

/** 分区盘点结果 */
export interface PartitionInventory {
  /** pay_partition_config | information_schema */
  configSource: string;
  total: number;
  tables: PartitionTableInfo[];
}

/** 分区日期范围预览结果（后端 partition/preview） */
export interface PartitionPreviewResult {
  prefix: string;
  granularity: string;
  start: string;
  end: string;
  total: number;
  existingCount: number;
  tables: { name: string; exists: boolean }[];
}

/** 分区配置与实际分区表盘点 */
export const listPartitionTables = () => get<PartitionInventory>(`${base}/partition/tables`);

/** 按日期范围推算分区表名并核对存在性（不执行 DDL/DML） */
export const previewPartitionRange = (params: { prefix: string; granularity: string; start: string; end: string }) =>
  post<PartitionPreviewResult>(`${base}/partition/preview`, params, undefined, { timeoutMs: EXEC_TIMEOUT });

// ==================== 健康检查 / 模板生成 / 配置导入导出（第二轮增强） ====================

/** 联邦成员健康检查行（后端 calcite/health；结果不含密码） */
export interface FederationHealthRow {
  federationId?: number | null;
  federationSchema: string;
  /** 成员 schema 名 */
  member: string;
  url: string;
  ok?: boolean | null;
  latencyMs?: number | null;
  server?: string | null;
  version?: string | null;
  message?: string | null;
}

/** 启用联邦的成员健康检查（逐成员真实建连 + SELECT 1） */
export const federationHealth = () => get<FederationHealthRow[]>(`${base}/calcite/health`);

/** 补建模板生成结果（后端 tables/generate-template，只读元数据） */
export interface GenerateTemplateResult {
  /** 模板来源分库名 */
  db: string;
  /** 模板来源物理表名 */
  sourceTable: string;
  logicTable: string;
  /** 生成的 CREATE TABLE IF NOT EXISTS 模板 DDL */
  ddl: string;
  columnCount?: number;
  primaryKey?: string[];
  engine?: string;
}

/** 补建模板辅助生成：按首个分库现有物理表结构生成逻辑表建表模板（不执行 DDL） */
export const generateTemplate = (ruleId: number) =>
  post<GenerateTemplateResult>(`${base}/tables/generate-template`, { ruleId }, undefined, { timeoutMs: EXEC_TIMEOUT });

/** 配置导出数据（后端 config/export；成员 JSON 按库内原样，含密码） */
export interface ConfigExportData {
  exportedAt?: number;
  federations?: DsCalciteFederation[];
  rules?: DsShardingRule[];
}

/** 导出全部联邦与分片规则配置（管理端备份语义，导出文件含密码需妥善保管） */
export const exportConfig = () => get<ConfigExportData>(`${base}/config/export`);

/** 配置导入结果（导入条数 + 联邦/分片各自的刷新结果） */
export interface ConfigImportResult {
  federations?: number;
  rules?: number;
  federationRefresh?: string | null;
  shardingRefresh?: string | null;
}

/** 导入联邦与分片规则配置（按自然键 upsert，导入后分别刷新运行时） */
export const importConfig = (payload: { federations?: DsCalciteFederation[]; rules?: DsShardingRule[] }) =>
  post<ConfigImportResult>(`${base}/config/import`, payload, undefined, { timeoutMs: REFRESH_TIMEOUT });
