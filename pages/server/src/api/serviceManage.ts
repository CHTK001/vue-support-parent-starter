/**
 * 服务管理 API 封装
 *
 * 对应后端服务器模块暴露的 REST 接口：
 *   1) GET    /ms/monitor/server                        — 节点列表（含运行状态）
 *   2) GET    /ms/monitor/server/{id}                   — 节点详情
 *   3) POST   /ms/monitor/server                        — 创建节点（enabled=1 立即拉起）
 *   4) PUT    /ms/monitor/server/{id}                   — 全量更新（停→替换→重启）
 *   5) POST   /ms/monitor/server/{id}/hot-update        — 热更新（过滤器链就地替换，不中断）
 *   6) DELETE /ms/monitor/server/{id}                   — 删除节点
 *   7) POST   /ms/monitor/server/{id}/start|stop        — 启停
 *   8) POST   /ms/monitor/server/{id}/filters/{i}/toggle— 热切换单个过滤器启停
 *   9) POST   /ms/monitor/server/{id}/filters/{i}/params— 热更新单个过滤器参数
 *  10) GET    /ms/monitor/server/protocols              — 协议下拉（内置 + Server SPI 动态发现）
 *  11) GET    /ms/monitor/server/filters                — ServerFilter 下拉（预设 + SPI + FQCN）
 *  12) GET    /ms/monitor/server/proxies                — 反向代理节点
 */
import { http, unwrapResult } from '@repo/utils';

const B = '/ms/monitor/server';

/** 协议元数据（/protocols 项） */
export interface ProtocolMeta {
  /** 协议编码 */
  code: string;
  /** 协议别名（小写，提交时用） */
  alias: string;
  /** 协议描述 */
  desc: string;
  /** 默认端口 */
  defaultPort: number | null;
  /** 默认引擎 */
  defaultEngine: string | null;
  /** 是否必须提供后端地址 */
  requiresBackend: boolean;
  /** 是否来自 Server SPI 动态发现 */
  spi: boolean;
  /** SPI 参数模板 */
  params?: FilterParamSchema[];
  /**
   * 该协议可选引擎（Server SPI 实际注册名）。
   *
   * HTTP 一个实现注册了多个引擎名（jdk/jdk-http、nio/nio-http、aio/aio-http/iocp），
   * 所以引擎候选必须由后端下发——前端不得再硬编码 jdk/nio/aio，否则新增实现时
   * 下拉里选不到。缺省时回落到 {@link defaultEngine}。
   */
  engines?: string[] | null;
}

/** 插件参数字段 schema */
export interface FilterParamSchema {
  /** 参数名 */
  name: string;
  /** 默认值 */
  defaultValue: string;
  /** 参数说明 */
  desc: string;
  /** 控件类型：boolean / string / number / enum */
  type: string;
  /** 枚举候选值（type=enum 时由后端下发） */
  options?: string[];
}

/** ServerFilter 插件元数据（/filters 项） */
export interface FilterTypeMeta {
  /** 插件类型：预设别名 file-storage / SPI 名称 / FQCN */
  type: string;
  /** 插件描述 */
  desc: string;
  /** 参数 schema */
  params?: FilterParamSchema[];
  /** 使用前提说明 */
  require?: string;
  /** 是否来自 SPI */
  spi?: boolean;
  /** 分组标识：storage / discovery / routing / generic ... */
  group?: string;
  /** 深度查看页路由（不同实现不同页面，仅 detailKind=route 时有值） */
  detailPage?: string;
  /**
   * 深度查看目标类型：
   *  - `node`  —— 深度页面由插件自身 HTTP 服务提供（如 FileStorageServerFilter 的 SYSTEM 布局
   *               在 `{serverUrl}{bucket}` 上返回 Vue 独立构建），应新窗口直开节点地址，任何宿主都可用；
   *  - `route` —— 深度页面由宿主应用托管，需校验路由存在后跳转。
   *  未提供表示该插件没有深度查看入口。
   */
  detailKind?: 'node' | 'route';
  /** 深度查看按钮文案 */
  detailLabel?: string;
}

/** 节点上的单个过滤器配置 */
export interface ServerFilterDescriptor {
  /** 过滤器唯一名（同一服务器内不重复） */
  name: string;
  /** 过滤器类型 */
  type?: string;
  /** 执行顺序，越小越先执行 */
  order?: number;
  /** 是否启用 */
  enabled?: boolean;
  /** 初始化参数 */
  params?: Record<string, string>;
}

/** 服务节点视图补串口运行态（仅 com/com-proxy 协议有值） */
export interface SerialStateView {
  device?: string;
  serialOpen?: boolean;
  agentOnline?: boolean;
  tokenConfigured?: boolean;
  clientCount?: number;
  lastError?: string | null;
}

/** 节点级运行指标快照（仅运行中且实现提供 ServerMetrics 时有值；averageQps 历史同值兼容） */
export interface RuntimeMetricsView {
  averageRps?: number;
  averageQps?: number;
  errorRate?: number;
  successRate?: number;
  rejectRate?: number;
  p50Ms?: number;
  p99Ms?: number;
  maxMs?: number;
  avgMs?: number;
  activeRequests?: number;
  peakActive?: number;
  totalRequests?: number;
  errorCount?: number;
  activeConnections?: number;
  peakConnections?: number;
  totalConnections?: number;
  rejectedConnections?: number;
  uptimeMillis?: number;
}

