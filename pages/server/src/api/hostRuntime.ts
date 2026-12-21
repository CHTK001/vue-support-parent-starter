/**
 * 目标机运行时 API（进程 / 服务 / 网络 / 磁盘 / 防火墙 / 驱动 / 环境变量）。
 *
 * <p>这些接口操作的是**目标机**（由主机台账中的 Agent 通道采集），不是本机：
 * 路径统一在 {@code /ms/system/**}（系统管理 SPI），带 {@code hostId} 参数时
 * 经该主机的采集通道下发，否则作用于本机。</p>
 *
 * <p>原先写在监控台宿主的 {@code monitorApi.ts} 里，但能力归属「主机资产」——
 * 主机台账、远控、主机画像都在 {@code @pages/server}，把运行时操作留在宿主里
 * 会让服务端与前端能力分裂在两个包，故迁到本包。</p>
 *
 * @author CH
 * @since 4.0.0.44
 */
import { http, unwrapResult } from "@repo/utils";

const unwrap = <T>(res: any): T => unwrapResult<T>(res);


/** 进程信息 */
/**
 * 进程信息
 * @author CH
 * @since 4.0.0
 */
export interface ProcessInfo {
  pid: number;
  name: string;
  cpu: number;
  memory: number;
  memoryBytes?: number;
  command?: string;
  parentPid?: number;
  /** 进程状态首字母（R 运行 / S 睡眠 / D 不可中断 / T 停止 / Z 僵尸），Windows 通道为空 */
  state?: string;
  /** 是否无主进程（父进程已退出：父 pid 不在当前进程集合中） */
  orphan?: boolean;
  /** 线程数（后端 ProcessRowVO 字段名为 threads） */
  threads?: number;
  /** 线程数别名，部分采集通道以此命名 */
  threadCount?: number;
  /** 进程生命周期内的累计磁盘读取字节数（Windows 与本机 OSHI 通道提供）；取不到为 null */
  ioReadBytes?: number | null;
  /** 进程生命周期内的累计磁盘写入字节数；取不到为 null */
  ioWriteBytes?: number | null;
  /** 进程占用的 GPU 百分比（需 PDH/ETL，后端暂未提供，恒为 null） */
  gpuPercent?: number | null;
  /** 进程收包量（KB，需 ETW/GetPerTcpConnectionEStats，后端暂未提供，恒为 null） */
  networkRxKb?: number | null;
  /** 进程发包量（KB，需 ETW/GetPerTcpConnectionEStats，后端暂未提供，恒为 null） */
  networkTxKb?: number | null;
  description?: string;
  elapsedTime?: string;
  [key: string]: unknown;
}

/** 线程信息 */
/**
 * 线程信息
 * @author CH
 * @since 4.0.0
 */
export interface ThreadInfo {
  tid: number;
  cpu?: number;
  memory?: number;
  /** 内存单位：新后端为 MB；旧后端无该字段时按百分比兼容展示 */
  memoryUnit?: string;
  state?: string;
  name?: string;
  priority?: string;
  waitReason?: string;
  cpuTime?: string;
  [key: string]: unknown;
}

/** 服务信息 */
/**
 * 服务信息
 * @author CH
 * @since 4.0.0
 */
export interface ServiceInfo {
  name: string;
  displayName?: string;
  status?: string;
  startType?: string;
  description?: string;
  [key: string]: unknown;
}

/** 网络接口信息 */
/**
 * 网络接口信息
 * @author CH
 * @since 4.0.0
 */
export interface NetworkInterfaceInfo {
  name?: string;
  status?: string;
  macAddress?: string;
  linkSpeed?: string;
  [key: string]: unknown;
}

/** 网络连接信息 */
/**
 * 网络连接信息
 * @author CH
 * @since 4.0.0
 */
export interface NetworkConnectionInfo {
  proto?: string;
  state?: string;
  localAddress?: string;
  remoteAddress?: string;
  process?: string;
  [key: string]: unknown;
}

/** 磁盘信息 */
/**
 * 磁盘信息
 * @author CH
 * @since 4.0.0
 */
