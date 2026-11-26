<script setup lang="ts">
/** 每项运行资源独立成卡；曲线只读取主机真实采样，不补造历史。 */
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";
import type { EChartsOption } from "echarts";
import { getCssVar } from "@repo/utils";
import {
  getHostMetricHistory,
  type HostMetricPoint,
} from "../../../monitor/src/api";
import { usageColor, usageLabel } from "../utils/hostMetricUi";
const ReEcharts = defineAsyncComponent(() => import("@repo/ui/re-echarts"));
const props = defineProps<{
  hostId: number;
  metrics: {
    key: string;
    label: string;
    value: number | null;
    detail: string;
  }[];
  receivedAt?: number;
  collectionEnabled: boolean;
}>();
defineEmits<{ open: []; configure: [] }>();
const hours = ref(24),
  points = ref<HostMetricPoint[]>([]),
  loading = ref(false),
  error = ref("");
const revision = ref(0),
  theme = ref<"light" | "dark">("light");
let sequence = 0,
  observer: MutationObserver | undefined,
  pushed: HostMetricPoint | undefined;
const definitions = [
  {
    key: "cpu",
    label: "CPU 使用率",
    icon: "Cpu",
    token: "--metric-cpu",
    index: 1,
  },
  {
    key: "mem",
    label: "内存使用率",
    icon: "Coin",
    token: "--metric-mem",
    index: 2,
  },
  {
    key: "disk",
    label: "磁盘使用率",
    icon: "Files",
    token: "--metric-disk",
    index: 3,
  },
];
const cards = computed(() =>
  definitions.map((d) => ({
    ...d,
    ...props.metrics.find((m) => m.key === d.key),
    sampled: points.value.some((p) => p[d.index] != null),
  })),
);
async function load(): Promise<void> {
  const request = ++sequence;
  loading.value = true;
  error.value = "";
  try {
    const rows = await getHostMetricHistory(props.hostId, hours.value, {
      throwOnError: true,
    });
    if (request !== sequence) return;
    const merged = [...rows];
    if (pushed && !merged.some((p) => p[0] === pushed![0])) merged.push(pushed);
    points.value = merged
      .filter((p) => Number.isFinite(Number(p[0])))
      .sort((a, b) => a[0] - b[0]);
  } catch (e) {
    if (request === sequence)
      error.value =
        e instanceof Error && e.message ? e.message : "历史采样读取失败";
  } finally {
    if (request === sequence) loading.value = false;
  }
}
watch(
  () => props.hostId,
  () => {
    points.value = [];
    pushed = undefined;
  },
  { flush: "sync" },
);
watch([() => props.hostId, hours], load, { immediate: true });
watch(
  () => props.receivedAt,
  (timestamp) => {
    if (!timestamp) return;
    const values = definitions.map(
      (d) => props.metrics.find((m) => m.key === d.key)?.value ?? null,
    );
    pushed = [timestamp, values[0], values[1], values[2], null, null];
    points.value = [
      ...points.value.filter(
        (p) => p[0] !== timestamp && p[0] >= timestamp - hours.value * 3600_000,
      ),
      pushed,
    ];
  },
);
const options = computed<Record<string, EChartsOption>>(() => {
  void revision.value;
  const color = (token: string) => getCssVar(token).trim();
  const end = points.value[points.value.length - 1]?.[0] || Date.now();
  return Object.fromEntries(
    definitions.map((d) => [
      d.key,
      {
        animation: !window.matchMedia("(prefers-reduced-motion: reduce)")
          .matches,
        animationDuration: 0,
        animationDurationUpdate: parseFloat(color("--duration-metric")) * (color("--duration-metric").endsWith("ms") ? 1 : 1000) || 600,
        backgroundColor: "transparent",
        grid: { top: 12, right: 12, bottom: 25, left: 31 },
        tooltip: {
          trigger: "axis",
          backgroundColor: color("--bg-container"),
          borderColor: color("--border-default"),
          textStyle: { color: color("--text-primary"), fontSize: 11 },
          valueFormatter: (value) =>
            value == null ? "未采集" : `${Number(value).toFixed(1)}%`,
        },
        xAxis: {
          type: "time",
          min: end - hours.value * 3600_000,
          max: end,
          splitNumber: 2,
          axisLine: { lineStyle: { color: color("--border-default") } },
          axisTick: { show: false },
          axisLabel: {
            color: color("--text-tertiary"),
            fontSize: 9,
            hideOverlap: true,
            formatter: (timestamp) =>
              new Date(timestamp).toLocaleTimeString("zh-CN", {
                hour: "2-digit",
                minute: "2-digit",
                hour12: false,
              }),
          },
        },
        yAxis: {
          type: "value",
          min: 0,
          max: 100,
          interval: 50,
          axisLabel: {
            color: color("--text-tertiary"),
            fontSize: 9,
            formatter: "{value}%",
          },
          splitLine: {
            lineStyle: { color: color("--border-subtle"), type: "dashed" },
          },
        },
        series: [
          {
            name: d.label,
            type: "line",
            connectNulls: false,
            smooth: false,
            showSymbol: points.value.length < 3,
            symbol: "circle",
            symbolSize: 5,
            data: points.value.map((p) => [p[0], p[d.index]]),
            itemStyle: { color: color(d.token) },
            lineStyle: { color: color(d.token), width: 2 },
            areaStyle: { color: color(d.token), opacity: 0.12 },
          },
        ],
      } as EChartsOption,
    ]),
  );
});
onMounted(() => {
  const sync = () => {
    theme.value = document.documentElement.classList.contains("dark")
      ? "dark"
      : "light";
    revision.value++;
  };
  sync();
  observer = new MutationObserver(sync);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class", "style"],
  });
});
onBeforeUnmount(() => {
  sequence++;
  observer?.disconnect();
});
</script>

