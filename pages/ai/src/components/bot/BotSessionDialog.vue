<template>
  <ReDialog
    v-model="dialogVisible"
    :title="sessionTitle"
    width="80%"
    :style="{ maxWidth: '1200px' }"
    top="12.5vh"
    :close-on-click-modal="false"
    append-to-body
    class="bot-session-dialog"
  >
    <div style="height: 65vh; overflow-y: auto;">
      <!-- 加载状态 -->
      <div v-if="loading" class="flex justify-center items-center py-12">
        <el-icon class="is-loading" :size="32">
          <Loading />
        </el-icon>
        <span class="ml-2 text-gray-500 dark:text-gray-400">{{ t('bot.sessionDialog.loading') }}</span>
      </div>

      <!-- 消息列表 -->
      <div v-else-if="messages.length > 0" class="message-list">
        <template v-for="(turn, index) in visibleTurns" :key="turn.user.id">
          <TurnItem
            :turn="turn"
            :session-id="props.session?.id"
            :character-name="props.session?.character?.title"
            :character-avatar="props.session?.character?.avatarUrl"
            :is-last="index === visibleTurns.length - 1"
            :allow-generate="false"
            @delete="(m: Message) => void handleDeleteMessage(m)"
            @edit="(m: Message) => void handleEditMessage(m)"
            @copy="(m: Message) => void handleCopyMessage(m)"
          />
          <div v-if="editingId && (turn.user.id === editingId || turn.assistants.some((a: Message) => a.id === editingId))"
            class="message-edit">
            <el-input v-model="editText" type="textarea" :rows="5" :placeholder="t('bot.sessionDialog.editPlaceholder')"
              :disabled="editSaving" />
            <div class="message-edit__actions">
              <ReButton size="small" :disabled="editSaving" @click="cancelEdit">{{ t('common.cancel') }}</ReButton>
              <ReButton size="small" type="primary" :loading="editSaving" @click="saveEdit">{{ t('common.ok') }}</ReButton>
            </div>
          </div>
        </template>
      </div>

      <!-- 空状态 -->
      <div v-else class="text-center py-12">
        <el-icon size="48" class="text-gray-300 dark:text-gray-600 mb-3">
          <ChatDotRound />
        </el-icon>
        <p class="text-lg text-gray-500 dark:text-gray-400">{{ t('bot.sessionDialog.empty') }}</p>
      </div>
    </div>
  </ReDialog>
</template>

<script setup lang="ts">
import { message } from "@repo/core";
import { ref, computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Loading, ChatDotRound } from '@element-plus/icons-vue'
import { apiService } from '@/services/ApiService'
import TurnItem from '../chat/TurnItem.vue'
import type { Session } from '@/types/session'
// Message 与 TurnItem 的 emit 签名同源：TurnItem 从 messageUtils 导出该类型，
// 若此处从 @/types/message 导入另一份定义，emit 回调会因结构不同而不兼容
import type { Message } from '@/utils/messageUtils'
import ReDialog from '@repo/ui/re-dialog'
import ReButton from '@repo/ui/re-button'

const props = defineProps<{
  modelValue: boolean
  session: Session | null
}>()

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

const { t } = useI18n()

const dialogVisible = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value)
})

const sessionTitle = computed(() => {
  return props.session?.title || t('bot.sessionDialog.title')
})

const loading = ref(false)
const messages = ref<Message[]>([])
const editingId = ref<string | null>(null)
const editText = ref('')
const editSaving = ref(false)

// 将扁平消息列表按 user 消息分组为轮次
const turns = computed(() => {
  const map: Record<string, { user: any; assistants: any[] }> = {}
  const order: string[] = []
  for (const msg of messages.value) {
    if (msg.role === 'user') {
      map[msg.id] = { user: msg, assistants: [] }
      order.push(msg.id)
    } else if (msg.role === 'assistant' && msg.parentId) {
      if (!map[msg.parentId]) {
        map[msg.parentId] = { user: null, assistants: [] }
        order.push(msg.parentId)
      }
      map[msg.parentId].assistants.push(msg)
    }
  }
  return order.map((id) => map[id])
})

// 过滤：只保留有 user 消息的组
const visibleTurns = computed(() => turns.value.filter((t) => t.user))

// 监听对话框打开,加载消息
watch(dialogVisible, async (visible) => {
  if (visible && props.session) {
    await loadMessages()
  }
})

// 加载消息列表
const loadMessages = async () => {
  if (!props.session) return
  
  loading.value = true
  try {
    const response = await apiService.fetchSessionMessages(props.session.id)
    messages.value = response.items || []
  } catch (error) {
    console.error('加载消息失败:', error)
    message.error(t('bot.sessionDialog.loadFailed'))
  } finally {
    loading.value = false
  }
}

// 删除消息
const handleDeleteMessage = async (message: Message) => {
  try {
    await ElMessageBox.confirm(
      message.role === 'user'
        ? t('bot.sessionDialog.deleteUserMsg')
        : t('bot.sessionDialog.deleteAssistantMsg'),
      t('bot.sessionDialog.deleteTitle'),
      {
        confirmButtonText: t('common.ok'),
        cancelButtonText: t('common.cancel'),
        type: 'warning'
      }
    )
    
    await apiService.deleteMessage(message.id)
    
    // 如果是用户消息,同时删除对应的助手消息
    if (message.role === 'user') {
      const assistantMessage = messages.value.find(msg => msg.parentId === message.id)
      if (assistantMessage) {
        messages.value = messages.value.filter(msg => msg.id !== assistantMessage.id)
      }
    }
    
    // 从列表中移除
    messages.value = messages.value.filter(msg => msg.id !== message.id)
    
    ElMessage.success(t('bot.sessionDialog.deleteSuccess'))
  } catch (error) {
    if (error !== 'cancel') {
      console.error('删除消息失败:', error)
      ElMessage.error(t('bot.sessionDialog.deleteFailed'))
    }
  }
}

// 编辑消息（原地改字）：后端 PUT /v2/sessions/messages/{id} 只更新 content
const handleEditMessage = (message: Message) => {
  editingId.value = message.id
  editText.value = message.contents?.[0]?.content ?? ''
}

const cancelEdit = () => {
  editingId.value = null
  editText.value = ''
}

const saveEdit = async () => {
  if (!editingId.value || editSaving.value) return
  const text = editText.value.trim()
  if (!text) {
    ElMessage.warning(t('bot.sessionDialog.editEmpty'))
    return
  }
  const target = messages.value.find((m) => m.id === editingId.value)
  if (!target) return
  editSaving.value = true
  try {
    await apiService.updateMessage(target.id, { content: text })
    const first = target.contents?.[0]
    if (first) first.content = text
    else target.contents = [{ id: target.id, content: text } as Message['contents'][number]]
    editingId.value = null
    editText.value = ''
    ElMessage.success(t('bot.sessionDialog.editSuccess'))
  } catch (error) {
    console.error('编辑消息失败:', error)
    ElMessage.error(t('bot.sessionDialog.editFailed'))
  } finally {
    editSaving.value = false
  }
}

// 复制消息
const handleCopyMessage = (message: Message) => {
  // TurnItem 组件内部已经处理了复制逻辑
  // 这里可以添加额外的处理
}
</script>

<style scoped>
.message-list {
  padding: 20px;
  max-width: 900px;
  margin: 0 auto;
}

.message-edit {
  margin: 8px 0 16px;
  padding: 12px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-elevated);
}

.message-edit__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 8px;
}
</style>
