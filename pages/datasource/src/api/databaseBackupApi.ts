/**
 * 数据库备份中心 API（@pages/datasource）
 *
 * 对接后端 {@code DatabaseBackupController}（{@code spring-support-datapool-starter}）：
 *
 *   1) GET    /targets   — 可备份目标（宿主默认主数据源 + 数据源中心已启用 JDBC 数据源）
 *   2) GET    /config    — 备份配置（连接密码脱敏，可按数据源切换）
 *   3) GET    /status    — 当前任务状态（末次事件快照 + SSE 订阅数）
 *   4) GET    /history   — 备份历史（按落库时间倒序，可按数据源/库名过滤）
 *   5) POST   /run       — 触发备份（异步，进度走 /stream）
 *   6) POST   /restore   — 触发恢复（危险操作，必须 confirm=true）
 *   7) POST   /preflight — 恢复前预检 / 试运行
 *   8) POST   /verify    — 离线校验备份产物（按清单核对字节数与 SHA-256）
 *   9) DELETE /files     — 删除备份产物（后端白名单：备份目录内 database-* 与 manifest）
 *  10) GET    /stream    — 备份/恢复进度实时流（SSE，事件名 progress）
 *
 * <p>恢复与删除是危险操作：恢复必须由调用方显式传 {@code confirm=true}；删除只传相对备份根目录
 * 的路径（视图侧把 backupPath 去掉 backupDir 前缀）。</p>
 *
 * <p>函数名与 {@code @pages/datasource} 包根契约（见 src/index.ts）一致：视图与外部调用方
 * 一律用 {@code fetchXxx}（查询）与 {@code triggerXxx}（命令）命名，本文件不保留第二套旧名。</p>
 *
 * @author CH
 * @since 4.0.0
 */
import { http, unwrapResult } from "@repo/utils/http";

const unwrap = <T>(res: any): T => unwrapResult<T>(res);

/**
 * 宿主默认主数据源在备份目标中的标识。
 *
 * <p>后端 {@code BackupTarget.id}：宿主默认库恒为 {@code "default"}（{@code datasourceId=null}），
 * 数据源中心的数据源则用数据源 ID 的字符串形式。用于把「宿主自身主库」与数据源目标区分开。</p>
 */
export const APP_DATABASE_BACKUP = "default";

/**
 * 备份中心接口根路径。
 *
 * <p>8848 当前后端实例只暴露历史兼容路径；新后端同时兼容该路径，
 * 因此这里统一使用 /ms/monitor/database-backup，避免开发环境请求新路径时 404。</p>
 */
const B = "/ms/monitor/database-backup";

// ==================== 类型 ====================

/** 可备份目标（宿主默认主数据源 + 数据源中心已启用 JDBC 数据源） */
export interface BackupTarget {
  /** 目标标识：宿主默认库为 "default"，数据源目标为数据源 ID 字符串 */
  id: string;
  /** 数据源中心 ID；宿主默认库为 null */
  datasourceId?: number | null;
  /** 显示名 */
  name: string;
  /** 类型：default / jdbc 等 */
  type?: string;
  /** 目标数据库名 */
  dbName?: string;
  /** 脱敏后的 JDBC 连接串 */
  jdbcUrl?: string;
  /** 是否为宿主默认主数据源 */
  defaultTarget?: boolean;
  /** 连接信息是否可解析 */
  available?: boolean;
  /** 数据库族（mysql / postgresql / h2 / sqlite / ...） */
  product?: string;
  /** 数据库级备份模式：native / file / jdbc */
  databaseBackupModes?: string[];
  /** 表级备份模式：native / jdbc */
  tableBackupModes?: string[];
  /** 原生客户端工具是否已安装 */
  toolAvailable?: boolean;
  /** 是否支持恢复 */
  restoreSupported?: boolean;
  /** 能力说明 */
  capabilityNote?: string;
  /** 备注 */
  remark?: string;
  [key: string]: unknown;
}