<template>
  <section class="resource-deck" aria-label="运行资源">
    <div class="resource-deck__tools">
      <h3><ReIcon name="Odometer" :size="17" />运行资源</h3>
      <div class="resource-ranges" role="group" aria-label="资源历史范围">
        <button
          v-for="range in [1, 6, 24]"
          :key="range"
          type="button"
          :aria-pressed="hours === range"
          @click="hours = range"
        >
          {{ range }} 小时
        </button>
      </div>
      <button class="resource-link" type="button" @click="$emit('open')">
        指标监控<ReIcon name="TopRight" :size="13" />
      </button>
    </div>
    <div class="resource-deck__cards">
      <article
        v-for="card in cards"
        :key="card.key"
        class="resource-card"
        :class="`resource-card--${card.key}`"
      >
        <div class="resource-card__heading">
          <span class="resource-card__icon"
            ><ReIcon :name="card.icon" :size="20"
          /></span>
          <h4>{{ card.label }}</h4>
          <button
            type="button"
            class="resource-link"
            :aria-label="`查看${card.label}监控`"
            @click="$emit('open')"
          >
            <ReIcon name="TopRight" :size="15" />
          </button>
        </div>
        <div class="resource-card__reading">
          <strong :style="{ color: usageColor(card.value ?? null) }"
            >{{ card.value == null ? "—" : card.value.toFixed(1)
            }}<small v-if="card.value != null">%</small></strong
          ><span :style="{ color: usageColor(card.value ?? null) }">{{
            card.value == null
              ? collectionEnabled
                ? "等待采集"
                : "采集未开启"
              : usageLabel(card.value)
          }}</span>
        </div>
        <p class="resource-card__detail">
          {{ card.detail || "尚未收到主机资源样本" }}
        </p>
        <div class="resource-card__plot" :aria-busy="loading">
          <ReEcharts
            v-if="card.sampled"
            :option="options[card.key]"
            :theme="theme"
            height="158px"
            :not-merge="true"
          />
          <div v-else class="resource-card__empty">
            <div class="resource-card__grid" aria-hidden="true">
              <span>100%</span><span>50%</span><span>0%</span>
            </div>
            <span
              ><ReIcon
                :name="loading ? 'Loading' : error ? 'Warning' : 'DataLine'"
                :size="19"
              />{{
                loading
                  ? "正在读取采样"
                  : error
                    ? "采样读取失败"
                    : "暂无历史采样"
              }}</span
            >
          </div>
        </div>
        <div class="resource-card__foot">
          <span
            >{{
              points.filter((p: HostMetricPoint) => p[card.index] != null)
                .length
            }}
            次采样 · {{ hours }} 小时</span
          ><span><i></i>{{ card.sampled ? '主机采样' : '等待主机上报' }}</span>
        </div>
      </article>
    </div>
    <div v-if="error" class="resource-deck__notice" role="status">
      <ReIcon name="Warning" :size="15" /><span>{{ error }}</span
      ><button class="resource-link" type="button" @click="load">
        重新读取
      </button>
    </div>
    <div v-else-if="!collectionEnabled" class="resource-deck__notice">
      <ReIcon name="InfoFilled" :size="15" /><span
        >开启指标采集后，资源卡片会随主机采样更新。</span
      ><button class="resource-link" type="button" @click="$emit('configure')">
        配置采集
      </button>
    </div>
  </section>
</template>

