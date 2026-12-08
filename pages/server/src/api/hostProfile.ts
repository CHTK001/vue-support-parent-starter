/**
 * 主机画像 / 主机网卡 API（数据全部来自目标机 Agent）。
 *
 * <p>与 {@link ./hostRuntime} 同属「主机资产」能力：画像分区（进程/服务/磁盘/网络/环境）
 * 与网卡配置都由目标机 Agent 采集或下发，故与主机台账、远控一起住在 @pages/server。</p>
 *
 * @author CH
 * @since 4.0.0.44
 */
import { http, unwrapResult } from "@repo/utils";

const unwrap = <T>(res: any): T => unwrapResult<T>(res);

/* ==================== 主机画像（数据全部来自目标机 Agent） ==================== */

/** 画像概览负载 */
export interface HostProfile {
  info: Record<string, any>;
  metrics: Record<string, any>;
  host: Record<string, any>;
  port: number;
  osMismatch?: string | null;
  collectedAt?: string;
}

/**
 * 拉取主机画像概览
 * @param hostId 主机 id
 * @param opts.live    是否实时采集：默认 false 只读台账快照（进入画像不触发采集）；true 经通道实时拉取
 * @param opts.persist 实时采集时是否回写主机台账，默认 true（仅 live=true 生效）
 */
export const fetchHostProfile = (
  hostId: number,
  opts: { live?: boolean; persist?: boolean } = {}
) =>
  http().get(`/ms/server/host/profile/${hostId}`)
    .query({ live: opts.live ?? false, persist: opts.persist ?? true })
    // 高延迟/不稳定链路（如 Tailscale 远程）整段画像较慢，放宽到 90s 避免误报失败
    .timeout(90_000)
    .then(r => unwrap<HostProfile>(r));

/**
 * 拉取主机画像某个分区
 * @param hostId 主机 id
 * @param section ports/processes/services/disks/network/env
 * @param page 页码（进程/服务）
 * @param size 每页条数（进程/服务）
 * @param keyword 关键字（进程/服务，匹配 PID/名称/用户/命令行，跨页命中）
 */
export const fetchHostProfileSection = (hostId: number, section: string, page?: number, size?: number, keyword?: string) =>
  http().get(`/ms/server/host/profile/${hostId}/${section}`).query({ page, size, keyword })
    // 慢链路分区采集放宽到 60s
    .timeout(60_000)
    .then(r => unwrap<any>(r));

/** 从 fetchHostProfileSection 响应中提取行数组（兼容 SectionPage 和裸数组） */
export function sectionRows(res: any): any[] {
  if (Array.isArray(res)) return res;
  if (res && Array.isArray(res.rows)) return res.rows;
  return [];
}

/* ==================== 底部状态条：资源摘要 ==================== */

/** 主机资源摘要（句柄 / inode） */
export interface HostResourceSummary {
  handleCount: number;
  threadCount: number;
  processCount: number;
  inodeUsed: number;
  inodeTotal: number;
  inodePercent: number;
  inodeMount: string;
  collectedAt: string;
}

/**
 * 拉取主机资源摘要（句柄数 / inode 使用率）
 *
 * <p>仅用于联调或一次性快照；页面实时刷新走主机资产全局 SSE 订阅，
 * 见 {@link subscribeHostSummary} 与 {@code services/realtime.ts}。</p>
 *
 * @param hostId 主机 id
 */
export const fetchHostResourceSummary = (hostId: number) =>
  http().get(`/ms/server/host/profile/${hostId}/summary`)
    .timeout(30_000)
    .then(r => unwrap<HostResourceSummary>(r));

/**
 * 订阅主机资源摘要推送（服务端立即采一次，之后每 30 秒推送 host-summary 事件）
 *
 * <p>推送经主机资产全局 SSE 长连接
 * {@code /ms/server/host/assets/stream?clientId=...} 下发。</p>
 *
 * @param hostId   主机 id
 * @param clientId 全局 SSE 连接标识
 */
