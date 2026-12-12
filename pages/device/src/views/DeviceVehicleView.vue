<template>
  <div class="dvv">
    <header class="dvv-head">
      <div>
        <h2 class="dvv-title">车辆管理</h2>
        <p class="dvv-sub">车闸车辆档案：增删改、绑定设备、车牌所属与有效期续期。</p>
      </div>
      <ReButton :loading="loading" @click="loadVehicles">刷新</ReButton>
    </header>

    <ReErrorBar v-if="loadError" :message="loadError" retryText="重试" :retry-loading="loading" @retry="loadVehicles" />

    <div class="dvv-bar">
      <el-input
        v-model="keyword"
        placeholder="车牌 / 车主 / 电话"
        clearable
        style="width: 240px"
        @keyup.enter="loadVehicles"
      />
      <el-select v-model="deviceFilter" placeholder="全部设备" clearable filterable style="width: 240px">
        <ReOption v-for="d in deviceOptions" :key="d.value" :label="d.label" :value="d.value" />
      </el-select>
      <ReButton type="primary" @click="loadVehicles">查询</ReButton>
      <ReButton @click="openVehicle()">新增车辆</ReButton>
    </div>

    <ReTable
      :data="tableRows"
      :columns="columns"
      :loading="loading"
      :pagination="false"
      :toolbar="false"
      :virtual-scroll="true"
      :layout-table="{ fill: false, height: 520 }"
      :settings="{ border: true }"
      table-id="device-vehicles"
      row-key="deviceVehicleId"
    >
      <template #col-listType="{ row }">
        {{ listTypeText(row.deviceVehicleListType as string | undefined) }}
      </template>
      <template #col-device="{ row }">
        {{ deviceName(row.deviceVehicleDeviceId as string | undefined) }}
      </template>
      <template #col-validity="{ row }">
        {{ row.deviceVehicleValidFrom || '—' }} ~ {{ row.deviceVehicleValidTo || '—' }}
      </template>
      <template #col-actions="{ row }">
        <ReButton layout="square" icon="Edit" tip="编辑车辆" aria-label="编辑车辆" type="primary" @click="openVehicle(row as Record<string, any>)" />
        <ReButton layout="square" icon="Calendar" tip="续期" aria-label="续期" type="success" @click="openRenew(row as Record<string, any>)" />
        <ReButton layout="square" icon="Delete" tip="删除车辆" aria-label="删除车辆" type="danger" @click="removeVehicle(row as Record<string, any>)" />
      </template>
    </ReTable>

    <el-dialog v-model="vehicleDialog.visible" :title="vehicleDialog.id ? '编辑车辆' : '新增车辆'" width="560px">
      <el-form :model="vehicleDialog.form" label-width="90px">
        <ReFormItem label="车牌号" required>
          <el-input v-model="vehicleDialog.form.deviceVehiclePlateNo" />
        </ReFormItem>
        <ReFormItem label="车牌颜色">
          <el-select v-model="vehicleDialog.form.deviceVehiclePlateColor" style="width: 100%">
            <ReOption label="蓝" value="蓝" />
            <ReOption label="黄" value="黄" />
            <ReOption label="绿" value="绿" />
            <ReOption label="白" value="白" />
            <ReOption label="黑" value="黑" />
          </el-select>
        </ReFormItem>
        <ReFormItem label="车辆类型">
          <el-input v-model="vehicleDialog.form.deviceVehicleType" placeholder="小型车 / 大型车 / 新能源" />
        </ReFormItem>
        <ReFormItem label="对应设备">
          <el-select
            v-model="vehicleDialog.form.deviceVehicleDeviceId"
            placeholder="选择车闸所在设备"
            clearable
            filterable
            style="width: 100%"
          >
            <ReOption v-for="d in deviceOptions" :key="d.value" :label="d.label" :value="d.value" />
          </el-select>
        </ReFormItem>
        <ReFormItem label="车牌所属">
          <el-input v-model="vehicleDialog.form.deviceVehicleBelonging" placeholder="单位 / 车场" />
        </ReFormItem>
        <ReFormItem label="车主">
          <el-input v-model="vehicleDialog.form.deviceVehicleOwnerName" />
        </ReFormItem>
        <ReFormItem label="电话">
          <el-input v-model="vehicleDialog.form.deviceVehicleOwnerPhone" />
        </ReFormItem>
        <ReFormItem label="名单类型">
          <el-select v-model="vehicleDialog.form.deviceVehicleListType" style="width: 100%">
            <ReOption label="普通" value="normal" />
            <ReOption label="白名单" value="white" />
            <ReOption label="黑名单" value="black" />
          </el-select>
        </ReFormItem>
        <ReFormItem label="有效期">
          <ReDatePicker
            v-model="vehicleDialog.range"
            type="datetimerange"
            start-placeholder="开始"
            end-placeholder="结束"
            value-format="YYYY-MM-DD HH:mm:ss"
            style="width: 100%"
          />
        </ReFormItem>
        <ReFormItem label="备注">
          <el-input v-model="vehicleDialog.form.deviceVehicleRemark" type="textarea" />
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton @click="vehicleDialog.visible = false">取消</ReButton>
        <ReButton type="primary" :loading="saving" @click="saveVehicle">保存</ReButton>
      </template>
    </el-dialog>

    <el-dialog v-model="renewDialog.visible" title="车辆续期" width="460px">
      <el-form label-width="90px">
        <ReFormItem label="车牌号">{{ renewDialog.plateNo }}</ReFormItem>
        <ReFormItem label="当前到期">{{ renewDialog.currentValidTo || '—' }}</ReFormItem>
        <ReFormItem label="续期月数">
          <el-select v-model="renewDialog.months" style="width: 100%" :disabled="!!renewDialog.validTo">
            <ReOption label="1 个月" :value="1" />
            <ReOption label="3 个月" :value="3" />
            <ReOption label="6 个月" :value="6" />
            <ReOption label="12 个月" :value="12" />
            <ReOption label="24 个月" :value="24" />
          </el-select>
        </ReFormItem>
        <ReFormItem label="指定到期">
          <ReDatePicker
            v-model="renewDialog.validTo"
            type="datetime"
            placeholder="不填则按月顺延"
            value-format="YYYY-MM-DD HH:mm:ss"
            style="width: 100%"
            clearable
          />
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton @click="renewDialog.visible = false">取消</ReButton>
        <ReButton type="primary" :loading="saving" @click="submitRenew">确认续期</ReButton>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
