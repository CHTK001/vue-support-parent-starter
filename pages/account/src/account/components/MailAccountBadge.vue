<template>
  <span class="mb-brand" :class="`is-${brand.key}`" :title="brand.title">
    <img
      v-if="brand.icon && !failed"
      class="mb-brand__img"
      :src="brand.icon"
      :alt="brand.title"
      loading="lazy"
      referrerpolicy="no-referrer"
      @error="failed = true"
    />
    <span v-else class="mb-brand__letter" aria-hidden="true">{{ brand.short }}</span>
  </span>
</template>

<script setup lang="ts">
/**
 * 邮箱服务商徽标：优先显示官方邮箱站点 favicon，取不到回落首字符徽标。
 *
 * <p>统一收件箱里一封信来自哪个邮箱只能靠这个徽标区分（同一个人名可能在多个
 * 账号下出现）；徽标不参与布局尺寸，外部容器决定大小。</p>
 */
import { computed, ref, watch } from 'vue';
import { brandOf } from '../utils/mailProvider';

const props = defineProps<{
  /** 账号（username / vendor / name 任一可用于识别服务商） */
  account?: { username?: string; vendor?: string; channelKey?: string; name?: string } | null;
}>();

const failed = ref(false);
const brand = computed(() => brandOf(props.account));

// 换账号时重新尝试图标（同一组件被复用在多行上）
watch(brand, () => {
  failed.value = false;
});
</script>

<style scoped>
.mb-brand {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 16px;
  height: 16px;
  overflow: hidden;
  border-radius: 4px;
  background: var(--bg-fill);
  color: var(--text-secondary);
}

.mb-brand__img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.mb-brand__letter {
  font-size: 9px;
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.02em;
}
</style>
