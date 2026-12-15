<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import ReChart from "@repo/ui/re-chart";
import { catsOf, clampPct, fmt1, fmtRate, type PerfModel } from "./model";

const props = defineProps<{ model: PerfModel }>();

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

const transferChartable = computed(() => props.model.diskReadHist.length >= 2 || props.model.diskWriteHist.length >= 2);
const activeChartable = computed(() => props.model.diskActiveHist.length >= 2);

const stats = computed(() => [
  { title: "活动时间", value: "通道未提供", unit: undefined as string | undefined },
  { title: "响应时间", value: "通道未提供", unit: undefined as string | undefined },
  { title: "读取速度", value: fmtRate(props.model.diskReadKbs), unit: undefined as string | undefined },
  { title: "写入速度", value: fmtRate(props.model.diskWriteKbs), unit: undefined as string | undefined },
]);

const partitions = computed(() =>
  (props.model.disks || []).map((d, i) => {
    const total = Number(d.totalGb) || 0;
    const usedGb = Number(d.usedGb) || 0;
    const pct = d.usage != null ? clampPct(d.usage) : (total > 0 ? clampPct((usedGb / total) * 100) : null);
    return {
      key: (d.mount || d.name || i) + "#" + i,
      name: d.name || `本地磁盘 ${d.mount ?? ""}`,
      mount: d.mount || "",
      fs: d.fsType || "文件系统未提供",
      total,
      usedGb,
      pct,
      danger: pct != null && pct >= 90,
    };
  }),
);
const specs = computed(() => [
  { label: "容量", value: partitions.value[0]?.total ? `${fmt1(partitions.value[0].total)} GB` : "通道未提供" },
  { label: "类型", value: partitions.value[0]?.fs || "通道未提供" },
  { label: "卷", value: partitions.value.map(p => p.mount).filter(Boolean).join(" ") || "无" },
]);
</script>

<template>
  <div class="pdd">
    <div class="pdd-head">
      <span class="pdd-title">磁盘</span>
      <span class="pdd-model">全机合计 IO</span>
    </div>
    <div class="pdd-bigrow">
      <b class="pdd-big pf-mono">{{ fmtRate(model.diskReadKbs) }}</b>
      <span class="pdd-sub">读取</span>
      <span class="pdd-sep">·</span>
      <b class="pdd-big2 pf-mono">{{ fmtRate(model.diskWriteKbs) }}</b>
      <span class="pdd-sub">写入</span>
    </div>

    <!-- Argus disk_view：上图活动时间（固定 100%）+ 下图传输速率（读实线/写虚线），各 HALF_MIN=80。
         当前后端没有活动时间序列时上图明确显示通道未提供，不拿读取速率冒充。 -->
    <div class="pdd-chart">
      <ReChart v-if="activeChartable" type="area" :categories="catsOf(model.diskActiveHist.length)" :series="[{ name: '活动时间', data: model.diskActiveHist }]" :theme="chartTheme" height="80px" :engine-selector="false" />
      <p v-else class="pdd-empty">活动时间：通道未提供（当前采集通道只有磁盘读写速率）</p>
    </div>
    <div class="pdd-chart">
      <ReChart v-if="transferChartable" type="area" :categories="catsOf(Math.max(model.diskReadHist.length, model.diskWriteHist.length))" :series="[{ name: '读取', data: model.diskReadHist }, { name: '写入', data: model.diskWriteHist }]" :theme="chartTheme" height="80px" :engine-selector="false" />
      <p v-else class="pdd-empty">暂无趋势数据，至少需要两个数据点才显示曲线</p>
    </div>

    <div class="pdd-layout">
      <div class="pdd-figures">
        <div v-for="s in stats" :key="s.title" class="pdd-stat">
          <span class="pdd-stat__title">{{ s.title }}</span>
          <b class="pdd-stat__value pf-mono">{{ s.value }}<small v-if="s.unit">{{ s.unit }}</small></b>
        </div>
      </div>
      <section class="pdd-block pdd-block--specs">
        <header class="pdd-block__head"><strong>磁盘规格</strong><span class="pdd-block__hint">{{ partitions.length }} 个分区</span></header>
        <dl class="pdd-specs">
          <div v-for="s in specs" :key="s.label"><dt>{{ s.label }}</dt><dd :class="{ 'is-dim': s.value === '通道未提供' }">{{ s.value }}</dd></div>
        </dl>
      </section>
    </div>

    <section class="pdd-block">
      <header class="pdd-block__head"><strong>分区占用</strong></header>
      <div v-if="partitions.length" class="pdd-parts">
        <article v-for="p in partitions" :key="p.key" class="pdd-part" :class="{ 'is-danger': p.danger }">
          <header class="pdd-part__head">
            <strong :title="p.name">{{ p.name }}</strong>
            <span class="pdd-part__mount pf-mono">{{ p.mount }}</span>
          </header>
          <div class="pdd-part__bar" :aria-label="`${p.name} 已用 ${p.pct ?? 0}%`"><i :style="{ width: (p.pct ?? 0) + '%' }" /></div>
          <footer class="pdd-part__foot pf-mono">
            <span>{{ p.fs }}</span>
            <span>{{ p.pct == null ? "占用未提供" : fmt1(p.pct) + "%" }}</span>
            <span>{{ p.usedGb ? fmt1(p.usedGb) + " / " + fmt1(p.total) + " GB" : (p.total ? fmt1(p.total) + " GB" : "容量未提供") }}</span>
          </footer>
        </article>
      </div>
      <p v-else class="pdd-empty pdd-empty--inline">该主机的采集通道没有回传分区信息</p>
    </section>

    <section class="pdd-block">
      <header class="pdd-block__head"><strong>硬盘健康（SMART）</strong></header>
      <p class="pdd-empty pdd-empty--inline">SMART 属性（通电时间 / 重分配扇区 / 温度）需要以管理员权限读取物理驱动器，当前通道未提供。</p>
    </section>
  </div>