/** 备份配置视图（连接密码不外泄，jdbcUrl 已脱敏） */
export interface BackupConfig {
  /** 备份中心是否启用 */
  enabled?: boolean;
  /** 备份根目录（绝对路径） */
  backupDir?: string;
  /** 未被页面覆盖时使用的目录（启动参数或默认目录） */
  defaultBackupDir?: string;
  /** 备份根目录是否被页面覆盖（true 表示来自「配置」对话框） */
  backupDirOverridden?: boolean;
  /** 历史保留天数 */
  retentionDays?: number;
  /** 目录最多保留份数 */
  maxBackupCount?: number;
  /** 是否一致性快照导出 */
  consistentSnapshot?: boolean;
  /** 是否写入 manifest.json 清单 */
  writeManifest?: boolean;
  /** 脱敏后的 JDBC 连接串 */
  jdbcUrl?: string;
  /** 目标数据库名 */
  dbName?: string;
  /** 是否有备份/恢复任务在执行 */
  running?: boolean;
  [key: string]: unknown;
}

/**
 * 备份/恢复进度事件载荷（扁平 JSON）。
 *
 * <p>触发即发 phase=SUBMITTED；备份走 START/TABLE/SUCCESS/FAILURE，
 * 恢复走 START/PROGRESS/SUCCESS/FAILURE。终态帧追加 success 与结果字段。每帧都带 running。</p>
 */
export interface BackupProgressEvent {
  /** 事件类型：backup / restore */
  type?: string;
  /** 阶段：SUBMITTED / START / TABLE / PROGRESS / SUCCESS / FAILURE */
  phase?: string;
  /** 事件时间 */
  time?: string;
  /** 是否仍有任务在执行 */
  running?: boolean;
  /** 备份：当前导出的表 */
  table?: string;
  /** 备份：当前表行数 */
  tableRows?: number;
  /** 备份：累计行数 */
  totalRows?: number;
  /** 备份：表总数 */
  totalTables?: number;
  /** 备份：已完成表数 */
  finishedTables?: number;
  /** 恢复：当前执行的脚本文件 */
  currentFile?: string;
  /** 恢复：脚本文件总数 */
  filesTotal?: number;
  /** 恢复：已完成文件数 */
  filesDone?: number;
  /** 恢复：已处理语句数 */
  statementsProcessed?: number;
  /** 恢复：已执行语句数 */
  statementsExecuted?: number;
  /** 恢复：已跳过语句数 */
  statementsSkipped?: number;
  /** 恢复：是否试运行（事务内回滚） */
  dryRun?: boolean;
  /** 过程说明 */
  message?: string;
  /** 过程/结果错误信息 */
  errorMessage?: string;
  /** 终态：是否成功 */
  success?: boolean;
  /** 备份终态：备份目录 */
  backupPath?: string;
  /** 备份终态：文件数 */
  fileCount?: number;
  /** 备份终态：总字节数 */
  totalSize?: number;
  /** 备份终态：耗时毫秒 */
  durationMillis?: number;
  /** 恢复终态：执行语句数 */
  statements?: number;
  /** 恢复终态：跳过语句数 */
  skippedStatements?: number;
  /** 恢复终态：删除表数 */
  droppedTables?: number;
  /** 恢复终态：耗时毫秒 */
  durationMs?: number;
  [key: string]: unknown;
}

/** 任务状态：末次事件快照（扁平）+ SSE 订阅数，供轮询兜底 */
export interface BackupStatus extends BackupProgressEvent {
  /** 当前 SSE 订阅连接数 */
  sseSubscribers?: number;
}

/** 备份历史行（ms_backup_history，按落库时间倒序） */
export interface BackupHistoryRow {
  id: number;
  /** utils 侧备份记录 id */
  recordId?: string;
  /** 目标数据库名 */
  dbName?: string;
  /** 目标数据源 ID（NULL = 宿主默认主库） */
  datasourceId?: number | null;
  /** 备份范围：database / table */
  backupScope?: string | null;
  /** 选表 JSON 数组（空=整库） */
  backupTables?: string | null;
  /** 备份模式：auto / native / jdbc */
  backupMode?: string | null;
  /** 是否导出数据：1 是 / 0 仅结构 */
  includeData?: number | null;
  /** 自动校验结论：PASS / FAIL（备份收口自动校验回写；手动校验不回写此列） */
  verifyStatus?: string | null;
  /** 自动校验时间 */
  verifyTime?: string | null;
  /** 1=成功 0=失败 */
  success?: number;
  /** 备份目录（绝对路径，指向日期目录） */
  backupPath?: string;
  /** manifest.json 路径 */
  manifestPath?: string;
  /**
   * 产物是否仍可恢复。
   *
   * <p>保留策略可能清理掉备份目录而历史记录仍在；后端按磁盘实况回填该标记，
   * 为 false 时前端禁用「校验/预检/恢复」并标注「产物已清理」，避免用户点了才报错。</p>
   */
  available?: boolean;
  /** 产物文件数 */
  fileCount?: number;
  /** 产物总字节数 */
  totalSizeBytes?: number;
  /** 备份耗时毫秒 */
  durationMillis?: number;
  startTime?: string;
  endTime?: string;
  errorMessage?: string;
  createTime?: string;
  [key: string]: unknown;
}

