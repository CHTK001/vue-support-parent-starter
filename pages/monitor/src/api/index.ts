import { http, unwrapResult } from '@repo/utils';

/**
 * 后端统一返回结构 { code, data, msg } 解包
 *
 * 委托 @repo/utils 共享实现，避免各页面模块各自维护判定逻辑。
 */
const unwrap = <T>(res: any): T => unwrapResult<T>(res);

const B = '/ms/monitor';

// ===== 资产 MsMonitor =====
export const getMonitors = () => http().get(B).then(r => unwrap<any[]>(r));
export const getMonitor = (id: number) => http().get(`${B}/${id}`).then(r => unwrap<any>(r));
/**
 * 保存资产：id 为 null 时新增（POST 集合），否则更新（PUT /{id}）。
 *
 * 注意 id 必须传 null 而不是 0：实现以 `id != null` 判定新增/更新，
 * 传 0 会被判定为"更新 0 号"从而走错分支。
 */
export const saveMonitor = (id: number | null, d: any) => id != null
  ? http().put(`${B}/${id}`).data(d).then(r => unwrap<any>(r))
  : http().post(B).data(d).then(r => unwrap<any>(r));
export const delMonitor = (id: number) => http().delete(`${B}/${id}`).then(r => unwrap<any>(r));

// ===== 关联服务器主机 =====
export const getServerHosts = () => http().get(`${B}/server-hosts`).then(r => unwrap<any[]>(r));
export const getServerHost = (id: number) => http().get(`${B}/server-host/${id}`).then(r => unwrap<any>(r));

/**
 * 资产聚合详情里挂在该主机上的监控项摘要
 *
 * monitorId 才是指标/告警查询的 ID 域，主机页拿到的 route id 是 hostId，两者不可混用。
 */
export interface AssetMonitorRef {
  /** 监控项标识（指标接口的 monitorId） */
  monitorId: number;
  /** 监控项名称 */
  name?: string;
  /** 监控主机地址 */
  host?: string;
  /** 服务类型 */
  serviceType?: string;
  /** 是否启用 */
  enabled?: boolean;
  /** 未处理告警数 */
  activeAlarmCount?: number;
  /** 最高告警级别 */
  maxLevel?: string;
}

/**
 * 主机台账聚合视图：基础信息 + 通道开关 + 关联监控项 + 告警量
 */
export interface AssetDetail {
  /** 主机台账标识（AI 分析接口的 hostId） */
  hostId: number;
  /** 资产名称 */
  name?: string;
  /** 资产 IP/域名 */
  address?: string;
  /** SSH/默认端口 */
  port?: number;
  /** 操作系统类型 */
  osType?: string;
  /** 在线状态：1=在线 0=离线 */
  online?: number;
  /** 是否开启采集 */
  collectEnabled?: boolean;
  /** 是否开启 Agent */
  agentEnabled?: boolean;
  /** 是否开启远控 */
  remoteEnabled?: boolean;
  /** 关联监控项数量 */
  monitorCount?: number;
  /** 未处理告警数 */
  activeAlarmCount?: number;
  /** 关联监控项列表 */
  monitors?: AssetMonitorRef[];
}

/**
 * 资产聚合详情：主机台账 + 其名下监控项，用于把 hostId 解析成 monitorId
 * @param hostId 主机台账标识
 * @returns 资产聚合视图
 */
export const getAssetDetail = (hostId: number) =>
  http().get(`${B}/asset/${hostId}`).timeout(15_000).then(r => unwrap<AssetDetail>(r));

// ===== 资产检索（主机与设备并列）=====

/** 资产大类 */
export type AssetType = 'HOST' | 'DEVICE';

/**
 * 资产简表行 —— 主机与设备统一的列表模型
 *
 * 字段取两类资产的公共语义，差异信息放在 category/categoryLabel（主机为系统类型、
 * 设备为设备大类）与 vendor（仅设备有值）。
 */
export interface AssetBrief {
  /** 资产大类 */
  assetType: AssetType;
  /** 资产标识：主机为自增主键十进制形式，设备为 UUID */
  assetId: string;
  /** 资产名称 */
  name?: string;
  /** 资产地址 */
  address?: string;
  /** 端口 */
  port?: number;
  /** 类型标签原值 */
  category?: string;
  /** 类型标签中文名 */
  categoryLabel?: string;
  /** 厂商（仅设备） */
  vendor?: string;
  /** 分组标识（仅主机） */
  groupId?: number;
  /** 在线状态 */
  online?: boolean;
  /** 启用状态：设备表无启用字段，恒为 true */
  enabled?: boolean;
  /** 资产详情页路由（前端跳转用） */
  detailRoute?: string;
  /** 详情路由携带的查询参数 */
  detailQuery?: string;
}

/**
 * 资产关联的监控项摘要
 *
 * 沿用 {@link AssetMonitorRef}，主机与设备详情里的监控项结构一致。
 */
export type AssetMonitorItem = AssetMonitorRef;

/** 主机资产聚合详情中的服务节点 */
export interface AssetNodeChannel {
  nodeId?: number;
  name?: string;
  protocol?: string;
  port?: number;
  status?: string;
  url?: string;
  extra?: Record<string, unknown>;
}

