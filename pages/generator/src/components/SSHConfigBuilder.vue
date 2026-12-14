<!--
 * ~/.ssh/config 构建器（@pages/generator）。
 *
 * 移植自上游 `SSHConfigBuilder.tsx`：添加主机表单（名称/主机名/用户/端口/
 * IdentityFile + 高级区 ProxyJump/ForwardAgent）、已配置主机列表与可下载的 config 文本。
 * 主机状态在 `stores/sshConfigStore.ts`（与上游 zustand 版同口径：仅主机元数据入库，
 * 不保存私钥）。
-->
<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { ElCheckbox } from 'element-plus'
import { msgError, msgSuccess } from '@repo/core'
import ReButton from '@repo/ui/re-button'
import ReIcon from '@repo/ui/re-icon'
import ReInput from '@repo/ui/re-input'
import CopyButton from './CopyButton.vue'
import DownloadButton from './DownloadButton.vue'
import { zh, applyTemplate } from '../i18n/locales/zh'
import { addHost, importSSHConfigText, removeHost, sshConfigText, sshHosts, updateHost } from '../stores/sshConfigStore'
import type { SSHHost } from '../types/sshConfig'

interface HostFormData {
  name: string
  hostname: string
  user: string
  port: string
  identityFile: string
  forwardAgent: boolean
  proxyJump: string
}

const defaultFormData = (): HostFormData => ({
  name: '',
  hostname: '',
  user: '',
  port: '',
  identityFile: '',
  forwardAgent: false,
  proxyJump: '',
})

const formData = ref<HostFormData>(defaultFormData())
const showAdvanced = ref(false)
const editingId = ref<string | null>(null)
const validationVisible = ref(false)
const importText = ref('')
const importStatus = ref('')

const config = computed(() => sshConfigText.value)
const isEditing = computed(() => editingId.value !== null)

type HostFieldKey = 'name' | 'hostname' | 'user' | 'port' | 'identityFile' | 'proxyJump'

const HOST_ALIAS_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/u
const FORBIDDEN_SINGLE_VALUE_CHARS = /[\s\u0000-\u001f\u007f-\u009f\u2028\u2029/\\]/u
const FORBIDDEN_PATH_CHARS = /[\s\u0000-\u001f\u007f-\u009f\u2028\u2029]/u

function isValidHostname(value: string): boolean {
  if (!value || FORBIDDEN_SINGLE_VALUE_CHARS.test(value) || value.startsWith('.') || value.endsWith('.')) return false
  const bare = value.startsWith('[') && value.endsWith(']') ? value.slice(1, -1) : value
  if (!bare) return false
  if (bare.includes(':')) return /^[0-9A-Fa-f:]+$/u.test(bare) && bare.split(':').length >= 3
  return bare
    .split('.')
    .every((label) => /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/u.test(label))
}

const fieldErrors = computed<Partial<Record<HostFieldKey, string>>>(() => {
  const errors: Partial<Record<HostFieldKey, string>> = {}
  const name = formData.value.name.trim()
  const hostname = formData.value.hostname.trim()
  const user = formData.value.user.trim()
  const port = formData.value.port.trim()
  const identityFile = formData.value.identityFile.trim()
  const proxyJump = formData.value.proxyJump.trim()

  if (!HOST_ALIAS_PATTERN.test(name)) {
    errors.name = zh.sshConfig.hostNameInvalid
  } else if (
    sshHosts.value.some(
      (host) => host.id !== editingId.value && host.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
    )
  ) {
    errors.name = zh.sshConfig.duplicateHost
  }

  void name

  if (!isValidHostname(hostname)) errors.hostname = zh.sshConfig.hostnameInvalid
  if (user && FORBIDDEN_SINGLE_VALUE_CHARS.test(user)) errors.user = zh.sshConfig.userInvalid
  if (identityFile && FORBIDDEN_PATH_CHARS.test(identityFile)) {
    errors.identityFile = zh.sshConfig.identityFileInvalid
  }
  if (proxyJump && FORBIDDEN_SINGLE_VALUE_CHARS.test(proxyJump)) errors.proxyJump = zh.sshConfig.proxyJumpInvalid
  if (port && (!/^\d+$/u.test(port) || Number(port) < 1 || Number(port) > 65535)) {
    errors.port = zh.sshConfig.portInvalid
  }

  return errors
})