export const subscribeHostSummary = (hostId: number, clientId: string) =>
  http().post(`/ms/server/host/profile/${hostId}/summary/subscribe`)
    .query({ clientId })
    .timeout(15_000)
    .then(r => unwrap<void>(r));

/**
 * 取消主机资源摘要推送
 *
 * @param clientId 全局 SSE 连接标识
 */
export const unsubscribeHostSummary = (clientId: string) =>
  http().delete("/ms/server/host/profile/summary/subscribe")
    .query({ clientId })
    .timeout(15_000)
    .then(r => unwrap<void>(r));

/* ==================== 高亮规则 ==================== */

/** 进程高亮规则 */
export interface HighlightRule {
  id?: number;
  hostId?: number;
  name?: string;
  enabled?: number;
  priority?: number;
  matchField?: string;
  matchOp?: string;
  pattern?: string;
  fgColor?: string;
  bgColor?: string;
  bold?: number;
  hidden?: number;
}

/** 读取某台主机的高亮规则（主机级 + 全局合并，主机级优先） */
export const fetchHighlightRules = (hostId?: number) =>
  http()
    .get("/ms/server/host/highlight-rules")
    .query({ hostId: hostId ?? 0 })
    .timeout(15_000)
    .then(r => unwrap<HighlightRule[]>(r));

/** 读取某一归属下的规则（0=全局，其它=主机级），供编辑界面区分归属 */
export const fetchOwnedHighlightRules = (hostId?: number) =>
  http()
    .get("/ms/server/host/highlight-rules/owned")
    .query({ hostId: hostId ?? 0 })
    .timeout(15_000)
    .then(r => unwrap<HighlightRule[]>(r));

/** 新增一条高亮规则 */
export const createHighlightRule = (rule: HighlightRule) =>
  http()
    .post("/ms/server/host/highlight-rules")
    .data({ ...rule })
    .timeout(15_000)
    .then(r => unwrap<HighlightRule>(r));

/** 更新一条高亮规则 */
export const updateHighlightRule = (id: number, rule: HighlightRule) =>
  http()
    .put(`/ms/server/host/highlight-rules/${id}`)
    .data({ ...rule })
    .timeout(15_000)
    .then(r => unwrap<HighlightRule>(r));

/** 删除一条高亮规则 */
export const deleteHighlightRule = (id: number) =>
  http()
    .delete(`/ms/server/host/highlight-rules/${id}`)
    .timeout(15_000)
    .then(r => unwrap<void>(r));

/** 高亮规则的可选匹配字段（与后端 match_field 取值一致） */
export const HIGHLIGHT_MATCH_FIELDS = [
  { value: "name", label: "进程名" },
  { value: "cmdline", label: "命令行" },
  { value: "user", label: "用户" },
] as const;

/** 高亮规则的可选匹配方式（与后端 match_op 取值一致） */
export const HIGHLIGHT_MATCH_OPS = [
  { value: "contains", label: "包含" },
  { value: "equals", label: "等于" },
  { value: "regex", label: "正则" },
] as const;

/** 高亮规则预设配色（作为快捷入口；用户仍可自定义任意色值） */
export const HIGHLIGHT_COLOR_PRESETS = [
  { label: "系统进程（蓝）", fg: "", bg: "#e8f0fe" },
  { label: "服务进程（绿）", fg: "", bg: "#e6f4ea" },
  { label: "可疑进程（黄）", fg: "", bg: "#fef7e0" },
  { label: "高危进程（红）", fg: "#b3261e", bg: "#fce8e6" },
  { label: "调试进程（紫）", fg: "", bg: "#f3e8fd" },
] as const;

/* ==================== 本机原生能力 ==================== */

