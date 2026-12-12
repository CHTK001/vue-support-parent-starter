<script setup lang="ts">
/**
 * 历史 · 进程观察视图（图 6）。
 *
 * <p>页签顶部切换「系统历史 / 进程观察」。本视图展示被观察进程的持久化采样：
 * 顶部是指标条（专用工作集 / 专用提交量 / CPU / GPU / 磁盘 / 网络）与「更多读数 /
 * 加轨道」，主图是多轨道曲线（时间轴），图下是迷你全程条，底部是单个观察对象的
 * 实例表（PID / 启动时间 / 最后记录 / 时长 / 记录点 / 状态）。</p>
 *
 * <p>后端尚未提供「观察进程」存储与进程级采样：观察列表为空时显示图的空态，
 * 并明确告诉用户入口在进程右键菜单；有数据时只渲染后端真给的字段。停止 / 删除只有在
 * 后端给出命令接口时才显示，当前一律不伪造按钮。</p>
 *
 * @author CH
 * @since 4.0.0.58
 */
import { computed, ref } from "vue";

const emit = defineEmits<{
  /** 请求父级切到「进程」页签（同页签内的导航，不要整页跳） */
  (e: "open-processes"): void;
}>();

const props = withDefaults(defineProps<{
  hostId?: number | null;
  /** 观察对象列表（后端未提供时空数组） */
  observations?: Array<{
    id: string;
    name: string;
    path?: string;
    running?: boolean;
    instances?: Array<{ pid: number; startedAt: string; lastAt?: string; durationSec?: number; points: number }>;
    metrics?: { workingSetMb?: number | null; commitMb?: number | null; cpu?: number | null; gpu?: number | null; diskKb?: number | null; netKb?: number | null };
  }>;
}>(), { hostId: null, observations: () => [] });

const selectedId = ref<string | null>(null);
const selected = computed(() => props.observations.find(o => o.id === selectedId.value) ?? props.observations[0] ?? null);

const metricsHeadline = computed(() => {
  const o = selected.value;
  const m = o?.metrics ?? {};
  const fmt = (v: number | null | undefined, unit: string) =>
    v == null || !Number.isFinite(Number(v)) ? "—" : `${Math.round(Number(v) * 10) / 10} ${unit}`;
  return [
    { key: "ws", label: "专用工作集", value: fmt(m.workingSetMb, "MB"), active: false },
    { key: "commit", label: "专用提交量", value: fmt(m.commitMb, "MB"), active: false },
    { key: "cpu", label: "CPU", value: fmt(m.cpu, "%"), active: false },
    { key: "gpu", label: "GPU", value: fmt(m.gpu, "%"), active: false },
    { key: "disk", label: "磁盘", value: fmt(m.diskKb, "KB/s"), active: false },
    { key: "net", label: "网络", value: fmt(m.netKb, "KB/s"), active: false },
  ];
});

const instances = computed(() => selected.value?.instances ?? []);
</script>

<template>
  <div class="ho">
    <template v-if="observations.length">
      <!-- 指标条 -->
      <div class="ho-metrics">
        <span
          v-for="m in metricsHeadline"
          :key="m.key"
          :class="['ho-metric', { on: m.active }]"
        >
          <i class="ho-metric__dot" :class="`tone-${m.key}`" aria-hidden="true"></i>
          <span class="ho-metric__label">{{ m.label }}</span>
          <b class="ho-metric__value pf-mono">{{ m.value }}</b>
        </span>
        <span class="ho-metrics__more">
          <span class="ho-more" aria-disabled="true" title="后端尚未提供进程采样，后端补齐后开放">更多读数 ▾</span>
          <span class="ho-more" aria-disabled="true" title="后端尚未提供进程采样，后端补齐后开放">+ 轨道</span>
        </span>
      </div>

      <!-- 图例行（图 6：当前轨道的量名与值） -->
      <div class="ho-legend">
        <span class="ho-legend__track">
          <span class="ho-metric__dot tone-ws"></span>
          <strong>{{ selected?.name ? "专用工作集" : "—" }}</strong>
        </span>
        <span class="ho-legend__hint">共用左轴</span>
      </div>

      <!-- 主图占位：无后端采样数据时明确说明，不画假线 -->
      <div class="ho-chart">
        <p>该主机的采集通道尚未回传进程级采样（专用工作集 / CPU / 磁盘 / 网络）；曲线待后端补齐进程历史后显示。</p>
      </div>
      <div class="ho-range"><span>5 分钟</span><span class="ho-range__bar">现在</span></div>

      <!-- 观察对象 -->
      <section class="ho-object">
        <header class="ho-object__head">
          <strong :title="selected?.path">{{ selected?.name }}</strong>
          <span v-if="selected?.running !== false" class="ho-pill is-live"><i></i>正在记录</span>
          <span class="ho-object__path pf-mono" :title="selected?.path">{{ selected?.path || "" }}</span>
        </header>

        <div class="ho-table" role="table" aria-label="观察实例">
          <div class="ho-row ho-row--head" role="row">
            <span role="columnheader">PID</span>
            <span role="columnheader">启动时间</span>
            <span role="columnheader">最后记录</span>
            <span role="columnheader">时长</span>
            <span role="columnheader">记录点</span>
            <span role="columnheader">状态</span>
          </div>
          <div v-for="ins in instances" :key="ins.pid" class="ho-row" role="row">
            <span class="pf-mono" role="cell">{{ ins.pid }}</span>
            <span class="pf-mono" role="cell">{{ ins.startedAt }}</span>
            <span class="pf-mono" role="cell">{{ ins.lastAt || "—" }}</span>
            <span class="pf-mono" role="cell">{{ ins.durationSec != null ? ins.durationSec + " 秒" : "—" }}</span>
            <span class="pf-mono" role="cell">{{ ins.points }}</span>
            <span role="cell">正在记录</span>
          </div>
          <p v-if="!instances.length" class="ho-empty-row">尚无记录点。</p>
        </div>
      </section>

      <footer class="ho-foot">
        <span>显示 {{ instances.length }} 个实例</span>
        <span class="ho-foot__note">同一路径的各次运行分别记录。最多保留 7 天，达到容量上限时提前清理最旧记录。</span>
      </footer>
    </template>

    <!-- 空态（图 6 第一张）：引导去进程列表添加观察 -->
    <div v-else class="ho-empty">
      <span class="ho-empty__icon"><ReIcon name="View" :size="22" /></span>
      <h3>进程观察</h3>
      <p>
        在进程的右键菜单或详细信息中选择「观察进程」，即可持续记录该程序的内存、CPU、GPU、磁盘与网络读数，不受排行榜限制。
      </p>
      <ReButton icon="Menu" :show-text="true" @click="emit('open-processes')">前往进程列表</ReButton>
      <p class="ho-empty__note">
        同一路径的各次运行分别记录。最多保留 7 天，达到容量上限时提前清理最旧记录；停止后保留数据，删除会结束观察并清除记录。
      </p>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use "../_profile-kit.scss";