export interface DiskInfo {
  name?: string;
  size?: number;
  healthStatus?: string;
  [key: string]: unknown;
}

/** 磁盘分区信息 */
/**
 * 磁盘分区信息
 * @author CH
 * @since 4.0.0
 */
export interface PartitionInfo {
  filesystem?: string;
  type?: string;
  size?: string;
  used?: string;
  available?: string;
  usePercent?: string;
  mountPoint?: string;
  [key: string]: unknown;
}

/**
 * 防火墙规则信息（后端 FirewallRuleRowVO，按平台填充不同字段）。
 *
 * <p>Windows：name / direction / action / enabled / profile；
 * Linux（iptables）：chain / num / target / protocol / source / destination / info；
 * macOS（pf 锚点）：name / chain / direction / action / enabled / num / protocol / localPort / source / destination / info。
 * 该平台没有的维度留空，不编造。</p>
 *
 * @author CH
 * @since 4.0.0
 */
export interface FirewallRuleInfo {
  /** 规则名（Windows DisplayName / macOS #序号；Linux 无） */
  name?: string;
  /** 规则链（Linux iptables 链 / macOS 锚点 / Windows 回填规则名） */
  chain?: string;
  /** 方向（Windows Inbound/Outbound；macOS 入站/出站；Linux 为空，由链推导） */
  direction?: string;
  /** 动作（Windows Allow/Block；macOS 允许/阻止；Linux 为空，看 target） */
  action?: string;
  /** 是否启用（Windows True/False；macOS 是；Linux 无此维度） */
  enabled?: string;
  /** 生效作用域（Windows Domain/Private/Public 组合；macOS pf；Linux 无） */
  profile?: string;
  /** 规则序号（Linux iptables 行号 / macOS 锚点行号；Windows 为 null） */
  num?: number | null;
  /** 协议 */
  protocol?: string;
  /** 本地端口 */
  localPort?: string;
  /** 远端端口 */
  remotePort?: string;
  /** 目标（iptables TARGET 列，如 ACCEPT / DROP / REJECT） */
  target?: string;
  /** 源地址 */
  source?: string;
  /** 目的地址 */
  destination?: string;
  /** 附加信息（iptables 选项列 / macOS pf 规则原文） */
  info?: string;
  [key: string]: unknown;
}

/** 驱动信息 */
/**
 * 驱动信息
 * @author CH
 * @since 4.0.0
 */
export interface DriverInfo {
  name?: string;
  size?: number;
  usedBy?: number;
  [key: string]: unknown;
}

/** 获取进程列表 */
export const fetchProcesses = (params?: { keyword?: string; sortBy?: string; sortOrder?: string; limit?: number; page?: number; pageSize?: number; hostId?: number }) =>
  http()
    .get("/ms/system/processes")
    .query(params ?? {})
    .then(r => unwrap<{ list: ProcessInfo[]; total: number }>(r));

/** 关闭进程（后端 taskkill 最长 25s 还有回查，超时上限与重启对齐为 60s，避免全局 30s 先到误报失败） */
export const killProcess = (pid: number, hostId?: number) =>
  http()
    .post(`/ms/system/process/${pid}/kill${hostId ? `?hostId=${hostId}` : ""}`)
    .timeout(60_000)
    .then(r => unwrap<string>(r));

/** 获取进程子进程 */
export const fetchProcessChildren = (pid: number, hostId?: number) =>
  http()
    .get(`/ms/system/process/${pid}/children`)
    .query(hostId ? { hostId } : {})
    .then(r => unwrap<ProcessInfo[]>(r));

/** 获取启动该进程的父进程（最多一条；父进程已退出或无权限时为空） */
export const fetchProcessParent = (pid: number, hostId?: number) =>
  http()
    .get(`/ms/system/process/${pid}/parent`)
    .query(hostId ? { hostId } : {})
    .then(r => unwrap<ProcessInfo[]>(r));

/** 获取进程线程列表 */
export const fetchProcessThreads = (pid: number, hostId?: number) =>
  http()
    .get(`/ms/system/process/${pid}/threads`)
    .query(hostId ? { hostId } : {})
    .then(r => unwrap<ThreadInfo[]>(r));

