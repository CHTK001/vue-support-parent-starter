<template>
  <!-- STRING：模型选择器 -->
  <el-input
    v-if="item.valueType === 'STRING' && isModelField"
    :model-value="modelDisplay"
    readonly
    class="cursor-pointer"
    :title="modelMissing ? '配置的模型已不存在（被删除或停用），请重新选择' : undefined"
    :input-style="modelMissing ? { textDecoration: 'line-through' } : undefined"
    @click="$emit('pick-model')"
  >
    <template #prefix>
      <!-- 输入框左侧与弹框行同一套图标回退链（模型 → 上游通道 → 供应商）；
           原先只有「按模型名取到图 / 画 OpenAI」两种结果，聚合渠道里会误标。 -->
      <ModelRowLogo
        v-if="modelRow && !modelMissing"
        :model="modelRow.model"
        :provider="modelRow.provider"
        :size="16"
        class="mr-1"
      />
      <!-- 模型已不存在：警示图标 + 输入框文本删除线（值仍展示，方便知道原来配的是什么） -->
      <el-icon
        v-else-if="modelMissing"
        class="mr-1"
        style="color: var(--el-color-danger)"
      ><WarningFilled /></el-icon>
      <OpenAI v-else class="w-4 h-4" />
    </template>
    <template #suffix>
      <button type="button" class="field-model-trigger" aria-label="选择模型" title="选择模型"
        @click.stop="$emit('pick-model')">
        <el-icon aria-hidden="true"><ArrowDown /></el-icon>
      </button>
    </template>
  </el-input>

  <!-- STRING：枚举下拉 -->
  <el-select v-else-if="item.valueType === 'STRING' && isEnumField"
    :model-value="value"
    @update:model-value="$emit('change', $event)"
    class="w-full">
    <ReOption v-for="opt in options" :key="opt" :label="enumLabel(opt)" :value="opt" />
  </el-select>

  <!-- STRING：多行提示词 -->
  <el-input v-else-if="isPromptField"
    :model-value="value"
    type="textarea" :rows="4" maxlength="2000" show-word-limit
    @input="$emit('change', $event)" />

  <!-- STRING：普通文本 -->
  <el-input v-else-if="item.valueType === 'STRING'"
    :model-value="value"
    @input="$emit('change', $event)" />

  <!-- NUMBER -->
  <ReNumberInput v-else-if="item.valueType === 'NUMBER'"
    :model-value="Number(value)"
    @change="(val: any) => $emit('change', val)"
    :step="step" :precision="precision" />

  <!-- BOOLEAN -->
  <el-switch v-else-if="item.valueType === 'BOOLEAN'"
    :model-value="value === 'true'"
    @update:model-value="$emit('change', $event ? 'true' : 'false')" />

  <!-- 未知类型：兜底文本输入 -->
  <el-input v-else :model-value="value" @input="$emit('change', $event)" />
</template>

<script setup lang="ts">
/**
 * 配置字段控件发射器：按后端定义渲染 model / enum / text / number / boolean / prompt。
 * 纯展示组件：不持有状态，全部由父级托管。是「彻底重构 + 组件化」的单元之一。
 */
import { OpenAI } from "@/components/icons"
import { ArrowDown, WarningFilled } from "@element-plus/icons-vue"
import ReNumberInput from '@/components/ui/ReNumberInput.vue'
import ModelRowLogo from '@/components/models/ModelRowLogo.vue'

import { enumLabel } from './enumLabels'
import { ReOption } from '@repo/ui/re-kit'

const props = defineProps<{
  item: any
  /** 当前值（字符串形态） */
  value: any
  /** 是否模型字段（只读 + 点击弹模型选择） */
  isModelField: boolean
  /** 是否枚举字段 */
  isEnumField: boolean
  /** 是否多行提示词（textarea） */
  isPromptField: boolean
  /** 当前字段已选模型的图标依据（模型行 + 所属供应商） */
  modelRow?: { model: any; provider: any } | null
  /** 模型字段的展示文本（已配置/继承全局/请选择模型） */
  modelDisplay?: string
  /** 模型已不存在（被删/停用/改名）：输入框加删除线 + 警示图标 */
  modelMissing?: boolean
  /** 枚举选项 */
  options?: string[]
  /** 数值步长 */
  step?: number
  /** 数值精度（小数位） */
  precision?: number
}>()

defineEmits<{
  change: [value: any]
  'pick-model': []
}>()
</script>

<style scoped>
.field-model-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  pointer-events: auto;
}
.field-model-trigger:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}
</style>
