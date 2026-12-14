<script setup lang="ts">
/**
 * 性能详情 · CPU。
 *
 * <p>大图是整机 CPU 占用趋势；下面两段分别是「每个逻辑核」和「处理器信息」。
 * 处理器型号、虚拟化这类通道没给的项显示「通道未提供」，不拿核数或别的字段顶替。</p>
 *
 * @author CH
 * @since 4.0.0.58
 */
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import ReChart from "@repo/ui/re-chart";
import { catsOf, clampPct, fmt1, fmtFreq, fmtUptime, type PerfModel } from "./model";

const props = defineProps<{ model: PerfModel; cpuName?: string }>();

const isDark = ref(false);
let observer: MutationObserver | null = null;
function syncTheme(): void {
  isDark.value = document.documentElement.classList.contains("dark");
}
onMounted(() => {
  syncTheme();
  observer = new MutationObserver(syncTheme);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
});
onBeforeUnmount(() => {
  observer?.disconnect();
  observer = null;
});
const chartTheme = computed<"light" | "dark">(() => (isDark.value ? "dark" : "light"));

const cores = computed<Array<{ idx: number; pct: number }>>(() => {
  const list = props.model.cpuCoreUsage;
  if (!Array.isArray(list) || !list.length) return [];
  return list.map((v, idx) => ({ idx, pct: clampPct(v) }));
});

const chartable = computed(() => props.model.cpuHist.length >= 2);

/** 处理器信息：能取到的给真值，取不到的写通道未提供 */
const specs = computed<Array<{ label: string; value: string }>>(() => {
  const m = props.model;
  return [
    { label: "处理器", value: props.cpuName?.trim() || "通道未提供" },
    { label: "内核", value: m.cpuCores ? `${m.cpuCores} 核` : "通道未提供" },
    { label: "逻辑处理器", value: m.cpuCores ? `${m.cpuCores} 个` : "通道未提供" },
    { label: "基准速度", value: fmtFreq(m.cpuFreqMhz) },
    { label: "温度", value: m.cpuTempC != null ? `${fmt1(m.cpuTempC)} ℃` : "通道未提供" },
    { label: "功耗", value: m.cpuPowerW != null ? `${fmt1(m.cpuPowerW)} W` : "通道未提供" },
    { label: "进程数", value: m.processCount != null && m.processCount > 0 ? String(m.processCount) : "通道未提供" },
    { label: "线程数", value: m.threadCount != null && m.threadCount > 0 ? String(m.threadCount) : "通道未提供" },
    { label: "句柄数", value: m.handleCount != null && m.handleCount > 0 ? String(m.handleCount) : "通道未提供" },
    { label: "正常运行时间", value: fmtUptime(m.uptimeSec) },
    { label: "虚拟化", value: "通道未提供" },
    { label: "操作系统", value: [m.osName, m.osVersion].filter(Boolean).join(" ") || "通道未提供" },
  ];
});
</script>

