/**
 * 性能页数据源（后台时间轮推送驱动，前端不自建定时器）。
 *
 * <p>取数口径：</p>
 * <ul>
 *   <li>首屏：{@code GET /ms/server/host/profile/{id}?live=true&persist=false} 取实时画像，
 *       并行拉一次分区（磁盘 / 网卡 / GPU / 电池 / 传感器 / 内存条 / 磁盘 IO / <b>perf 性能扩展快照</b>）；</li>
 *   <li>{@code perf} 分区（跨平台：本机 Windows / Linux 常驻快照，远程 Linux 经 sh 探针、远程 Windows 经 PowerShell 探针）：
 *       CPU 规格 / 内核时间 / 功耗与传感器、内存构成、物理磁盘计数器 / SMART 与介质信息、
 *       GPU 引擎利用率 / 显存 / 温度 / 频率 / 功耗、电池电压 / 满充容量 / 循环次数 / 温度；</li>
 *   <li>之后：订阅主机资产全局 SSE —— {@code host-summary}（时间轮按配置间隔推送）每来一条
 *       就对当前主机采一次样（实时画像 + 易变分区 + perf 快照），{@code host-section} 到达则直接落到对应分区
 *       （{@code perf} 分区推送本身即一份完整性能快照）；</li>
 *   <li>若 socket 的 {@code host-metrics} 推送到达，也会更新当前读数并补采样点（至少间隔 2 秒）。</li>
 * </ul>
 *
 * <p>采样点写入长度 60 的环形缓冲，按设备派生图表曲线；没有值的字段保持 {@code null}，
 * 由视图显示「—」，不伪造。</p>
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch, type Ref } from "vue";
import { useSocketService } from "@repo/core";
import { fetchHostProfile, fetchHostProfileSection, sectionRows } from "../../../api/hostProfile";
import { hostAssetsSse, type HostSectionPush, type HostSummaryPush } from "../../../services/realtime";

/** 单条曲线最多保留的采样点数（Argus 取最近 60 点） */
export const HIST_CAP = 60;

/** 一次采样 */
export interface PerfSample {
  /** 采样时刻（毫秒时间戳） */
  t: number;
  /** 指标值；通道未提供为 null */
  v: number | null;
}

/** 主机实时画像（HostInfoVO / HostMetricsVO 的并集精选，字段全部来自后端） */
export interface PerfInfo {
  hostname?: string | null;
  os?: string | null;
  osVersion?: string | null;
  osBuild?: string | null;
  arch?: string | null;
  cpuCores?: number | null;
  cpuName?: string | null;
  cpuPercent?: number | null;
  cpuCoreUsage?: number[] | null;
  cpuFreqMhz?: number | null;
  cpuTempC?: number | null;
  cpuPowerW?: number | null;
  memoryTotalMb?: number | null;
  memoryUsedMb?: number | null;
  memoryUsage?: number | null;
  cachedBytes?: number | null;
  pagefileUsedMb?: number | null;
  pagefileTotalMb?: number | null;
  handleCount?: number | null;
  processCount?: number | null;
  threadCount?: number | null;
  uptimeSec?: number | null;
  diskTotalGb?: number | null;
  diskUsedGb?: number | null;
  diskReadKbs?: number | null;
  diskWriteKbs?: number | null;
  networkRxKb?: number | null;
  networkTxKb?: number | null;
  gpuPercent?: number | null;
  gpuTempC?: number | null;
  gpuPowerW?: number | null;
  gpu?: string | null;
  privateIp?: string | null;
  ipv4DefaultGateway?: string | null;
}

/** 磁盘分区行（后端 DiskRowVO） */
export interface PerfDiskRow {
  name?: string;
  mount?: string;
  fsType?: string;
  totalGb?: number;
  usedGb?: number;
  availGb?: number;
  usage?: number;
}

/** 网卡行（后端 NetworkInterfaceRowVO） */
export interface PerfNicRow {
  name?: string;
  displayName?: string;
  status?: string;
  mac?: string;
  ipv4?: string;
  ipv6?: string;
  mtu?: number;
  speed?: string;
}

/** GPU 行（后端 GpuRowVO） */
export interface PerfGpuRow {
  vendor?: string;
  name?: string;
  memoryTotal?: number | null;
  memoryUsed?: number | null;
  usage?: number | null;
  temperatureC?: number | null;
  powerW?: number | null;
  driverVersion?: string | null;
}

/** 电池行（后端 BatteryRowVO） */
export interface PerfBatteryRow {
  name?: string;
  percentage?: number | null;
  state?: string;
  timeToEmptySec?: number | null;
  timeToFullSec?: number | null;
}

/** 传感器行（后端 SensorRowVO） */
export interface PerfSensorRow {
  name?: string;
  kind?: string;
  value?: number | null;
  unit?: string;
}

/** 内存条行（后端 MemoryModuleRowVO） */
export interface PerfMemModuleRow {
  slot?: string;
  capacity?: number | null;
  memoryType?: string;
  speedMhz?: number | null;
  manufacturer?: string;
  serial?: string;
}

