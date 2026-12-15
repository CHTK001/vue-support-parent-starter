<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import ReChart from "@repo/ui/re-chart";
import { catsOf, clampPct, fmt1, fmtMb, type PerfModel } from "./model";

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

const total = computed(() => Number(props.model.memTotalMb) || 0);
const used = computed(() => Number(props.model.memUsedMb) || 0);
const usedPct = computed(() => (total.value > 0 ? clampPct((used.value / total.value) * 100) : null));
const freePct = computed(() => (usedPct.value == null ? null : 100 - usedPct.value));
const pageUsed = computed(() => Number(props.model.pagefileUsedMb) || 0);
const pageTotal = computed(() => Number(props.model.pagefileTotalMb) || 0);
const pagePct = computed(() => (pageTotal.value > 0 ? clampPct((pageUsed.value / pageTotal.value) * 100) : null));
const chartable = computed(() => props.model.memHist.length >= 2);

const stats = computed(() => [
  { title: "使用中", value: used.value > 0 ? fmtMb(used.value) : "—", note: usedPct.value == null ? undefined : `${fmt1(usedPct.value)}%` },
  { title: "可用", value: total.value > 0 ? fmtMb(Math.max(0, total.value - used.value)) : "—" },
  { title: "已缓存", value: "通道未提供" },
  { title: "提交内存", value: "通道未提供" },
]);
const specs = computed(() => [
  { label: "总量", value: total.value > 0 ? fmtMb(total.value) : "通道未提供" },
  { label: "使用中", value: used.value > 0 ? fmtMb(used.value) : "通道未提供" },
  { label: "可用", value: total.value > 0 ? fmtMb(Math.max(0, total.value - used.value)) : "通道未提供" },
  { label: "使用率", value: usedPct.value == null ? "通道未提供" : `${fmt1(usedPct.value)}%` },
  { label: "分页缓冲", value: pageTotal.value > 0 ? `${Math.round(pageUsed.value)} / ${Math.round(pageTotal.value)} MB` : "通道未提供" },
  { label: "速度 / 插槽", value: "见「内存条」分区" },
]);
</script>

<template>
  <div class="pdm">
    <div class="pdm-head">
      <span class="pdm-title">内存</span>
      <span class="pdm-model">物理内存<template v-if="usedPct != null"> · {{ fmt1(usedPct) }}%</template></span>
    </div>
    <div class="pdm-bigrow">
      <b class="pdm-big pf-mono">{{ used > 0 ? fmtMb(used) : "—" }}</b>
      <span class="pdm-sub">/ {{ total > 0 ? fmtMb(total) : "—" }}</span>
    </div>

    <div class="pdm-chart">
      <ReChart v-if="chartable" type="area" :categories="catsOf(model.memHist.length)" :series="[{ name: '使用率', data: model.memHist }]" :theme="chartTheme" height="168px" :engine-selector="false" />
      <p v-else class="pdm-empty">暂无趋势数据，至少需要两个数据点才显示曲线</p>
    </div>

    <section class="pdm-block">
      <header class="pdm-block__head"><strong>内存构成</strong></header>
      <div v-if="usedPct != null" class="pdm-usage">
        <div class="pdm-bar" role="img" :aria-label="`已用 ${fmt1(usedPct)}%，可用 ${fmt1(freePct ?? 0)}%`">
          <i class="pdm-bar__used" :style="{ width: usedPct + '%' }" />
          <i class="pdm-bar__free" :style="{ width: (freePct ?? 0) + '%' }" />
        </div>
        <ul class="pdm-legend">
          <li><i class="lg lg--used" />使用中 {{ fmtMb(used) }}（{{ fmt1(usedPct) }}%）</li>
          <li><i class="lg lg--free" />可用 {{ fmtMb(Math.max(0, total - used)) }}（{{ fmt1(freePct ?? 0) }}%）</li>
          <li class="is-dim"><i class="lg lg--unknown" />已缓存：通道未提供</li>
        </ul>
      </div>
      <p v-else class="pdm-empty pdm-empty--inline">通道未回传内存总量与使用量，无法绘制构成条</p>
    </section>

    <section class="pdm-block">
      <header class="pdm-block__head"><strong>分页缓冲（页面文件）</strong><span class="pdm-block__hint">{{ pagePct == null ? "通道未提供" : fmt1(pagePct) + "%" }}</span></header>
      <div v-if="pagePct != null" class="pdm-page">
        <div class="pdm-bar pdm-bar--thin"><i class="pdm-bar__used" :style="{ width: pagePct + '%' }" /></div>
        <span class="pdm-page__text pf-mono">{{ Math.round(pageUsed) }} / {{ Math.round(pageTotal) }} MB</span>
      </div>
      <p v-else class="pdm-empty pdm-empty--inline">该主机的采集通道没有回传页面文件用量</p>
    </section>

    <div class="pdm-layout">
      <div class="pdm-figures">
        <div v-for="s in stats" :key="s.title" class="pdm-stat">
          <span class="pdm-stat__title">{{ s.title }}</span>
          <b class="pdm-stat__value pf-mono">{{ s.value }}</b>
          <span v-if="s.note" class="pdm-stat__note">{{ s.note }}</span>
        </div>
      </div>
      <section class="pdm-block pdm-block--specs">
        <header class="pdm-block__head"><strong>内存规格</strong></header>
        <dl class="pdm-specs">
          <div v-for="s in specs" :key="s.label"><dt>{{ s.label }}</dt><dd :class="{ 'is-dim': s.value === '通道未提供' }">{{ s.value }}</dd></div>
        </dl>
      </section>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use "../_profile-kit.scss";
