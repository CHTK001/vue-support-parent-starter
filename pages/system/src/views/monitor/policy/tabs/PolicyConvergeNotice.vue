<script setup lang="ts">
/**
 * 旧策略页签的收敛说明：可写入口统一收在「策略中心」页签，
 * 本组件只做只读说明与深链跳转，不再维护第二套可写表单（避免双写分叉）。
 */
import { useI18n } from "vue-i18n";
import ReButton from "@repo/ui/re-button";

const { t } = useI18n();

const props = defineProps<{
  /** 深链目标策略模块键（如 gray / system / cors） */
  module: string;
}>();

const emit = defineEmits<{ (e: "goto-center", module: string): void }>();
</script>

<template>
  <div class="pconverge">
    <p class="pconverge__text">{{ t("policy.converge.text", { module: props.module }) }}</p>
    <ReButton
      layout="square"
      type="primary"
      icon="Lock"
      :tip="t('policy.converge.goto')"
      :aria-label="t('policy.converge.goto')"
      @click="emit('goto-center', props.module)"
    >
      {{ t("policy.converge.goto") }}
    </ReButton>
  </div>
</template>

<style scoped lang="scss">
.pconverge {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
  padding: 20px;
}

.pconverge__text {
  margin: 0;
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.6;
}
</style>
