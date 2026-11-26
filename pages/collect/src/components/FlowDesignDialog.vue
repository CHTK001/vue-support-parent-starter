<!--
  流程设计弹窗：采集器管理里点「流程设计」打开，承载 FlowView 的 embedded 模式。

  为什么设计流程不再占独立菜单：它是采集器的「编辑态」而不是一级目的地。
  独立菜单会让人在列表和设计器之间反复横跳，还要多维护一份 keep-alive 缓存，
  还会让人以为「设计」和「采集器」是两个并列的东西。

  destroy-on-close 必开：设计器是有状态的（当前画布、未保存标记、轮询定时器），
  复用实例会把上一次的草稿带进下一次打开。

  close-on-press-escape 必须显式关掉（ReDialog 默认是 true）：实测在设计器里按一次 Esc，
  整个设计器被卸载（画布 1→0、节点 30→0、面板 1→0，hash 不变），配合 destroy-on-close
  会连未保存的草稿一起销毁。属性面板里的「弹窗配置」与占位弹层也都在 ReDialog 体系内，
  用户想「关掉那个小弹层」按 Esc 时会把整个设计器一起带走。
  设计器改用操作栏的退出按钮；内层弹层仍按 Esc 关闭（只关最内层）。
-->
<script setup lang="ts">
import ReDialog from "@repo/ui/re-dialog";
import FlowView from "../views/FlowView.vue";

const props = defineProps<{
  modelValue: boolean;
  /** 要装载的采集器 ID；null 表示新建空白画布 */
  flowId?: number | null;
  /** 弹窗标题，调用方传采集器名 */
  title?: string;
}>();

const emit = defineEmits<{
  (event: "update:modelValue", value: boolean): void;
  (event: "saved", flowId: number): void;
}>();

/**
 * 设计器壳的浮层层级：**钉死在基线**。
 *
 * <p>为什么必须钉：Element Plus 的层级是按「浮层被<b>创建</b>的顺序」递增分配的
 * （PopupManager.nextZIndex，2000 起），与「谁在谁里面」无关。本组件开了
 * destroy-on-close，每次打开都重建浮层，于是它与「从它内部打开的子弹窗」
 * 谁在上面完全取决于构建形态：dev 下子弹窗（抽取字段 / 建表补列 / 响应预览）
 * 拿到 2026 高于壳的 2014；dist 下反过来，壳拿 2011、子弹窗只拿 2005，
 * 结果整片字段表被全屏壳盖住，点不动、占位弹层打不开。</p>
 *
 * <p>为什么取 2000：Element Plus 首个自动分配值是 2001，钉 2000 即严格低于
 * 所有自动分配的浮层，设计器内的下拉、tooltip、子弹窗都按正常顺序往上叠 ——
 * 既修好了层级，也不像「给子弹窗硬塞一个高层级」那样把浮层压到子弹窗之下。</p>
 */
const DESIGNER_Z_INDEX = 2000;
</script>

<template>
  <ReDialog
    class="collect-design-shell"
    :model-value="modelValue"
    fullscreen
    :title="props.title || (props.flowId ? '流程设计' : '新建采集器流程')"
    :destroy-on-close="true"
    :close-on-press-escape="false"
    :close-on-click-modal="false"
    :show-close="false"
    footer-hidden
    :z-index="DESIGNER_Z_INDEX"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <template #header><span /></template>
    <div class="flow-design-dialog">
      <FlowView embedded :flow-id="props.flowId ?? null" @saved="emit('saved', $event)" @close="emit('update:modelValue', false)" />
    </div>
  </ReDialog>
</template>

<style scoped>
/* 正文由弹窗 flex 分配，画布继承剩余高度，不猜测标题栏高度。 */
.flow-design-dialog {
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.flow-design-dialog :deep(.collect-page) {
  height: 100%;
}
</style>

<style>
.el-dialog.collect-design-shell {
  --el-dialog-body-padding: 0;
  height: 100dvh;
  max-height: 100dvh;
  margin: 0 !important;
}
.collect-design-shell > .el-dialog__header,
.collect-design-shell > .rm-dialog__header {
  display: none;
}
.collect-design-shell > .el-dialog__body,
.collect-design-shell > .rm-dialog__body {
  display: flex;
  flex: 1 1 0;
  min-height: 0;
  overflow: hidden;
  padding: 0;
}
.collect-design-shell > .el-dialog__body > .dialog-content-wrapper {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  padding: 0;
  overflow: hidden;
}
.collect-design-shell .dialog-content-wrapper > .flow-design-dialog {
  padding: 0;
}
</style>