/** 进程已加载模块（System Informer 通道，仅 Windows 本机支持） */
export type ProcessModuleInfo = {
  name: string;
  path?: string;
  baseAddress?: string;
  size?: number;
  version?: string;
  company?: string;
  description?: string;
};

export const fetchProcessModules = (pid: number, hostId?: number) =>
  hostId == null
    ? Promise.resolve<ProcessModuleInfo[]>([])
    : http()
      .get(`/ms/server/host/profile/${hostId}/processes/${pid}/modules`)
      .then(r => unwrap<ProcessModuleInfo[]>(r));

/** 进程句柄 / 文件描述符（System Informer 通道，仅 Windows 本机支持） */
export type ProcessHandleInfo = {
  id: string;
  kind?: string;
  name?: string;
  access?: string;
  refCount?: number;
};

export const fetchProcessHandles = (pid: number, hostId?: number) =>
  hostId == null
    ? Promise.resolve<ProcessHandleInfo[]>([])
    : http()
      .get(`/ms/server/host/profile/${hostId}/processes/${pid}/handles`)
      .then(r => unwrap<ProcessHandleInfo[]>(r));

/** 进程内存映射（System Informer 通道，三平台本机可用） */
export type ProcessMappingInfo = {
  baseAddress?: string;
  size?: number;
  protection?: string;
  kind?: string;
  path?: string;
};

export const fetchProcessMemory = (pid: number, hostId?: number) =>
  hostId == null
    ? Promise.resolve<ProcessMappingInfo[]>([])
    : http()
      .get(`/ms/server/host/profile/${hostId}/processes/${pid}/memory`)
      .then(r => unwrap<ProcessMappingInfo[]>(r));

/** 进程令牌 / 凭据（System Informer 通道，三平台本机可用） */
export type ProcessCredentialInfo = {
  owner?: string;
  tokenType?: string;
  impersonationLevel?: string;
  integrityLevel?: string;
  elevated?: boolean;
  groups?: string[];
  privileges?: string[];
  capabilities?: string[];
  seccomp?: string;
  noNewPrivs?: boolean;
  securityLabel?: string;
  entitlements?: string[];
};

export const fetchProcessToken = (pid: number, hostId?: number) =>
  hostId == null
    ? Promise.resolve<ProcessCredentialInfo | null>(null)
    : http()
      .get(`/ms/server/host/profile/${hostId}/processes/${pid}/token`)
      .then(r => unwrap<ProcessCredentialInfo | null>(r));

/**
 * 进程详情（System Informer 通道）。
 *
 * <p>比进程列表多出会话、优先级、内存分项、IO 计数与启动参数。
 * 通道不支持时后端回错误，调用方按「该通道未提供」降级，不当成进程不存在。</p>
 */
export type ProcessDetailInfo = {
  pid: number;
  ppid?: number;
  name?: string;
  sessionId?: number;
  user?: string;
  uid?: number;
  gid?: number;
  status?: string;
  priority?: number;
  priorityClass?: string;
  startTimeMs?: number;
  runTimeSec?: number;
  wow64?: boolean;
  elevated?: boolean;
  protectedProcess?: boolean;
  cpuUsage?: number;
  rss?: number;
  virtualMemory?: number;
  privateBytes?: number;
  sharedBytes?: number;
  threadCount?: number;
  handleCount?: number;
  ioReadBytes?: number;
  ioWrittenBytes?: number;
  ioReadCount?: number;
  ioWriteCount?: number;
  commandLine?: string;
  args?: string[];
  exePath?: string;
  cwd?: string;
};

export const fetchProcessDetail = (pid: number, hostId?: number) =>
  hostId == null
    ? Promise.resolve<ProcessDetailInfo | null>(null)
    : http()
      .get(`/ms/server/host/profile/${hostId}/processes/${pid}/detail`)
      .then(r => unwrap<ProcessDetailInfo | null>(r));

/** 栈帧：地址 / 模块 / 模块内偏移 / 符号名 */
export type ProcessStackFrame = {
  address?: string | null;
  module?: string | null;
  moduleOffset?: string | null;
  symbol?: string | null;
};

