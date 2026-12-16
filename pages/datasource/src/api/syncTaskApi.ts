import { http, unwrapResult } from "@repo/utils";

/**
 * 数据同步任务 API
 *
 * <p>对接后端 {@code /ms/monitor/datasync/**}。任务是「源 jdbc 数据源按 SQL 读 → 字段映射 →
 * 目标 jdbc 数据源某张表」的一段配置，数据面由后端复用 datasync 引擎执行。</p>
 *
 * <p>执行类接口刻意 {@code noToast(true)}：同步失败是**业务结果**（返回体里带
 * {@code status=FAILED} 与原因），需要把「读了几行、失败在哪一步」原样展示给用户，
 * 不能被一个通用错误提示盖掉。</p>
 *
 * @author CH
 * @since 4.0.0.43
 */

const unwrap = <T>(res: any): T => unwrapResult<T>(res);

/** 写入模式 */
export interface SyncWriteMode {
  code: string;
  label: string;
}

/** 数据同步任务 */
export interface SyncTask {
  id: number;
  syncTaskName: string;
  /** 输入源类型：JDBC / FILE / DIR */
  syncTaskSourceType?: string | null;
  /** 源数据源 ID（仅 JDBC 源有值） */
  syncTaskSourceDatasourceId?: number | null;
  /** 源读取 SQL（仅 JDBC 源有值） */
  syncTaskSourceSql?: string | null;
  /** 文件/目录路径（FILE=文件 / DIR=目录） */
  syncTaskSourcePath?: string | null;
  /** 文件/目录选项 JSON：{format,delimiter,sheetIndex,pattern,recursive,afterProcess} */
  syncTaskSourceOptions?: string | null;
  syncTaskTargetDatasourceId: number;
  syncTaskTargetTable: string;
  /** 字段映射 JSON 数组，空表示按同名自动匹配 */
  syncTaskColumnMapping?: string | null;
  syncTaskWriteMode: string;
  syncTaskBatchSize: number;
  syncTaskCron?: string | null;
  syncTaskEnabled: number;
  syncTaskLastRunTime?: string | null;
  syncTaskLastStatus?: string | null;
  syncTaskLastReadCount?: number | null;
  syncTaskLastWriteCount?: number | null;
  syncTaskLastCostMs?: number | null;
  syncTaskLastMessage?: string | null;
  /** 同步模式：FULL 全量 / INCREMENTAL 增量（存量行为空按 FULL） */
  syncTaskSyncMode?: string | null;
  /** 增量字段（仅增量模式） */
  syncTaskIncField?: string | null;
  /** 增量每批数量（单次执行最多同步条数），null/缺省=不限 */
  syncTaskIncBatchSize?: number | null;
  /** 增量水位（服务端执行成功后回写，不可由入参指定） */
  syncTaskLastSeq?: string | null;
  /** Hook 通知地址，空=不通知 */
  syncTaskHookUrl?: string | null;
  /** Hook 通知时机：DONE 完成通知 / ROW 每条数据+完成（全量固定 DONE） */
  syncTaskHookNotify?: string | null;
  /** 多目标 JSON 数组（服务端归一化后的配置），空表示按上面的单目标字段解析 */
  syncTaskTargets?: string | null;
  /** 多目标各自的增量水位 JSON：{"数据源ID#表名": "水位"}（服务端回写） */
  syncTaskTargetSeqs?: string | null;
}

/**
 * 一个输出目标：一次采集的结果分别写进多张表时，每张表一套独立配置。
 *
 * <p>字段与任务级同名配置一一对应，因此「每个目标都是原来那一套配置」，
 * 不需要为多目标发明第二套语义。</p>
 */
