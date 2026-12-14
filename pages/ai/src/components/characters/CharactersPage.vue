<template>
  <div class="h-full w-full flex flex-col min-h-0 cwb-scope" data-page="characters">
    <PageHeader :title="t('characters.page.title')" />
    <!-- A · 工作台：左栏名录 + 中栏编辑 + 右栏能力清单（后两栏由面板内部布局） -->
    <div class="cwb-host">
      <CharacterRoster class="cwb-host__roster" :characters="characters" :groups="groups"
        :currentGroupId="currentGroupId" :loading="loading" :selectedId="selectedId" @select="selectCharacter"
        @create="createCharacter" @select-group="selectGroup" @create-group="showCreateGroupDialog"
        @rename-group="handleRenameGroup" @delete-group="handleDeleteGroup" @docs="openDocs"
        @imported="handleImported" @market="openMarket" />

      <section class="cwb-host__editor" :aria-busy="loadingDetails">
        <!-- 加载中渲染与真实表单同盒形的骨架（标题/字段行），不整区模糊、不显示假空态 -->
        <div v-if="loadingDetails" class="cwb-editor-skeleton" role="status">
          <div class="cwb-editor-skeleton__head">
            <span class="cwb-editor-skeleton__avatar" />
            <span class="cwb-editor-skeleton__line cwb-editor-skeleton__line--title" />
            <span class="cwb-editor-skeleton__line cwb-editor-skeleton__line--short" />
          </div>
          <span class="cwb-editor-skeleton__line" />
          <span class="cwb-editor-skeleton__line cwb-editor-skeleton__line--short" />
          <span class="cwb-editor-skeleton__line" />
          <span class="cwb-editor-skeleton__box" />
        </div>
        <CharacterSettingPanel v-else-if="hasSelection" ref="settingPanelRef" :data="current" :is-new="isNew"
          :saving="saving" :groups="groups" @save="handleSave" @use="startNewChat(current)" @remove="handleRemoveCurrent" />
        <div v-else class="cwb-host__empty">
          <el-icon size="40"><InfoCircleOutlined /></el-icon>
          <p class="cwb-host__empty-title">{{ t('characters.wb.editorEmptyTitle') }}</p>
          <p class="cwb-host__empty-desc">{{ t('characters.wb.editorEmptyDesc') }}</p>
          <ReButton type="primary" @click="createCharacter">{{ t('characters.wb.createAssistant') }}</ReButton>
        </div>
      </section>
    </div>

    <!-- 使用说明：本系统 ReDialog 自编说明弹层（2026-11-21 定版，不再跳外链文档） -->
    <ReDialog v-model="docsVisible" :title="t('characters.wb.docsTitle')" width="620px"
      :close-on-click-modal="false" append-to-body>
      <div class="cwb-docs">
        <p class="cwb-docs__intro">{{ t('characters.wb.docsIntro') }}</p>
        <div class="cwb-docs__sec">{{ t('characters.wb.docsStepsTitle') }}</div>
        <ol class="cwb-docs__steps">
          <li>{{ t('characters.wb.docsStep1') }}</li>
          <li>{{ t('characters.wb.docsStep2') }}</li>
          <li>{{ t('characters.wb.docsStep3') }}</li>
          <li>{{ t('characters.wb.docsStep4') }}</li>
          <li>{{ t('characters.wb.docsStep5') }}</li>
        </ol>
        <p class="cwb-docs__tip">{{ t('characters.wb.docsTip') }}</p>
      </div>
    </ReDialog>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter, onBeforeRouteLeave } from 'vue-router'
import { ElMessageBox } from 'element-plus'
import { InfoCircleOutlined } from '@vicons/antd'

