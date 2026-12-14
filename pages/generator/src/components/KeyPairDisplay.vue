<!--
 * 生成结果展示（@pages/generator）。
 *
 * 移植自上游 `KeyPairDisplay.tsx`：公钥卡、私钥卡（掩码默认、点显示才揭开）、
 * 后续步骤（保存/安装/测试）、指纹三页签（SHA256/MD5/Randomart）。
 * 私钥在页面内默认只显示 `●` 掩码，与上游同口径；
 * 指纹页签虽用 ReTab capsule，但只挂当前页签内容（不把三页签的隐藏 DOM 一并带入）。
-->
<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import ReButton from '@repo/ui/re-button'
import ReCard from '@repo/ui/re-card'
import ReIcon from '@repo/ui/re-icon'
import ReInput from '@repo/ui/re-input'
import ReTab from '@repo/ui/re-tab'
import CopyButton from './CopyButton.vue'
import DownloadButton from './DownloadButton.vue'
import { zh } from '../i18n/locales/zh'
import type { KeyPair } from '../types/keys'

const props = defineProps<{ keyPair: KeyPair }>()
const emit = defineEmits<{ (e: 'clear'): void }>()

const revealed = ref(false)
const fingerprintTab = ref('sha256')
const headingRef = ref<HTMLElement | null>(null)
const privateKeySaved = ref<false | 'copy' | 'download'>(false)
const showClearConfirm = ref(false)

const privateKeySaveLabel = computed(() => {
  if (privateKeySaved.value === 'copy') return zh.keyDisplay.privateKeySavedByCopy
  if (privateKeySaved.value === 'download') return zh.keyDisplay.privateKeySavedByDownload
  return zh.keyDisplay.privateKeyUnsaved
})

function handleClearClick() {
  if (privateKeySaved.value) {
    emit('clear')
    return
  }
  showClearConfirm.value = true
  void nextTick(() => document.querySelector<HTMLElement>('.sg-clear-cancel')?.focus())
}

function cancelClear() {
  showClearConfirm.value = false
  void nextTick(() => document.querySelector<HTMLElement>('.sg-clear-trigger')?.focus())
}

function confirmClear() {
  showClearConfirm.value = false
  emit('clear')
}

function handleClearConfirmKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    cancelClear()
  }
}

const algorithmLabel = computed(() => {
  switch (props.keyPair.algorithm) {
    case 'rsa-4096':
      return zh.algorithms.rsa4096
    case 'rsa-2048':
      return zh.algorithms.rsa2048
    default:
      return zh.algorithms.ed25519
  }
})

const generatedAtLabel = computed(() =>
  new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(props.keyPair.createdAt)),
)

const privateKeyFilename = computed(() =>
  props.keyPair.algorithm === 'ed25519' ? 'id_ed25519' : 'id_rsa',
)
const publicKeyFilename = computed(() => `${privateKeyFilename.value}.pub`)

const maskedPrivateKey = computed(() =>
  props.keyPair.privateKey
    .split('\n')
    .map((line) => {
      if (line.startsWith('-----') || line.endsWith('-----')) return line
      return '●'.repeat(Math.min(line.length, 70))
    })
    .join('\n'),
)

const fingerprintTabs = [
  { name: 'sha256', label: 'SHA256' },
  { name: 'md5', label: 'MD5' },
  { name: 'randomart', label: 'Randomart' },
]

function focusHeadingOnMobile() {
  if (typeof window === 'undefined') return
  if (!window.matchMedia('(max-width: 1023px)').matches) return
  requestAnimationFrame(() => {
    const el = headingRef.value
    if (!el) return
    el.focus({ preventScroll: true })
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' })
  })
}

watch(
  () => props.keyPair,
  () => {
    revealed.value = false
    privateKeySaved.value = false
    showClearConfirm.value = false
    nextTick(focusHeadingOnMobile)
  },
  { immediate: false },
)

onMounted(focusHeadingOnMobile)
</script>