.pdm { display: flex; flex-direction: column; gap: var(--space-2); min-height: 0; }
.pdm-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--space-4); flex-shrink: 0; }
.pdm-title { font-size: 26px; font-weight: 650; line-height: 1.15; color: var(--text-primary); white-space: nowrap; }
.pdm-model { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 15px; color: var(--text-tertiary); text-align: right; }
.pdm-bigrow { display: flex; align-items: baseline; gap: var(--space-2); flex-wrap: wrap; }
.pdm-big { font-size: 34px; font-weight: 650; line-height: 1; color: var(--text-primary); }
.pdm-sub { font-size: var(--font-size-title); color: var(--text-secondary); }
.pdm-block { display: flex; flex-direction: column; gap: var(--space-1); }
.pdm-block__head { display: flex; align-items: center; gap: var(--space-2); color: var(--text-secondary); font-size: var(--font-size-small); }
.pdm-block__hint { margin-left: auto; color: var(--text-tertiary); font-size: var(--font-size-caption); }
.pdm-usage { display: flex; flex-direction: column; gap: var(--space-1); padding: var(--space-2); border: 1px solid var(--border-subtle); border-radius: 8px; background: var(--bg-container); }
.pdm-bar { display: flex; height: 28px; border-radius: 4px; overflow: hidden; background: var(--bg-fill); }
.pdm-bar--thin { height: 8px; border-radius: 4px; }
.pdm-bar__used { display: block; height: 100%; background: var(--metric-mem); }
.pdm-bar__free { display: block; height: 100%; background: var(--bg-fill); }
.pdm-legend { display: flex; flex-wrap: wrap; gap: 18px; margin: 6px 0 0; padding: 0; list-style: none; font-size: 12px; color: var(--text-secondary); }
.pdm-legend li { display: inline-flex; align-items: center; gap: 6px; }
.pdm-legend li.is-dim { color: var(--text-tertiary); }
.lg { display: inline-block; width: 10px; height: 10px; border-radius: 2px; flex: none; }
.lg--used { background: var(--metric-mem); }
.lg--free { background: var(--bg-fill); border: 1px solid var(--border-default); }
.lg--unknown { background: var(--border-subtle); }
.pdm-page { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-1) var(--space-2); border: 1px solid var(--border-subtle); border-radius: 8px; background: var(--bg-container); }
.pdm-page .pdm-bar { flex: 1 1 auto; height: 8px; }
.pdm-page__text { font-size: var(--font-size-caption); color: var(--text-secondary); white-space: nowrap; }
.pdm-chart { min-height: 168px; border: 1px solid var(--border-subtle); border-radius: 8px; background: var(--bg-container); padding: 14px 16px 16px; }
.pdm-empty { display: grid; place-items: center; min-height: 100px; margin: 0; color: var(--text-tertiary); font-size: var(--font-size-small); }
.pdm-empty--inline { min-height: 0; place-items: start; padding: var(--space-1) 0; }
.pdm-layout { display: flex; gap: 28px; align-items: flex-start; margin-top: 20px; }
.pdm-figures { flex: 1 1 0; min-width: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 14px 20px; }
.pdm-stat { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.pdm-stat__title { font-size: 12px; color: var(--text-tertiary); line-height: 1.4; }
.pdm-stat__value { font-size: 20px; font-weight: 600; line-height: 1.2; color: var(--text-primary); white-space: nowrap; font-variant-numeric: tabular-nums; }
.pdm-stat__note { margin-top: 1px; font-size: 12px; color: var(--text-tertiary); line-height: 1.4; }
.pdm-block--specs { flex: 1 1 0; min-width: 0; }
.pdm-specs { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 6px; margin: 0; }
.pdm-specs > div { display: flex; flex-direction: column; gap: 1px; padding: var(--space-1) var(--space-2); border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); background: var(--bg-container); min-width: 0; }
.pdm-specs dt { font-size: 10.5px; color: var(--text-tertiary); }
.pdm-specs dd { margin: 0; font-size: var(--font-size-small); color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pdm-specs dd.is-dim { color: var(--text-tertiary); }
@media (max-width: 900px) {
  .pdm-layout { flex-direction: column; gap: 20px; }
  .pdm-figures, .pdm-block--specs { width: 100%; }
}
</style>
