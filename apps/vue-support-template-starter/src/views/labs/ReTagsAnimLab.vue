<script setup lang="ts">
/** 临时验收台：只验 ReTags 两种外观切换（stack/idea）。验完即删。 */
import { ref } from 'vue'
import ReTags from '@repo/ui/components/ReTags/index.ts'
import { isSwitchAnimationEnabled, setSwitchAnimationEnabled } from '@repo/ui/components/shared/switchAnimation'

const layout = ref<'stack' | 'idea'>('stack')
const value = ref('生产')
const tabs = ref([
  { label: '生产', name: '生产' },
  { label: '华东', name: '华东' },
  { label: '高频', name: '高频' },
])
const globalOn = ref(isSwitchAnimationEnabled())
function toggleGlobal(): void {
  globalOn.value = !globalOn.value
  setSwitchAnimationEnabled(globalOn.value)
}
</script>

<template>
  <main class="rtl-lab">
    <h1>ReTags 切换过渡（临时台）</h1>
    <div class="rtl-bar">
      <button data-act="toggle" @click="layout = layout === 'stack' ? 'idea' : 'stack'">切换（{{ layout }}）</button>
      <button data-act="toggle-global" @click="toggleGlobal">全局：{{ globalOn ? '开' : '关' }}</button>
    </div>
    <section data-case="tags" class="rtl-row">
      <ReTags v-model="value" :tabs="tabs" :layout="layout" />
    </section>
  </main>
</template>

<style scoped>
.rtl-lab { padding: 16px; color: var(--text-primary); }
.rtl-lab h1 { font-size: 16px; margin: 0 0 8px; }
.rtl-bar { display: flex; gap: 8px; margin-bottom: 12px; }
.rtl-bar button { padding: 4px 10px; border-radius: 8px; border: 1px solid var(--border-default); background: var(--bg-container); font-size: 12px; cursor: pointer; }
.rtl-row { padding: 12px 0; }
</style>