<template>
  <section aria-labelledby="sg-key-results" class="sg-key-display">
    <div>
      <h2 ref="headingRef" id="sg-key-results" tabindex="-1" class="sg-panel-title sg-results-heading">
        {{ zh.workflow.resultsTitle }}
      </h2>
      <p role="status" class="sg-support sg-muted sg-status-line">
        <ReIcon name="CircleCheck" :size="14" class="sg-text-success" />
        {{ zh.workflow.success }}
      </p>
      <dl class="sg-key-meta">
        <div>
          <dt>{{ zh.keyDisplay.algorithmLabel }}</dt>
          <dd>{{ algorithmLabel }}</dd>
        </div>
        <div>
          <dt>{{ zh.keyDisplay.commentLabel }}</dt>
          <dd>{{ keyPair.comment }}</dd>
        </div>
        <div>
          <dt>{{ zh.keyDisplay.generatedAt }}</dt>
          <dd>{{ generatedAtLabel }}</dd>
        </div>
        <div>
          <dt>{{ zh.keyDisplay.protectionLabel }}</dt>
          <dd>{{ keyPair.encrypted ? zh.keyDisplay.protected : zh.keyDisplay.unprotected }}</dd>
        </div>
      </dl>
      <p class="sg-support sg-private-save-state" role="status">
        <ReIcon :name="privateKeySaved ? 'CircleCheck' : 'Warning'" :size="14" :class="privateKeySaved ? 'sg-text-success' : 'sg-text-warning'" />
        <span>{{ privateKeySaveLabel }}</span>
      </p>
      <div v-if="showClearConfirm" class="sg-clear-confirm" role="alert" @keydown="handleClearConfirmKeydown">
        <p class="sg-support">{{ zh.keyDisplay.clearConfirmText }}</p>
        <div class="sg-clear-confirm__actions">
          <ReButton text bg class="sg-clear-cancel" @click="cancelClear">
            {{ zh.keyDisplay.clearCancel }}
          </ReButton>
          <ReButton type="danger" class="sg-clear-confirm-btn" @click="confirmClear">
            {{ zh.keyDisplay.clearConfirm }}
          </ReButton>
        </div>
      </div>
      <div class="sg-result-actions">
        <ReButton layout="square" icon="Delete" type="danger" :tip="zh.keyDisplay.clearKeysTip" :aria-label="zh.keyDisplay.clearKeys" class="sg-clear-trigger" @click="handleClearClick">
          {{ zh.keyDisplay.clearKeys }}
        </ReButton>
      </div>
    </div>

    <ReCard class="sg-key-card">
      <div class="sg-card-head">
        <div class="sg-card-title-row">
          <ReIcon name="Share" :size="16" class="sg-text-success" />
          <span class="sg-card-title">{{ zh.keyDisplay.publicKey }}</span>
        </div>
        <div class="sg-card-actions">
          <CopyButton :text="keyPair.publicKey" :label="zh.keyDisplay.copy" />
          <DownloadButton
            :content="keyPair.publicKey"
            :filename="publicKeyFilename"
            :label="zh.keyDisplay.download"
          />
        </div>
      </div>
      <p class="sg-support sg-muted sg-card-desc">{{ zh.keyDisplay.publicKeyDesc }}</p>
      <ReInput
        :model-value="keyPair.publicKey"
        type="textarea"
        :rows="3"
        readonly
        :aria-label="zh.keyDisplay.publicKey"
        class="sg-key-textarea"
      />
    </ReCard>

    <ReCard class="sg-key-card sg-key-card--private">
      <div class="sg-card-head">
        <div class="sg-card-title-row">
          <ReIcon name="Lock" :size="16" class="sg-text-warning" />
          <span class="sg-card-title">{{ zh.keyDisplay.privateKey }}</span>
        </div>
        <div class="sg-card-actions">
          <ReButton
            layout="square"
            :icon="revealed ? 'Hide' : 'View'"
            :tip="revealed ? zh.keyDisplay.hide : zh.keyDisplay.reveal"
            :aria-label="revealed ? zh.keyDisplay.hide : zh.keyDisplay.reveal"
            @click="revealed = !revealed"
          />
          <CopyButton :text="keyPair.privateKey" :label="zh.keyDisplay.copy" @copied="privateKeySaved = 'copy'" />
          <DownloadButton
            :content="keyPair.privateKey"
            :filename="privateKeyFilename"
            :label="zh.keyDisplay.download"
            @downloaded="privateKeySaved = 'download'"
          />
        </div>
      </div>
      <p class="sg-support sg-text-warning sg-card-desc">{{ zh.keyDisplay.privateKeyWarning }}</p>
      <div class="sg-private-wrap">
        <ReInput
          :model-value="revealed ? keyPair.privateKey : maskedPrivateKey"
          type="textarea"
          :rows="9"
          readonly
          :aria-label="zh.keyDisplay.privateKey"
          class="sg-key-textarea"
        />
        <div v-if="!revealed" class="sg-private-mask">
          <div class="sg-private-mask__chip">
            <ReIcon name="Lock" :size="14" />
            <span class="sg-support sg-muted">{{ zh.keyDisplay.clickToReveal }}</span>
          </div>
        </div>
      </div>
    </ReCard>

    <div class="sg-next-box">
      <h3 class="sg-panel-title sg-next-title">{{ zh.workflow.nextTitle }}</h3>
      <ol class="sg-next-list">
        <li>
          <p class="sg-next-step-title">{{ zh.workflow.saveTitle }}</p>
          <p class="sg-support sg-muted sg-next-hint">{{ zh.workflow.saveHint }}</p>
        </li>
        <li>
          <p class="sg-next-step-title">{{ zh.workflow.installTitle }}</p>
          <p class="sg-support sg-muted sg-next-hint">{{ zh.workflow.installHint }}</p>
          <div class="sg-next-links">
            <a
              href="https://docs.github.com/en/authentication/connecting-to-github-with-ssh"
              target="_blank"
              rel="noopener noreferrer"
              class="sg-link"
            >{{ zh.workflow.githubDocs }}</a>
            <a
              href="https://docs.gitlab.com/user/ssh/"
              target="_blank"
              rel="noopener noreferrer"
              class="sg-link"
            >{{ zh.workflow.gitlabDocs }}</a>
          </div>
        </li>
        <li>
          <p class="sg-next-step-title">{{ zh.workflow.testTitle }}</p>
          <p class="sg-support sg-muted sg-next-hint">{{ zh.workflow.testHint }}</p>
        </li>
      </ol>
    </div>

    <ReCard class="sg-key-card">
      <div class="sg-card-title-row sg-fingerprint-head">
        <ReIcon name="Stamp" :size="16" />
        <span class="sg-card-title">{{ zh.keyDisplay.fingerprint }}</span>
      </div>
      <ReTab v-model="fingerprintTab" :tabs="fingerprintTabs" layout="capsule" class="sg-fingerprint-tabs">
        <template #sha256>
          <div class="sg-fingerprint-row">
            <code class="sg-fingerprint-code">{{ keyPair.fingerprint }}</code>
            <CopyButton :text="keyPair.fingerprint" />
          </div>
        </template>
        <template #md5>
          <div class="sg-fingerprint-row">
            <code class="sg-fingerprint-code">{{ keyPair.fingerprintMd5 }}</code>
            <CopyButton :text="keyPair.fingerprintMd5" />
          </div>
        </template>
        <template #randomart>
          <pre class="sg-randomart">{{ keyPair.randomart }}</pre>
        </template>
      </ReTab>
    </ReCard>
  </section>
