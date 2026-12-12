<!--
 * 平台指南页签（@pages/generator）。
 *
 * 移植自上游 `PlatformGuides.tsx`：GitHub/GitLab/Bitbucket/AWS/Azure/DigitalOcean
 * 六个平台的步骤（标题/说明/可复制命令）与官方文档外链。步骤版式与上游一致：
 * 序号圆点 + 标题 + 说明 + 命令块（右上角复制按钮）。
-->
<script setup lang="ts">
import { computed, ref } from 'vue'
import ReButton from '@repo/ui/re-button'
import ReIcon from '@repo/ui/re-icon'
import ReTab from '@repo/ui/re-tab'
import CopyButton from './CopyButton.vue'
import { zh, applyTemplate } from '../i18n/locales/zh'

interface StepDef {
  titleKey: string
  descKey: string
  command?: string
}

interface PlatformDef {
  id: keyof typeof zh.guides
  name: string
  icon: string
  docsUrl: string
  steps: StepDef[]
}

const platforms: PlatformDef[] = [
  {
    id: 'github',
    name: 'GitHub',
    icon: 'ChromeFilled',
    docsUrl: 'https://docs.github.com/en/authentication/connecting-to-github-with-ssh',
    steps: [
      { titleKey: 'github.step1Title', descKey: 'github.step1Desc', command: 'ssh-keygen -t ed25519 -C "your_email@example.com"' },
      { titleKey: 'github.step2Title', descKey: 'github.step2Desc', command: 'eval "$(ssh-agent -s)"' },
      { titleKey: 'github.step3Title', descKey: 'github.step3Desc', command: 'ssh-add ~/.ssh/id_ed25519' },
      {
        titleKey: 'github.step4Title',
        descKey: 'github.step4Desc',
        command: 'cat ~/.ssh/id_ed25519.pub | pbcopy  # macOS\ncat ~/.ssh/id_ed25519.pub | xclip -selection clipboard  # Linux',
      },
      { titleKey: 'github.step5Title', descKey: 'github.step5Desc' },
      { titleKey: 'github.step6Title', descKey: 'github.step6Desc', command: 'ssh -T git@github.com' },
    ],
  },
  {
    id: 'gitlab',
    name: 'GitLab',
    icon: 'Connection',
    docsUrl: 'https://docs.gitlab.com/ee/user/ssh.html',
    steps: [
      { titleKey: 'gitlab.step1Title', descKey: 'gitlab.step1Desc', command: 'ssh-keygen -t ed25519 -C "your_email@example.com"' },
      { titleKey: 'gitlab.step2Title', descKey: 'gitlab.step2Desc', command: 'eval "$(ssh-agent -s)" && ssh-add ~/.ssh/id_ed25519' },
      { titleKey: 'gitlab.step3Title', descKey: 'gitlab.step3Desc', command: 'cat ~/.ssh/id_ed25519.pub' },
      { titleKey: 'gitlab.step4Title', descKey: 'gitlab.step4Desc' },
      { titleKey: 'gitlab.step5Title', descKey: 'gitlab.step5Desc', command: 'ssh -T git@gitlab.com' },
    ],
  },
  {
    id: 'bitbucket',
    name: 'Bitbucket',
    icon: 'Box',
    docsUrl: 'https://support.atlassian.com/bitbucket-cloud/docs/configure-ssh-and-two-step-verification/',
    steps: [
      { titleKey: 'bitbucket.step1Title', descKey: 'bitbucket.step1Desc', command: 'ssh-keygen -t ed25519 -b 4096 -C "your_email@example.com"' },
      { titleKey: 'bitbucket.step2Title', descKey: 'bitbucket.step2Desc', command: 'eval "$(ssh-agent -s)" && ssh-add ~/.ssh/id_ed25519' },
      { titleKey: 'bitbucket.step3Title', descKey: 'bitbucket.step3Desc', command: 'cat ~/.ssh/id_ed25519.pub' },
      { titleKey: 'bitbucket.step4Title', descKey: 'bitbucket.step4Desc' },
      { titleKey: 'bitbucket.step5Title', descKey: 'bitbucket.step5Desc', command: 'ssh -T git@bitbucket.org' },
    ],
  },
  {
    id: 'aws',
    name: 'AWS EC2',
    icon: 'Cloudy',
    docsUrl: 'https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-key-pairs.html',
    steps: [
      { titleKey: 'aws.step1Title', descKey: 'aws.step1Desc', command: 'ssh-keygen -t ed25519 -C "aws-ec2-key"' },
      { titleKey: 'aws.step2Title', descKey: 'aws.step2Desc', command: 'cat ~/.ssh/id_ed25519.pub' },
      { titleKey: 'aws.step3Title', descKey: 'aws.step3Desc' },
      { titleKey: 'aws.step4Title', descKey: 'aws.step4Desc', command: 'chmod 400 ~/.ssh/id_ed25519' },
      { titleKey: 'aws.step5Title', descKey: 'aws.step5Desc', command: 'ssh -i ~/.ssh/id_ed25519 ec2-user@<instance-public-ip>' },
    ],
  },
  {
    id: 'azure',
    name: 'Azure VMs',
    icon: 'Server',
    docsUrl: 'https://learn.microsoft.com/en-us/azure/virtual-machines/linux/create-ssh-keys-detailed',
    steps: [
      { titleKey: 'azure.step1Title', descKey: 'azure.step1Desc', command: 'ssh-keygen -t ed25519 -C "azure-vm-key"' },
      { titleKey: 'azure.step2Title', descKey: 'azure.step2Desc', command: 'cat ~/.ssh/id_ed25519.pub' },
      { titleKey: 'azure.step3Title', descKey: 'azure.step3Desc' },
      { titleKey: 'azure.step4Title', descKey: 'azure.step4Desc', command: 'ssh -i ~/.ssh/id_ed25519 azureuser@<vm-public-ip>' },
      {
        titleKey: 'azure.step5Title',
        descKey: 'azure.step5Desc',
        command: 'az vm user update --resource-group <rg> --name <vm> --username azureuser --ssh-key-value "$(cat ~/.ssh/id_ed25519.pub)"',
      },
    ],
  },
  {
    id: 'digitalocean',
    name: 'DigitalOcean',
    icon: 'Sell',
    docsUrl: 'https://docs.digitalocean.com/products/droplets/how-to/add-ssh-keys/',
    steps: [
      { titleKey: 'digitalocean.step1Title', descKey: 'digitalocean.step1Desc', command: 'ssh-keygen -t ed25519 -C "digitalocean-droplet"' },
      { titleKey: 'digitalocean.step2Title', descKey: 'digitalocean.step2Desc', command: 'cat ~/.ssh/id_ed25519.pub' },
      { titleKey: 'digitalocean.step3Title', descKey: 'digitalocean.step3Desc' },
      { titleKey: 'digitalocean.step4Title', descKey: 'digitalocean.step4Desc' },
      { titleKey: 'digitalocean.step5Title', descKey: 'digitalocean.step5Desc', command: 'ssh -i ~/.ssh/id_ed25519 root@<droplet-ip>' },
    ],
  },
]

