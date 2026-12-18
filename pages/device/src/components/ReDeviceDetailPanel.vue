<template>
  <div class="ddp">
    <header class="ddp__head">
      <div class="ddp__ident">
        <div class="ddp__title-row">
          <span class="ddp__name" :title="device?.deviceInfoName">{{ device?.deviceInfoName || '设备名称' }}</span>
          <DeviceStatusPulse :online="device?.deviceInfoOnline" />
        </div>
        <div class="ddp__sub">
          {{ device?.deviceInfoCode || device?.deviceInfoSerial || device?.deviceInfoIp || '无' }}
        </div>
      </div>
      <div class="ddp__actions">
        <ReButton size="small" @click="editDevice">编辑</ReButton>
        <ReButton size="small" @click="refreshStatus">刷新状态</ReButton>
        <ReButton size="small" type="primary" @click="reconnect">重连</ReButton>
        <ReButton size="small" type="danger" plain @click="removeRemote">从厂商平台删除</ReButton>
      </div>
    </header>

    <div v-if="device" class="ddp__body">
      <el-tabs v-model="activeTab" class="device-tabs">
        <el-tab-pane v-if="tabKeys.includes('overview')" label="概览" name="overview">
          <ReDescriptions :column="3" border size="small">
            <ReDescriptionsItem label="设备编码">
              <span class="inline-flex items-center gap-1">
                {{ device.deviceInfoCode || '无' }}
                <ReButton
                  v-if="device.deviceInfoCode"
                  link
                  size="small"
                  @click="copy(device.deviceInfoCode)"
                >
                  复制
                </ReButton>
              </span>
            </ReDescriptionsItem>
            <ReDescriptionsItem label="厂商 / 型号">
              {{ vendorName(device.deviceInfoVendor) }} / {{ device.deviceInfoModel || '无' }}
            </ReDescriptionsItem>
            <ReDescriptionsItem label="状态">
              <ReTag :type="statusMeta(device.deviceInfoStatus).type" size="small" effect="plain">
                {{ statusMeta(device.deviceInfoStatus).label }}
              </ReTag>
            </ReDescriptionsItem>
            <ReDescriptionsItem label="分类 / 小类">
              {{ getCategoryLabel(device.deviceInfoCategory) }} / {{ device.deviceInfoSubCategory || '无' }}
            </ReDescriptionsItem>
            <ReDescriptionsItem label="IP / 端口">
              {{ device.deviceInfoIp ? `${device.deviceInfoIp}:${device.deviceInfoPort}` : '平台接入' }}
            </ReDescriptionsItem>
            <ReDescriptionsItem label="序列号 / 固件">
              {{ device.deviceInfoSerial || '无' }} / {{ device.deviceInfoFirmware || '无' }}
            </ReDescriptionsItem>
            <ReDescriptionsItem label="通道数">{{ device.deviceInfoChannelCount ?? 0 }}</ReDescriptionsItem>
            <ReDescriptionsItem label="责任人">
              {{ device.deviceInfoOwnerName || '未填写' }}
              <span v-if="ownerSubText(device)" class="text-el-text-secondary">
                （{{ ownerSubText(device) }}）
              </span>
            </ReDescriptionsItem>
            <ReDescriptionsItem label="来源">{{ sourceLabel(device.deviceInfoSource) }}</ReDescriptionsItem>
            <ReDescriptionsItem label="位置">
              <button v-if="hasLocation(device)" class="text-el-primary text-left" @click="openMap">
                {{ formatCoord(device.deviceInfoLatitude, device.deviceInfoLongitude) }}
                <div class="text-xs text-el-text-secondary">{{ device.deviceInfoAddress || '打开地图' }}</div>
              </button>
              <span v-else class="text-el-text-secondary">未定位</span>
            </ReDescriptionsItem>
            <ReDescriptionsItem label="区域/楼层">{{ device.deviceInfoArea || '无' }}</ReDescriptionsItem>
            <ReDescriptionsItem label="标签">{{ device.deviceInfoTags || '无' }}</ReDescriptionsItem>
            <ReDescriptionsItem label="最后在线">
              <span :title="formatDateTimeFull(device.deviceInfoLastOnlineAt)">
                {{ formatRelative(device.deviceInfoLastOnlineAt) }}
              </span>
            </ReDescriptionsItem>
            <ReDescriptionsItem label="最后离线">
              <span :title="formatDateTimeFull(device.deviceInfoLastOfflineAt)">
                {{ formatRelative(device.deviceInfoLastOfflineAt) }}
              </span>
            </ReDescriptionsItem>
            <ReDescriptionsItem label="离线阈值">
              <span class="inline-flex items-center gap-1">
                {{ device.deviceInfoOfflineThreshold ?? '使用默认' }} 秒
                <ReButton link size="small" @click="openThresholdDialog">修改</ReButton>
              </span>
            </ReDescriptionsItem>
            <ReDescriptionsItem label="安装 / 维保">
              {{ device.deviceInfoInstallAt || '无' }} / {{ device.deviceInfoWarrantyEnd || '无' }}
            </ReDescriptionsItem>
            <ReDescriptionsItem label="创建时间">{{ formatDateTime(device.createTime) }}</ReDescriptionsItem>
            <ReDescriptionsItem label="更新时间">{{ formatDateTime(device.updateTime) }}</ReDescriptionsItem>
          </ReDescriptions>
          <div class="mt-4">
            <ReTimeline title="设备时间线" :items="timeline" />
          </div>
          <div v-if="device.deviceInfoRemark" class="mt-3 text-sm text-el-text-secondary">
            备注：{{ device.deviceInfoRemark }}
          </div>
        </el-tab-pane>

        <el-tab-pane v-if="tabKeys.includes('map')" label="地图" name="map">
          <ReMap :devices="mapDevices" @select="onMapSelect" />
        </el-tab-pane>

        <el-tab-pane v-if="tabKeys.includes('metrics')" label="指标" name="metrics">
          <ReDeviceMetricPanel :device-id="device.deviceInfoId" />
        </el-tab-pane>

        <el-tab-pane label="通道" name="channel">
          <ReChannelManager :device-id="device.deviceInfoId" />
        </el-tab-pane>

        <el-tab-pane label="视频" name="video">
          <div class="flex gap-4">
            <div class="flex-1 min-w-0">
              <ReVideo
                :url="videoUrl"
                :protocol="videoProtocol"
                :channel="currentChannel"
                :gateway="RTSP_GATEWAY"
                class="rounded-xl overflow-hidden bg-black aspect-video"
                @error="onVideoError"
              />
              <div class="flex flex-wrap items-center gap-2 mt-3">
                <el-select v-model="currentChannel" placeholder="通道" style="width: 130px" @change="reloadStream">
                  <ReOption
                    v-for="ch in channelOptions"
                    :key="ch.no"
                    :label="ch.name"
                    :value="ch.no"
                  />
                </el-select>
                <ReRadioGroup v-model="streamType" size="small" @change="reloadStream">
                  <ReRadioButton label="main">主码流</ReRadioButton>
                  <ReRadioButton label="sub">子码流</ReRadioButton>
                </ReRadioGroup>
                <el-select v-model="videoProtocol" placeholder="协议" style="width: 105px" @change="reloadStream">
                  <ReOption label="HLS" value="hls" />
                  <ReOption label="FLV" value="flv" />
                  <ReOption label="RTSP" value="rtsp" />
                </el-select>
                <ReButton type="primary" plain :disabled="!playable" @click="reloadStream">
                  <el-icon class="mr-1"><Refresh /></el-icon>刷新
                </ReButton>
                <ReButton type="primary" plain :disabled="!playable" @click="openMultiView">
                  <el-icon class="mr-1"><Grid /></el-icon>多路
                </ReButton>
              </div>

              <!-- 录像回放：按通道 + 时间窗查录像文件，取 HLS 回放地址复用上方播放器 -->
              <ReDivider content-position="left">录像回放</ReDivider>
              <div class="flex flex-wrap items-center gap-2">
                <el-select v-model="playbackChannel" placeholder="通道" style="width: 130px">
                  <ReOption v-for="ch in channelOptions" :key="ch.no" :label="ch.name" :value="ch.no" />
                </el-select>
                <ReDatePicker
                  v-model="playbackRange"
                  type="datetimerange"
                  style="width: 340px"
                  range-separator="至"
                  start-placeholder="开始时间"
                  end-placeholder="结束时间"
                  value-format="YYYY-MM-DD HH:mm:ss"
                />
                <ReButton type="primary" plain :loading="recordsLoading" @click="loadRecordFiles">
                  <el-icon class="mr-1"><Search /></el-icon>查询录像
                </ReButton>
              </div>
              <ReTable
                :data="recordFileRows"
                :columns="recordFileColumns"
                :pagination="false"
                :toolbar="false"
                :virtual-scroll="true"
                :layout-table="{ fill: false, height: 220 }"
                :settings="{ size: 'small' }"
                class="mt-2"
                table-id="device-detail-record-files"
                empty-text="没有录像文件，请先按时间窗查询"
              >
                <template #col-size="{ row }">{{ formatRecordSize((row as unknown as RecordFileItem).size) }}</template>
                <template #col-actions="{ row }">
                  <ReButton layout="square" type="primary" icon="VideoPlay" tip="回放" :disabled="!playable" @click="playRecord(row as unknown as RecordFileItem)" />
                </template>
              </ReTable>
            </div>
          </div>
        </el-tab-pane>

        <el-tab-pane label="云台" name="ptz">
          <RePtzControl
            :presets="presets"
            :zoom="zoom"
            :focus="focus"
            @move="ptzControl"
            @zoom="(v: number) => (zoom = v)"
            @focus="(v: number) => (focus = v)"
            @add-preset="addPreset"
            @call-preset="callPreset"
            @delete-preset="deletePreset"
          />
        </el-tab-pane>

        <el-tab-pane label="门禁" name="access">
          <ReAccessPanel
            :doors="device.doors || []"
            :events="accessEvents"
            @unlock="remoteUnlock"
            @grant="openGrantDialog"
            @refresh="fetchAccessEvents"
          />
        </el-tab-pane>

        <el-tab-pane label="车闸" name="barrier">
          <div class="ddp-barrier-head">
            <span class="ddp-barrier-title">车闸点位</span>
            <div class="ddp-barrier-actions">
              <ReButton size="small" @click="loadBarriers">刷新</ReButton>
              <ReButton size="small" type="primary" @click="openGateDialog()">新增车闸</ReButton>
            </div>
          </div>
          <ReTable
            :data="barrierRows"
            :columns="barrierColumns"
            :loading="barrierLoading"
            :pagination="false"
            :toolbar="false"
            :virtual-scroll="true"
            :layout-table="{ fill: false, height: 260 }"
            :settings="{ border: true, size: 'small' }"
            table-id="device-detail-barriers"
            :empty-text="barrierLoading ? '正在加载车闸点位…' : '该设备暂无车闸点位'"
          >
            <template #col-direction="{ row }">{{ barrierDirectionText(String((row as Record<string, unknown>).deviceBarrierGateDirection ?? '')) }}</template>
            <template #col-status="{ row }">{{ gateStatusText(String((row as Record<string, unknown>).deviceBarrierGateStatus ?? '')) }}</template>
            <template #col-actions="{ row }">
              <ReButton layout="square" type="primary" icon="EditPen" tip="编辑" @click="openGateDialog(row as Record<string, unknown>)" />
              <ReButton layout="square" type="danger" icon="Delete" tip="删除" @click="removeGate(row as Record<string, unknown>)" />
            </template>
          </ReTable>
          <ReDivider content-position="left">该设备过车记录</ReDivider>
          <ReTable
            :data="barrierPassRows"
            :columns="barrierPassColumns"
            :loading="barrierLoading"
            :pagination="false"
            :toolbar="false"
            :virtual-scroll="true"
            :layout-table="{ fill: false, height: 260 }"
            :settings="{ border: true, size: 'small' }"
            table-id="device-detail-barrier-passes"
            empty-text="暂无过车记录"
          >
            <template #col-direction="{ row }">{{ passDirectionText(String((row as Record<string, unknown>).deviceVehiclePassDirection ?? '')) }}</template>
          </ReTable>
        </el-tab-pane>

        <el-tab-pane label="事件" name="events">
          <ReEventPanel
            :events="events"
            :filter="eventFilter"
            :realtime="eventRealtime"
            @query="fetchEvents"
            @update:filter="(v: any) => (eventFilter = v)"
            @update:realtime="(v: boolean) => (eventRealtime = v)"
          />
        </el-tab-pane>
      </el-tabs>
    </div>

    <el-dialog
      v-model="gateDialogVisible"
      :title="gateForm.id ? '编辑车闸' : '新增车闸'"
      width="460px"
      append-to-body
    >
      <el-form label-width="80px">
        <ReFormItem label="车闸名称" required>
          <el-input v-model="gateForm.name" maxlength="64" placeholder="如：东门入口道闸" />
        </ReFormItem>
        <ReFormItem label="方向">
          <el-select v-model="gateForm.direction" style="width: 100%">
            <ReOption label="入口" value="in" />
            <ReOption label="出口" value="out" />
            <ReOption label="双向" value="both" />
          </el-select>
        </ReFormItem>
        <ReFormItem label="通道号">
          <el-input-number
            v-model="gateForm.channelNo"
            :min="1"
            :max="999"
            controls-position="right"
            style="width: 100%"
          />
        </ReFormItem>
        <ReFormItem label="状态">
          <el-select v-model="gateForm.status" style="width: 100%">
            <ReOption label="开启" value="open" />
            <ReOption label="关闭" value="closed" />
            <ReOption label="离线" value="offline" />
            <ReOption label="未知" value="unknown" />
          </el-select>
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton @click="gateDialogVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="gateSaving" @click="saveGate">保存</ReButton>
      </template>
    </el-dialog>

    <ReMultiVideo
      v-model="multiViewVisible"
      :layout="multiLayout"
      :urls="multiUrls"
      :channels="multiChannels"
      :channel-list="channelListForMulti"
      :gateway="RTSP_GATEWAY"
      @update:layout="(v: number) => (multiLayout = v)"
      @channel-change="onMultiChannelChange"
    />

    <!-- 离线阈值编辑：0 = 跟随厂商默认（后端口径 <=0 回落厂商默认） -->
    <el-dialog v-model="thresholdVisible" title="离线检测阈值" width="420px" append-to-body>
      <div class="ddp-threshold">
        <span class="ddp-threshold__label">阈值（秒）</span>
        <el-input-number v-model="thresholdValue" :min="0" :max="86400" :step="30" step-strictly style="width: 100%" />
        <p class="ddp-threshold__hint">设备超过该秒数无心跳即按离线处理；0 = 跟随厂商默认。后端实际生效区间为 30 ~ 3600 秒。</p>
      </div>
      <template #footer>
        <ReButton @click="thresholdVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="thresholdSaving" @click="saveThreshold">保存</ReButton>
      </template>
    </el-dialog>

    <!-- 门禁授权下发：选人员 + 当前门，走 POST /access/grant（设备不在线后端会拒绝） -->
    <el-dialog v-model="grantVisible" :title="`下发门禁授权${grantDoor ? ' · ' + grantDoor.deviceDoorName : ''}`" width="460px" append-to-body>
      <div class="ddp-grant">
        <span class="ddp-grant__label">授权人员</span>
        <el-select
          v-model="grantPersonId"
          filterable
          placeholder="选择要授权的人员"
          style="width: 100%"
          :loading="grantLoadingPersons"
        >
          <ReOption
            v-for="p in grantPersons"
            :key="p.devicePersonId || p.devicePersonExternalId"
            :label="`${p.devicePersonName}${p.devicePersonExternalId ? '（' + p.devicePersonExternalId + '）' : ''}`"
            :value="p.devicePersonExternalId || p.devicePersonId || ''"
          />
        </el-select>
        <span class="ddp-grant__label">授权门</span>
        <el-input :model-value="grantDoor ? `${grantDoor.deviceDoorName}（门号 ${grantDoor.deviceDoorNo}）` : ''" disabled />
        <p class="ddp-grant__hint">
          人员取自人员台账（厂商侧 ID 下发）；设备不在线时后端会拒绝下发，请先让设备上线。
        </p>
      </div>
      <template #footer>
        <ReButton @click="grantVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="grantSaving" @click="submitGrant">下发授权</ReButton>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
