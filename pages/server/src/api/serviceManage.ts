/**
 * 服务发现与 scatter 组网 API 封装
 *
 * 对应后端端点：
 *   - 服务发现：/ms/monitor/discovery（ServerDiscoveryController）
 *   - scatter：/scatter/admin/**（需 plugin.scatter.management.enabled=true）
 *
 * 服务节点网关（/ms/monitor/server/**）与节点操作日志已随该功能下线，本文件不再提供。
 */
import { http, unwrapResult } from '@repo/utils';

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

// ===== 服务节点汇总（工作台用；2026-12-19 恢复：12-18 的 sync 清扫把这组导出删了，
// 但 pages/monitor 的 WorkbenchView 仍在 import，导致 monitor 整包 vite build `MISSING_EXPORT`。）=====

/** 服务节点汇总：总数 + 各状态计数 + 插件数 + 节点名 */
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

export const serverNodeSummary = () =>
  http().get('/ms/server/summary').then(r => unwrapResult<ServerNodeSummary>(r));

// ===== 服务管理全局状态流（工作台用，2026-12-19 恢复）：12-18 的 sync 扫描整理时随
// serverNodeSummary 一起被误删，pages/monitor 的 WorkbenchView 仍在 import，monitor 的
// vite build 报 MISSING_EXPORT；按删除前实现原样恢复，端点用现行基址 /ms/monitor/server
// （194 实测 /ms/monitor/server/summary 200、/ms/server/summary 404）=====

/** 服务管理全局状态流回调 */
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
 * 推一条 {@code changed}，前端收到后静默重取摘要与当前页。相比原先每 10 秒
 * 打一次 {@code /summary}+{@code /page} 的短轮询，无变化时不产生任何请求；
 * 多个标签页由服务端广播共用同一份推送。</p>
 */
export const subscribeServerStream = (handlers: ServerStreamHandlers = {}) =>
  http()
    .post('/ms/monitor/server/stream')
    .sse<{ reason?: string }>({
      reconnect: true,
      maxReconnectAttempts: Number.MAX_SAFE_INTEGER,
      reconnectInterval: 5_000,
      onOpen: () => handlers.onOpen?.(),
      onError: (e) => handlers.onError?.(e),
      onClose: () => handlers.onClose?.(),
      onMessage: (e) => {
        if (e.event !== 'changed') return;
        const payload = e.data && typeof e.data === 'object' ? e.data : {};
        handlers.onChanged?.(payload as { reason?: string });
      },
    });
