<template>
  <div class="asset-list">
    <el-card class="shadow-sm rounded-xl p-6">
      <template #header>
        <div class="flex items-center justify-between">
          <h3 class="text-lg font-semibold text-el-text">资产列表</h3>
          <div class="flex items-center gap-2">
            <el-input
              v-model="filterKeyword"
              placeholder="搜索名称 / 主机地址"
              clearable
              style="width: 220px"
            />
            <ReButton type="primary" @click="handleAdd">新增资产</ReButton>
          </div>
        </div>
      </template>

      <!-- 表格统一 ReTable（替换裸 el-table）：engine="element" 沿用原 el-table 的 DOM；
           pagination/toolbar 关闭，不新增页码控件与工具栏按钮；
           style="width: 100%" 原样保留；原表未写 border → settings.border=false 抑制默认边框；
           原表无 height/maxHeight → layout-table.minHeight=0：抑制 ReTable 缺省开启的
           fill（表头固定内滚）与空态 440px min-height，保持「内容多高表多高 + 整页滚动」。 -->
      <ReTable
        :data="filteredAssets"
        :columns="assetColumns"
        :loading="loading"
        engine="element"
        :layout-table="{ minHeight: 0 }"
        :settings="{ border: false }"
        style="width: 100%"
        :config="{ pagination: { enable: false }, toolbar: { enable: false } }"
        table-id="asset-list"
        empty-text="暂无资产，点击右上角「新增资产」添加"
      >
        <template #col-serviceType="{ row }">
          {{ serviceTypeLabel(assetOf(row).serviceType) }}
        </template>
        <template #col-monitorEnabled="{ row }">
          <ReTag :type="assetOf(row).monitorEnabled === 1 ? 'success' : 'danger'">
            {{ assetOf(row).monitorEnabled === 1 ? '运行中' : '已停用' }}
          </ReTag>
        </template>
        <template #col-actions="{ row }">
          <ReButton text type="primary" @click="handleEdit(assetOf(row))">编辑</ReButton>
          <ReButton text type="danger" @click="handleDelete(assetOf(row).id)">删除</ReButton>
        </template>
      </ReTable>
    </el-card>

    <ReDialog v-model="showDialog" :title="editId ? '编辑资产' : '新增资产'" width="520px" destroy-on-close>
      <el-form ref="formRef" :model="form" :rules="rules" label-position="top">
        <ReRow :gutter="20">
          <ReCol :span="12">
            <ReFormItem label="资产名称" prop="monitorName">
              <el-input v-model="form.monitorName" placeholder="例如：prod-web-01" />
            </ReFormItem>
          </ReCol>
          <ReCol :span="12">
            <ReFormItem label="主机地址" prop="monitorHost">
              <el-input v-model="form.monitorHost" placeholder="192.168.1.100" />
            </ReFormItem>
          </ReCol>
        </ReRow>
        <ReRow :gutter="20">
          <ReCol :span="12">
            <ReFormItem label="端口">
              <el-input-number v-model="form.monitorPort" :min="1" :max="65535" style="width:100%" />
            </ReFormItem>
          </ReCol>
          <ReCol :span="12">
            <ReFormItem label="服务类型">
              <el-select v-model="form.serviceType" style="width:100%">
                <ReOption label="服务器" value="SERVER" />
                <ReOption label="Redis" value="REDIS" />
                <ReOption label="MySQL" value="MYSQL" />
              </el-select>
            </ReFormItem>
          </ReCol>
        </ReRow>
        <ReRow :gutter="20" v-if="form.serviceType === 'SERVER'">
          <ReCol :span="12">
            <ReFormItem label="系统类型">
              <el-select v-model="form.serverType" style="width:100%" @change="onServerTypeChange">
                <ReOption label="Linux" value="LINUX" />
                <ReOption label="Windows" value="WINDOWS" />
                <ReOption label="macOS" value="MACOS" />
              </el-select>
            </ReFormItem>
          </ReCol>
        </ReRow>
        <ReFormItem label="启用状态">
          <el-switch v-model="form.monitorEnabled" :active-value="1" :inactive-value="0" />
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton @click="showDialog = false">取消</ReButton>
        <ReButton type="primary" @click="handleSubmit">保存</ReButton>
      </template>
    </ReDialog>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, onMounted } from 'vue'
import type { FormInstance, FormRules } from 'element-plus'
import { message } from '@repo/core'
import { getMonitors, saveMonitor, delMonitor } from '../../api'


import ReDialog from "@repo/ui/re-dialog";
import ReTable from '@repo/ui/re-table'
import type { ReTableColumn } from '@repo/ui/re-table'
import { ReRow, ReCol, ReFormItem, ReOption } from '@repo/ui/re-kit'
import ReButton from '@repo/ui/re-button'
import ReTag from '@repo/ui/re-tag'