/** 恢复参数（confirm 必须显式 true，否则后端拒绝） */
export interface BackupRestoreRequest {
  /** 待恢复的 .sql 脚本或 .zip 归档路径 */
  scriptFile: string;
  /** 恢复前对 CREATE TABLE 先执行 DROP TABLE IF EXISTS */
  dropBeforeCreate?: boolean;
  /** 单条语句失败是否继续 */
  continueOnError?: boolean;
  /** 跳过「目标库非空拒绝恢复」检查 */
  skipEmptyCheck?: boolean;
  /** 恢复前校验 manifest.json 的 SHA-256 */
  verifyChecksum?: boolean;
  /** 显式确认（必须 true） */
  confirm?: boolean;
  /** 目标数据源 ID（可选，为空回落宿主默认库） */
  datasourceId?: number | null;
  /** 目标库不存在时先建库（仅 MySQL 族；库名走后端安全字符校验） */
  createDatabaseIfNotExists?: boolean;
  /** 新库名（仅建库时生效；为空沿用连接串原库名） */
  newDatabaseName?: string;
  [key: string]: unknown;
}

/** 恢复脚本语句预览行（只读，不执行） */
export interface BackupScriptPreviewRow {
  index: number;
  preview: string;
  length: number;
  [key: string]: unknown;
}

/** 预检参数 */
export interface BackupPreflightRequest {
  /** 待预检的 .sql 脚本或 .zip 归档路径 */
  scriptFile: string;
  /** true=试运行（事务内执行后回滚）；false=只读预检 */
  dryRun?: boolean;
  /** 是否校验 SHA-256 清单 */
  verifyChecksum?: boolean;
  /** 目标数据源 ID（可选，为空回落宿主默认库） */
  datasourceId?: number | null;
  [key: string]: unknown;
}

/** 预检单项结论 */
export interface BackupPreflightCheck {
  name: string;
  passed: boolean;
  message?: string;
}

/** 预检/试运行结果 */
export interface BackupPreflightResult {
  success: boolean;
  /** 执行模式（read=只读预检 / dry-run=试运行回滚，以后端为准） */
  mode?: string;
  statementCount?: number;
  filesChecked?: number;
  checks?: BackupPreflightCheck[];
  durationMillis?: number;
  errorMessage?: string;
  [key: string]: unknown;
}

/** 产物校验结果（按清单核对字节数与 SHA-256） */
export interface BackupVerifyResult {
  success: boolean;
  filesChecked: number;
  errors?: string[];
  warnings?: string[];
  [key: string]: unknown;
}

/** SSE 进度流句柄：调用 close() 断开 */
export interface BackupStreamHandle {
  close: () => void;
}

/** SSE 进度流回调 */
export interface SubscribeBackupStreamOptions {
  /** 收到一条进度帧（事件名 progress） */
  onProgress?: (payload: BackupProgressEvent) => void;
  /** 通道建立（含重连成功） */
  onOpen?: () => void;
  /** 连接错误 */
  onError?: (e: Error) => void;
  /** 通道关闭 */
  onClose?: () => void;
}

/** 历史查询过滤条件 */
export interface BackupHistoryQuery {
  /** 最多返回条数（1~500，默认 50） */
  limit?: number;
  /** 数据源中心 ID（可选） */
  datasourceId?: number | null;
  /** 数据库名（可选，后端优先于 datasourceId） */
  dbName?: string;
}

