<!--
 * 浏览器端 SSH 密钥生成表单（@pages/generator）。
 *
 * 移植自上游 `KeyGeneratorForm.tsx`：算法（Ed25519/RSA 4096/2048）、注释、
 * 密码短语（带二次确认与不一致校验）、无口令告警条与生成错误反馈。
 * 业务口径（私钥不出浏览器、关键字段从本地草稿恢复）与上游一致。
-->
<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ElTooltip } from 'element-plus'
import ReButton from '@repo/ui/re-button'
import ReIcon from '@repo/ui/re-icon'
import ReInput from '@repo/ui/re-input'
import ReSelect from '@repo/ui/re-select'
import { zh, applyTemplate } from '../i18n/locales/zh'
import { generateKeyPair } from '../core/ssh'
import type { KeyAlgorithm, KeyPair } from '../types/keys'

const emit = defineEmits<{
  (e: 'generated', keyPair: KeyPair): void
}>()

const GENERATOR_PREFERENCES_KEY = 'ssh-key-generator:browser-preferences:v1'

interface BrowserGeneratorPreferences {
  algorithm?: KeyAlgorithm
  comment?: string
}

function loadBrowserPreferences(): BrowserGeneratorPreferences {
  try {
    const stored = localStorage.getItem(GENERATOR_PREFERENCES_KEY)
    if (!stored) return {}
    const parsed = JSON.parse(stored) as BrowserGeneratorPreferences
    return {
      algorithm:
        parsed.algorithm === 'rsa-4096' || parsed.algorithm === 'rsa-2048' || parsed.algorithm === 'ed25519'
          ? parsed.algorithm
          : undefined,
      comment: typeof parsed.comment === 'string' ? parsed.comment : undefined,
    }
  } catch {
    return {}
  }
}

const storedPreferences = loadBrowserPreferences()
const algorithm = ref<KeyAlgorithm>(storedPreferences.algorithm ?? 'ed25519')
const comment = ref(storedPreferences.comment ?? '')
const passphrase = ref('')
const confirmPassphrase = ref('')
const showPassphrase = ref(false)
const isGenerating = ref(false)
const error = ref<'unsupported_browser' | 'generation_failed' | null>(null)

watch(
  [algorithm, comment],
  () => {
    try {
      const preferences: BrowserGeneratorPreferences = {
        algorithm: algorithm.value,
        comment: comment.value,
      }
      localStorage.setItem(GENERATOR_PREFERENCES_KEY, JSON.stringify(preferences))
    } catch {
      // 本地存储不可用时静默降级，生成仍可用。
    }
  },
  { immediate: true },
)

const hasPassphrase = computed(() => passphrase.value.length > 0)
const passphraseStrengthScore = computed(() => {
  const value = passphrase.value
  if (!value) return 0
  let score = 0
  if (value.length >= 8) score += 1
  if (value.length >= 12) score += 1
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score += 1
  if (/\d/.test(value)) score += 1
  if (/[^A-Za-z0-9]/.test(value)) score += 1
  return Math.min(score, 4)
})
const passphraseStrengthLabel = computed(() => {
  switch (passphraseStrengthScore.value) {
    case 4:
      return zh.generator.strengthVeryStrong
    case 3:
      return zh.generator.strengthStrong
    case 2:
      return zh.generator.strengthFair
    case 1:
      return zh.generator.strengthWeak
    default:
      return ''
  }
})
const passphraseError = computed(
  () => hasPassphrase.value && passphrase.value !== confirmPassphrase.value,
)
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u
const commentInvalid = computed(() => CONTROL_CHARACTERS.test(comment.value))
const formInvalid = computed(() => passphraseError.value || commentInvalid.value)

const algorithms = computed(() => [
  { value: 'ed25519' as KeyAlgorithm, label: zh.algorithms.ed25519, description: zh.algorithms.ed25519Desc },
  { value: 'rsa-4096' as KeyAlgorithm, label: zh.algorithms.rsa4096, description: zh.algorithms.rsa4096Desc },
  { value: 'rsa-2048' as KeyAlgorithm, label: zh.algorithms.rsa2048, description: zh.algorithms.rsa2048Desc },
])

function togglePassphraseVisible() {
  showPassphrase.value = !showPassphrase.value
}

async function handleGenerate() {
  if (formInvalid.value || isGenerating.value) return
  const finalComment = comment.value.trim() || `key-${Date.now()}`
  isGenerating.value = true
  error.value = null
  try {
    if (!globalThis.crypto?.subtle || !globalThis.crypto?.getRandomValues) {
      error.value = 'unsupported_browser'
      return
    }
    const keyPair = await generateKeyPair({
      algorithm: algorithm.value,
      comment: finalComment,
      passphrase: hasPassphrase.value ? passphrase.value : undefined,
    })
    passphrase.value = ''
    confirmPassphrase.value = ''
    showPassphrase.value = false
    emit('generated', keyPair)
  } catch (err) {
    error.value =
      err instanceof DOMException && err.name === 'NotSupportedError'
        ? 'unsupported_browser'
        : 'generation_failed'
  } finally {
    isGenerating.value = false
  }
}
</script>

