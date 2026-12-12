<!--
  ReProgressDialog 示例（floating 形态示例由 catalog 覆盖props 提供任务；此处为 dialog 形态示例）
  这里演示 layout="floating"：右下角多任务浮层（可最小化、拖拽、终端流水）
-->
<template>
  <ReProgressDialog
    layout="floating"
    :tasks="tasks"
    :auto-collapse="false"
  />
</template>

<script setup lang="ts">
import ReProgressDialog from '@repo/ui/re-progress-dialog';
import { ref } from 'vue';

/** 从组件推导单个 prop 的类型；prop 不在组件上时退化为 any */
type PropOf<T, K extends string> = T extends new (...args: any) => any
  ? K extends keyof InstanceType<T>['$props'] ? InstanceType<T>['$props'][K] : any
  : any;

const tasks = ref<PropOf<typeof ReProgressDialog, 'tasks'>>([{ taskId: '示例', title: '本地演示任务', operation: 'install', phase: 'running', currentStep: '安装依赖', progress: 64, logs: ['准备完成', '正在安装依赖'], finished: false, success: false, message: '' }]);
</script>