/** 历史分页查询条件 */
export interface BackupHistoryPageQuery {
  /** 每页条数（1~500，默认 20） */
  pageSize?: number;
  /** 页码，从 1 起（默认 1） */
  pageNum?: number;
  /** 数据源中心 ID（可选） */
  datasourceId?: number | null;
  /** 数据库名（可选，后端优先于 datasourceId） */
  dbName?: string;
  /** 关键字：匹配库名 / 备份目录 / 错误信息 */
  keyword?: string;
  /** 状态过滤：success / failure（可选，其余值后端视为不限） */
  status?: "success" | "failure" | "all";
  /** 范围过滤：database / table（可选） */
  scope?: "database" | "table";
  /** 导出内容过滤：true=含数据 / false=仅结构（可选） */
  includeData?: boolean;
  /** 排序：timeDesc（默认）/ timeAsc / costDesc */
  order?: "timeDesc" | "timeAsc" | "costDesc";
}

/** 历史统计（同范围：按数据源/库名过滤；无样本时各计数为 0、成功率为 null） */
export interface BackupHistoryStats {
  total: number;
  success: number;
  failure: number;
  /** 成功率 0~1；无样本时为 null（前端显示「暂无数据」而不是 0%） */
  successRate?: number | null;
  totalBytes: number;
  lastFailureAt?: string | null;
  lastFailureMsg?: string | null;
  /** 近 7 日总条数 / 成功条数 / 成功率（下钻口径，与总数同范围） */
  weekTotal?: number;
  weekSuccess?: number;
  weekSuccessRate?: number | null;
  /** 失败最多的前 3 个库（按失败数倒序；点选后灌进历史筛选） */
  failureTop?: Array<{ dbName: string; failure: number }>;
  /** 平均耗时毫秒（无样本时为 null） */
  avgDurationMs?: number | null;
  [key: string]: unknown;
}

/** 历史分页结果 */
export interface BackupHistoryPage {
  records: BackupHistoryRow[];
  total: number;
  pageNum: number;
  pageSize: number;
}

// ==================== 查询 ====================

/**
 * 可备份目标列表。
 *
 * <p>首项恒为宿主默认主数据源（id=default，datasourceId=null），其后是数据源中心
 * 已启用且可解析连接的 JDBC 数据源。</p>
 *
 * @returns 目标列表
 */
export const fetchBackupTargets = () =>
  http().get(`${B}/targets`).then(r => unwrap<BackupTarget[]>(r));

/**
 * 备份配置（连接密码脱敏）。
 *
 * @param datasourceId 数据源中心 ID（可选，为空回落宿主默认库）
 * @returns 配置字段表
 */
export const fetchBackupConfig = (datasourceId?: number | null) =>
  http()
    .get(`${B}/config${datasourceId != null ? `?datasourceId=${datasourceId}` : ""}`)
    .then(r => unwrap<BackupConfig>(r));

/** 备份目录选择器的目录条目（只含目录，不含文件） */
export interface BackupDirEntry {
  /** 绝对路径 */
  key: string;
  /** 目录名 */
  name: string;
  isDir: boolean;
}

/** 服务器目录浏览结果 */
export interface BackupDirListing {
  /** 当前目录绝对路径 */
  current: string;
  /** 上一级目录；已到根时为 null */
  parent?: string | null;
  /** 子目录列表 */
  items: BackupDirEntry[];
}

/**
 * 浏览服务器目录（选备份路径用）。
 *
 * @param path 目录绝对路径；不传则以当前生效的备份目录为起点
 * @returns 当前目录、上级目录与子目录列表
 */
export const fetchBackupDirs = (path?: string) =>
  http()
    .get(`${B}/config/dirs${path ? `?path=${encodeURIComponent(path)}` : ""}`)
    // 服务器磁盘在高压下目录枚举可能超过默认 30s；这里给足预算，选择器有 loading 态
    .timeout(60000)
    .then(r => unwrap<BackupDirListing>(r));

/**
 * 切换备份根目录（落盘，重启后仍生效）。
 *
 * @param path 目标绝对路径；空串表示清除覆盖、回落启动配置的目录
 * @returns 保存后的配置视图
 */
export const saveBackupDir = (path: string) =>
  http()
    .put(`${B}/config/backup-dir`)
    .data({ path })
    .timeout(60000)
    .then(r => unwrap<BackupConfig>(r));

/**
 * 保存保留策略（保留天数 / 最大份数，落盘后重启仍生效）。
 *
 * @param retentionDays 保留天数（≥1）
 * @param maxBackupCount 最大份数（≥0，0 表示不限）
 * @returns 落盘后的生效值（以后端回读为准）
 */
