/**
 * 主机资产展示纯逻辑：认证后缀、标签/端口解析、远控协议与端口推导、排序。
 *
 * <p>页面只负责响应式状态、接口编排与渲染；这里不依赖 Vue，
 * 语义与拆分前逐字一致。需要页面状态的判定（实时指标、在线态、分组台账、
 * 自定义顺序）改由参数传入，不在模块内偷读全局状态。</p>
 *
 * @author CH
 * @since 4.0.0.42
 */
/** 列表排序方式 */
export type SortMode = "online" | "name" | "address" | "cpu" | "mem" | "manual";

/** 主机台账行（字段与后端出参一一对应；定义在此避免与页面成环） */
export interface Host {
  id: number;
  serverHostName: string;
  serverHostCode?: string | null;
  serverHostAddress: string;
  serverHostPort: number;
  /** 是否开启 SSH（1 开启；未开启的主机不能用于安装/命令执行） */
  serverHostSshEnabled?: number | null;
  /** Agent 监听端口（表单可选字段，仅编辑弹窗使用） */
  serverHostAgentPort?: number | null;
  /** Docker 通道：CMD=docker CLI（默认），API=Docker Engine HTTP API */
  serverHostDockerMode?: string | null;
  /** Docker Engine API 地址（API 通道用，留空后端按 http://主机:2375 兜底） */
  serverHostDockerApiUrl?: string | null;
  serverHostOsType: string;
  serverHostOsArch?: string | null;
  serverHostOsVersion?: string | null;
  serverHostCpuCores?: number | null;
  serverHostMemoryMb?: number | null;
  serverHostDiskGb?: number | null;
  serverHostPublicIp?: string | null;
  serverHostPrivateIp?: string | null;
  serverHostStatus: number;
  serverHostOnline: number;
  serverHostCollectMode: string;
  serverHostCollectEnabled?: number;
  serverHostCollectInterval?: number;
  serverHostLastCollectTime?: string | null;
  /** CPU 使用率 %（最近一次采集/上报落库值） */
  serverHostCpuUsage?: number | null;
  /** 内存使用率 % */
  serverHostMemUsage?: number | null;
  /** 磁盘使用率 % */
  serverHostDiskUsage?: number | null;
  /** 磁盘读取速率 KB/s（最近一次采集落库值） */
  serverHostDiskReadKbs?: number | null;
  /** 磁盘写入速率 KB/s */
  serverHostDiskWriteKbs?: number | null;
  /** 网络接收速率 KB/s */
  serverHostNetRxKbs?: number | null;
  /** 网络发送速率 KB/s */
  serverHostNetTxKbs?: number | null;
  serverHostOnlineEnabled?: number;
  serverHostOnlineInterval?: number;
  serverHostDelayEnabled?: number;
  serverHostDelayInterval?: number;
  serverHostDelayMs?: number | null;
  serverHostLastDelayTime?: string | null;
  serverHostPorts?: string | null;
  serverHostLastPortScanTime?: string | null;
  serverHostAgentEnabled: number;
  /** Agent 是否已安装（1 已装，由生命周期服务回写） */
  serverHostAgentInstalled?: number | null;
  /** Agent 版本号 */
  serverHostAgentVersion?: string | null;
  /** 最近一次 Agent 操作失败原因 */
  serverHostAgentError?: string | null;
  serverHostRemoteEnabled: number;
  serverHostOnlineTime?: string;
  /** 分组（后端字段 msserverGroupId） */
  serverGroupId?: number | null;
  /** 标签（后端字段 serverHostTags，逗号分隔） */
  serverHostTags?: string | null;
  /** 描述/备注（后端字段 serverHostDescription） */
  serverHostDescription?: string | null;
  /** 登录账号（瞬态，新增表单直接提交，不落库） */
  serverHostAccount?: string | null;
  /** 登录密码（瞬态） */
  serverHostPassword?: string | null;
  /** PEM 私钥（瞬态） */
  serverHostPrivateKey?: string | null;
  /** 认证类型标记（瞬态，password/key/none）：免密登录置 none，供后端 autoCreateIdentity 决定身份类型 */
  serverHostAuthType?: string | null;
  /** 远控协议（SSH/RDP/VNC，空表示按平台推断） */
  serverHostRemoteProtocol?: string | null;
  /** 远控端口（空表示按协议默认） */
  serverHostRemotePort?: number | null;
  /** 远控通道：GUACD 中转 / DIRECT 直连 */
  serverHostRemoteMode?: string | null;
  /** VNC 口令（落库 AES 加密，详情接口回显明文） */
  serverHostVncPassword?: string | null;
}

