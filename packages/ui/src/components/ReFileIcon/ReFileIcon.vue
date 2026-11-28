<script setup lang="ts">
/** Official Fluent UI file artwork, resolved locally by extension. */
import { computed } from "vue";
import { resolveFileIcon } from "@repo/assets/file-icons";

defineOptions({ name: "ReFileIcon" });
const props = withDefaults(defineProps<{
  name?: string;
  ext?: string;
  directory?: boolean;
  kind?: string;
  size?: number;
}>(), { size: 24 });
const src = computed(() => resolveFileIcon(props));
</script>

<template>
  <img class="re-file-icon" :src="src" alt="" aria-hidden="true" draggable="false"
    :width="size" :height="size" decoding="async" />
</template>

<style scoped>
.re-file-icon { display: inline-block; flex: none; object-fit: contain; vertical-align: middle; }
</style>