export const saveBackupRetention = (retentionDays: number, maxBackupCount: number) =>
  http()
    .put(`${B}/config/retention`)
    .data({ retentionDays, maxBackupCount })
    .then(r => unwrap<{ retentionDays: number; maxBackupCount: number }>(r));

/** 备份计划行（到点只往现有队列入队，不另起执行引擎） */
export interface BackupPlanRow {
  id: number;
  planName?: string;
  planDatasourceId?: number | null;
  planTables?: string | null;
  planIncludeData?: number | null;
  planResumeMode?: string | null;
  planCron?: string | null;
  planEnabled?: number | null;
  planNextRunAt?: string | null;
  planLastTaskId?: number | null;
  planLastRunAt?: string | null;
  createTime?: string | null;
  updateTime?: string | null;
  [key: string]: unknown;
}

/** 备份计划保存入参（id 非空表示更新该计划） */
export interface BackupPlanInput {
  id?: number | null;
  name: string;
  datasourceId?: number | null;
  tables?: string[];
  includeData?: boolean;
  resumeMode?: "RESUME" | "RESTART";
  /** Spring 6 段 cron；空表示仅手动触发 */
  cron?: string | null;
  enabled?: boolean;
}

/** 备份计划列表。 */
export const fetchBackupPlans = () =>
  http().get(`${B}/plans`).then(r => unwrap<BackupPlanRow[]>(r));

/** 新增或更新备份计划（cron 非法由后端拒绝，不落脏计划）。 */
export const saveBackupPlan = (input: BackupPlanInput) =>
  http()
    .post(`${B}/plans`)
    .data({
      id: input.id ?? null,
      name: input.name,
      datasourceId: input.datasourceId ?? null,
      tables: input.tables ?? [],
      includeData: input.includeData !== false,
      resumeMode: input.resumeMode ?? "RESUME",
      cron: input.cron ?? null,
      enabled: input.enabled !== false,
    })
    .then(r => unwrap<BackupPlanRow>(r));

/** 删除备份计划（已入队任务与历史记录不受影响）。 */
export const deleteBackupPlan = (id: number) =>
  http().delete(`${B}/plans/${id}`).then(r => unwrap<boolean>(r));

/** 启停备份计划；启用时按 cron 重算下次运行时间。 */
export const setBackupPlanEnabled = (id: number, enabled: boolean) =>
  http()
    .put(`${B}/plans/${id}/enabled`)
    .data({ enabled })
    .then(r => unwrap<boolean>(r));

/** 手动触发一次计划（停用计划也可手动跑，立即往现有队列入队）。 */
export const triggerBackupPlan = (id: number) =>
  http().post(`${B}/plans/${id}/trigger`).then(r => unwrap<number>(r));

/**
 * 当前任务状态（末次事件快照 + SSE 订阅数）。
 *
 * @returns 状态快照
 */
export const fetchBackupStatus = () =>
  http().get(`${B}/status`).then(r => unwrap<BackupStatus>(r));

/**
 * 备份历史（按落库时间倒序）。
 *
 * @param query 条数上限与可选过滤（数据源 ID / 库名）
 * @returns 历史记录列表
 */
export const fetchBackupHistory = (query: number | BackupHistoryQuery = 50) => {
  const q: BackupHistoryQuery = typeof query === "number" ? { limit: query } : query;
  const limit = q.limit ?? 50;
  const params = [`limit=${limit}`];
  if (q.datasourceId != null) params.push(`datasourceId=${q.datasourceId}`);
  if (q.dbName) params.push(`dbName=${encodeURIComponent(q.dbName)}`);
  return http().get(`${B}/history?${params.join("&")}`).then(r => unwrap<BackupHistoryRow[]>(r));
};

/**
 * 分页查询备份历史（服务端分页 + 关键字检索）。
 *
 * <p>历史随每次备份增长，前端只取固定条数会让超出部分不可见、不可删；
 * 本方法让页面做真分页，搜索也在服务端完成，避免「搜不到」被误读成「没有」。</p>
 *
 * @param query 页码、每页条数、可选过滤与关键字
 * @returns 当前页记录与过滤后总数
 */
