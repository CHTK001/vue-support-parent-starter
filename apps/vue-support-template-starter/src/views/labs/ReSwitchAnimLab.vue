<script setup lang="ts">
/**
 * 临时验收台：Re* 组件「外观/布局切换」过渡动画 + 启停。验完即删。
 */
import { ref, shallowRef } from 'vue'
import ReSelect from '@repo/ui/components/ReSelect/ReSelect.vue'
import ReInput from '@repo/ui/components/ReInput/ReInput.vue'
import ReSwitch from '@repo/ui/components/ReSwitch/ReSwitch.vue'
import ReSegmented from '@repo/ui/components/ReSegmented/index.ts'
import ReCard from '@repo/ui/components/ReCard/index.ts'
import ReTrend from '@repo/ui/components/ReTrend/ReTrend.vue'
import { isSwitchAnimationEnabled, setSwitchAnimationEnabled } from '@repo/ui/components/shared/switchAnimation'

const selectLayout = ref<'el' | 'modern'>('el')
const inputLayout = ref<'el' | 'modern'>('el')
const switchLayout = ref<'el' | 'square' | 'card' | 'modern'>('el')
const segmentedLayout = ref<'el' | 'icon'>('el')
const cardLayout = ref<'el' | 'simple'>('el')
const trendLayout = ref<'el' | 'modern'>('el')

const value = ref('选项一')
const options = [
  { label: '选项一', value: '选项一' },
  { label: '选项二', value: '选项二' },
  { label: '选项三', value: '选项三' },
]
const text = ref('可切换布局的输入框')
const on = ref(true)
const segmented = ref('a')
const segOptions = [
  { label: '甲', value: 'a' },
  { label: '乙', value: 'b' },
  { label: '丙', value: 'c' },
]

/** 全局开关状态（供探针读写） */
const globalOn = ref(isSwitchAnimationEnabled())
function toggleGlobal(): void {
  globalOn.value = !globalOn.value
  setSwitchAnimationEnabled(globalOn.value)
}
/** 组件级覆盖：ReInput 固定关，验证 prop 优先于全局 */
const inputSwitchAnimation = shallowRef(false)

// 探针句柄：避免依赖打包后的模块导出路径
const probeApi = {
  enabled: () => isSwitchAnimationEnabled(),
  set: (v: boolean) => setSwitchAnimationEnabled(v),
  refs: () => ({
    select: selectLayout.value,
    input: inputLayout.value,
    switch: switchLayout.value,
    segmented: segmentedLayout.value,
    card: cardLayout.value,
    trend: trendLayout.value,
  }),
}
;(window as unknown as Record<string, unknown>).__koiAnim = probeApi
</script>

<template>
  <main class="swa-lab">
    <h1>Re* 布局切换动画验收（临时台）</h1>
    <p class="swa-hint">
      逐行点击「切换」按钮改 layout：应看到该组件淡入 + 轻微上移。全局开关可即时启停（{{ globalOn ? '开' : '关' }}）。
    </p>
    <div class="swa-bar">
      <button class="swa-btn" data-act="toggle-global" @click="toggleGlobal">
        全局动画：{{ globalOn ? '开' : '关' }}
      </button>
      <button class="swa-btn" data-act="toggle-input-prop" @click="inputSwitchAnimation = !inputSwitchAnimation">
        输入框组件开关：{{ inputSwitchAnimation ? '开' : '关' }}
      </button>
    </div>

    <section class="swa-row" data-case="select">
      <span class="swa-tag">ReSelect</span>
      <div class="swa-body"><ReSelect v-model="value" :options="options" :layout="selectLayout" /></div>
      <button class="swa-btn" data-act="switch" @click="selectLayout = selectLayout === 'el' ? 'modern' : 'el'">切换</button>
    </section>

    <section class="swa-row" data-case="input">
      <span class="swa-tag">ReInput</span>
      <div class="swa-body">
        <ReInput v-model="text" :layout="inputLayout" :switch-animation="inputSwitchAnimation" />
      </div>
      <button class="swa-btn" data-act="switch" @click="inputLayout = inputLayout === 'el' ? 'modern' : 'el'">切换</button>
    </section>

    <section class="swa-row" data-case="switch">
      <span class="swa-tag">ReSwitch</span>
      <div class="swa-body"><ReSwitch v-model="on" :layout="switchLayout" /></div>
      <button
        class="swa-btn"
        data-act="switch"
        @click="switchLayout = switchLayout === 'el' ? 'square' : switchLayout === 'square' ? 'card' : switchLayout === 'card' ? 'modern' : 'el'"
      >
        切换
      </button>
    </section>

    <section class="swa-row" data-case="segmented">
      <span class="swa-tag">ReSegmented</span>
      <div class="swa-body"><ReSegmented v-model="segmented" :options="segOptions" :layout="segmentedLayout" /></div>
      <button class="swa-btn" data-act="switch" @click="segmentedLayout = segmentedLayout === 'el' ? 'icon' : 'el'">切换</button>
    </section>

    <section class="swa-row" data-case="card">
      <span class="swa-tag">ReCard</span>
      <div class="swa-body"><ReCard :layout="cardLayout" title="卡片标题">卡片内容</ReCard></div>
      <button class="swa-btn" data-act="switch" @click="cardLayout = cardLayout === 'el' ? 'simple' : 'el'">切换</button>
    </section>

    <section class="swa-row" data-case="trend">
      <span class="swa-tag">ReTrend</span>
      <div class="swa-body"><ReTrend :value="12.5" :layout="trendLayout" /></div>
      <button class="swa-btn" data-act="switch" @click="trendLayout = trendLayout === 'el' ? 'modern' : 'el'">切换</button>
    </section>
  </main>
</template>

<style scoped>
.swa-lab { padding: 16px 20px; color: var(--text-primary); }
.swa-lab h1 { font-size: 18px; margin: 0 0 6px; }
.swa-hint { font-size: 12px; color: var(--text-secondary); margin: 0 0 12px; }
.swa-bar { display: flex; gap: 8px; margin-bottom: 12px; }
.swa-btn { padding: 4px 10px; border-radius: 8px; border: 1px solid var(--border-default); background: var(--bg-container); color: var(--text-primary); font-size: 12px; cursor: pointer; }
.swa-row { display: flex; align-items: center; gap: 12px; padding: 10px 0; border-bottom: 1px dashed var(--border-subtle); }
.swa-tag { width: 110px; flex: none; font-size: 12px; color: var(--text-secondary); }
.swa-body { flex: 1; min-width: 0; max-width: 420px; }
</style>
