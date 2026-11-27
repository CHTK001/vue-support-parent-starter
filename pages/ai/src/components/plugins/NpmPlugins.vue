<template>
  <div class="flex-1 overflow-hidden">
    <div v-if="!admin" class="np-forbidden">
      <el-icon size="40" class="mb-3 opacity-40"><LockOutlined /></el-icon>
      <div class="text-sm" style="color: var(--el-text-color-secondary)">{{ t('plugins.npm.adminOnly') }}</div>
    </div>
    <template v-else>
      <!-- 运行环境状态条：Node / 宿主进程 / 安装目录（真实数据，来自 /plugins/npm/status） -->
      <div v-if="status" class="np-status" data-test="npm-status">
        <span class="np-status__title">{{ t('plugins.npm.statusTitle') }}</span>
        <ReTag :type="status.nodeAvailable ? 'success' : 'danger'" effect="plain" size="small">
          {{ status.nodeAvailable ? t('plugins.npm.nodeReady') : t('plugins.npm.nodeMissing') }}
        </ReTag>
        <span v-if="status.nodeAvailable && status.nodeVersion" class="np-status__meta ax-mono">{{ status.nodeVersion }}</span>
        <ReTag :type="status.running ? 'success' : 'info'" effect="plain" size="small">
          {{ status.running ? t('plugins.npm.hostRunning') : t('plugins.npm.hostIdle') }}
        </ReTag>
        <span v-if="status.installDir" class="np-status__meta">
          {{ t('plugins.npm.installDir') }}：<code class="np-status__dir">{{ status.installDir }}</code>
        </span>
      </div>

      <!-- 次要操作：安装插件（搜索在市场壳页头；页头「安装插件」经 defineExpose 打开弹窗） -->
      <div class="pm-toolbar">
        <ReButton v-if="loading" :loading="true">{{ t('common.loading') }}</ReButton>
        <ReButton v-else type="primary" size="default" @click="openInstall">
          <el-icon class="np-add-ico"><PlusOutlined /></el-icon>{{ t('plugins.market.cta.npm') }}
        </ReButton>
      </div>

      <!-- 计数 + 排序工具条 -->
      <MarketToolbar v-if="!loading && plugins.length" market="npm"
        :total="plugins.length" :filtered="filteredPlugins.length" />

      <div class="space-y-4">
        <!-- 骨架屏 -->
        <div v-if="loading" class="np-skeleton-grid">
          <div v-for="n in 6" :key="'nps-' + n" class="np-skeleton-card">
            <div class="lt-skel lt-skel--circle"></div>
            <div class="lt-skeleton-lines">
              <div class="lt-skel lt-skel--title"></div>
              <div class="lt-skel lt-skel--desc"></div>
            </div>
          </div>
        </div>

        <div v-else class="np-grid">
          <div v-for="plugin in filteredPlugins" :key="plugin.name" class="pm-card" data-test="npm-plugin-card">
            <MarketFavButton market="npm" :id="plugin.name" />
            <!-- 顶部：图标 + 包名 + 版本行 -->
            <div class="pm-card-top">
              <PluginIcon :icon="null" :name="plugin.name" size="md" class="pm-card-avatar" />
              <div class="pm-card-meta">
                <el-tooltip :content="plugin.name" placement="top" :show-after="150">
                  <div class="pm-card-title"><template v-for="(seg, i) in splitHighlight(plugin.name, pluginsMarket.npm.keyword)" :key="i"><mark v-if="seg.hit" class="pm-hl">{{ seg.text }}</mark><template v-else>{{ seg.text }}</template></template></div>
                </el-tooltip>
                <div class="pm-card-cat">npm{{ plugin.version ? ' · v' + plugin.version : '' }}</div>
              </div>
            </div>

            <!-- 描述（最多两行） -->
            <p class="pm-card-desc"><template v-for="(seg, i) in splitHighlight(plugin.description || '', pluginsMarket.npm.keyword)" :key="i"><mark v-if="seg.hit" class="pm-hl">{{ seg.text }}</mark><template v-else>{{ seg.text }}</template></template></p>

            <!-- 底部：卸载 + 安装时间（右对齐紧凑操作行） -->
            <div class="pm-card-foot" @click.stop>
              <span v-if="formatInstalledAt(plugin.installedAt)" class="np-installed-at">{{ formatInstalledAt(plugin.installedAt) }}</span>
              <ReButton link size="small" type="danger" @click.stop="handleUninstall(plugin.name)">
                {{ t('plugins.npm.uninstall') }}
              </ReButton>
            </div>
          </div>
        </div>

        <!-- 空状态 -->
        <MarketEmpty v-if="!loading && filteredPlugins.length === 0" market="npm"
          :title="t('plugins.npm.empty')" :clearable="plugins.length > 0" />
      </div>

      <!-- 安装 npm 插件弹窗：真实执行后端 npm install -->
      <ReDialog v-model="installVisible" :title="t('plugins.npm.installTitle')" width="520px" align-center
        append-to-body :close-on-click-modal="!installing" class="np-install-dialog">
        <el-form label-position="top" class="np-install-form" @submit.prevent>
          <ReFormItem :label="t('plugins.npm.nameLabel')" required>
            <el-input v-model="installForm.name" :placeholder="t('plugins.npm.namePlaceholder')" clearable
              :disabled="installing" spellcheck="false" @keyup.enter="handleInstall" />
          </ReFormItem>
          <ReFormItem :label="t('plugins.npm.versionLabel')">
            <el-input v-model="installForm.version" :placeholder="t('plugins.npm.versionPlaceholder')" clearable
              :disabled="installing" spellcheck="false" @keyup.enter="handleInstall" />
          </ReFormItem>
        </el-form>
        <template #footer>
          <div class="np-install-footer">
            <ReButton :disabled="installing" @click="installVisible = false">{{ t('plugins.localTools.form.cancel') }}</ReButton>
            <ReButton type="primary" :loading="installing" @click="handleInstall">{{ t('plugins.npm.installBtn') }}</ReButton>
          </div>
        </template>
      </ReDialog>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessageBox } from 'element-plus'