/** 本机 System Informer 原生能力快照 */
export interface SysInformerCapability {
  /** 原生库是否可用 */
  available: boolean;
  /** 平台标识：windows / linux / macos */
  platform?: string;
  /** 一次真实调用的输出字节数（证明库真的执行过） */
  snapshotBytes?: number;
  /** 不可用原因；可用时为空串 */
  reason?: string;
}

/**
 * 读取后端宿主进程的原生采集能力。
 *
 * <p>注意这是**后端所在机器**的能力，不是被管主机的：被管主机要支持 Find，
 * 需要该主机上的监控客户端自己带 native sysinformer（由客户端 `/health` 上报）。</p>
 *
 * @returns 能力快照
 */
export const fetchNativeCapability = () =>
  http()
    .get("/ms/server/host/profile/native-capability")
    .timeout(15_000)
    .then(r => unwrap<SysInformerCapability>(r));

/* ==================== 系统配置（热更新） ==================== */
/** 系统配置项 */
export interface SystemConfigItem {
  key: string;
  label: string;
  value: string;
  unit: string;
  scope: string;
  source: string;
  editable: boolean;
  hot: boolean;
  requiresConfirm: boolean;
  tip: string;
  /** 分组（句柄与进程 / 网络与端口 / 内存与文件系统 / 安全与权限 / 诊断） */
  group?: string;
  /** 控件类型：int / bool / enum / text / range */
  type?: string;
  /** 枚举候选，形如 0=关闭;1=开启 */
  options?: string;
}

/** 读取系统配置项 */
export const fetchSystemConfigs = (hostId: number) =>
  http().get(`/ms/server/host/profile/${hostId}/system-configs`)
    .timeout(60_000)
    .then(r => unwrap<SystemConfigItem[]>(r));

/** 修改系统配置（后端写后回读确认） */
export const applySystemConfig = (hostId: number, key: string, value: string) =>
  http().post(`/ms/server/host/profile/${hostId}/system-configs`).data({ key, value })
    .timeout(90_000)
    .then(r => unwrap<string>(r));

/* ==================== 实时推送配置 ==================== */

/** 实时推送分区配置 */
export interface PushSectionConfig {
  /** 分区名：summary / processes / ports / services / disks / network */
  section: string;
  /** 分区展示名 */
  label: string;
  /** 是否启用推送 */
  enabled: boolean;
  /** 推送间隔（秒，可为小数） */
  intervalSeconds: number;
}

/**
 * 把系统配置行里属于 {@code push.<section>.*} 的项归并成分区配置列表。
 *
 * <p>后端不保证行的顺序，且开关与间隔是两个独立行；号码段（summary /
 * processes / …）以后端实际返回为准，不在前端硬编码分区清单。</p>
 *
 * @param rows 系统配置行
 * @returns 按出现顺序排好的分区配置
 */
export function collectPushSections(rows: SystemConfigItem[]): PushSectionConfig[] {
  const map = new Map<string, PushSectionConfig>();
  for (const row of rows) {
    const parts = String(row.key ?? "").split(".");
    if (parts.length !== 3 || parts[0] !== "push") continue;
    const section = parts[1];
    let item = map.get(section);
    if (!item) {
      item = {
        section,
        label: String(row.label ?? section).replace(/实时推送$|推送间隔$/, ""),
        enabled: false,
        intervalSeconds: 30,
      };
      map.set(section, item);
    }
    if (parts[2] === "enabled") {
      item.enabled = String(row.value) === "1";
    } else if (parts[2] === "interval") {
      const parsed = Number(row.value);
      item.intervalSeconds = Number.isFinite(parsed) && parsed > 0 ? parsed : 30;
    }
  }
  return [...map.values()];
}

/* ==================== 已删除但被占用的文件 ==================== */

/** 已删除但仍被进程占用的文件 */
export interface DeletedFileRow {
  pid: number;
  ppid: number;
  process: string;
  user: string;
  fd: number;
  path: string;
  sizeBytes: number;
  sizeText: string;
}

