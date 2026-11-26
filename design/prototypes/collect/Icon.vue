<script setup lang="ts">
withDefaults(defineProps<{ name: string; size?: number }>(), { size: 18 });
const paths: Record<string, string> = {
  layers: 'M12 3 3 8l9 5 9-5-9-5ZM3 12l9 5 9-5M3 16l9 5 9-5',
  clock: 'M12 8v5l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z',
  database: 'M20 6c0 2-3.6 3-8 3S4 8 4 6s3.6-3 8-3 8 1 8 3ZM4 6v12c0 2 3.6 3 8 3s8-1 8-3V6M4 12c0 2 3.6 3 8 3s8-1 8-3',
  activity: 'M3 12h4l3-8 4 16 3-8h4',
  settings: 'M9 4h6l1 3 3 1 2 5-2 2-1 4-5 2-2-2-4-1-2-5 2-2 1-4 3-1ZM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  search: 'm16 16 5 5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  plus: 'M12 5v14M5 12h14', arrow: 'M4 12h16m-6-6 6 6-6 6',
  chevron: 'm9 5 7 7-7 7', play: 'm8 4 12 8-12 8V4Z',
  pause: 'M8 5v14M16 5v14', check: 'm5 12 4 4L19 6', close: 'm6 6 12 12M6 18 18 6',
  globe: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18Z',
  scan: 'M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5M7 9h10M7 13h10M7 17h6',
  filter: 'M3 4h18l-7 8v7l-4 2v-9L3 4Z',
  folder: 'M3 7V4h6l3 3h9v13H3V7Z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  warning: 'm12 3 10 18H2L12 3ZM12 9v5m0 3h.01',
  moon: 'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  expand: 'M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5',
  refresh: 'M20 8V3l-3 3a8 8 0 1 0 3 9M20 8h-5',
  code: 'm8 6-6 6 6 6m8-12 6 6-6 6m-5 2 2-16',
  branch: 'M6 3v12a4 4 0 0 0 4 4h8M6 8h8a4 4 0 0 0 4-4M4 3h4M16 2h4M16 17h4',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  back: 'M20 12H4m6-6-6 6 6 6',
};
</script>
<template><svg :width="size" :height="size" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="paths[name] || paths.layers" /></svg></template>