/** 主机资产聚合详情：基础信息 + 通道状态 + 服务节点 + 监控项 */
export interface HostAssetDetail {
  assetType: AssetType;
  /** 主机台账标识 */
  hostId: number;
  name?: string;
  address?: string;
  port?: number;
  osType?: string;
  online?: boolean;
  onlineTime?: string;
  collectEnabled?: boolean;
  agentEnabled?: boolean;
  remoteEnabled?: boolean;
  nodeCount?: number;
  runningCount?: number;
  /** 服务节点清单 */
  channels?: AssetNodeChannel[];
  monitorCount?: number;
  activeAlarmCount?: number;
  monitors?: AssetMonitorItem[];
}

/** 设备地理位置 */
export interface DeviceGeoLocation {
  latitude?: number | string;
  longitude?: number | string;
  address?: string;
  /** 是否已配置坐标 */
  located?: boolean;
}

/** 设备通道摘要 */
export interface DeviceChannelBrief {
  channelId?: string;
  deviceId?: string;
  channelNo?: number;
  channelName?: string;
  channelType?: string;
  /** 通道状态（设备模块原文透传） */
  channelStatus?: string;
  sort?: number;
}

/** 设备资产聚合详情：基础信息 + 会话状态 + 位置 + 通道 + 监控项 */
export interface DeviceAssetDetail {
  assetType: AssetType;
  /** 设备标识（UUID） */
  assetId: string;
  name?: string;
  address?: string;
  port?: number;
  category?: string;
  categoryLabel?: string;
  subCategory?: string;
  vendor?: string;
  model?: string;
  serial?: string;
  firmware?: string;
  orgId?: string;
  orgName?: string;
  /** 探测在线状态（落库快照） */
  online?: boolean;
  /** 会话在线状态（内存会话实时值，与 online 有意区分） */
  sessionOnline?: boolean;
  offlineThreshold?: number;
  createdAt?: string;
  geo?: DeviceGeoLocation;
  channelCount?: number;
  enabledChannelCount?: number;
  channels?: DeviceChannelBrief[];
  monitorCount?: number;
  activeAlarmCount?: number;
  monitors?: AssetMonitorItem[];
}

/**
 * 按大类与关键字检索资产
 *
 * @param keyword 关键字（主机: 名称/IP；设备: 名称/IP/序列号），空表示全部
 * @param assetType 资产大类过滤，不传则两类都返回
 */
export const searchAssets = (keyword?: string, assetType?: AssetType) =>
  http()
    .get(`${B}/asset/search`)
    .query({ keyword, assetType })
    .timeout(15_000)
    .then(r => unwrap<AssetBrief[]>(r));

/** 主机资产聚合详情 */
export const getHostAssetDetail = (hostId: number | string) =>
  http()
    .get(`${B}/asset/host/${hostId}`)
    .timeout(15_000)
    .then(r => unwrap<HostAssetDetail>(r));

/** 设备资产聚合详情（设备不存在返回空数据） */
export const getDeviceAssetDetail = (deviceId: string) =>
  http()
    .get(`${B}/asset/device/${deviceId}`)
    .timeout(15_000)
    .then(r => unwrap<DeviceAssetDetail>(r));

// ===== Agent 在线状态（心跳上下文快照）=====
export const getAgentStatus = () =>
  http().get(`${B}/agent/status`).then(r => unwrap<{ monitorId: number; lastHeartbeat: string; online: boolean }[]>(r));

// ===== 采集任务 MsMonitorTask =====
export const getTasks = (monitorId?: number) =>
  http().get(`${B}/task${monitorId ? `?monitorId=${monitorId}` : ''}`).then(r => unwrap<any[]>(r));
export const getTask = (id: number) => http().get(`${B}/task/${id}`).then(r => unwrap<any>(r));
export const saveTask = (id: number, d: any) => id != null
  ? http().put(`${B}/task/${id}`).data(d).then(r => unwrap<any>(r))
  : http().post(`${B}/task`).data(d).then(r => unwrap<any>(r));
export const delTask = (id: number) => http().delete(`${B}/task/${id}`).then(r => unwrap<any>(r));

// ===== 解析规则 MsMonitorMetricConfig =====
export const getMetricConfigs = (taskId: number) =>
  http().get(`${B}/metric-config?taskId=${taskId}`).then(r => unwrap<any[]>(r));
export const saveMetricConfig = (id: number, d: any) => id != null
  ? http().put(`${B}/metric-config/${id}`).data(d).then(r => unwrap<any>(r))
  : http().post(`${B}/metric-config`).data(d).then(r => unwrap<any>(r));
export const delMetricConfig = (id: number) => http().delete(`${B}/metric-config/${id}`).then(r => unwrap<any>(r));

// ===== 网关 MsMonitorGateway =====
export const getGateways = (monitorId: number) =>
  http().get(`${B}/gateway?monitorId=${monitorId}`).then(r => unwrap<any[]>(r));
export const saveGateway = (d: any) =>
  http().post(`${B}/gateway`).data(d).then(r => unwrap<any>(r));
export const delGateway = (id: number) => http().delete(`${B}/gateway/${id}`).then(r => unwrap<any>(r));

// ===== 全局配置 MsMonitorConfig =====
export const getAllConfig = () =>
  http().get(`${B}/config`).then(r => unwrap<Record<string, string>>(r));