export interface SyncTargetPayload {
  /** 目标数据源 ID，必须是 jdbc 类型 */
  targetDatasourceId: number | null;
  /** 目标表名，可带 `库.表` */
  targetTable: string;
  /** 写入模式 INSERT/REPLACE/UPSERT/OVERWRITE */
  writeMode?: string | null;
  /** 同步模式 FULL/INCREMENTAL */
  syncMode?: string | null;
  /** 增量字段，按选择顺序生效（复合水位） */
  incFields?: string[] | null;
  /** 字段映射 JSON 数组字符串，空表示按同名自动匹配 */
  columnMapping?: string | null;
  /** 批量提交条数 */
  batchSize?: number | null;
  /** 增量每批数量，null=不限 */
  incBatchSize?: number | null;
  /** 全量写入通道：true=先落 CSV 分段再按段导入（仅追加/覆盖），false/空=普通 JDBC */
  csvSpool?: boolean | null;
  /** 文件导入每段行数，空按 50000 */
  csvSpoolRows?: number | null;
}

/** 任务新建/修改入参（用 type 而非 interface：`.data()` 的参数要求 Record<string, unknown>，
    interface 没有隐式索引签名，会报 TS2345；匿名对象类型/类型别名则有） */
export type SyncTaskPayload = {
  name: string;
  /** 输入源类型 JDBC/FILE/DIR，空按 JDBC */
  sourceType?: string | null;
  sourceDatasourceId?: number | null;
  sourceSql?: string | null;
  /** 文件/目录路径（服务器本地绝对路径） */
  sourcePath?: string | null;
  /** 文件/目录选项 JSON */
  sourceOptions?: string | null;
  targetDatasourceId: number;
  targetTable: string;
  /** 多目标列表：非空时以此为准，上面的 targetDatasourceId/targetTable 只作为第一个目标的兼容值 */
  targets?: SyncTargetPayload[] | null;
  columnMapping?: string | null;
  writeMode: string;
  /** 同步模式 FULL/INCREMENTAL，空按 FULL */
  syncMode?: string | null;
  /** 增量字段（INCREMENTAL 时必填，只允许字母数字下划线） */
  incField?: string | null;
  /** 增量每批数量，null=不限 */
  incBatchSize?: number | null;
  /** 单目标全量写入通道：true=先落 CSV 分段再按段导入（仅追加/覆盖） */
  csvSpool?: boolean | null;
  /** 文件导入每段行数，空按 50000 */
  csvSpoolRows?: number | null;
  /** Hook 通知地址（http/https），null=不通知 */
  hookUrl?: string | null;
  /** Hook 通知时机 DONE/ROW，空按 DONE（全量固定 DONE） */
  hookNotify?: string | null;
  batchSize?: number;
  cron?: string | null;
  enabled?: number;
}

/** 一次执行结果 */
export interface SyncTaskRunResult {
  status: string;
  readCount: number;
  writeCount: number;
  costMs: number;
  message: string;
  runTime: string;
}

/** 库表列 */
export interface SyncColumn {
  name: string;
  type: string;
  comment: string;
}

/** 一条字段映射 */
export interface SyncFieldMapping {
  source: string;
  target: string;
}

/** 字段映射预览 */
export interface SyncPreview {
  sourceColumns: SyncColumn[];
  targetColumns: SyncColumn[];
  mapping: SyncFieldMapping[];
  warnings: string[];
}

/** 调试日志的单行（服务端内存采集：时间 / 级别 / 内容） */
export interface SyncTaskRunLogLine {
  /** 行时间 HH:mm:ss.SSS */
  time: string;
  /** INFO / WARN / ERROR */
  level: string;
  /** 内容；ERROR 行可能内嵌换行（完整堆栈） */
  message: string;
}

/** 一次执行的调试日志（过程日志，不是结果摘要） */
export interface SyncTaskRunLog {
  /** MANUAL 手动 / SCHEDULED 定时 / REALTIME 实时录入 */
  trigger: string;
  /** RUNNING 进行中 / SUCCESS / FAILED */
  status: string;
  /** 执行开始时刻 yyyy-MM-dd HH:mm:ss */
  runTime: string;
  /** 已进行/总耗时毫秒 */
  costMs: number | null;
  /** 逐步过程行（执行先后顺序） */
  lines: SyncTaskRunLogLine[];
}