/** 解析后的线程/缓冲回显（只读，解析值与 Explicit 来源同源下发） */
export interface ResolvedSettingView {
  eventLoops?: number;
  eventLoopsExplicit?: boolean;
  workerThreads?: number;
  workerThreadsExplicit?: boolean;
  bossThreads?: number;
  bossThreadsExplicit?: boolean;
  soRcvBuf?: number;
  soRcvBufExplicit?: boolean;
  soSndBuf?: number;
  soSndBufExplicit?: boolean;
  bufferSize?: number;
  bufferSizeExplicit?: boolean;
}

/** 节点视图（定义 + 运行状态） */
export interface ServerNodeView {
  id: number;
  name: string;
  protocol: string;
  protocolDesc?: string;
  engine?: string;
  host?: string;
  port?: number;
  enabled?: number;
  remark?: string;
  config?: Record<string, any>;
  filters?: ServerFilterDescriptor[];
  status: 'RUNNING' | 'STOPPED' | 'ERROR';
  error?: string;
  serverUrl?: string;
  serialState?: SerialStateView | null;
  runtimeMetrics?: RuntimeMetricsView | null;
  resolvedSetting?: ResolvedSettingView | null;
}

/** 创建/更新请求体 */
export interface ServerNodeRequest {
  name: string;
  protocol: string;
  engine?: string;
  host?: string;
  port?: number | null;
  enabled?: number;
  remark?: string;
  config?: Record<string, any>;
  filters?: ServerFilterDescriptor[];
  /** 允许透传扩展字段（后端按需读取） */
  [key: string]: unknown;
}

/** 热更新结果 */
export interface ServerHotUpdateResult {
  node: ServerNodeView;
  /** 过滤器链是否已热生效（服务未中断） */
  hotApplied: boolean;
  /** 是否因监听参数变更触发自动重启 */
  restarted: boolean;
  /** 本次生效项说明 */
  appliedItems: string[];
  /** 结果提示文案 */
  message: string;
}

/** 节点预检结果（dry-run，不落库不启服；对齐后端 ServerNodePrecheckVO） */
export interface ServerNodePrecheck {
  ok: boolean;
  issues: Array<{
    level: 'ERROR' | 'WARNING';
    field: string;
    message: string;
    conflictNodeId?: number | null;
    conflictNodeName?: string;
  }>;
  resolvedHost: string;
  resolvedPort: number | null;
}

/** 批量结果单条（对齐后端 ServerNodeBatchResultVO.Item） */
export interface ServerNodeBatchItem {
  id: number;
  name: string;
  ok: boolean;
  message: string;
}

/** 批量结果汇总（对齐后端 ServerNodeBatchResultVO） */
export interface ServerNodeBatchResult {
  requested: number;
  succeeded: number;
  failed: number;
  items: ServerNodeBatchItem[];
}

/** 节点模板（对齐后端 ServerNodeTemplateVO.Template；request 只回填表单不落库） */
export interface ServerNodeTemplate {
  id: string;
  name: string;
  description: string;
  request: ServerNodeRequest;
}

/** 节点导出包（对齐后端 ServerNodeTemplateVO.ExportBundle；敏感值已掩码） */
export interface ServerNodeExportBundle {
  version: number;
  exportedAt?: string;
  nodes: ServerNodeRequest[];
}

/** 节点导入请求（对齐后端 ServerNodeTemplateVO.ImportRequest） */
export interface ServerNodeImportRequest {
  version?: number;
  nodes: ServerNodeRequest[];
  /** 同名策略：skip 跳过 / rename 自动改名 */
  onConflict?: 'skip' | 'rename';
  /** 允许透传扩展字段（与 ServerNodeRequest 同口径，供 http data 的 Record 约束通过） */
  [key: string]: unknown;
}

/** 节点导入结果（对齐后端 ServerNodeTemplateVO.ImportResult） */
export interface ServerNodeImportResult {
  requested: number;
  created: number;
  skipped: number;
  failed: number;
  items: Array<{
    name: string;
    finalName: string;
    outcome: 'created' | 'skipped' | 'failed';
    message: string;
  }>;
  nodes: ServerNodeView[];
}

// ===== 节点 CRUD =====
export const listServerNodes = () =>
  http().get(B).then(r => unwrapResult<ServerNodeView[]>(r));

/** 分页查询条件（后端过滤 + 排序 + 切片） */
export interface ServerNodePageQuery {
  /** 关键字：名称 / 协议 / 监听 / 后端 / 报错 */
  keyword?: string;
  /** 协议编码精确匹配 */
  protocol?: string;
  /** 运行状态精确匹配 */
  status?: string;
  /** 排序口径：name / port / status */
  sort?: string;
  /** 页码，从 1 开始 */
  page?: number;
  /** 每页条数，服务端封顶 500 */
  size?: number;
}

/** 分页结果（对齐 MyBatis-Plus Page 的字段） */
export interface ServerNodePage {
  /** 当前页数据 */
  records: ServerNodeView[];
  /** 命中条件的总条数 */
  total: number;
  /** 当前页码 */
  current: number;
  /** 每页条数 */
  size: number;
}