<style scoped>
.resource-deck {
  min-width: 0;
}
.resource-deck__tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
}
.resource-deck__tools h3 {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  margin: 0 auto 0 0;
  font-size: var(--font-size-body);
  font-weight: 600;
}
.resource-ranges {
  display: flex;
  padding: 3px;
  border-radius: var(--radius-md);
  background: var(--bg-fill);
}
.resource-ranges button {
  padding: var(--space-1) var(--space-2);
  min-height: var(--control-height-sm);
  border: 0;
  border-radius: var(--radius-sm);
  font: inherit;
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  background: transparent;
  cursor: pointer;
}
.resource-ranges button[aria-pressed="true"] {
  background: var(--bg-container);
  color: var(--brand-600);
  box-shadow: var(--shadow-sm);
}
.resource-link {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  padding: var(--space-1);
  background: transparent;
  border: 0;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  font: inherit;
  font-size: var(--font-size-caption);
  cursor: pointer;
}
.resource-link:hover {
  color: var(--brand-600);
  background: var(--brand-50);
}
.resource-deck__cards {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-4);
}
.resource-card {
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-lg);
  background: var(--bg-container);
  box-shadow: var(--shadow-sm);
  background-image: linear-gradient(155deg, color-mix(in srgb, var(--metric-cpu) 10%, var(--bg-container)), var(--bg-container) 42%);
}
.resource-card--mem { background-image: linear-gradient(155deg, color-mix(in srgb, var(--metric-mem) 10%, var(--bg-container)), var(--bg-container) 42%); }
.resource-card--disk { background-image: linear-gradient(155deg, color-mix(in srgb, var(--metric-disk) 10%, var(--bg-container)), var(--bg-container) 42%); }
.resource-card__heading {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-4) var(--space-4) 0;
}
.resource-card__heading h4 {
  margin: 0;
  flex: 1;
  font-size: var(--font-size-small);
  font-weight: 500;
}
.resource-card__icon {
  display: grid;
  place-items: center;
  width: var(--control-height-md);
  height: var(--control-height-md);
  border-radius: var(--radius-md);
  color: var(--metric-cpu);
  background: var(--bg-container);
  border: 1px solid color-mix(in srgb, var(--metric-cpu) 24%, var(--border-subtle));
  box-shadow: var(--shadow-sm);
}
.resource-card--mem .resource-card__icon {
  color: var(--metric-mem);
  border-color: color-mix(in srgb, var(--metric-mem) 24%, var(--border-subtle));
}
.resource-card--disk .resource-card__icon {
  color: var(--metric-disk);
  border-color: color-mix(in srgb, var(--metric-disk) 24%, var(--border-subtle));
}
.resource-card__reading {
  display: flex;
  align-items: baseline;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4) 0;
}
.resource-card__reading strong {
  font-size: var(--font-size-display);
  line-height: 1.2;
  font-weight: 600;
  letter-spacing: -0.05em;
  font-variant-numeric: tabular-nums;
  transition: color var(--duration-metric) var(--ease-out);
}
.resource-card__reading small {
  font-size: var(--font-size-small);
  font-weight: 400;
  margin-left: 3px;
}
.resource-card__reading > span {
  font-size: var(--font-size-caption);
}
.resource-card__detail {
  margin: var(--space-2) var(--space-4) var(--space-1);
  min-height: 18px;
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
}
.resource-card__plot {
  height: 158px;
  padding: var(--space-2) var(--space-3);
}
.resource-card__empty {
  position: relative;
  height: 100%;
  margin-inline: var(--space-4);
}
.resource-card__grid {
  position: absolute;
  inset: var(--space-3) 0 var(--space-5);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  color: var(--text-tertiary);
  font-size: 9px;
}
.resource-card__grid span {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.resource-card__grid span::after {
  content: "";
  flex: 1;
  border-top: 1px dashed var(--border-subtle);
}
.resource-card__empty > span {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
}
.resource-card__foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-4);
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-elevated);
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
}
.resource-card__foot > span:last-child { display: inline-flex; align-items: center; gap: var(--space-1); }
.resource-card__foot i { width: 4px; height: 4px; border-radius: var(--el-radius-full); background: var(--metric-cpu); }
.resource-card--mem .resource-card__foot i { background: var(--metric-mem); }
.resource-card--disk .resource-card__foot i { background: var(--metric-disk); }
.resource-deck__notice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  margin-top: var(--space-3);
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
}
.resource-deck__notice > button {
  margin-left: auto;
}
button:focus-visible {
  outline: 2px solid var(--brand-500);
  outline-offset: 2px;
}
@container (max-width: 680px) {
  .resource-deck__cards {
    grid-template-columns: 1fr;
  }
  .resource-card__plot {
    height: 158px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .resource-card__reading strong {
    transition: none;
  }
}
</style>