import PageHeader from '@/components/PageHeader.vue'
import CharacterRoster from './CharacterRoster.vue'
import CharacterSettingPanel from './CharacterSettingPanel.vue'
import ReDialog from '@repo/ui/re-dialog'
import ReButton from '@repo/ui/re-button'
// 令牌桥：为页面宿主（名录卡片 / 空态）提供 --ax-* 变量
import './workbench.css'
import { apiService } from '../../services/ApiService'
import { usePopup } from '../../composables/usePopup'
import type { CharacterGroup } from '@/types/character'
import { useSelectedCharacter } from '@/composables/useSelectedCharacter'

const { confirm, toast } = usePopup()
const { t } = useI18n()
const router = useRouter()
const { setSelectedCharacter } = useSelectedCharacter()

// ========== 名录数据 ==========
const characters = ref<any[]>([])
const groups = ref<CharacterGroup[]>([])
const currentGroupId = ref<string | null>(null)
const loading = ref(false)
let rosterRevision = 0

// ========== 工作台选中态 ==========
const settingPanelRef = ref<InstanceType<typeof CharacterSettingPanel> | null>(null)
const current = ref<any>({})
const selectedId = ref<string | null>(null)
const isNew = ref(false)
const saving = ref(false)
const loadingDetails = ref(false)
let selectionRevision = 0
let detailRequestRevision = 0

const hasSelection = computed(() => isNew.value || !!current.value?.id)

/** 面板存在未保存修改时，离开前确认（点其它角色 / 新建 / 切换分组时触发） */
const confirmDiscardIfDirty = async (): Promise<boolean> => {
  if (!settingPanelRef.value?.hasChanges) return true
  const ok = await confirm(t('characters.wb.switchDirtyTitle'), t('characters.wb.switchDirtyConfirm'))
  return !!ok
}

/** 当前是否有未保存修改（离开拦截、快捷键保存共用同一判定） */
const isDirty = computed<boolean>(() => !!settingPanelRef.value?.hasChanges)

/**
 * 离开拦截：路由离开 / 关闭或刷新页面前确认。
 *
 * <p>编辑区承载系统提示词与能力开关，误关即丢稿，且页面本身没有草稿留存，
 * 所以两处都要拦。`beforeunload` 只能给浏览器原生提示，文案不可定制。</p>
 */
const handleBeforeUnload = (event: BeforeUnloadEvent): void => {
  if (!isDirty.value) return
  event.preventDefault()
  // 兼容旧浏览器：部分实现仍需给 returnValue 赋值才会弹确认
  event.returnValue = ''
}

onBeforeRouteLeave(async (): Promise<boolean> => {
  if (!isDirty.value) return true
  return await confirmDiscardIfDirty()
})

/** 保存快捷键：Ctrl/Cmd+S 直接走页面同一条保存链路 */
const handleSaveShortcut = (event: KeyboardEvent): void => {
  if (event.isComposing || event.altKey || event.shiftKey) return
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return
  if (!hasSelection.value) return
  event.preventDefault()
  if (saving.value) return
  void handleSave()
}

const loadGroups = async (): Promise<void> => {
  try {
    groups.value = await apiService.fetchCharacterGroups()
  } catch (error: any) {
    console.error('获取分组列表失败:', error)
  }
}

const loadCharacters = async (groupId?: string): Promise<void> => {
  const revision = ++rosterRevision
  loading.value = true
  try {
    const data = await apiService.fetchCharacters(groupId)
    if (revision === rosterRevision) characters.value = data.items
  } catch (error: any) {
    if (revision !== rosterRevision) return
    console.error('获取助手列表失败:', error)
    toast.error(t('characters.page.loadFailed'))
  } finally {
    if (revision === rosterRevision) loading.value = false
  }
}

// ========== 选择与编辑 ==========

/**
 * 选中名录中的助手：先乐观渲染名录数据，再回读完整详情。
 * 列表接口不一定返回完整 settings，回读保证编辑区拿到全量数据。
 */
