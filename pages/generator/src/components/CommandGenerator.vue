<!--
 * 「在本机终端生成」页签（@pages/generator）。
 *
 * 移植自上游 `CommandGenerator.tsx`：算法/注释/文件名三项 + macOS/Linux/Windows
 * 平台切换（ReTab capsule），Windows 额外展示 PowerShell 约束说明与 ssh-agent 服务命令。
 * 命令文本由 `sshCommands.ts` 按平台 quoting 生成（与上游逐行一致）。
-->
<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import ReIcon from '@repo/ui/re-icon'
import ReInput from '@repo/ui/re-input'
import ReSelect from '@repo/ui/re-select'
import ReTab from '@repo/ui/re-tab'
import CopyButton from './CopyButton.vue'
import { zh } from '../i18n/locales/zh'
import {
  generateSSHCommand,
  generateSSHSetupCommands,
  generateWindowsAgentCommands,
  validateSSHCommandOptions,
  type SSHCommandPlatform,
} from '../core/ssh/sshCommands'
import type { KeyAlgorithm } from '../types/keys'

const COMMAND_PREFERENCES_KEY = 'ssh-key-generator:command-preferences:v1'

interface CommandPreferences {
  algorithm?: KeyAlgorithm
  comment?: string
  filename?: string
  platform?: SSHCommandPlatform
}

function loadCommandPreferences(): CommandPreferences {
  try {
    const stored = localStorage.getItem(COMMAND_PREFERENCES_KEY)
    if (!stored) return {}
    const parsed = JSON.parse(stored) as CommandPreferences
    return {
      algorithm:
        parsed.algorithm === 'rsa-4096' || parsed.algorithm === 'rsa-2048' || parsed.algorithm === 'ed25519'
          ? parsed.algorithm
          : undefined,
      comment: typeof parsed.comment === 'string' ? parsed.comment : undefined,
      filename: typeof parsed.filename === 'string' ? parsed.filename : undefined,
      platform:
        parsed.platform === 'linux' || parsed.platform === 'macos' || parsed.platform === 'windows'
          ? parsed.platform
          : undefined,
    }
  } catch {
    return {}
  }
}

const storedCommandPreferences = loadCommandPreferences()
const algorithm = ref<KeyAlgorithm>(storedCommandPreferences.algorithm ?? 'ed25519')
const comment = ref(storedCommandPreferences.comment ?? 'user@example.com')
const filename = ref(storedCommandPreferences.filename ?? '')
const platform = ref<SSHCommandPlatform>(storedCommandPreferences.platform ?? 'macos')

watch(
  [algorithm, comment, filename, platform],
  () => {
    try {
      const preferences: CommandPreferences = {
        algorithm: algorithm.value,
        comment: comment.value,
        filename: filename.value,
        platform: platform.value,
      }
      localStorage.setItem(COMMAND_PREFERENCES_KEY, JSON.stringify(preferences))
    } catch {
      // 本地存储不可用时静默降级。
    }
  },
  { immediate: true },
)

const options = computed(() => ({
  algorithm: algorithm.value,
  comment: comment.value,
  filename: filename.value,
}))

const invalid = computed(() => validateSSHCommandOptions(options.value, platform.value))
const command = computed(() => (invalid.value ? '' : generateSSHCommand(options.value, platform.value)))
const setup = computed(() =>
  invalid.value
    ? ''
    : generateSSHSetupCommands(options.value, platform.value, {
        createDirectory: zh.commandUx.createDirectory,
        generateKey: zh.commandUx.generateKey,
        startAgent: zh.commandUx.startAgent,
        addKey: zh.commandUx.addKey,
        permissions: zh.commandUx.permissions,
        publicKey: zh.commandUx.publicKey,
      }),
)

const algorithms = [
  { value: 'ed25519' as KeyAlgorithm, label: zh.algorithms.ed25519 },
  { value: 'rsa-4096' as KeyAlgorithm, label: zh.algorithms.rsa4096 },
  { value: 'rsa-2048' as KeyAlgorithm, label: zh.algorithms.rsa2048 },
]

const platformTabs = [
  { name: 'macos', label: 'macOS', icon: 'Apple' },
  { name: 'linux', label: 'Linux', icon: 'Grid' },
  { name: 'windows', label: 'Windows', icon: 'Monitor' },
]

const windowsAgentCommands = generateWindowsAgentCommands()
const sourceHref = computed(() =>
  platform.value === 'windows'
    ? 'https://learn.microsoft.com/en-us/windows-server/administration/openssh/openssh_keymanagement'
    : 'https://man.openbsd.org/ssh-keygen',
)
</script>