/**
 * 进程调用栈。
 *
 * <p>{@code error} 有值时代表「有能力但取不到」（缺权限、内核态不支持、只支持本进程），
 * 与「空栈」含义不同，前端必须分开显示。</p>
 */
export type ProcessStackInfo = {
  pid: number;
  tid?: number | null;
  kernel?: boolean;
  frames?: ProcessStackFrame[];
  error?: string | null;
};

export const fetchProcessStack = (pid: number, hostId?: number, kernel = false) =>
  hostId == null
    ? Promise.resolve<ProcessStackInfo | null>(null)
    : http()
      .get(`/ms/server/host/profile/${hostId}/processes/${pid}/stack`)
      .query({ kernel })
      // 内核态栈要等目标机读 /proc，给足预算
      .timeout(40_000)
      .then(r => unwrap<ProcessStackInfo | null>(r));

/** Find Handles or DLLs 结果行 */export type FindRow = {
  pid: number;
  processName?: string;
  category?: string;
  type?: string;
  name?: string;
  path?: string;
  handle?: string;
  size?: number;
};

/** 全量聚合 process.handles / process.modules 反查 */
export const findHandlesOrDlls = (
  hostId: number,
  keyword: string,
  kind: 'all' | 'module' | 'handle' = 'all',
  limit = 200
) =>
  http()
    .get(`/ms/server/host/profile/${hostId}/find`)
    .query({ keyword, kind, limit })
    .timeout(120_000)
    .then(r => unwrap<FindRow[]>(r));

/** 释放内存动作结果 */
export type HostActionVO = { success: boolean; message: string; newPid?: number | null };

/**
 * 释放内存：pid 为空或 0 释放全系统工作集，pid>0 释放指定进程工作集。
 */
export const releaseMemory = (hostId: number, pid?: number) =>
  http()
    .post(`/ms/server/host/profile/${hostId}/release-memory`)
    .query(pid && pid > 0 ? { pid } : {})
    .timeout(120_000)
    .then(r => unwrap<HostActionVO>(r));

/** 进程环境变量（进程属性「环境」页签）：POSIX 读 /proc，Windows 取不到会返回空表 */
export const fetchProcessEnv = (pid: number, hostId?: number) =>
  http()
    .get(`/ms/system/process/${pid}/env`)
    .query(hostId ? { hostId } : {})
    .then(r => unwrap<Array<{ name: string; value: string }>>(r));

/** 进程工作目录（进程属性「环境」页签），取不到返回空串 */
export const fetchProcessCwd = (pid: number, hostId?: number) =>
  http()
    .get(`/ms/system/process/${pid}/cwd`)
    .query(hostId ? { hostId } : {})
    .then(r => unwrap<string>(r));

/** 获取服务列表 */
export const fetchServices = (keyword?: string, hostId?: number) =>
  http()
    .get("/ms/system/services")
    .query({ ...(keyword ? { keyword } : {}), ...(hostId ? { hostId } : {}) })
    .then(r => unwrap<{ list: ServiceInfo[]; total: number }>(r));

/** 启动服务 */
export const startService = (name: string, hostId?: number) =>
  http()
    .post(`/ms/system/service/${encodeURIComponent(name)}/start${hostId ? `?hostId=${hostId}` : ""}`)
    .then(r => unwrap<string>(r));

/** 停止服务 */
export const stopService = (name: string, hostId?: number) =>
  http()
    .post(`/ms/system/service/${encodeURIComponent(name)}/stop${hostId ? `?hostId=${hostId}` : ""}`)
    .then(r => unwrap<string>(r));

/** 重启服务 */
export const restartService = (name: string, hostId?: number) =>
  http()
    .post(`/ms/system/service/${encodeURIComponent(name)}/restart${hostId ? `?hostId=${hostId}` : ""}`)
    .then(r => unwrap<string>(r));

/** 获取网络接口列表 */
export const fetchNetworkInterfaces = (hostId?: number) =>
  http()
    .get("/ms/system/network/interfaces")
    .query(hostId ? { hostId } : {})
    .then(r => unwrap<NetworkInterfaceInfo[]>(r));