import { LockOutlined, PlusOutlined } from '@vicons/material'
import { isAdmin, message } from '@repo/core'
import { apiService } from '@/services/ApiService'
import type { NpmPluginInfo, NpmPluginStatus } from '@/services/modules/npm.api'
import ReDialog from '@repo/ui/re-dialog'
import PluginIcon from '@/components/ui/PluginIcon.vue'
import { pluginsMarket, syncMarketSlice, splitHighlight, sortMarketList } from './plugins-market'
import MarketFavButton from './MarketFavButton.vue'
import MarketEmpty from './MarketEmpty.vue'
import MarketToolbar from './MarketToolbar.vue'
import { ReFormItem } from '@repo/ui/re-kit'
import ReButton from '@repo/ui/re-button'
import ReTag from '@repo/ui/re-tag'

const { t } = useI18n()
const admin = ref(isAdmin())

const loading = ref(false)
const installing = ref(false)
const plugins = ref<NpmPluginInfo[]>([])
const status = ref<NpmPluginStatus | null>(null)

const installVisible = ref(false)
const installForm = ref({ name: '', version: '' })

/** 市场壳页头「安装插件」入口 */
function openInstall() {
  installForm.value = { name: '', version: '' }
  installVisible.value = true
}

/** 关键词过滤 + 排序全部读市场壳共享状态（npm 市场无类目 / 状态分桶） */
const filteredPlugins = computed(() => {
  const kw = pluginsMarket.npm.keyword.trim().toLowerCase()
  const list = plugins.value.filter(p => {
    if (!kw) return true
    return p.name.toLowerCase().includes(kw)
      || (p.description || '').toLowerCase().includes(kw)
  })
  return sortMarketList('npm', list, pluginsMarket.npm.sort, (p) => p.name, (p) => p.name)
})

// 回填市场壳：总数（胶囊 tab 计数展示用；npm 无类目 / 状态分桶）
watchEffect(() => {
  syncMarketSlice('npm', {
    total: plugins.value.length,
    categories: [],
    categoryCounts: {},
    statuses: [],
  })
})

