<script setup lang="ts">
/**
 * RePassword — 密码输入框
 *
 * <p>在 ReInput 之上固定 `type="password"`，默认开启明文切换眼睛；
 * 布局与 ReInput 保持一致（`el` 默认 / `modern`），属性、事件与插槽全部透传。</p>
 */
import ReInput from "../ReInput";

defineOptions({ name: "RePassword", inheritAttrs: false });

const model = defineModel<string | number | null | undefined>({ default: "" });

const props = withDefaults(
  defineProps<{
    /** 布局：el（默认，el-input）/ modern（现代化扁平输入框） */
    layout?: "el" | "modern";
    /** 是否显示明文切换按钮（默认开启） */
    showPassword?: boolean;
  }>(),
  {
    layout: "el",
    showPassword: true,
  },
);

const emit = defineEmits<{
  (e: "input", value: string | number | null | undefined): void;
  (e: "change", value: string | number | null | undefined): void;
  (e: "clear"): void;
}>();
</script>

<template>
  <ReInput
    v-model="model"
    v-bind="$attrs"
    type="password"
    :layout="props.layout"
    :show-password="props.showPassword"
    @input="(value: string | number | null | undefined) => emit('input', value)"
    @change="(value: string | number | null | undefined) => emit('change', value)"
    @clear="emit('clear')"
  >
    <template v-for="(_, name) in $slots" #[name]="slotProps">
      <slot :name="name" v-bind="slotProps ?? {}" />
    </template>
  </ReInput>
</template>