/** 获取网络连接列表 */
export const fetchNetworkConnections = (state?: string, hostId?: number) =>
  http()
    .get("/ms/system/network/connections")
    .query({ ...(state ? { state } : {}), ...(hostId ? { hostId } : {}) })
    .then(r => unwrap<NetworkConnectionInfo[]>(r));

/** 获取磁盘列表 */
export const fetchDisks = (hostId?: number) =>
  http()
    .get("/ms/system/disks" + (hostId ? `?hostId=${hostId}` : ""))
    .then(r => unwrap<DiskInfo[]>(r));

/** 获取磁盘分区列表 */
export const fetchPartitions = (hostId?: number) =>
  http()
    .get("/ms/system/partitions")
    .query(hostId ? { hostId } : {})
    .then(r => unwrap<PartitionInfo[]>(r));

/** 获取防火墙规则列表（Windows Get-NetFirewallRule 规则多时可达数十秒，超时放宽到 90s） */
export const fetchFirewallRules = (hostId?: number) =>
  http()
    .get("/ms/system/firewall/rules")
    .query(hostId ? { hostId } : {})
    .timeout(90_000)
    .then(r => unwrap<FirewallRuleInfo[]>(r));

/** 获取驱动列表 */
export const fetchDrivers = (hostId?: number) =>
  http().get("/ms/system/drivers").query(hostId ? { hostId } : {})
    .then(r => unwrap<DriverInfo[]>(r));

/** 设备行（主机画像「设备管理」页：Win32_PnPEntity / lspci 口径） */
export interface DeviceInfo {
  name?: string;
  manufacturer?: string;
  service?: string;
  deviceClass?: string;
  enumerator?: string;
  installed?: string;
  status?: string;
  instanceId?: string;
  /** 父设备实例标识（顶层设备为空串或指向不在清单里的系统根，如 HTREE\ROOT\0）；前端按它组设备树 */
  parentId?: string;
  [key: string]: unknown;
}

/** 获取设备列表（PNP 设备；Windows 需额外批量读取父设备属性、macOS 走 system_profiler，超时放宽到 90s） */
export const fetchDevices = (hostId?: number) =>
  http()
    .get("/ms/system/devices")
    .query(hostId ? { hostId } : {})
    .timeout(90_000)
    .then(r => unwrap<DeviceInfo[]>(r));

/** 主机系统事件 / 日志行（Windows 事件通道 / Linux journald 或 syslog / macOS 统一日志；只读） */
export interface SystemEventRow {
  time?: string;
  /** 归一化级别：critical / error / warning / info / verbose */
  level?: string;
  source?: string;
  channel?: string;
  eventId?: string;
  message?: string;
  [key: string]: unknown;
}

/** 获取主机系统事件（主机资产「系统事件」页签；只读，手动刷新） */
export const fetchSystemEvents = (hostId?: number) =>
  http()
    .get("/ms/system/system-events")
    .query(hostId ? { hostId } : {})
    .timeout(90_000)
    .then(r => unwrap<SystemEventRow[]>(r));

/** 主机计划任务行（Windows 任务计划程序 / Linux systemd timers + cron / macOS launchd） */
export interface ScheduledTaskRow {
  name?: string;
  path?: string;
  source?: string;
  schedule?: string;
  action?: string;
  user?: string;
  state?: string;
  /** true 启用 / false 停用 / null 无启用概念或未知 */
  enabled?: boolean | null;
  nextRun?: string;
  lastRun?: string;
  description?: string;
  [key: string]: unknown;
}

/** 获取主机计划任务列表（主机资产「任务计划」页签；只读，手动刷新） */
export const fetchScheduledTasks = (hostId?: number) =>
  http()
    .get("/ms/system/scheduled-tasks")
    .query(hostId ? { hostId } : {})
    .timeout(90_000)
    .then(r => unwrap<ScheduledTaskRow[]>(r));

/** 重启进程（后端按原命令行与工作目录重新拉起） */
export const restartHostProcess = (pid: number, hostId?: number) =>
  http().post("/ms/system/process/restart").query({ pid, ...(hostId ? { hostId } : {}) })
    .timeout(60_000)
    .then(r => unwrap<string>(r));