/**
 * 设备详情面板
 *
 * 抽屉（ReDeviceDetailDrawer）与工作区页签（设备详情 tab）共用同一份内容：
 * 概览 / 地图 / 通道 / 视频 / 云台 / 门禁 / 事件。
 *
 * @author CH
 * @since 4.0.0.42
 */
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { message } from '@repo/core'
import { ElMessageBox } from 'element-plus'
import { Grid, Refresh, Search } from '@element-plus/icons-vue'
import ReVideo from '../components/ReVideo.vue'
import ReMultiVideo from '../components/ReMultiVideo.vue'
import RePtzControl from '../components/RePtzControl.vue'
import ReAccessPanel from '../components/ReAccessPanel.vue'
import ReEventPanel from '../components/ReEventPanel.vue'
import ReTimeline from '../components/ReTimeline.vue'
import ReMap from '../components/ReMap.vue'
import ReChannelManager from '../components/ReChannelManager.vue'
import ReDeviceMetricPanel from '../components/ReDeviceMetricPanel.vue'
import DeviceStatusPulse from '../components/DeviceStatusPulse.vue'
import { RTSP_GATEWAY } from '../utils/streamConfig'
import { deviceApi } from '../api/deviceApi'
import type { DeviceChannel } from '../types/device'
import { detailTabKeys, isPlayable } from '../utils/deviceCapability'
import { getCategoryLabel } from '../utils/deviceCategory'
import {
  copyText,
  formatCoord,
  formatDateTime,
  formatDateTimeFull,
  formatRelative,
  hasLocation,
  mapLinks,
  ownerSubText,
  sourceLabel,
  statusMeta
} from '../utils/deviceFormat'
import type {
  AccessEvent,
  DeviceDoor,
  DeviceEvent,
  DeviceInfo,
  DevicePerson,
  DeviceVendorDescriptor,
  Preset,
  TimelineItem
} from '../types/device'
import { ReRadioGroup, ReRadioButton, ReDescriptions, ReDescriptionsItem, ReOption, ReDivider, ReFormItem } from '@repo/ui/re-kit';
import ReButton from '@repo/ui/re-button'
import ReTag from '@repo/ui/re-tag'
import ReDatePicker from '@repo/ui/re-date-picker'
import ReTable from '@repo/ui/re-table'
import type { ReTableColumn } from '@repo/ui/re-table'