const selectCharacter = async (character: any): Promise<void> => {
  if (!character?.id) return
  if (!isNew.value && String(character.id) === selectedId.value) return
  const revision = ++selectionRevision
  if (!(await confirmDiscardIfDirty())) return
  if (revision !== selectionRevision) return

  isNew.value = false
  detailRequestRevision = revision
  loadingDetails.value = true
  const targetId = String(character.id)
  selectedId.value = targetId
  current.value = character
  try {
    const fresh = await apiService.fetchCharacter(character.id)
    // 详情回读可能晚于用户的下一次选择（首屏默认选中与手工点选并发时尤其明显），
    // 只有该角色仍是当前选中项时才应用，否则晚到的响应会把用户刚选的角色覆盖回去。
    if (fresh && revision === selectionRevision && selectedId.value === targetId) current.value = fresh
  } catch (error: any) {
    console.error('获取助手详情失败:', error)
  } finally {
    if (revision === detailRequestRevision) loadingDetails.value = false
  }
}

/** 新建：进入空白编辑态（isNew 驱动面板按新建口径加载） */
const createCharacter = async (): Promise<void> => {
  if (isNew.value) return
  const revision = ++selectionRevision
  if (!(await confirmDiscardIfDirty())) return
  if (revision !== selectionRevision) return
  isNew.value = true
  detailRequestRevision = revision
  loadingDetails.value = false
  selectedId.value = null
  current.value = {}
}

/**
 * 保存：复刻原 CharacterModal 的保存链路——
 * 校验 → 取表单数据 → 更新/创建 → 传头像 → 落分形态提示词 → 刷新名录并回读。
 */
const handleSave = async (): Promise<void> => {
  const panel = settingPanelRef.value
  if (!panel) return
  const isValid = await panel.validate()
  if (!isValid) return

  saving.value = true
  try {
    const data = panel.getFormData()
    let character: any = null
    let characterId: any = current.value?.id ?? null
    const { avatarFile, avatarUrl: _avatarUrl, ...characterData } = data

    if (characterId) {
      // 更新接口返回 boolean（非实体），不能依赖其返回 id
      await apiService.updateCharacter(characterId, characterData)
      character = { ...current.value, ...characterData, id: characterId }
    } else {
      character = await apiService.createCharacter(characterData)
      characterId = character?.id ?? null
    }

    if (avatarFile && characterId) {
      const response = await apiService.uploadAvatar(characterId, avatarFile)
      character.avatarUrl = response.url
      panel.clearAvatarFile()
    }

    // 非 build 形态的提示词走独立接口，必须等角色拿到 id 才能写。
    // 失败不阻断角色保存（主体已落库），只提示——否则会出现「角色没存上」的误导。
    const formPromptFailed = characterId
      ? await panel.flushFormPrompt(characterId)
      : false

    if (character) current.value = character

    if (formPromptFailed) {
      toast.error(t('characters.modal.savePromptFailed'))
    } else {
      toast.success(t('characters.modal.saveSuccess'))
    }

    // 刷新名录（新建后列表多一条；改名后标题同步），并把选中项对齐到刚保存的角色
    await Promise.all([loadGroups(), loadCharacters(currentGroupId.value || undefined)])
    if (characterId) {
      isNew.value = false
      const savedId = String(characterId)
      selectedId.value = savedId
      try {
        const fresh = await apiService.fetchCharacter(characterId)
        // 与 selectCharacter 同口径：回读期间用户可能已切走，不回填非当前选中项。
        if (fresh && selectedId.value === savedId) current.value = fresh
      } catch (error: any) {
        console.error('回读助手详情失败:', error)
      }
    }
  } catch (error: any) {
    console.error('角色保存失败:', error)
    toast.error(t('characters.modal.saveFailed'))
  } finally {
    saving.value = false
  }
}