/** 节点统计摘要（左栏计数与新建表单重名校验） */
export interface ServerNodeSummary {
  total: number;
  running: number;
  stopped: number;
  error: number;
  unknown: number;
  plugins: number;
  /** 全部节点名称 */
  names: string[];
}

/**
 * 分页查询节点。
 *
 * <p>过滤与排序都在后端完成（{@code status} 是运行时状态，库里没有这一列），
 * 前端只翻页，不在本页做切片。</p>
 *
 * @param q 查询条件
 */
export const pageServerNodes = (q: ServerNodePageQuery = {}) => {
  const params: Record<string, string | number> = {};
  if (q.keyword) params.keyword = q.keyword;
  if (q.protocol) params.protocol = q.protocol;
  if (q.status) params.status = q.status;
  if (q.sort) params.sort = q.sort;
  if (q.page) params.page = q.page;
  if (q.size) params.size = q.size;
  return http()
    .get(`${B}/page`)
    .query(params)
    .then(r => unwrapResult<ServerNodePage>(r));
};

/** 节点统计摘要（分页后左栏计数不再能从当前页算出） */
export const serverNodeSummary = () =>
  http().get(`${B}/summary`).then(r => unwrapResult<ServerNodeSummary>(r));

// ===== 服务管理全局状态流（POST SSE，替代 10s 短轮询）=====

/** 全局状态流回调 */
export interface ServerStreamHandlers {
  /** 收到「节点状态已变更」事件（建连就绪 ready 帧不透传） */
  onChanged?: (payload: { reason?: string }) => void;
  /** 连接建立（首次 / 断线重连都会触发，用于重连后补一次重取） */
  onOpen?: () => void;
  /** 连接出错（由客户端自动重连，页面不回退到短轮询） */
  onError?: (e: unknown) => void;
  /** 连接关闭 */
  onClose?: () => void;
}

/**
 * 订阅服务管理全局状态变更流。
 *
 * <p>一条 POST SSE 长连接覆盖整个页面：后端在节点定义 / 运行态发生变化时
 * 推一帧 {@code changed}，前端收到后静默重取摘要与当前页。相比原先每 10 秒
 * 打一次 {@code /summary}+{@code /page} 的短轮询，无变化时不产生任何请求，
 * 多个标签页由服务端广播共用同一份推送。</p>
 *
 * <p>建连走 {@code http().post(...).sse(...)}：与全局 {@code /sse/connect} 的
 * POST 约定一致；鉴权沿用告警流同款 {@code createSseClient}（请求头
 * {@code Authorization: Bearer} + query 上的 {@code x-oauth-token}）。
 * 断线由 {@code createSseClient} 自动重连（无次数上限，重连仅重建这条长连接，
 * 不重新请求数据接口），这里不提供任何轮询兜底。</p>
 *
 * @param handlers 事件回调
 * @returns SSE 客户端句柄，页面卸载时调用 close()
 */
export const subscribeServerStream = (handlers: ServerStreamHandlers = {}) =>
  http().post(`${B}/stream`).sse<{ reason?: string }>({
    reconnect: true,
    // 不设有限上限：短轮询已移除，连接若因后端长时间不可用而彻底放弃，页面会永远停在旧状态。
    // 每次 onopen 成功会把尝试次数清零；重连只重建这一条长连接、不重复请求
    // /summary|/page，不属于短轮询。5s 退避避免后端不可用时 2s 一次空打。
    maxReconnectAttempts: Number.MAX_SAFE_INTEGER,
    reconnectInterval: 5_000,
    onOpen: () => handlers.onOpen?.(),
    onError: e => handlers.onError?.(e),
    onClose: () => handlers.onClose?.(),
    onMessage: e => {
      // 只认 changed；建连的 ready 帧与心跳注释帧都不触发重取
      if (e.event !== 'changed') return
      const payload = e.data && typeof e.data === 'object' ? e.data : {}
      handlers.onChanged?.(payload as { reason?: string })
    },
  });

/** 串口 Client 短时票据（POST /ms/monitor/server/{id}/com-ticket） */
export interface ComTicket {
  ticket: string;
  expiresAt: number;
  wsPath: string;
  nodeId: number;
  protocol: string;
}

/** 签发串口 Client 票据（仅 com/com-proxy 节点，登录态调用） */
export const issueComTicket = (id: number) =>
  http().post(`${B}/${id}/com-ticket`).then(r => unwrapResult<ComTicket>(r));

export const getServerNode = (id: number) =>
  http().get(`${B}/${id}`).then(r => unwrapResult<ServerNodeView>(r));

export const createServerNode = (d: ServerNodeRequest) =>
  http().post(B).data(d).then(r => unwrapResult<ServerNodeView>(r));

export const updateServerNode = (id: number, d: ServerNodeRequest) =>
  http().put(`${B}/${id}`).data(d).then(r => unwrapResult<ServerNodeView>(r));

/** 热更新：过滤器链就地替换，仅监听参数变更时才重启 */
export const hotUpdateServerNode = (id: number, d: ServerNodeRequest) =>
  http().post(`${B}/${id}/hot-update`).data(d).then(r => unwrapResult<ServerHotUpdateResult>(r));