/** 已删除文件采集结果（supported=false 时带原因） */
export interface DeletedFilesResult {
  supported: boolean;
  reason: string;
  rows: DeletedFileRow[];
}

/** 采集已删除但仍被占用的文件 */
export const fetchDeletedFiles = (hostId: number) =>
  http().get(`/ms/server/host/profile/${hostId}/deleted-files`)
    .timeout(120_000)
    .then(r => unwrap<DeletedFilesResult>(r));

/** 释放已删除文件（仅对 deleted 的 fd 截断为 0） */
export const releaseDeletedFile = (hostId: number, pid: number, fd: number) =>
  http().post(`/ms/server/host/profile/${hostId}/deleted-files/release`).data({ pid, fd })
    .timeout(60_000)
    .then(r => unwrap<string>(r));

/* ==================== 挂载盘 ==================== */

/** 挂载行 */
export interface MountRow {
  source: string;
  target: string;
  fsType: string;
  options: string;
  totalBytes: number;
  usedBytes: number;
  availBytes: number;
  usage: number;
  volumeId: string;
}

/** 读取挂载列表 */
export const fetchMounts = (hostId: number) =>
  http().get(`/ms/server/host/profile/${hostId}/mounts`)
    .timeout(90_000)
    .then(r => unwrap<MountRow[]>(r));

/** 挂载设备 / 卷 */
export const mountDevice = (hostId: number, source: string, target: string, fsType: string) =>
  http().post(`/ms/server/host/profile/${hostId}/mounts/mount`).data({ source, target, fsType })
    .timeout(90_000)
    .then(r => unwrap<string>(r));

/** 卸载挂载点 / 盘符 */
export const unmountDevice = (hostId: number, target: string) =>
  http().post(`/ms/server/host/profile/${hostId}/mounts/unmount`).data({ target })
    .timeout(90_000)
    .then(r => unwrap<string>(r));

/* ==================== 主机网卡（/ms/server/host/network） ==================== */

/** 网卡详情（状态/属性） */
export type NetworkAdapterDetail = {
  name: string;
  ifIndex: number;
  description: string;
  status: string;
  macAddress: string;
  linkSpeed: string;
  mtu: number;
  dhcpEnabled: boolean;
  ipv4Addresses: string[];
  ipv6Addresses: string[];
  gateways: string[];
  dnsServers: string[];
};

/** IPv4 配置 */
export type IPv4Config = {
  adapterName?: string;
  ifIndex?: number;
  dhcp?: boolean;
  address?: string;
  prefixLength?: number;
  gateway?: string;
  dnsDhcp?: boolean;
  dnsPreferred?: string;
  dnsAlternate?: string;
};

/** 读取网卡详情 */
export const fetchAdapterDetail = (hostId: number, name: string) =>
  http().get(`/ms/server/host/network/${hostId}/adapter`).query({ name })
    .timeout(30_000)
    .then(r => unwrap<NetworkAdapterDetail>(r));

/** 列出主机全部可见网卡（Windows，名称与系统一致） */
export const fetchAdapters = (hostId: number) =>
  http().get(`/ms/server/host/network/${hostId}/adapters`)
    .timeout(30_000)
    .then(r => unwrap<NetworkAdapterDetail[]>(r));

/** 读取 IPv4 配置 */
export const fetchIPv4Config = (hostId: number, name: string) =>
  http().get(`/ms/server/host/network/${hostId}/ipv4`).query({ name })
    .timeout(30_000)
    .then(r => unwrap<IPv4Config>(r));

/** 下发 IPv4 配置（DHCP / 静态地址、网关、DNS） */
export const saveIPv4Config = (hostId: number, config: IPv4Config) =>
  http().put(`/ms/server/host/network/${hostId}/ipv4`).data(config)
    .timeout(30_000)
    .then(r => unwrap<void>(r));