/**
 * 挂起 / 恢复进程（只改运行态，不终止进程）。
 *
 * @param pid    进程号
 * @param action suspend / resume
 * @param hostId 主机 ID，省略表示管控机本机
 */
export const controlProcess = (pid: number, action: "suspend" | "resume", hostId?: number) =>
  http().post(`/ms/system/process/${pid}/suspend-or-resume`)
    .query({ action, ...(hostId ? { hostId } : {}) })
    .timeout(40_000)
    .then(r => unwrap<string>(r));

/** 进程优先级类：与 .NET ProcessPriorityClass 一致，Linux 侧映射为 nice */
export type ProcessPriority = "Idle" | "BelowNormal" | "Normal" | "AboveNormal" | "High" | "RealTime";

export const setProcessPriority = (pid: number, priority: ProcessPriority, hostId?: number) =>
  http().post(`/ms/system/process/${pid}/priority`)
    .query({ priority, ...(hostId ? { hostId } : {}) })
    .timeout(40_000)
    .then(r => unwrap<string>(r));

export const setProcessAffinity = (pid: number, cpus: string, hostId?: number) =>
  http().post(`/ms/system/process/${pid}/affinity`)
    .query({ cpus, ...(hostId ? { hostId } : {}) })
    .timeout(40_000)
    .then(r => unwrap<string>(r));

/** 关闭占用端口的进程 */
export const closeNetProcess = (pid: number, port?: number, hostId?: number) =>
  http().post("/ms/system/netproc/close").query({ pid, ...(port ? { port } : {}), ...(hostId ? { hostId } : {}) })
    .timeout(60_000)
    .then(r => unwrap<string>(r));

/** 端口占用行（后端 NetProcessRowVO，各采集通道字段已归一） */
export interface NetProcessInfo {
  /** 协议小写：tcp / tcp4 / udp */
  protocol?: string;
  /** 协议别名，与 protocol 同值 */
  type?: string;
  /** 本地地址展示串 addr:port */
  local?: string;
  localAddr?: string;
  localPort?: number;
  /** 远端地址展示串 addr:port */
  remote?: string;
  remoteAddr?: string;
  remotePort?: number;
  /** 端口别名，与 localPort 同值 */
  port?: number;
  /** 连接状态：LISTEN / ESTABLISHED / UNCONN */
  state?: string;
  /** 占用进程号，未知为 0 */
  pid?: number;
  /** 占用进程名，未知为空 */
  process?: string;
  [key: string]: unknown;
}

/** 获取本机（或指定主机）的端口占用详情，含占用 PID / 进程名 */
export const fetchNetProcesses = (hostId?: number) =>
  http()
    .get("/ms/system/netproc")
    .query(hostId ? { hostId } : {})
    .timeout(60_000)
    .then(r => unwrap<NetProcessInfo[]>(r));

/**
 * 从端口占用明细里挑出监听行对应的 PID。
 *
 * <p>只认 LISTEN（TCP）与 UNCONN（UDP）行：客户端连出去的 ESTABLISHED 连接
 * 端口相同但 PID 是对端发起者，误取会把「谁在连」当成「谁在服务」。
 * 抽成纯函数便于单测，网络请求留在 {@link resolvePortPid}。</p>
 *
 * @param rows 端口占用明细
 * @param port 目标监听端口
 * @returns 占用该端口的进程号；找不到或未取到返回 0
 */
export const pickListenPid = (rows: NetProcessInfo[], port: number): number => {
  if (!port || !rows?.length) return 0;
  const hit = rows.find(r => Number(r.port ?? r.localPort) === port
    && (r.state === "LISTEN" || r.state === "UNCONN"));
  return Number(hit?.pid) || 0;
};

/**
 * 按监听端口反查占用它的进程 PID。
 *
 * <p>服务节点只存了 host/port，没有 PID；要展示节点进程的 CPU / 内存就必须先由
 * 端口反查 PID。判定规则见 {@link pickListenPid}。</p>
 *
 * @param port   节点监听端口
 * @param hostId 目标主机，undefined 表示本机
 * @returns 占用该端口的进程号；找不到返回 0
 */
