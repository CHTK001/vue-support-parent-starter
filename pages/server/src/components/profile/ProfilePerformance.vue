<script setup lang="ts">
/**
 * 主机性能页 —— 按 Argus `performance.rs` 像素级复刻。
 *
 * <p>结构（与源码一一对应）：</p>
 * <ul>
 *   <li>vitals 带：`vitalsHeight=128`，五个读数并排（label 12 / value 20 / note 12）；</li>
 *   <li>`perf_head`：`pageTitleSize=26` 标题 + 右侧 15px 型号（`mb 14`）；</li>
 *   <li>`card_frame`：`pt14 / px16 / pb16`、1px `stroke`、圆角 8、底色 `layer`；</li>
 *   <li>`perf_stats`：figures 网格（`STAT_MIN=120`，gap 20×14）与 specs 并排（`STATS_GAP=28`），
 *       窄宽度堆叠（`STACK_GAP=20`）；读数 `metricSize=20` + 单位 13 + 备注 12。</li>
 * </ul>
 *
 * <p>颜色全部取 `--argus-*` 令牌（tokens.css 自 Argus `theme.json` 下沉），页面不自造色值。
 * 数据只消费宿主传入的 `PerfModel`；通道缺失写「通道未提供」，不伪造。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import ReChart from "@repo/ui/re-chart";
import { clampPct, fmt1, fmtMb, fmtRate, type PerfModel } from "./perf-detail/model";

const props = withDefaults(defineProps<{ model: PerfModel; cpuName?: string }>(), { cpuName: "" });

const isDark = ref(false);
let observer: MutationObserver | null = null;
/** Argus 指标色（canvas 不认 CSS 变量，这里取解析后的实色；明暗切换时重取） */
const palette = ref({ cpu: "", mem: "", io: "", net: "", gpu: "" });
function readPalette(): void {
  const cs = getComputedStyle(document.documentElement);
  const pick = (name: string) => cs.getPropertyValue(name).trim();
  palette.value = {
    cpu: pick("--argus-cpu"),
    mem: pick("--argus-mem"),
    io: pick("--argus-io"),
    net: pick("--argus-net"),
    gpu: pick("--argus-gpu"),
  };
}
function syncTheme(): void {
  isDark.value = document.documentElement.classList.contains("dark");
  readPalette();
}
onMounted(() => {
  syncTheme();
  observer = new MutationObserver(syncTheme);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
});
onBeforeUnmount(() => observer?.disconnect());
const chartTheme = computed<"light" | "dark">(() => (isDark.value ? "dark" : "light"));

function catsOf(len: number): string[] {
  return Array.from({ length: len }, (_, i) => String(i + 1));
}
function fmtFreq(mhz: number | null | undefined): string {
  if (mhz == null || !Number.isFinite(mhz) || mhz <= 0) return "—";
  return mhz >= 1000 ? `${Math.round(mhz / 10) / 100} GHz` : `${Math.round(mhz)} MHz`;
}

interface Stat { title: string; value: string; unit?: string; note?: string }
interface Spec { label: string; value: string }

const m = computed(() => props.model);

const cpuStats = computed<Stat[]>(() => [{
  title: "CPU",
  value: m.value.cpuUsage == null ? "—" : fmt1(clampPct(m.value.cpuUsage)),
  unit: m.value.cpuUsage == null ? undefined : "%",
  note: m.value.cpuCores ? `${m.value.cpuCores} 个逻辑核` : "核数未采集",
}]);
const memStats = computed<Stat[]>(() => [{
  title: "内存",
  value: m.value.memUsedMb != null ? fmtMb(m.value.memUsedMb) : (m.value.memPercent == null ? "—" : fmt1(clampPct(m.value.memPercent))),
  unit: m.value.memTotalMb ? `/ ${fmtMb(m.value.memTotalMb)}` : undefined,
  note: m.value.memPercent == null ? "使用率未采集" : `使用率 ${fmt1(clampPct(m.value.memPercent))}%`,
}]);
const diskStats = computed<Stat[]>(() => [{
  title: "磁盘",
  value: fmtRate(m.value.diskReadKbs),
  note: `写入 ${fmtRate(m.value.diskWriteKbs)}`,
}]);
const netStats = computed<Stat[]>(() => [{
  title: "网络",
  value: fmtRate(m.value.netRxKb),
  note: `发送 ${fmtRate(m.value.netTxKb)}`,
}]);
const gpuStats = computed<Stat[]>(() => [{
  title: "GPU",
  value: m.value.gpuPercent == null ? "—" : fmt1(clampPct(m.value.gpuPercent)),
  unit: m.value.gpuPercent == null ? undefined : "%",
  note: m.value.gpuText?.trim() ? m.value.gpuText : "型号未采集",
}]);

