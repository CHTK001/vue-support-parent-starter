<template>
  <!--
    Agent 配置面板 —— 「系统设置 → Agent 配置」。

    复用边界：只渲染 agent 一个全局设置分组（后端 AgentGlobalSettingProvider
    经 /v2/settings 统一读写 sys_ai_global_setting），由 DefaultModelSettings 的
    通用渲染器出表单，不另造一套表单。

    global-save：Agent 唯一名称是**全局层**配置（后端按它经 AgentRegistry
    解析运行时 Agent），保存必须落全局默认层（管理员）；普通账号写自己的
    覆盖层也不会被解析链路读到（且 agent 分组本身仅管理员可读写）。
  -->
  <div class="agent-settings-panel">
    <DefaultModelSettings :groups="['agent']" :global-save="true" />
  </div>
</template>

<script setup lang="ts">
import DefaultModelSettings from "./DefaultModelSettings.vue";
</script>

<style scoped>
.agent-settings-panel {
  display: flex;
  flex-direction: column;
  gap: 4px;
  height: 100%;
  min-height: 0;
  padding: 4px;
}
</style>