export const resolvePortPid = async (port: number, hostId?: number): Promise<number> => {
  if (!port) return 0;
  const rows = await fetchNetProcesses(hostId);
  return pickListenPid(rows, port);
};

/* ---------- 环境变量 增/删（系统级，按平台经 SPI 下发） ---------- */

/** 环境变量写入载荷 */
export type EnvVarInput = { name: string; value: string };

/** 新增/更新系统级环境变量（Windows 写 Machine，Linux 写 /etc/environment） */
export const setHostEnvVar = (hostId: number, name: string, value: string) =>
  http().post("/ms/system/env/set").query({ hostId }).data({ name, value })
    .timeout(60_000)
    .then(r => unwrap<string>(r));

/** 删除系统级环境变量 */
export const deleteHostEnvVar = (hostId: number, name: string) =>
  http().post("/ms/system/env/delete").query({ hostId, name })
    .timeout(60_000)
    .then(r => unwrap<string>(r));

/* ---------- 防火墙规则 增/改/删（按平台经 SPI 下发） ---------- */

/** 防火墙规则新增载荷：name 规则名；direction in/out；action allow/block；protocol tcp/udp；localPort 端口；program 程序路径（可选） */
export type FirewallRuleInput = {
  name: string;
  direction?: string;
  action?: string;
  protocol?: string;
  localPort?: string;
  program?: string;
};

/**
 * 防火墙规则修改载荷（后端 FirewallRuleUpdateVO）。
 *
 * <p>定位字段：Windows 用 name（原规则名）；Linux iptables 用 chain + num；macOS pf 用 chain + num。
 * 其余为目标值：Windows 上空 protocol 表示「协议与端口不改」、空 program 表示「程序路径不改」、
 * 空 enabled 表示「启用状态不改」、空 newName 表示「不改名」。</p>
 */
export type FirewallRuleUpdate = {
  /** 原规则名（Windows 定位必填） */
  name?: string;
  /** 原链名（Linux 定位必填；macOS 锚点，默认 ms-monitor） */
  chain?: string;
  /** 原规则序号，从 1 开始（Linux / macOS 定位必填） */
  num?: number;
  /** 新规则名（Windows 可选，空表示不改名） */
  newName?: string;
  /** 方向：in / out */
  direction?: string;
  /** 动作：allow / block */
  action?: string;
  /** 协议：tcp / udp；空串表示任意（Windows 上表示不修改协议 / 端口） */
  protocol?: string;
  /** 本地端口 */
  localPort?: string;
  /** 程序路径（仅 Windows） */
  program?: string;
  /** 启用状态（仅 Windows）：'true' 启用 / 'false' 停用 / '' 不修改 */
  enabled?: string;
};

/** 新增防火墙规则（按平台经 SPI 下发：Windows netsh advfirewall / Linux iptables / macOS pf） */
export const addHostFirewallRule = (hostId: number, rule: FirewallRuleInput) =>
  http().post("/ms/system/firewall/add").query({ hostId }).data(rule)
    .timeout(60_000)
    .then(r => unwrap<string>(r));

/** 修改防火墙规则（按平台经 SPI 下发：Windows netsh set rule / Linux iptables -R / macOS pf 锚点重写） */
export const updateHostFirewallRule = (hostId: number, rule: FirewallRuleUpdate) =>
  http().post("/ms/system/firewall/update").query({ hostId }).data(rule)
    .timeout(60_000)
    .then(r => unwrap<string>(r));

/**
 * 删除防火墙规则：Windows 按规则名 name；Linux 按 chain + num（行号）；macOS 按 num（锚点内行号）。
 */
export const deleteHostFirewallRule = (
  hostId: number, name: string, chain?: string, num?: number
) =>
  http().post("/ms/system/firewall/delete")
    .query({ hostId, name, ...(chain ? { chain } : {}), ...(num ? { num } : {}) })
    .timeout(60_000)
    .then(r => unwrap<string>(r));