export const saveConfig = (d: any) =>
  http().post(`${B}/config/batch`).data(d).then(r => unwrap<any>(r));

// ===== Redis 操作 (基于 taskId) =====
export const scanRedisKeys = (taskId: number, pattern: string) =>
  http().get(`${B}/operation/redis/${taskId}/keys?pattern=${pattern}`).then(r => unwrap<{ keys: string[], nextCursor?: string }>(r));
export const getRedisValue = (taskId: number, key: string) =>
  http().get(`${B}/operation/redis/${taskId}/kv/${key}`).then(r => unwrap<{ key: string; value: string; type: string; ttl: number }>(r));
export const setRedisValue = (taskId: number, key: string, value: string, ttl?: number) => {
  const url = `${B}/operation/redis/${taskId}/kv/${key}${ttl ? `?ttl=${ttl}` : ''}`;
  return http().put(url).data(value).then(r => unwrap<boolean>(r));
};
export const delRedisKeys = (taskId: number, keys: string[]) =>
  http().delete(`${B}/operation/redis/${taskId}/keys`).data(keys).then(r => unwrap<number>(r));
export const expireRedisKey = (taskId: number, key: string, ttl: number) =>
  http().post(`${B}/operation/redis/${taskId}/expire/${key}?ttlSeconds=${ttl}`).then(r => unwrap<boolean>(r));

// 缓存前缀汇总（按冒号前缀分组统计 key 数量）
export const getCacheSummary = (taskId: number, prefix = '*') =>
  http().get(`${B}/operation/redis/${taskId}/cache-summary?prefix=${encodeURIComponent(prefix)}`)
    .then(r => unwrap<{ prefix: string; count: number }[]>(r));

// Redis key 详细信息（类型、TTL、大小、值）
export const getRedisKeyDetail = (taskId: number, key: string) =>
  http().get(`${B}/operation/redis/${taskId}/kv/${encodeURIComponent(key)}/detail`)
    .then(r => unwrap<{ key: string; value: string; ttl: number; type: string; size: number }>(r));

// ===== 指标查询 =====
// CPU
export const getLatestCpu = (monitorId: number) =>
  http().get(`${B}/metric/cpu/${monitorId}`).then(r => unwrap<any>(r));
export const getCpuHistory = (monitorId: number, hours: number = 1) =>
  http().get(`${B}/metric/cpu/history/${monitorId}?hours=${hours}`).then(r => unwrap<any[]>(r));
// Memory
export const getLatestMemory = (monitorId: number) =>
  http().get(`${B}/metric/memory/${monitorId}`).then(r => unwrap<any>(r));
export const getMemoryHistory = (monitorId: number, hours: number = 1) =>
  http().get(`${B}/metric/memory/history/${monitorId}?hours=${hours}`).then(r => unwrap<any[]>(r));
// Disk
export const getLatestDisk = (monitorId: number) =>
  http().get(`${B}/metric/disk/${monitorId}`).then(r => unwrap<any[]>(r));
// Network
export const getLatestNetwork = (monitorId: number) =>
  http().get(`${B}/metric/network/${monitorId}`).then(r => unwrap<any>(r));
export const getNetworkHistory = (monitorId: number, hours: number = 1) =>
  http().get(`${B}/metric/network/history/${monitorId}?hours=${hours}`).then(r => unwrap<any[]>(r));
// JVM
export const getLatestJvm = (monitorId: number) =>
  http().get(`${B}/metric/jvm/${monitorId}`).then(r => unwrap<any>(r));
export const getJvmHistory = (monitorId: number, hours: number = 1) =>
  http().get(`${B}/metric/jvm/history/${monitorId}?hours=${hours}`).then(r => unwrap<any[]>(r));
// Redis
export const getLatestRedisMetric = (monitorId: number) =>
  http().get(`${B}/metric/redis/${monitorId}`).then(r => unwrap<any>(r));
export const getRedisMetricHistory = (monitorId: number, hours: number = 1) =>
  http().get(`${B}/metric/redis/history/${monitorId}?hours=${hours}`).then(r => unwrap<any[]>(r));

/**
 * 从 Redis 指标历史中提取每个指标名的最新值快照
 *
 * 后端 getLatestRedisMetric 仅返回单行；此工具按历史分组取每组最新一条，
 * 得到全量指标快照（14 个 redis_* 指标），供仪表盘展示。
 */
export const getRedisSnapshot = async (monitorId: number): Promise<Record<string, number>> => {
  const rows = await getRedisMetricHistory(monitorId, 1);
  const snapshot: Record<string, number> = {};
  for (const row of rows ?? []) {
    const key = (row as any).msMonitorRedisMetricMetricName || (row as any).redisMetricName
      || (row as any).metricName;
    const value = (row as any).msMonitorRedisMetricMetricValue ?? (row as any).metricValue;
    if (!key || value == null) continue;
    snapshot[key] = Number(value);
  }
  return snapshot;
};

// ===== 任务启停（后端 PUT /task/{id}/enabled）=====
export const setTaskEnabled = (id: number, enabled: boolean) =>
  http().put(`${B}/task/${id}/enabled?enabled=${enabled}`).then(r => unwrap<boolean>(r));

