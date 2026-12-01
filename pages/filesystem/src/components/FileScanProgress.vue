<!--
  文件管理初始化扫描卡。

  视觉参考“安装进度卡”：大圆形扫描盘 + 环形进度 + 百分比 + 暂停/重扫/打开。
  本组件只负责展示与交互，扫描进度是视觉节奏（数据允许近似），真实文件加载由父组件触发。
  颜色全部使用 koi 令牌，不写死 hex/rgb。
-->
<template>
  <section class="fscan" :class="{ 'is-done': done, 'is-paused': paused }" :aria-busy="!done" aria-live="polite">
    <div class="fscan-card">
      <div class="fscan-orb">
        <span class="fscan-chip fscan-chip--a" aria-hidden="true">
          <span class="fscan-chip-ic" v-html="fileSvg('年度报表.xlsx', false)" />
          <span class="fscan-chip-line" />
        </span>
        <span class="fscan-chip fscan-chip--b" aria-hidden="true">
          <span class="fscan-chip-ic" v-html="fileSvg('项目资料.docx', false)" />
          <span class="fscan-chip-line fscan-chip-line--short" />
        </span>
        <span class="fscan-chip fscan-chip--c" aria-hidden="true">
          <span class="fscan-chip-ic" v-html="fileSvg('归档.zip', false)" />
          <span class="fscan-chip-line" />
        </span>

        <div class="fscan-disc" aria-hidden="true">
          <span class="fscan-ring" :style="{ '--scan-progress': progress }" />
          <span class="fscan-veil" :style="{ '--scan-progress': progress }" />
          <span class="fscan-disc-glow" />
          <span class="fscan-disc-ic">
            <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M6 14a4 4 0 0 1 4-4h10l4 5h14a4 4 0 0 1 4 4v18a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4V14Z" />
              <path d="M6 21h36" />
              <path d="M18 28h12M18 34h8" />
            </svg>
          </span>
          <span class="fscan-disc-state">
            <svg v-if="done" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
              <path d="m5 12.5 4.5 4.5L19 7" />
            </svg>
            <svg v-else-if="paused" viewBox="0 0 24 24" fill="currentColor" stroke="none">
              <path d="M8 5.5 19 12 8 18.5z" />
            </svg>
            <svg v-else viewBox="0 0 24 24" fill="currentColor" stroke="none">
              <rect x="7" y="5" width="3.6" height="14" rx="1.2" />
              <rect x="13.4" y="5" width="3.6" height="14" rx="1.2" />
            </svg>
          </span>
        </div>
      </div>

      <h3 class="fscan-title">{{ titleText }}</h3>
      <p class="fscan-meta">{{ metaText }}</p>
      <div class="fscan-pct" role="progressbar" aria-label="文件扫描进度" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="percent">
        <b>{{ percent }}</b><span>%</span>
      </div>

      <div class="fscan-actions">
        <ReButton v-if="!done" size="small" @click="togglePause">{{ paused ? "继续扫描" : "暂停扫描" }}</ReButton>
        <ReButton size="small" @click="emit('rescan')">重新扫描</ReButton>
        <ReButton v-if="done" size="small" type="primary" @click="emit('open')">打开文件管理</ReButton>
        <ReButton v-else size="small" text @click="emit('skip')">跳过</ReButton>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import { fileSvg } from "../utils/fileKind";

const props = withDefaults(defineProps<{
  /** 父组件拿到的文件总数（0 时用演示值，数据允许近似） */
  fileCount?: number;
  /** 父组件真实加载已完成：进度加速收尾 */
  finishing?: boolean;
}>(), {
  fileCount: 0,
  finishing: false,
});

const emit = defineEmits<{
  (e: "rescan"): void;
  (e: "open"): void;
  (e: "skip"): void;
  (e: "done"): void;
}>();

/** 演示用的扫描总量：真实数量未知时给一个稳定的近似值 */
const FALLBACK_TOTAL = 1286;
const progress = ref(0);
const paused = ref(false);
const done = ref(false);
const speed = ref(0);