const cpuSpecs = computed<Spec[]>(() => [
  { label: "处理器", value: props.cpuName?.trim() || "通道未提供" },
  { label: "内核", value: m.value.cpuCores ? `${m.value.cpuCores} 核` : "通道未提供" },
  { label: "基准速度", value: fmtFreq(m.value.cpuFreqMhz) },
  { label: "温度", value: m.value.cpuTempC != null ? `${fmt1(m.value.cpuTempC)} ℃` : "通道未提供" },
  { label: "功耗", value: m.value.cpuPowerW != null ? `${fmt1(m.value.cpuPowerW)} W` : "通道未提供" },
]);
const memSpecs = computed<Spec[]>(() => [
  { label: "总量", value: m.value.memTotalMb ? fmtMb(m.value.memTotalMb) : "通道未提供" },
  { label: "分页缓冲", value: m.value.pagefileTotalMb ? `${Math.round(m.value.pagefileUsedMb ?? 0)} / ${Math.round(m.value.pagefileTotalMb)} MB` : "通道未提供" },
  { label: "已缓存", value: "通道未提供" },
  { label: "提交内存", value: "通道未提供" },
]);
const diskSpecs = computed<Spec[]>(() => [
  { label: "使用率", value: m.value.diskPercent == null ? "通道未提供" : `${fmt1(clampPct(m.value.diskPercent))}%` },
  { label: "单盘明细", value: "见「磁盘」分区" },
]);
const netSpecs = computed<Spec[]>(() => [
  { label: "合计口径", value: "全机合计" },
  { label: "每进程收发", value: "通道未提供" },
]);
const gpuSpecs = computed<Spec[]>(() => [
  { label: "型号", value: m.value.gpuText?.trim() || "通道未提供" },
  { label: "温度", value: m.value.gpuTempC != null ? `${fmt1(m.value.gpuTempC)} ℃` : "通道未提供" },
  { label: "功耗", value: m.value.gpuPowerW != null ? `${fmt1(m.value.gpuPowerW)} W` : "通道未提供" },
]);

const cores = computed<Array<{ idx: number; pct: number }>>(() => {
  const list = m.value.cpuCoreUsage;
  if (!Array.isArray(list) || !list.length) return [];
  return list.map((v, idx) => ({ idx, pct: clampPct(v) }));
});

const cpuChartable = computed(() => m.value.cpuHist.length >= 2);
const memChartable = computed(() => m.value.memHist.length >= 2);
const diskChartable = computed(() => m.value.diskReadHist.length >= 2 || m.value.diskWriteHist.length >= 2);
const netChartable = computed(() => m.value.netRxHist.length >= 2 || m.value.netTxHist.length >= 2);

/** vitals 带：与 Argus vitals.rs 同序（CPU / 内存 / 磁盘 / 网络 / GPU） */
const vitals = computed(() => [cpuStats.value[0], memStats.value[0], diskStats.value[0], netStats.value[0], gpuStats.value[0]]);
</script>