</template>

<style scoped lang="scss">
@use "../_profile-kit.scss";
.pdd { display: flex; flex-direction: column; gap: var(--space-2); min-height: 0; }
.pdd-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--space-4); flex-shrink: 0; }
.pdd-title { font-size: 26px; font-weight: 650; line-height: 1.15; color: var(--text-primary); white-space: nowrap; }
.pdd-model { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 15px; color: var(--text-tertiary); text-align: right; }
.pdd-bigrow { display: flex; align-items: baseline; gap: var(--space-2); flex-wrap: wrap; }
.pdd-big { font-size: 28px; font-weight: 650; line-height: 1; color: var(--text-primary); }
.pdd-big2 { font-size: 22px; font-weight: 600; color: var(--text-secondary); }
.pdd-sub { font-size: var(--font-size-small); color: var(--text-tertiary); }
.pdd-sep { color: var(--border-default); }
.pdd-chart { min-height: 80px; border: 1px solid var(--border-subtle); border-radius: 8px; background: var(--bg-container); padding: 14px 16px 16px; }
.pdd-empty { display: grid; place-items: center; min-height: 80px; margin: 0; color: var(--text-tertiary); font-size: var(--font-size-small); }
.pdd-empty--inline { min-height: 0; place-items: start; padding: var(--space-1) 0; }
.pdd-layout { display: flex; gap: 28px; align-items: flex-start; margin-top: 20px; }
.pdd-figures { flex: 1 1 0; min-width: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 14px 20px; }
.pdd-stat { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.pdd-stat__title { font-size: 12px; color: var(--text-tertiary); line-height: 1.4; }
.pdd-stat__value { font-size: 20px; font-weight: 600; line-height: 1.2; color: var(--text-primary); white-space: nowrap; font-variant-numeric: tabular-nums; }
.pdd-stat__value small { margin-left: 2px; font-size: 13px; font-weight: 400; color: var(--text-tertiary); }
.pdd-block { display: flex; flex-direction: column; gap: var(--space-1); }
.pdd-block--specs { flex: 1 1 0; min-width: 0; }
.pdd-block__head { display: flex; align-items: center; gap: var(--space-2); color: var(--text-secondary); font-size: var(--font-size-small); }
.pdd-block__hint { margin-left: auto; color: var(--text-tertiary); font-size: var(--font-size-caption); }
.pdd-specs { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 6px; margin: 0; }
.pdd-specs > div { display: flex; flex-direction: column; gap: 1px; padding: var(--space-1) var(--space-2); border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); background: var(--bg-container); min-width: 0; }
.pdd-specs dt { font-size: 10.5px; color: var(--text-tertiary); }
.pdd-specs dd { margin: 0; font-size: var(--font-size-small); color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pdd-specs dd.is-dim { color: var(--text-tertiary); }
.pdd-parts { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: var(--space-2); }
.pdd-part { display: flex; flex-direction: column; gap: var(--space-2); padding: var(--space-3); border: 1px solid var(--border-subtle); border-radius: 8px; background: var(--bg-container); min-width: 0; }
.pdd-part.is-danger { border-color: var(--sev-p2-border); }
.pdd-part__head { display: flex; align-items: baseline; gap: var(--space-2); min-width: 0; }
.pdd-part__head strong { color: var(--text-primary); font-size: var(--font-size-small); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pdd-part__mount { margin-left: auto; color: var(--text-tertiary); font-size: var(--font-size-caption); }
.pdd-part__bar { height: 8px; border-radius: 4px; background: var(--bg-fill); overflow: hidden; }
.pdd-part__bar i { display: block; height: 100%; border-radius: inherit; background: var(--metric-disk); }
.pdd-part.is-danger .pdd-part__bar i { background: var(--sev-p2-text); }
.pdd-part__foot { display: flex; gap: var(--space-2); font-size: var(--font-size-caption); color: var(--text-tertiary); }
.pdd-part__foot span:nth-child(2) { margin-left: auto; color: var(--text-secondary); }
@media (max-width: 900px) {
  .pdd-layout { flex-direction: column; gap: 20px; }
  .pdd-figures, .pdd-block--specs { width: 100%; }
}
</style>