interface Asset {
  id: number
  monitorName: string
  monitorHost: string
  monitorPort: number
  serviceType: string
  serverType: string
  monitorEnabled: number
}

/**
 * 列配置：原模板 7 个 el-table-column 收敛到数组。
 * 标题是静态文案（无 t()），普通常量即可。
 * 「状态」列原本就有 prop="monitorEnabled"，按规格以该 prop 作插槽名；
 * 「操作」列原本没有 prop，造合成 prop actions。
 */
const assetColumns: ReTableColumn[] = [
  { prop: 'monitorName', label: '资产名称', width: 150 },
  { prop: 'monitorHost', label: '主机地址', width: 150 },
  { prop: 'monitorPort', label: '端口', width: 80 },
  { prop: 'serviceType', label: '服务类型', width: 100 },
  { prop: 'serverType', label: '系统类型', width: 100 },
  { prop: 'monitorEnabled', label: '状态', width: 80, slot: 'monitorEnabled' },
  { prop: 'actions', label: '操作', width: 150, slot: 'actions' },
]

/**
 * ReTable 列插槽的 row 是宽类型（字段为 unknown），直接传给
 * {@link handleEdit}（参数 Asset）或读 {@code row.id}（喂给 {@link handleDelete} 的 number 参数）、
 * {@code row.monitorEnabled === 1} 比较都不成立，会在模板里堆断言。
 * 这里统一收窄回 {@link Asset}，模板里不再散落断言。
 */
function assetOf(row: Record<string, unknown>): Asset {
  return row as unknown as Asset
}

const assets = ref<Asset[]>([])
const loading = ref(false)
const filterKeyword = ref('')
const showDialog = ref(false)
const editId = ref<number | null>(null)
const formRef = ref<FormInstance>()

/** 服务类型文案（列表如实展示全部类型，与表单口径一致） */
const SERVICE_TYPE_LABELS: Record<string, string> = {
  SERVER: '服务器',
  REDIS: 'Redis',
  MYSQL: 'MySQL',
}
function serviceTypeLabel(t: string): string {
  return SERVICE_TYPE_LABELS[t] ?? t
}

/** 关键字过滤（名称 / 主机地址包含即命中，纯前端过滤已加载全量） */
const filteredAssets = computed(() => {
  const kw = filterKeyword.value.trim().toLowerCase()
  if (!kw) return assets.value
  return assets.value.filter(
    (a) =>
      (a.monitorName ?? '').toLowerCase().includes(kw) ||
      (a.monitorHost ?? '').toLowerCase().includes(kw),
  )
})

/** 必填项前端提示；格式/判重等业务校验以后端为准 */
const rules: FormRules = {
  monitorName: [{ required: true, message: '请输入资产名称', trigger: 'blur' }],
  monitorHost: [{ required: true, message: '请输入主机地址', trigger: 'blur' }],
}

const form = ref<Partial<Asset>>({
  monitorPort: 22,
  serviceType: 'SERVER',
  serverType: 'LINUX',
  monitorEnabled: 1
})

const loadAssets = async () => {
  loading.value = true
  try {
    const res = await getMonitors()
    // 不按 serviceType 过滤：表单允许建 REDIS/MYSQL 等资产，列表必须全量如实展示
    assets.value = res
  } catch (e: any) {
    message.error(e?.message || '加载资产失败')
  } finally {
    loading.value = false
  }
}

const handleAdd = () => {
  editId.value = null
  form.value = { monitorPort: 22, serviceType: 'SERVER', serverType: 'LINUX', monitorEnabled: 1 }
  showDialog.value = true
}

const handleEdit = (row: Asset) => {
  editId.value = row.id
  form.value = { ...row }
  showDialog.value = true
}

const handleDelete = async (id: number) => {
  try {
    await message.confirm('确认删除该资产？删除后不可恢复')
    await delMonitor(id)
    message.success('已删除')
    await loadAssets()
  } catch (e: any) {
    // confirm 取消时 reject 假值，静默返回（与同域 ScAssetList 口径一致）
    if (!e) return
    message.error(e?.message || '删除失败')
  }
}

const handleSubmit = async () => {
  try {
    await formRef.value?.validate()
  } catch {
    return // 必填校验不通过：字段下方已出提示，不继续提交
  }
  try {
    await saveMonitor(editId.value || 0, form.value)
    showDialog.value = false
    message.success(editId.value ? '资产已更新' : '资产已新增')
    await loadAssets()
  } catch (e: any) {
    message.error(e?.message || '保存失败')
  }
}

const onServerTypeChange = (type: string) => {
  form.value.serverType = type
  if (type === 'LINUX' || type === 'MACOS') {
    form.value.monitorPort = 22
  } else if (type === 'WINDOWS') {
    form.value.monitorPort = 5985
  }
}

onMounted(loadAssets)
</script>

<style scoped>
.asset-list {
  padding: 20px;
}
</style>