/**
 * 跨任务「同步日志」列表行（落库表 ms_sync_task_run_log，不含过程行）。
 *
 * <p>与 {@link SyncTaskRunLog}（单任务弹窗、内存缓冲）不同：本结构面向「所有任务的所有执行」，
 * 带日志主键 {@code id} 与任务名 {@code taskName}，供独立「同步日志」菜单页分页展示，
 * 点开按 {@code id} 取详情。后端 {@code GET /ms/monitor/datasync/logs} 返回。</p>
 */
export interface SyncTaskRunLogItem {
  /** 日志主键（ms_sync_task_run_log.id） */
  id: number;
  /** 任务 ID */
  taskId: number | null;
  /** 任务名（任务已删除时为「（任务已删除）」回退文案） */
  taskName: string;
  /** MANUAL 手动 / SCHEDULED 定时 / REALTIME 实时录入 */
  trigger: string;
  /** SUCCESS 成功 / FAILED 失败 */
  status: string;
  /** 执行开始时刻 yyyy-MM-dd HH:mm:ss */
  runTime: string;
  /** 本次总耗时（毫秒） */
  costMs: number | null;
  /** 过程日志行数（列表展示用，免解析正文） */
  lineCount: number;
  /** 本轮读取行数（执行结束时解析入库；存量行为 null） */
  readCount: number | null;
  /** 本轮写入行数（执行结束时解析入库；存量行为 null） */
  writeCount: number | null;
}

/** 一次执行的日志详情（记录 + 完整过程行）。后端 {@code GET /ms/monitor/datasync/logs/{id}} 返回 */
export interface SyncTaskRunLogDetail extends SyncTaskRunLogItem {
  /** 逐步过程行（执行先后顺序） */
  lines: SyncTaskRunLogLine[];
}

/** 「同步日志」分页查询入参 */
export interface SyncRunLogQuery {
  page: number;
  pageSize: number;
  /** 任务 ID 过滤 */
  taskId?: number | null;
  /** 状态过滤 SUCCESS / FAILED */
  status?: string | null;
  /** 触发方式过滤 MANUAL / SCHEDULED / REALTIME */
  trigger?: string | null;
  /** 过程日志正文关键词过滤（LIKE 匹配） */
  keyword?: string | null;
  /**
   * 失败归类标签（如「字段/列问题」）。
   *
   * <p>由后端按同一套 {@code classifyFailure} 口径精确过滤；**不要把标签直接当
   * {@link #keyword} 传**——标签是正文归类结果，不在日志正文里，LIKE 会恒 0 条。</p>
   */
  failureGroup?: string | null;
}

/** 一小时窗口内的执行分布 */
export interface SyncRunLogHourly {
  /** 整点时刻 yyyy-MM-dd HH:00 */
  hour: string;
  total: number;
  success: number;
  failed: number;
}

/** 一类失败原因 */
export interface SyncRunLogFailureGroup {
  label: string;
  count: number;
}

/** 同步执行日志健康度总览 */
export interface SyncRunLogStats {
  total: number;
  success: number;
  failed: number;
  /** 成功率 0~100，一位小数 */
  successRate: number;
  avgCostMs: number;
  hourly: SyncRunLogHourly[];
  failureGroups: SyncRunLogFailureGroup[];
  /**
   * 后端是否支持按失败归类筛选（缺省视为不支持）。
   *
   * <p>归类是正文派生结果、没有对应列，旧后端只能按关键词 LIKE，把标签当关键词会恒 0 条；
   * 因此前端在后端未声明该能力时禁用归类 chip，不做「点了等于没筛」的假动作。</p>
   */
  failureGroupFilter?: boolean;
}

/** 单任务执行耗时趋势 */
export interface SyncRunLogTrend {
  taskId: number;
  taskName: string;
  points: Array<{
    runTime: string;
    costMs: number | null;
    status: string;
  }>;
}

/**
 * 任务列表
 */
export const fetchSyncTasks = () =>
  http().get("/ms/monitor/datasync/tasks").then(r => unwrap<SyncTask[]>(r));