/**
 * 车辆管理页：只负责车闸车辆档案，过车记录在独立菜单。
 *
 * @author CH
 * @since 4.0.0.52
 */
import { onMounted, reactive, ref, computed } from 'vue'
import { ElMessage } from 'element-plus'
import { message } from '@repo/core'
import { deviceApi } from '../api/deviceApi'
import { ReOption, ReFormItem } from '@repo/ui/re-kit'
import ReButton from '@repo/ui/re-button'
import ReDatePicker from '@repo/ui/re-date-picker'
import ReErrorBar from '@repo/ui/re-error-bar'
import ReTable from '@repo/ui/re-table'
import type { ReTableColumn } from '@repo/ui/re-table'

const loading = ref(false)
const saving = ref(false)
/** 车辆列表加载失败文案（空串表示正常）；失败时常驻错误条而非空表 */
const loadError = ref('')
const keyword = ref('')
const deviceFilter = ref('')
const vehicles = ref<Record<string, any>[]>([])
const deviceOptions = ref<Array<{ value: string; label: string }>>([])

/** 全量行经 ReTable 统一宽类型入口；与原 el-table 同一份数据，不做分页截断 */
const tableRows = computed(() => vehicles.value as unknown as Array<Record<string, unknown>>)

/** 列定义与原 el-table 逐列对齐；操作列三枚方形按钮固定 150px */
const columns: ReTableColumn[] = [
  { prop: 'deviceVehiclePlateNo', label: '车牌号', minWidth: 120 },
  { prop: 'deviceVehiclePlateColor', label: '车牌颜色', width: 100 },
  { prop: 'deviceVehicleType', label: '车辆类型', width: 110 },
  { prop: 'deviceVehicleOwnerName', label: '车主', width: 110 },
  { prop: 'deviceVehicleOwnerPhone', label: '电话', width: 130 },
  { prop: 'listType', label: '名单', slot: 'listType', width: 90 },
  { prop: 'device', label: '对应设备', slot: 'device', minWidth: 160 },
  { prop: 'deviceVehicleBelonging', label: '车牌所属', minWidth: 140 },
  { prop: 'validity', label: '有效期', slot: 'validity', minWidth: 180 },
  { prop: 'actions', label: '操作', slot: 'actions', width: 150, fixed: 'right', align: 'right' },
]

const vehicleDialog = reactive<{
  visible: boolean
  id: string
  form: Record<string, any>
  range: [string, string] | null
}>({ visible: false, id: '', form: {}, range: null })