const total = computed(() => Math.max(props.fileCount || 0, FALLBACK_TOTAL));
const scanned = computed(() => Math.min(total.value, Math.round(progress.value * total.value)));
const sizeMb = computed(() => Math.round(scanned.value * 0.24));
const percent = computed(() => Math.round(progress.value * 100));
const titleText = computed(() => done.value ? "文件扫描完成" : paused.value ? "扫描已暂停" : "正在扫描文件");
const metaText = computed(() => {
  if (done.value) {
    return `共 ${total.value.toLocaleString("zh-CN")} 个文件 · ${sizeMb.value} MB`;
  }
  if (paused.value) {
    return `已扫描 ${scanned.value.toLocaleString("zh-CN")} / ${total.value.toLocaleString("zh-CN")} 个文件 · ${sizeMb.value} MB`;
  }
  return `已扫描 ${scanned.value.toLocaleString("zh-CN")} / ${total.value.toLocaleString("zh-CN")} 个文件 · ${speed.value} 个/秒`;
});

const reducedMotion = typeof window !== "undefined"
  && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

let raf = 0;
let last = 0;

/** 每一帧推进视觉进度；真实加载完成（finishing）后加速收尾 */
function frame(now: number): void {
  const dt = Math.min(64, now - last) / 1000;
  last = now;
  if (!paused.value && !done.value) {
    const speedFactor = props.finishing ? 1.15 : 0.34;
    const cap = props.finishing ? 1 : 0.92;
    progress.value = Math.min(cap, progress.value + dt * (speedFactor + Math.sin(now / 420) * 0.04));
    speed.value = Math.round(46 + Math.abs(Math.sin(now / 360)) * 88);
    if (progress.value >= 1) {
      finish();
    }
  }
  if (!done.value) {
    raf = requestAnimationFrame(frame);
  }
}

/** 收尾：进度满、取消动画并通知父组件 */
function finish(): void {
  if (done.value) return;
  done.value = true;
  paused.value = false;
  progress.value = 1;
  speed.value = 0;
  cancelAnimationFrame(raf);
  raf = 0;
  emit("done");
}

/** 暂停/继续 */
function togglePause(): void {
  if (done.value) return;
  paused.value = !paused.value;
  if (!paused.value) {
    last = performance.now();
    if (!raf) raf = requestAnimationFrame(frame);
  }
}

onMounted(() => {
  last = performance.now();
  raf = requestAnimationFrame(frame);
});

onBeforeUnmount(() => {
  cancelAnimationFrame(raf);
  raf = 0;
});
</script>