async function loadAll() {
  loading.value = true
  try {
    const [list, st] = await Promise.all([
      apiService.listNpmPlugins(),
      apiService.npmStatus().catch(() => null),
    ])
    plugins.value = Array.isArray(list) ? list : []
    status.value = st
  } catch (err: any) {
    console.error('加载 npm 插件失败:', err)
    message.error(err.message || t('plugins.npm.loadFailed'))
  } finally {
    loading.value = false
  }
}

async function handleInstall() {
  const name = installForm.value.name.trim()
  if (!name) {
    message.warning(t('plugins.npm.nameRequired'))
    return
  }
  installing.value = true
  try {
    const res = await apiService.installNpmPlugin(name, installForm.value.version.trim() || undefined)
    if (res.success) {
      message.success(t('plugins.npm.installSuccess'))
      installVisible.value = false
      await loadAll()
    } else {
      message.error(res.message || t('plugins.npm.installFailed'))
    }
  } catch (err: any) {
    console.error('安装 npm 插件失败:', err)
    message.error(err.message || t('plugins.npm.installFailed'))
  } finally {
    installing.value = false
  }
}

async function handleUninstall(name: string) {
  try {
    await ElMessageBox.confirm(
      t('plugins.npm.uninstallConfirm', { name }),
      t('plugins.npm.uninstall'),
      {
        confirmButtonText: t('plugins.npm.uninstall'),
        cancelButtonText: t('plugins.localTools.form.cancel'),
        type: 'warning',
      },
    )
  } catch {
    return // 用户取消
  }
  try {
    const res = await apiService.uninstallNpmPlugin(name)
    if (res.success) {
      message.success(t('plugins.npm.uninstallSuccess'))
      await loadAll()
    } else {
      message.error(res.message || t('plugins.npm.loadFailed'))
    }
  } catch (err: any) {
    console.error('卸载 npm 插件失败:', err)
    message.error(err.message || t('plugins.npm.loadFailed'))
  }
}

/** 安装时间展示：时间戳（ms/s）或 ISO 字符串统一转本地日期；解析失败返回空串 */
function formatInstalledAt(raw?: string): string {
  if (!raw) return ''
  const n = Number(raw)
  const d = Number.isFinite(n) && raw.trim() !== ''
    ? new Date(n > 1e12 ? n : n * 1000)
    : new Date(raw)
  if (Number.isNaN(d.getTime())) return ''
  return t('plugins.npm.installedAt', { time: d.toLocaleString() })
}

defineExpose({
  /** 市场壳页头「安装插件」入口：打开安装弹窗 */
  openAdd: () => openInstall(),
})

onMounted(() => {
  if (!admin.value) return
  loadAll()
})
</script>

<style scoped>
.np-forbidden {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 80px 0;
}

/* 运行环境状态条：跟随市场壳 pm-toolbar 的留白节奏 */
.np-status {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
  padding: 8px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-base, 8px);
  background: var(--el-fill-color-light);
}
.np-status__title {
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
}
.np-status__meta {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.np-status__dir {
  font-family: var(--el-font-family, monospace);
  font-size: 12px;
  color: var(--el-text-color-regular);
  word-break: break-all;
}

/* ===== 插件卡片：统一走市场壳共享 .pm-card 家族（plugins-market.css） ===== */
.np-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  gap: 4px;
}

/* 骨架屏：与实体 .np-grid 同构 */
.np-skeleton-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  gap: 4px;
}
.np-skeleton-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--el-border-color);
  border-radius: var(--el-radius-xl, 16px);
  background: var(--el-bg-color);
}
.np-skeleton-card .lt-skel--circle {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  flex-shrink: 0;
}
.np-skeleton-card .lt-skeleton-lines {
  flex: 1;
  min-width: 0;
}
.np-skeleton-card .lt-skel {
  height: 12px;
  border-radius: 6px;
  background: var(--el-fill-color);
}
.np-skeleton-card .lt-skel--title {
  width: 60%;
  margin-bottom: 8px;
}
.np-skeleton-card .lt-skel--desc {
  width: 90%;
}

.np-add-ico {
  margin-right: 4px;
}

.np-installed-at {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  margin-right: auto;
}

.np-install-form {
  padding: 0 4px;
}
.np-install-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