const renewDialog = reactive<{
  visible: boolean
  id: string
  plateNo: string
  currentValidTo: string
  months: number
  validTo: string
}>({ visible: false, id: '', plateNo: '', currentValidTo: '', months: 12, validTo: '' })

const listTypeText = (value?: string) =>
  value === 'white' ? '白名单' : value === 'black' ? '黑名单' : '普通'

const deviceName = (id?: string) =>
  deviceOptions.value.find((d) => d.value === id)?.label ?? (id || '—')

const rowsOf = (page: any): Record<string, any>[] => page?.records ?? page?.data ?? []

async function loadDevices() {
  try {
    const list = (await deviceApi.listIndex()) as Array<Record<string, any>>
    deviceOptions.value = list.map((d) => ({
      value: d.deviceInfoId,
      label: `${d.deviceInfoName || d.deviceInfoCode || d.deviceInfoId}${d.deviceInfoVendor ? `（${d.deviceInfoVendor}）` : ''}`
    }))
  } catch {
    deviceOptions.value = []
  }
}

async function loadVehicles() {
  loading.value = true
  loadError.value = ''
  try {
    const page = await deviceApi.pageVehicles({ page: 1, size: 500, keyword: keyword.value })
    const rows = rowsOf(page)
    vehicles.value = deviceFilter.value
      ? rows.filter((r) => r.deviceVehicleDeviceId === deviceFilter.value)
      : rows
  } catch (e: any) {
    loadError.value = '加载车辆列表失败：' + (e?.message ?? '未知错误')
  } finally {
    loading.value = false
  }
}

function openVehicle(row?: Record<string, any>) {
  vehicleDialog.id = row?.deviceVehicleId ?? ''
  vehicleDialog.form = row
    ? { ...row }
    : { deviceVehicleListType: 'normal', deviceVehiclePlateColor: '蓝' }
  vehicleDialog.range = row?.deviceVehicleValidFrom && row?.deviceVehicleValidTo
    ? [row.deviceVehicleValidFrom, row.deviceVehicleValidTo]
    : null
  vehicleDialog.visible = true
}

async function saveVehicle() {
  if (!vehicleDialog.form.deviceVehiclePlateNo) {
    ElMessage.warning('请填写车牌号')
    return
  }
  vehicleDialog.form.deviceVehicleValidFrom = vehicleDialog.range?.[0] ?? null
  vehicleDialog.form.deviceVehicleValidTo = vehicleDialog.range?.[1] ?? null
  saving.value = true
  try {
    if (vehicleDialog.id) {
      await deviceApi.updateVehicle(vehicleDialog.id, vehicleDialog.form)
    } else {
      await deviceApi.addVehicle(vehicleDialog.form)
    }
    ElMessage.success('已保存')
    vehicleDialog.visible = false
    await loadVehicles()
  } catch (e: any) {
    ElMessage.error(e?.message ?? '保存失败')
  } finally {
    saving.value = false
  }
}

async function removeVehicle(row: Record<string, any>) {
  await message.confirm(`删除车辆「${row.deviceVehiclePlateNo}」？`, '确认')
  await deviceApi.deleteVehicle(row.deviceVehicleId)
  ElMessage.success('已删除')
  await loadVehicles()
}

function openRenew(row: Record<string, any>) {
  renewDialog.id = row.deviceVehicleId
  renewDialog.plateNo = row.deviceVehiclePlateNo
  renewDialog.currentValidTo = row.deviceVehicleValidTo || ''
  renewDialog.months = 12
  renewDialog.validTo = ''
  renewDialog.visible = true
}

async function submitRenew() {
  saving.value = true
  try {
    await deviceApi.renewVehicle(renewDialog.id, {
      months: renewDialog.validTo ? undefined : renewDialog.months,
      validTo: renewDialog.validTo || undefined
    })
    ElMessage.success('续期成功')
    renewDialog.visible = false
    await loadVehicles()
  } catch (e: any) {
    ElMessage.error(e?.message ?? '续期失败')
  } finally {
    saving.value = false
  }
}

onMounted(() => {
  void loadDevices()
  void loadVehicles()
})
</script>

<style scoped>
.dvv {
  padding: 16px;
}
.dvv-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}
.dvv-title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
}
.dvv-sub {
  margin: 4px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.dvv-bar {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-bottom: 12px;
  flex-wrap: wrap;
}
</style>
