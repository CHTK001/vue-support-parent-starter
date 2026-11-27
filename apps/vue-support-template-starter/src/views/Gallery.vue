<script setup lang="ts">
/**
 * Gallery —— 组件分组示例页（数据驱动渲染器）。
 *
 * <p>按路由参数 groupKey 从 demos.ts 取该分组的示例清单，逐条以
 * 「组件名 + props + 插槽」动态渲染。<code>&lt;component :is&gt;</code> 走
 * resolveComponent 解析全局注册名；每个示例外层套独立错误边界，
 * 单个组件（如未接服务的 AI 业务组件）渲染失败只影响自己那张卡片。</p>
 */
import {
  computed,
  defineComponent,
  h,
  onErrorCaptured,
  ref,
  resolveComponent,
  type PropType,
  type VNode,
} from "vue";
import { demoGroups, type DemoNode } from "../demos";
// 需要宿主服务的组件在文档页与分组示例页统一改为「接入说明」文案：本应用无后端，
// 直接挂载会只留下 404 与空壳，既误导读者又污染控制台。两份页面共用同一份文案。
import { requirements } from "./docs/catalog";

const props = defineProps<{ groupKey?: string }>();

const group = computed(
  () => demoGroups.find((item) => item.key === props.groupKey) ?? demoGroups[0],
);

/** 递归渲染一个示例节点：Re* 解析为全局注册组件，小写名按原生标签处理 */
const NodeRenderer = defineComponent({
  name: "TplNodeRenderer",
  props: { node: { type: Object as PropType<DemoNode>, required: true } },
  setup(nodeProps) {
    // 显式返回类型打破「递归引用自身」的循环类型推断（TS7022/TS7024）
    const renderNode = (node: DemoNode): VNode => {
      const tag = /^[a-z]/.test(node.name) ? node.name : resolveComponent(node.name);
      const childNodes: VNode[] = (node.children ?? []).map((child) => renderNode(child));
      const content: string | VNode[] | undefined = childNodes.length ? childNodes : node.slot;
      return h(tag, node.props ?? {}, content);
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
