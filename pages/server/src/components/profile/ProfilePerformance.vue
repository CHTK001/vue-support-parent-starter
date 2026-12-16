<script setup lang="ts">
/**
 * 主机性能总览（Argus `performance.rs` 直译）。
 *
 * <p>结构按源码：`perf_head`（26px 标题 + 右侧型号基线）→ 图表（MAIN_MIN=120）
 * → `perf_stats`（live figures 网格 + specs 双栏，gap 28/堆叠 20）。
 * 卡面用 `card_frame`（pt14/px16/pb16、圆角 8、1px stroke）。
 * 数据只消费宿主传入的 `PerfModel` 同源字段，不发请求；通道缺失写「通道未提供」。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import ReChart from "@repo/ui/re-chart";
import { clampPct, fmt1, fmtMb, fmtRate, type PerfModel } from "./perf-detail/model";

const props = withDefaults(defineProps<{ model: PerfModel; cpuName?: string }>(), { cpuName: "" });

const isDark = ref(false);
let observer: MutationObserver | null = null;
function syncTheme(): void { isDark.value = document.documentElement.classList.contains("dark"); }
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
  unit: m.value.memTotalMb ? ` / ${fmtMb(m.value.memTotalMb)}` : undefined,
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
  note: `接收 ${fmtRate(m.value.netRxKb)} · 发送 ${fmtRate(m.value.netTxKb)}`,
}]);
const gpuStats = computed<Stat[]>(() => [{
  title: "GPU",
  value: m.value.gpuPercent == null ? "—" : fmt1(clampPct(m.value.gpuPercent)),
  unit: m.value.gpuPercent == null ? undefined : "%",
  note: m.value.gpuText?.trim() ? `型号 ${m.value.gpuText}` : "型号未采集",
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
</script>

<template>
  <div class="perf">
    <!-- CPU：perf_head + 图表 + perf_stats 双栏（figures 左 / specs 右） -->
    <section class="perf-card">
      <div class="perf-head">
        <span class="perf-head__title">CPU</span>
        <span class="perf-head__model">{{ cpuName?.trim() || "处理器型号未采集" }}</span>
      </div>
      <div class="perf-chart">
        <ReChart v-if="cpuChartable" type="area" :categories="catsOf(model.cpuHist.length)" :series="[{ name: 'CPU', data: model.cpuHist }]" :theme="chartTheme" height="120px" :engine-selector="false" />
        <p v-else class="perf-empty">暂无趋势数据 · ≥2 点显示曲线</p>
      </div>
      <div class="perf-stats">
        <div class="perf-figures">
          <div v-for="s in cpuStats" :key="s.title" class="perf-stat">
            <span class="perf-stat__title">{{ s.title }}</span>
            <b class="perf-stat__value pf-mono">{{ s.value }}<small v-if="s.unit">{{ s.unit }}</small></b>
            <span v-if="s.note" class="perf-stat__note">{{ s.note }}</span>
          </div>
          <div v-if="cores.length" class="perf-cores" role="img" :aria-label="`每核 CPU 占用：共 ${cores.length} 核，最高 ${fmt1(Math.max(...cores.map(c => c.pct)))}%`">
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

    <section class="perf-card">
      <div class="perf-head">
        <span class="perf-head__title">内存</span>
        <span class="perf-head__model">物理内存</span>
      </div>
      <div class="perf-chart">
        <ReChart v-if="memChartable" type="area" :categories="catsOf(model.memHist.length)" :series="[{ name: '使用率', data: model.memHist }]" :theme="chartTheme" height="120px" :engine-selector="false" />
        <p v-else class="perf-empty">暂无趋势数据 · ≥2 点显示曲线</p>
      </div>
      <div class="perf-stats">
        <div class="perf-figures">
          <div v-for="s in memStats" :key="s.title" class="perf-stat">
            <span class="perf-stat__title">{{ s.title }}</span>
            <b class="perf-stat__value pf-mono">{{ s.value }}<small v-if="s.unit">{{ s.unit }}</small></b>
            <span v-if="s.note" class="perf-stat__note">{{ s.note }}</span>
          </div>
        </div>
        <dl class="perf-specs">
          <div v-for="s in memSpecs" :key="s.label"><dt>{{ s.label }}</dt><dd :class="{ 'is-dim': s.value === '通道未提供' }">{{ s.value }}</dd></div>
        </dl>
      </div>
    </section>

    <section class="perf-card">
      <div class="perf-head">
        <span class="perf-head__title">磁盘</span>
        <span class="perf-head__model">全机合计 IO</span>
      </div>
      <div class="perf-chart">
        <ReChart v-if="diskChartable" type="area" :categories="catsOf(Math.max(model.diskReadHist.length, model.diskWriteHist.length))" :series="[{ name: '读取', data: model.diskReadHist }, { name: '写入', data: model.diskWriteHist }]" :theme="chartTheme" height="120px" :engine-selector="false" />
        <p v-else class="perf-empty">暂无趋势数据 · ≥2 点显示曲线</p>
      </div>
      <div class="perf-stats">
        <div class="perf-figures">
          <div v-for="s in diskStats" :key="s.title" class="perf-stat">
            <span class="perf-stat__title">{{ s.title }}</span>
            <b class="perf-stat__value pf-mono">{{ s.value }}</b>
            <span v-if="s.note" class="perf-stat__note">{{ s.note }}</span>
          </div>
        </div>
        <dl class="perf-specs">
          <div v-for="s in diskSpecs" :key="s.label"><dt>{{ s.label }}</dt><dd :class="{ 'is-dim': s.value === '通道未提供' }">{{ s.value }}</dd></div>
        </dl>
      </div>
    </section>

    <section class="perf-card">
      <div class="perf-head">
        <span class="perf-head__title">网络</span>
        <span class="perf-head__model">全机合计</span>
      </div>
      <div class="perf-chart">
        <ReChart v-if="netChartable" type="area" :categories="catsOf(Math.max(model.netRxHist.length, model.netTxHist.length))" :series="[{ name: '接收', data: model.netRxHist }, { name: '发送', data: model.netTxHist }]" :theme="chartTheme" height="120px" :engine-selector="false" />
        <p v-else class="perf-empty">暂无趋势数据 · ≥2 点显示曲线</p>
      </div>
      <div class="perf-stats">
        <div class="perf-figures">
          <div v-for="s in netStats" :key="s.title" class="perf-stat">
            <span class="perf-stat__title">{{ s.title }}</span>
            <b class="perf-stat__value pf-mono">{{ s.value }}</b>
            <span v-if="s.note" class="perf-stat__note">{{ s.note }}</span>
          </div>
        </div>
        <dl class="perf-specs">
          <div v-for="s in netSpecs" :key="s.label"><dt>{{ s.label }}</dt><dd :class="{ 'is-dim': s.value === '通道未提供' }">{{ s.value }}</dd></div>
        </dl>
      </div>
    </section>

    <section class="perf-card">
      <div class="perf-head">
        <span class="perf-head__title">GPU</span>
        <span class="perf-head__model">GPU 占用</span>
      </div>
      <div class="perf-chart perf-chart--empty">
        <p class="perf-empty">占用曲线：通道未提供</p>
      </div>
      <div class="perf-stats">
        <div class="perf-figures">
          <div v-for="s in gpuStats" :key="s.title" class="perf-stat">
            <span class="perf-stat__title">{{ s.title }}</span>
            <b class="perf-stat__value pf-mono">{{ s.value }}<small v-if="s.unit">{{ s.unit }}</small></b>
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
@use "./_profile-kit.scss";
/* Argus performance.rs：卡面 pt14/px16/pb16 + 8px，gap 20×14。
   列数按容器宽度确定：宽屏 5 卡一排（Argus 单行 vitals），工作台窄面板 2 列，窄屏 1 列。
   不用 auto-fill：它会按最小轨宽算出多余空轨，把五卡压到 124px 且右侧留白。 */
