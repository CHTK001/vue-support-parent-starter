<script setup lang="ts">
/** 公共右键菜单：支持声明式显隐、ref 调用和任意层级菜单。 */
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import ReContextMenuPanel from "./ReContextMenuPanel.vue";
import type { ReContextMenuItem } from "./types";

defineOptions({ name: "ReContextMenu" });

const props = withDefaults(defineProps<{
  items: ReContextMenuItem[];
  title?: string;
  subtitle?: string;
  minWidth?: number;
  maxWidth?: number;
  /** Page-specific class for isolated menu styling. */
  panelClass?: string;
  /** 视觉变体：icon=左图标列（默认）；text=纯文字行（参考 IntelliJ 右键菜单） */
  variant?: "icon" | "text";
  /** 不传时由 open / close 管理；传入后同步父组件显隐。 */
  visible?: boolean;
  x?: number;
  y?: number;
}>(), { title: "", subtitle: "", minWidth: 204, maxWidth: 320, panelClass: "", variant: "icon", visible: undefined });

const emit = defineEmits<{
  select: [command: string];
  /** 在某个菜单项上按下右键（用于「在列表里右键等同目标对象菜单」这类场景） */
  "item-contextmenu": [command: string, event: MouseEvent];
  close: [];
  "update:visible": [value: boolean];
}>();

const visible = ref(false);
const ctxX = ref(0);
const ctxY = ref(0);
const epoch = ref(0);
const panel = ref<InstanceType<typeof ReContextMenuPanel> | null>(null);
let trigger: HTMLElement | null = null;

function open(x: number, y: number): void {
  if (!visible.value) trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  ctxX.value = x;
  ctxY.value = y;
  epoch.value++;
  visible.value = true;
  emit("update:visible", true);
  void nextTick(() => panel.value?.focus("first"));
}

function close(): void {
  if (!visible.value) return;
  const hadFocus = panel.value?.contains(document.activeElement) ?? false;
  const previousTrigger = trigger;
  visible.value = false;
  emit("update:visible", false);
  emit("close");
  void nextTick(() => {
    // 业务动作可能已打开对话框；只有焦点仍在原菜单时才归还触发元素。
    if (!visible.value && hadFocus && document.activeElement === document.body && previousTrigger?.isConnected) previousTrigger.focus({ preventScroll: true });
  });
}

function select(command: string): void {
  // 业务先读取当前目标，再同步关闭状态。
  emit("select", command);
  close();
}

function onOutsidePointerDown(event: PointerEvent): void {
  if (!(event.target instanceof Node) || !panel.value?.contains(event.target)) close();
}

function onOutsideContextMenu(event: MouseEvent): void {
  if (!(event.target instanceof Node) || !panel.value?.contains(event.target)) close();
}

function onScroll(event: Event): void {
  if (!(event.target instanceof Element) || !event.target.closest(".re-ctx-menu")) close();
}

watch(() => [props.visible, props.x, props.y, props.items] as const, ([shown, x, y], previous) => {
  if (shown === undefined) return;
  if (shown) {
    if (!visible.value || previous?.[0] !== shown || previous?.[1] !== x || previous?.[2] !== y) {
      open(x ?? ctxX.value, y ?? ctxY.value);
    }
  }
  else close();
}, { immediate: true });

onMounted(() => {
  window.addEventListener("pointerdown", onOutsidePointerDown, true);
  window.addEventListener("contextmenu", onOutsideContextMenu, true);
  window.addEventListener("resize", close);
  window.addEventListener("scroll", onScroll, true);
});
onBeforeUnmount(() => {
  window.removeEventListener("pointerdown", onOutsidePointerDown, true);
  window.removeEventListener("contextmenu", onOutsideContextMenu, true);
  window.removeEventListener("resize", close);
  window.removeEventListener("scroll", onScroll, true);
});

defineExpose({ open, close });
</script>

<template>
  <Teleport to="body">
    <ReContextMenuPanel
      v-if="visible" :key="epoch" ref="panel" :items="items" :title="title" :subtitle="subtitle"
      :x="ctxX" :y="ctxY" :min-width="minWidth" :max-width="maxWidth"
      :panel-class="panelClass"
      :variant="variant"
      @select="select" @dismiss="close"
      @item-contextmenu="(c: string, e: MouseEvent) => emit('item-contextmenu', c, e)"
    />
  </Teleport>
</template>