<template>
  <div class="pdc">
    <!-- Argus perf_head：标题（pageTitleSize=26）在左、型号在同一基线右侧 -->
    <div class="pdc-head">
      <span class="pdc-title">CPU</span>
      <span class="pdc-model">{{ cpuName?.trim() || "处理器型号未采集" }}</span>
    </div>
    <div class="pdc-bigrow">
      <b class="pdc-big pf-mono">{{ model.cpuUsage == null ? "—" : fmt1(clampPct(model.cpuUsage)) }}<small>%</small></b>
      <span class="pdc-head__meta">
        {{ model.cpuCores ? `${model.cpuCores} 个逻辑处理器` : "核数未采集" }}
        <template v-if="model.cpuFreqMhz != null"> · {{ fmtFreq(model.cpuFreqMhz) }}</template>
        <template v-if="model.cpuTempC != null"> · {{ fmt1(model.cpuTempC) }} ℃</template>
      </span>
    </div>

    <div class="pdc-chart">
      <ReChart
        v-if="chartable"
        type="area"
        :categories="catsOf(model.cpuHist.length)"
        :series="[{ name: 'CPU', data: model.cpuHist }]"
        :theme="chartTheme"
        height="168px"
        :engine-selector="false"
      />
      <p v-else class="pdc-empty">采样中，至少需要两个数据点才显示曲线</p>
    </div>

    <!-- Argus perf_stats：figures 与 specs 并排（gap 28），窄时上下堆叠（gap 20） -->
    <div class="pdc-layout">
      <section class="pdc-block pdc-block--figures">
        <header class="pdc-block__head">
          <strong>每个逻辑核的占用</strong>
          <span v-if="cores.length" class="pdc-block__hint">最高 {{ fmt1(Math.max(...cores.map(c => c.pct))) }}%</span>
        </header>
        <div v-if="cores.length" class="pdc-cores" role="img" :aria-label="`每核占用：共 ${cores.length} 核`">
          <div v-for="c in cores" :key="c.idx" class="pdc-core" :title="`核 ${c.idx}：${fmt1(c.pct)}%`">
            <i :style="{ height: Math.max(3, c.pct) + '%' }" />
            <span class="pdc-core__idx">{{ c.idx }}</span>
          </div>
        </div>
        <p v-else class="pdc-empty pdc-empty--inline">每核占用：通道未提供（该主机的采集通道只回传整机均值）</p>
      </section>

      <section class="pdc-block pdc-block--specs">
        <header class="pdc-block__head"><strong>处理器信息</strong></header>
        <dl class="pdc-specs">
          <div v-for="s in specs" :key="s.label">
            <dt>{{ s.label }}</dt>
            <dd :class="{ 'is-dim': s.value === '通道未提供' }">{{ s.value }}</dd>
          </div>
        </dl>
      </section>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use "../_profile-kit.scss";
.pdc { display: flex; flex-direction: column; gap: var(--space-2); min-height: 0; }
.pdc-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--space-4); flex-shrink: 0; margin-bottom: 0; }
.pdc-title { font-size: 26px; font-weight: 650; line-height: 1.15; color: var(--text-primary); white-space: nowrap; }
.pdc-model { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 15px; color: var(--text-tertiary); text-align: right; }
.pdc-bigrow { display: flex; align-items: baseline; justify-content: space-between; gap: var(--space-3); }
.pdc-big { font-size: 34px; font-weight: 650; line-height: 1; color: var(--text-primary); }
.pdc-big small { margin-left: 4px; font-size: var(--font-size-title); color: var(--text-secondary); }
.pdc-head__meta { font-size: var(--font-size-caption); color: var(--text-tertiary); white-space: nowrap; }
.pdc-layout { display: flex; gap: 28px; align-items: flex-start; }
.pdc-layout .pdc-block--figures { flex: 1 1 0; min-width: 0; }
.pdc-layout .pdc-block--specs { flex: 1 1 0; min-width: 0; }
@media (max-width: 900px) {
  .pdc-layout { flex-direction: column; gap: 20px; }
  .pdc-layout .pdc-block--figures, .pdc-layout .pdc-block--specs { width: 100%; }
}
.pdc-chart {
  flex: none;
  min-height: 180px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
  padding: var(--space-1) var(--space-2);
}
.pdc-empty { display: grid; place-items: center; height: 160px; margin: 0; color: var(--text-tertiary); font-size: var(--font-size-small); }
.pdc-empty--inline { height: auto; place-items: start; padding: var(--space-2) 0; }
.pdc-block { display: flex; flex-direction: column; gap: var(--space-1); }
.pdc-block__head { display: flex; align-items: center; gap: var(--space-2); color: var(--text-secondary); font-size: var(--font-size-small); }
.pdc-block__hint { margin-left: auto; color: var(--text-tertiary); font-size: var(--font-size-caption); }
.pdc-cores {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(38px, 1fr));
  gap: var(--space-2);
  padding: var(--space-2);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
}
.pdc-core { display: flex; flex-direction: column; justify-content: flex-end; align-items: center; height: 56px; gap: 2px; }
.pdc-core i { display: block; width: 100%; max-width: 26px; border-radius: 2px 2px 0 0; background: var(--metric-cpu); }
.pdc-core__idx { font-size: 10px; color: var(--text-tertiary); }
.pdc-specs {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 6px;
  margin: 0;
}
.pdc-specs > div {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: var(--space-1) var(--space-2);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--bg-container);
  min-width: 0;
}
.pdc-specs dt { font-size: 10.5px; color: var(--text-tertiary); }
.pdc-specs dd { margin: 0; font-size: var(--font-size-small); color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pdc-specs dd.is-dim { color: var(--text-tertiary); }
</style>
