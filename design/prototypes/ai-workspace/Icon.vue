<script setup lang="ts">
defineProps<{ name: string }>()
const paths: Record<string, string> = {
  chat: 'M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-1 2V11.5A8.5 8.5 0 0 1 11.5 3h1A8.5 8.5 0 0 1 21 11.5Z M8 10h8 M8 14h5',
  model: 'M12 3 3 8l9 5 9-5-9-5Z M3 12l9 5 9-5 M3 16l9 5 9-5',
  book: 'M12 6v15 M12 6C8 3 4 3 2 4v15c4-1 7 0 10 2 3-2 6-3 10-2V4c-2-1-6-1-10 2Z',
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  chart: 'M4 3v17h17 M9 16v-5 M14 16V6 M19 16V9',
  settings: 'M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1 1-3Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  plus: 'M12 5v14 M5 12h14', search: 'M15 15l6 6 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  arrow: 'M5 12h14 M13 6l6 6-6 6', chevron: 'm9 5 7 7-7 7', down: 'm6 9 6 6 6-6',
  close: 'm6 6 12 12 M18 6 6 18', menu: 'M4 6h16 M4 12h16 M4 18h16',
  sun: 'M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1 1 M18 18l1 1 M5 19l1-1 M18 6l1-1 M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0Z',
  moon: 'M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z', folder: 'M3 6h6l2 2h10v12H3V6Z',
  file: 'M5 3h9l5 5v13H5V3Z M14 3v6h5 M8 13h8 M8 17h5',
  globe: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z M3 12h18 M12 3c5 5 5 13 0 18-5-5-5-13 0-18Z',
  code: 'm8 6-6 6 6 6 M16 6l6 6-6 6 M14 3l-4 18',
  database: 'M3 6c0-5 18-5 18 0s-18 5-18 0Z M3 6v12c0 5 18 5 18 0V6 M3 12c0 5 18 5 18 0',
  person: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z M4 21v-2a8 8 0 0 1 16 0v2',
  send: 'm12 4 8 8 M12 4l-8 8 M12 4v17', attach: 'm8 12 7-7a3 3 0 0 1 4 4L9 19a5 5 0 0 1-7-7l9-9 M5 14l9-9',
  more: 'M5 12h1 M11 12h1 M17 12h1', check: 'm5 12 4 4L19 6', copy: 'M8 8h13v13H8V8Z M16 8V3H3v13h5',
  refresh: 'M20 8A8 8 0 1 0 20 16 M20 3v5h-5', download: 'M12 3v13 M7 11l5 5 5-5 M4 19v2h16v-2',
  upload: 'M12 17V4 M7 9l5-5 5 5 M4 19v2h16v-2', trash: 'M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7',
  panel: 'M3 4h18v16H3V4Z M15 4v16', shield: 'm12 2 9 4v6c0 5-9 10-9 10S3 17 3 12V6l9-4Z m-4 10 3 3 5-6',
}
</script>

<template>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="paths[name] || paths.grid" /></svg>
</template>