/** 节点预检（dry-run）：校验名称/协议/地址/端口/后端与过滤器并探活监听端口，不落库不启服；excludeId 为编辑场景排除自身，新建传 null */
export const precheckServerNode = (d: ServerNodeRequest, excludeId?: number | null) =>
  http()
    .post(`${B}/precheck${excludeId != null ? `?excludeId=${excludeId}` : ''}`)
    .data(d)
    .then(r => unwrapResult<ServerNodePrecheck>(r));

/** 批量汇总形状校验：必须是带数值计数的对象，避免把任意 error.data 误当批量汇总 */
function isBatchSummary(data: unknown): data is ServerNodeBatchResult {
  if (!data || typeof data !== 'object') return false;
  const d = data as Record<string, unknown>;
  return typeof d.requested === 'number'
    && typeof d.succeeded === 'number'
    && typeof d.failed === 'number'
    && Array.isArray(d.items)
    && d.items.every((it: unknown) => it && typeof it === 'object');
}

function isImportSummary(data: unknown): data is ServerNodeImportResult {
  if (!data || typeof data !== 'object') return false;
  const d = data as Record<string, unknown>;
  return typeof d.requested === 'number'
    && typeof d.created === 'number'
    && typeof d.failed === 'number'
    && Array.isArray(d.items)
    && d.items.every((it: unknown) => it && typeof it === 'object' && typeof (it as { outcome?: unknown }).outcome === 'string');
}

/**
 * 批量/导入结果解包：部分失败时后端以 error 信封承载汇总，unwrapResult 会抛错并把汇总挂在 error.data 上；
 * 仅当汇总形状完整时才还原为结果对象。网络错误/无 data 的系统错误继续抛出，避免把「请求根本没发到」误报成部分成功。
 *
 * <p>注意不能用 {@code .then(onFulfilled, onRejected)}：onFulfilled 里 unwrapResult 抛的错不会被同链的
 * onRejected 捕获，会一路 reject 到页面，汇总永远还原不了。必须用 {@code .then(...).catch(...)}。</p>
 */
function unwrapBatchResult<T extends ServerNodeBatchResult | ServerNodeImportResult>(
  promise: Promise<unknown>,
  isSummary: (data: unknown) => data is T,
): Promise<T> {
  return promise
    .then(r => unwrapResult<T>(r))
    .catch((e: unknown) => {
      const data = (e as { data?: unknown } | null)?.data;
      if (isSummary(data)) return data;
      throw e;
    });
}

/** 批量启停/删除共用出口：逐条执行、单条失败不中断其余；部分失败时以汇总结果 resolve */
function batchServerNodes(action: 'start' | 'stop' | 'delete', ids: number[]) {
  return unwrapBatchResult<ServerNodeBatchResult>(
    http().post(`${B}/batch/${action}`).data({ ids }).then(r => r),
    isBatchSummary,
  );
}

/** 批量启动：逐条执行、已在运行幂等跳过计成功，单条失败不中断其余；部分失败时以汇总结果 resolve */
export const batchStartServerNodes = (ids: number[]) => batchServerNodes('start', ids);

/** 批量停止：逐条执行，仅停止运行实例，定义保留 */
export const batchStopServerNodes = (ids: number[]) => batchServerNodes('stop', ids);

/** 批量删除：逐条先停止再删除定义并清操作日志，单条失败不中断其余 */
export const batchDeleteServerNodes = (ids: number[]) => batchServerNodes('delete', ids);

/** 节点模板列表：预设请求体，只回填表单不落库（套用后默认停止态） */
export const listServerNodeTemplates = () =>
  http().get(`${B}/templates`).then(r => unwrapResult<ServerNodeTemplate[]>(r));

/** 导出选中节点：敏感配置已掩码，不含运行态与主键 */
export const exportServerNodes = (ids: number[]) =>
  http().post(`${B}/export`).data({ ids }).then(r => unwrapResult<ServerNodeExportBundle>(r));

/** 导入节点：逐条建为停止态不自动启服；同名按 skip 跳过或 rename 改名；部分失败时以逐条结果 resolve */
export const importServerNodes = (d: ServerNodeImportRequest) =>
  unwrapBatchResult<ServerNodeImportResult>(
    http().post(`${B}/import`).data(d).then(r => r),
    isImportSummary,
  );

export const deleteServerNode = (id: number) =>
  http().delete(`${B}/${id}`).then(r => unwrapResult<void>(r));

// ===== 启停 =====
export const startServerNode = (id: number) =>
  http().post(`${B}/${id}/start`).then(r => unwrapResult<ServerNodeView>(r));

export const stopServerNode = (id: number) =>
  http().post(`${B}/${id}/stop`).then(r => unwrapResult<ServerNodeView>(r));

/** 先停再启，用于 ERROR 节点排障 */
export const restartServerNode = async (id: number) => {
  await http().post(`${B}/${id}/stop`).then(r => unwrapResult<ServerNodeView>(r));
  return http().post(`${B}/${id}/start`).then(r => unwrapResult<ServerNodeView>(r));
};

// ===== 过滤器热操作 =====
export const toggleServerFilter = (id: number, index: number, enabled: boolean) =>
  http().post(`${B}/${id}/filters/${index}/toggle?enabled=${enabled}`).then(r => unwrapResult<ServerNodeView>(r));