/**
 * 任务详情
 * @param id 任务 ID
 */
export const fetchSyncTask = (id: number) =>
  http().get(`/ms/monitor/datasync/tasks/${id}`).then(r => unwrap<SyncTask>(r));

/**
 * 新建任务
 * @param data 任务入参
 */
export const createSyncTask = (data: SyncTaskPayload) =>
  http().post("/ms/monitor/datasync/tasks").data(data).then(r => unwrap<SyncTask>(r));

/**
 * 修改任务
 * @param id 任务 ID
 * @param data 任务入参
 */
export const updateSyncTask = (id: number, data: SyncTaskPayload) =>
  http().put(`/ms/monitor/datasync/tasks/${id}`).data(data).then(r => unwrap<SyncTask>(r));

/**
 * 删除任务
 * @param id 任务 ID
 */
export const deleteSyncTask = (id: number) =>
  http().delete(`/ms/monitor/datasync/tasks/${id}`).then(r => unwrap<boolean>(r));

/**
 * 立即执行一次
 * @param id 任务 ID
 */
export const runSyncTask = (id: number) =>
  http().post(`/ms/monitor/datasync/tasks/${id}/run`).noToast(true).then(r => unwrap<SyncTaskRunResult>(r));

/**
 * 查询执行调试日志（服务端内存缓冲：进行中执行在最前，其后已完成执行新在前）
 * @param id 任务 ID
 */
export const fetchSyncTaskLogs = (id: number) =>
  http().get(`/ms/monitor/datasync/tasks/${id}/logs`).then(r => unwrap<SyncTaskRunLog[]>(r));

/**
 * 分页查询全部同步执行日志（跨任务汇总，落库 ms_sync_task_run_log，新在前）。
 *
 * <p>与 {@link fetchSyncTaskLogs}（单任务、内存缓冲）不同：本接口面向「同步日志」独立菜单页，
 * 跨所有任务分页，可按任务 / 状态 / 触发方式过滤。返回后端 MyBatis-Plus IPage 结构
 * （{@code records} + {@code total}），列表行不带过程行，点开按 id 取详情。</p>
 *
 * @param query 分页与过滤入参
 * @returns IPage 结构：records 为列表行，total 为总条数
 */
export const fetchSyncRunLogs = (query: SyncRunLogQuery) =>
  http()
    .get("/ms/monitor/datasync/logs")
    .query({
      page: query.page,
      size: query.pageSize,
      taskId: query.taskId ?? undefined,
      status: query.status ?? undefined,
      trigger: query.trigger ?? undefined,
      keyword: query.keyword ?? undefined,
      failureGroup: query.failureGroup ?? undefined,
    })
    .then(r => unwrap<{ records?: SyncTaskRunLogItem[]; total?: number }>(r));

/**
 * 查询单条执行日志详情（记录 + 完整过程行）
 * @param logId 日志主键（ms_sync_task_run_log.id）
 */
export const fetchSyncRunLogDetail = (logId: number) =>
  http().get(`/ms/monitor/datasync/logs/${logId}`).then(r => unwrap<SyncTaskRunLogDetail>(r));

/**
 * 查询同步执行日志健康度总览（「同步日志」页顶部统计卡 + 24h 趋势 + 失败归类）。
 * 后端 {@code GET /ms/monitor/datasync/logs/stats}
 */
export const fetchSyncRunLogStats = () =>
  http().get("/ms/monitor/datasync/logs/stats").then(r => unwrap<SyncRunLogStats>(r));

/**
 * 查询单个任务的执行耗时趋势（最近 limit 次落盘执行，升序）。
 * @param taskId 任务 ID
 * @param limit  最多返回点数（默认 30）
 */
export const fetchSyncRunLogTrend = (taskId: number, limit = 30) =>
  http()
    .get("/ms/monitor/datasync/logs/trend")
    .query({ taskId, limit })
    .then(r => unwrap<SyncRunLogTrend>(r));

/**
 * 从某条执行日志重跑对应任务（「失败一键重跑」）。
 * @param logId 日志主键
 */