/** 磁盘 IO 累计计数行（后端 DiskIoRowVO） */
export interface PerfDiskIoRow {
  name?: string;
  readBytes?: number | null;
  writtenBytes?: number | null;
  readCount?: number | null;
  writeCount?: number | null;
  queueDepth?: number | null;
}

/* ==================== perf 分区（后端 PerfSnapshotVO） ==================== */

/** 处理器规格与计数器 */
export interface PerfCpuDetail {
  vendor?: string | null;
  family?: string | null;
  model?: string | null;
  stepping?: string | null;
  microcode?: string | null;
  sockets?: number | null;
  physicalCores?: number | null;
  logicalCores?: number | null;
  baseMhz?: number | null;
  virtualization?: boolean | null;
  l1Kb?: number | null;
  l2Kb?: number | null;
  l3Kb?: number | null;
  kernelPercent?: number | null;
  coreUsage?: number[] | null;
  coreKernel?: number[] | null;
  /** 温度上限（℃，ACPI 热区 CriticalTripPoint） */
  temperatureLimitC?: number | null;
  /** 当前主频（MHz） */
  currentMhz?: number | null;
  /** 平均核心频率（MHz） */
  avgFreqMhz?: number | null;
  /** 最高频率（MHz） */
  maxFreqMhz?: number | null;
  /** 封装功耗（W） */
  powerW?: number | null;
  /** 长时功耗上限 PL1（W） */
  pl1W?: number | null;
  /** 短时功耗上限 PL2（W） */
  pl2W?: number | null;
  /** PL1 时间窗口（毫秒） */
  pl1TimeWindowMs?: number | null;
  /** PL2 时间窗口（毫秒） */
  pl2TimeWindowMs?: number | null;
  /** 标称热设计功耗（W） */
  tdpW?: number | null;
  /** 核心电压 VID（V） */
  coreVoltageV?: number | null;
  /** Ring 频率（MHz） */
  ringFreqMhz?: number | null;
  /** Ring 最高频率限制（MHz） */
  ringMaxFreqMhz?: number | null;
  /** Ring 最低频率限制（MHz） */
  ringMinFreqMhz?: number | null;
  /** Ring 倍频 */
  ringRatio?: number | null;
  /** 平均有效频率（MHz） */
  avgEffectiveFreqMhz?: number | null;
  /** 当前封装温度（℃） */
  temperatureC?: number | null;
  /** 每核心温度（℃） */
  coreTempsC?: number[] | null;
  /** 指令集特性（小写标志） */
  instructionSets?: string[] | null;
}

/** 内存计数器（字节） */
export interface PerfMemoryDetail {
  totalBytes?: number | null;
  visibleBytes?: number | null;
  hardwareReservedBytes?: number | null;
  availableBytes?: number | null;
  cacheBytes?: number | null;
  committedBytes?: number | null;
  commitLimitBytes?: number | null;
  poolPagedBytes?: number | null;
  poolNonpagedBytes?: number | null;
  modifiedBytes?: number | null;
  standbyBytes?: number | null;
  freeBytes?: number | null;
  compressedBytes?: number | null;
}

/** 物理磁盘（计数器 + 介质信息） */
export interface PerfDiskDetail {
  index?: number | null;
  model?: string | null;
  firmware?: string | null;
  serial?: string | null;
  busType?: string | null;
  mediaType?: string | null;
  sizeBytes?: number | null;
  health?: string | null;
  partitionStyle?: string | null;
  volumes?: string[] | null;
  activePercent?: number | null;
  avgResponseMs?: number | null;
  readKbps?: number | null;
  writeKbps?: number | null;
  readTotalBytes?: number | null;
  writeTotalBytes?: number | null;
  temperatureC?: number | null;
  /** 警告温度（℃，存储可靠性计数器 TemperatureMax） */
  temperatureMaxC?: number | null;
  wearPercent?: number | null;
  powerOnHours?: number | null;
  readErrorsUncorrected?: number | null;
  writeErrorsUncorrected?: number | null;
  /** 设备名（sda / nvme0n1 / PhysicalDrive0） */
  device?: string | null;
  /** 严重温度（℃，NVMe Critical Composite Temperature / hwmon crit） */
  criticalTemperatureC?: number | null;
  /** 可用备用空间（%，NVMe available_spare） */
  sparePercent?: number | null;
  /** 可用备用空间阈值（%） */
  spareThresholdPercent?: number | null;
  /** 通电次数 */
  powerCycles?: number | null;
  /** 不安全关机次数 */
  unsafeShutdowns?: number | null;
  /** 介质与数据完整性错误 */
  mediaErrors?: number | null;
  /** 错误日志条目 */
  errorLogEntries?: number | null;
  /** 控制器忙碌时间（分钟） */
  controllerBusyMinutes?: number | null;
  /** 主机读取命令数 */
  hostReadCommands?: number | null;
  /** 主机写入命令数 */
  hostWriteCommands?: number | null;
  /** 读取数据单位（NVMe，1 单位 = 512000 字节） */
  dataUnitsRead?: number | null;
  /** 写入数据单位 */
  dataUnitsWritten?: number | null;
  /** 温度传感器 1（℃） */
  sensor1C?: number | null;
  /** 温度传感器 2（℃） */
  sensor2C?: number | null;
  /** 警告温度累计时间（分钟） */
  warningTempTimeMin?: number | null;
  /** 严重温度累计时间（分钟） */
  criticalTempTimeMin?: number | null;
  /** 热管理温度 1 转换次数 */
  thermalMgmtT1Transitions?: number | null;
  /** 热管理温度 2 转换次数 */
  thermalMgmtT2Transitions?: number | null;
  /** 热管理温度 1 总时间（分钟） */
  thermalMgmtT1TimeMin?: number | null;
  /** 热管理温度 2 总时间（分钟） */
  thermalMgmtT2TimeMin?: number | null;
  /** 逻辑扇区大小（字节） */
  logicalSectorBytes?: number | null;
  /** 物理扇区大小（字节） */
  physicalSectorBytes?: number | null;
}