export const updateServerFilterParams = (id: number, index: number, params: Record<string, string>) =>
  http().post(`${B}/${id}/filters/${index}/params`).data(params).then(r => unwrapResult<ServerNodeView>(r));

// ===== 元数据 =====
export const listProtocols = () =>
  http().get(`${B}/protocols`).then(r => unwrapResult<ProtocolMeta[]>(r));

export const listFilterTypes = () =>
  http().get(`${B}/filters`).then(r => unwrapResult<FilterTypeMeta[]>(r));

export const listProxyNodes = () =>
  http().get(`${B}/proxies`).then(r => unwrapResult<ServerNodeView[]>(r));

// ===== FRP 规则管理（服务端统管，/ms/monitor/server/{id}/frp/rules）=====

/** 单条 FRP 规则（对齐后端 FrpRuleManageVO.FrpRuleItem） */
export interface FrpRuleItem {
  /** 规则标识（撤销时按它定位） */
  ruleId: string;
  /** 所属客户端标识（expose=提供方 / map=访问方） */
  clientId: string;
  /** 目标地址 */
  targetHost: string;
  /** 目标端口 */
  targetPort: number;
  /** 本地端口（expose=本机服务端口 / map=本机监听端口） */
  localPort: number;
}

/** FRP 规则管理视图（对齐后端 FrpRuleManageVO） */
export interface FrpRuleManage {
  /** 在线客户端标识列表 */
  clients: string[];
  /** 暴露规则（提供方） */
  exposes: FrpRuleItem[];
  /** 映射规则（访问方） */
  maps: FrpRuleItem[];
}

/** 新建 FRP 规则请求（服务端下推） */
export interface FrpRuleRequest {
  /** 接收规则的客户端标识 */
  clientId: string;
  /** 规则类型：expose=暴露规则 / map=映射规则 */
  type: 'expose' | 'map';
  /** 目标地址 */
  targetHost: string;
  /** 目标端口 */
  targetPort: number;
  /** 本地端口（expose=本机服务端口 / map=本机监听端口） */
  localPort: number;
  /** 允许透传扩展字段（对齐 ServerNodeRequest 的 RequestBody 兼容口径） */
  [key: string]: unknown;
}

/** 查询 FRP 节点规则全表（仅运行中的 FRP 节点可查） */
export const getFrpRules = (id: number) =>
  http().get(`${B}/${id}/frp/rules`).then(r => unwrapResult<FrpRuleManage>(r));

/** 下推一条新 FRP 规则给客户端 */
export const pushFrpRule = (id: number, d: FrpRuleRequest) =>
  http().post(`${B}/${id}/frp/rules`).data(d).then(r => unwrapResult<void>(r));

/** 撤销一条 FRP 规则（type: expose=暴露规则 / map=映射规则） */
export const revokeFrpRule = (id: number, type: 'expose' | 'map', ruleId: string) =>
  http().delete(`${B}/${id}/frp/rules/${type}/${ruleId}`).then(r => unwrapResult<void>(r));

// ===== 发现服务（service-discovery 插件的专属接口，后端 /ms/monitor/discovery）=====
/** 服务发现实例 */
export interface DiscoveryInstance {
  id?: string;
  host: string;
  port: number;
  protocol: string;
  weight?: number;
  env?: string;
  uriSpec?: string;
  metadata?: Record<string, unknown>;
}

/** 发现服务查询结果 */
export interface DiscoveryQueryResult {
  instances: DiscoveryInstance[];
  message: string;
}

/** 按协议 / 服务标识查询服务实例 */
export const queryDiscoveryInstances = (protocol?: string, uriSpec?: string) => {
  const qs = new URLSearchParams();
  if (protocol) qs.set('protocol', protocol);
  if (uriSpec) qs.set('uriSpec', uriSpec);
  return http()
    .get(`/ms/monitor/discovery/services${qs.toString() ? `?${qs.toString()}` : ''}`)
    .then(r => unwrapResult<DiscoveryQueryResult>(r));
};

/** 已启用的发现协议列表 */
export const listDiscoveryProtocols = () =>
  http().get('/ms/monitor/discovery/protocols').then(r => unwrapResult<string[]>(r));

/** 发现服务状态（对齐后端 DiscoveryStatusVO） */
export interface DiscoveryStatus {
  /** 运行中节点上挂载的发现插件数量 */
  runningDiscoveryFilters: number;
  /** SPI 可用的发现协议名 */
  availableProtocols: string[];
  /** 容器内是否装配 DiscoveryService */
  discoveryServicePresent: boolean;
  /** 是否存在可用的发现能力 */
  enabled: boolean;
}

/** 发现服务状态 */
export const getDiscoveryStatus = () =>
  http().get('/ms/monitor/discovery/status').then(r => unwrapResult<DiscoveryStatus>(r));

// ===== scatter 组网（只读管理端点，后端 /scatter/*；需 plugin.scatter.management.enabled=true）=====
/** scatter 节点口径（配置推导结果） */
export interface ScatterNodeInfo {
  nodeId: string;
  host: string;
  announceHost: string;
  meshPort: number;
  serverPort: number;
  servicePath: string;
  group: string;
  contextPath: string;
  businessServerId: string;
  selfBalance: boolean;
  balanceStrategy: string;
  maxForwardBodyBytes: number;
}

