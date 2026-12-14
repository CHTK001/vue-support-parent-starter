<script setup lang="ts">
/**
 * 性能详情 · 磁盘。
 *
 * <p>三块：整机读写趋势、分区占用清单、SMART 健康。分区来自画像 `disks`；
 * SMART / 健康度后端尚未采集，明确写「通道未提供」而不是伪造「良好」。</p>
 *
 * @author CH
 * @since 4.0.0.58
 */
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import ReChart from "@repo/ui/re-chart";
import { catsOf, clampPct, fmt1, fmtRate, type PerfModel } from "./model";

const props = defineProps<{ model: PerfModel }>();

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

const chartable = computed(
  () => props.model.diskReadHist.length >= 2 || props.model.diskWriteHist.length >= 2,
);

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
</script>

<template>
  <div class="pdd">
    <!-- Argus perf_head：标题 26px 在左，全机合计在同一基线右侧 -->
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

    <div class="pdd-chart">
      <ReChart
        v-if="chartable"
        type="area"
        :categories="catsOf(Math.max(model.diskReadHist.length, model.diskWriteHist.length))"
        :series="[{ name: '读取', data: model.diskReadHist }, { name: '写入', data: model.diskWriteHist }]"
        :theme="chartTheme"
        height="170px"
        :engine-selector="false"
      />
      <p v-else class="pdd-empty">采样中，至少需要两个数据点才显示曲线</p>
    </div>

    <section class="pdd-block">
      <header class="pdd-block__head">
        <ReIcon name="Files" :size="14" /><strong>分区占用</strong>
        <span class="pdd-block__hint">{{ partitions.length }} 个分区</span>
      </header>
      <div v-if="partitions.length" class="pdd-parts">
        <article v-for="p in partitions" :key="p.key" class="pdd-part" :class="{ 'is-danger': p.danger }">
          <header class="pdd-part__head">
            <strong :title="p.name">{{ p.name }}</strong>
            <span class="pdd-part__mount pf-mono">{{ p.mount }}</span>
          </header>
          <div class="pdd-part__bar" :aria-label="`${p.name} 已用 ${p.pct ?? 0}%`">
            <i :style="{ width: (p.pct ?? 0) + '%' }" />
          </div>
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
      <header class="pdd-block__head"><ReIcon name="Odometer" :size="14" /><strong>硬盘健康（SMART）</strong></header>
      <p class="pdd-empty pdd-empty--inline">
        SMART 属性（通电时间 / 重分配扇区 / 温度）需要以管理员权限读取物理驱动器，当前通道未提供。
      </p>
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
.pdd-head__meta { margin-left: auto; font-size: var(--font-size-caption); color: var(--text-tertiary); }
.pdd-chart { min-height: 170px; border: 1px solid var(--border-subtle); border-radius: 8px; background: var(--bg-container); padding: 14px 16px 16px; }
.pdd-block { display: flex; flex-direction: column; gap: var(--space-1); }
.pdd-block__head { display: flex; align-items: center; gap: var(--space-2); color: var(--text-secondary); font-size: var(--font-size-small); }
.pdd-block__hint { margin-left: auto; color: var(--text-tertiary); font-size: var(--font-size-caption); }
.pdd-parts { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: var(--space-2); }
.pdd-part {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
  min-width: 0;
}
.pdd-part.is-danger { border-color: var(--sev-p2-border); }
.pdd-part__head { display: flex; align-items: baseline; gap: var(--space-2); min-width: 0; }
.pdd-part__head strong { color: var(--text-primary); font-size: var(--font-size-small); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pdd-part__mount { margin-left: auto; color: var(--text-tertiary); font-size: var(--font-size-caption); }
.pdd-part__bar { height: 8px; border-radius: 4px; background: var(--bg-fill); overflow: hidden; }
.pdd-part__bar i { display: block; height: 100%; border-radius: inherit; background: var(--metric-disk); }
.pdd-part.is-danger .pdd-part__bar i { background: var(--sev-p2-text); }
.pdd-part__foot { display: flex; gap: var(--space-2); font-size: var(--font-size-caption); color: var(--text-tertiary); }
.pdd-part__foot span:nth-child(2) { margin-left: auto; color: var(--text-secondary); }
.pdd-empty { display: grid; place-items: center; min-height: 140px; margin: 0; color: var(--text-tertiary); font-size: var(--font-size-small); }
.pdd-empty--inline { min-height: 0; place-items: start; padding: var(--space-1) 0; }
</style>
