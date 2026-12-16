<script setup lang="ts">
/**
 * 临时验收台（第二批）：其余声明 layout 的 Re* 组件是否被统一切换过渡覆盖。验完即删。
 */
import { ref } from 'vue'
import ReButton from '@repo/ui/components/ReButton/ReButton.vue'
import ReTags from '@repo/ui/components/ReTags/index.ts'
import ReForm from '@repo/ui/components/ReForm/index.ts'
import RePassword from '@repo/ui/components/RePassword/index.ts'
import ReEmpty from '@repo/ui/components/ReEmpty/index.ts'
import ReStatCard from '@repo/ui/components/ReStatCard/index.ts'
import ReImageGroup from '@repo/ui/components/ReImageGroup/index.vue'
import { isSwitchAnimationEnabled, setSwitchAnimationEnabled } from '@repo/ui/components/shared/switchAnimation'

const btnLayout = ref<'el' | 'modern'>('el')
const tagsLayout = ref<'stack' | 'idea'>('stack')
const formLayout = ref<'el' | 'modern'>('el')
const pwdLayout = ref<'el' | 'modern'>('el')
const emptyLayout = ref<'el' | 'modern'>('el')
const statLayout = ref<'auto' | 'stacked'>('auto')
const imgLayout = ref<'grid' | 'masonry'>('grid')

const pwd = ref('secret-123')
const tagValue = ref('生产')
const tagTabs = ref([
  { label: '生产', name: '生产' },
  { label: '华东', name: '华东' },
  { label: '高频', name: '高频' },
])
const formFields = ref([{ prop: 'name', label: '名称', type: 'input', value: '示例' }])
/** 16×16 透明 PNG，避免 lab 依赖外部图片 */
const px = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const images = ref([
  { src: px, alt: '图 1' },
  { src: px, alt: '图 2' },
  { src: px, alt: '图 3' },
])

const globalOn = ref(isSwitchAnimationEnabled())
function toggleGlobal(): void {
  globalOn.value = !globalOn.value
  setSwitchAnimationEnabled(globalOn.value)
}
const probeApi = { enabled: () => isSwitchAnimationEnabled(), set: (v: boolean) => setSwitchAnimationEnabled(v) }
;(window as unknown as Record<string, unknown>).__koiAnim = probeApi
</script>

<template>
  <main class="swb-lab">
    <h1>Re* 布局切换过渡（第二批）验收</h1>
    <p class="swb-hint">逐行点「切换」改 layout：应看到该组件淡入 + 轻微上移。全局开关：{{ globalOn ? '开' : '关' }}</p>
    <div class="swb-bar">
      <button class="swb-btn" data-act="toggle-global" @click="toggleGlobal">全局动画：{{ globalOn ? '开' : '关' }}</button>
    </div>

    <section class="swb-row" data-case="button">
      <span class="swb-tag">ReButton</span>
      <div class="swb-body"><ReButton :layout="btnLayout" text="提交" /></div>
      <button class="swb-btn" data-act="switch" @click="btnLayout = btnLayout === 'el' ? 'modern' : 'el'">切换</button>
    </section>

    <section class="swb-row" data-case="tags">
      <span class="swb-tag">ReTags</span>
      <div class="swb-body"><ReTags v-model="tagValue" :tabs="tagTabs" :layout="tagsLayout" /></div>
      <button class="swb-btn" data-act="switch" @click="tagsLayout = tagsLayout === 'stack' ? 'idea' : 'stack'">切换</button>
    </section>

    <section class="swb-row" data-case="form">
      <span class="swb-tag">ReForm</span>
      <div class="swb-body"><ReForm :model="{}" :fields="formFields" :layout="formLayout" /></div>
      <button class="swb-btn" data-act="switch" @click="formLayout = formLayout === 'el' ? 'modern' : 'el'">切换</button>
    </section>

    <section class="swb-row" data-case="password">
      <span class="swb-tag">RePassword</span>
      <div class="swb-body"><RePassword v-model="pwd" :layout="pwdLayout" /></div>
      <button class="swb-btn" data-act="switch" @click="pwdLayout = pwdLayout === 'el' ? 'modern' : 'el'">切换</button>
    </section>

    <section class="swb-row" data-case="empty">
      <span class="swb-tag">ReEmpty</span>
      <div class="swb-body"><ReEmpty :layout="emptyLayout" description="暂无数据" /></div>
      <button class="swb-btn" data-act="switch" @click="emptyLayout = emptyLayout === 'el' ? 'modern' : 'el'">切换</button>
    </section>

    <section class="swb-row" data-case="stat">
      <span class="swb-tag">ReStatCard</span>
      <div class="swb-body"><ReStatCard :layout="statLayout" title="在线主机" :value="128" /></div>
      <button class="swb-btn" data-act="switch" @click="statLayout = statLayout === 'auto' ? 'stacked' : 'auto'">切换</button>
    </section>

    <section class="swb-row" data-case="image">
      <span class="swb-tag">ReImageGroup</span>
      <div class="swb-body"><ReImageGroup :src-list="images" :layout="imgLayout" :columns="3" /></div>
      <button class="swb-btn" data-act="switch" @click="imgLayout = imgLayout === 'grid' ? 'masonry' : 'grid'">切换</button>
    </section>
  </main>
</template>

<style scoped>
.swb-lab { padding: 16px 20px; color: var(--text-primary); }
.swb-lab h1 { font-size: 18px; margin: 0 0 6px; }
.swb-hint { font-size: 12px; color: var(--text-secondary); margin: 0 0 12px; }
.swb-bar { display: flex; gap: 8px; margin-bottom: 12px; }
.swb-btn { padding: 4px 10px; border-radius: 8px; border: 1px solid var(--border-default); background: var(--bg-container); color: var(--text-primary); font-size: 12px; cursor: pointer; }
.swb-row { display: flex; align-items: center; gap: 12px; padding: 12px 0; border-bottom: 1px dashed var(--border-subtle); }
.swb-tag { width: 120px; flex: none; font-size: 12px; color: var(--text-secondary); }
.swb-body { flex: 1; min-width: 0; max-width: 460px; }
</style>