/**
 * 导出指标历史数据 CSV
 * @param monitorId 监控 ID（可选，为空则导出所有）
 * @param metricName 指标名（可选，为空导出所有）
 * @param hours 过去 N 小时
 */
export const exportMetricHistory = (monitorId?: number, metricName?: string, hours = 24) => {
  const id = monitorId != null ? `/${monitorId}` : '';
  return http().get(`${B}/metric/export${id}?metricName=${metricName ?? ''}&hours=${hours}`).responseType('blob').then(r => r.data);
};

/**
 * 导出指标历史数据 CSV (无 monitorId 版本，查询所有)
 */
export const exportAllMetricHistory = (metricName?: string, hours = 24) =>
  http().get(`${B}/metric/export?metricName=${metricName ?? ''}&hours=${hours}`).responseType('blob').then(r => r.data);

// ===== 指标时序曲线（InfluxDB，未启用时接口不存在需降级）=====
export type SeriesPoint = [number, number];
export const getMetricSeries = (
  target: string,
  monitorId: number,
  hours = 1,
  window = '1m',
): Promise<SeriesPoint[]> =>
  http()
    .get(`${B}/metric/series?target=${target}&monitorId=${monitorId}&hours=${hours}&window=${window}`)
    .timeout(30000)
    .then(r => unwrapResultSeries(r))
    .catch(() => []);

/** series 接口解包：404/错误时静默返回空数组（前端降级到历史接口） */
const unwrapResultSeries = (res: any): SeriesPoint[] => {
  try {
    const data = res?.data;
    if (data && (data.code === '00000' || data.code === '200')) {
      return (data.data ?? []) as SeriesPoint[];
    }
  } catch { /* 忽略解析失败 */ }
  return [];
};

// ===== 主机内置指标历史（不依赖监控项，供监控详情近1h基础数据/图表历史）=====
/** [时间戳ms, CPU%, 内存%, 磁盘%, 磁盘读KB/s, 磁盘写KB/s]，缺失值为 null */
export type HostMetricPoint = [
  number,
  number | null,
  number | null,
  number | null,
  number | null,
  number | null,
];
/** 软件实例（进程识别结果，同软件支持多实例） */
export interface SoftwareInstance {
  type: string;
  displayName: string;
  pid: number;
  cpu: number;
  memMb: number;
  uptimeSec: number;
  cmd: string;
  port?: number;
}
export const getHostMetricHistory = (hostId: number, hours = 1, options?: { throwOnError?: boolean }): Promise<HostMetricPoint[]> =>
  http()
    .get(`${B}/host/${hostId}/metric-history?hours=${hours}`)
    .timeout(30000)
    .then(r => {
      const d = r?.data;
      if (d && (d.code === '00000' || d.code === '200')) {
        return (d.data ?? []) as HostMetricPoint[];
      }
      if (options?.throwOnError) throw new Error(d?.msg || '历史采样读取失败');
      return [];
    })
    .catch(error => {
      if (options?.throwOnError) throw error;
      return [];
    });

// ===== 告警策略 / 规则 / 事件 =====
export const getAlarmPolicies = () => http().get(`${B}/alarm/policy`).then(r => unwrap<any[]>(r));
export const saveAlarmPolicy = (id: number | null, d: any) => id != null
  ? http().put(`${B}/alarm/policy/${id}`).data(d).then(r => unwrap<any>(r))
  : http().post(`${B}/alarm/policy`).data(d).then(r => unwrap<any>(r));
export const delAlarmPolicy = (id: number) => http().delete(`${B}/alarm/policy/${id}`).then(r => unwrap<boolean>(r));
export const getAlarmRules = (policyId?: number) =>
  http().get(`${B}/alarm/rule${policyId ? `?policyId=${policyId}` : ''}`).then(r => unwrap<any[]>(r));
export const saveAlarmRule = (id: number | null, d: any) => id != null
  ? http().put(`${B}/alarm/rule/${id}`).data(d).then(r => unwrap<any>(r))
  : http().post(`${B}/alarm/rule`).data(d).then(r => unwrap<any>(r));
export const delAlarmRule = (id: number) => http().delete(`${B}/alarm/rule/${id}`).then(r => unwrap<boolean>(r));
export const getAlarmEvents = (status?: string) =>
  http().get(`${B}/alarm/event${status ? `?status=${status}` : ''}`).then(r => unwrap<any[]>(r));
export const handleAlarmEvent = (id: number, remark: string, falseAlarm: boolean) =>
  http().post(`${B}/alarm/event/${id}/handle?remark=${encodeURIComponent(remark)}&falseAlarm=${falseAlarm}`)
    .then(r => unwrap<boolean>(r));

/**
 * 订阅告警事件实时流（SSE）。
 *
 * <p>与 socket.io 通道并存：socket 链路要经过消息队列与 socket 组件，任一未装配
 * 就会静默丢消息；本通道由 Servlet 容器直连长连接，是告警页的首选。
 * 事件：{@code ready} 建连就绪、{@code alarm} 告警新建 / 已处理 / 误报。
 * 历史事件仍需 {@link getAlarmEvents} 拉取，本接口只推增量。</p>
 *
 * @param handlers 事件回调
 * @param handlers.onAlarm   收到一条告警事件
 * @param handlers.onOpen    连接建立（等待 ready 帧期间也会先触发）
 * @param handlers.onError   连接出错
 * @param handlers.onClose   连接关闭
 * @returns SSE 客户端实例，调用 close() 断开
 */