const props = defineProps<{
  device: DeviceInfo | null
  devices: DeviceInfo[]
  vendors: DeviceVendorDescriptor[]
}>()

const emit = defineEmits<{
  (e: 'edit', device: DeviceInfo): void
  (e: 'refreshed'): void
}>()

/** 录像文件（后端 RecordFile：fileId / channelId / startTime / endTime / size） */
interface RecordFileItem {
  fileId?: string
  channelId?: number | string
  startTime?: string
  endTime?: string
  size?: number
}

const activeTab = ref('overview')

/** 车闸点位 */
const barriers = ref<Record<string, any>[]>([])
/** 当前设备的过车记录 */
const barrierPasses = ref<Record<string, any>[]>([])
/** 车闸加载中 */
const barrierLoading = ref(false)

/** ReTable 统一宽类型入口（与原 el-table 同一份静态数据，不做分页截断） */
const recordFileRows = computed<Array<Record<string, unknown>>>(
  () => recordFiles.value as unknown as Array<Record<string, unknown>>
)
const barrierRows = computed<Array<Record<string, unknown>>>(
  () => barriers.value as unknown as Array<Record<string, unknown>>
)
const barrierPassRows = computed<Array<Record<string, unknown>>>(
  () => barrierPasses.value as unknown as Array<Record<string, unknown>>
)

