<!--
  ReSvgPreview 展厅验收页（模板宿主内真实挂载）。

  真实挂载的是 packages/ui 的 ReSvgPreview 组件本身（不是模板复刻）。
  页面提供样本切换、沙箱开关、生成中/错误/源码/明暗态的真实控件，
  供生产级验收逐控件真点并截图。
-->
<template>
  <main class="svg-lab">
    <header class="svg-lab__head">
      <div>
        <span class="svg-lab__eyebrow">组件验收</span>
        <h1>ReSvgPreview · SVG 沙箱预览</h1>
        <p>切换样本、生成中、错误态均走真实组件状态；下方为净化探针 JSON（真实计算结果）。</p>
      </div>
    </header>

    <div class="svg-lab__toolbar" role="toolbar" aria-label="samples">
      <button type="button" :class="{ active: sample === 'good' }" @click="setSample('good')">正常输出</button>
      <button type="button" :class="{ active: sample === 'cleaned' }" @click="setSample('cleaned')">危险（净化后）</button>
      <button type="button" :class="{ active: sample === 'anim' }" @click="setSample('anim')">动画</button>
      <button type="button" @click="showSource = !showSource">切换源码</button>
      <button type="button" @click="toggleDark">切换明暗</button>
      <button type="button" @click="toggleLoading">生成中</button>
      <button type="button" @click="toggleError">错误态</button>
    </div>

    <div class="svg-lab__switches">
      <label><input type="checkbox" v-model="allowScripts" /> allowScripts（默认关）</label>
      <label><input type="checkbox" v-model="sameOrigin" /> allow-same-origin（默认关）</label>
    </div>

    <div class="svg-lab__probe" data-testid="probe">
      <div class="svg-lab__probe-title">探针结果</div>
      <pre id="probe-out">{{ probeText }}</pre>
    </div>

    <div class="svg-lab__cards">
      <div class="svg-lab__card">
        <h2>真实组件（ReSvgPreview）</h2>
        <ReSvgPreview
          :svg="currentSvg"
          :loading="loading"
          :error="errorText"
          :allow-scripts="allowScripts"
          :same-origin="sameOrigin"
          :show-source="showSource"
          @ready="onReady"
          @retry="onRetry"
        />
      </div>
      <div class="svg-lab__card">
        <h2>当前样本源码</h2>
        <pre class="svg-lab__src">{{ currentSvg || '（空）' }}</pre>
      </div>
    </div>
  </main>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import ReSvgPreview, { dangerousHits } from '@repo/ui/re-svg-preview';

const GOOD = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200"><path d="M20 150 L200 30 L380 150 Z" fill="#2563eb"/><path d="M60 150 L200 80 L340 150" fill="none" stroke="#111827" stroke-width="3"/><text x="20" y="185" font-size="16">Qwen-SVG text\u2192svg</text><animateTransform attributeName="transform" type="rotate" from="0 200 110" to="0 200 110" dur="3s" repeatCount="indefinite"/></svg>`
const CLEANED = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200"><rect width="400" height="200" fill="#fee2e2"/><path d="M20 150 L200 30 L380 150 Z" fill="#2563eb"/><a href="javascript:window.__QSVG_PWNED__ = 3"><text x="20" y="185" font-size="16">click would run script</text></a></svg>`
const ANIM = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200"><g><animateTransform attributeName="transform" type="rotate" from="0 200 100" to="360 200 100" dur="4s" repeatCount="indefinite"/><rect x="185" y="20" width="30" height="80" fill="#dc2626"/></g><text x="20" y="185" font-size="16">rotation via animateTransform</text></svg>`

type SampleName = 'good' | 'cleaned' | 'anim'
const SAMPLES: Record<SampleName, string> = { good: GOOD, cleaned: CLEANED, anim: ANIM }

const params = new URLSearchParams(location.search)
const preset = params.get('sample')
const sample = ref<SampleName>(preset === 'cleaned' || preset === 'anim' ? preset : 'good')
const showSource = ref(params.has('source'))
const allowScripts = ref(params.has('allowScripts'))
const sameOrigin = ref(params.has('sameOrigin'))
const loading = ref(params.has('loading'))
const errorText = ref(params.has('error') ? '生成结果不完整或不可用（缺少完整的 <svg>…</svg>），请重试' : '')
const readyCount = ref(0)
const retryCount = ref(0)

const currentSvg = computed(() => SAMPLES[sample.value])
const sandboxHint = computed(() => {
  const t: string[] = []
  if (allowScripts.value) t.push('allow-scripts')
  if (sameOrigin.value) t.push('allow-same-origin')
  return t.length ? t.join(' ') : '(empty)'
})

const probeText = computed(() => {
  const hits = dangerousHits(currentSvg.value)
  return JSON.stringify(
    {
      sample: sample.value,
      sandbox: sandboxHint.value,
      dangerousHits: hits,
      svgLen: currentSvg.value.length,
      readyCount: readyCount.value,
      retryCount: retryCount.value,
      loading: loading.value,
      error: errorText.value || null,
    },
    null,
    2,
  )
})

if (params.has('dark')) {
  document.documentElement.classList.add('dark')
  document.body.classList.add('dark')
}

function setSample(name: SampleName) {
  sample.value = name
  errorText.value = ''
}
function toggleDark() {
  document.documentElement.classList.toggle('dark')
  document.body.classList.toggle('dark')
}
function toggleLoading() {
  loading.value = !loading.value
}
function toggleError() {
  errorText.value = errorText.value ? '' : '生成结果不完整或不可用（缺少完整的 <svg>…</svg>），请重试'
}
function onReady() {
  readyCount.value++
}
function onRetry() {
  retryCount.value++
  errorText.value = ''
}
</script>

<style scoped>
.svg-lab {
  font-family: system-ui, sans-serif;
  margin: 16px;
  color: var(--text-primary);
  background: var(--bg-container);
}
.svg-lab__head h1 { font-size: 18px; margin: 4px 0 6px; }
.svg-lab__eyebrow { color: var(--text-secondary); font-size: 12px; letter-spacing: 0.04em; }
.svg-lab__head p { color: var(--text-secondary); font-size: 13px; margin: 0 0 12px; }
.svg-lab__toolbar { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
.svg-lab__toolbar button {
  border: 1px solid var(--border-subtle);
  background: var(--bg-container);
  color: var(--text-primary);
  border-radius: 8px;
  padding: 6px 12px;
  cursor: pointer;
  font-size: 13px;
}
.svg-lab__toolbar button.active { background: var(--brand-500); color: #fff; border-color: var(--brand-500); }
.svg-lab__switches { display: flex; gap: 16px; font-size: 13px; margin-bottom: 12px; }
.svg-lab__probe { margin-bottom: 14px; }
.svg-lab__probe-title { font-weight: 700; font-size: 13px; margin-bottom: 6px; }
.svg-lab__probe pre, .svg-lab__src {
  white-space: pre-wrap;
  word-break: break-all;
  background: var(--border-subtle);
  border-radius: 8px;
  padding: 10px;
  font-size: 12px;
  margin: 0;
}
.svg-lab__cards { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.svg-lab__card { border: 1px solid var(--border-subtle); border-radius: 10px; padding: 12px; background: var(--bg-container); }
.svg-lab__card h2 { font-size: 14px; margin: 0 0 8px; }
@media (max-width: 900px) { .svg-lab__cards { grid-template-columns: 1fr; } }
</style>