export const fetchBackupHistoryPage = (query: BackupHistoryPageQuery = {}) => {
  const params = [
    `pageSize=${query.pageSize ?? 20}`,
    `pageNum=${query.pageNum ?? 1}`,
  ];
  if (query.datasourceId != null) params.push(`datasourceId=${query.datasourceId}`);
  if (query.dbName) params.push(`dbName=${encodeURIComponent(query.dbName)}`);
  if (query.keyword) params.push(`keyword=${encodeURIComponent(query.keyword)}`);
  // 新筛选只在显式选择时才带参；「全部」不带，避免旧后端不认新参时误收窄
  if (query.status && query.status !== "all") params.push(`status=${query.status}`);
  if (query.scope) params.push(`scope=${query.scope}`);
  if (query.includeData != null) params.push(`includeData=${query.includeData ? "true" : "false"}`);
  if (query.order && query.order !== "timeDesc") params.push(`order=${query.order}`);
  return http().get(`${B}/history/page?${params.join("&")}`).then(r => unwrap<BackupHistoryPage>(r));
};

/** 历史统计（同数据源/库名范围；失败时由调用方保留上次读数并标过期） */
export const fetchBackupHistoryStats = (query: { datasourceId?: number | null; dbName?: string } = {}) => {
  const params: string[] = [];
  if (query.datasourceId != null) params.push(`datasourceId=${query.datasourceId}`);
  if (query.dbName) params.push(`dbName=${encodeURIComponent(query.dbName)}`);
  const suffix = params.length ? `?${params.join("&")}` : "";
  return http().get(`${B}/history/stats${suffix}`).then(r => unwrap<BackupHistoryStats>(r));
};

/**
 * 批量清理「产物已不存在」的历史记录。
 *
 * @returns 清理条数
 */
export const purgeUnavailableBackupHistory = () =>
  http().delete(`${B}/history/unavailable`).then(r => unwrap<number>(r));

// ==================== 命令 ====================

/**
 * 一次备份的可选范围。
 *
 * @property tables     只备份这些表；空数组表示整库
 * @property includeData 是否导出数据行；false = 仅表结构（默认 true）
 */
export interface BackupRunOptions {
  tables?: string[];
  includeData?: boolean;
  /** 备份范围：database（整库/选表过滤）或 table（表级 SPI） */
  scope?: "database" | "table";
  /** 备份模式：auto（原生优先、失败兜底）/ native / jdbc */
  mode?: "auto" | "native" | "jdbc";
}

/**
 * 触发一次数据库备份（异步执行，进度经 /stream 推送）。
 *
 * @param datasourceId 数据源中心 ID（可选，为空回落宿主默认库）
 * @param options      选表与「仅结构」开关
 * @returns 是否受理
 */
export const triggerDatabaseBackup = (datasourceId?: number | null, options: BackupRunOptions = {}) =>
  http()
    .post(`${B}/run${datasourceId != null ? `?datasourceId=${datasourceId}` : ""}`)
    .data({
      datasourceId: datasourceId ?? null,
      tables: options.tables ?? [],
      includeData: options.includeData !== false,
      scope: options.scope ?? "database",
      mode: options.mode ?? "auto",
    })
    .then(r => unwrap<boolean>(r));

/** 队列任务（task 为任务行，其余为表级进度计数） */
export interface BackupQueueItem {
  task: {
    id: number;
    taskDatasourceId?: number | null;
    taskTables?: string | null;
    taskIncludeData?: number | null;
    taskResumeMode?: string | null;
    taskStatus?: string | null;
    taskAttempt?: number | null;
    taskStartedAt?: string | null;
    taskFinishedAt?: string | null;
    taskBackupPath?: string | null;
    taskError?: string | null;
    createTime?: string | null;
  };
  total: number;
  done: number;
  failed: number;
  pending: number;
  /** 失败表清单（展开行列出并支持按表重试；旧后端无此字段时为空） */
  failedTables?: Array<{ tableName: string; error?: string | null }>;
}

/**
 * 备份任务队列（最近任务 + 表级进度）。
 *
 * @param limit 最多返回条数
 */
export const fetchBackupQueue = (limit = 20) =>
  http().get(`${B}/queue?limit=${limit}`).then(r => unwrap<BackupQueueItem[]>(r));

/**
 * 近期失败/取消的队列任务（可重试）。
 *
 * <p>失败任务会从队列视图消失、只留一条备份记录，用户因此找不到重试入口；
 * 这个端点单独返回最近一批终态失败任务，配合 {@link retryDatabaseBackup} 使用。</p>
 *
 * @param limit 最多返回条数
 */