/** 录像文件列定义与原 el-table 逐列对齐 */
const recordFileColumns: ReTableColumn[] = [
  { prop: 'startTime', label: '开始时间', minWidth: 160 },
  { prop: 'endTime', label: '结束时间', minWidth: 160 },
  { prop: 'size', label: '大小', slot: 'size', width: 110 },
  { prop: 'actions', label: '操作', slot: 'actions', width: 80, fixed: 'right' },
]

/** 车闸点位列定义与原 el-table 逐列对齐 */
const barrierColumns: ReTableColumn[] = [
  { prop: 'deviceBarrierGateName', label: '车闸名称', minWidth: 140 },
  { prop: 'deviceBarrierGateDirection', label: '方向', slot: 'direction', width: 90 },
  { prop: 'deviceBarrierGateChannelNo', label: '通道号', width: 80 },
  { prop: 'deviceBarrierGateStatus', label: '状态', slot: 'status', width: 90 },
  { prop: 'actions', label: '操作', slot: 'actions', width: 120, fixed: 'right' },
]

/** 过车记录列定义与原 el-table 逐列对齐 */
const barrierPassColumns: ReTableColumn[] = [
  { prop: 'deviceVehiclePassPlateNo', label: '车牌号', minWidth: 120 },
  { prop: 'deviceVehiclePassDirection', label: '方向', slot: 'direction', width: 80 },
  { prop: 'deviceVehiclePassTime', label: '过车时间', minWidth: 170 },
]
/** 车闸编辑弹窗是否可见 */
const gateDialogVisible = ref(false)
/** 车闸保存中 */
const gateSaving = ref(false)
/** 车闸编辑表单 */
const gateForm = reactive({
  id: '',
  name: '',
  direction: 'in',
  channelNo: 1,
  status: 'closed'
})