<template>
  <div class="perf-page">
    <!-- vitals 带（Argus vitalsHeight=128，五个读数并排） -->
    <section class="vitals" role="group" aria-label="实时读数">
      <div v-for="(v, i) in vitals" :key="v.title" class="vital" :class="`vital--${['cpu','mem','io','net','gpu'][i]}`">
        <span class="vital__label">{{ v.title }}</span>
        <b class="vital__value">{{ v.value }}<small v-if="v.unit">{{ v.unit }}</small></b>
        <span v-if="v.note" class="vital__note">{{ v.note }}</span>
      </div>
    </section>

    <!-- CPU -->
    <section class="perf-card">
      <header class="perf-head">
        <h2 class="perf-head__title">CPU</h2>
        <span v-if="cpuName?.trim()" class="perf-head__model">{{ cpuName }}</span>
      </header>
      <div class="perf-chart">
        <ReChart v-if="cpuChartable" type="area" :categories="catsOf(model.cpuHist.length)" :series="[{ name: 'CPU', data: model.cpuHist, color: palette.cpu }]" :theme="chartTheme" height="120px" :engine-selector="false" />
        <p v-else class="perf-empty">暂无趋势数据 · ≥2 点显示曲线</p>
      </div>
      <div class="perf-stats">
        <div class="perf-figures">
          <div v-for="s in cpuStats" :key="s.title" class="perf-stat">
            <span class="perf-stat__title">{{ s.title }}</span>
            <b class="perf-stat__value">{{ s.value }}<small v-if="s.unit">{{ s.unit }}</small></b>
            <span v-if="s.note" class="perf-stat__note">{{ s.note }}</span>
          </div>
          <div v-if="cores.length" class="perf-cores" role="img" :aria-label="`每核 CPU 占用：共 ${cores.length} 核`">
            <div v-for="c in cores" :key="c.idx" class="perf-core" :title="`核 ${c.idx}：${fmt1(c.pct)}%`">
              <i :style="{ height: Math.max(3, c.pct) + '%' }" />
            </div>
          </div>
        </div>
        <dl class="perf-specs">
          <div v-for="s in cpuSpecs" :key="s.label"><dt>{{ s.label }}</dt><dd :class="{ 'is-dim': s.value === '通道未提供' }">{{ s.value }}</dd></div>
        </dl>
      </div>
    </section>

    <!-- 内存 -->
    <section class="perf-card">
      <header class="perf-head">
        <h2 class="perf-head__title">内存</h2>
        <span class="perf-head__model">物理内存</span>
      </header>
      <div class="perf-chart">
        <ReChart v-if="memChartable" type="area" :categories="catsOf(model.memHist.length)" :series="[{ name: '使用率', data: model.memHist, color: palette.mem }]" :theme="chartTheme" height="120px" :engine-selector="false" />
        <p v-else class="perf-empty">暂无趋势数据 · ≥2 点显示曲线</p>
      </div>
      <div class="perf-stats">
        <div class="perf-figures">
          <div v-for="s in memStats" :key="s.title" class="perf-stat">
            <span class="perf-stat__title">{{ s.title }}</span>
            <b class="perf-stat__value">{{ s.value }}<small v-if="s.unit">{{ s.unit }}</small></b>
            <span v-if="s.note" class="perf-stat__note">{{ s.note }}</span>
          </div>
        </div>
        <dl class="perf-specs">
          <div v-for="s in memSpecs" :key="s.label"><dt>{{ s.label }}</dt><dd :class="{ 'is-dim': s.value === '通道未提供' }">{{ s.value }}</dd></div>
        </dl>
      </div>
    </section>

    <!-- 磁盘 -->
    <section class="perf-card">
      <header class="perf-head">
        <h2 class="perf-head__title">磁盘</h2>
        <span class="perf-head__model">全机合计 IO</span>
      </header>
      <div class="perf-chart">
        <ReChart v-if="diskChartable" type="area" :categories="catsOf(Math.max(model.diskReadHist.length, model.diskWriteHist.length))" :series="[{ name: '读取', data: model.diskReadHist, color: palette.io }, { name: '写入', data: model.diskWriteHist, color: palette.cpu }]" :theme="chartTheme" height="120px" :engine-selector="false" />
        <p v-else class="perf-empty">暂无趋势数据 · ≥2 点显示曲线</p>
      </div>
      <div class="perf-stats">
        <div class="perf-figures">
          <div v-for="s in diskStats" :key="s.title" class="perf-stat">
            <span class="perf-stat__title">{{ s.title }}</span>
            <b class="perf-stat__value">{{ s.value }}<small v-if="s.unit">{{ s.unit }}</small></b>
            <span v-if="s.note" class="perf-stat__note">{{ s.note }}</span>
          </div>
        </div>
        <dl class="perf-specs">
          <div v-for="s in diskSpecs" :key="s.label"><dt>{{ s.label }}</dt><dd :class="{ 'is-dim': s.value === '通道未提供' }">{{ s.value }}</dd></div>
        </dl>
      </div>
    </section>

    <!-- 网络 -->
    <section class="perf-card">
      <header class="perf-head">
        <h2 class="perf-head__title">网络</h2>
        <span class="perf-head__model">全机合计</span>
      </header>
      <div class="perf-chart">
        <ReChart v-if="netChartable" type="area" :categories="catsOf(Math.max(model.netRxHist.length, model.netTxHist.length))" :series="[{ name: '接收', data: model.netRxHist, color: palette.net }, { name: '发送', data: model.netTxHist, color: palette.gpu }]" :theme="chartTheme" height="120px" :engine-selector="false" />
        <p v-else class="perf-empty">暂无趋势数据 · ≥2 点显示曲线</p>
      </div>
      <div class="perf-stats">
        <div class="perf-figures">
          <div v-for="s in netStats" :key="s.title" class="perf-stat">
            <span class="perf-stat__title">{{ s.title }}</span>
            <b class="perf-stat__value">{{ s.value }}<small v-if="s.unit">{{ s.unit }}</small></b>
            <span v-if="s.note" class="perf-stat__note">{{ s.note }}</span>
          </div>
        </div>
        <dl class="perf-specs">
          <div v-for="s in netSpecs" :key="s.label"><dt>{{ s.label }}</dt><dd :class="{ 'is-dim': s.value === '通道未提供' }">{{ s.value }}</dd></div>
        </dl>
      </div>
    </section>

    <!-- GPU -->
    <section class="perf-card">
      <header class="perf-head">
        <h2 class="perf-head__title">GPU</h2>
        <span class="perf-head__model">GPU 占用</span>
      </header>
      <div class="perf-chart">
        <p class="perf-empty">占用曲线：通道未提供</p>
      </div>
      <div class="perf-stats">
        <div class="perf-figures">
          <div v-for="s in gpuStats" :key="s.title" class="perf-stat">
            <span class="perf-stat__title">{{ s.title }}</span>
            <b class="perf-stat__value">{{ s.value }}<small v-if="s.unit">{{ s.unit }}</small></b>
            <span v-if="s.note" class="perf-stat__note">{{ s.note }}</span>
          </div>
        </div>
        <dl class="perf-specs">
          <div v-for="s in gpuSpecs" :key="s.label"><dt>{{ s.label }}</dt><dd :class="{ 'is-dim': s.value === '通道未提供' }">{{ s.value }}</dd></div>
        </dl>
      </div>
    </section>
  </div>
