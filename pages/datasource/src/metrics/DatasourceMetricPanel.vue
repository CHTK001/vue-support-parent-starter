<template>
  <div class="ds-metrics" :class="{ 'is-embedded': embedded }">
    <div v-if="!embedded" class="ds-metrics__head">
      <h3 class="ds-metrics__title">指标监控</h3>
      <span class="ds-metrics__conn" :class="statusClass">{{ statusText }}</span>
      <span class="ds-metrics__tunnel">{{ tunneledText }}</span>
      <span class="ds-metrics__spacer" />
      <span class="ds-metrics__stream" :class="streamClass">{{ streamText }}</span>
    </div>

    <!-- 指标卡：第一行 3 列（建连/会话延迟 + 连接数），第二行 2 列（活跃线程 + 实例内存）。
         CPU 卡取的是 SQL 侧负载近似（活跃线程），内存卡是 performance_schema 统计的
         MySQL 进程内部内存——两者口径都在卡上如实标注，不冒充宿主机 CPU/内存。 -->
    <div v-if="!embedded" class="ds-metrics__cards">
      <div class="ds-metrics__card">
        <span class="ds-metrics__card-label">建连延迟</span>
        <span class="ds-metrics__card-value mono">{{ connectText }}</span>
      </div>
      <div class="ds-metrics__card">
        <span class="ds-metrics__card-label">会话延迟</span>
        <span class="ds-metrics__card-value mono">{{ sessionText }}</span>
      </div>
      <div class="ds-metrics__card">
        <span class="ds-metrics__card-label">连接数</span>
        <span class="ds-metrics__card-value mono">{{ connectionText }}</span>
      </div>
      <div class="ds-metrics__card">
        <span class="ds-metrics__card-label">CPU <i>· 活跃线程</i></span>
        <span class="ds-metrics__card-value mono">{{ threadsText }}</span>
      </div>
      <div class="ds-metrics__card">
        <span class="ds-metrics__card-label">内存 <i>· 实例</i></span>
        <span class="ds-metrics__card-value mono">{{ memoryText }}</span>
      </div>
    </div>

    <p v-if="hint" class="ds-metrics__hint">{{ hint }}</p>

    <div v-if="points.length" class="ds-metrics__chart">
      <ReCharts
        class="ds-metrics__multiples"
        type="multiples"
        :multiples="multiples ?? undefined"
        :height="embedded ? '100%' : '360px'"
      />
      <p v-if="!embedded" class="ds-metrics__foot">
        共 {{ points.length }} 个采样点<span v-if="intervalSec">
          · 采样间隔约 {{ Math.round(intervalSec) }}s</span
        ><span v-if="points.length && points[points.length - 1]?.time">
          · 最新 {{ formatTime(points[points.length - 1]?.time) }}</span
        >
      </p>
    </div>
    <div v-else class="ds-metrics__empty" :class="{ 'is-compact': embedded }">
      <ReEmpty :description="emptyText" :image-size="embedded ? 48 : 80" />
      <p v-if="embedded" class="ds-metrics__empty-hint">采集启动后将自动显示趋势；可先点右上角「测试连接」刷新当前值。</p>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * 数据源监控指标面板：状态胶囊 + 延迟/连接数/连通性的多指标趋势。
 *
 * <p>趋势图走 ReChart 的 <code>multiples</code> 面板：四行共享同一条时间轴与
 * 十字准线，悬停一次就能读到同一时刻的建连延迟、会话延迟、连接数与连通性；
 * 失败采样以事件标贯穿所有行。相比两张各自坐标轴的图，读数不再需要来回对。</p>
 *
 * <p><strong>采集是「有人看才采」</strong>，这一点必须让用户看得见，
 * 否则「打开页面图是空的」会被当成故障。所以无数据时显示的是后端给的
 * {@code message}（说明为什么空、什么时候会有），不是一句「暂无数据」。</p>
 *
 * <p><strong>SSE 与趋势查询的分工</strong>：趋势接口给首屏历史，SSE 给增量。
 * 反过来（首屏等 SSE）会让页面上半秒是空白；只用 SSE（不带历史）
 * 则切回看过的数据源时又要重新等采集。</p>
 *
 * @author CH
 * @since 4.0.0.43
 */
import { computed, onMounted, ref, toRef, watch } from "vue";
import ReEmpty from "@repo/ui/re-empty";
import ReCharts from "@repo/ui/re-charts";
import type { MultiplesEvent, MultiplesSeries, ReChartMultiplesData } from "@repo/ui/re-charts";
import { useDatasourceMetricStream, type MetricStreamState } from "./useDatasourceMetricStream";
import { formatBytes } from "@repo/utils";
import {
  fetchDatasourceMetricTrend,
  type DatasourceMetricPoint,
  type DatasourceMetricPush,
} from "../api";