/** 网络接口实时吞吐（KB/s） */
export interface PerfNetDetail {
  name?: string | null;
  rxKbps?: number | null;
  txKbps?: number | null;
}

/** GPU 引擎利用率 */
export interface PerfEngineRow {
  type?: string | null;
  utilization?: number | null;
}

/** 显示适配器 */
export interface PerfGpuDetail {
  name?: string | null;
  vendor?: string | null;
  driverVersion?: string | null;
  driverDate?: string | null;
  usagePercent?: number | null;
  memoryTotal?: number | null;
  memoryUsed?: number | null;
  sharedUsed?: number | null;
  temperatureC?: number | null;
  maxTemperatureC?: number | null;
  fanPercent?: number | null;
  powerW?: number | null;
  powerLimitW?: number | null;
  coreFreqMhz?: number | null;
  maxCoreFreqMhz?: number | null;
  memFreqMhz?: number | null;
  maxMemFreqMhz?: number | null;
  directXVersion?: string | null;
  engines?: PerfEngineRow[] | null;
}

/** 电池详情 */
export interface PerfBatteryDetail {
  name?: string | null;
  percentage?: number | null;
  state?: string | null;
  voltageV?: number | null;
  fullChargeMah?: number | null;
  designMah?: number | null;
  cycleCount?: number | null;
  temperatureC?: number | null;
  manufactureDate?: string | null;
  timeToEmptySec?: number | null;
  timeToFullSec?: number | null;
  chemistry?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  serial?: string | null;
}

/** 本机性能扩展快照（perf 分区 / SSE {@code host-section} perf） */
export interface PerfSnapshot {
  source?: string | null;
  collectedAt?: string | null;
  cpu?: PerfCpuDetail | null;
  memory?: PerfMemoryDetail | null;
  disks?: PerfDiskDetail[] | null;
  gpus?: PerfGpuDetail[] | null;
  batteries?: PerfBatteryDetail[] | null;
  nets?: PerfNetDetail[] | null;
}

/** 环形历史缓冲 */
export interface PerfHist {
  cpu: PerfSample[];
  /** 内核时间（%） */
  kernel: PerfSample[];
  mem: PerfSample[];
  diskRead: PerfSample[];
  diskWrite: PerfSample[];
  netRx: PerfSample[];
  netTx: PerfSample[];
  gpu: PerfSample[];
  /** 专用显存已用（字节） */
  gpuDedicated: PerfSample[];
  /** 共享显存已用（字节） */
  gpuShared: PerfSample[];
  /** 每引擎利用率（%），键为引擎类型（3D / Copy / …） */
  gpuEngines: Record<string, PerfSample[]>;
  temp: PerfSample[];
  battery: PerfSample[];
  /** 每逻辑核一条曲线，下标即核序号 */
  core: PerfSample[][];
  /** 每逻辑核内核时间（%），下标即核序号（perf 快照的 coreKernel） */
  coreKernel: PerfSample[][];
  /** 每块物理磁盘：活动时间（%）/ 读取（KB/s）/ 写入（KB/s），下标即物理磁盘序号 */
  diskActive: PerfSample[][];
  diskReadByDisk: PerfSample[][];
  diskWriteByDisk: PerfSample[][];
  /** 每个网络接口的接收 / 发送速率（KB/s），键为接口名（与 network 分区的 displayName 对齐） */
  netRxByName: Record<string, PerfSample[]>;
  netTxByName: Record<string, PerfSample[]>;
  /** 每个采样点的时刻（用于「N 秒前」与横轴跨度） */
  times: number[];
}

interface SocketMetricPush {
  hostId?: number;
  cpu?: number;
  mem?: number;
  disk?: number;
  diskRead?: number;
  diskWrite?: number;
  netRx?: number;
  netTx?: number;
}

/** 异步取数分区（首屏与定时采样共用） */
const PERF_SECTIONS = ["disks", "network", "gpus", "batteries", "sensors", "memory-modules", "disk-io", "perf"];
/** 定时采样时重复拉取的易变分区（磁盘 / 网卡 / 内存条几乎不变） */
const VOLATILE_SECTIONS = ["batteries", "sensors", "gpus", "disk-io", "perf"];