</template>

<style scoped>
.sg-key-display {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}
.sg-panel-title {
  font-size: var(--font-size-title);
  line-height: 1.4;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0;
}
.sg-results-heading:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
  border-radius: var(--radius-sm);
}
.sg-support {
  font-size: var(--font-size-small);
  line-height: 1.6;
}
.sg-muted {
  color: var(--text-secondary);
}
.sg-text-success {
  color: var(--status-success);
}
.sg-text-warning {
  color: var(--status-warning);
}
.sg-status-line {
  margin-top: var(--space-1);
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
}
.sg-key-meta {
  margin: var(--space-3) 0 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-2) var(--space-4);
}
.sg-key-meta dt {
  margin: 0;
  font-size: var(--font-size-small);
  line-height: 1.5;
  color: var(--text-secondary);
}
.sg-key-meta dd {
  margin: 0;
  font-size: var(--font-size-small);
  line-height: 1.5;
  font-weight: 600;
  color: var(--text-primary);
  word-break: break-word;
}
.sg-result-actions {
  margin-top: var(--space-3);
  display: flex;
  justify-content: flex-end;
}
.sg-private-save-state {
  margin-top: var(--space-3);
  display: flex;
  align-items: center;
  gap: var(--space-2);
  color: var(--text-secondary);
}
.sg-clear-confirm {
  margin-top: var(--space-3);
  padding: var(--space-3);
  border: 1px solid color-mix(in srgb, var(--status-warning) 45%, var(--border-default));
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--status-warning) 8%, var(--bg-container));
}
.sg-clear-confirm p {
  margin: 0;
}
.sg-clear-confirm__actions {
  margin-top: var(--space-3);
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
}
@media (max-width: 640px) {
  .sg-key-meta {
    grid-template-columns: minmax(0, 1fr);
  }
}
.sg-key-card {
  min-width: 0;
}
.sg-key-card--private {
  border-color: color-mix(in srgb, var(--status-warning) 50%, var(--border-default));
}
.sg-card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  margin-bottom: var(--space-2);
}
.sg-card-title-row {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: var(--space-2);
}
.sg-card-title {
  font-size: var(--font-size-body);
  line-height: 1.5;
  font-weight: 600;
  color: var(--text-primary);
}
.sg-card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.sg-card-desc {
  margin: 0 0 var(--space-3);
}
.sg-key-textarea {
  width: 100%;
  font-family: var(--font-family-mono);
  font-size: var(--font-size-small);
  line-height: 1.65;
}
.sg-private-wrap {
  position: relative;
}
.sg-private-mask {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(
    to bottom,
    transparent 0%,
    color-mix(in srgb, var(--bg-container) 80%, transparent) 50%,
    transparent 100%
  );
  pointer-events: none;
}
.sg-private-mask__chip {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  background: color-mix(in srgb, var(--bg-container) 95%, transparent);
  padding: var(--space-2) var(--space-4);
  border-radius: var(--radius-md);
  border: 1px solid var(--border-default);
  box-shadow: var(--shadow-sm);
}
.sg-next-box {
  border-radius: var(--radius-lg);
  border: 1px solid var(--border-default);
  background: color-mix(in srgb, var(--bg-container) 50%, transparent);
  padding: var(--space-4);
}
.sg-next-title {
  margin-bottom: var(--space-3);
}
.sg-next-list {
  list-style: decimal;
  margin: 0;
  padding-left: var(--space-4);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  color: var(--text-secondary);
}
.sg-next-list li {
  padding-left: var(--space-1);
}
.sg-next-list li::marker {
  font-weight: 600;
  color: var(--text-primary);
}
.sg-next-step-title {
  font-size: var(--font-size-small);
  line-height: 1.6;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0;
}
.sg-next-hint {
  margin-top: var(--space-1);
}
.sg-next-links {
  margin-top: var(--space-2);
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-4);
}
.sg-link {
  font-size: var(--font-size-small);
  line-height: 1.6;
  color: var(--brand-500);
  text-decoration: underline;
  text-underline-offset: 2px;
}
.sg-link:hover {
  color: var(--brand-600);
}
.sg-fingerprint-head {
  margin-bottom: var(--space-3);
}
.sg-fingerprint-tabs {
  min-width: 0;
}
.sg-fingerprint-row {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: var(--space-2);
  margin-top: var(--space-3);
}
.sg-fingerprint-code {
  flex: 1;
  min-width: 0;
  padding: var(--space-3);
  background: var(--bg-fill);
  border-radius: var(--radius-md);
  font-family: var(--font-family-mono);
  font-size: var(--font-size-small);
  line-height: 1.65;
  word-break: break-all;
  color: var(--text-primary);
}
.sg-randomart {
  margin-top: var(--space-3);
  min-width: 0;
  max-width: 100%;
  padding: var(--space-3);
  background: var(--bg-fill);
  border-radius: var(--radius-md);
  font-family: var(--font-family-mono);
  font-size: var(--font-size-small);
  line-height: 1.65;
  overflow-x: auto;
  color: var(--text-primary);
  white-space: pre;
}
</style>
