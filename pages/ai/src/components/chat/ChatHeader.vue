<!-- subcomponents/ChatHeader.vue -->
<template>
    <div class="flex items-center justify-between gap-4 px-3 h-13">
        <!-- 左侧：侧边栏切换按钮 -->
        <div class="flex items-center justify-start">
            <div v-if="sidebarVisible !== undefined"
                class="cursor-pointer p-1 rounded-lg text-gray-600 dark:text-gray-400 transition-all duration-200 hover:bg-gray-100 dark:hover:bg-[#2a2c30] hover:text-gray-900 dark:hover:text-[#e8e9ed] active:translate-x-0"
                @click="$emit('toggle-sidebar')" :title="sidebarVisible ? t('common.sidebar.collapse') : t('common.sidebar.expand')">
                <LeftBarIcon class="w-5 h-5" />
            </div>
        </div>

        <!-- 中间：标题区域（可选） -->
        <div v-if="title" class="flex items-center flex-1 min-w-0">
            <h2 class="text-base font-semibold text-gray-800 dark:text-gray-100 m-0 truncate">{{ title }}</h2>
        </div>

        <!-- 右侧：当前用户 TPS & Token 面板 + 更多操作 -->
        <div class="flex items-center justify-end min-w-10 gap-2">
            <div v-if="sessionId"
                class="cursor-pointer p-1 rounded-lg text-gray-600 dark:text-gray-400 transition-all duration-200 hover:bg-gray-100 dark:hover:bg-[#2a2c30] hover:text-gray-900 dark:hover:text-[#e8e9ed] flex items-center justify-center"
                @click="$emit('toggle-workspace')" :title="workspaceVisible ? t('chat.header.closeWorkspace') : t('chat.header.openWorkspace')">
                <el-icon class="w-5 h-5">
                    <FolderOpened />
                </el-icon>
            </div>

            <!-- 记忆管理按钮 -->
            <div v-if="showMemoButton"
                class="cursor-pointer p-1 rounded-lg text-gray-600 dark:text-gray-400 transition-all duration-200 hover:bg-gray-100 dark:hover:bg-[#2a2c30] hover:text-gray-900 dark:hover:text-[#e8e9ed] flex items-center justify-center"
                @click="$emit('toggle-memo')" :title="t('chat.panel.memoryManagement')">
                <el-icon class="w-5 h-5">
                    <Reading />
                </el-icon>
            </div>

            <ReDropdown v-if="hasMoreOptions" trigger="hover" @command="handleSelect"
                popper-class="chat-header-dropdown">
                <div class="cursor-pointer p-1 rounded-lg text-gray-600 dark:text-gray-400 transition-all duration-200 hover:bg-gray-100 dark:hover:bg-[#2a2c30] hover:text-gray-900 dark:hover:text-[#e8e9ed] active:rotate-0 flex items-center justify-center"
                    text :title="t('chat.header.moreActions')">
                    <MoreVertOutlined class="w-5 h-5" />
                </div>
                <template #dropdown>
                    <ReDropdownMenu>
                        <ReDropdownItem command="clear">
                            <span class="flex items-center gap-2">
                                <DeleteTwotone class="w-4 h-4" />
                                <span>{{ t('chat.header.clearRecords') }}</span>
                            </span>
                        </ReDropdownItem>
                        <ReDropdownItem command="export">
                            <span class="flex items-center gap-2">
                                <FileDownloadOutlined class="w-4 h-4" />
                                <span>{{ t('chat.header.exportRecords') }}</span>
                            </span>
                        </ReDropdownItem>
                        <ReDropdownItem command="import">
                            <span class="flex items-center gap-2">
                                <FileUploadOutlined class="w-4 h-4" />
                                <span>{{ t('chat.header.importRecords') }}</span>
                            </span>
                        </ReDropdownItem>
                    </ReDropdownMenu>
                </template>
            </ReDropdown>
        </div>
    </div>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
const { t } = useI18n()

import {
    FormatListBulletedSharp,
    MoreVertOutlined,
    DeleteTwotone,
    FileDownloadOutlined,
    FileUploadOutlined
} from "@vicons/material";

// Element Plus 组件导入
import {
    ElDropdown,
    ElDropdownMenu,
    ElDropdownItem
} from 'element-plus';

// Element Plus 图标导入
import { Reading, FolderOpened } from '@element-plus/icons-vue';

import LeftBarIcon from '../icons/LeftBarIcon.vue';
import { ReDropdown, ReDropdownMenu, ReDropdownItem } from '@repo/ui/re-kit'

// Props - 类型化
const props = defineProps<{
    sidebarVisible?: boolean;
    hasMoreOptions?: boolean;
    showMemoButton?: boolean;
    title?: string;
    sessionId?: string;
    workspaceVisible?: boolean; // 新增：工作目录可见性状态
}>();

// Emits - 类型化
const emit = defineEmits<{
    'toggle-sidebar': []
    'toggle-memo': []
    'toggle-workspace': [] // 新增：切换工作目录
    'select-more-option': [command: string]
}>();

// 判断是否为 Electron 环境
const isElectron = typeof window !== 'undefined' && !!window.electronAPI;

const handleSelect = (command: string): void => {
    emit('select-more-option', command);
};
</script>