/** 身份认证方式后缀（列表里紧跟在用户名后的短标签） */
export function identityAuthSuffix(type: string | null | undefined): string {
  const t = String(type ?? "").toUpperCase();
  if (t === "PUBLIC_KEY") return "私钥";
  if (t === "SSH_AGENT") return "ssh-agent";
  if (t === "NONE") return "免密";
  return "密码";
}

/** 逗号分隔标签拆分为数组（兼容中英文逗号） */
export function splitTags(tags?: string | null): string[] {
  if (!tags || !tags.trim()) return [];
  return tags.split(/[,，]/).map(t => t.trim()).filter(Boolean);
}

/** 端口扫描结果项 */
export interface PortItem { port: string; protocol?: string; service?: string; state?: string; }

/** 解析端口扫描 JSON */
export function parsePorts(raw?: string | null): PortItem[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}

/** 已扫描端口的 hover 明细（多行标题气泡；未扫描/空时返回空串不弹） */
export function portTip(h: Host): string {
  const list = parsePorts(h.serverHostPorts);
  if (!list.length) return "";
  return list.slice(0, 60).map(p =>
    `${p.port}${p.protocol ? "/" + p.protocol : ""}${p.service ? " " + p.service : ""}${p.state ? ` (${p.state})` : ""}`,
  ).join("，") + (list.length > 60 ? ` 等 ${list.length} 个` : "");
}

/**
 * 生效远控协议：主机配置优先，未配置时按平台推断。
 */
export function protocolOf(h: Host): string {
  const p = (h.serverHostRemoteProtocol ?? "").toUpperCase();
  if (p === "SSH" || p === "TELNET" || p === "RDP" || p === "VNC") return p.toLowerCase();
  const s = (h.serverHostOsType ?? "").toUpperCase();
  if (s.includes("WIN")) return "rdp";
  if (s.includes("MAC")) return "vnc";
  return "ssh";
}

/**
 * 生效远控端口：协议与台账一致时用台账端口，否则按协议默认。
 */
export function remotePortOf(h: Host): number {
  const p = protocolOf(h);
  const configured = (h.serverHostRemoteProtocol ?? "").toLowerCase();
  if (configured === p && h.serverHostRemotePort && h.serverHostRemotePort > 0) return h.serverHostRemotePort;
  if (p === "ssh") return h.serverHostPort || 22;
  if (p === "telnet") return h.serverHostPort || 23;
  return p === "rdp" ? 3389 : 5900;
}

/**
 * 按当前排序方式重排主机。
 *
 * <p>每种排序都以「在线优先」作次级键：按 CPU 排序时，离线机器的 CPU 是上一轮采集
 * 的陈旧值，若让它排到最前面，用户会以为这台机器正在满载。
 * 在线态与使用率读取由页面传入（实时值优先，仍由页面口径决定）。</p>
 */
export function sortHosts(
  list: Host[],
  mode: SortMode,
  onlineOf: (h: Host) => number,
  usageOf: (h: Host, key: "cpu" | "mem") => number,
  hostOrder: readonly number[],
): Host[] {
  const arr = [...list];
  const byOnline = (a: Host, b: Host) => (onlineOf(b) === 1 ? 1 : 0) - (onlineOf(a) === 1 ? 1 : 0);
  const zh = (a: string, b: string) => a.localeCompare(b, "zh-Hans-CN");
  switch (mode) {
    case "name":
      return arr.sort((a, b) => byOnline(a, b) || zh(a.serverHostName ?? "", b.serverHostName ?? ""));
    case "address":
      // IP 按自然序比：纯字典序会把 10.0.1.9 排在 10.0.1.10 后面
      return arr.sort((a, b) => byOnline(a, b) || (a.serverHostAddress ?? "").localeCompare(
        b.serverHostAddress ?? "", undefined, { numeric: true }));
    case "cpu":
      return arr.sort((a, b) => byOnline(a, b) || usageOf(b, "cpu") - usageOf(a, "cpu"));
    case "mem":
      return arr.sort((a, b) => byOnline(a, b) || usageOf(b, "mem") - usageOf(a, "mem"));
    case "manual": {
      // 自定义顺序：完全按用户拖出来的次序，不再叠「在线优先」，否则拖完会自己跳回去
      const idx = new Map(hostOrder.map((id, i) => [id, i]));
      const big = Number.MAX_SAFE_INTEGER;
      return arr.sort((a, b) => (idx.get(a.id) ?? big) - (idx.get(b.id) ?? big));
    }
    default:
      return arr.sort((a, b) => byOnline(a, b) || zh(a.serverHostName ?? "", b.serverHostName ?? ""));
  }
}