/** 删除当前选中的助手（通用助手在面板里不出现删除按钮，天然挡住内置角色） */
const handleRemoveCurrent = async (): Promise<void> => {
  const character = current.value
  if (!character?.id) return
  try {
    const result = await confirm(
      t('characters.page.deleteCharacterTitle'),
      t('characters.page.deleteCharacterConfirm', { name: character.title })
    )
    if (!result) return
    await apiService.deleteCharacter(character.id)
    toast.success(t('characters.page.characterDeleteSuccess'))
    if (String(character.id) === selectedId.value) {
      selectedId.value = null
      current.value = {}
      isNew.value = false
    }
    await loadCharacters(currentGroupId.value || undefined)
  } catch (error: any) {
    toast.error(t('characters.page.deleteFailed'))
    console.error('删除助手失败:', error)
  }
}

const startNewChat = (character: any): void => {
  if (!character?.id) return
  setSelectedCharacter(character.id)
  router.push({ name: 'Chat', params: { sessionId: 'new-session' } })
}

// ========== 分组 ==========
const selectGroup = async (groupId: string | null): Promise<void> => {
  if (String(currentGroupId.value) === String(groupId)) return
  if (!(await confirmDiscardIfDirty())) return
  currentGroupId.value = groupId
  loadCharacters(groupId || undefined)
}

const handleRenameGroup = async (group: CharacterGroup): Promise<void> => {
  try {
    const { value } = await ElMessageBox.prompt(t('characters.page.renameGroupPlaceholder'), t('characters.page.renameGroupTitle'), {
      inputValue: group.name,
      inputPattern: /\S+/,
      inputErrorMessage: t('characters.page.groupNameEmpty'),
      confirmButtonText: t('common.ok'),
      cancelButtonText: t('common.cancel')
    })
    await apiService.updateCharacterGroup(group.id, { name: value })
    await loadGroups()
    toast.success(t('characters.page.renameSuccess'))
  } catch (e) {
    // 取消操作
  }
}

const handleDeleteGroup = async (group: CharacterGroup): Promise<void> => {
  try {
    const result = await confirm(t('characters.page.deleteGroupTitle'), t('characters.page.deleteGroupConfirm', { name: group.name }))
    if (result) {
      await apiService.deleteCharacterGroup(group.id)
      if (currentGroupId.value === group.id) {
        currentGroupId.value = null
      }
      await loadGroups()
      await loadCharacters(currentGroupId.value || undefined)
      const selected = selectedId.value
      if (selected && String(current.value?.groupId) === String(group.id)) {
        const fresh = await apiService.fetchCharacter(selected)
        if (selectedId.value === selected) current.value = fresh
      }
      toast.success(t('characters.page.groupDeleteSuccess'))
    }
  } catch (error: any) {
    console.error('删除分组失败:', error)
    toast.error(error.message || t('characters.page.groupDeleteFailed'))
  }
}

const showCreateGroupDialog = async (): Promise<void> => {
  try {
    const { value } = await ElMessageBox.prompt(t('characters.page.createGroupPlaceholder'), t('characters.page.createGroupTitle'), {
      inputPattern: /\S+/,
      inputErrorMessage: t('characters.page.groupNameEmpty'),
      confirmButtonText: t('common.ok'),
      cancelButtonText: t('common.cancel')
    })
    await apiService.createCharacterGroup({ name: value })
    await loadGroups()
    toast.success(t('characters.page.groupCreateSuccess'))
  } catch (e) {
    // 取消操作
  }
}

// ========== 其它入口 ==========
// 使用说明：本系统内 ReDialog 弹层展示自编说明，不再跳转外链文档
const docsVisible = ref(false)
const openDocs = (): void => {
  docsVisible.value = true
}

const handleImported = async (): Promise<void> => {
  await loadCharacters(currentGroupId.value || undefined)
}

const openMarket = (): void => {
  router.push({ name: 'Plugins', params: { tab: 'characters' } })
}

// ========== 生命周期 ==========
onMounted(async (): Promise<void> => {
  window.addEventListener('beforeunload', handleBeforeUnload)
  window.addEventListener('keydown', handleSaveShortcut)
  const initialRevision = selectionRevision
  await loadGroups()
  await loadCharacters()
  // 默认选中第一个助手，工作台一进来就有内容（避免空编辑区）
  if (selectionRevision === initialRevision && !selectedId.value && !isNew.value && characters.value.length > 0) {
    await selectCharacter(characters.value[0])
  }
})