export const rerunSyncRunLog = (logId: number) =>
  http().post(`/ms/monitor/datasync/logs/${logId}/rerun`).noToast(true).then(r => unwrap<SyncTaskRunResult>(r));

/**
 * 启用定时
 * @param id 任务 ID
 */
export const enableSyncTask = (id: number) =>
  http().post(`/ms/monitor/datasync/tasks/${id}/enable`).then(r => unwrap<boolean>(r));

/**
 * 停用定时
 * @param id 任务 ID
 */
export const disableSyncTask = (id: number) =>
  http().post(`/ms/monitor/datasync/tasks/${id}/disable`).then(r => unwrap<boolean>(r));

/**
 * 预览字段映射（不落库）
 * @param data 输入源（JDBC 用 datasourceId+sql；文件/目录用 path+options）与目标、已配映射
 */
export const previewSyncMapping = (data: {
  sourceType?: string | null;
  sourceDatasourceId?: number | null;
  sourceSql?: string | null;
  sourcePath?: string | null;
  sourceOptions?: string | null;
  targetDatasourceId: number;
  targetTable: string;
  mapping?: SyncFieldMapping[];
}) => http().post("/ms/monitor/datasync/preview").data(data).noToast(true).then(r => unwrap<SyncPreview>(r));

/**
 * 校验源可读性（向导第①步「下一步」前调用）
 *
 * <p>只读源列，不检查目标侧。源不可用时后端返回约定文案
 * （如「源表不存在或无法读取: ...」），前端据此把问题挡在第①步。</p>
 *
 * @param data 源侧入参
 */
export const validateSyncSource = (data: {
  sourceType?: string | null;
  sourceDatasourceId?: number | null;
  sourceSql?: string | null;
  sourcePath?: string | null;
  sourceOptions?: string | null;
}) =>
  http().post("/ms/monitor/datasync/validate-source").data(data).noToast(true)
    .then(r => unwrap<SyncColumn[]>(r));

/** 本机文件条目（「选择文件 / 选择文件夹」用，已映射为 FilePickerItem 的同形结构） */
export interface LocalFileEntry {
  key: string;
  name: string;
  isDir: boolean;
  size?: number | null;
  updatedAt?: number | null;
}

/** filesystem-starter 的目录浏览条目（目录与文件共用） */
interface FileDirEntry {
  name: string;
  path: string;
  isDir?: boolean;
  size?: number | null;
  updatedAt?: number | null;
}

/**
 * 列举后端所在机器的目录（只读）
 *
 * <p>数据同步的输入源可以是「服务器本地文件 / 目录」，而 ReFilePicker 需要一个列目录的 loader。
 * 直接用 filesystem-starter 的 {@code GET /v2/file/dir/list}，不再维护监控模块自己的列举接口。</p>
 *
 * @param path  绝对路径；留空或 `/` 列出文件系统根（Windows 为盘符列表）
 * @param files 是否同时返回文件；选择文件夹时也传 true，文件只展示不可选
 */
export const fetchLocalFiles = (path?: string | null, files = true): Promise<LocalFileEntry[]> =>
  // noToast：列目录的失败由选择器自己就地渲染（「目录加载失败: …」），
  // 再飘一条全局错误条只会重复。
  http()
    .get("/v2/file/dir/list")
    .query({ path, files })
    .noToast(true)
    .then(r => unwrap<FileDirEntry[]>(r))
    .then(rows => (rows ?? []).map(row => ({
      key: row.path,
      name: row.name,
      isDir: row.isDir !== false,
      size: row.size,
      updatedAt: row.updatedAt,
    })));

/**
 * 写入模式字典
 */
export const fetchSyncWriteModes = () =>
  http().get("/ms/monitor/datasync/write-modes").then(r => unwrap<SyncWriteMode[]>(r));

/**
 * CDC 可用性探测结果。
 *
 * <p>`available=false` 时 `reasons` / `hints` 一定有内容：界面要同时显示「当前缺什么」
 * 与「怎么补」，只显示一句「不支持」用户无法自助修复。</p>
 */