<template>
  <div class="sg-cmd-gen">
    <div class="sg-cmd-gen__head">
      <h2 class="sg-panel-title">
        <ReIcon name="Grid" :size="16" />
        {{ zh.commands.title }}
      </h2>
      <p class="sg-support sg-muted">{{ zh.commands.description }}</p>
    </div>

    <div class="sg-field-stack">
      <div class="sg-options-grid">
        <div class="sg-field">
          <label for="sg-cmd-algorithm" class="sg-ui">{{ zh.commands.algorithm }}</label>
          <ReSelect
            id="sg-cmd-algorithm"
            v-model="algorithm"
            :data="algorithms"
            class="sg-field-control"
            aria-label="算法"
          />
        </div>

        <div class="sg-field">
          <label for="sg-cmd-comment" class="sg-ui">{{ zh.commands.comment }}</label>
          <ReInput
            id="sg-cmd-comment"
            v-model="comment"
            type="text"
            placeholder="user@example.com"
            class="sg-field-control"
            :status="invalid === 'comment' ? 'error' : undefined"
            :aria-invalid="invalid === 'comment'"
            :aria-describedby="invalid === 'comment' ? 'sg-cmd-error' : undefined"
          />
        </div>

        <div class="sg-field">
          <label for="sg-cmd-filename" class="sg-ui">{{ zh.commands.filename }}</label>
          <ReInput
            id="sg-cmd-filename"
            v-model="filename"
            type="text"
            :placeholder="algorithm === 'ed25519' ? 'id_ed25519' : 'id_rsa'"
            class="sg-field-control"
            :status="invalid === 'filename' ? 'error' : undefined"
            :aria-invalid="invalid === 'filename'"
            :aria-describedby="invalid === 'filename' ? 'sg-cmd-error' : 'sg-cmd-filename-hint'"
          />
          <p id="sg-cmd-filename-hint" class="sg-support sg-muted">{{ zh.commandUx.filenameHint }}</p>
        </div>
      </div>

      <p v-if="invalid" id="sg-cmd-error" role="alert" class="sg-support sg-danger">
        {{ invalid === 'filename' ? zh.commandUx.invalidFilename : zh.commandUx.invalidComment }}
      </p>

      <ReTab v-model="platform" :tabs="platformTabs" layout="capsule" class="sg-platform-tabs">
        <template v-for="tab in platformTabs" :key="tab.name" #[tab.name]>
          <div class="sg-platform-panel">
            <div v-if="platform === 'windows'" class="sg-win-note">
              <p class="sg-win-note__title">{{ zh.commandUx.windowsShell }}</p>
              <p class="sg-support sg-muted">{{ zh.commandUx.windowsHint }}</p>
            </div>

            <template v-if="!invalid">
              <div class="sg-cmd-block">
                <div class="sg-cmd-block__head">
                  <span class="sg-ui">{{ zh.commands.quickCommand }}</span>
                  <CopyButton :text="command" :label="zh.keyDisplay.copy" />
                </div>
                <pre dir="ltr" class="sg-codeblock"><code>{{ command }}</code></pre>
              </div>

              <details v-if="platform === 'windows'" class="sg-win-agent">
                <summary class="sg-win-agent__summary">{{ zh.commandUx.agentSetup }}</summary>
                <p class="sg-support sg-muted sg-win-agent__hint">{{ zh.commandUx.agentHint }}</p>
                <div class="sg-win-agent__copy">
                  <CopyButton :text="windowsAgentCommands" :label="zh.keyDisplay.copy" />
                </div>
                <pre dir="ltr" class="sg-codeblock sg-codeblock--tight"><code>{{ windowsAgentCommands }}</code></pre>
              </details>

              <div class="sg-cmd-block">
                <div class="sg-cmd-block__head">
                  <span class="sg-ui">{{ zh.commands.completeSetup }}</span>
                  <CopyButton :text="setup" :label="zh.commands.copyAll" />
                </div>
                <pre dir="ltr" class="sg-codeblock sg-codeblock--setup"><code>{{ setup }}</code></pre>
              </div>
            </template>

            <a :href="sourceHref" target="_blank" rel="noopener noreferrer" class="sg-link sg-support">
              {{ zh.commandUx.source }}
            </a>
          </div>
        </template>
      </ReTab>
    </div>
  </div>
</template>

<style scoped>
.sg-cmd-gen__head {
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
.sg-field-stack {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
}
.sg-options-grid {
  display: grid;
  gap: var(--space-3);
}
@media (min-width: 640px) {
  .sg-options-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
.sg-field {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.sg-field-control {
  width: 100%;
}
.sg-platform-tabs {
  min-width: 0;
}
.sg-platform-panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  padding-top: var(--space-4);
}
.sg-win-note__title {
  font-size: var(--font-size-small);
  line-height: 1.6;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0;
}
.sg-cmd-block__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  margin-bottom: var(--space-2);
}
.sg-codeblock {
  margin: 0;
  max-width: 100%;
  padding: var(--space-3);
  background: var(--bg-fill);
  border: 1px solid color-mix(in srgb, var(--border-default) 50%, transparent);
  border-radius: var(--radius-md);
  font-family: var(--font-family-mono);
  font-size: var(--font-size-small);
  line-height: 1.65;
  overflow-x: auto;
  color: var(--text-primary);
  direction: ltr;
  text-align: left;
  white-space: pre;
}
.sg-codeblock--tight {
  margin-top: var(--space-2);
}
.sg-codeblock--setup {
  max-height: 280px;
  overflow-y: auto;
}
.sg-win-agent {
  border: 1px solid color-mix(in srgb, var(--border-default) 50%, transparent);
  border-radius: var(--radius-md);
  padding: var(--space-3);
  font-size: var(--font-size-small);
  line-height: 1.6;
}
.sg-win-agent__summary {
  cursor: pointer;
  font-weight: 600;
  color: var(--text-primary);
}
.sg-win-agent__hint {
  margin-top: var(--space-2);
}
.sg-win-agent__copy {
  margin-top: var(--space-2);
  display: flex;
  justify-content: flex-end;
}
.sg-link {
  display: inline-flex;
  color: var(--brand-500);
  text-decoration: underline;
  text-underline-offset: 2px;
}
.sg-link:hover {
  color: var(--brand-600);
}
</style>
