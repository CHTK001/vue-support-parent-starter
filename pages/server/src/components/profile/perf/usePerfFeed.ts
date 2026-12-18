/**
 * 性能页数据源（后台时间轮推送驱动，前端不自建定时器）。
 *
 * <p>取数口径：</p>
 * <ul>
 *   <li>首屏：{@code GET /ms/server/host/profile/{id}?live=true&persist=false} 取实时画像，
 *       并行拉一次分区（磁盘 / 网卡 / GPU / 电池 / 传感器 / 内存条 / 磁盘 IO）；</li>
 *   <li>之后：订阅主机资产全局 SSE —— {@code host-summary}（时间轮按配置间隔推送）每来一条
 *       就对当前主机采一次样（实时画像 + 易变分区），{@code host-section} 到达则直接落到对应分区；</li>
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

/** 环形历史缓冲 */
export interface PerfHist {
  cpu: PerfSample[];
  mem: PerfSample[];
  diskRead: PerfSample[];
  diskWrite: PerfSample[];
  netRx: PerfSample[];
  netTx: PerfSample[];
  gpu: PerfSample[];
  temp: PerfSample[];
  battery: PerfSample[];
  /** 每逻辑核一条曲线，下标即核序号 */
  core: PerfSample[][];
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

function num(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** 取第一个非空数值（跳过 null / 非数）；-1 之类哨兵由调用方再用 valid 过滤 */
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

  /** 分区业务失败原因（通道不支持 / 权限不足），失败后定时采样不再反复重试该分区 */
  const sectionErrors = reactive<Record<string, string>>({});

  const hist = reactive<PerfHist>({
    cpu: [],
    mem: [],
    diskRead: [],
    diskWrite: [],
    netRx: [],
    netTx: [],
    gpu: [],
    temp: [],
    battery: [],
    core: [],
    times: [],
  });

  const loading = ref(false);
  const ready = ref(false);
  /** 首屏失败原因（整块不可用，显示重试） */
  const error = ref("");
  /** 定时采样失败原因（保留旧曲线，仅提示） */
  const staleError = ref("");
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
    for (const key of Object.keys(sectionErrors)) delete sectionErrors[key];
    for (const key of Object.keys(hist) as Array<keyof PerfHist>) {
      (hist[key] as unknown[]).length = 0;
    }
    loading.value = false;
    ready.value = false;
    error.value = "";
    staleError.value = "";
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
    pushSample(hist.cpu, t, num(i.cpuPercent));
    pushSample(hist.mem, t, num(i.memoryUsedMb));
    pushSample(hist.diskRead, t, num(i.diskReadKbs));
    pushSample(hist.diskWrite, t, num(i.diskWriteKbs));
    pushSample(hist.netRx, t, num(i.networkRxKb));
    pushSample(hist.netTx, t, num(i.networkTxKb));
    pushSample(hist.gpu, t, num(i.gpuPercent));
    pushSample(hist.temp, t, num(i.cpuTempC));
    const battery = batteries.value.length ? num(batteries.value[0]?.percentage) : null;
    pushSample(hist.battery, t, battery);

    const cores = Array.isArray(i.cpuCoreUsage) ? i.cpuCoreUsage : [];
    const n = Math.max(cores.length, hist.core.length, num(i.cpuCores) ?? 0);
    for (let c = 0; c < n; c++) {
      if (!hist.core[c]) hist.core[c] = [];
      pushSample(hist.core[c], t, cores.length ? num(cores[c]) : null);
    }
    hist.times.push(t);
    if (hist.times.length > HIST_CAP) hist.times.splice(0, hist.times.length - HIST_CAP);
    lastSampleAt = t;
    sampledAt.value = t;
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
      sectionErrors[section] = errorText(e);
    }
  }

  /** 拉一次实时画像并落采样点 */
  async function pullProfile(live: boolean, myEpoch: number): Promise<void> {
    const profile = await fetchHostProfile(hostId.value, { live, persist: false });
    if (myEpoch !== epoch) return;
    applyProfile(profile);
    appendSample(Date.now());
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
    const sections = ["disks", "network", "gpus", "batteries", "sensors", "memory-modules", "disk-io"];
    const results = await Promise.allSettled([
      pullProfile(true, myEpoch),
      ...sections.map(sec => pullSection(sec, myEpoch)),
    ]);
    if (myEpoch !== epoch) return;
    loading.value = false;
    ready.value = true;
    const first = results[0];
    if (first && first.status === "rejected") {
      error.value = errorText(first.reason);
    }
  }

  /**
   * 定时采样（由推送触发）：实时画像 + 易变分区。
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
    const volatile: string[] = ["batteries", "sensors"];
    if (!sectionErrors.gpus) volatile.push("gpus");
    if (!sectionErrors["disk-io"]) volatile.push("disk-io");
    try {
      const results = await Promise.allSettled([
        pullProfile(true, myEpoch),
        ...volatile.map(sec => pullSection(sec, myEpoch)),
      ]);
      if (myEpoch !== epoch) return;
      const first = results[0];
      if (first && first.status === "rejected") {
        staleError.value = errorText(first.reason);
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
    if (!["disks", "network", "gpus", "batteries", "sensors", "memory-modules", "disk-io"].includes(push.section)) return;
    if (push.data == null) return;
    applySection(push.section, push.data);
    // 传感器 / 电池 / GPU 推送也可能带来比画像更新鲜的读数：并回当前快照（不另造采样点）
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
    sectionErrors,
    hist,
    loading,
    ready,
    error,
    staleError,
    refreshing,
    sampledAt,
    spanSec,
    loadAll,
  };
}
