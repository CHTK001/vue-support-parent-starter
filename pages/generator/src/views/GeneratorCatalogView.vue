<!--
 * 生成器货架（@pages/generator）—「生成器」页面入口。
 *
 * <p>照搬上游 Fechin/ssh-key-generator 的 `App.tsx` 主区结构：
 * Hero（居中大标题 + 副标题）→ 四页签卡片（在浏览器中生成 / 在本机终端生成 /
 * SSH 配置 / 平台指南）→「继续配置 SSH」导航 → FAQ。
 * 差异（刻意，不算搬坏）：</p>
 * <ul>
 *   <li>不移植上游 `Header`/`Footer`（含语言切换、主题切换、GitHub 星标徽章）：宿主
 *       monitor 壳已有全局导航/主题/语言，页面只承载工具本体，避免双重顶栏；</li>
 *   <li>不移植上游的博客文章路由（MDX 7 篇 × 20 语言）与 SEO 营销区
 *       （`SEOContent`、`seo.whatIs/whyUse/howTo/comparison/useCases`）：该内容为
 *       独立站点 SEO 资产，monorepo 内无对应宿主页面；FAQ 部分（`seo.faq.*`）已照搬；</li>
 *   <li>文案只收录中文子集（上游 `zh.json` 的实际键），英文等其余 19 种语言
 *       不在本页内复刻（包内单语言字典，换语言走宿主全局 i18n）；</li>
 *   <li>「本页目录」类博客工具条不带入；页签状态写路由 hash（与上游 `#generate` 等
 *       锚点同名，DeepLink 直接落对应页签）。</li>
 * </ul>
 *
 * <p>工具是列表项「SSH 密钥生成器」：单工具货架时列表用横向小条呈现（后续工具
 * 增多自然扩成网格），当前只挂这一个工具（路线 `/generator/ssh`）。</p>
 * / -->
<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ReCard from '@repo/ui/re-card'
import ReIcon from '@repo/ui/re-icon'
import ReTab from '@repo/ui/re-tab'
import KeyGeneratorForm from '../components/KeyGeneratorForm.vue'
import KeyPairDisplay from '../components/KeyPairDisplay.vue'
import CommandGenerator from '../components/CommandGenerator.vue'
import SSHConfigBuilder from '../components/SSHConfigBuilder.vue'
import PlatformGuides from '../components/PlatformGuides.vue'
import FAQSection from '../components/FAQSection.vue'
import { zh } from '../i18n/locales/zh'
import type { KeyPair } from '../types/keys'
import {
  parseSshToolMode,
  type SshToolMode,
} from '../core/ssh/toolNavigation'

const route = useRoute()
const router = useRouter()

const generatedKeyPair = ref<KeyPair | null>(null)

const mode = ref<SshToolMode>('generate')

const modeTabs = computed(() => [
  { name: 'generate', label: zh.tabs.generate, icon: 'Key' },
  { name: 'commands', label: zh.tabs.commands, icon: 'Grid' },
  { name: 'config', label: zh.tabs.config, icon: 'Setting' },
  { name: 'guides', label: zh.tabs.guides, icon: 'Reading' },
])

// 宿主是 hash 路由（#/generator/ssh）：route.hash 不是页签段，页签深链走 query.mode。
// 此前把页签写进 route.hash 会和 vue-router 的 hash 路径冲突（#/commands 被当成路由跳转），
// syncFromRoute 又按 route.hash 回写把刚切的页签拉回去 —— 页签点不动。改走 query。
function toolModeFromQuery(q: unknown): SshToolMode | null {
  const raw = Array.isArray(q) ? q[0] : q
  if (typeof raw !== 'string') return null
  return parseSshToolMode(`#${raw}`)
}

function syncFromRoute() {
  mode.value = toolModeFromQuery(route.query.mode) ?? 'generate'
}

// 只在挂载时按 query 深链同步一次；页签点击只改本地 mode，不回写 query。
// 实测（Obscura 人眼验收）：点击时 router.replace 改 query 会让宿主壳按 fullPath 重建
// 页面组件（routeLocationKey 变化），本地 mode 被清回默认值且 query 经 queryCrypto
// 加密后回读到的仍是旧值 —— 页签点了不切。页签状态留在组件内，深链只认首次进入的 query。
function onModeChange(value: string) {
  const next = parseSshToolMode(`#${value}`) ?? 'generate'
  if (next === mode.value) return
  mode.value = next
}

onMounted(syncFromRoute)

function scrollToTools() {
  requestAnimationFrame(() => {
    document.getElementById('sg-ssh-tools')?.scrollIntoView({ block: 'start' })
  })
}

