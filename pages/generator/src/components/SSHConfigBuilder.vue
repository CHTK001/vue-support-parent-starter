<!--
 * ~/.ssh/config 构建器（@pages/generator）。
 *
 * 移植自上游 `SSHConfigBuilder.tsx`：添加主机表单（名称/主机名/用户/端口/
 * IdentityFile + 高级区 ProxyJump/ForwardAgent）、已配置主机列表与可下载的 config 文本。
 * 主机状态在 `stores/sshConfigStore.ts`（与上游 zustand 版同口径：仅主机元数据入库，
 * 不保存私钥）。
-->
<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElCheckbox } from 'element-plus'
import ReButton from '@repo/ui/re-button'
import ReIcon from '@repo/ui/re-icon'
import ReInput from '@repo/ui/re-input'
import CopyButton from './CopyButton.vue'
import DownloadButton from './DownloadButton.vue'
import { zh } from '../i18n/locales/zh'
import { addHost, removeHost, sshConfigText, sshHosts } from '../stores/sshConfigStore'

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

const config = computed(() => sshConfigText.value)

function handleSubmit() {
  if (!formData.value.name || !formData.value.hostname) return
  addHost({
    name: formData.value.name,
    hostname: formData.value.hostname,
    user: formData.value.user || undefined,
    port: formData.value.port ? parseInt(formData.value.port, 10) : undefined,
    identityFile: formData.value.identityFile || undefined,
    forwardAgent: formData.value.forwardAgent || undefined,
    proxyJump: formData.value.proxyJump || undefined,
  })
  formData.value = defaultFormData()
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

      <form class="sg-config-form" @submit.prevent="handleSubmit">
        <div class="sg-config-grid">
          <div class="sg-field">
            <label for="sg-host-name" class="sg-ui">{{ zh.sshConfig.hostAliasRequired }}</label>
            <ReInput id="sg-host-name" v-model="formData.name" placeholder="myserver" required />
          </div>
          <div class="sg-field">
            <label for="sg-hostname" class="sg-ui">{{ zh.sshConfig.hostnameRequired }}</label>
            <ReInput
              id="sg-hostname"
              v-model="formData.hostname"
              :placeholder="zh.sshConfig.hostnamePlaceholder"
              required
            />
          </div>
          <div class="sg-field">
            <label for="sg-user" class="sg-ui">{{ zh.sshConfig.user }}</label>
            <ReInput id="sg-user" v-model="formData.user" placeholder="root" />
          </div>
          <div class="sg-field">
            <label for="sg-port" class="sg-ui">{{ zh.sshConfig.port }}</label>
            <ReInput id="sg-port" v-model="formData.port" type="number" placeholder="22" />
          </div>
          <div class="sg-field sg-field--wide">
            <label for="sg-identity-file" class="sg-ui">{{ zh.sshConfig.identityFile }}</label>
            <ReInput
              id="sg-identity-file"
              v-model="formData.identityFile"
              :placeholder="zh.sshConfig.identityFilePlaceholder"
            />
          </div>
        </div>

        <ReButton text bg class="sg-advanced-toggle" @click="showAdvanced = !showAdvanced">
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
            />
            <p class="sg-support sg-muted">{{ zh.sshConfig.proxyJumpDesc }}</p>
          </div>
          <div class="sg-field">
            <div class="sg-forward-row">
              <ElCheckbox v-model="formData.forwardAgent" />
              <label for="sg-forward-agent" class="sg-ui sg-forward-label">
                {{ zh.sshConfig.forwardAgent }}
              </label>
            </div>
            <p class="sg-support sg-muted">{{ zh.sshConfig.forwardAgentDesc }}</p>
          </div>
        </div>

        <div class="sg-config-actions">
          <ReButton type="primary" native-type="submit" icon="Plus">
            {{ zh.sshConfig.addHost }}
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
            <ReButton
              layout="square"
              icon="Delete"
              type="danger"
              :tip="`移除 ${host.name}`"
              :aria-label="`移除 ${host.name}`"
              class="shrink-0"
              @click="removeHost(host.id)"
            />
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
  grid-column: span 2;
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