const activePlatform = ref<string>('github')

const platformTabs = platforms.map((p) => ({ name: p.id, label: p.name, icon: p.icon }))
const activePlatformDef = computed(
  () => platforms.find((p) => p.id === activePlatform.value) ?? platforms[0],
)

function guideText(platformId: keyof typeof zh.guides, key: string): string {
  const section = zh.guides[platformId] as Record<string, string>
  return section[key] ?? key
}
</script>

<template>
  <div class="sg-guides">
    <div class="sg-guides__head">
      <h2 class="sg-panel-title">{{ zh.guides.title }}</h2>
      <p class="sg-support sg-muted">{{ zh.guides.description }}</p>
    </div>

    <ReTab v-model="activePlatform" :tabs="platformTabs" layout="capsule" class="sg-guide-tabs">
      <template v-for="platform in platforms" :key="platform.id" #[platform.id]>
        <div class="sg-guide-panel">
          <div class="sg-guide-panel__head">
            <h3 class="sg-guide-platform-title">
              <ReIcon :name="platform.icon" :size="16" />
              {{ applyTemplate(zh.guides.sshSetup, { platform: platform.name }) }}
            </h3>
            <ReButton plain size="small" icon="Link" tag="a" :href="platform.docsUrl" target="_blank" rel="noopener noreferrer">
              {{ zh.guides.officialDocs }}
            </ReButton>
          </div>

          <ol class="sg-steps">
            <li v-for="(step, index) in platform.steps" :key="index" class="sg-step">
              <div class="sg-step__index">{{ index + 1 }}</div>
              <div class="sg-step__body">
                <h4 class="sg-step__title">{{ guideText(platform.id, step.titleKey.split('.')[1]) }}</h4>
                <p class="sg-support sg-muted">{{ guideText(platform.id, step.descKey.split('.')[1]) }}</p>
                <div v-if="step.command" class="sg-step__command">
                  <pre class="sg-codeblock">{{ step.command }}</pre>
                  <div class="sg-step__copy">
                    <CopyButton :text="step.command" />
                  </div>
                </div>
              </div>
            </li>
          </ol>
        </div>
      </template>
    </ReTab>
  </div>
</template>

<style scoped>
.sg-guides__head {
  margin-bottom: var(--space-4);
}
.sg-panel-title {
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
.sg-muted {
  color: var(--text-secondary);
}
.sg-guide-tabs {
  min-width: 0;
}
.sg-guide-panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  padding-top: var(--space-4);
}
.sg-guide-panel__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}
.sg-guide-platform-title {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--font-size-title);
  line-height: 1.4;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0;
}
.sg-steps {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}
.sg-step {
  display: flex;
  gap: var(--space-3);
}
.sg-step__index {
  flex-shrink: 0;
  width: 24px;
  height: 24px;
  border-radius: 9999px;
  background: color-mix(in srgb, var(--brand-500) 10%, var(--bg-container));
  color: var(--brand-500);
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 600;
  font-size: var(--font-size-caption);
  line-height: 1.5;
}
.sg-step__body {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.sg-step__title {
  font-size: var(--font-size-body);
  line-height: 1.6;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0;
}
.sg-step__command {
  position: relative;
}
.sg-codeblock {
  margin: 0;
  max-width: 100%;
  padding: var(--space-3);
  padding-right: 112px;
  background: var(--bg-fill);
  border-radius: var(--radius-md);
  font-family: var(--font-family-mono);
  font-size: var(--font-size-small);
  line-height: 1.65;
  overflow-x: auto;
  color: var(--text-primary);
  white-space: pre;
}
.sg-step__copy {
  position: absolute;
  right: var(--space-2);
  top: var(--space-2);
}
</style>
