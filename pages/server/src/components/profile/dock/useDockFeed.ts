/**
 * 底部通用栏详情数据源。
 *
 * <p>数据来源（全部真实接口，缺项保持 null，不造数）：</p>
 * <ul>
 *   <li>台账快照：{@code GET /ms/server/host/profile/{id}?live=false&persist=false}（快，含网络接口 / 内存 / 时间）；</li>
 *   <li>性能扩展快照：{@code GET /ms/server/host/profile/{id}/perf}（CPU 内核时间 / 内存已提交 / 磁盘活动与型号 / GPU）；</li>
 *   <li>网卡：{@code GET /ms/server/host/profile/{id}/network}；</li>
 *   <li>历史曲线：{@code GET /ms/server/host/profile/{id}/history}（24h 原始采样）；</li>
 *   <li>进程排行：{@code GET /ms/server/host/profile/{id}/processes?page=1&size=200}，较慢（约 10~30s），按需懒加载并缓存；</li>
 *   <li>实时画像（补 cpuName / 温度 / 频率 / 页束用量）：{@code live=true&persist=false}，较慢，后台只拉一次不阻塞栏渲染。</li>
 * </ul>
 *
 * @author CH
 * @since 4.0.0.59
 */
import { computed, reactive, watch, type Ref } from "vue";
import { fetchHostProfile, fetchHostProfileSection, sectionRows } from "../../../api/hostProfile";
import { fetchHostHistory, type HostHistoryPoint } from "../../../api/hostHistory";

export interface DockAdapter {
  /** 稳定键（网络读数 key 用 net:<key>） */
  key: string;
  /** 短标签：WLAN / 以太网 / 适配器名截断 */
  label: string;
  /** 去掉 WFP/QoS 等虚拟筛选器后缀后的显示名（弹层标题） */
  fullName: string;
  status: string;
  ipv4: string;
  speed: string;
}

export interface DockFeedState {
  loading: boolean;
  info: Record<string, any>;
  metrics: Record<string, any>;
  liveInfo: Record<string, any>;
  liveMetrics: Record<string, any>;
  perf: Record<string, any> | null;
  network: any[];
  history: HostHistoryPoint[];
  processes: any[];
  processesTotal: number;
  processesLoading: boolean;
  processesError: string;
  processesAt: number;
  errors: Record<string, string>;
  updatedAt: number;
}

function cleanErr(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e ?? "");
  return raw.replace(/^AxiosError:\s*/i, "").slice(0, 120) || "网络错误";
}

/** 去掉 Windows 上 WFP / QoS / Native WiFi 等筛选器生成的同名后缀 */
function cleanAdapterName(name: unknown): string {
  return String(name ?? "")
    .replace(/-(WFP|QoS|Native|Virtual|Packet|Virtual WiFi|LightWeight)[^-]*/gi, "")
    .replace(/\s*-\s*(WFP|QoS).*$/i, "")
    .trim();
}

function adapterLabel(fullName: string, fallback: string): string {
  if (/Wireless|Wi-?Fi|WLAN|802\.11/i.test(fullName)) return "WLAN";
  if (/Ethernet|GbE|Gigabit|以太网|PCIe GbE/i.test(fullName)) return "以太网";
  return (fullName || fallback || "网络").slice(0, 14);
}