.ho { display: flex; flex-direction: column; gap: var(--space-2); min-height: 0; flex: 1 1 auto; }
.ho-metrics { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
.ho-metric {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: 3px var(--space-2);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--bg-container);
  font-size: var(--font-size-caption);
  color: var(--text-secondary);
}
.ho-metric.on { background: var(--brand-50); border-color: var(--border-default); color: var(--brand-600); }
.ho-metric__dot { width: 8px; height: 8px; border-radius: 2px; flex: none; }
.ho-metric__dot.tone-ws { background: var(--brand-500); }
.ho-metric__dot.tone-commit { background: var(--metric-cpu); }
.ho-metric__dot.tone-cpu { background: var(--metric-cpu); }
.ho-metric__dot.tone-gpu { background: var(--metric-gpu); }
.ho-metric__dot.tone-disk { background: var(--metric-disk); }
.ho-metric__dot.tone-net { background: var(--metric-net); }
.ho-metric__value { font-size: var(--font-size-caption); color: var(--text-primary); }
.ho-metrics__more { margin-left: auto; display: inline-flex; gap: var(--space-3); font-size: var(--font-size-caption); color: var(--text-tertiary); }
.ho-more[aria-disabled="true"] { cursor: not-allowed; opacity: 0.75; }
.ho-legend { display: flex; align-items: center; gap: var(--space-2); font-size: var(--font-size-small); color: var(--text-secondary); }
.ho-legend__track { display: inline-flex; align-items: center; gap: var(--space-2); }
.ho-legend__hint { color: var(--text-tertiary); font-size: var(--font-size-caption); }
.ho-chart {
  display: grid;
  place-items: center;
  min-height: 260px;
  padding: var(--space-4);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
  color: var(--text-tertiary);
  font-size: var(--font-size-small);
  text-align: center;
}
.ho-range { display: flex; align-items: center; gap: var(--space-2); font-size: var(--font-size-caption); color: var(--text-tertiary); }
.ho-range__bar { flex: 1 1 auto; height: 14px; border: 1px solid var(--border-subtle); border-radius: 7px; display: flex; align-items: center; padding: 0 var(--space-2); color: var(--text-tertiary); }
.ho-object { display: flex; flex-direction: column; gap: var(--space-2); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); background: var(--bg-container); padding: var(--space-3); }
.ho-object__head { display: flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; }
.ho-object__head strong { color: var(--text-primary); font-size: var(--font-size-small); }
.ho-object__path { color: var(--text-tertiary); font-size: var(--font-size-caption); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ho-pill { display: inline-flex; align-items: center; gap: 5px; padding: 0 var(--space-2); border-radius: var(--radius-sm); background: var(--sev-p3-bg); color: var(--sev-p3-text); font-size: var(--font-size-caption); }
.ho-pill i { width: 6px; height: 6px; border-radius: 50%; background: var(--pulse-online); }
.ho-table { display: flex; flex-direction: column; }
.ho-row {
  display: grid;
  grid-template-columns: 80px 170px 170px 100px 80px 100px;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2);
  border-top: 1px solid var(--border-subtle);
  font-size: var(--font-size-small);
  color: var(--text-secondary);
}
.ho-row--head { border-top: 0; color: var(--text-tertiary); font-size: var(--font-size-caption); font-weight: 600; }
.ho-empty-row { margin: 0; padding: var(--space-2); color: var(--text-tertiary); font-size: var(--font-size-small); }
.ho-foot { display: flex; gap: var(--space-3); flex-wrap: wrap; font-size: var(--font-size-caption); color: var(--text-tertiary); }
.ho-foot__note { margin-left: auto; }
.ho-empty { display: flex; flex-direction: column; align-items: center; gap: var(--space-2); padding: var(--space-4); text-align: center; }
.ho-empty__icon { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%; background: var(--brand-50); color: var(--brand-600); }
.ho-empty h3 { margin: 0; font-size: var(--font-size-title); color: var(--text-primary); }
.ho-empty p { margin: 0; max-width: 560px; color: var(--text-secondary); font-size: var(--font-size-small); line-height: 1.7; }
.ho-empty__note { color: var(--text-tertiary) !important; font-size: var(--font-size-caption) !important; }
@media (max-width: 760px) {
  .ho-row { grid-template-columns: 1fr 1fr; row-gap: var(--space-1); }
  .ho-row--head { display: none; }
}
</style>
