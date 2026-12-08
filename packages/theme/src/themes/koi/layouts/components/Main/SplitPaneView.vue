<template>
  <component v-if="resolved" :is="resolved" />
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useRouter } from "vue-router";

const props = defineProps<{ path: string }>();
const router = useRouter();
const resolved = computed(() => {
  try {
    const route = router.resolve(props.path);
    return route.matched.at(-1)?.components?.default ?? null;
  } catch { return null; }
});
</script>