function num(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** 取第一个非空数值（跳过 null / 非数） */
function firstNum(...values: unknown[]): number | null {
  for (const v of values) {
    const n = num(v);
    if (n != null) return n;
  }
  return null;
}

/** 取第一个 >= 0 的数值（句柄 / 计数类，-1 表示未知） */
function firstNonNeg(...values: unknown[]): number | null {
  for (const v of values) {
    const n = num(v);
    if (n != null && n >= 0) return n;
  }
  return null;
}

function pushSample(list: PerfSample[], t: number, v: number | null): void {
  list.push({ t, v });
  if (list.length > HIST_CAP) list.splice(0, list.length - HIST_CAP);
}

function errorText(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e ?? "");
  const msg = raw.replace(/^AxiosError:\s*/i, "").trim();
  if (!msg || /^[A-Z][A-Za-z]*Error$/.test(msg)) return "网络错误（无法连接服务端）";
  return msg.length > 120 ? `${msg.slice(0, 120)}…` : msg;
}

/** 把 SSE / REST 返回的 perf 数据规整为快照对象（非对象返回 null） */
function normalizeSnapshot(raw: unknown): PerfSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as PerfSnapshot;
  return {
    source: s.source ?? null,
    collectedAt: s.collectedAt ?? null,
    cpu: s.cpu && typeof s.cpu === "object" ? s.cpu : null,
    memory: s.memory && typeof s.memory === "object" ? s.memory : null,
    disks: Array.isArray(s.disks) ? s.disks : [],
    gpus: Array.isArray(s.gpus) ? s.gpus : [],
    batteries: Array.isArray(s.batteries) ? s.batteries : [],
    nets: Array.isArray(s.nets) ? s.nets : [],
  };
}

/**
 * 性能页数据 feed。
 *
 * @param hostId 当前主机标识（响应式；切换时整体重置并重新播种）
 */