/** scatter 组网观测快照（自节点视角） */
export interface ScatterMeshStats {
  nodeId?: string;
  groupId?: string;
  protocol?: string;
  mode?: string;
  memberCount?: number;
  nodeCount?: number;
  endpointCount?: number;
  discoveryRounds?: number;
  roundFailures?: number;
  syncSuccesses?: number;
  syncFailures?: number;
  heartbeatsSent?: number;
  heartbeatFailures?: number;
  nodesAdded?: number;
  nodesUpdated?: number;
  nodesRemoved?: number;
  lastRoundAtMillis?: number;
  frames?: Record<string, number>;
}

/** 按对端拆分的转发统计 */
export interface ScatterPeerStats {
  serverId: string;
  forwarded: number;
  failed: number;
  failureRate: number;
  avgLatencyMillis: number;
  samples: number;
}

/** 熔断状态 */
export interface ScatterBreakerState {
  serverId: string;
  failures: number;
  open: boolean;
  cooldownRemainingMillis: number;
}

/** self-balance 转发统计 */
export interface ScatterForwardStats {
  local: number;
  forwarded: number;
  failed: number;
  retried: number;
  streamed: number;
  streamBroken: number;
  skipped: number;
  skippedByReason: Record<string, number>;
  p95LatencyMillis: number;
  avgLatencyMillis: number;
  latencySamples: number;
  resetAtMillis: number;
  peers: Record<string, ScatterPeerStats>;
  breakers: ScatterBreakerState[];
  series?: ScatterMinuteView[];
}

/** 分钟时序桶（最近 60 分钟） */
export interface ScatterMinuteView {
  minuteStartMillis: number;
  forwarded: number;
  failed: number;
  skipped: number;
  local: number;
}

/** 健康探针（liveness/readiness 分开看） */
export interface ScatterHealth {
  health: "UP" | "DOWN";
  reason: string;
  discoveryRounds: number;
  lastRoundAtMillis: number;
  roundAgeMillis: number;
  memberCount: number;
  syncFailures: number;
  checks?: ScatterHealthCheck[];
}

/** 健康结构化检查项（后端 checks，老客户端忽略） */
export interface ScatterHealthCheck {
  name: string;
  passed: boolean;
  status: string;
  message: string;
}

/** 生效配置（只读；令牌只回显是否启用） */
export interface ScatterConfigView {
  protocol?: string;
  autoDiscovery?: boolean;
  subnet?: string | null;
  seeds?: string[];
  autoDiscoveryIntervalMillis?: number;
  heartbeatIntervalMillis?: number;
  failRemoveCount?: number;
  persistenceEnabled?: boolean;
  authEnabled?: boolean;
  forwardTimeoutMillis?: number;
  forwardRetries?: number;
  forwardBreakerThreshold?: number;
  forwardBreakerCooldownMillis?: number;
  forwardStreaming?: boolean;
  routingMetadataKey?: string | null;
  routingHeader?: string;
  routingFallbackNormal?: boolean;
  forwardExcludePrefixes?: string[];
  metadata?: Record<string, string>;
  managementEnabled?: boolean;
  clusterEnabled?: boolean;
  clusterTimeoutMillis?: number;
  writeEnabled?: boolean;
}

/** 成员变更事件历史条目 */
export interface ScatterMemberEventItem {
  occurredAtMillis: number;
  serviceName?: string;
  event?: string;
  serverId?: string;
  host?: string;
  port?: number;
  protocol?: string;
  weight?: number;
  metadata?: Record<string, string>;
}

/** 成员变更事件历史 */
export interface ScatterMemberEvents {
  total: number;
  items: ScatterMemberEventItem[];
}

/** 组网态势 */
export interface ScatterManagementState {
  writeEnabled: boolean;
  drained: boolean;
  strategyOverride: string | null;
  effectiveStrategy: string;
  currentWeight: number;
}

/** 运行期写操作返回的状态 */
export interface ScatterAdminState {
  drained: boolean;
  strategyOverride: string | null;
  effectiveStrategy: string;
  currentWeight: number;
  weightBeforeDrain: number;
  writeEnabled: boolean;
}

export interface ScatterStatus {
  node: ScatterNodeInfo;
  mesh: ScatterMeshStats;
  forward: ScatterForwardStats | null;
  management: ScatterManagementState;
  config?: ScatterConfigView;
}

/** 成员条目（组网控制面条目与业务端点条目并存） */
export interface ScatterMember {
  serverId: string;
  host: string;
  port: number;
  protocol: string;
  weight: number;
  seed: boolean;
  self: boolean;
  heartbeatFailures: number;
  lastSeenAtMillis: number;
}

/** 服务池条目 */
export interface ScatterPoolInstance {
  id?: string;
  serverId?: string;
  host: string;
  port: number;
  protocol: string;
  weight?: number;
  uriSpec?: string;
  env?: string;
  metadata?: Record<string, unknown>;
}

/** 服务池快照 */
export interface ScatterPool {
  servicePath: string;
  total: number;
  instances: ScatterPoolInstance[];
}