const props = defineProps<{
  /** 数据源 ID；为空时不采集也不显示 */
  datasourceId?: number;
  /**
   * 嵌入模式：概览页签的面板里只放图表本体。
   *
   * <p>概览已有统计卡承担「连通性/延迟」的当前值展示，嵌入时隐藏顶部
   * 状态胶囊与页脚，避免同一屏出现两份一样的数字。</p>
   */
  embedded?: boolean;
}>();

const emit = defineEmits<{
  /**
   * 最新采样点（含服务器指标）。随趋势首屏或 SSE 窗口更新而发出，
   * 供概览页的趋势下方「其它信息」面板消费同一个数据源。
   */
  (e: "latest", point: DatasourceMetricPoint | null): void;
}>();

const points = ref<DatasourceMetricPoint[]>([]);
/** 后端给的说明文案；无数据时说明原因，有数据时为 null */
const note = ref<string | null>(null);
/** 最近一次采集结果，用于顶部胶囊 */
const latest = ref<DatasourceMetricPush | null>(null);
/** 实际使用的采样间隔（秒），抽稀后与请求值不同，展示要用后端报的那个 */
const intervalSec = ref<number | null>(null);
const loadError = ref<string | null>(null);

const idRef = toRef(props, "datasourceId");

/**
 * 拉首屏历史。
 *
 * <p>失败不抛到界面：把 error 混进 note 就够了 —— 这一页不是「操作」页，
 * 拉不到历史不该弹一个红色的 toast 把用户从正在做的事里拽走。</p>
 */
async function loadTrend(): Promise<void> {
  const id = idRef.value;
  // 0 是宿主默认主数据源（应用主库）的合法哨兵，只有真正缺省才跳过
  if (id === undefined || id === null) {
    points.value = [];
    note.value = null;
    latest.value = null;
    return;
  }
  loadError.value = null;
  try {
    const trend = await fetchDatasourceMetricTrend(id);
    points.value = trend?.points ?? [];
    note.value = trend?.message ?? null;
    intervalSec.value = trend?.interval ?? null;
  } catch (e) {
    loadError.value = e instanceof Error ? e.message : String(e);
    points.value = [];
    note.value = null;
  }
}

const { state, lastPushAt, close } = useDatasourceMetricStream(idRef, {
  onPush: push => {
    latest.value = push;
    // 采集失败时后端会推 success=null 并带上原因：那条原因要留在页面上，
    // 否则曲线停在旧点上，用户看到的是「一切正常」而实际是「已经测不出来了」
    if (push.message && push.success === null) {
      note.value = push.message;
    }
  },
  onPoints: incoming => {
    points.value = incoming;
  },
});

// 切换数据源：重新拉历史、清掉上一家的状态胶囊。
// 注意不 close()——useDatasourceMetricStream 内部按 id 自己重连，
// 这里再关一次会把刚建好的连接掐掉。
watch(idRef, () => {
  // 切换数据源时把上一个的胶囊与「最近更新」清掉：
  // 留着会让新数据源在首次推送之前显示上一个数据源的连通性与时间戳，
  // 那比显示「未判定」危险得多 —— 用户会以为刚查过且一切正常。
  latest.value = null;
  lastPushAt.value = null;
  intervalSec.value = null;
  void loadTrend();
});

// 最新点给概览页的「其它信息」面板；切数据源/清空时补发 null，避免残留上一家指标
watch(points, (v) => emit("latest", v.length ? v[v.length - 1] : null));

onMounted(loadTrend);

const statusText = computed(() => {
  const s = latest.value?.success;
  if (s === null || s === undefined) {
    return "未判定";
  }
  return s ? "连通" : "不通";
});

const statusClass = computed(() => {
  const s = latest.value?.success;
  if (s === null || s === undefined) {
    return "is-unknown";
  }
  return s ? "is-ok" : "is-bad";
});

const connectText = computed(() => {
  const v = latest.value?.connectLatencyMs;
  return v === null || v === undefined ? "—" : `${v} ms`;
});

const sessionText = computed(() => {
  const v = latest.value?.sessionLatencyMs;
  return v === null || v === undefined ? "—" : `${v} ms`;
});

/** 未判定时写「—」而不是「直连」：没测出来就不能断言它没走隧道 */
const tunneledText = computed(() => {
  const t = latest.value?.tunneled;
  if (t === null || t === undefined) {
    return "—";
  }
  return t ? "SSH 隧道" : "直连";
});

/** 连接数：从本次推送的 connectionCount 取（首屏历史点也能兜底） */
const connectionText = computed(() => {
  let v = latest.value?.connectionCount;
  if (v === null || v === undefined) {
    v = points.value.length ? points.value[points.value.length - 1]?.connectionCount ?? null : null;
  }
  return v === null || v === undefined ? "—" : `${v}`;
});

