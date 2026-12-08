<template>
  <div v-if="visible" class="session-todo-list">
    <div class="session-todo-list__head">
      <h3 class="session-todo-list__title">{{ t('chat.workspace.todoList') }}</h3>
    </div>

    <AgentPlanStepper :items="todoItems" :title="t('chat.workspace.todoList')" />
  </div>
</template>

<script setup lang="ts">
/**
 * 会话待办（Agent 计划步骤）。
 *
 * <p>步骤以「纵向计划卡」展示：等待 / 进行中 / 已完成三态，左侧进度轨与底部状态条
 * 全部由真实条目推导，不估算耗时、不伪造进度。</p>
 *
 * <p>全部完成后保留 8 秒展示完成态再收起：旧实现是「一完成立即消失」，用户看不到
 * 计划收尾；这里给一个可感知的结束反馈，之后仍不长期占用侧栏高度。</p>
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { apiService } from '@/services/ApiService'
import AgentPlanStepper from './AgentPlanStepper.vue'

const { t } = useI18n()

interface TodoItem {
  content: string
  status: string
}

const props = defineProps<{
  sessionId: string | null
}>()

/** 全部完成后继续展示完成态的时长 */
const DONE_HOLD_MS = 8000

const todoItems = ref<TodoItem[]>([])
const visible = ref(false)
let doneTimer: ReturnType<typeof setTimeout> | null = null

const allDone = computed(
  () => todoItems.value.length > 0 && todoItems.value.every((item) => item.status === 'completed'),
)

function clearDoneTimer() {
  if (doneTimer) {
    clearTimeout(doneTimer)
    doneTimer = null
  }
}

/**
 * 依据条目状态决定显隐。
 *
 * <p>未全部完成 → 立即显示；全部完成 → 保留一段时间后收起；没有条目 → 隐藏。</p>
 */
function syncVisibility() {
  if (!todoItems.value.length) {
    clearDoneTimer()
    visible.value = false
    return
  }
  if (!allDone.value) {
    clearDoneTimer()
    visible.value = true
    return
  }
  // 从未显示过的「已完成」不补弹：那是历史计划，不该突然冒出
  if (!visible.value) return
  clearDoneTimer()
  doneTimer = setTimeout(() => {
    visible.value = false
    doneTimer = null
  }, DONE_HOLD_MS)
}

async function loadTodo() {
  clearDoneTimer()
  if (!props.sessionId) {
    todoItems.value = []
    visible.value = false
    return
  }
  try {
    const res = await apiService.getSessionTodo(props.sessionId)
    todoItems.value = res.items || []
  } catch {
    todoItems.value = []
  }
  syncVisibility()
}

let unsubscribeTodoUpdated: (() => void) | null = null

watch(
  () => props.sessionId,
  () => {
    todoItems.value = []
    visible.value = false
    void loadTodo()
  },
  { immediate: true },
)

onMounted(() => {
  unsubscribeTodoUpdated = apiService.onSessionEvent('todo_updated', (event) => {
    if (event.sessionId === props.sessionId) {
      void loadTodo()
    }
  })
})

onUnmounted(() => {
  clearDoneTimer()
  if (unsubscribeTodoUpdated) {
    unsubscribeTodoUpdated()
    unsubscribeTodoUpdated = null
  }
})
</script>

<style scoped>
.session-todo-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 8px 12px;
}

.session-todo-list__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 4px;
}

.session-todo-list__title {
  margin: 0;
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0.01em;
  white-space: nowrap;
}
</style>