export function useDockFeed(hostId: Ref<number | null | undefined>) {
  const state = reactive<DockFeedState>({
    loading: false,
    info: {},
    metrics: {},
    liveInfo: {},
    liveMetrics: {},
    perf: null,
    network: [],
    history: [],
    processes: [],
    processesTotal: 0,
    processesLoading: false,
    processesError: "",
    processesAt: 0,
    errors: {},
    updatedAt: 0,
  });

  let epoch = 0;
  let inFlight = false;
  let procInFlight = false;
  let lightAt = 0;

  function reset(): void {
    epoch++;
    inFlight = false;
    procInFlight = false;
    lightAt = 0;
    state.loading = false;
    state.info = {};
    state.metrics = {};
    state.liveInfo = {};
    state.liveMetrics = {};
    state.perf = null;
    state.network = [];
    state.history = [];
    state.processes = [];
    state.processesTotal = 0;
    state.processesLoading = false;
    state.processesError = "";
    state.processesAt = 0;
    state.errors = {};
    state.updatedAt = 0;
  }

  /** 网卡候选（主网卡：有 IPv4 或 UP 且不是虚拟筛选器；去重后按名称排序） */
  const adapters = computed<DockAdapter[]>(() => {
    const src: any[] = Array.isArray(state.network) && state.network.length
      ? state.network
      : (Array.isArray(state.info.networkInterfaces) ? state.info.networkInterfaces : []);
    const seen = new Set<string>();
    const out: DockAdapter[] = [];
    for (const it of src) {
      if (!it || typeof it !== "object") continue;
      const rawName = String(it.name ?? "");
      const display = String(it.displayName ?? it.name ?? "");
      const status = String(it.status ?? "").toUpperCase();
      const ipv4 = String(it.ipv4 ?? "").trim();
      const isVirtual = /WFP|QoS|Native WiFi|LightWeight|Packet Scheduler|Virtual WiFi|Native MAC|Filter/i.test(display);
      const ipv4List = ipv4.split(/[,;\s]+/).filter(Boolean);
      const hasIp = ipv4List.some(x => x !== "127.0.0.1" && !x.startsWith("169.254."));
      if (!hasIp && (status !== "UP" || isVirtual)) continue;
      if (isVirtual && !hasIp) continue;
      const full = cleanAdapterName(display) || rawName;
      const dedupeKey = `${it.mac ?? ""}|${full}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      out.push({
        key: rawName || full,
        label: adapterLabel(full, rawName),
        fullName: full,
        status,
        ipv4,
        speed: String(it.speed ?? ""),
      });
    }
    // 同短标签重名时加序号（以太网 / 以太网 2）
    const labelCount = new Map<string, number>();
    for (const a of out) labelCount.set(a.label, (labelCount.get(a.label) ?? 0) + 1);
    const labelSeen = new Map<string, number>();
    for (const a of out) {
      if ((labelCount.get(a.label) ?? 0) > 1) {
        const n = (labelSeen.get(a.label) ?? 0) + 1;
        labelSeen.set(a.label, n);
        if (n > 1) a.label = `${a.label} ${n}`;
      }
    }
    return out;
  });

  async function loadSnapshot(id: number, ep: number): Promise<void> {
    const [snapR, perfR, netR, histR] = await Promise.allSettled([
      fetchHostProfile(id, { live: false, persist: false }),
      fetchHostProfileSection(id, "perf"),
      fetchHostProfileSection(id, "network"),
      fetchHostHistory(id, { step: "raw" }),
    ]);
    if (ep !== epoch) return;
    const errs: Record<string, string> = {};
    if (snapR.status === "fulfilled") {
      const data: any = snapR.value ?? {};
      state.info = (data.info ?? {}) as Record<string, any>;
      state.metrics = (data.metrics ?? {}) as Record<string, any>;
    } else errs.snapshot = cleanErr(snapR.reason);
    if (perfR.status === "fulfilled" && perfR.value && typeof perfR.value === "object" && !Array.isArray(perfR.value)
      && ((perfR.value as any).cpu || (perfR.value as any).memory || (perfR.value as any).disks)) {
      state.perf = perfR.value as Record<string, any>;
    } else if (perfR.status === "rejected") errs.perf = cleanErr(perfR.reason);
    if (netR.status === "fulfilled") {
      const rows = sectionRows(netR.value);
      if (rows.length) state.network = rows;
    } else errs.network = cleanErr(netR.reason);
    if (histR.status === "fulfilled") {
      state.history = Array.isArray(histR.value) ? histR.value : [];
    } else errs.history = cleanErr(histR.reason);
    state.errors = errs;
    state.updatedAt = Date.now();
    lightAt = Date.now();
  }

  /** 后台补一次实时画像（慢，只拉一次；失败静默保留快照） */
  async function loadLive(id: number, ep: number): Promise<void> {
    try {
      const data: any = await fetchHostProfile(id, { live: true, persist: false });
      if (ep !== epoch) return;
      if (data?.info) state.liveInfo = data.info as Record<string, any>;
      if (data?.metrics) state.liveMetrics = data.metrics as Record<string, any>;
    } catch (e) {
      if (ep === epoch) state.errors = { ...state.errors, live: cleanErr(e) };
    }
  }

  async function refreshLight(force = false): Promise<void> {
    const id = Number(hostId.value);
    if (!Number.isFinite(id) || id <= 0) return;
    if (inFlight) return;
    if (!force && state.updatedAt && Date.now() - lightAt < 15000) return;
    inFlight = true;
    try {
      const ep = epoch;
      await loadSnapshot(id, ep);
    } finally {
      inFlight = false;
    }
  }

  /** 进程排行（懒加载，约 10~30s；缓存 30s；并发合并） */
  async function ensureProcesses(force = false): Promise<void> {
    const id = Number(hostId.value);
    if (!Number.isFinite(id) || id <= 0) return;
    if (procInFlight) return;
    if (!force && state.processes.length && Date.now() - state.processesAt < 30000) return;
    procInFlight = true;
    const ep = epoch;
    state.processesLoading = true;
    state.processesError = "";
    try {
      const res: any = await fetchHostProfileSection(id, "processes", 1, 200);
      if (ep !== epoch) return;
      const rows = sectionRows(res);
      state.processes = rows;
      state.processesTotal = Number(res?.total) || rows.length;
      state.processesAt = Date.now();
    } catch (e) {
      if (ep === epoch) state.processesError = cleanErr(e);
    } finally {
      if (ep === epoch) {
        state.processesLoading = false;
        procInFlight = false;
      }
    }
  }

  watch(hostId, (id) => {
    reset();
    const n = Number(id);
    if (!Number.isFinite(n) || n <= 0) return;
    const ep = epoch;
    state.loading = true;
    loadSnapshot(n, ep).catch(() => {}).finally(() => {
      if (ep === epoch) state.loading = false;
    });
    // 慢的实时画像延后启动，不占首屏并发
    setTimeout(() => { if (ep === epoch) void loadLive(n, ep); }, 1200);
  }, { immediate: true });

  return { state, adapters, ensureProcesses, refreshLight };
}
