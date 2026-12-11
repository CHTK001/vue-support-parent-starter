<!--
  采集器共享资源配置弹窗：运行参数、变量、函数、通知与数据湖投递配置。

  唯一入口在采集器管理页的顶部工具栏（「全局配置」下拉），不在任何一行里：
  这四样都是平台级配置，逐行挂入口会让人以为「这条采集器有自己的一套变量」。
  原先挂在操作列「设置」按钮与「更多」里的入口已收掉。

  为什么做成弹窗而不是独立菜单：这些是「配置」，不是「目的地」。用户是带着
  「这个采集器为什么跑不出东西」的问题来的，他要看的是这个采集器的运行，
  而不是先切到变量页再切回来。挂成一级菜单会让人以为它们和采集器平级。

  三个业务页签直接复用原视图（变量/函数/通知），不为弹窗另写一套表单：
  同一份数据、同一套校验，改一处两处生效。

  全局配置放首位：操作列定义是「谁能吃到」的公共配置，六个列表共用一份，
  不该藏在某个业务页签里。
-->
<script setup lang="ts">
import { ref, watch } from "vue";
import ReDialog from "@repo/ui/re-dialog";
import ReTab from "@repo/ui/re-tab";
import CollectActionConfig from "./CollectActionConfig.vue";
import CollectSettingsPanel from "./CollectSettingsPanel.vue";
import FunctionView from "../views/FunctionView.vue";
import NoticeView from "../views/NoticeView.vue";
import VariableView from "../views/VariableView.vue";

const props = defineProps<{
  modelValue: boolean;
  /** 初始页签：global | settings | variable | function | notice | delivery */
  panel?: string;
}>();

const emit = defineEmits<{
  (event: "update:modelValue", value: boolean): void;
  (event: "closed"): void;
}>();
const content = ref<HTMLElement | null>(null);

/** 使用 ElDialog 的真实 opened 生命周期，避免先前下拉菜单的关闭过程抢回初焦点。 */
function focusActivePanel(): void {
  if (!props.modelValue) return;
  content.value?.querySelector<HTMLButtonElement>('button[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
}

/** 跳到独立的数据湖页面（投递配置已从采集器配置中拆出）。 */
function openDatalake(): void {
  emit("update:modelValue", false);
  window.location.hash = "#/datalake/console";
}

const TABS = [
  { name: "global", label: "全局配置" },
  { name: "settings", label: "运行参数" },
  { name: "variable", label: "变量管理" },
  { name: "function", label: "函数库" },
  { name: "notice", label: "执行通知" },
  { name: "delivery", label: "投递与订阅" },
];

/** 外部只传合法页签名，脏值（老书签 / 手改 URL）一律回落到全局配置页 */
const KNOWN = TABS.map(item => item.name);

/**
 * 把外部传入的页签名收敛成合法值。
 *
 * @param panel 外部页签名，允许为 undefined 或历史遗留的脏值
 * @return 合法页签名；脏值统一回落到 global
 */
function resolvePanel(panel?: string): string {
  return KNOWN.includes(panel ?? "") ? (panel as string) : "global";
}

const tab = ref(resolvePanel(props.panel));
const panelLabel = (name: string): string => TABS.find(item => item.name === name)?.label || "";

/**
 * 页签必须跟随外部入口走，不能只在 setup 里求值一次。
 *
 * 本组件被 CollectorView 常驻挂载（模板上没有 v-if），setup 只执行一次。
 * 若初始化后就不再读 props.panel，后续 openConfig(panel) 与
 * /collect/xxx?panel=xxx 深链改了 panel 也不生效，四个入口会一起落回
 * 首次挂载时的 variable。
 *
 * 连带 modelValue 一起监听：只盯 panel 变化不够。用户手动切过页签后
 * panel 可能与上次入口同值而 watch 不触发，此时重新打开应当以本次入口
 * 为准，否则会出现「点函数库却落回上次手选的执行通知」。
 */
watch(
  () => [props.panel, props.modelValue] as const,
  ([panel, open]) => {
    if (open) {
      tab.value = resolvePanel(panel);
    }
  },
);
</script>

<template>
  <ReDialog
    class="collect-config-shell"
    :model-value="modelValue"
    width="1200px"
    top="10px"
    :title="`采集器配置 · ${panelLabel(tab)}`"
    footer-hidden
    @update:model-value="emit('update:modelValue', $event)"
    @opened="focusActivePanel"
    @closed="emit('closed')"
  >
    <div ref="content" class="collector-config">
      <ReTab v-model="tab" :tabs="TABS" variant="capsule" stretch>
        <template #global>
          <CollectActionConfig />
        </template>
        <template #settings>
          <CollectSettingsPanel />
        </template>
        <template #variable>
          <VariableView />
        </template>
        <template #function>
          <FunctionView />
        </template>
        <template #notice>
          <NoticeView />
        </template>
        <template #delivery>
          <div class="collector-config__delivery">
            <p>投递与订阅配置已独立为「数据湖」，在独立菜单中维护，不再内嵌在采集器配置里。</p>
            <button type="button" class="collector-config__link" @click="openDatalake">打开数据湖</button>
          </div>
        </template>
      </ReTab>
    </div>
  </ReDialog>
</template>

<style scoped>
.collector-config {
  display: flex;
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
/* 投递与订阅已拆分出去：这里只放引导，不内嵌数据湖页面。 */
.collector-config__delivery { display: flex; flex-direction: column; align-items: flex-start; gap: var(--space-3); padding: var(--space-4); color: var(--text-secondary); font-size: var(--font-size-body); line-height: 1.7; }
.collector-config__delivery p { margin: 0; }
.collector-config__link { padding: var(--space-2) var(--space-4); border-radius: var(--radius-md); border: 1px solid var(--brand-500); background: var(--brand-50); color: var(--brand-600); font: inherit; cursor: pointer; }
.collector-config__link:focus-visible { outline: 2px solid var(--brand-500); outline-offset: -2px; }
/* 页签单独滚动，避免浏览器为露出末尾页签而滚动整个资源面板。 */
.collector-config :deep(.re-tab--capsule) {
  min-width: 0;
  max-width: 100%;
}
.collector-config :deep(.re-tab-capsule__nav) {
  flex: 0 0 auto;
  min-width: 0;
  overflow-x: auto;
}
.collector-config :deep(.re-tab-capsule__panel) {
  min-width: 0;
}
@media (max-width: 600px) {
  .collector-config :deep(.re-tab-capsule__nav) {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-1);
    border-radius: var(--radius-lg);
  }
  .collector-config :deep(.re-tab-capsule__item) {
    min-width: 0;
    padding-inline: var(--space-2);
  }
}
</style>

<style>
.el-dialog.collect-config-shell,
.rm-dialog.collect-config-shell {
  height: calc(100dvh - var(--space-5));
  max-height: calc(100dvh - var(--space-5));
  margin: 0 auto !important;
}
.collect-config-shell > .el-dialog__body,
.collect-config-shell > .rm-dialog__body {
  display: flex;
  flex: 1 1 0;
  min-height: 0;
  max-height: none;
  overflow: hidden;
}
.collect-config-shell > .el-dialog__body > .dialog-content-wrapper {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  padding: 0;
  overflow: hidden;
}
.collect-config-shell .dialog-content-wrapper > .collector-config {
  padding: 0;
}
</style>