/** 组网态势（本宿主 JVM 视角） */
export const getScatterStatus = () =>
  http().get('/scatter/status').then(r => unwrapResult<ScatterStatus>(r));

/** 组网成员表（无参返回全量数组；带分页参数返回 {total,page,pageSize,items}） */
export interface ScatterMembersPage {
  total: number;
  page: number;
  pageSize: number;
  items: ScatterMember[];
}

export const getScatterMembersPage = (params?: {
  keyword?: string;
  protocol?: string;
  sort?: string;
  order?: string;
  page?: number;
  pageSize?: number;
}) => {
  const query = new URLSearchParams();
  if (params?.keyword) query.set("keyword", params.keyword);
  if (params?.protocol) query.set("protocol", params.protocol);
  if (params?.sort) query.set("sort", params.sort);
  if (params?.order) query.set("order", params.order);
  if (params?.page != null) query.set("page", String(params.page));
  if (params?.pageSize != null) query.set("pageSize", String(params.pageSize));
  const qs = query.toString();
  return http().get(`/scatter/members${qs ? `?${qs}` : ""}`).then(r => unwrapResult<ScatterMembersPage>(r));
};

export const getScatterMembers = (): Promise<any> =>
  http().get('/scatter/members').then(r => unwrapResult<any>(r));

/** 健康探针 */
export const getScatterHealth = () =>
  http().get('/scatter/health').then(r => unwrapResult<ScatterHealth>(r));

/** 服务池：可按 path 查询其它服务分组 */
export const getScatterPool = (path?: string) =>
  http().get(`/scatter/pool${path ? `?path=${encodeURIComponent(path)}` : ''}`).then(r => unwrapResult<ScatterPool>(r));

/** 成员变更事件历史 */
export const getScatterEvents = (limit = 60) =>
  http().get(`/scatter/events?limit=${limit}`).then(r => unwrapResult<ScatterMemberEvents>(r));

/** 跨节点聚合单节点行（reach: local 本机直读 / remote 对端拉取 / unreachable 不可达） */
export interface ScatterClusterNode {
  nodeId: string;
  serverId: string;
  ownerNodeId?: string;
  host: string;
  port: number;
  self: boolean;
  reach: string;
  error?: string;
  health?: string;
  healthReason?: string;
  memberCount?: number;
  nodeCount?: number;
  endpointCount?: number;
  forwarded?: number;
  failed?: number;
  local?: number;
  skipped?: number;
  retried?: number;
  streamed?: number;
  streamBroken?: number;
  p95LatencyMillis?: number;
  avgLatencyMillis?: number;
  latencySamples?: number;
  drained?: boolean;
  fetchedAtMillis?: number;
  latencyMillis?: number;
}

/** 跨节点聚合合计（只累加可达节点） */
export interface ScatterClusterTotals {
  forwarded: number;
  failed: number;
  local: number;
  skipped: number;
  retried: number;
  streamed: number;
  streamBroken: number;
  latencySamples: number;
  memberCount: number;
  nodeCount: number;
  endpointCount: number;
}

/** 跨节点聚合视图（GET /scatter/cluster） */
export interface ScatterClusterView {
  enabled: boolean;
  generatedAtMillis: number;
  selfNodeId: string;
  nodes: ScatterClusterNode[];
  totals: ScatterClusterTotals;
  unreachableCount: number;
}

/** 跨节点聚合视图（需 plugin.scatter.cluster.enabled=true） */
export const getScatterCluster = () =>
  http().get('/scatter/cluster').then(r => unwrapResult<ScatterClusterView>(r));

/** 故障与熔断诊断 */
export interface ScatterFaults {
  authFailFrames: number;
  rejectedMembers: number;
  roundFailures: number;
  syncFailures: number;
  heartbeatFailures: number;
  openBreakers: Array<{
    serverId: string;
    failures: number;
    open: boolean;
    cooldownRemainingMillis: number;
    failureRate?: number;
  }>;
  topFailurePeers: Array<{
    serverId: string;
    forwarded: number;
    failed: number;
    failureRate: number;
    avgLatencyMillis: number;
  }>;
  healthy: boolean;
}

export const getScatterFaults = () =>
  http().get('/scatter/faults').then(r => unwrapResult<ScatterFaults>(r));

/** 排空本节点（暂停对外转发并降权为 0） */
export const drainScatter = () =>
  http().post('/scatter/admin/drain').then(r => unwrapResult<ScatterAdminState>(r));

/** 解除排空并恢复原权重 */
export const undrainScatter = () =>
  http().post('/scatter/admin/undrain').then(r => unwrapResult<ScatterAdminState>(r));

/** 运行期切换负载均衡策略（空值 = 恢复配置值） */
export const setScatterStrategy = (value: string) =>
  http()
    .put(`/scatter/admin/strategy${value ? `?value=${encodeURIComponent(value)}` : ''}`)
    .then(r => unwrapResult<ScatterAdminState>(r));

/** 运行期调整业务端点权重 */
export const setScatterWeight = (value: number) =>
  http().put(`/scatter/admin/weight?value=${value}`).then(r => unwrapResult<ScatterAdminState>(r));

