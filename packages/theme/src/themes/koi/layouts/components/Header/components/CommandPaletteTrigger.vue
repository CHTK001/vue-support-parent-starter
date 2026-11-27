<template>
  <el-tooltip v-if="searchMode === 'icon'" :content="$t('header.commandPalette.tip')">
    <button class="command-palette-trigger" type="button" aria-haspopup="dialog" :aria-expanded="commandPaletteOpen" :aria-label="$t('header.commandPalette.tip')" @click="commandPaletteOpen = true">
      <ReIcon name="anim:tabler:search" size="18" />
    </button>
  </el-tooltip>
  <label v-else class="command-palette-input" :aria-label="$t('header.commandPalette.tip')">
    <ReIcon name="anim:tabler:search" size="18" aria-hidden="true" />
    <input
      v-model="keyword"
      type="search"
      :placeholder="$t('header.commandPalette.placeholder')"
      :aria-label="$t('header.commandPalette.tip')"
      aria-haspopup="dialog"
      :aria-expanded="commandPaletteOpen"
      @click="commandPaletteOpen = true"
      @input="commandPaletteOpen = true"
      @keydown.enter.prevent="commandPaletteOpen = true"
      @keydown.down.prevent="commandPaletteOpen = true"
    />
  </label>
</template>
<script setup lang="ts">
import { commandPaletteKeyword as keyword, commandPaletteOpen } from "./commandPalette";
import { useSearchMode } from "../searchPreferences";
const searchMode = useSearchMode();
</script>
<style scoped>
.command-palette-trigger { display: grid; place-items: center; width: 36px; height: 36px; padding: 0; border: 0; border-radius: var(--radius-md); background: transparent; color: inherit; cursor: pointer; }
.command-palette-trigger:hover { background: var(--el-header-icon-hover-bg-color); }
.command-palette-trigger:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: -2px; }
.command-palette-input { display: flex; align-items: center; gap: 8px; width: clamp(140px, 18vw, 240px); height: 36px; box-sizing: border-box; padding-inline: 10px; border-radius: var(--radius-md); background: var(--el-fill-color-light); color: var(--el-text-color-secondary); box-shadow: inset 0 0 0 1px var(--el-border-color); }
.command-palette-input:focus-within { box-shadow: inset 0 0 0 1px var(--el-color-primary); }
.command-palette-input input { min-width: 0; width: 100%; padding: 0; border: 0; outline: 0; background: transparent; color: var(--el-text-color-primary); font: inherit; font-size: 12px; }
.command-palette-input input::placeholder { color: var(--el-text-color-secondary); }
@media (max-width: 600px) { .command-palette-input { width: min(38vw, 180px); } }
</style>