export const subscribeAlarmStream = (handlers: {
  onAlarm?: (payload: Record<string, unknown>) => void;
  onOpen?: () => void;
  onError?: (e: Error) => void;
  onClose?: () => void;
}) =>
  http().get(`${B}/alarm/stream`).sse<Record<string, unknown> | string>({
    // 与 socket 的 x-oauth-token 约定一致；createSseClient 内部已处理，这里只保留默认鉴权
    reconnect: true,
    maxReconnectAttempts: 5,
    onOpen: () => handlers.onOpen?.(),
    onError: (e) => handlers.onError?.(e as Error),
    onClose: () => handlers.onClose?.(),
    onMessage: (e) => {
      // ready 帧只表示通道就绪，不是告警数据
      if (e.event === "alarm" && e.data && typeof e.data === "object") {
        handlers.onAlarm?.(e.data as Record<string, unknown>);
      }
    },
  });

// ===== 全局概览 =====
export const getOverview = () =>
  http().get(`${B}/dashboard/overview`).then(r => unwrap<{ total: number; enabled: number; disabled: number; serverCount: number; redisCount: number; dbCount: number }>(r));

// ===== 手动触发采集 =====
export const triggerCollect = (taskId: number) =>
  http().post(`${B}/task/${taskId}/trigger`).then(r => unwrap<boolean>(r));

// ===== 告警统计 =====
export const getAlarmSummary = () =>
  http().get(`${B}/alarm/stats/summary`).then(r => unwrap<{ todayTotal: number; unprocessed: number; processed: number; falseAlarm: number; levelDistribution: Record<string, number> }>(r));
export const getAlarmTrend = (hours = 24, interval = '1h') =>
  http().get(`${B}/alarm/stats/trend?hours=${hours}&interval=${interval}`).then(r => unwrap<{ time: string; count: number }[]>(r));

// ===== Agent 管理 =====
export const getAgentList = () =>
  http().get(`${B}/agent/list`).then(r => unwrap<{ monitorId: number; monitorName: string; monitorHost: string; monitorAgentKey: string; online: boolean; lastHeartbeat: string }[]>(r));
export const getAgentConfig = (monitorId: number) =>
  http().get(`${B}/agent/config/${monitorId}`).then(r => unwrap<{ collectIntervalMs: number; tasks: { taskName: string; taskType: string; taskCron: string }[] }>(r));

// ===== TShark 网络抓包 =====
/**
 * tshark 运行时状态。
 *
 * <p>对应 {@code GET /tshark/status} 与安装进度 SSE 的载荷：比布尔型的
 * {@code /tshark/check} 多回答三件事 —— 卡在哪一步、能不能实时抓包、不能时为什么。</p>
 */
export interface TsharkRuntimeStatus {
  /** CHECKING / MISSING / DOWNLOADING / EXTRACTING / READY / FAILED */
  state: 'CHECKING' | 'MISSING' | 'DOWNLOADING' | 'EXTRACTING' | 'READY' | 'FAILED'
  /** 进度百分比 0-100 */
  progress: number
  /** 面向运维的一句话说明 */
  message: string
  /** 可执行且版本探测通过：能解析 / 导入 pcap */
  ready: boolean
  /** 存在可用抓包接口：能实时抓包（缺 Npcap 时为 false） */
  captureReady: boolean
  /** 实际使用的可执行文件 */
  binPath: string
  /** 版本首行 */
  version: string
  /** 来源：env / property / installed / system / path */
  source: string
  /** 状态更新时间（epoch 毫秒） */
  updatedAt: number
}
export const checkTshark = () => http().get(`${B}/tshark/check`).then(r => unwrap<boolean>(r));
/**
 * tshark 运行时状态。
 *
 * <p>比 {@link checkTshark} 多带安装进度与「能否实时抓包」，页面据此决定是显示进度条、
 * 提示装抓包驱动，还是直接放行。</p>
 */
export const getTsharkStatus = () => http().get(`${B}/tshark/status`).then(r => unwrap<TsharkRuntimeStatus>(r));
/** 触发服务端异步补齐 tshark（幂等，失败可重试） */
export const installTshark = () => http().post(`${B}/tshark/install`).then(r => unwrap<TsharkRuntimeStatus>(r));
/**
 * 安装进度推送（SSE）。
 *
 * <p>事件名 {@code progress}，载荷同 {@link getTsharkStatus}；建连即回一帧当前状态，
 * 所以中途打开页面也能看到真实进度。</p>
 */
export const openTsharkInstallStream = (options: Record<string, any> = {}) =>
  http().get(`${B}/tshark/install/stream`).sse<any>({ reconnect: true, ...options });
export const getTsharkInterfaces = () => http().get(`${B}/tshark/interfaces`).then(r => unwrap<string[]>(r));
export const startTsharkCapture = (d: any) =>
  http().post(`${B}/tshark/capture`).data(d).then(r => unwrap<any>(r));
export const stopTsharkCapture = (id: number) =>
  http().post(`${B}/tshark/capture/${id}/stop`).then(r => unwrap<any>(r));