onBeforeUnmount((): void => {
  window.removeEventListener('beforeunload', handleBeforeUnload)
  window.removeEventListener('keydown', handleSaveShortcut)
})
</script>

<style scoped>
/* 工作台宿主：左栏名录 + 编辑面板；令牌来自 workbench.css 的 --ax-* 桥 */
.cwb-host {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 268px minmax(0, 1fr);
  /* 栏间距定版 4px（2026-11-21）：名录 / 编辑 / 能力清单三栏统一窄缝 */
  gap: 4px;
  padding: 0 14px 14px;
}

.cwb-host__roster {
  min-height: 0;
  border: 1px solid var(--ax-line);
  border-radius: var(--ax-r-lg);
  background: var(--ax-surface);
  box-shadow: var(--ax-sh-sm);
  overflow: hidden;
}

.cwb-host__editor {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.cwb-host__editor > * {
  flex: 1;
  min-height: 0;
}

/* 空态：未选择任何助手 */
.cwb-host__empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border: 1px dashed var(--ax-line);
  border-radius: var(--ax-r-lg);
  color: var(--ax-text-3);
}

.cwb-host__empty-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--ax-text-2);
}

.cwb-host__empty-desc {
  font-size: 12px;
}

/* 编辑区加载骨架：与真实表单同盒形（头/字段行/大框），令牌填充色，reduced-motion 静止 */
.cwb-editor-skeleton {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 20px;
  border: 1px solid var(--ax-line);
  border-radius: var(--ax-r-lg);
  background: var(--ax-surface);
}

.cwb-editor-skeleton__head {
  display: flex;
  align-items: center;
  gap: 12px;
}

.cwb-editor-skeleton__avatar {
  flex: none;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: var(--el-fill-color);
}

.cwb-editor-skeleton__line {
  display: block;
  height: 14px;
  border-radius: var(--radius-sm, 6px);
  background: var(--el-fill-color);
}

.cwb-editor-skeleton__line--title {
  width: 180px;
  max-width: 45%;
}

.cwb-editor-skeleton__line--short {
  width: 120px;
  max-width: 30%;
}

.cwb-editor-skeleton__box {
  display: block;
  flex: 1;
  min-height: 180px;
  border-radius: var(--ax-r-lg);
  background: var(--el-fill-color);
}

@media (prefers-reduced-motion: reduce) {
  .cwb-editor-skeleton__avatar,
  .cwb-editor-skeleton__line,
  .cwb-editor-skeleton__box {
    animation: none;
  }
}

/* 使用说明弹层 Teleport 到 body，直接使用全局 koi 令牌。 */
.cwb-docs {
  display: flex;
  flex-direction: column;
  gap: 10px;
  font-size: 13px;
  line-height: 1.7;
  color: var(--text-secondary);
}

.cwb-docs__intro {
  margin: 0;
}

.cwb-docs__sec {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--text-tertiary);
}

.cwb-docs__steps {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.cwb-docs__tip {
  margin: 0;
  font-size: 12px;
  color: var(--text-tertiary);
}

@media (max-width: 1100px) {
  .cwb-host__editor {
    overflow-y: auto;
  }
  .cwb-host__editor > * {
    flex: none;
    height: auto;
  }
}

/* 窄屏按内容纵向滚动，避免名录和能力清单挤掉编辑表单。 */
@media (max-width: 900px) {
  .cwb-host {
    display: flex;
    flex-direction: column;
    overflow-y: auto;
  }
  .cwb-host__roster {
    flex: none;
    height: 240px;
    max-height: 30vh;
  }
  .cwb-host__editor {
    flex: none;
    overflow: visible;
  }
}
</style>