export function usePerfFeed(hostId: Ref<number>) {
  const info = ref<PerfInfo>({});
  const disks = ref<PerfDiskRow[]>([]);
  const nics = ref<PerfNicRow[]>([]);
  const gpus = ref<PerfGpuRow[]>([]);
  const batteries = ref<PerfBatteryRow[]>([]);
  const sensors = ref<PerfSensorRow[]>([]);
  const memModules = ref<PerfMemModuleRow[]>([]);
  const diskIo = ref<PerfDiskIoRow[]>([]);
  /** 本机性能扩展快照（perf 分区；通道不支持时为 null） */
  const snap = ref<PerfSnapshot | null>(null);

  /** 分区业务失败原因（通道不支持 / 权限不足），失败后定时采样不再反复重试该分区 */
  const sectionErrors = reactive<Record<string, string>>({});

  const hist = reactive<PerfHist>({
    cpu: [],
    kernel: [],
    mem: [],
    diskRead: [],
    diskWrite: [],
    netRx: [],
    netTx: [],
    gpu: [],
    gpuDedicated: [],
    gpuShared: [],
    gpuEngines: {},
    temp: [],
    battery: [],
    core: [],
    coreKernel: [],
    diskActive: [],
    diskReadByDisk: [],
    diskWriteByDisk: [],
    netRxByName: {},
    netTxByName: {},
    times: [],
  });

  const loading = ref(false);
  const ready = ref(false);
  /** 首屏失败原因（整块不可用，显示重试） */
  const error = ref("");
  /** 定时采样失败原因（保留旧曲线，仅提示） */
  const staleError = ref("");
  /** perf 分区失败原因（通道不支持 / 采集代理未就绪），只用于说明，不阻塞页面 */
  const perfError = ref("");
  const refreshing = ref(false);
  /** 最近一次成功采样的时刻 */
  const sampledAt = ref(0);

  /** 采样序号：切主机后忽略在途响应 */
  let epoch = 0;
  let inFlight = false;
  let lastSampleAt = 0;
  let offSection: (() => void) | null = null;
  let offSummary: (() => void) | null = null;
  let unsubSocket: (() => void) | null = null;

  /** 采样跨度（秒）：按相邻采样间隔的中位数 × (HIST_CAP - 1) 估算，默认 2 分钟 */
  const spanSec = computed(() => {
    const t = hist.times;
    if (t.length < 2) return 120;
    const diffs: number[] = [];
    for (let i = 1; i < t.length; i++) {
      const d = (t[i] - t[i - 1]) / 1000;
      if (d > 0) diffs.push(d);
    }
    if (!diffs.length) return 120;
    diffs.sort((a, b) => a - b);
    const median = diffs[Math.floor(diffs.length / 2)];
    return Math.max(2, Math.min(3600, median)) * (HIST_CAP - 1);
  });

  /** 清空全部数据（切主机 / 重新播种） */
  function reset(): void {
    info.value = {};
    disks.value = [];
    nics.value = [];
    gpus.value = [];
    batteries.value = [];
    sensors.value = [];
    memModules.value = [];
    diskIo.value = [];
    snap.value = null;
    for (const key of Object.keys(sectionErrors)) delete sectionErrors[key];
    hist.cpu.length = 0;
    hist.kernel.length = 0;
    hist.mem.length = 0;
    hist.diskRead.length = 0;
    hist.diskWrite.length = 0;
    hist.netRx.length = 0;
    hist.netTx.length = 0;
    hist.gpu.length = 0;
    hist.gpuDedicated.length = 0;
    hist.gpuShared.length = 0;
    hist.temp.length = 0;
    hist.battery.length = 0;
    hist.times.length = 0;
    hist.core.length = 0;
    hist.coreKernel.length = 0;
    hist.diskActive.length = 0;
    hist.diskReadByDisk.length = 0;
    hist.diskWriteByDisk.length = 0;
    for (const key of Object.keys(hist.netRxByName)) delete hist.netRxByName[key];
    for (const key of Object.keys(hist.netTxByName)) delete hist.netTxByName[key];
    for (const key of Object.keys(hist.gpuEngines)) delete hist.gpuEngines[key];
    loading.value = false;
    ready.value = false;
    error.value = "";
    staleError.value = "";
    perfError.value = "";
    refreshing.value = false;
    sampledAt.value = 0;
    inFlight = false;
    lastSampleAt = 0;
  }

  /** 把一次实时画像并入当前快照（info 为主，缺项用 metrics 兜底） */
  function applyProfile(profile: { info?: Record<string, unknown>; metrics?: Record<string, unknown> } | null | undefined): void {
    const src = (profile?.info ?? {}) as Record<string, unknown>;
    const met = (profile?.metrics ?? {}) as Record<string, unknown>;
    const prev = info.value;
    const merged: PerfInfo = {
      ...prev,
      ...(src as PerfInfo),
      cpuCores: firstNum(src.cpuCores, prev.cpuCores),
      cpuPercent: firstNum(src.cpuPercent, met.cpuPercent, prev.cpuPercent),
      cpuFreqMhz: firstNum(src.cpuFreqMhz, prev.cpuFreqMhz),
      cpuTempC: firstNum(src.cpuTempC, prev.cpuTempC),
      cpuPowerW: firstNum(src.cpuPowerW, prev.cpuPowerW),
      memoryTotalMb: firstNum(src.memoryTotalMb, src.memoryMb, met.memoryTotalMb, prev.memoryTotalMb),
      memoryUsedMb: firstNum(src.memoryUsedMb, met.memoryUsedMb, prev.memoryUsedMb),
      memoryUsage: firstNum(src.memoryUsage, met.memoryPercent, prev.memoryUsage),
      cachedBytes: firstNum(src.cachedBytes, prev.cachedBytes),
      pagefileUsedMb: firstNum(src.pagefileUsedMb, prev.pagefileUsedMb),
      pagefileTotalMb: firstNum(src.pagefileTotalMb, met.pagefileTotalMb, prev.pagefileTotalMb),
      processCount: firstNonNeg(src.processCount, met.processCount, prev.processCount),
      threadCount: firstNonNeg(src.threadCount, met.threadCount, prev.threadCount),
      handleCount: firstNonNeg(src.handleCount, met.handleCount, prev.handleCount),
      uptimeSec: firstNum(src.uptimeSec, met.uptimeSec, prev.uptimeSec),
      diskReadKbs: firstNum(src.diskReadKbs, met.diskReadKbs, prev.diskReadKbs),
      diskWriteKbs: firstNum(src.diskWriteKbs, met.diskWriteKbs, prev.diskWriteKbs),
      networkRxKb: firstNum(src.networkRxKb, met.networkRxKb, prev.networkRxKb),
      networkTxKb: firstNum(src.networkTxKb, met.networkTxKb, prev.networkTxKb),
      gpuPercent: firstNum(src.gpuPercent, met.gpuPercent, prev.gpuPercent),
      gpuTempC: firstNum(src.gpuTempC, prev.gpuTempC),
      gpuPowerW: firstNum(src.gpuPowerW, prev.gpuPowerW),
      cpuCoreUsage: Array.isArray(src.cpuCoreUsage) && src.cpuCoreUsage.length
        ? (src.cpuCoreUsage as number[])
        : prev.cpuCoreUsage,
    };
    info.value = merged;
  }

  /** 追加一个采样点到全部曲线 */
  function appendSample(t: number): void {
    const i = info.value;
    const s = snap.value;
    const cpuDetail = s?.cpu ?? null;
    const gpu0 = s?.gpus?.[0] ?? null;
    const coresFromSnap = Array.isArray(cpuDetail?.coreUsage) && cpuDetail!.coreUsage!.length ? cpuDetail!.coreUsage! : null;
    const cores = (coresFromSnap ?? (Array.isArray(i.cpuCoreUsage) ? i.cpuCoreUsage : [])) as number[];
    const avgCore = cores.length ? cores.reduce((a, b) => a + (Number(b) || 0), 0) / cores.length : null;

    pushSample(hist.cpu, t, num(i.cpuPercent) ?? avgCore);
    pushSample(hist.kernel, t, num(cpuDetail?.kernelPercent));
    pushSample(hist.mem, t, num(i.memoryUsedMb));
    pushSample(hist.diskRead, t, num(i.diskReadKbs));
    pushSample(hist.diskWrite, t, num(i.diskWriteKbs));
    pushSample(hist.netRx, t, num(i.networkRxKb));
    pushSample(hist.netTx, t, num(i.networkTxKb));
    pushSample(hist.gpu, t, num(gpu0?.usagePercent) ?? num(i.gpuPercent));
    pushSample(hist.gpuDedicated, t, num(gpu0?.memoryUsed));
    pushSample(hist.gpuShared, t, num(gpu0?.sharedUsed));
    pushSample(hist.temp, t, num(i.cpuTempC));
    const snapBat = s?.batteries?.[0];
    const battery = num(snapBat?.percentage) ?? (batteries.value.length ? num(batteries.value[0]?.percentage) : null);
    pushSample(hist.battery, t, battery);

    // GPU 引擎曲线
    const engines = Array.isArray(gpu0?.engines) ? gpu0!.engines! : [];
    const seenEng = new Set<string>();
    for (const e of engines) {
      const key = String(e?.type ?? "").trim();
      if (!key) continue;
      seenEng.add(key);
      if (!hist.gpuEngines[key]) hist.gpuEngines[key] = [];
      pushSample(hist.gpuEngines[key], t, num(e.utilization));
    }
    for (const key of Object.keys(hist.gpuEngines)) {
      if (!seenEng.has(key)) pushSample(hist.gpuEngines[key], t, null);
    }

    // 每核（占用 + 内核时间）
    const kernels = (Array.isArray(cpuDetail?.coreKernel) && cpuDetail!.coreKernel!.length ? cpuDetail!.coreKernel! : []) as number[];
    const n = Math.max(cores.length, kernels.length, hist.core.length, num(i.cpuCores) ?? 0);
    for (let c = 0; c < n; c++) {
      if (!hist.core[c]) hist.core[c] = [];
      pushSample(hist.core[c], t, cores.length ? num(cores[c]) : null);
      if (!hist.coreKernel[c]) hist.coreKernel[c] = [];
      pushSample(hist.coreKernel[c], t, kernels.length ? num(kernels[c]) : null);
    }

    // 每块物理磁盘（按快照磁盘序号；本轮缺失的旧序号补 null 保持对齐）
    const diskList = Array.isArray(s?.disks) ? s!.disks! : [];
    const byIdx = new Map<number, PerfDiskDetail>();
    for (const d of diskList) {
      const idx = Number(d?.index);
      if (Number.isFinite(idx) && idx >= 0 && idx <= 15) byIdx.set(idx, d);
    }
    const maxDisk = Math.max(hist.diskActive.length, ...Array.from(byIdx.keys()).map(k => k + 1), 0);
    for (let d = 0; d < maxDisk; d++) {
      if (!hist.diskActive[d]) hist.diskActive[d] = [];
      if (!hist.diskReadByDisk[d]) hist.diskReadByDisk[d] = [];
      if (!hist.diskWriteByDisk[d]) hist.diskWriteByDisk[d] = [];
      const item = byIdx.get(d) ?? null;
      pushSample(hist.diskActive[d], t, num(item?.activePercent));
      pushSample(hist.diskReadByDisk[d], t, num(item?.readKbps));
      pushSample(hist.diskWriteByDisk[d], t, num(item?.writeKbps));
    }

    // 每个网络接口的收发速率（perf 快照 nets；本轮缺失的旧接口补 null 保持曲线对齐）
    const snapNets = Array.isArray(s?.nets) ? s!.nets! : [];
    const seenNet = new Set<string>();
    for (const n of snapNets) {
      const key = String(n?.name ?? "").trim();
      if (!key) continue;
      seenNet.add(key);
      if (!hist.netRxByName[key]) hist.netRxByName[key] = [];
      if (!hist.netTxByName[key]) hist.netTxByName[key] = [];
      pushSample(hist.netRxByName[key], t, num(n?.rxKbps));
      pushSample(hist.netTxByName[key], t, num(n?.txKbps));
    }
    for (const key of Object.keys(hist.netRxByName)) {
      if (!seenNet.has(key)) pushSample(hist.netRxByName[key], t, null);
    }
    for (const key of Object.keys(hist.netTxByName)) {
      if (!seenNet.has(key)) pushSample(hist.netTxByName[key], t, null);
    }

    hist.times.push(t);
    if (hist.times.length > HIST_CAP) hist.times.splice(0, hist.times.length - HIST_CAP);
    lastSampleAt = t;
    sampledAt.value = t;
  }

  /** 按节流间隔追加采样（推送路径默认至少间隔 1.2 秒） */
  function maybeAppend(t: number, force = false): void {
    if (!force && t - lastSampleAt < 1200) return;
    appendSample(t);
  }

  /** 把 perf 快照里比画像更新鲜的读数并回 info（供左栏 / 底栏等既有字段使用） */
  function mergeSnapshotIntoInfo(s: PerfSnapshot): void {
    const prev = info.value;
    const next: PerfInfo = { ...prev };
    const g = s.gpus?.[0];
    if (g && num(g.usagePercent) != null) next.gpuPercent = num(g.usagePercent);
    if ((!next.gpu || !String(next.gpu).trim()) && g?.name) next.gpu = String(g.name);
    if (g && num(g.temperatureC) != null) next.gpuTempC = num(g.temperatureC);
    if (g && num(g.powerW) != null) next.gpuPowerW = num(g.powerW);
    if (s.memory && num(s.memory.cacheBytes) != null) next.cachedBytes = num(s.memory.cacheBytes);
    // 处理器：快照的封装温度 / 功耗 / 当前主频补齐画像缺失项（已有值不覆盖）
    const c = s.cpu ?? null;
    if (c) {
      if (num(next.cpuTempC) == null && num(c.temperatureC) != null) next.cpuTempC = num(c.temperatureC);
      if (num(next.cpuPowerW) == null && num(c.powerW) != null) next.cpuPowerW = num(c.powerW);
      if ((num(next.cpuFreqMhz) == null || num(next.cpuFreqMhz)! <= 0)) {
        const mhz = firstNum(c.currentMhz, c.avgFreqMhz, c.baseMhz);
        if (mhz != null && mhz > 0) next.cpuFreqMhz = mhz;
      }
    }
    const cores = Array.isArray(s.cpu?.coreUsage) ? s.cpu!.coreUsage! : [];
    if (cores.length) next.cpuCoreUsage = cores;
    // 任务管理器「使用中」= 物理总量 − 可用；与快照内存构成同一口径
    const total = num(s.memory?.totalBytes);
    const avail = num(s.memory?.availableBytes);
    if (total && total > 0 && avail != null) {
      next.memoryUsedMb = Math.round(Math.max(0, total - avail) / 1048576);
      next.memoryUsage = Math.round(((Math.max(0, total - avail)) / total) * 1000) / 10;
      if (!num(next.memoryTotalMb)) next.memoryTotalMb = Math.round(total / 1048576);
    }
    info.value = next;
  }

  /** 落一个分区 */
  function applySection(section: string, data: unknown): void {
    const rows = sectionRows(data) as unknown as Record<string, unknown>[];
    switch (section) {
      case "disks":
        disks.value = rows as unknown as PerfDiskRow[];
        break;
      case "network":
        nics.value = rows as unknown as PerfNicRow[];
        break;
      case "gpus":
        gpus.value = rows as unknown as PerfGpuRow[];
        delete sectionErrors.gpus;
        break;
      case "batteries":
        batteries.value = rows as unknown as PerfBatteryRow[];
        break;
      case "sensors":
        sensors.value = rows as unknown as PerfSensorRow[];
        break;
      case "memory-modules":
        memModules.value = rows as unknown as PerfMemModuleRow[];
        break;
      case "disk-io":
        diskIo.value = rows as unknown as PerfDiskIoRow[];
        delete sectionErrors["disk-io"];
        break;
      case "perf": {
        const s = normalizeSnapshot(data);
        if (s) {
          snap.value = s;
          perfError.value = "";
          delete sectionErrors.perf;
          mergeSnapshotIntoInfo(s);
        }
        break;
      }
      default:
        break;
    }
  }

  /** 拉取一个分区；失败时记录原因（不抛出） */
  async function pullSection(section: string, myEpoch: number): Promise<void> {
    try {
      const res = await fetchHostProfileSection(hostId.value, section);
      if (myEpoch !== epoch) return;
      applySection(section, res);
    } catch (e) {
      if (myEpoch !== epoch) return;
      const msg = errorText(e);
      sectionErrors[section] = msg;
      if (section === "perf") perfError.value = msg;
    }
  }

  /** 拉一次实时画像（只并入值，采样由调用方统一追加，避免同一轮重复加点） */
  async function pullProfile(live: boolean, myEpoch: number): Promise<void> {
    const profile = await fetchHostProfile(hostId.value, { live, persist: false });
    if (myEpoch !== epoch) return;
    applyProfile(profile);
  }

  /** 首屏全量播种：实时画像 + 全部性能分区 */
  async function loadAll(): Promise<void> {
    const id = hostId.value;
    if (!id) {
      reset();
      error.value = "缺少主机标识，无法读取性能数据";
      return;
    }
    const myEpoch = ++epoch;
    reset();
    loading.value = true;
    const results = await Promise.allSettled([
      pullProfile(true, myEpoch),
      ...PERF_SECTIONS.map(sec => pullSection(sec, myEpoch)),
    ]);
    if (myEpoch !== epoch) return;
    loading.value = false;
    ready.value = true;
    const first = results[0];
    const hasData = (first && first.status === "fulfilled") || snap.value != null || disks.value.length > 0;
    if (hasData) {
      appendSample(Date.now());
    }
    if (first && first.status === "rejected" && snap.value == null) {
      error.value = errorText(first.reason);
    }
  }

  /**
   * 定时采样（由推送触发）：实时画像 + 易变分区（含 perf 快照）。
   *
   * <p>磁盘 / 网卡 / 内存条几乎不变，只在首屏与分区推送到达时更新；
   * 首屏已明确失败（通道不支持 / 权限不足）的分区不再反复重试。</p>
   */
  async function sample(): Promise<void> {
    const id = hostId.value;
    if (!id || !ready.value || inFlight) return;
    inFlight = true;
    refreshing.value = true;
    const myEpoch = epoch;
    const volatile = VOLATILE_SECTIONS.filter(sec => !sectionErrors[sec] || sec === "perf");
    try {
      const results = await Promise.allSettled([
        pullProfile(true, myEpoch),
        ...volatile.map(sec => pullSection(sec, myEpoch)),
      ]);
      if (myEpoch !== epoch) return;
      const first = results[0];
      const profileOk = first && first.status === "fulfilled";
      if (profileOk || snap.value != null) {
        maybeAppend(Date.now(), true);
      }
      if (!profileOk && snap.value == null) {
        staleError.value = errorText(first?.status === "rejected" ? first.reason : "采样失败");
      } else {
        staleError.value = "";
      }
    } finally {
      if (myEpoch === epoch) {
        inFlight = false;
        refreshing.value = false;
      }
    }
  }

  /** SSE 分区推送：直接落到对应分区 */
  function handleSectionPush(push: HostSectionPush): void {
    if (!push || push.hostId !== hostId.value) return;
    if (!["disks", "network", "gpus", "batteries", "sensors", "memory-modules", "disk-io", "perf"].includes(push.section)) return;
    if (push.data == null) return;
    applySection(push.section, push.data);
    if (push.section === "perf" && ready.value) {
      // perf 推送本身就是一份完整快照：按节流间隔补采样点（曲线与左栏随之推进）
      maybeAppend(Date.now());
    }
    // 传感器 / 电池推送也可能带来比画像更新鲜的读数：并回当前快照
    if (push.section === "sensors") {
      const temp = (sensors.value ?? []).find(s => String(s.kind ?? "").toLowerCase().includes("temp"));
      if (temp && num(temp.value) != null) info.value = { ...info.value, cpuTempC: num(temp.value) };
    }
  }

  /** SSE 资源摘要推送：时间轮每推一次 = 采一次样 */
  function handleSummaryPush(push: HostSummaryPush): void {
    if (!push || push.hostId !== hostId.value) return;
    void sample();
  }

  /** socket 主机实时指标：更新当前读数，并按 ≥2 秒间隔补采样点 */
  function handleSocketMetrics(msg: unknown): void {
    if (!ready.value) return;
    const d = ((msg as { data?: SocketMetricPush })?.data ?? msg) as SocketMetricPush;
    if (!d || num(d.hostId) !== hostId.value) return;
    const cpu = num(d.cpu);
    const mem = num(d.mem);
    const diskRead = num(d.diskRead);
    const diskWrite = num(d.diskWrite);
    const netRx = num(d.netRx);
    const netTx = num(d.netTx);
    const prev = info.value;
    const totalMb = num(prev.memoryTotalMb);
    const memUsedMb = mem != null && totalMb ? Math.round(totalMb * Math.max(0, Math.min(100, mem)) / 100) : num(prev.memoryUsedMb);
    info.value = {
      ...prev,
      cpuPercent: cpu ?? prev.cpuPercent,
      memoryUsage: mem ?? prev.memoryUsage,
      memoryUsedMb: memUsedMb ?? prev.memoryUsedMb,
      diskReadKbs: diskRead ?? prev.diskReadKbs,
      diskWriteKbs: diskWrite ?? prev.diskWriteKbs,
      networkRxKb: netRx ?? prev.networkRxKb,
      networkTxKb: netTx ?? prev.networkTxKb,
    };
    const now = Date.now();
    if (now - lastSampleAt >= 2000) appendSample(now);
  }

  onMounted(() => {
    hostAssetsSse.open();
    offSection = hostAssetsSse.onHostSection(handleSectionPush);
    offSummary = hostAssetsSse.onHostSummary(handleSummaryPush);
    const socket = useSocketService();
    unsubSocket = socket?.subscribe("monitor", "host-metrics", handleSocketMetrics) ?? null;
    void loadAll();
  });

  watch(hostId, (id, prev) => {
    if (id === prev) return;
    void loadAll();
  });

  onBeforeUnmount(() => {
    epoch += 1;
    offSection?.();
    offSection = null;
    offSummary?.();
    offSummary = null;
    unsubSocket?.();
    unsubSocket = null;
    hostAssetsSse.close();
  });

  return {
    info,
    disks,
    nics,
    gpus,
    batteries,
    sensors,
    memModules,
    diskIo,
    snap,
    sectionErrors,
    hist,
    loading,
    ready,
    error,
    staleError,
    perfError,
    refreshing,
    sampledAt,
    spanSec,
    loadAll,
  };
}