// 页签切换后的滚动只在用户点导航链接时需要；query 变化不再驱动（见 onModeChange 说明）。
</script>

<template>
  <div class="sg-page">
    <div class="sg-shell">
      <header class="sg-hero">
        <h1 class="sg-page-title">{{ zh.hero.title }}</h1>
        <p class="sg-lead sg-muted sg-hero__subtitle">{{ zh.hero.subtitle }}</p>
      </header>

      <ReCard id="sg-ssh-tools" class="sg-tool-card">
        <ReTab
          :model-value="mode"
          :tabs="modeTabs"
          layout="capsule"
          class="sg-mode-tabs"
          @update:model-value="onModeChange"
        >
          <template #generate>
            <div class="sg-generate-grid">
              <KeyGeneratorForm @generated="generatedKeyPair = $event" />
              <div class="sg-generate-result">
                <KeyPairDisplay v-if="generatedKeyPair" :key-pair="generatedKeyPair" @clear="generatedKeyPair = null" />
                <div v-else class="sg-empty-keys">
                  <div class="sg-empty-keys__inner">
                    <ReIcon name="Key" :size="40" class="sg-empty-keys__icon" />
                    <p class="sg-panel-title sg-empty-title">{{ zh.generator.noKeysYet }}</p>
                    <p class="sg-support sg-muted">{{ zh.generator.noKeysHint }}</p>
                  </div>
                </div>
              </div>
            </div>
          </template>

          <template #commands>
            <CommandGenerator />
          </template>

          <template #config>
            <SSHConfigBuilder />
          </template>

          <template #guides>
            <PlatformGuides />
          </template>
        </ReTab>
      </ReCard>

      <nav :aria-label="zh.navigation.toolLabel" class="sg-continue-nav">
        <span class="sg-continue-nav__label">{{ zh.navigation.tasks }}</span>
        <a
          class="sg-link sg-support"
          href="#guides"
          @click.prevent="onModeChange('guides')"
        >{{ zh.navigation.browseGuides }}</a>
      </nav>

      <FAQSection class="sg-faq-block" />
    </div>
  </div>
</template>

<style scoped>
.sg-page {
  min-height: 100%;
  background: var(--bg-page);
  color: var(--text-primary);
  padding: var(--space-6) var(--space-4);
}
.sg-shell {
  max-width: 896px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
}
.sg-hero {
  text-align: center;
}
.sg-page-title {
  font-size: clamp(1.75rem, 1.4rem + 1.5vw, 2.25rem);
  line-height: 1.2;
  font-weight: 700;
  color: var(--text-primary);
  margin: 0 0 var(--space-3);
}
.sg-lead {
  font-size: var(--font-size-title);
  line-height: 1.6;
}
.sg-hero__subtitle {
  max-width: 68ch;
  margin: 0 auto;
}
.sg-muted {
  color: var(--text-secondary);
}
.sg-support {
  font-size: var(--font-size-small);
  line-height: 1.6;
}
.sg-panel-title {
  font-size: var(--font-size-title);
  line-height: 1.4;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0;
}
.sg-tool-card {
  min-width: 0;
  box-shadow: var(--shadow-lg);
}
.sg-mode-tabs {
  min-width: 0;
}
.sg-generate-grid {
  display: grid;
  min-width: 0;
  gap: var(--space-6);
  padding: var(--space-4);
}
@media (min-width: 1024px) {
  .sg-generate-grid {
    grid-template-columns: minmax(0, 380px) minmax(0, 1fr);
  }
}
.sg-generate-result {
  min-width: 0;
}
.sg-empty-keys {
  height: 100%;
  min-height: 120px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-xl);
  border: 1px dashed var(--border-default);
  background: color-mix(in srgb, var(--bg-container) 30%, transparent);
}
@media (min-width: 1024px) {
  .sg-empty-keys {
    min-height: 360px;
  }
}
.sg-empty-keys__inner {
  text-align: center;
  color: var(--text-secondary);
}
.sg-empty-keys__icon {
  opacity: 0.3;
  margin-bottom: var(--space-3);
}
.sg-empty-title {
  margin-bottom: var(--space-1);
}
.sg-continue-nav {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-4) var(--space-5);
}
.sg-continue-nav__label {
  width: 100%;
  font-weight: 600;
  font-size: var(--font-size-small);
  line-height: 1.6;
  color: var(--text-primary);
}
.sg-link {
  color: var(--brand-500);
  text-decoration: underline;
  text-underline-offset: 4px;
}
.sg-link:hover {
  color: var(--brand-600);
}
.sg-faq-block {
  margin-top: var(--space-8);
}
</style>