const formErrors = computed(() => Object.values(fieldErrors.value).filter((message): message is string => Boolean(message)))
const duplicateHost = computed(() => {
  const name = formData.value.name.trim()
  if (!name || !HOST_ALIAS_PATTERN.test(name)) return undefined
  return sshHosts.value.find(
    (host) => host.id !== editingId.value && host.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
  )
})

function resetForm(): void {
  formData.value = defaultFormData()
  editingId.value = null
  showAdvanced.value = false
  validationVisible.value = false
}

function startEdit(host: SSHHost): void {
  editingId.value = host.id
  formData.value = {
    name: host.name,
    hostname: host.hostname,
    user: host.user ?? '',
    port: host.port ? String(host.port) : '',
    identityFile: host.identityFile ?? '',
    forwardAgent: host.forwardAgent ?? false,
    proxyJump: host.proxyJump ?? '',
  }
  showAdvanced.value = Boolean(host.proxyJump || host.forwardAgent)
  validationVisible.value = false
  void nextTick(() => document.getElementById('sg-host-name')?.focus())
}

function cancelEdit(): void {
  resetForm()
}

function editDuplicateHost(): void {
  if (!duplicateHost.value) return
  startEdit(duplicateHost.value)
}

function handleImportConfig(): void {
  const text = importText.value.trim()
  if (!text) {
    importStatus.value = zh.sshConfig.importEmpty
    msgError(zh.sshConfig.importEmpty)
    return
  }
  const result = importSSHConfigText(text)
  const successText = applyTemplate(zh.sshConfig.importSuccess, {
    count: String(result.imported),
    skipped: String(result.skipped),
  })
  const skippedText = result.skipped > 0
    ? applyTemplate(zh.sshConfig.importSkipped, { count: String(result.skipped) })
    : ''
  importStatus.value = [successText, skippedText].filter(Boolean).join(' ')
  if (result.imported > 0) {
    msgSuccess(successText)
    importText.value = ''
  } else {
    msgError(importStatus.value)
  }
}

function handleRemoveHost(host: SSHHost): void {
  if (editingId.value === host.id) resetForm()
  removeHost(host.id)
  msgSuccess(zh.sshConfig.hostRemoved)
}

function handleSubmit() {
  validationVisible.value = true
  if (formErrors.value.length > 0) return

  const name = formData.value.name.trim()
  const payload = {
    name,
    hostname: formData.value.hostname.trim(),
    user: formData.value.user.trim() || undefined,
    port: formData.value.port.trim() ? Number(formData.value.port.trim()) : undefined,
    identityFile: formData.value.identityFile.trim() || undefined,
    forwardAgent: formData.value.forwardAgent || undefined,
    proxyJump: formData.value.proxyJump.trim() || undefined,
  }

  if (editingId.value) {
    updateHost(editingId.value, payload)
    msgSuccess(zh.sshConfig.hostUpdated)
  } else {
    addHost(payload)
    msgSuccess(zh.sshConfig.hostSaved)
  }
  resetForm()
}
</script>