.perf {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 14px 20px;
  min-height: 0;
}
@media (max-width: 1100px) {
  .perf { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 680px) {
  .perf { grid-template-columns: minmax(0, 1fr); }
}
.perf-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  padding: 14px 16px 16px;
  border: 1px solid var(--border-default);
  border-radius: 8px;
  background: var(--bg-elevated);
}
.perf-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--space-4); flex-shrink: 0; }
.perf-head__title { font-size: 26px; font-weight: 650; line-height: 1.15; color: var(--text-primary); white-space: nowrap; }
.perf-head__model { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 15px; color: var(--text-tertiary); text-align: right; }
.perf-chart { min-height: 120px; }
.perf-chart--empty { display: grid; place-items: center; }
.perf-empty { margin: 0; display: grid; place-items: center; min-height: 120px; color: var(--text-tertiary); font-size: var(--font-size-caption); border: 1px dashed var(--border-default); border-radius: 8px; padding: 0 var(--space-2); text-align: center; }
/* Argus perf_stats：宽卡 figures 与 specs 并排（STATS_GAP=28），窄卡 specs 移到下方（STACK_GAP=20）。
   用 flex-wrap + 最小基宽实现两档，避免五卡并排时规格格被压成竖排单字。 */
.perf-stats { display: flex; flex-wrap: wrap; gap: 20px 28px; align-items: flex-start; margin-top: 20px; }
.perf-figures { flex: 1 1 132px; min-width: 0; display: flex; flex-direction: column; gap: 12px; }
.perf-stat { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.perf-stat__title { font-size: 12px; color: var(--text-tertiary); line-height: 1.4; }
.perf-stat__value { font-size: 20px; font-weight: 600; line-height: 1.2; color: var(--text-primary); white-space: nowrap; font-variant-numeric: tabular-nums; }
.perf-stat__value small { margin-left: 2px; font-size: 13px; font-weight: 400; color: var(--text-tertiary); }
.perf-stat__note { margin-top: 1px; font-size: 12px; color: var(--text-tertiary); line-height: 1.4; }
.perf-cores { display: flex; align-items: flex-end; gap: 2px; height: 28px; min-width: 0; }
.perf-core { flex: 1 1 0; min-width: 0; height: 100%; display: flex; align-items: flex-end; background: var(--bg-fill); border-radius: 2px; }
.perf-core i { display: block; width: 100%; background: var(--metric-cpu); border-radius: 2px; }
.perf-specs { flex: 1 1 168px; min-width: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(140px, 100%), 1fr)); gap: 6px; margin: 0; }
.perf-specs > div { display: flex; flex-direction: column; gap: 1px; padding: var(--space-1) var(--space-2); border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); background: var(--bg-container); min-width: 0; overflow: hidden; }
.perf-specs dt { font-size: 10.5px; color: var(--text-tertiary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.perf-specs dd { margin: 0; font-size: var(--font-size-small); color: var(--text-primary); overflow-wrap: anywhere; line-height: 1.4; }
.perf-specs dd.is-dim { color: var(--text-tertiary); }
@media (max-width: 900px) {
  .perf-stats { flex-direction: column; gap: 20px; }
  .perf-figures, .perf-specs { width: 100%; }
}
</style>