/** 车闸方向文案 */
function barrierDirectionText(value?: string): string {
  if (value === 'in') return '入口'
  if (value === 'out') return '出口'
  if (value === 'both') return '双向'
  return '—'
}

/** 车闸状态文案 */
function gateStatusText(value?: string): string {
  if (value === 'open') return '开启'
  if (value === 'closed') return '关闭'
  if (value === 'offline') return '离线'
  return '未知'
}

/**
 * 这台设备该显示哪些页签。
 *
 * <p>按厂商能力位 + 设备大类收敛：门禁不会出现云台，报警主机不会出现视频，
 * 摄像头才有视频 / 云台。设备切换时若当前页签不再可用，回到概览，
 * 避免 el-tabs 停在一个不存在的 pane 上显示空白。</p>
 */
const tabKeys = computed(() => detailTabKeys(props.device, props.vendors))

/** 能不能出画面（决定「多路 / 播放」这类入口是否可点） */
const playable = computed(() => isPlayable(props.device, props.vendors))

const videoUrl = ref('')
const videoProtocol = ref<'hls' | 'flv' | 'rtsp'>('hls')
const streamType = ref<'main' | 'sub'>('main')
const currentChannel = ref(1)
const channels = ref<{ no: number; name: string }[]>([])
const multiViewVisible = ref(false)
const multiLayout = ref(4)
const multiChannels = ref<number[]>([])
const multiUrls = ref<string[]>([])
/** 录像回放：通道 / 时间窗 / 录像文件列表 */
const playbackChannel = ref(1)
const playbackRange = ref<[string, string] | null>(null)
const recordsLoading = ref(false)
const recordFiles = ref<RecordFileItem[]>([])
/** 离线阈值编辑弹窗 */
const thresholdVisible = ref(false)
const thresholdSaving = ref(false)
const thresholdValue = ref(0)
const zoom = ref(50)
const focus = ref(50)
const presets = ref<Preset[]>([])
const accessEvents = ref<AccessEvent[]>([])
const events = ref<DeviceEvent[]>([])
const eventFilter = ref<{ type: string; dateRange: any }>({ type: '', dateRange: null })
const eventRealtime = ref(true)

/** 过车方向文案 */
function passDirectionText(value?: string): string {
  if (value === 'in') return '入场'
  if (value === 'out') return '出场'
  return '—'
}

const mapDevices = computed(() => {
  if (!props.device) return props.devices
  return [props.device, ...props.devices.filter((item) => item.deviceInfoId !== props.device?.deviceInfoId)]
})

const channelOptions = computed(() => {
  if (channels.value.length) return channels.value
  const count = Math.max(props.device?.deviceInfoChannelCount || 1, 1)
  return Array.from({ length: count }, (_, index) => ({
    no: index + 1,
    name: `通道 ${index + 1}`
  }))
})

const channelListForMulti = computed<DeviceChannel[]>(() =>
  channelOptions.value.map((ch: { no: number; name: string }) => ({
    deviceChannelNo: ch.no,
    deviceChannelName: ch.name
  })) as unknown as DeviceChannel[]
)

const timeline = computed<TimelineItem[]>(() => {
  const device = props.device
  if (!device) return []
  const items: TimelineItem[] = []
  if (device.createTime) {
    items.push({ id: 'created', time: formatDateTime(device.createTime), type: 'primary', content: '设备录入' })
  }
  if (device.deviceInfoLastOnlineAt) {
    items.push({ id: 'online', time: formatDateTime(device.deviceInfoLastOnlineAt), type: 'success', content: '设备上线' })
  }
  if (device.deviceInfoLastOfflineAt) {
    items.push({ id: 'offline', time: formatDateTime(device.deviceInfoLastOfflineAt), type: 'warning', content: '设备离线' })
  }
  return items
})

function vendorName(vendor?: string): string {
  return props.vendors.find((item) => item.vendor === vendor)?.name || vendor || '无'
}

function editDevice() {
  if (props.device) emit('edit', props.device)
}

async function copy(text?: string) {
  const ok = await copyText(text)
  ok ? message.success('已复制') : message.warning('复制失败，请手动选择')
}

function openMap() {
  if (!props.device) return
  const link = mapLinks(props.device)[0]
  if (link) window.open(link.url, '_blank', 'noopener,noreferrer')
}

function onMapSelect(device: DeviceInfo) {
  if (device.deviceInfoId !== props.device?.deviceInfoId) {
    emit('edit', device)
  }
}

async function loadChannels() {
  if (!props.device) return
  try {
    const res = (await deviceApi.listChannels(props.device.deviceInfoId)) as any[]
    channels.value = (res || []).map((item) => ({
      no: item.deviceChannelNo,
      name: item.deviceChannelName || `通道 ${item.deviceChannelNo}`
    }))
  } catch {
    channels.value = []
  }
  currentChannel.value = channels.value[0]?.no || 1
  playbackChannel.value = currentChannel.value
}

async function reloadStream() {
  if (!props.device) return
  try {
    const res = await deviceApi.getVideoStream(
      props.device.deviceInfoId,
      currentChannel.value,
      videoProtocol.value,
      streamType.value
    )
    videoUrl.value = String(res || '')
    if (!videoUrl.value) message.warning('后端未返回播放地址，请检查平台账号配置')
  } catch (err: unknown) {
    videoUrl.value = ''
    message.error('获取视频流失败: ' + ((err as any)?.response?.data?.message || (err as Error)?.message || '未知错误'))
  }
}

function onVideoError(err: unknown) {
  message.error('视频播放失败: ' + ((err as Error)?.message || '未知错误'))
}

