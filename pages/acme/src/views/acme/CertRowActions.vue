<!--
  一行证书的操作按钮。

  一行证书的操作按钮（行尾平铺与详情底栏共用同一份）。

  可见性收敛（与 index 页行尾、详情底栏同口径）：
  - 续签：仅 valid（其余状态续签无业务意义）
  - 重新验证：validating / pending / failed（pending 是重启遗留的可救入口；failed 可复活）
  - 重新申请：failed / revoked / expired（以原证书为模板新建一张，不复活已终结订单）
  - 吊销 / 删除：恒可见，但收进「更多」的分隔区，避免误点不可恢复操作。
-->
<template>
  <template v-if="mode === 'full'">
    <ReButton @click="emit('detail')">详情</ReButton>
    <ReButton v-if="canRenew" :loading="renewing" @click="emit('renew')">续签</ReButton>
    <ReButton @click="emit('download')">下载</ReButton>
    <ReButton v-if="canRetry" :loading="retrying" type="warning" @click="emit('retry')">重新验证</ReButton>
    <ReButton v-if="canReapply" @click="emit('reapply')">重新申请</ReButton>
    <ReButton type="danger" plain @click="emit('revoke')">吊销</ReButton>
    <ReButton type="danger" @click="emit('delete')">删除</ReButton>
  </template>

  <template v-else>
    <button type="button" class="pk-link" @click="emit('detail')">详情</button>
    <button v-if="canRenew" type="button" class="pk-link" :disabled="renewing" @click="emit('renew')">
      {{ renewing ? '续签中…' : '续签' }}
    </button>

    <ElDropdown trigger="click" placement="bottom-end" @command="onCommand">
      <button type="button" class="pk-link" aria-label="更多操作">更多</button>
      <template #dropdown>
        <ElDropdownMenu>
          <ElDropdownItem command="download">下载证书</ElDropdownItem>
          <ElDropdownItem v-if="canRetry" command="retry">
            {{ retrying ? '重新验证中…' : '重新验证' }}
          </ElDropdownItem>
          <ElDropdownItem v-if="canReapply" command="reapply">重新申请</ElDropdownItem>
          <ElDropdownItem command="revoke" divided>吊销</ElDropdownItem>
          <ElDropdownItem command="delete">删除</ElDropdownItem>
        </ElDropdownMenu>
      </template>
    </ElDropdown>
  </template>
</template>

<script setup lang="ts">
import { ElDropdown, ElDropdownItem, ElDropdownMenu } from 'element-plus'
import { computed } from 'vue'
import type { CertView } from './acmeView'

const props = withDefaults(
  defineProps<{
    /** 证书展示行 */
    cert: CertView
    /** 续签进行中 */
    renewing?: boolean
    /** 重新验证进行中 */
    retrying?: boolean
    /** `compact` 收进「更多」；`full` 全部平铺（详情底栏用） */
    mode?: 'compact' | 'full'
  }>(),
  { renewing: false, retrying: false, mode: 'compact' },
)

const emit = defineEmits<{
  (e: 'detail'): void
  (e: 'renew'): void
  (e: 'download'): void
  (e: 'retry'): void
  (e: 'reapply'): void
  (e: 'revoke'): void
  (e: 'delete'): void
}>()

/** 重新验证适用状态 */
const canRetry = computed(() => ['validating', 'pending', 'failed'].includes(props.cert.statusCode))
/** 重新申请适用状态 */
const canReapply = computed(() => ['failed', 'revoked', 'expired'].includes(props.cert.statusCode))
/** 续签仅 valid */
const canRenew = computed(() => props.cert.statusCode === 'valid')

/**
 * 「更多」里的命令分发
 *
 * @param command 命令名
 */
function onCommand(command: string): void {
  if (command === 'download') emit('download')
  else if (command === 'retry') emit('retry')
  else if (command === 'reapply') emit('reapply')
  else if (command === 'revoke') emit('revoke')
  else if (command === 'delete') emit('delete')
}

// props 在模板里按名字用；显式引用一次避免「声明未使用」的静态检查误报
void props
</script>

<style scoped>
.pk-link:disabled {
  color: var(--text-tertiary);
  cursor: not-allowed;
}
</style>