/** CPU 卡：活跃线程数（SQL 侧负载近似，MySQL 协议不暴露宿主机 CPU） */
const threadsText = computed(() => {
  const s = latest.value?.serverStats;
  let v = s?.threadsRunning ?? null;
  if (v === null || v === undefined) {
    const tail = points.value.length ? points.value[points.value.length - 1]?.serverStats : null;
    v = tail?.threadsRunning ?? null;
  }
  return v === null || v === undefined ? "—" : `${v} 线程`;
});

/** 内存卡：MySQL 进程内部内存（performance_schema InnoDB 事件合计，非宿主机内存） */
const memoryText = computed(() => {
  const s = latest.value?.serverStats;
  let v = s?.memoryBytes ?? null;
  if (v === null || v === undefined) {
    const tail = points.value.length ? points.value[points.value.length - 1]?.serverStats : null;
    v = tail?.memoryBytes ?? null;
  }
  return formatBytes(v, { maxUnit: "TB", grouping: true });
});

/** 采样时刻格式化；解析不了就原样返回，不吞成「—」（原样更利于排查） */
function formatTime(time: string): string {
  const v = Date.parse(time);
  return Number.isNaN(v) ? time : new Date(v).toLocaleString("zh-CN", { hour12: false });
}

const streamLabel = (s: MetricStreamState): string => {
  switch (s) {
    case "open":
      return "实时中";
    case "connecting":
      return "连接中";
    case "error":
      return "重连中";
    default:
      return "未连接";
  }
};

const streamText = computed(() => {
  const at = lastPushAt.value;
  return at ? `${streamLabel(state.value)} · 最近更新 ${at}` : streamLabel(state.value);
});

const streamClass = computed(() => `is-${state.value}`);

const hint = computed(() => {
  if (loadError.value) {
    return `首屏历史加载失败：${loadError.value}`;
  }
  return note.value;
});

const emptyText = computed(() => {
  if (loadError.value) {
    return "首屏历史加载失败";
  }
  if (note.value) {
    return note.value;
  }
  return "正在等待第一次采集（约 1 分钟内）";
});

/** 采样时刻 → HH:mm / HH:mm:ss（刻度与悬停标题共用；解析不了原样返回，不吞成 —） */
function formatClock(time: string, withSeconds = false): string {
  const v = Date.parse(time);
  if (Number.isNaN(v)) {
    return time;
  }
  const d = new Date(v);
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return withSeconds ? `${hm}:${String(d.getSeconds()).padStart(2, "0")}` : hm;
}

/** 数值只认真实数字；null / NaN 一律当缺测，交给图表断线或显示「—」 */
function metricValue(v: number | null | undefined): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/**
 * 指标点 → ReChart「小型多指标」契约。
 *
 * <p>四行分别是建连延迟、会话延迟、连接数、连通性：前三行是连续量，连通性是
 * 0/1 的二值量，用柱行表示「这一格测得通/不通」，`success === null`（未判定）
 * 保持缺口，不画成失败。失败采样另以事件标贯穿所有行，能与延迟曲线对齐着看。</p>
 *
 * <p>对比期：趋势接口只给「近 N 小时」，没有上一窗口的数据，因此不给
 * `previous` —— 组件据此隐藏对比开关，不拿本期的前半段冒充对比期。</p>
 *
 * <p>性能：单次遍历同时产出四条值数组、失败事件与分钟刻度。旧写法每条序列各 `map`
 * 一遍、刻度再 `map` 并用 `new Set` 判重，一次 SSE 刷新要扫近六遍并建多个临时数组与一张
 * 哈希表。点序列由后端按 `createTime` 升序返回，同一分钟只可能出现在相邻点，故用相邻比较
 * 判重即可省掉整张 Set；仅当确有重复时才补一遍带秒的刻度。</p>
 */
