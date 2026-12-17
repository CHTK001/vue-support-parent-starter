<script setup lang="ts">
/**
 * ProgressTrack —— 「两段不确定扫描 → 定值填充」的进度轨道
 *
 * <p>ReProgressDialog 的 {@code dialog} 与 {@code floating} 两种 layout 共用这一份实现：
 * 同一套动效只写一次，否则两边迟早漂移成两种手感。视觉取自部署卡：还没有真实百分比时
 * 两段色块交替扫过；一旦有了真实进度（或任务已结束），双段淡出、定值填充淡入后按百分比推进；
 * 结束态颜色由 {@code status} 决定。</p>
 *
 * <p><b>纯展示</b>：只读百分比，不请求、不推断业务状态。{@code percentage} 缺省或非有限
 * 数值表示「还没有进度」，不是「0%」。{@code prefers-reduced-motion} 下双段静止为一段指示条。</p>
 *
 * @example
 * <ProgressTrack :percentage="snapshot?.percentage" :status="status" :finished="finished" />
 *
 * @author CH
 * @since 4.0.0.51
 */
import { computed } from "vue";

const props = withDefaults(
  defineProps<{
    /** 进度百分比 0-100；缺省/非数字 = 还没有真实进度（走不确定扫描） */
    percentage?: number;
    /** 任务状态：RUNNING / SUCCESS / FAILED / CANCELLED / UNKNOWN（决定填充色） */
    status?: string;
    /** 是否已结束（结束时即使 0% 也按定值显示，不让「已完成」还在扫） */
    finished?: boolean;
    /** 无障碍名称 */
    label?: string;
  }>(),
  {
    percentage: undefined,
    status: "RUNNING",
    finished: false,
    label: "任务进度",
  },
);

/** 已取整并夹到 0-100，避免后端算出 101 让进度条溢出 */
const percent = computed(() => {
  const raw = props.percentage;
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round(raw)));
});

/** 是否已有真实百分比 */
const hasPercent = computed(
  () => typeof props.percentage === "number" && Number.isFinite(props.percentage),
);

/** 定值模式：有百分比且（已推进或已结束） */
const determinate = computed(() => hasPercent.value && (percent.value > 0 || props.finished));
</script>

<template>
  <div
    class="prog-track"
    :class="{ 'is-determinate': determinate }"
    role="progressbar"
    :aria-label="label"
    aria-valuemin="0"
    aria-valuemax="100"
    :aria-valuenow="determinate ? percent : undefined"
  >
    <span class="prog-track__seg prog-track__seg--a" aria-hidden="true"></span>
    <span class="prog-track__seg prog-track__seg--b" aria-hidden="true"></span>
    <span
      class="prog-track__fill"
      aria-hidden="true"
      :data-state="status"
      :style="{ transform: `scaleX(${percent / 100})` }"
    ></span>
  </div>
</template>

<style scoped>
.prog-track {
  position: relative;
  height: 6px;
  border-radius: 3px;
  background: var(--bg-fill, var(--el-fill-color-light));
  overflow: hidden;
}

/* 不确定态：两段色块交替扫过（0.55s 时间差制造「排队推进」的层次） */
.prog-track__seg {
  position: absolute;
  top: 0;
  bottom: 0;
  border-radius: inherit;
  background: var(--brand-500, var(--el-color-primary));
  opacity: 1;
  transition: opacity 0.4s var(--ease-out, ease-out);
}

.prog-track__seg--a {
  animation: prog-seg-a 1.6s cubic-bezier(0.65, 0.05, 0.35, 1) infinite;
}

.prog-track__seg--b {
  animation: prog-seg-b 1.6s cubic-bezier(0.25, 0.6, 0.4, 1) 0.55s infinite;
}

@keyframes prog-seg-a {
  0% {
    left: -35%;
    right: 100%;
  }
  60% {
    left: 100%;
    right: -90%;
  }
  100% {
    left: 100%;
    right: -90%;
  }
}

@keyframes prog-seg-b {
  0% {
    left: -200%;
    right: 100%;
  }
  60% {
    left: 107%;
    right: -8%;
  }
  100% {
    left: 107%;
    right: -8%;
  }
}

/* 定值态：双段淡出后停帧，填充淡入并按百分比推进 */
.prog-track.is-determinate .prog-track__seg {
  opacity: 0;
  /* 淡出后停帧，别让隐藏的常驻动画白烧合成帧 */
  animation-play-state: paused;
}

.prog-track__fill {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 100%;
  border-radius: inherit;
  background: var(--brand-500, var(--el-color-primary));
  transform-origin: 0 50%;
  opacity: 0;
  transition:
    transform 0.5s var(--ease-out, ease-out),
    opacity 0.3s var(--ease-out, ease-out),
    background-color 0.4s var(--ease-out, ease-out);
}

.prog-track.is-determinate .prog-track__fill {
  opacity: 1;
}

.prog-track__fill[data-state="SUCCESS"] {
  background: var(--status-success, var(--el-color-success));
}

.prog-track__fill[data-state="FAILED"] {
  background: var(--status-error, var(--el-color-danger));
}

.prog-track__fill[data-state="CANCELLED"],
.prog-track__fill[data-state="UNKNOWN"] {
  background: var(--status-warning, var(--el-color-warning));
}

/* 尊重系统「减少动态效果」偏好 */
@media (prefers-reduced-motion: reduce) {
  .prog-track__seg--a,
  .prog-track__seg--b {
    animation: none;
  }
  /* 动画关掉后双段会失去位移，留一段静止指示条，免得轨道全空 */
  .prog-track__seg--a {
    left: 0;
    right: 62%;
  }
  .prog-track__seg,
  .prog-track__fill {
    transition: none;
  }
}
</style>