<style scoped>
.fscan {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: grid;
  place-items: center;
  padding: 24px;
  background:
    radial-gradient(circle at 50% 34%, var(--brand-50), transparent 44%),
    linear-gradient(var(--border-subtle) 1px, transparent 1px),
    linear-gradient(90deg, var(--border-subtle) 1px, transparent 1px),
    var(--bg-page);
  background-size: auto, 36px 36px, 36px 36px, auto;
  overflow: hidden;
}
.fscan-card {
  position: relative;
  width: min(360px, 92vw);
  padding: 30px 24px 22px;
  border-radius: 30px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-container);
  box-shadow: var(--shadow-overlay), 0 30px 60px -36px var(--shadow-brand);
  text-align: center;
  color: var(--text-primary);
  animation: fscan-in 0.5s var(--ease-spring);
}
@keyframes fscan-in {
  from { opacity: 0; transform: translateY(14px) scale(0.97); }
}
.fscan-orb {
  position: relative;
  width: 150px;
  height: 150px;
  margin: 0 auto;
}
.fscan-disc {
  position: absolute;
  left: 9px;
  top: 9px;
  width: 132px;
  height: 132px;
  border-radius: 32px;
  overflow: hidden;
  display: grid;
  place-items: center;
  background: var(--brand-gradient);
  box-shadow: var(--shadow-brand), 0 22px 36px -20px var(--shadow-overlay);
  color: var(--text-inverse);
  transition: background 0.4s var(--ease-out), transform 0.4s var(--ease-spring);
}
.fscan.is-done .fscan-disc {
  background: linear-gradient(135deg, var(--status-success), var(--pulse-online));
  animation: fscan-hop 0.7s var(--ease-spring);
}
@keyframes fscan-hop {
  30% { transform: scale(0.9); }
  60% { transform: scale(1.06) translateY(-4px); }
}
.fscan.is-paused .fscan-disc {
  transform: scale(0.96);
}
.fscan-disc-glow {
  position: absolute;
  width: 120px;
  height: 120px;
  right: -58px;
  top: -62px;
  border-radius: 50%;
  background: radial-gradient(circle, var(--bg-container), transparent 65%);
  opacity: 0.32;
}
.fscan-veil {
  position: absolute;
  inset: 0;
  z-index: 0;
  border-radius: inherit;
  background: conic-gradient(transparent calc(var(--scan-progress, 0) * 1turn), color-mix(in srgb, var(--bg-page) 52%, transparent) 0);
  transition: background 0.2s linear;
}
.fscan.is-done .fscan-veil { opacity: 0; }
.fscan-disc-ic {
  position: relative;
  z-index: 1;
  width: 58px;
  height: 58px;
  display: grid;
  place-items: center;
  opacity: 0.94;
}
.fscan-disc-ic svg { width: 100%; height: 100%; }
.fscan-disc-state {
  position: absolute;
  left: 50%;
  top: 50%;
  z-index: 2;
  width: 52px;
  height: 52px;
  margin: -26px 0 0 -26px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  color: var(--text-inverse);
  background: color-mix(in srgb, var(--bg-page) 42%, transparent);
  box-shadow: 0 0 0 3px var(--bg-container);
  transition: opacity 0.3s var(--ease-out), transform 0.4s var(--ease-spring);
}
.fscan-disc-state svg { width: 26px; height: 26px; }
.fscan.is-done .fscan-disc-state {
  background: var(--status-success);
  box-shadow: 0 0 0 3px var(--bg-container);
  animation: fscan-state-in 0.45s var(--ease-spring);
}
@keyframes fscan-state-in {
  from { opacity: 0; transform: scale(0.5); }
}
.fscan-ring {
  position: absolute;
  inset: -9px;
  border-radius: 38px;
  background: conic-gradient(var(--brand-500) calc(var(--scan-progress, 0) * 1turn), var(--bg-fill) 0);
  mask: radial-gradient(farthest-side, transparent calc(100% - 6px), currentColor calc(100% - 5px));
  -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 6px), currentColor calc(100% - 5px));
  color: var(--text-primary);
  transition: background 0.25s linear;
}
.fscan.is-done .fscan-ring {
  background: conic-gradient(var(--status-success) 1turn, transparent 0);
}
.fscan-chip {
  position: absolute;
  z-index: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 9px;
  border-radius: 12px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-elevated);
  box-shadow: var(--shadow-sm);
  animation: fscan-float 4.8s var(--ease-out) infinite;
}
.fscan-chip--a { left: -54px; top: 18px; animation-delay: -0.6s; }
.fscan-chip--b { right: -50px; top: 58px; animation-delay: -2.1s; }
.fscan-chip--c { left: -38px; bottom: 10px; animation-delay: -3.2s; }
.fscan-chip-ic { display: inline-flex; width: 18px; height: 18px; }
.fscan-chip-ic :deep(svg) { width: 18px; height: 18px; }
.fscan-chip-line {
  display: block;
  width: 42px;
  height: 5px;
  border-radius: 999px;
  background: var(--border-default);
}
.fscan-chip-line--short { width: 28px; }
@keyframes fscan-float {
  0%, 100% { transform: translate3d(0, 0, 0); }
  50% { transform: translate3d(0, -6px, 0); }
}
.fscan-title {
  margin: 18px 0 2px;
  font-size: 20px;
  font-weight: 800;
  letter-spacing: -0.02em;
  color: var(--text-primary);
}
.fscan-meta {
  margin: 0;
  min-height: 18px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-tertiary);
  font-variant-numeric: tabular-nums;
}
.fscan-pct {
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 2px;
  margin-top: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--text-primary);
}
.fscan-pct b { font-size: 30px; font-weight: 800; letter-spacing: -0.03em; }
.fscan-pct span { font-size: 15px; font-weight: 800; color: var(--text-tertiary); }
.fscan-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 8px;
  margin-top: 22px;
}
.fscan :focus-visible { outline: 2px solid var(--brand-500); outline-offset: 2px; }

@media (max-width: 560px) {
  .fscan-chip { display: none; }
  .fscan-card { padding: 26px 18px 20px; }
}

@media (prefers-reduced-motion: reduce) {
  .fscan-card,
  .fscan-disc,
  .fscan-disc-state,
  .fscan-chip {
    animation: none;
  }
}
</style>
