<template>
  <div class="chat-input-toolbar" role="group" :aria-label="t('chat.welcome.contextSummary')">
    <!-- 工作目录按钮 -->
    <ReButton ref="workspaceButtonRef" class="workspace-btn" :aria-expanded="workspacePopoverVisible"
      :title="config?.workspacePath || displayWorkspacePath" @click.stop="openWorkspaceDialog" text>
      <el-icon size="18">
        <FolderOpen24Regular />
      </el-icon>
      <span class="workspace-btn__label text-xs font-medium">
        {{ t('chat.toolbar.workspace', { path: displayWorkspacePath }) }}
      </span>
      <el-icon size="16" class="ml-0.5">
        <ChevronUpDown16Regular />
      </el-icon>
    </ReButton>

    <!-- 分组选择按钮 -->
    <ReButton ref="groupButtonRef" class="workspace-btn" :aria-expanded="groupSelectorVisible" @click.stop="openGroupSelector" text>
      <span class="text-xs font-medium">
        {{ t('chat.toolbar.group', { name: selectedGroupName }) }}
      </span>
      <el-icon size="16" class="ml-0.5">
        <ChevronUpDown16Regular />
      </el-icon>
    </ReButton>

    <!-- 外部自定义按钮 -->
    <slot name="actions" />

    <div class="flex-1"></div>
  </div>

  <!-- 工作目录选择弹窗 -->
  <WorkspaceSelectorPopover v-model:visible="workspacePopoverVisible" :anchor-el="workspaceButtonRef?.$el"
    :current-workspace-path="config?.workspacePath || null" :public-path="publicPath" @select="handleWorkspaceSelect" />

  <!-- 分组选择弹窗 -->
  <CustomPopover :show="groupSelectorVisible" @update:show="groupSelectorVisible = $event" :width="280"
    :anchor-el="groupButtonRef?.$el" :max-height="400">
    <div class="flex flex-col gap-0.5">
      <button v-for="g in groupSelectorOptions" :key="g.value" type="button" :aria-pressed="selectedGroupId === g.value"
        class="group-option flex items-center gap-1.25 px-2 py-1 rounded-(--size-dialog-rounded-radius) cursor-pointer transition-all duration-150"
        :class="selectedGroupId === g.value
          ? 'bg-(--color-sidebar-bg-active) hover:bg-(--color-sidebar-bg-active)'
          : 'hover:bg-(--color-sidebar-bg-hover)'"
        @click="selectGroup(g.value)">
        <el-icon size="18" class="shrink-0 text-(--color-text-gray) dark:text-(--color-text-disabled)">
          <Folder20Regular />
        </el-icon>
        <span class="flex-1 text-sm font-medium text-(--color-text)">{{ g.label }}</span>
        <el-icon v-if="selectedGroupId === g.value" size="14" class="shrink-0 text-(--el-color-primary)">
          <Checkmark16Filled />
        </el-icon>
      </button>
    </div>
  </CustomPopover>

</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { FolderOpen24Regular, ChevronUpDown16Regular, Folder20Regular, Checkmark16Filled } from '@vicons/fluent'
import WorkspaceSelectorPopover from './WorkspaceSelectorPopover.vue'
import CustomPopover from '../../ui/CustomPopover.vue'
import { useSessionGroupStore, UNGROUPED_ID } from '@/stores/sessionGroup'
import { useWorkspaceStore } from '@/stores/workspace'
import ReButton from '@repo/ui/re-button'

const { t } = useI18n()

const props = defineProps({
  config: { type: Object, default: () => ({}) },
})

const emit = defineEmits<{
  (e: 'config-change', payload: any): void
}>()

const sessionGroupStore = useSessionGroupStore()
const workspaceStore = useWorkspaceStore()

// 工作目录设置相关
const workspaceButtonRef = ref<any>(null)
const workspacePopoverVisible = ref(false)

// 分组选择相关
const groupSelectorVisible = ref(false)
const groupButtonRef = ref<any>(null)

// 初始化时加载分组列表
sessionGroupStore.loadGroups()

// 获取基础目录，计算公共目录路径
onMounted(() => {
  workspaceStore.ensureBaseDir()
})

const publicPath = computed(() => workspaceStore.getPublicPath())

const displayWorkspacePath = computed(() => {
  const fullPath = props.config?.workspacePath
  if (!fullPath) return t('chat.toolbar.autoCreate')
  if (publicPath.value && fullPath === publicPath.value) return t('chat.toolbar.publicDir')
  const normalized = fullPath.replace(/\\/g, '/')
  const segments = normalized.split('/').filter(Boolean)
  return segments[segments.length - 1] || fullPath
})

const groupSelectorOptions = computed(() => {
  const options = sessionGroupStore.sortedGroups.map(g => ({
    label: g.name,
    value: g.id
  }))
  options.unshift({
    label: t('chat.toolbar.taskList'),
    value: UNGROUPED_ID
  })
  return options
})

const selectedGroupName = computed(() => {
  const groupId = props.config?.groupId
  if (groupId === UNGROUPED_ID || groupId === undefined || groupId === null) {
    return t('chat.toolbar.taskList')
  }
  const group = sessionGroupStore.sortedGroups.find(g => g.id === groupId)
  return group?.name || t('chat.toolbar.taskList')
})

const selectedGroupId = computed(() => {
  return props.config?.groupId || UNGROUPED_ID
})

const openGroupSelector = () => {
  groupSelectorVisible.value = !groupSelectorVisible.value
}

const selectGroup = (groupId: string) => {
  const groupIdToSet = groupId === UNGROUPED_ID ? null : groupId
  emit('config-change', { groupId: groupIdToSet })
  groupSelectorVisible.value = false
}

const openWorkspaceDialog = () => {
  workspacePopoverVisible.value = !workspacePopoverVisible.value
}

const handleWorkspaceSelect = (workspacePath: string | null) => {
  // 判断选择类型并记录
  let mode: 'auto' | 'public' | 'custom'
  if (workspacePath === null) {
    mode = 'auto'
  } else if (publicPath.value && workspacePath === publicPath.value) {
    mode = 'public'
  } else {
    mode = 'custom'
  }
  workspaceStore.setLastChoice(mode, workspacePath)

  if (workspacePath) {
    workspaceStore.addRecent(workspacePath)
  }
  emit('config-change', { workspacePath })
}
</script>

<style scoped>
.chat-input-toolbar {
  display: flex;
  width: 100%;
  min-width: 0;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.375rem;
}

.workspace-btn {
  min-width: 0;
  max-width: 100%;
  color: var(--text-secondary);
  cursor: pointer;
  font-size: 14px;
  min-height: 32px;
  height: auto;
  padding: 0 8px;
  display: flex;
  align-items: center;
  transition: color 0.16s var(--ease-out), background-color 0.16s var(--ease-out);
  border-radius: var(--radius-md);
}

.workspace-btn:hover {
  color: var(--text-primary);
  background: var(--bg-hover);
}

.workspace-btn__label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.group-option {
  width: 100%;
  min-height: 36px;
  border: 0;
  background: transparent;
  text-align: left;
  font: inherit;
}

.workspace-btn:focus-visible,
.group-option:focus-visible {
  outline: 2px solid var(--brand-500);
  outline-offset: 2px;
}

@media (pointer: coarse) {
  .workspace-btn,
  .group-option {
    min-height: 44px;
  }
}
</style>
