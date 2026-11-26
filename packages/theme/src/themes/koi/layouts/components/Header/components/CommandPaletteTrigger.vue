<template>
  <el-tooltip :content="$t('header.commandPalette.tip')">
    <button class="command-palette-trigger" type="button" :aria-label="$t('header.commandPalette.tip')" @click="commandPaletteOpen = true">
      <ReIcon name="anim:tabler:search" size="18" />
    </button>
  </el-tooltip>
</template>
<script setup lang="ts">
import { commandPaletteOpen } from "./commandPalette";
</script>
<style scoped>
.command-palette-trigger { display: grid; place-items: center; width: 36px; height: 36px; padding: 0; border: 0; border-radius: var(--radius-md); background: transparent; color: inherit; cursor: pointer; }
.command-palette-trigger:hover { background: var(--el-header-icon-hover-bg-color); }
.command-palette-trigger:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: -2px; }
</style>
