<script setup lang="ts">
/**
 * schema 节点渲染器。
 *
 * 设计态与预览态共用一份渲染逻辑：`design` 打开时节点可点选并显示边界，
 * 预览态只读。未知物料渲染成占位块而不是空白，便于发现 schema 里的过时节点。
 */
import { computed } from "vue";
import type { CSSProperties } from "vue";
import { ElButton, ElInput, ElOption, ElSelect } from "element-plus";
import type { LowcodeNode } from "../types";
import { propBool, propNumber, propText } from "../utils/schema";

const props = withDefaults(
  defineProps<{
    node: LowcodeNode;
    design?: boolean;
    selectedId?: string;
  }>(),
  { design: false, selectedId: "" },
);

const emit = defineEmits<{ select: [id: string] }>();

/** 节点属性 */
const nodeProps = computed(() => props.node.props ?? {});
/** 是否为当前选中节点 */
const selected = computed(() => props.design && props.selectedId === props.node.id);
/** 子节点 */
const children = computed(() => props.node.items ?? []);
/** 下拉选项 */
const selectOptions = computed(() =>
  propText(nodeProps.value, "options")
    .split(/[,，]/)
    .map((item) => item.trim())
    .filter(Boolean),
);

/** 文本节点样式：显式收窄 textAlign，避免模板里动态字符串被类型检查拒绝 */
const textStyle = computed<CSSProperties>(() => {
  const align = propText(nodeProps.value, "align", "left");
  return {
    fontSize: `${propNumber(nodeProps.value, "fontSize", 16)}px`,
    textAlign: align === "center" ? "center" : align === "right" ? "right" : "left",
    fontWeight: propBool(nodeProps.value, "bold") ? 600 : 400,
  };
});

/** 设计态点击选中；点击子节点时不冒泡到父容器 */
function onSelect(event: MouseEvent): void {
  if (!props.design) return;
  event.stopPropagation();
  emit("select", props.node.id);
}
</script>

<template>
  <div
    class="lc-node"
    :class="[
      `lc-node--${node.type}`,
      selected ? 'is-selected' : '',
    ]"
    :data-node-type="node.type"
    :data-node-id="node.id"
    @click="onSelect"
  >
    <template v-if="node.type === 'container'">
      <div
        class="lc-container"
        :style="{
          display: 'flex',
          flexDirection: propText(nodeProps, 'direction', 'column') === 'row' ? 'row' : 'column',
          gap: `${propNumber(nodeProps, 'gap', 12)}px`,
          padding: `${propNumber(nodeProps, 'padding', 16)}px`,
        }"
      >
        <NodeRenderer
          v-for="child in children"
          :key="child.id"
          :node="child"
          :design="design"
          :selected-id="selectedId"
          @select="emit('select', $event)"
        />
        <p v-if="!children.length" class="lc-container__empty">容器为空，点击左侧物料添加</p>
      </div>
    </template>

    <p
      v-else-if="node.type === 'text'"
      class="lc-text"
      :style="textStyle"
    >
      {{ propText(nodeProps, "text", "文本") }}
    </p>

    <figure v-else-if="node.type === 'image'" class="lc-image">
      <img
        v-if="propText(nodeProps, 'src')"
        :src="propText(nodeProps, 'src')"
        :alt="propText(nodeProps, 'alt', '图片')"
        :style="{ height: `${propNumber(nodeProps, 'height', 160)}px` }"
      >
      <div v-else class="lc-image__empty" :style="{ height: `${propNumber(nodeProps, 'height', 160)}px` }">
        图片地址为空
      </div>
    </figure>

    <div v-else-if="node.type === 'button'" class="lc-button">
      <ElButton
        :type="propText(nodeProps, 'kind', 'primary') === 'primary' ? 'primary' : 'default'"
        :style="{ width: propBool(nodeProps, 'block') ? '100%' : undefined }"
      >
        {{ propText(nodeProps, "text", "按钮") }}
      </ElButton>
    </div>

    <div v-else-if="node.type === 'divider'" class="lc-divider"/>

    <div
      v-else-if="node.type === 'spacer'"
      class="lc-spacer"
      :style="{ height: `${propNumber(nodeProps, 'height', 24)}px` }"
    />

    <div v-else-if="node.type.startsWith('form-')" class="lc-field">
      <template v-if="node.type !== 'form-submit'">
        <span class="lc-field__label">
          {{ propText(nodeProps, "label", "字段") }}
          <em v-if="propBool(nodeProps, 'required')" class="lc-field__required">*</em>
        </span>
        <ElInput
          v-if="node.type === 'form-input'"
          :placeholder="propText(nodeProps, 'placeholder', '请输入')"
          disabled
        />
        <ElInput
          v-else-if="node.type === 'form-textarea'"
          type="textarea"
          :rows="propNumber(nodeProps, 'rows', 3)"
          :placeholder="propText(nodeProps, 'placeholder', '请输入内容')"
          disabled
        />
        <ElSelect
          v-else-if="node.type === 'form-select'"
          :placeholder="propText(nodeProps, 'placeholder', '请选择')"
          disabled
          style="width: 100%"
        >
          <ElOption v-for="item in selectOptions" :key="item" :label="item" :value="item"/>
        </ElSelect>
      </template>
      <ElButton v-else type="primary">
        {{ propText(nodeProps, "text", "提交") }}
      </ElButton>
    </div>

    <div v-else class="lc-unknown">
      未知物料：{{ node.type }}
    </div>
  </div>
</template>

<style scoped>
.lc-node {
  position: relative;
  border-radius: var(--radius-md, 8px);
}
.lc-node.is-selected {
  outline: 2px solid var(--brand-500);
  outline-offset: 2px;
}
.lc-container {
  border: 1px dashed var(--border-subtle);
  border-radius: var(--radius-md, 8px);
  min-height: 64px;
}
.lc-container__empty {
  margin: 0;
  color: var(--text-tertiary);
  font-size: 12px;
  text-align: center;
}
.lc-text {
  margin: 0;
  color: var(--text-primary);
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
}
.lc-image {
  margin: 0;
}
.lc-image img {
  display: block;
  width: 100%;
  object-fit: cover;
  border-radius: var(--radius-md, 8px);
}
.lc-image__empty {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-tertiary);
  font-size: 12px;
  background: var(--bg-fill);
  border: 1px dashed var(--border-subtle);
  border-radius: var(--radius-md, 8px);
}
.lc-button {
  display: flex;
}
.lc-divider {
  height: 1px;
  margin: 8px 0;
  background: var(--border-subtle);
}
.lc-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.lc-field__label {
  color: var(--text-secondary);
  font-size: 13px;
}
.lc-field__required {
  color: var(--status-danger);
  font-style: normal;
}
.lc-unknown {
  padding: 10px;
  color: var(--status-warning);
  font-size: 12px;
  border: 1px dashed var(--status-warning);
  border-radius: var(--radius-md, 8px);
}
</style>