<template>
  <div class="sg-ssh-config">
    <div>
      <div class="sg-ssh-config__head">
        <h2 class="sg-panel-title">
          <ReIcon name="Setting" :size="16" />
          {{ zh.sshConfig.title }}
        </h2>
        <p class="sg-support sg-muted">{{ zh.sshConfig.description }}</p>
      </div>

      <div class="sg-import-box">
        <div class="sg-import-head">
          <label for="sg-import-config-text" class="sg-ui">{{ zh.sshConfig.importTitle }}</label>
          <ReButton size="small" class="sg-import-button" @click="handleImportConfig">
            {{ zh.sshConfig.importButton }}
          </ReButton>
        </div>
        <ReInput
          v-model="importText"
          type="textarea"
          id="sg-import-config-text"
          :rows="5"
          :placeholder="zh.sshConfig.importPlaceholder"
          aria-describedby="sg-import-status"
        />
        <p v-if="importStatus" id="sg-import-status" class="sg-support sg-muted" role="status">
          {{ importStatus }}
        </p>
      </div>

      <form class="sg-config-form" novalidate @submit.prevent="handleSubmit">
        <div v-if="validationVisible && formErrors.length > 0" class="sg-form-alert" role="alert">
          <p class="sg-form-alert__title">{{ zh.sshConfig.formErrorTitle }}</p>
          <ul>
            <li v-for="message in formErrors" :key="message">{{ message }}</li>
          </ul>
        </div>

        <div class="sg-config-grid">
          <div class="sg-field">
            <label for="sg-host-name" class="sg-ui">{{ zh.sshConfig.hostAliasRequired }}</label>
            <ReInput
              id="sg-host-name"
              v-model="formData.name"
              placeholder="myserver"
              required
              :status="validationVisible && fieldErrors.name ? 'error' : undefined"
              :aria-invalid="validationVisible && Boolean(fieldErrors.name)"
              :aria-describedby="validationVisible && fieldErrors.name ? 'sg-field-error-name' : undefined"
            />
            <p v-if="validationVisible && fieldErrors.name" id="sg-field-error-name" class="sg-support sg-danger">
              {{ fieldErrors.name }}
            </p>
            <ReButton
              v-if="validationVisible && duplicateHost"
              text
              bg
              size="small"
              native-type="button"
              class="sg-duplicate-edit"
              @click="editDuplicateHost"
            >
              {{ zh.sshConfig.duplicateEditHost }}
            </ReButton>
          </div>
          <div class="sg-field">
            <label for="sg-hostname" class="sg-ui">{{ zh.sshConfig.hostnameRequired }}</label>
            <ReInput
              id="sg-hostname"
              v-model="formData.hostname"
              :placeholder="zh.sshConfig.hostnamePlaceholder"
              required
              :status="validationVisible && fieldErrors.hostname ? 'error' : undefined"
              :aria-invalid="validationVisible && Boolean(fieldErrors.hostname)"
              :aria-describedby="validationVisible && fieldErrors.hostname ? 'sg-field-error-hostname' : undefined"
            />
            <p v-if="validationVisible && fieldErrors.hostname" id="sg-field-error-hostname" class="sg-support sg-danger">
              {{ fieldErrors.hostname }}
            </p>
          </div>
          <div class="sg-field">
            <label for="sg-user" class="sg-ui">{{ zh.sshConfig.user }}</label>
            <ReInput
              id="sg-user"
              v-model="formData.user"
              placeholder="root"
              :status="validationVisible && fieldErrors.user ? 'error' : undefined"
              :aria-invalid="validationVisible && Boolean(fieldErrors.user)"
              :aria-describedby="validationVisible && fieldErrors.user ? 'sg-field-error-user' : undefined"
            />
            <p v-if="validationVisible && fieldErrors.user" id="sg-field-error-user" class="sg-support sg-danger">
              {{ fieldErrors.user }}
            </p>
          </div>
          <div class="sg-field">
            <label for="sg-port" class="sg-ui">{{ zh.sshConfig.port }}</label>
            <ReInput
              id="sg-port"
              v-model="formData.port"
              type="number"
              min="1"
              max="65535"
              step="1"
              placeholder="22"
              :status="validationVisible && fieldErrors.port ? 'error' : undefined"
              :aria-invalid="validationVisible && Boolean(fieldErrors.port)"
              :aria-describedby="validationVisible && fieldErrors.port ? 'sg-field-error-port' : undefined"
            />
            <p v-if="validationVisible && fieldErrors.port" id="sg-field-error-port" class="sg-support sg-danger">
              {{ fieldErrors.port }}
            </p>
          </div>
          <div class="sg-field sg-field--wide">
            <label for="sg-identity-file" class="sg-ui">{{ zh.sshConfig.identityFile }}</label>
            <ReInput
              id="sg-identity-file"
              v-model="formData.identityFile"
              :placeholder="zh.sshConfig.identityFilePlaceholder"
              :status="validationVisible && fieldErrors.identityFile ? 'error' : undefined"
              :aria-invalid="validationVisible && Boolean(fieldErrors.identityFile)"
              :aria-describedby="validationVisible && fieldErrors.identityFile ? 'sg-field-error-identity-file' : undefined"
            />
            <p v-if="validationVisible && fieldErrors.identityFile" id="sg-field-error-identity-file" class="sg-support sg-danger">
              {{ fieldErrors.identityFile }}
            </p>
          </div>
        </div>

        <ReButton
          text
          bg
          class="sg-advanced-toggle"
          :aria-expanded="showAdvanced"
          @click="showAdvanced = !showAdvanced"
        >
          <ReIcon :name="showAdvanced ? 'ArrowUp' : 'ArrowDown'" :size="14" />
          {{ zh.sshConfig.advancedOptions }}
        </ReButton>

        <div v-if="showAdvanced" class="sg-config-grid sg-config-grid--advanced">
          <div class="sg-field">
            <label for="sg-proxy-jump" class="sg-ui">{{ zh.sshConfig.proxyJump }}</label>
            <ReInput
              id="sg-proxy-jump"
              v-model="formData.proxyJump"
              :placeholder="zh.sshConfig.proxyJumpPlaceholder"
              :status="validationVisible && fieldErrors.proxyJump ? 'error' : undefined"
              :aria-invalid="validationVisible && Boolean(fieldErrors.proxyJump)"
              :aria-describedby="validationVisible && fieldErrors.proxyJump ? 'sg-field-error-proxy-jump sg-proxy-jump-desc' : 'sg-proxy-jump-desc'"
            />
            <p v-if="validationVisible && fieldErrors.proxyJump" id="sg-field-error-proxy-jump" class="sg-support sg-danger">
              {{ fieldErrors.proxyJump }}
            </p>
            <p id="sg-proxy-jump-desc" class="sg-support sg-muted">{{ zh.sshConfig.proxyJumpDesc }}</p>
          </div>
          <div class="sg-field">
            <div class="sg-forward-row">
              <ElCheckbox id="sg-forward-agent" v-model="formData.forwardAgent" />
              <label for="sg-forward-agent" class="sg-ui sg-forward-label">
                {{ zh.sshConfig.forwardAgent }}
              </label>
            </div>
            <p class="sg-support sg-muted">{{ zh.sshConfig.forwardAgentDesc }}</p>
          </div>
        </div>

        <div class="sg-config-actions">
          <ReButton
            v-if="isEditing"
            text
            bg
            class="sg-cancel-edit"
            @click="cancelEdit"
          >
            {{ zh.sshConfig.cancelEdit }}
          </ReButton>
          <ReButton type="primary" native-type="submit" :icon="isEditing ? 'Check' : 'Plus'">
            {{ isEditing ? zh.sshConfig.saveChanges : zh.sshConfig.addHost }}
          </ReButton>
        </div>
      </form>
    </div>

    <template v-if="sshHosts.length > 0">
      <div class="sg-divider" />
      <div>
        <h4 class="sg-section-title">{{ zh.sshConfig.configuredHosts }}</h4>
        <div class="sg-host-list">
          <div v-for="host in sshHosts" :key="host.id" class="sg-host-row">
            <div class="sg-host-meta">
              <p class="sg-host-name">{{ host.name }}</p>
              <p class="sg-support sg-muted">
                <template v-if="host.user">{{ host.user }}@</template>{{ host.hostname
                }}<template v-if="host.port && host.port !== 22">:{{ host.port }}</template>
              </p>
            </div>
            <div class="sg-host-actions">
              <ReButton
                layout="square"
                icon="Edit"
                :tip="`${zh.sshConfig.editHost} ${host.name}`"
                :aria-label="`${zh.sshConfig.editHost} ${host.name}`"
                :aria-pressed="editingId === host.id"
                class="sg-edit-host"
                @click="startEdit(host)"
              />
              <ReButton
                layout="square"
                icon="Delete"
                type="danger"
                :tip="`${zh.sshConfig.removeHost} ${host.name}`"
                :aria-label="`${zh.sshConfig.removeHost} ${host.name}`"
                class="sg-remove-host shrink-0"
                @click="handleRemoveHost(host)"
              />
            </div>
          </div>
        </div>
      </div>
    </template>

    <div class="sg-divider" />
    <div>
      <div class="sg-generated-head">
        <div class="sg-card-title-row">
          <ReIcon name="Document" :size="16" class="shrink-0" />
          <h4 class="sg-section-title sg-section-title--inline">{{ zh.sshConfig.generatedConfig }}</h4>
        </div>
        <div v-if="config" class="sg-card-actions">
          <CopyButton :text="config" :label="zh.keyDisplay.copy" />
          <DownloadButton :content="config" filename="config" :label="zh.keyDisplay.download" />
        </div>
      </div>
      <p class="sg-support sg-muted sg-generated-hint">{{ zh.sshConfig.saveToPath }}</p>
      <ReInput
        :model-value="config || zh.sshConfig.noHosts"
        type="textarea"
        :rows="9"
        readonly
        :placeholder="zh.sshConfig.noHosts"
        class="sg-config-textarea"
      />
    </div>
  </div>