const multiples = computed<ReChartMultiplesData | null>(() => {
  const pts = points.value;
  const n = pts.length;
  if (!n) {
    return null;
  }
  const connectValues = new Array<number | null>(n);
  const sessionValues = new Array<number | null>(n);
  const connectionValues = new Array<number | null>(n);
  const healthValues = new Array<number | null>(n);
  const labels = new Array<string>(n);
  const events: MultiplesEvent[] = [];
  let dupMinute = false;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    connectValues[i] = metricValue(p.connectLatencyMs);
    sessionValues[i] = metricValue(p.sessionLatencyMs);
    connectionValues[i] = metricValue(p.connectionCount);
    healthValues[i] = p.success === null ? null : p.success ? 1 : 0;
    if (p.success === false) {
      events.push({ index: i, label: "失败", color: "var(--status-error)" });
    }
    const minute = formatClock(p.time);
    if (i > 0 && minute === labels[i - 1]) {
      dupMinute = true;
    }
    labels[i] = minute;
  }
  if (dupMinute) {
    for (let i = 0; i < n; i++) {
      labels[i] = formatClock(pts[i].time, true);
    }
  }
  const series: MultiplesSeries[] = [
    {
      key: "connect",
      label: "建连延迟",
      values: connectValues,
      kind: "area",
      format: "ms",
      goodWhen: "down",
      zeroBased: true,
      color: "var(--metric-db)",
    },
    {
      key: "session",
      label: "会话延迟",
      values: sessionValues,
      kind: "line",
      format: "ms",
      goodWhen: "down",
      zeroBased: true,
      color: "var(--metric-net)",
    },
    {
      key: "connections",
      label: "连接数",
      values: connectionValues,
      kind: "line",
      format: "integer",
      goodWhen: "up",
      zeroBased: true,
      color: "var(--metric-redis)",
    },
    {
      key: "health",
      label: "连通性",
      values: healthValues,
      kind: "bar",
      format: "percent",
      goodWhen: "up",
      color: "var(--status-success)",
    },
  ];
  return {
    title: "指标趋势",
    subtitle: `共 ${n} 个采样点${intervalSec.value ? ` · 约 ${Math.round(intervalSec.value)}s 一次` : ""}`,
    labels,
    series,
    events,
  };
});

defineExpose({ close });
</script>

<style scoped lang="scss">
.ds-metrics {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
}

.ds-metrics__head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--border-subtle, var(--el-border-color-lighter));
}

.ds-metrics__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.ds-metrics__conn {
  font-size: 12px;
  font-weight: 600;

  &.is-ok {
    color: var(--status-success, var(--el-color-success));
  }

  &.is-bad {
    color: var(--status-error, var(--el-color-danger));
  }

  &.is-unknown {
    color: var(--el-text-color-secondary);
    font-weight: 400;
  }
}

.ds-metrics__tunnel {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.ds-metrics__spacer {
  flex: 1 1 auto;
}

.ds-metrics__stream {
  font-size: 12px;
  color: var(--el-text-color-secondary);

  &.is-open {
    color: var(--status-success, var(--el-color-success));
  }

  &.is-error {
    color: var(--status-warning, var(--el-color-warning));
  }
}

/* 指标卡：第一行 3 列、第二行 2 列。网格 3 列铺开，第五张起自动换行占前两格，
   第二行正好两张。窄屏降到 2 列，小于 380px 单列。 */
.ds-metrics__cards {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  margin-top: 12px;
}

.ds-metrics__card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding: 10px 12px;
  border: 1px solid var(--border-subtle, var(--el-border-color-lighter));
  border-radius: 10px;
  background: var(--bg-container);
}

.ds-metrics__card-label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;

  i {
    font-style: normal;
    color: var(--el-text-color-tertiary, var(--el-text-color-secondary));
  }
}

.ds-metrics__card-value {
  font-size: clamp(15px, 1.1rem + 0.4vw, 19px);
  font-weight: 600;
  color: var(--el-text-color-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.ds-metrics__hint {
  margin: 10px 0 0;
  font-size: 12px;
  line-height: 1.7;
  color: var(--el-text-color-secondary);
}

.ds-metrics__chart {
  margin-top: 8px;
  min-height: 0;
}

/* 嵌入概览时图表吃满剩余高度：ReChart 根节点按 100% 高度渲染，外层必须给出确定高度 */
.ds-metrics__multiples {
  flex: 1 1 auto;
  min-height: 0;
  width: 100%;
}

/* 嵌入模式：图占满面板剩余高度，而不是固定 200px 后底下留白 */
.ds-metrics.is-embedded .ds-metrics__chart {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
}

/* 图表脚注：点数/间隔/最新时刻。写清楚是必要的 —— 后端抽稀后返回的点不是原始
   采样数，不标出来用户会以为「中间丢数据」是 bug */
.ds-metrics__foot {
  margin: 6px 0 0;
  font-size: 12px;
  color: var(--el-text-color-tertiary, var(--el-text-color-secondary));
}

/* 与另两个页签等高：占位时吃满可用高度并居中，否则切页签内容区会跳 */
.ds-metrics__empty {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  align-items: center;
  justify-content: center;
  padding: 24px 0;
}
/* 嵌入概览：空态紧凑收敛，不再用整页高度撑满趋势面板 */
.ds-metrics__empty.is-compact {
  flex: none;
  min-height: 120px;
  padding: 12px 0;
  flex-direction: column;
  gap: 4px;
}
.ds-metrics__empty-hint {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  text-align: center;
}

/* 指标卡响应式：容器不够宽时降列数，数值字号按容器宽度缩放（clamp） */
@media (max-width: 1180px) {
  .ds-metrics__cards {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 520px) {
  .ds-metrics__cards {
    grid-template-columns: 1fr;
  }
  .ds-metrics__card-value {
    font-size: 16px;
  }
}
</style>