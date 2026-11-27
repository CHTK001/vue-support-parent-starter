<template>
  <el-form label-position="top">
    <ReFormItem label="App ID" required>
      <el-input v-model="formData.appId" placeholder="请输入 QQ 机器人 App ID" />
    </ReFormItem>
    <ReFormItem label="App Secret" required>
      <el-input v-model="formData.appSecret" type="password" placeholder="请输入 QQ 机器人 App Secret" show-password />
    </ReFormItem>
  </el-form>
</template>

<script setup lang="ts">
import { reactive, watch } from 'vue'
import { ReFormItem } from '@repo/ui/re-kit'

const props = defineProps<{
  modelValue: Record<string, any>
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', value: Record<string, any>): void
  (e: 'bind', data: Record<string, any>): void
}>()

const formData = reactive({
  appId: props.modelValue.appId || '',
  appSecret: props.modelValue.appSecret || ''
})

watch(formData, (newVal) => {
  emit('update:modelValue', { ...newVal })
}, { deep: true })
</script>