</template>

<style scoped>
.sg-ssh-config {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
}
.sg-ssh-config__head {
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
.sg-section-title {
  font-size: var(--font-size-title);
  line-height: 1.4;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0 0 var(--space-3);
}
.sg-section-title--inline {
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
.sg-config-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}
.sg-config-grid {
  display: grid;
  gap: var(--space-3);
}
@media (min-width: 640px) {
  .sg-config-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.sg-config-grid--advanced {
  padding-top: var(--space-2);
  border-top: 1px solid color-mix(in srgb, var(--border-default) 50%, transparent);
}
.sg-field {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
}
.sg-field--wide {
  grid-column: 1 / -1;
}
.sg-form-alert {
  padding: var(--space-3);
  border: 1px solid color-mix(in srgb, var(--status-error) 30%, var(--border-default));
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--status-error) 5%, var(--bg-container));
  color: var(--status-error);
}
.sg-form-alert__title {
  margin: 0 0 var(--space-2);
  font-weight: 600;
}
.sg-form-alert ul {
  margin: 0;
  padding-left: var(--space-5);
}
.sg-danger {
  color: var(--status-error);
}
.sg-advanced-toggle {
  align-self: flex-start;
  color: var(--text-secondary);
}
.sg-advanced-toggle:hover {
  color: var(--text-primary);
}
.sg-forward-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding-top: var(--space-6);
}
.sg-forward-label {
  cursor: pointer;
}
.sg-config-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
}
.sg-import-box {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin-bottom: var(--space-4);
  padding: var(--space-3);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--bg-container) 55%, transparent);
}
.sg-import-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}
.sg-duplicate-edit {
  align-self: flex-start;
}
.sg-divider {
  border-top: 1px solid color-mix(in srgb, var(--border-default) 50%, transparent);
}
.sg-host-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.sg-host-row {
  display: flex;
  min-width: 0;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--bg-hover) 50%, transparent);
}
.sg-host-meta {
  min-width: 0;
  word-break: break-all;
}
.sg-host-name {
  font-size: var(--font-size-body);
  line-height: 1.5;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0;
}
.sg-host-actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-shrink: 0;
}
.shrink-0 {
  flex-shrink: 0;
}
.sg-generated-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
}
.sg-card-title-row {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: var(--space-2);
}
.sg-card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.sg-generated-hint {
  margin-bottom: var(--space-2);
}
.sg-config-textarea {
  width: 100%;
  font-family: var(--font-family-mono);
  font-size: var(--font-size-small);
  line-height: 1.65;
}
</style>