export const delTsharkSession = (id: number) =>
  http().delete(`${B}/tshark/sessions/${id}`).then(r => unwrap<any>(r));
/**
 * 抓包会话分页列表。
 *
 * @param source 来源过滤（live=实时抓包 / import=导入 pcap）；不传则不过滤
 */
export const getTsharkSessions = (page = 1, size = 10, source = '') =>
  http().get(`${B}/tshark/sessions?page=${page}&size=${size}${source ? `&source=${encodeURIComponent(source)}` : ''}`).then(r => unwrap<any>(r));

/**
 * 导入 pcap 文件（PCAP 分析）。
 *
 * <p>走 multipart 而不是 JSON：pcap 动辄几十上百 MB，base64 进 JSON 要平白胖三分之一，
 * 后端还得再解码一次。交给 FormData + axios 自动带 boundary —— 手写 Content-Type
 * 反而会漏掉 boundary，后端直接解析不出文件。</p>
 *
 * <p>返回的是「刚落库的会话」：解析在后台跑，包数会陆续增长，前端靠会话推送看进度。</p>
 */
export const importTsharkPcap = (file: File, name = '') => {
  const form = new FormData();
  form.append('file', file, file.name);
  if (name) form.append('name', name);
  return http().post(`${B}/tshark/pcap/import`).data(form).then(r => unwrap<any>(r));
};

/**
 * 给某个会话上传 TLS keylog，并让后端立刻重跑协议还原。
 *
 * <p>只影响这一个会话：不同 pcap 可能来自不同环境，密钥文件不能混用。
 * 返回 `{entries, labels, restored, keylog}`，页面据此告诉用户
 * 「这份 keylog 覆盖了几条会话密钥、重解出了几条报文」。</p>
 */
export const uploadTsharkTlsKeylog = (sessionId: number, file: File) => {
  const form = new FormData();
  form.append('file', file, file.name);
  return http().post(`${B}/tshark/sessions/${sessionId}/tls-keylog`).data(form).then(r => unwrap<any>(r));
};
export const getTsharkPackets = (sessionId: number, page = 1, size = 20, keyword = '',
  startTime = '', endTime = '') =>
  http().get(`${B}/tshark/sessions/${sessionId}/packets?page=${page}&size=${size}` +
    (keyword ? `&keyword=${encodeURIComponent(keyword)}` : '') +
    (startTime ? `&startTime=${encodeURIComponent(startTime)}` : '') +
    (endTime ? `&endTime=${encodeURIComponent(endTime)}` : '')).then(r => unwrap<any>(r));
/** 原始 pcap 下载地址：页面上的摘要只是 tshark 的解析结果，要深挖得拿原件去 Wireshark 打开 */
export const tsharkPcapUrl = (sessionId: number) => `${B}/tshark/sessions/${sessionId}/pcap`;
/**
 * 暂停抓包会话的实时推送。
 *
 * <p>`POST /tshark/capture/{id}/pause`：抓包进程、pcap 写盘与报文入库全不受影响，
 * 只是不往下游推了；与 `resumeTsharkCapture` 配对，恢复后从断点继续推。</p>
 */
export const pauseTsharkCapture = (id: number) =>
  http().post(`${B}/tshark/capture/${id}/pause`).then(r => unwrap<any>(r));
/** 恢复抓包会话的实时推送（与 pauseTsharkCapture 配对） */
export const resumeTsharkCapture = (id: number) =>
  http().post(`${B}/tshark/capture/${id}/resume`).then(r => unwrap<any>(r));
/**
 * 按显示过滤导出 pcap 子集。
 *
 * <p>`GET /tshark/sessions/{id}/packets/export?displayFilter=...`：后端用
 * `tshark -r <pcap> -w <out> -Y <filter>` 把过滤后的报文再写回 pcap，
 * 前端以下载文件的方式拿回去。</p>
 *
 * <p>返回 blob 形 data，直接 `new Blob` + `URL.createObjectURL` 下载。</p>
 */
export const exportTsharkPcap = (sessionId: number, displayFilter = '') =>
  http().get(`${B}/tshark/sessions/${sessionId}/packets/export` +
    (displayFilter ? `?displayFilter=${encodeURIComponent(displayFilter)}` : ''))
  .then(r => r.data as Blob);
/**
 * Follow TCP Stream：按报文所在连接还原双向载荷帧。
 *
 * <p>`GET /tshark/sessions/{id}/packets/{packetId}/stream`，返回按时间排好的
 * 载荷帧（hex + 文字），与 `TsharkHandshake` 的生命周期配合：一个看握手，
 * 一个看数据。</p>
 */
export const followTsharkTcpStream = (sessionId: number, packetId: number) =>
  http().get(`${B}/tshark/sessions/${sessionId}/packets/${packetId}/stream`).then(r => unwrap<any>(r));
/**
 * 立即清理过期与超空间的抓包数据。
 *
 * <p>`GET /tshark/sessions/retention/cleanup`：与 `TsharkRetentionCleanupScheduler`
 * 同一条规则（过期天数 / 目录空间），手动触发看结果（删了多少条会话）。</p>
 *
 * @returns 删除的会话数
 */
