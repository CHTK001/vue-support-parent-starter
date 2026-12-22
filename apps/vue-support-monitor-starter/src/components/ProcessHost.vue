<script setup lang="ts">
/**
 * 全局过程任务浮层宿主
 *
 * <p>独立于具体布局 / 页面，Teleport 到 body，只渲染「一个」
 * {@code ReProgressDialog(layout="floating")} 堆叠容器：</p>
 * <ul>
 *   <li>任务来自 {@code @repo/utils} 的 processCenter——发布管理、软件安装、备份中心、
 *       数据库复制等页面都往同一份任务表里发布，宿主只管渲染</li>
 *   <li>页面上的业务动作（取消复制 / 重试 / 查看目标）由发布方用
 *       {@code setProcessTaskActions} 注册，这里按当前任务渲染</li>
 *   <li>挂载登记到中心：页面据此判断要不要回退到自己的浮层
 *       （宿主未装配的应用仍能显示进度）</li>
 * </ul>
 *
 * @author CH
 * @since 4.0.0.42
 */
import { onMounted, onUnmounted } from "vue";
import ReButton from "@repo/ui/re-button";
import ReProgressDialog from "@repo/ui/re-progress-dialog";
import {
  dismissProcessTask,
  getProcessTasks,
  markProcessHostMounted,
  type ProcessTaskAction,
} from "@repo/utils";

const tasks = getProcessTasks();

onMounted(() => markProcessHostMounted(true));
onUnmounted(() => markProcessHostMounted(false));

/** 当前任务的业务动作（发布方注册，缺省为空） */
function actionsOf(task: unknown): ProcessTaskAction[] {
  return (task as { actions?: ProcessTaskAction[] } | undefined)?.actions ?? [];
}

/** 执行一个动作；异常交给动作自己提示，宿主不吞业务错误 */
function runAction(action: ProcessTaskAction): void {
  void action.run?.();
}

/** Floating 布局关闭事件允许缺省 taskId；只有带任务标识时才登记关闭。 */
function handleProcessClose(taskId?: string): void {
  if (taskId) dismissProcessTask(taskId);
}
</script>

<template>
  <Teleport to="body">
    <ReProgressDialog
      v-if="tasks.length"
      layout="floating"
      :tasks="tasks"
      @close="handleProcessClose"
    >
      <template #actions="{ task }">
        <ReButton
          v-for="action in actionsOf(task)"
          :key="action.key"
          layout="el"
          size="small"
          :type="action.tone === 'primary' ? 'primary' : action.tone === 'danger' ? 'danger' : 'default'"
          :disabled="action.disabled ? action.disabled() : false"
          :data-action="`process-task-${action.key}`"
          @click="runAction(action)"
        >
          {{ action.label }}
        </ReButton>
      </template>
    </ReProgressDialog>
  </Teleport>
</template>