</template>

<style scoped lang="scss">
/* 全部尺寸/颜色来自 Argus theme.json 与 performance.rs：
   unit 16 / vitalsHeight 128 / pageTitleSize 26 / metricSize 20 / chartMinHeight 168 /
   STAT_MIN 120 / STAT_TIGHT 112 / SPECS 140 / gap 20×14 / STATS_GAP 28 / STACK_GAP 20 /
   card_frame pt14 px16 pb16 + 1px stroke + radius 8 + layer 底色。 */
.perf-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
  padding: 16px;
  background: var(--argus-window-bg);
  font-size: 13px;
  line-height: 1.4;
  color: var(--argus-ink);
}

/* ---- vitals 带：高 128，五项并排，CPU 略宽（Argus cpu 1.3 份） ---- */
.vitals {
  display: flex;
  gap: 20px;
  min-height: 128px;
  padding: 16px;
  border: 1px solid var(--argus-stroke);
  border-radius: 8px;
  background: var(--argus-layer);
}
.vital { display: flex; flex-direction: column; gap: 2px; flex: 1 1 0; min-width: 0; }
.vital--cpu { flex-grow: 1.3; }
.vital__label { font-size: 12px; color: var(--argus-ink-2); }
.vital__value { font-size: 20px; font-weight: 600; line-height: 1.15; white-space: nowrap; font-variant-numeric: tabular-nums; }
.vital__value small { margin-left: 2px; font-size: 13px; font-weight: 400; color: var(--argus-ink-2); }
.vital__note { font-size: 12px; color: var(--argus-ink-3); }