<template>
  <div class="sg-gen-form">
    <div class="sg-gen-form__head">
      <h2 class="sg-panel-title">
        <ReIcon name="Key" :size="16" />
        {{ zh.generator.title }}
      </h2>
      <p class="sg-support sg-muted">{{ zh.generator.description }}</p>
    </div>

    <div class="sg-field-stack">
      <div class="sg-field">
        <div class="sg-label-row">
          <label for="sg-algorithm" class="sg-ui">{{ zh.generator.algorithm }}</label>
          <ElTooltip :content="zh.generator.algorithmTooltip" placement="top">
            <ReIcon name="InfoFilled" :size="14" class="sg-tip-icon" />
          </ElTooltip>
        </div>
        <ReSelect
          id="sg-algorithm"
          v-model="algorithm"
          :data="algorithms"
          class="sg-field-control"
          aria-label="算法"
        />
      </div>

      <div class="sg-field">
        <div class="sg-label-row">
          <label for="sg-comment" class="sg-ui">{{ zh.generator.comment }}</label>
          <ElTooltip :content="zh.generator.commentTooltip" placement="top">
            <ReIcon name="InfoFilled" :size="14" class="sg-tip-icon" />
          </ElTooltip>
        </div>
        <ReInput
          id="sg-comment"
          v-model="comment"
          type="text"
          :placeholder="zh.generator.commentPlaceholder"
          class="sg-field-control"
          :status="commentInvalid ? 'error' : undefined"
          :aria-invalid="commentInvalid"
          :aria-describedby="commentInvalid ? 'sg-comment-hint' : undefined"
        />
        <p v-if="commentInvalid" id="sg-comment-hint" class="sg-support sg-danger" role="alert">
          {{ zh.generator.commentInvalid }}
        </p>
      </div>

      <div class="sg-field">
        <div class="sg-label-row">
          <label for="sg-passphrase" class="sg-ui">{{ zh.generator.passphrase }}</label>
          <ElTooltip :content="zh.generator.passphraseTooltip" placement="top">
            <ReIcon name="InfoFilled" :size="14" class="sg-tip-icon" />
          </ElTooltip>
        </div>
        <div class="sg-passphrase-wrap">
          <ReInput
            id="sg-passphrase"
            v-model="passphrase"
            :type="showPassphrase ? 'text' : 'password'"
            :placeholder="zh.generator.passphrasePlaceholder"
            class="sg-field-control"
            autocomplete="off"
            aria-describedby="sg-passphrase-strength sg-passphrase-length-hint"
          />
          <ReButton
            layout="square"
            :icon="showPassphrase ? 'Hide' : 'View'"
            :tip="showPassphrase ? zh.workflow.hidePassphrase : zh.workflow.showPassphrase"
            :aria-label="showPassphrase ? zh.workflow.hidePassphrase : zh.workflow.showPassphrase"
            class="sg-passphrase-toggle"
            @click="togglePassphraseVisible"
          />
        </div>
      </div>

      <div v-if="hasPassphrase" class="sg-field">
        <label for="sg-confirm-passphrase" class="sg-ui">{{ zh.generator.confirmPassphrase }}</label>
        <ReInput
          id="sg-confirm-passphrase"
          v-model="confirmPassphrase"
          :type="showPassphrase ? 'text' : 'password'"
          :placeholder="zh.generator.confirmPassphrasePlaceholder"
          class="sg-field-control"
          :status="passphraseError ? 'error' : undefined"
          :aria-invalid="passphraseError"
          :aria-describedby="passphraseError ? 'sg-passphrase-hint' : undefined"
        />
        <p v-if="passphraseError" id="sg-passphrase-hint" class="sg-support sg-danger">
          {{ confirmPassphrase.length === 0 ? zh.workflow.confirmRequired : zh.generator.passphrasesMismatch }}
        </p>
      </div>

      <div v-if="hasPassphrase" class="sg-strength">
        <div class="sg-strength__head">
          <span id="sg-passphrase-strength-label" class="sg-support sg-muted">{{ zh.generator.passphraseStrength }}</span>
          <span id="sg-passphrase-strength" class="sg-support">{{ passphraseStrengthLabel }}</span>
        </div>
        <div
          class="sg-strength__bar"
          role="progressbar"
          aria-labelledby="sg-passphrase-strength-label sg-passphrase-strength"
          aria-valuemin="0"
          aria-valuemax="4"
          :aria-valuenow="passphraseStrengthScore"
        >
          <span
            class="sg-strength__fill"
            :data-score="passphraseStrengthScore"
            :style="{ width: `${passphraseStrengthScore * 25}%` }"
          />
        </div>
        <p id="sg-passphrase-length-hint" class="sg-support sg-muted">{{ zh.generator.passphraseLengthHint }}</p>
      </div>

      <div v-if="!hasPassphrase" class="sg-alert sg-alert--warning">
        <ReIcon name="Warning" :size="16" class="sg-alert__icon sg-text-warning" />
        <p class="sg-support sg-muted">{{ zh.generator.noPassphraseWarning }}</p>
      </div>

      <div v-if="error" role="alert" class="sg-alert sg-alert--error">
        <div>
          <p class="sg-alert__title">{{ zh.workflow.errorTitle }}</p>
          <p class="sg-support sg-muted sg-alert__desc">
            {{
              applyTemplate(
                error === 'unsupported_browser'
                  ? zh.workflow.errorUnsupported
                  : zh.workflow.errorGeneric,
                { mode: zh.tabs.commands },
              )
            }}
          </p>
        </div>
      </div>

      <ReButton
        type="primary"
        :loading="isGenerating"
        :disabled="isGenerating || formInvalid"
        :icon="error ? undefined : 'Key'"
        class="sg-generate-btn"
        @click="handleGenerate"
      >
        <span v-if="isGenerating">{{ zh.generator.generating }}</span>
        <span v-else>{{ error ? zh.workflow.retry : zh.generator.generateButton }}</span>
      </ReButton>

      <div class="sg-alert sg-alert--success">
        <ReIcon name="Lock" :size="16" class="sg-alert__icon sg-text-success" />
        <div class="sg-support">
          <p class="sg-alert__title sg-text-success">{{ zh.generator.securityTitle }}</p>
          <p class="sg-muted sg-alert__desc">{{ zh.generator.securityDesc }}</p>
          <p class="sg-muted sg-alert__desc">{{ zh.generator.preferencesSaved }}</p>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sg-gen-form {
  min-width: 0;
}
.sg-gen-form__head {
  margin-bottom: var(--space-4);
}
.sg-panel-title {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--font-size-title);
  line-height: 1.4;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0;
}
.sg-support {
  font-size: var(--font-size-small);
  line-height: 1.6;
}
.sg-ui {
  font-size: var(--font-size-body);
  line-height: 1.5;
  color: var(--text-primary);
}
.sg-muted {
  color: var(--text-secondary);
}
.sg-danger {
  color: var(--status-error);
}
.sg-strength {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.sg-strength__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}
.sg-strength__bar {
  height: 6px;
  border-radius: var(--radius-full);
  background: var(--bg-fill);
  overflow: hidden;
}
.sg-strength__fill {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--status-error);
  transition: width var(--ease-out), background-color var(--ease-out);
}
.sg-strength__fill[data-score='2'] {
  background: var(--status-warning);
}
.sg-strength__fill[data-score='3'],
.sg-strength__fill[data-score='4'] {
  background: var(--status-success);
}
@media (prefers-reduced-motion: reduce) {
  .sg-strength__fill {
    transition: none;
  }
}
.sg-text-warning {
  color: var(--status-warning);
}
.sg-text-success {
  color: var(--status-success);
}
.sg-tip-icon {
  color: var(--text-secondary);
  cursor: help;
}
.sg-field-stack {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
}
.sg-field {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.sg-label-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.sg-field-control {
  width: 100%;
}
.sg-passphrase-wrap {
  position: relative;
  display: flex;
}
.sg-passphrase-wrap :deep(.re-input) {
  flex: 1;
}
.sg-passphrase-toggle {
  position: absolute;
  right: var(--space-1);
  top: 50%;
  transform: translateY(-50%);
}
.sg-alert {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--border-default);
}
.sg-alert--warning {
  background: color-mix(in srgb, var(--status-warning) 10%, var(--bg-container));
  border-color: color-mix(in srgb, var(--status-warning) 20%, var(--border-default));
}
.sg-alert--success {
  background: color-mix(in srgb, var(--status-success) 10%, var(--bg-container));
  border-color: color-mix(in srgb, var(--status-success) 20%, var(--border-default));
}
.sg-alert--error {
  background: color-mix(in srgb, var(--status-error) 5%, var(--bg-container));
  border-color: color-mix(in srgb, var(--status-error) 30%, var(--border-default));
}
.sg-alert__icon {
  margin-top: 2px;
  flex-shrink: 0;
}
.sg-alert__title {
  font-weight: 600;
  margin: 0;
}
.sg-alert__desc {
  margin: var(--space-1) 0 0;
}
.sg-generate-btn {
  width: 100%;
  min-height: 44px;
  white-space: normal;
  padding: var(--space-2) var(--space-4);
}
</style>