export const cleanupTsharkRetention = () =>
  http().get(`${B}/tshark/sessions/retention/cleanup`).then(r => unwrap<any>(r));
/**
 * 报文详情（含协议还原 / 原始数据两大字段）。
 *
 * <p>报文改存 SQLite 后按会话分库，路由也改为会话级
 * `/tshark/sessions/{sessionId}/packets/{id}`。列表接口已把大字段排除
 * （每页几十条的列表不背几十 KB 的十六进制串），只有打开详情才按需取。</p>
 */
export const getTsharkPacketDetail = (sessionId: number, id: number) =>
  http().get(`${B}/tshark/sessions/${sessionId}/packets/${id}`).then(r => unwrap<any>(r));

/**
 * 取某报文所属的 HTTP 事务（请求帧 + 响应帧）。
 *
 * <p>报文详情是「一帧一份数据」，而一帧只有一个方向：点请求帧看不到响应，
 * 点中间的 ACK 帧两边都看不到。后端按 `tcp.stream` 配对、合并重复落点、
 * 取正文更完整的一份，前端右栏据此把「请求头 · 请求体 · 响应头 · 响应体」
 * 一次显示全。</p>
 */
export const getTsharkHttpTransaction = (sessionId: number, packetId: number) =>
  http().get(`${B}/tshark/sessions/${sessionId}/packets/${packetId}/http-transaction`)
    .then(r => unwrap<any>(r));

/**
 * 某报文所属 TCP 流的握手 / 关闭生命周期。
 *
 * <p>Controller 返回实体被全局响应包装成 `{code,data,msg}` 信封（后端返回
 * `ResponseEntity<TsharkHandshakeVO>` 时同样被包），所以要像其它 tshark 接口一样
 * unwrap 取业务 data —— 曾因直接取 r.data 拿到整个信封，弹层 steps 永远为空，
 * 表现为「这条流还没有可展示的报文」。</p>
 *
 * <p>404 表示协议不跑在 TCP 上（UDP / ICMP / ARP）：http 层对非 2xx 先行 reject，
 * 这里不会执行 unwrap，调用方按「不支持」提示。</p>
 *
 * <p>报文改存 SQLite 后按会话分库，路由为会话级
 * `/tshark/sessions/{sessionId}/packets/{packetId}/handshake`。</p>
 */
export const getTsharkHandshake = (sessionId: number, packetId: number) =>
  http().get(`${B}/tshark/sessions/${sessionId}/packets/${packetId}/handshake`).then(r => unwrap<any>(r));

/**
 * 抓包会话的报文实时流（SSE）。
 *
 * <p>按会话分组推送：`packet` 新报文 / `session` 会话状态 / `ready` 建连确认。
 * 走 SSE 而不是 socket.io 是全量广播 —— 抓包可能同时开几个会话，服务端只推
 * 当前在看的那个，前端不必自己按 dataId 过滤。</p>
 */
export const openTsharkPacketStream = (sessionId: number, options: Record<string, any> = {}) =>
  http().get(`${B}/tshark/sessions/${sessionId}/packets/stream`).sse<any>({ reconnect: true, ...options });
export const getTsharkProtocolStats = (sessionId: number, displayFilter = '') =>
  http().get(`${B}/tshark/sessions/${sessionId}/stats/protocol` +
    (displayFilter ? `?displayFilter=${encodeURIComponent(displayFilter)}` : '')).then(r => unwrap<any[]>(r));

/**
 * 可还原协议清单（能力矩阵）。
 *
 * <p>能还原什么由后端 SPI 决定：新增一个 `ProtocolRestorer` 就会出现在这里，
 * 页面不写死协议表，避免「代码支持了、页面还说没有」。`level` 是展示口径：
 * FULL 正文可读 / STRUCTURE 结构可读（载荷加密）/ CONNECTION 仅连接识别。</p>
 */
export const getTsharkRestoreCapabilities = () =>
  http().get(`${B}/tshark/restore/capabilities`)
    .then(r => unwrap<Array<{ protocol: string, priority: number, level: string }>>(r));

/**
 * TLS keylog 状态。
 *
 * <p>配了 `plugin.monitor.tshark.tls-keylog-file` 且文件可读时，解析会带
 * `-o tls.keylog_file:<path>`，TLS 里的 HTTP/2、MSRP、SMPP 才能解出来。
 * 页面据此说明「为什么抓到了却只有握手」。</p>
 */
export const getTsharkTlsKeylog = () =>
  http().get(`${B}/tshark/tls/keylog`)
    .then(r => unwrap<{ configured: boolean, enabled: boolean, path: string }>(r));
export const getTsharkTopFlows = (sessionId: number, limit = 10, displayFilter = '') =>
  http().get(`${B}/tshark/sessions/${sessionId}/stats/top?limit=${limit}` +
    (displayFilter ? `&displayFilter=${encodeURIComponent(displayFilter)}` : '')).then(r => unwrap<any[]>(r));
export const getTsharkTimeline = (sessionId: number, bucketSeconds = 10, displayFilter = '') =>
  http().get(`${B}/tshark/sessions/${sessionId}/stats/timeline?bucketSeconds=${bucketSeconds}` +
    (displayFilter ? `&displayFilter=${encodeURIComponent(displayFilter)}` : '')).then(r => unwrap<any[]>(r));