export interface CdcCheck {
  /** 检查项名称（如 log_bin） */
  name: string;
  /** 是否通过 */
  passed: boolean;
  /** 实际值 */
  actual?: string | null;
  /** 期望值说明 */
  expect?: string | null;
}

/** CDC 可用性探测结果 */
export interface CdcCapability {
  /** 是否可用 */
  available: boolean;
  /** 捕获方式标识（mysql-binlog）；不可用时为空 */
  kind?: string | null;
  /** 一句话结论 */
  detail: string;
  /** 不可用原因 */
  reasons: string[];
  /** 修复建议 */
  hints: string[];
  /** 逐项检查明细 */
  checks: CdcCheck[];
}

/**
 * 探测指定数据源是否支持 CDC（变更数据捕获）。
 *
 * <p>只读探测，不会建立复制连接。建连失败也返回 200 + `available=false`，
 * 原因在 `reasons` 里，不当作接口错误处理。</p>
 *
 * @param datasourceId 数据源 ID
 * @returns 探测结果
 */
export const fetchCdcCapability = (datasourceId: number) =>
  http()
    .get(`/ms/monitor/datasync/cdc-capability?datasourceId=${datasourceId}`)
    .then(r => unwrap<CdcCapability>(r));

/** 批量导入：单条 CSV 列 → 目标列映射 */
export interface BulkImportMapping {
  source: string;
  target: string;
}

/** 批量导入：一个输出目标（同一个 CSV 可并行写入多个目标） */
export interface BulkImportOutput {
  targetDatasourceId: number;
  targetTable: string;
  columnMapping: BulkImportMapping[];
}

/** 批量导入请求：后端对 outputs 逐个复用原有单目标 bulk load 方法即可 */
// 用 type 而非 interface，以获得隐式索引签名（.data() 的 RequestBody 需要 Record 兼容）。
export type BulkImportPayload = {
  taskName?: string;
  filePath: string;
  delimiter: string;
  encoding: string;
  hasHeader: boolean;
  outputs: BulkImportOutput[];
};

/** 批量导入：单个输出目标的结果 */
export interface BulkImportResultOutput {
  targetDatasourceId: number;
  targetTable: string;
  status: "SUCCESS" | "FAILED";
  readCount: number;
  writeCount: number;
  costMs: number;
  message?: string;
}

/** 批量导入：汇总结果 + 每个输出目标的结果 */
export interface BulkImportResult {
  status: "SUCCESS" | "FAILED";
  readCount: number;
  writeCount: number;
  costMs: number;
  message?: string;
  outputs: BulkImportResultOutput[];
}

/**
 * 批量导入文件预览（真实读取服务端文件）。
 *
 * <p>返回文件表头 + 前 20 行样例 + 数据总行数，供「预览确认」步骤使用。
 * 数据来自后端真实读取，前端不做 mock。</p>
 */
export interface BulkPreview {
  /** 表头（源文件列名） */
  headers: string[];
  /** 前若干行样例（Map<列名, 值>） */
  rows: Array<Record<string, string>>;
  /** 数据总行数（不含表头） */
  total: number;
}

/**
 * 批量导入文件预览（真实读取）
 *
 * @param data 只用 filePath / delimiter / hasHeader / encoding
 */
export const bulkPreviewCsv = (data: BulkImportPayload) =>
  http().post("/ms/monitor/bulkimport/preview").data(data).noToast(true).then(r => unwrap<BulkPreview>(r));

/**
 * 批量导入 CSV
 *
 * <p>请求体带 {@code outputs[]}。后端把文件统一转规范 CSV，按目标库方言走
 * LOAD/COPY 直灌 SPI（MySQL / PostgreSQL），同一文件并行写入多个目标，
 * 汇总返回每个目标的行数、耗时与错误。</p>
 */
export const bulkImportCsv = (data: BulkImportPayload) =>
  http().post("/ms/monitor/bulkimport").data(data).noToast(true).then(r => unwrap<BulkImportResult>(r));