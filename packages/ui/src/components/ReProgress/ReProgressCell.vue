<script setup lang="ts">
/**
 * ReProgressCell —— 表格里的「进度」单元格
 *
 * 设计要点：
 *   - 左侧细进度条 + 右侧一行短文案（百分比 / 读数 / 状态词），列宽再窄也不挤成两行
 *   - 鼠标悬停或键盘聚焦时用 popover 展示完整明细（label/value 键值行）
 *   - 没有真实数据时只渲染「—」，不画一条假进度（0% 会被读成「刚开始」）
 *   - 颜色只走 koi / rm 令牌，状态语义由调用方按业务给（success / failed / running / pending）
 */
import { computed } from "vue";
import { ElPopover } from "element-plus";
import ReProgress from "./ReProgress.vue";
import type { ReProgressColor, ReProgressStatus } from "./types";

defineOptions({ name: "ReProgressCell", inheritAttrs: false });

/** 明细行：键值对，值允许为空字符串（渲染为「—」） */
interface ReProgressCellDetail {
  label: string;
  value?: string | number | null;
}

const props = withDefaults(
  defineProps<{
    /** 完成度 0~1；null/undefined 表示没有可用的进度数据 */
    progress?: number | null;
    /** 业务状态：成功 / 失败 / 运行中 / 待执行 */
    status?: "success" | "failed" | "running" | "pending";
    /** 进度条右侧的短文案，缺省按 progress 渲染百分比 */
    label?: string;
    /** popover 标题，缺省无标题 */
    title?: string;
    /** popover 明细行 */
    details?: ReProgressCellDetail[];
    /** 无数据时的占位文案 */
    emptyText?: string;
    /** 无障碍描述，缺省由 title + label 组合 */
    ariaLabel?: string;
  }>(),
  {
    progress: null,
    status: "pending",
    label: "",
    title: "",
    details: () => [],
    emptyText: "—",
    ariaLabel: "",
  },
);

const hasData = computed(() => typeof props.progress === "number" && Number.isFinite(props.progress));

const clamped = computed(() => Math.max(0, Math.min(1, props.progress ?? 0)));

const text = computed(() => {
  if (!hasData.value) return props.emptyText;
  if (props.label) return props.label;
  return `${Math.round(clamped.value * 100)}%`;
});

const color = computed<ReProgressColor>(() => {
  if (props.status === "success") return "success";
  if (props.status === "failed") return "danger";
  if (props.status === "running") return "primary";
  return "info";
});

const barStatus = computed<ReProgressStatus>(() => {
  if (props.status === "success") return "success";
  if (props.status === "failed") return "failed";
  if (props.status === "running") return "running";
  return "pending";
});

const rows = computed(() => (props.details ?? []).filter((row) => row && row.label));

const a11y = computed(() => {
  if (props.ariaLabel) return props.ariaLabel;
  const head = props.title ? `${props.title} ` : "";
  return `${head}进度 ${text.value}`;
});
</script>

<template>
  <div class="re-progress-cell" v-bind="$attrs">
    <span v-if="!hasData" class="re-progress-cell__empty">{{ emptyText }}</span>
    <ElPopover
      v-else
      placement="top"
      trigger="hover"
      :width="264"
      :show-after="120"
      :hide-after="80"
      popper-class="re-progress-cell__popper"
      :disabled="!rows.length"
    >
      <template #reference>
        <span class="re-progress-cell__trigger" tabindex="0" :aria-label="a11y" role="img">
          <ReProgress
            class="re-progress-cell__bar"
            :progress="clamped"
            :color="color"
            :status="barStatus"
            :height="6"
            :stripe="status === 'running'"
          />
          <em class="re-progress-cell__text" :class="`is-${status}`">{{ text }}</em>
        </span>
      </template>
      <div class="re-progress-cell__panel">
        <p v-if="title" class="re-progress-cell__title">{{ title }}</p>
        <dl class="re-progress-cell__list">
          <template v-for="row in rows" :key="row.label">
            <dt>{{ row.label }}</dt>
            <dd>{{ row.value === null || row.value === undefined || row.value === "" ? "—" : row.value }}</dd>
          </template>
        </dl>
      </div>
    </ElPopover>
  </div>
</template>

<style scoped>
.re-progress-cell {
  display: flex;
  align-items: center;
  min-width: 0;
}

.re-progress-cell__empty {
  color: var(--el-text-color-placeholder);
}

.re-progress-cell__trigger {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 0;
  border-radius: var(--radius-sm, 6px);
  cursor: default;
}

.re-progress-cell__trigger:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}

.re-progress-cell__bar {
  flex: 1 1 auto;
  min-width: 42px;
}

.re-progress-cell__text {
  flex: 0 0 auto;
  font-style: normal;
  font-size: 12px;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}

.re-progress-cell__text.is-success { color: var(--el-color-success); }
.re-progress-cell__text.is-failed { color: var(--el-color-danger); }
.re-progress-cell__text.is-running { color: var(--el-color-primary); }

.re-progress-cell__panel {
  display: grid;
  gap: 8px;
}

.re-progress-cell__title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.re-progress-cell__list {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 4px 12px;
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
}

.re-progress-cell__list dt {
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}

.re-progress-cell__list dd {
  margin: 0;
  color: var(--el-text-color-primary);
  text-align: right;
  overflow-wrap: anywhere;
}

@media (prefers-reduced-motion: reduce) {
  .re-progress-cell__trigger {
    transition: none;
  }
}
</style>