export const fetchRetryableQueue = (limit = 10) =>
  http().get(`${B}/queue/retryable?limit=${limit}`).then(r => unwrap<BackupQueueItem[]>(r));

/** 队列调度配置：串行立即执行（默认）或固定间隔执行。 */
export interface BackupQueueSettings {
  /** IMMEDIATE = 上一个完成后立刻执行下一个；INTERVAL = 每个任务结束后等待 intervalSeconds 秒 */
  mode: "IMMEDIATE" | "INTERVAL" | string;
  /** 固定间隔秒数（IMMEDIATE 时为 0） */
  intervalSeconds: number;
}

/** 读取队列调度配置。 */
export const fetchBackupQueueSettings = () =>
  http().get(`${B}/queue/settings`).then(r => unwrap<BackupQueueSettings>(r));

/** 保存队列调度配置（非法值由后端归一，按回读结果渲染）。 */
export const saveBackupQueueSettings = (settings: BackupQueueSettings) =>
  http()
    .put(`${B}/queue/settings`)
    .data({ mode: settings.mode, intervalSeconds: settings.intervalSeconds })
    .then(r => unwrap<BackupQueueSettings>(r));

/**
 * 加入备份队列：落表持久化，后台定时执行；与「立即备份」共用单任务锁。
 *
 * @param options 目标、选表、结构/数据与中断恢复策略
 * @returns 任务 ID
 */
export const enqueueDatabaseBackup = (
  options: BackupRunOptions & { datasourceId?: number | null; resumeMode?: "RESUME" | "RESTART" } = {},
) =>
  http()
    .post(`${B}/queue?resumeMode=${options.resumeMode ?? "RESUME"}`)
    .data({
      datasourceId: options.datasourceId ?? null,
      tables: options.tables ?? [],
      includeData: options.includeData !== false,
      scope: options.scope ?? "database",
      mode: options.mode ?? "auto",
    })
    .then(r => unwrap<number>(r));

/** 重试失败/中断/取消的队列任务（按任务自身的 A/B 策略）。 */
export const retryDatabaseBackup = (id: number) =>
  http().post(`${B}/queue/${id}/retry`).then(r => unwrap<boolean>(r));

/** 只重试指定的失败表（其余表状态不动；点名表不存在或非失败态时后端明确拒绝）。 */
export const retryDatabaseBackupTables = (id: number, tables: string[]) =>
  http()
    .post(`${B}/queue/${id}/retry-tables`)
    .data({ tables })
    .then(r => unwrap<boolean>(r));

/** 取消尚未开始的队列任务。 */
export const cancelDatabaseBackup = (id: number) =>
  http().post(`${B}/queue/${id}/cancel`).then(r => unwrap<boolean>(r));

/** 队列任务的合并脚本结果 */
export interface BackupMergeResult {
  taskId: number;
  tables: number;
  bytes: number;
  scriptFile: string;
}

/** 把队列任务下已完成表的脚本合并成一个 SQL（供现有恢复入口使用）。 */
export const mergeDatabaseBackup = (id: number) =>
  http().post(`${B}/queue/${id}/merge`).then(r => unwrap<BackupMergeResult>(r));

/**
 * 触发一次数据库恢复（危险操作：params.confirm 必须为 true）。
 *
 * @param params 恢复参数
 * @returns 是否受理
 */
export const triggerDatabaseRestore = (params: BackupRestoreRequest) =>
  http().post(`${B}/restore`).data(params).then(r => unwrap<boolean>(r));

/**
 * 只读预览恢复脚本前若干条语句（不执行、不落操作日志；仅 .sql）。
 *
 * @param target 脚本路径
 * @param limit 最多返回条数（默认 5）
 */
export const previewDatabaseRestoreScript = (target: string, limit = 5) =>
  http()
    .get(`${B}/restore/preview?target=${encodeURIComponent(target)}&limit=${limit}`)
    .then(r => unwrap<BackupScriptPreviewRow[]>(r));

/**
 * 恢复前预检 / 试运行（只读或事务内回滚，不落业务数据）。
 *
 * @param params 预检参数
 * @returns 预检结果
 */
export const preflightDatabaseRestore = (params: BackupPreflightRequest) =>
  http().post(`${B}/preflight`).data(params).then(r => unwrap<BackupPreflightResult>(r));