/** 运行期状态（排空/策略/权重/轮次/同步任务） */
export interface ScatterAdminExtendedState extends ScatterAdminState {
  discoveryRounds?: number;
  syncTaskId?: number;
  syncTaskState?: string;
  syncStartedAtMillis?: number;
  syncFinishedAtMillis?: number;
  syncError?: string | null;
}

/** 手动触发一次发现轮（任务化：受理即返回，后台执行） */
export const syncScatterNow = () =>
  http().post('/scatter/admin/sync').then(r => unwrapResult<ScatterAdminExtendedState>(r));

/** 同步任务状态（运行中轮询） */
export const getScatterSyncState = () =>
  http().get('/scatter/admin/sync/state').then(r => unwrapResult<ScatterAdminExtendedState>(r));

/** 取消运行中的手动同步 */
export const cancelScatterSync = () =>
  http().post('/scatter/admin/sync/cancel').then(r => unwrapResult<ScatterAdminExtendedState>(r));

/** 重置转发统计 */
export const resetScatterMetrics = () =>
  http().post('/scatter/admin/metrics/reset').then(r => unwrapResult<ScatterAdminState>(r));

// ===== 节点操作日志（GET /ms/monitor/server/oper-log/{id}）=====

/** 节点操作日志列表项（对齐后端 ServerOperLogVO） */
export interface ServerOperLog {
  id: number;
  nodeId: number;
  nodeName: string | null;
  /** 操作码，如 CREATE / UPDATE / HOT_UPDATE / START / STOP / DELETE */
  action: string;
  /** 操作中文名 */
  actionName: string | null;
  target: string | null;
  detail: string | null;
  /** 1 成功 / 0 失败 / null 未判定 */
  success: number | null;
  costMs: number | null;
  operator: string | null;
  clientIp: string | null;
  requestUrl: string | null;
  createTime: string | null;
}

/** 操作日志分页结果（对齐 MyBatis-Plus Page） */
export interface ServerOperLogPage {
  records: ServerOperLog[];
  total: number;
  current: number;
  size: number;
  pages: number;
}

/** 操作日志查询参数 */
export interface ServerOperLogQuery {
  /** 操作码过滤，空则全部 */
  action?: string | null;
  /** 关键字（操作对象/说明/操作人/请求路径模糊匹配），空则不限 */
  keyword?: string | null;
  /** 结果过滤：1 成功 / 0 失败，空则不限 */
  success?: number | null;
  /** 起始时间（ISO 本地时间），空则不限 */
  from?: string | null;
  /** 截止时间（ISO 本地时间），空则不限 */
  to?: string | null;
  page?: number;
  size?: number;
}

/**
 * 按节点分页查操作日志。
 *
 * <p>读的是本模块自己落的 {@code ms_server_oper_log}，不是全仓通用的
 * {@code /v2/log/page}：后者在当前部署上没有对应的消费者与表。</p>
 *
 * @param id    节点 ID
 * @param query 过滤与分页参数
 * @returns 分页结果
 */
export const listServerOperLogs = (id: number, query: ServerOperLogQuery = {}) => {
  const params: Record<string, string | number> = {};
  if (query.action) params.action = query.action;
  if (query.keyword?.trim()) params.keyword = query.keyword.trim();
  if (query.success != null) params.success = query.success;
  if (query.from) params.from = query.from;
  if (query.to) params.to = query.to;
  if (query.page) params.page = query.page;
  if (query.size) params.size = query.size;
  return http()
    .get(`${B}/oper-log/${id}`)
    .query(params)
    .then(r => unwrapResult<ServerOperLogPage>(r));
};

/** 节点实时日志行（对齐后端 {@code NodeLogLine} record） */
export interface ServerLogLine {
  /** 节点内单调递增序号，作增量游标 */
  seq: number;
  /** 毫秒时间戳 */
  ts: number;
  /** 级别：INFO / WARN / ERROR */
  level: string;
  /** 单行文本（方法/路径/状态/耗时） */
  text: string;
}

/** 节点实时日志增量帧 */
export interface ServerLogFrame {
  nodeId: number;
  /** 当前最大序号，下一次传回 since */
  lastSeq: number;
  lines: ServerLogLine[];
}

/**
 * 增量拉取节点实时日志。
 *
 * <p>日志来自节点运行时链首的采集过滤器，写入进程内环形缓冲（单节点 800 行），
 * 只做观测、不落库；首帧传 {@code since=0}，之后传上一帧的 {@code lastSeq}。</p>
 *
 * @param id    节点 ID
 * @param since 只取序号大于该值的行
 * @param limit 本次最多行数
 * @returns 增量帧（lines + lastSeq）
 */
export const fetchServerLogs = (id: number, since = 0, limit = 200) =>
  http()
    .get(`${B}/${id}/logs`)
    .query({ since, limit })
    .then(r => unwrapResult<ServerLogFrame>(r));

/**
 * 清空节点实时日志。
 *
 * <p>只清缓冲，序号继续递增（前端游标不回退）；节点仍运行时新日志照常追加。</p>
 *
 * @param id 节点 ID
 * @returns 清空结果与当前序号
 */
export const clearServerLogs = (id: number) =>
  http()
    .delete(`${B}/${id}/logs`)
    .then(r => unwrapResult<{ cleared: boolean; lastSeq: number }>(r));