export const getTsharkAnomalies = (sessionId: number, displayFilter = '') =>
  http().get(`${B}/tshark/sessions/${sessionId}/stats/anomalies` +
    (displayFilter ? `?displayFilter=${encodeURIComponent(displayFilter)}` : '')).then(r => unwrap<any[]>(r));

// ===== 服务管理（协议服务器节点 Server + ServerFilter）=====
// 实现见 serviceManage.ts，统一从本文件转出。
export * from './serviceManage';

// ===== AI 智能分析 =====
// 实现见 aiAnalyze.ts，统一从本文件转出。
export * from './aiAnalyze';

// ===== 在线节点（report 客户端注册上来的节点）=====
// 实现见 monitorNodesApi.ts，统一从本文件转出。
export * from './monitorNodesApi';

// ===== 数据库备份中心 =====
// 端点前缀 /ms/monitor/database-backup，契约见 DatabaseBackupController。
// 进度走 SSE（/stream，事件名 progress）；恢复与删除是危险操作，后端要求显式确认/白名单。

/** 备份配置视图（连接密码不外泄，jdbcUrl 已脱敏） */
export interface BackupConfig {
  /** 备份中心是否启用（plugin.monitor.database-backup.enabled） */
  enabled?: boolean;
  /** 备份根目录（绝对路径） */
  backupDir?: string;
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
}

/**
 * 备份/恢复进度事件载荷（扁平 JSON）。
 *
 * <p>触发即发 phase=SUBMITTED；备份走 START/TABLE/SUCCESS/FAILURE，
 * 恢复走 START/PROGRESS/SUCCESS/FAILURE。终态帧追加 success 与结果字段。
 * 每帧都带 running。</p>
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
  /** 1=成功 0=失败 */
  success?: number;
  /** 备份目录（绝对路径，指向日期目录） */
  backupPath?: string;
  /** manifest.json 路径 */
  manifestPath?: string;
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
}

/** 恢复参数（confirm 必须显式 true，否则后端拒绝） */
export interface BackupRestoreParams {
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
  [key: string]: unknown;
}

/** 预检参数 */
export interface BackupPreflightParams {
  /** 待预检的 .sql 脚本或 .zip 归档路径 */
  scriptFile: string;
  /** true=试运行（事务内执行后回滚）；false=只读预检 */
  dryRun?: boolean;
  /** 是否校验 SHA-256 清单 */
  verifyChecksum?: boolean;
  [key: string]: unknown;
}

/** 产物校验结果（按清单核对字节数与 SHA-256） */
export interface BackupVerifyResult {
  success: boolean;
  filesChecked: number;
  errors?: string[];
  warnings?: string[];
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
}

export const getBackupConfig = () =>
  http().get(`${B}/database-backup/config`).then(r => unwrap<BackupConfig>(r));
export const getBackupStatus = () =>
  http().get(`${B}/database-backup/status`).then(r => unwrap<BackupStatus>(r));
export const getBackupHistory = (limit = 50) =>
  http().get(`${B}/database-backup/history?limit=${limit}`).then(r => unwrap<BackupHistoryRow[]>(r));
export const runBackup = () =>
  http().post(`${B}/database-backup/run`).then(r => unwrap<boolean>(r));
export const restoreBackup = (d: BackupRestoreParams) =>
  http().post(`${B}/database-backup/restore`).data(d).then(r => unwrap<boolean>(r));
export const preflightRestore = (d: BackupPreflightParams) =>
  http().post(`${B}/database-backup/preflight`).data(d).then(r => unwrap<BackupPreflightResult>(r));
export const verifyBackup = (target: string) =>
  http().post(`${B}/database-backup/verify?target=${encodeURIComponent(target)}`)
    .then(r => unwrap<BackupVerifyResult>(r));
export const deleteBackupFiles = (target: string) =>
  http().delete(`${B}/database-backup/files?target=${encodeURIComponent(target)}`)
    .then(r => unwrap<number>(r));

/**
 * 订阅备份/恢复进度实时流（SSE）。
 *
 * <p>与告警流同一套封装：建连立即回 {@code ready} 帧；进度帧事件名为
 * {@code progress}，备份与恢复共用（用 type 字段区分）。终态帧
 * phase=SUCCESS/FAILURE，收到后应刷新历史与状态。</p>
 *
 * @param handlers 事件回调
 * @returns SSE 客户端实例，调用 close() 断开
 */
export const subscribeBackupStream = (handlers: {
  onProgress?: (payload: BackupProgressEvent) => void;
  onOpen?: () => void;
  onError?: (e: Error) => void;
  onClose?: () => void;
}) =>
  http().get(`${B}/database-backup/stream`).sse<BackupProgressEvent | string>({
    reconnect: true,
    maxReconnectAttempts: 5,
    onOpen: () => handlers.onOpen?.(),
    onError: (e) => handlers.onError?.(e as Error),
    onClose: () => handlers.onClose?.(),
    onMessage: (e) => {
      // ready 帧只表示通道就绪；进度帧事件名为 progress
      if (e.event === "progress" && e.data && typeof e.data === "object") {
        handlers.onProgress?.(e.data as BackupProgressEvent);
      }
    },
  });