/**
 * 离线校验备份产物（按清单核对字节数与 SHA-256）。
 *
 * @param target 备份目录、.sql 脚本或 .zip 归档路径
 * @returns 校验结果
 */
export const verifyDatabaseBackup = (target: string) =>
  http()
    .post(`${B}/verify?target=${encodeURIComponent(target)}`)
    .then(r => unwrap<BackupVerifyResult>(r));

/**
 * 删除备份产物（仅限备份目录内 database-* 与 manifest.json）。
 *
 * @param target 相对备份根目录的路径
 * @returns 删除的文件数
 */
export const deleteDatabaseBackupFiles = (target: string) =>
  http()
    .delete(`${B}/files?target=${encodeURIComponent(target)}`)
    .then(r => unwrap<number>(r));

// ==================== SSE ====================

/**
 * 订阅备份/恢复进度实时流（SSE）。
 *
 * <p>建连立即回 {@code ready} 帧（只表示通道就绪）；进度帧事件名为 {@code progress}，
 * 备份与恢复共用（用 type 字段区分）。终态帧 phase=SUCCESS/FAILURE，收到后应刷新历史与状态。</p>
 *
 * @param options 事件回调
 * @returns SSE 客户端句柄，调用 close() 断开
 */
export const subscribeBackupStream = (
  options: SubscribeBackupStreamOptions = {},
): BackupStreamHandle =>
  http()
    .get(`${B}/stream`)
    .sse<BackupProgressEvent | string>({
      reconnect: true,
      maxReconnectAttempts: 5,
      onOpen: () => options.onOpen?.(),
      onError: (e) => options.onError?.(e as Error),
      onClose: () => options.onClose?.(),
      onMessage: (e) => {
        if (e.event === "progress" && e.data && typeof e.data === "object") {
          options.onProgress?.(e.data as BackupProgressEvent);
        }
      },
    });

// ==================== 客户端工具配置 / 在线下载 ====================

/** 数据库客户端工具视图。 */
export interface DatabaseToolView {
  product: string;
  label: string;
  binDir?: string | null;
  downloadUrl?: string | null;
  toolMode?: string | null;
  version?: string | null;
  available?: boolean;
  executable?: string | null;
  note?: string | null;
  downloadable?: boolean;
}

/** 工具保存入参。 */
export interface DatabaseToolSavePayload {
  binDir?: string | null;
  downloadUrl?: string | null;
  toolMode?: string | null;
  version?: string | null;
}

/** 工具下载状态。 */
export interface DatabaseToolDownloadStatus {
  id: string;
  product: string;
  url: string;
  state: "RUNNING" | "SUCCESS" | "FAILURE" | string;
  totalBytes: number;
  downloadedBytes: number;
  message?: string | null;
  binDir?: string | null;
}

/** 列举数据库客户端工具配置与检测状态。 */
export const fetchDatabaseTools = () =>
  http().get(`${B}/tools`).then(r => unwrap<DatabaseToolView[]>(r));

/** 保存数据库客户端工具配置。 */
export const saveDatabaseTool = (product: string, payload: DatabaseToolSavePayload) =>
  http()
    .put(`${B}/tools/${encodeURIComponent(product)}`)
    .data({
      binDir: payload.binDir ?? null,
      downloadUrl: payload.downloadUrl ?? null,
      toolMode: payload.toolMode ?? null,
      version: payload.version ?? null,
    })
    .then(r => unwrap<DatabaseToolView>(r));

/** 检测数据库客户端工具（定位可执行文件并读取版本）。 */
export const detectDatabaseTool = (product: string) =>
  http()
    .post(`${B}/tools/${encodeURIComponent(product)}/detect`)
    .then(r => unwrap<DatabaseToolView>(r));

/** 启动工具在线下载（仅 portable 工具），返回任务 ID。 */
export const downloadDatabaseTool = (product: string, url: string) =>
  http()
    .post(`${B}/tools/${encodeURIComponent(product)}/download`)
    .query({ url })
    .then(r => unwrap<string>(r));

/** 查询工具下载状态。 */
export const fetchDatabaseToolDownload = (id: string) =>
  http().get(`${B}/tools/download/${encodeURIComponent(id)}`).then(r => unwrap<DatabaseToolDownloadStatus>(r));
