<script setup lang="ts">
/**
 * ReFlowGraph 布局切换壳：星轨 / 蓝图 两种布局（设计探索方案 02 / 04 的真实复刻）。
 *
 * 两个布局消费同一份 StageModel（真实服务 / 管线 DSL / Sink / 订阅），只改变空间构成与动效，
 * 节点点击统一抛出 node-click(item)，各布局自带的「添加节点」入口统一抛出 add(stage)。
 */
import { computed } from "vue";
import DlLayoutOrbit from "./DlLayoutOrbit.vue";
import DlLayoutBlueprint from "./DlLayoutBlueprint.vue";
import type { StageItem, StageLayout, StageModel, StageNodeStates } from "../../utils/flowStage";

const props = withDefaults(
  defineProps<{
    model: StageModel;
    layout?: StageLayout;
    /** 实时进度状态：节点 id → passed / active / failed / warn（缺省为空闲） */
    states?: StageNodeStates;
    pickedId?: string | null;
  }>(),
  { layout: "orbit", states: () => ({}), pickedId: null },
);
const emit = defineEmits<{ (e: "node-click", item: StageItem): void; (e: "add", stage?: string): void }>();

const COMPONENTS = {
  orbit: DlLayoutOrbit,
  blueprint: DlLayoutBlueprint,
} as const;

const current = computed(() => COMPONENTS[props.layout] ?? DlLayoutOrbit);
</script>

<template>
  <div class="dl-reflow-layout" :class="`is-${layout}`" :data-layout="layout">
    <component
      :is="current"
      :model="model"
      :states="states"
      :picked-id="pickedId"
      @node-click="(item: StageItem) => emit('node-click', item)"
      @add="(stage?: string) => emit('add', stage)"
    />
  </div>
</template>

<style scoped>
.dl-reflow-layout { position: absolute; inset: 0; overflow: hidden; border-radius: var(--radius-xl); }
</style>