/* ---- card_frame ---- */
.perf-card {
  display: flex;
  flex-direction: column;
  padding: 14px 16px 16px;
  border: 1px solid var(--argus-stroke);
  border-radius: 8px;
  background: var(--argus-layer);
  min-width: 0;
}

/* ---- perf_head：标题基线与型号同行，mb 14 ---- */
.perf-head { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; margin-bottom: 14px; }
.perf-head__title { margin: 0; font-size: 26px; font-weight: 600; line-height: 1.1; white-space: nowrap; color: var(--argus-ink); }
.perf-head__model { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 15px; color: var(--argus-ink-2); text-align: right; }

/* ---- 图表区：MAIN_MIN=120 ---- */
.perf-chart { min-height: 120px; }
.perf-empty {
  margin: 0; min-height: 120px; display: grid; place-items: center;
  border: 1px dashed var(--argus-stroke-strong); border-radius: 8px;
  color: var(--argus-ink-3); font-size: 12px; text-align: center; padding: 0 8px;
}

/* ---- perf_stats：figures 网格（STAT_MIN 120 / gap 20×14）+ specs（STATS_GAP 28），窄则堆叠（20） ---- */
.perf-stats { display: flex; flex-wrap: wrap; gap: 20px 28px; align-items: flex-start; margin-top: 20px; }
.perf-figures {
  flex: 1 1 132px; min-width: 0;
  display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 14px 20px;
}
.perf-stat { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.perf-stat__title { font-size: 12px; color: var(--argus-ink-2); }
.perf-stat__value { font-size: 20px; font-weight: 600; line-height: 1.15; white-space: nowrap; font-variant-numeric: tabular-nums; }
.perf-stat__value small { margin-left: 2px; font-size: 13px; font-weight: 400; color: var(--argus-ink-2); }
.perf-stat__note { margin-top: 1px; font-size: 12px; color: var(--argus-ink-3); }

/* 每核占用：Argus coreMinHeight 80 内的细条 */
.perf-cores { display: flex; align-items: flex-end; gap: 2px; height: 28px; min-width: 0; }
.perf-core { flex: 1 1 0; min-width: 0; height: 100%; display: flex; align-items: flex-end; background: var(--argus-hover); border-radius: 1px; }
.perf-core i { display: block; width: 100%; background: var(--argus-cpu); border-radius: 1px; }

/* specs：标签/数值两列小格（Argus specs grid） */
.perf-specs {
  flex: 1 1 168px; min-width: 0; margin: 0;
  display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 6px;
}
.perf-specs > div {
  display: flex; flex-direction: column; gap: 1px; min-width: 0;
  padding: 4px 8px; border: 1px solid var(--argus-stroke); border-radius: 6px; background: var(--argus-layer-strong);
}
.perf-specs dt { font-size: 11px; color: var(--argus-ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.perf-specs dd { margin: 0; font-size: 13px; color: var(--argus-ink); overflow-wrap: anywhere; }
.perf-specs dd.is-dim { color: var(--argus-ink-3); }
</style>
