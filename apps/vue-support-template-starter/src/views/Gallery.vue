<script setup lang="ts">
/**
 * Gallery —— 组件分组示例页（数据驱动渲染器）。
 *
 * <p>按路由参数 groupKey 从 demos.ts 取该分组的示例清单，逐条以
 * 「组件名 + props + 插槽」动态渲染。组件不再依赖 installUi 的全局注册：
 * 安装入口名走文档虚拟模块 {@code virtual:re-component-docs} 的按需加载，
 * ReKit 组合件（ReFormItem / ReRadioGroup 等）走 {@code @repo/ui/re-kit}，
 * 小写名按原生标签处理。每个示例外层套独立错误边界，单个组件渲染失败只影响自己。</p>
 */
import {
  Fragment,
  computed,
  defineAsyncComponent,
  defineComponent,
  h,
  onErrorCaptured,
  ref,
  resolveComponent,
  type Component,
  type PropType,
  type VNode,
} from "vue";
import { components } from "virtual:re-component-docs";
import {
  ReAlert,
  ReAvatar,
  ReCol,
  ReDescriptions,
  ReDescriptionsItem,
  ReDivider,
  ReDropdown,
  ReDropdownItem,
  ReDropdownMenu,
  ReFormItem,
  ReLink,
  ReOption,
  ReRadio,
  ReRadioButton,
  ReRadioGroup,
  ReRow,
  ReTableColumn,
  ReTreeSelect,
} from "@repo/ui/re-kit";
import { demoGroups, type DemoNode } from "../demos";
// 需要宿主服务的组件在文档页与分组示例页统一改为「接入说明」文案：本应用无后端，
// 直接挂载会只留下 404 与空壳，既误导读者又污染控制台。两份页面共用同一份文案。
import { requirements } from "./docs/catalog";

const props = defineProps<{ groupKey?: string }>();

const group = computed(
  () => demoGroups.find((item) => item.key === props.groupKey) ?? demoGroups[0],
);

/** ReKit 组合件：不是独立安装入口，直接取源码实现。 */
const kitComponents: Record<string, Component> = {
  ReOption, ReFormItem, ReRow, ReCol, ReRadioGroup, ReRadio, ReRadioButton, ReTreeSelect,
  ReTableColumn, ReDropdown, ReDropdownMenu, ReDropdownItem, ReDescriptions,
  ReDescriptionsItem, ReAlert, ReDivider, ReLink, ReAvatar,
};

/**
 * 按安装入口名取组件：首次渲染时创建异步组件并缓存，
 * 同一示例重复渲染不会重复包装，也不会重复请求同一 chunk。
 */
const loaded = new Map<string, Component>();
function componentFor(name: string): Component | string {
  if (kitComponents[name]) return kitComponents[name];
  const cached = loaded.get(name);
  if (cached) return cached;
  const load = components[name];
  if (!load) return /^[a-z]/.test(name) ? name : resolveComponent(name);
  const asyncComponent = defineAsyncComponent({
    loader: () => load().then((module) => module.default),
    suspensible: false,
  });
  loaded.set(name, asyncComponent);
  return asyncComponent;
}

/** 递归渲染一个示例节点：Re* 解析为按需组件，小写名按原生标签处理 */
const NodeRenderer = defineComponent({
  name: "TplNodeRenderer",
  props: { node: { type: Object as PropType<DemoNode>, required: true } },
  setup(nodeProps) {
    // 显式返回类型打破「递归引用自身」的循环类型推断（TS7022/TS7024）
    const renderNode = (node: DemoNode): VNode => {
      const childNodes: VNode[] = (node.children ?? []).map((child) => renderNode(child));
      const content: string | VNode[] | undefined = childNodes.length ? childNodes : node.slot;
      // ReKit 是安装插件而不是页面组件：直接渲染它的组合示例子节点。
      if (node.name === "ReKit") return h(Fragment, null, childNodes.length ? childNodes : node.slot);
      return h(componentFor(node.name), node.props ?? {}, content);
    };
    return () => renderNode(nodeProps.node);
  },
});

/** 示例级错误边界：捕获子树渲染异常，展示占位而不是拖垮整页 */
const ErrorBoundary = defineComponent({
  name: "TplErrorBoundary",
  setup(_props, { slots }) {
    const error = ref<unknown>(null);
    onErrorCaptured((err) => {
      error.value = err;
      return false;
    });
    return () => {
      if (error.value) {
        const message = error.value instanceof Error ? error.value.message : String(error.value);
        return h("div", { class: "tpl-demo-error" }, `该组件需要业务参数或服务支撑，挂载失败：${message}`);
      }
      return slots.default?.();
    };
  },
});
</script>

<template>
  <div class="tpl-page">
    <header class="tpl-page-head">
      <h2>{{ group.title }}</h2>
      <p>{{ group.description }}</p>
      <span class="tpl-page-count">共 {{ group.items.length }} 个示例</span>
      <nav class="tpl-group-nav" aria-label="组件分组">
        <RouterLink
          v-for="item in demoGroups"
          :key="item.key"
          :to="`/gallery/${item.key}`"
          class="tpl-group-nav__link"
          active-class="is-active"
        >{{ item.title }}</RouterLink>
      </nav>
    </header>

    <div class="tpl-grid">
      <section
        v-for="(item, index) in group.items"
        :key="`${item.name}-${index}`"
        class="tpl-demo-card"
      >
        <header class="tpl-demo-head">
          <span class="tpl-demo-name">{{ item.name }}</span>
          <span v-if="item.note" class="tpl-demo-note">{{ item.note }}</span>
        </header>
        <div class="tpl-demo-body">
          <p v-if="requirements[item.name]" class="tpl-demo-requirement">
            {{ requirements[item.name] }}
          </p>
          <ErrorBoundary v-else>
            <NodeRenderer :node="item" />
          </ErrorBoundary>
        </div>
      </section>
    </div>
  </div>
</template>
