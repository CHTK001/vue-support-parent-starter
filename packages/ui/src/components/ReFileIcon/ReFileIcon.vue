<script setup lang="ts">
/** Official Fluent UI file artwork, resolved locally by extension. */
import { computed } from "vue";
import { fileIconUrl, resolveFileIcon } from "@repo/assets/file-icons";

defineOptions({ name: "ReFileIcon" });
const props = withDefaults(defineProps<{
  name?: string;
  ext?: string;
  directory?: boolean;
  kind?: string;
  /** 直接指定图标名（`folder` / `code` / `md` / `xml` …），优先于按名称/后缀解析 */
  icon?: string;
  size?: number;
}>(), { size: 24 });
const src = computed(() => {
  if (props.icon) return fileIconUrl(props.icon);
  return resolveFileIcon({ name: props.name, ext: props.ext, directory: props.directory, kind: props.kind });
});
</script>

<template>
  <img class="re-file-icon" :src="src" alt="" aria-hidden="true" draggable="false"
    :width="size" :height="size" decoding="async" />
</template>

<style scoped>
.re-file-icon { display: inline-block; flex: none; object-fit: contain; vertical-align: middle; }
</style>
