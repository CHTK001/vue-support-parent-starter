<script setup lang="ts">
import { Odometer } from "@element-plus/icons-vue";
import { ElPopover } from "element-plus";

defineProps<{
  visible: boolean;
  reference: HTMLElement;
  title: string;
  path: string;
  icon?: string;
  memory: string;
}>();
const emit = defineEmits<{ enter: []; leave: []; close: [] }>();
</script>

<template>
  <ElPopover
    :visible="visible"
    :virtual-ref="reference"
    virtual-triggering
    placement="bottom-start"
    :width="280"
    :offset="8"
    :show-arrow="false"
    :popper-style="{ padding: '0', maxWidth: 'calc(100vw - 24px)', borderRadius: 'var(--radius-lg)', boxShadow: 'var(--shadow-lg)' }"
    :aria-label="title"
  >
    <div class="tab-hover-card" @mouseenter="emit('enter')" @mouseleave="emit('leave')" @keydown.esc="emit('close')">
      <div class="tab-hover-card__heading">
        <ReIcon v-if="icon" :name="icon" :size="20" />
        <strong>{{ title }}</strong>
      </div>
      <div class="tab-hover-card__path">{{ path }}</div>
      <div class="tab-hover-card__memory">
        <el-icon :size="16" aria-hidden="true"><Odometer /></el-icon>
        <span>{{ memory }}</span>
      </div>
    </div>
  </ElPopover>
</template>

<style lang="scss" scoped>
.tab-hover-card {
  color: var(--el-text-color-primary);
  background: var(--el-bg-color-overlay);
  border-radius: var(--radius-lg);
  overflow: hidden;

  &__heading {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 14px 14px 4px;
    strong { font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
  }

  &__path {
    padding: 0 14px 14px;
    color: var(--el-text-color-secondary);
    font-size: 12px;
    overflow-wrap: anywhere;
  }

  &__memory {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 11px 14px;
    border-top: 1px solid var(--el-border-color-lighter);
    background: var(--el-fill-color-light);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
}
</style>
