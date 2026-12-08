<template>
  <div class="re-switch-default" :class="{ 're-switch-default--locked': locked }">
    <SwitchLabel :title="title" :sub="sub" :tip="tip" :description="description" />
    <ElSwitch
      v-bind="$attrs"
      v-model="modelValue"
      class="re-switch-default__switch"
      :disabled="locked"
    >
      <template v-if="locked" #active-action>
        <SwitchLock />
      </template>
      <template v-if="locked" #inactive-action>
        <SwitchLock />
      </template>
    </ElSwitch>
  </div>
</template>

<script setup lang="ts">
/**
 * DefaultReSwitch —— 原生行内开关（标题在左、开关在右）
 *
 * <p>文案四件套（title / sub / tip / description）都走共享的 SwitchLabel，
 * 与 card / square 保持一致 —— 此前这里只认 title，sub / tip / description
 * 传进来会静默变成按钮上的无效 DOM 属性。</p>
 *
 * <p>锁定时用 disabled 阻止用户切换（键盘也不可操作），但保留当前开/关配色，
 * 并在滑块内显示锁图标；外部仍可通过 v-model 更新值。</p>
 */
import { ElSwitch } from "element-plus";
import SwitchLabel from "../shared/SwitchLabel.vue";
import SwitchLock from "../shared/SwitchLock.vue";

defineOptions({ name: "DefaultReSwitch", inheritAttrs: true });

defineProps<{
  title?: string;
  sub?: string;
  tip?: string;
  description?: string;
  /** 锁定：用户不能切换，滑块内显示锁图标 */
  locked?: boolean;
}>();

const modelValue = defineModel<boolean | string | number>({ default: false });
</script>

<style lang="scss" scoped>
.re-switch-default {
  display: inline-flex;
  align-items: center;
  gap: 12px;
}

/* disabled 默认把整个开关降到 0.6 透明度；锁定态仍要能读出当前开关状态，
   所以保留原色，仅把光标改成不可操作。 */
.re-switch-default--locked :deep(.el-switch.is-disabled) {
  opacity: 1;
}

.re-switch-default--locked :deep(.el-switch__core) {
  cursor: not-allowed;
}

.re-switch-default--locked :deep(.el-switch__action) {
  color: var(--el-text-color-regular);
}
</style>