/** 字节数 → 可读大小 */
function formatRecordSize(size?: number): string {
  if (!size || size <= 0) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = size
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`
}

/** 查询录像文件列表（GET /video/records，按当前设备 + 通道 + 时间窗） */
async function loadRecordFiles() {
  if (!props.device) return
  if (!playbackRange.value?.[0] || !playbackRange.value?.[1]) {
    message.warning('请先选择录像查询时间范围')
    return
  }
  recordsLoading.value = true
  try {
    const res = (await deviceApi.queryVideoRecords(
      props.device.deviceInfoId,
      playbackChannel.value,
      playbackRange.value[0],
      playbackRange.value[1]
    )) as RecordFileItem[]
    recordFiles.value = res || []
    if (!recordFiles.value.length) message.info('该时间窗内没有录像文件')
  } catch (err: unknown) {
    recordFiles.value = []
    message.error('查询录像失败: ' + ((err as any)?.response?.data?.message || (err as Error)?.message || '未知错误'))
  } finally {
    recordsLoading.value = false
  }
}

/** 回放一段录像：取 HLS 回放地址，复用上方播放器（切回实时点「刷新」即可） */
async function playRecord(row: RecordFileItem) {
  if (!props.device) return
  if (!row.startTime || !row.endTime) {
    message.warning('该录像缺少起止时间，无法回放')
    return
  }
  try {
    const url = await deviceApi.getPlaybackUrl(props.device.deviceInfoId, playbackChannel.value, row.startTime, row.endTime)
    if (!url) {
      message.warning('后端未返回回放地址，请检查平台账号配置')
      return
    }
    videoProtocol.value = 'hls'
    videoUrl.value = String(url)
    message.success('已切换到录像回放')
  } catch (err: unknown) {
    message.error('获取回放地址失败: ' + ((err as any)?.response?.data?.message || (err as Error)?.message || '未知错误'))
  }
}

async function reconnect() {
  if (!props.device) return
  try {
    await deviceApi.reconnect(props.device.deviceInfoId)
    message.success('设备重连成功')
    emit('refreshed')
    if (activeTab.value === 'video') reloadStream()
  } catch (err: unknown) {
    message.error('设备重连失败: ' + ((err as any)?.response?.data?.message || (err as Error)?.message || '未知错误'))
  }
}

async function refreshStatus() {
  if (!props.device) return
  try {
    await deviceApi.refreshStatus(props.device.deviceInfoId)
    message.success('状态已刷新')
    emit('refreshed')
  } catch (err: unknown) {
    message.error('刷新状态失败: ' + ((err as any)?.response?.data?.message || (err as Error)?.message || '未知错误'))
  }
}

/** 打开离线阈值编辑：0 / 空 = 跟随厂商默认（后端口径 <=0 回落默认） */
function openThresholdDialog() {
  const device = props.device
  if (!device) return
  thresholdValue.value =
    device.deviceInfoOfflineThreshold && device.deviceInfoOfflineThreshold > 0 ? device.deviceInfoOfflineThreshold : 0
  thresholdVisible.value = true
}

/** 保存离线阈值（秒；0 = 恢复厂商默认），成功后刷新设备数据 */
async function saveThreshold() {
  const device = props.device
  if (!device) return
  const value = Number(thresholdValue.value)
  if (!Number.isFinite(value) || value < 0 || value > 86400) {
    message.warning('请输入 0 ~ 86400 之间的秒数（0 = 跟随厂商默认）')
    return
  }
  thresholdSaving.value = true
  try {
    await deviceApi.updateOfflineThreshold(device.deviceInfoId, Math.round(value))
    message.success(value > 0 ? `离线阈值已更新为 ${Math.round(value)} 秒` : '离线阈值已恢复厂商默认')
    thresholdVisible.value = false
    emit('refreshed')
  } catch (err: unknown) {
    message.error('更新离线阈值失败: ' + ((err as any)?.response?.data?.message || (err as Error)?.message || '未知错误'))
  } finally {
    thresholdSaving.value = false
  }
}

/** 删除厂商平台侧设备（DELETE /sync/{id}/remote）；厂商不支持时后端返回 false */
async function removeRemote() {
  const device = props.device
  if (!device) return
  try {
    await message.confirm(
      `确认删除厂商平台侧的设备「${device.deviceInfoName}」？将按 externalId 调用厂商删除接口，本地台账不受影响；厂商不支持删除时会返回失败。`,
      '从厂商平台删除',
      '删除',
      '取消',
      'warning'
    )
  } catch {
    return
  }
  try {
    const ok = await deviceApi.removeRemoteDevice(device.deviceInfoId)
    if (ok === false) {
      message.warning('厂商平台不支持删除该设备，或设备已不存在于厂商侧')
    } else {
      message.success('厂商侧设备已删除')
    }
  } catch (err: unknown) {
    message.error('删除厂商侧设备失败: ' + ((err as any)?.response?.data?.message || (err as Error)?.message || '未知错误'))
  }
}

async function openMultiView() {
  if (!props.device) return
  const n = multiLayout.value
  const list = channelOptions.value
  multiChannels.value = Array.from({ length: n }, (_, index) => list[index % list.length]?.no || 1)
  const urls = await Promise.all(
    multiChannels.value.map((channel) =>
      deviceApi
        .getVideoStream(props.device!.deviceInfoId, channel, videoProtocol.value, streamType.value)
        .then((res) => String(res || ''))
        .catch(() => '')
    )
  )
  multiUrls.value = urls
  multiViewVisible.value = true
}

/**
 * 从外部直接打开视频页签并加载指定码流（主/子），标签复用。
 *
 * @param device      设备
 * @param type        码流类型
 */
async function openVideo(device: DeviceInfo, type: 'main' | 'sub') {
  if (!device) return
  activeTab.value = 'video'
  streamType.value = type
  await nextTick()
  await reloadStream()
}

defineExpose({ openVideo })

async function onMultiChannelChange(payload: { index: number; value: number }) {
  if (!props.device) return
  try {
    const res = await deviceApi.getVideoStream(
      props.device.deviceInfoId,
      payload.value,
      videoProtocol.value,
      streamType.value
    )
    multiUrls.value[payload.index] = String(res || '')
  } catch {
    multiUrls.value[payload.index] = ''
  }
}

async function ptzControl(cmd: string) {
  if (!props.device) return
  try {
    await deviceApi.ptzControl(props.device.deviceInfoId, cmd)
    message.success(`云台 ${cmd}`)
  } catch (err: unknown) {
    message.error('云台控制失败: ' + ((err as any)?.response?.data?.message || (err as Error)?.message || '未知错误'))
  }
}

async function addPreset() {
  if (!props.device) return
  const name = prompt('请输入预置位名称')
  if (!name) return
  try {
    const presetId = Date.now()
    await deviceApi.setPreset(props.device.deviceInfoId, presetId, name)
    presets.value.push({ devicePresetNo: presetId, devicePresetName: name })
    message.success('添加预置位成功')
  } catch (err: unknown) {
    message.error('添加预置位失败: ' + ((err as any)?.response?.data?.message || (err as Error)?.message || '未知错误'))
  }
}

async function callPreset(id: number) {
  if (!props.device) return
  try {
    await deviceApi.callPreset(props.device.deviceInfoId, id)
    message.success(`调用预置位 ${id}`)
  } catch (err: unknown) {
    message.error('调用预置位失败: ' + ((err as any)?.response?.data?.message || (err as Error)?.message || '未知错误'))
  }
}

async function deletePreset(id: number) {
  if (!props.device) return
  try {
    await deviceApi.deletePreset(props.device.deviceInfoId, id)
    presets.value = presets.value.filter((preset) => preset.devicePresetNo !== id)
    message.success('删除预置位成功')
  } catch (err: unknown) {
    message.error('删除预置位失败: ' + ((err as any)?.response?.data?.message || (err as Error)?.message || '未知错误'))
  }
}

async function remoteUnlock(doorId: number) {
  if (!props.device) return
  try {
    await deviceApi.unlock(props.device.deviceInfoId, doorId)
    message.success(`门 ${doorId} 已开`)
  } catch (err: unknown) {
    message.error('远程开门失败: ' + ((err as any)?.response?.data?.message || (err as Error)?.message || '未知错误'))
  }
}

/* ==================== 门禁授权下发 ==================== */
const grantVisible = ref(false)
const grantSaving = ref(false)
const grantLoadingPersons = ref(false)
const grantDoor = ref<DeviceDoor | null>(null)
const grantPersonId = ref('')
const grantPersons = ref<DevicePerson[]>([])

/** 打开授权弹窗：先校验设备在线，再拉人员台账 */
async function openGrantDialog(door: DeviceDoor) {
  if (!props.device) return
  if (props.device.deviceInfoOnline === false) {
    message.warning('设备不在线，无法下发授权；请先让设备上线')
    return
  }
  grantDoor.value = door
  grantPersonId.value = ''
  grantVisible.value = true
  if (!grantPersons.value.length) {
    grantLoadingPersons.value = true
    try {
      const res = (await deviceApi.pagePersons({ pageNo: 1, pageSize: 200 })) as {
        records?: DevicePerson[]
        data?: DevicePerson[]
      }
      grantPersons.value = (res?.records ?? res?.data ?? []) as DevicePerson[]
    } catch (err: unknown) {
      message.error('人员台账加载失败: ' + ((err as any)?.response?.data?.message || (err as Error)?.message || '未知错误'))
    } finally {
      grantLoadingPersons.value = false
    }
  }
}

/** 下发授权：POST /access/grant（厂商侧人员 ID + 门号） */
async function submitGrant() {
  if (!props.device || !grantDoor.value) return
  if (!grantPersonId.value) {
    message.warning('请选择要授权的人员')
    return
  }
  grantSaving.value = true
  try {
    await deviceApi.grantAccess(props.device.deviceInfoId, grantPersonId.value, grantDoor.value.deviceDoorNo)
    message.success(`已向「${grantDoor.value.deviceDoorName}」下发授权`)
    grantVisible.value = false
  } catch (err: unknown) {
    message.error('授权下发失败: ' + ((err as any)?.response?.data?.message || (err as Error)?.message || '未知错误'))
  } finally {
    grantSaving.value = false
  }
}

async function loadPresets() {
  if (!props.device) return
  try {
    presets.value = ((await deviceApi.listPresets(props.device.deviceInfoId)) as Preset[]) || []
  } catch {
    presets.value = []
  }
}

async function fetchAccessEvents() {
  if (!props.device) return
  const now = new Date()
  const start = new Date(now.getTime() - 24 * 3600 * 1000)
  const fmt = (date: Date) => date.toISOString().slice(0, 19).replace('T', ' ')
  try {
    const res = (await deviceApi.queryAccessRecords(props.device.deviceInfoId, fmt(start), fmt(now))) as any[]
    accessEvents.value = (res || []).map((item) => ({
      time: item.time || '',
      doorName: item.doorId || '',
      eventType: item.eventType || '',
      cardNo: item.cardNo || '',
      userName: item.userName || ''
    }))
  } catch {
    accessEvents.value = []
  }
}

async function fetchEvents() {
  if (!props.device) return
  try {
    const res = await deviceApi.queryEvents({ deviceId: props.device.deviceInfoId, type: eventFilter.value.type })
    events.value = (res as DeviceEvent[]) || []
  } catch {
    events.value = []
  }
}

async function init() {
  activeTab.value = 'overview'
  videoUrl.value = ''
  multiViewVisible.value = false
  barriers.value = []
  barrierPasses.value = []
  // 录像回放：换设备清空结果，时间窗默认最近 24 小时
  recordFiles.value = []
  playbackChannel.value = 1
  const now = new Date()
  playbackRange.value = [formatDateTimeFull(new Date(now.getTime() - 24 * 3600 * 1000)), formatDateTimeFull(now)]
  // 页签按能力位裁剪后，只有能出画面的设备才值得去拉通道 / 预置位 / 事件
  const keys = tabKeys.value
  if (keys.includes('video') || keys.includes('channel')) await loadChannels()
  if (keys.includes('ptz')) loadPresets()
  if (keys.includes('access')) fetchAccessEvents()
  if (keys.includes('events')) fetchEvents()
}

onMounted(() => {
  if (props.device) init()
})

watch(
  () => props.device?.deviceInfoId,
  () => {
    if (props.device) init()
  }
)

/** 页签集合变化（换设备换了类别）：当前页签不在集合里就回概览 */
watch(tabKeys, (keys) => {
  if (!keys.includes(activeTab.value as never)) activeTab.value = 'overview'
})

watch(activeTab, (tab) => {
  if (tab === 'video' && !videoUrl.value) reloadStream()
  if (tab === 'barrier' && !barriers.value.length) void loadBarriers()
})

/**
 * 打开车闸新增 / 编辑弹窗。
 *
 * @param row 为空表示新增，否则回填该车闸
 */
function openGateDialog(row?: Record<string, any>) {
  gateForm.id = row?.deviceBarrierGateId || ''
  gateForm.name = row?.deviceBarrierGateName || ''
  gateForm.direction = row?.deviceBarrierGateDirection || 'in'
  gateForm.channelNo = Number(row?.deviceBarrierGateChannelNo) || 1
  gateForm.status = row?.deviceBarrierGateStatus || 'closed'
  gateDialogVisible.value = true
}

/**
 * 保存车闸：有主键走更新，否则新增并绑定当前设备。
 */
async function saveGate() {
  const device = props.device
  const name = gateForm.name.trim()
  if (!device) return
  if (!name) {
    message.warning('请填写车闸名称')
    return
  }
  gateSaving.value = true
  try {
    const payload = {
      deviceBarrierGateDeviceId: device.deviceInfoId,
      deviceBarrierGateVendor: device.deviceInfoVendor,
      deviceBarrierGateName: name,
      deviceBarrierGateDirection: gateForm.direction,
      deviceBarrierGateChannelNo: gateForm.channelNo,
      deviceBarrierGateStatus: gateForm.status
    }
    if (gateForm.id) {
      await deviceApi.updateBarrier(gateForm.id, payload)
    } else {
      await deviceApi.addBarrier(payload)
    }
    message.success(gateForm.id ? '车闸已更新' : '车闸已新增')
    gateDialogVisible.value = false
    await loadBarriers()
  } catch (e: any) {
    message.error(e?.message ?? '保存车闸失败')
  } finally {
    gateSaving.value = false
  }
}

/**
 * 删除车闸点位。
 *
 * @param row 车闸行
 */
async function removeGate(row: Record<string, any>) {
  try {
    await ElMessageBox.confirm(`删除车闸「${row.deviceBarrierGateName}」？`, '确认', { type: 'warning' })
    await deviceApi.deleteBarrier(row.deviceBarrierGateId)
    message.success('车闸已删除')
    await loadBarriers()
  } catch (e: any) {
    if (e !== 'cancel' && e !== 'close') message.error(e?.message ?? '删除车闸失败')
  }
}

/**
 * 加载当前设备的车闸点位。
 */
async function loadBarriers() {
  const deviceId = props.device?.deviceInfoId
  if (!deviceId) return
  barrierLoading.value = true
  try {
    const list = (await deviceApi.listBarriers({ deviceId })) as Record<string, any>[]
    barriers.value = Array.isArray(list) ? list : []
    const page = (await deviceApi.pageVehiclePasses({ page: 1, size: 50, deviceId })) as Record<string, any>
    barrierPasses.value = page?.records ?? page?.data ?? []
  } catch {
    barriers.value = []
    barrierPasses.value = []
  } finally {
    barrierLoading.value = false
  }
}
</script>

<style scoped>
.ddp {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
}

.ddp__head {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 4px 10px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.ddp__ident {
  min-width: 0;
}

.ddp__title-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ddp__name {
  font-size: 15px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ddp__sub {
  margin-top: 2px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ddp__actions {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
}

.ddp-barrier-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}

.ddp-barrier-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.ddp-barrier-actions {
  display: flex;
  gap: 6px;
}

.ddp__body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding-top: 8px;
}

/* 离线阈值编辑弹窗 */
.ddp-threshold {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ddp-threshold__label {
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
}
.ddp-threshold__hint {
  margin: 2px 0 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}

/* 门禁授权下发弹窗 */
.ddp-grant {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.ddp-grant__label {
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
}
.ddp-grant__hint {
  margin: 2px 0 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}
</style>
