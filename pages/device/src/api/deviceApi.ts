/**
 * 设备管理 API 封装
 *
 * 与设备后端服务对接：设备/通道增删改查、视频拉流 URL、云台控制、门禁、事件、Excel 导出等。
 * 统一走 `@repo/core` 的 `createModuleHttp('device')`，复用框架注入的加密/签名/401/重试拦截器；
 * baseUrl 由 app.yaml 的 `httpConfig.moduleBaseUrl.device` 决定，未配置时回退 `http.baseUrl`。
 * 返回值 Promise 直接 resolve 业务负载（已剥离 AxiosResponse 与 `{code,msg,data}` 信封）。
 *
 * @author CH
 * @since 4.0.0.42
 */

import { createModuleHttp } from "@repo/core";
import type {
  DevicePageQuery,
  PageResult,
  DeviceInfo,
  DeviceIndexItem,
  DeviceImportRow,
  DeviceImportResult,
  DeviceVendorDescriptor,
  DeviceCapability,
  PlatformCapabilityMatrix,
  SyncResult,
  CredentialHealthResult,
  DeviceAlarm,
  DeviceMetric,
  DeviceSeriesPoint,
  DeviceSeriesEngineInfo,
  TopologyNode,
  TopologyEdge,
  WebhookAppKey,
  DeviceSyncRecord,
  DeviceSyncOutbox,
  DeviceSyncOutboxRetryItem,
  SyncRecordsSummary,
  SyncPushResult,
  PlatformApiCatalog,
  PlatformApiProbeResult,
  DeviceCallbackResult,
  DeviceLifecycleEventPayload
} from '../types/device'

/** 设备模块 Http 客户端（baseUrl 由配置 httpConfig.moduleBaseUrl.device 决定） */
/**
 * 设备模块 Http 客户端（懒创建）。
 * 模块可能在 createApp() 注入全局 http 之前被静态导入，因此延迟到首次调用时创建。
 */
let httpClient: ReturnType<typeof createModuleHttp> | undefined
const http = new Proxy({} as ReturnType<typeof createModuleHttp>, {
  get(_target, prop) {
    httpClient ??= createModuleHttp("device")
    const value = Reflect.get(httpClient as object, prop)
    return typeof value === "function" ? value.bind(httpClient) : value
  }
});

/**
 * 解包业务负载，兼容「已剥离 / 未剥离 AxiosResponse 外壳」两种层级。
 *
 * <p>框架拦截器只负责加密/签名/401/重试，不剥离 AxiosResponse 外壳，
 * 因此 `.then()` 收到的是 `{ status, data: { code, msg, data } }`。
 * 这里统一取出业务信封的 `data` 层；若剥不出 data 层则按原样返回。</p>
 *
 * @param r 请求返回值
 * @returns 业务负载
 */
function unwrap<T>(r: { data?: { data?: T } | T }): T {
  const body = (r?.data ?? r) as { data?: unknown; code?: unknown; msg?: unknown; message?: unknown } | undefined
  const hasCode = !!body && typeof body === "object" && "code" in (body as object)
  if (hasCode) {
    const code = String((body as { code?: unknown }).code ?? "")
    const ok = code === "00000" || code === "0" || code === "200"
    if (!ok) {
      const msg = (body as { msg?: unknown }).msg ?? (body as { message?: unknown }).message ?? `请求失败（${code}）`
      throw new Error(String(msg))
    }
  }
  const looksLikeEnvelope = !!body && typeof body === "object" && "data" in (body as object)
  const payload = (looksLikeEnvelope ? (body as { data?: unknown }).data : body) ?? body
  // 监控后端的错误包壳是「外层 code=00000 / msg=操作成功，内层 success=false + error 文案」。
  // 只看外层成功码会把失败弹成「操作成功」，这里把内层失败还原成真正的异常。
  if (payload && typeof payload === "object") {
    const nested = payload as { success?: unknown; error?: unknown; msg?: unknown }
    if (nested.success === false) {
      throw new Error(String(nested.error ?? nested.msg ?? "请求失败"))
    }
  }
  return payload as T
}

export const deviceApi = {
  // ==================== 设备 ====================
  list: (orgId?: string) =>
    http.get("/list").query({ orgId }).then(unwrap) as Promise<DeviceInfo[]>,
  /** 轻索引：全量设备的 id/名称/组织/厂商/状态/标签（计数、树种、快速筛选与标签池） */
  listIndex: () => http.get("/index").then(unwrap) as Promise<DeviceIndexItem[]>,
  /** 服务端分页（列表页使用） */
  page: (params: DevicePageQuery) =>
    http.get("/page").query(params as unknown as Record<string, unknown>).then(unwrap) as Promise<PageResult<DeviceInfo>>,
  /**
   * 循环翻页取全量设备（后端单页上限 200）。
   *
   * <p>Topo 厂商过滤 / 设备大屏需要「全部设备」而不是「第一页」；
   * 直接传 pageSize: 2000 会被后端钳成 200，静默丢数据 —— 这里按 total
   * 走完整趟分页，并带页数上限防止异常数据（total 虚高）导致死循环。</p>
   */
  pageAll: async (params?: DevicePageQuery): Promise<DeviceInfo[]> => {
    const PAGE_SIZE = 200
    const MAX_PAGES = 100
    const all: DeviceInfo[] = []
    for (let pageNo = 1; pageNo <= MAX_PAGES; pageNo++) {
      const res = (await http
        .get("/page")
        .query({ ...(params as Record<string, unknown>), pageNo, pageSize: PAGE_SIZE })
        .then(unwrap)) as PageResult<DeviceInfo> & { records?: DeviceInfo[]; total?: number }
      const list = res?.records ?? res?.data ?? []
      all.push(...(list as DeviceInfo[]))
      const total = res?.total ?? all.length
      if (all.length >= total || list.length < PAGE_SIZE) break
    }
    return all
  },
  /** 台账统计（列表顶部卡片） */
  stats: (params: { orgId?: string; vendor?: string }) =>
    http.get("/stats").query(params).then(unwrap) as Promise<{
      total: number
      online: number
      offline: number
      noLocation: number
    }>,
  listByCategory: (category: string) =>
    http.get(`/category/${category}`).then(unwrap) as Promise<DeviceInfo[]>,
  get: (id: string) => http.get(`/${id}`).then(unwrap) as Promise<DeviceInfo>,
  add: (info: Record<string, any>) => http.post("/add").data(info).then(unwrap) as Promise<DeviceInfo>,
  update: (id: string, info: Record<string, any>) => http.put(`/${id}`).data(info).then(unwrap),
  remove: (id: string) => http.delete(`/${id}`).then(unwrap),

  // ==================== 状态 ====================
  reconnect: (id: string) => http.post(`/${id}/reconnect`).then(unwrap),
  refreshStatus: (id: string) => http.post(`/${id}/refresh-status`).then(unwrap),
  /** 启用 / 停用设备：只改状态，后台定时采集随之启停，其它配置不动 */
  toggleStatus: (id: string, status: 'normal' | 'disabled') =>
    http.put(`/${id}/status`).query({ status }).then(unwrap) as Promise<DeviceInfo>,
  testConnection: (info: Record<string, any>) => http.post("/test-connection").data(info).then(unwrap) as Promise<boolean>,

  // ==================== 环境指标 ====================
  /** 最新指标快照（气象站/温湿度传感器） */
  listMetrics: (deviceId: string) =>
    http.get(`/metrics/${deviceId}`).then(unwrap) as Promise<DeviceMetric[]>,
  /** 立即采集一次，返回写入行数 */
  collectMetrics: (deviceId: string) =>
    http.post(`/metrics/${deviceId}/collect`).then(unwrap) as Promise<number>,
  /** 历史读数（传感器记录）：走时序引擎，按节点与时间窗查询 */
  metricHistory: (deviceId: string, params: Record<string, unknown>) =>
    http.get(`/metrics/${deviceId}/history`).query(params).then(unwrap) as Promise<DeviceSeriesPoint[]>,

  // ==================== 时序存储（传感器 / 门禁 / 车闸） ====================
  /** 当前时序引擎（bean / influxdb / redis）与可用原因 */
  seriesEngine: () => http.get("/series/engine").then(unwrap) as Promise<DeviceSeriesEngineInfo>,
  /** 门禁通行记录（时序口径：key=卡号或人员，value=事件类型） */
  queryAccessSeries: (params: Record<string, unknown>) =>
    http.get("/series/access").query(params).then(unwrap) as Promise<DeviceSeriesPoint[]>,
  /** 车闸过车记录（时序口径：key=车牌号，value=进出方向） */
  queryVehicleSeries: (params: Record<string, unknown>) =>
    http.get("/series/vehicle").query(params).then(unwrap) as Promise<DeviceSeriesPoint[]>,

  // ==================== 组织 ====================
  syncOrg: () => http.post("/org/sync").then(unwrap),
  getOrgTree: (vendor?: string) =>
    http.get("/org/tree").query({ vendor }).then(unwrap) as Promise<import('../types/device').OrgNode[]>,

  // ==================== Excel 导出 ====================
  /**
   * 导出设备台账。
   *
   * <p>用 POST 传条件：除了与 `/page` 一致的关键字/厂商/在线状态外，还能带上
   * 组织/分组/设备集合（左树选中项），保证导出内容与列表「所见即所得」。</p>
   */
  exportDevices: (params?: DevicePageQuery) =>
    http
      .post("/export")
      .data((params ?? {}) as unknown as Record<string, unknown>)
      .responseType("blob")
      .then(unwrap),
  /** 下载台账导入模板（Excel） */
  downloadImportTemplate: () =>
    http.get("/import/template").responseType("blob").then(unwrap),
  /** 导入台账：multipart 提交 Excel 文件 + 模式参数，返回逐行校验结果 */
  importDevices: (file: File, params: { mode: 'create' | 'update' | 'upsert'; dryRun: boolean }) =>
    http
      .post("/import")
      .query({ mode: params.mode, dryRun: params.dryRun })
      .data(function () {
        const formData = new FormData()
        formData.append("file", file)
        return formData
      }())
      .then(unwrap) as Promise<DeviceImportResult>,

  // ==================== 视频 ====================
  getVideoStream: (deviceId: string, channel: number, protocol = 'hls', streamType: 'main' | 'sub' = 'main') =>
    http.get("/video/stream").query({ deviceId, channel, protocol, streamType }).then(unwrap) as Promise<string>,
  getPlaybackUrl: (deviceId: string, channel: number, start: string, end: string) =>
    http.get("/video/playback").query({ deviceId, channel, start, end }).then(unwrap) as Promise<string>,
  queryVideoRecords: (deviceId: string, channel: number, start: string, end: string) =>
    http.get("/video/records").query({ deviceId, channel, start, end }).then(unwrap),

  // ==================== 云台 ====================
  ptzControl: (deviceId: string, cmd: string, speed = 0.5) =>
    http.post(`/ptz/control?deviceId=${deviceId}&cmd=${cmd}&speed=${speed}`).then(unwrap),
  setPreset: (deviceId: string, presetId: number, name: string) =>
    http.post(`/ptz/preset?deviceId=${deviceId}&presetId=${presetId}&name=${encodeURIComponent(name)}`).then(unwrap),
  callPreset: (deviceId: string, presetId: number) =>
    http.post(`/ptz/preset/call?deviceId=${deviceId}&presetId=${presetId}`).then(unwrap),
  deletePreset: (deviceId: string, presetId: number) =>
    http.delete(`/ptz/preset?deviceId=${deviceId}&presetId=${presetId}`).then(unwrap),
  listPresets: (deviceId: string) =>
    http.get(`/ptz/preset/list?deviceId=${deviceId}`).then(unwrap),

  // ==================== 门禁 ====================
  unlock: (deviceId: string, doorId: number) =>
    http.post(`/access/unlock?deviceId=${deviceId}&doorId=${doorId}`).then(unwrap),
  queryAccessRecords: (deviceId: string, start: string, end: string) =>
    http.get(`/access/records?deviceId=${deviceId}&start=${start}&end=${end}`).then(unwrap),

  // ==================== 事件 ====================
  queryEvents: (params: { deviceId: string; type?: string; start?: string; end?: string }) =>
    http.get("/events").query(params).then(unwrap),

  // ==================== 通道 ====================
  addChannel: (channel: Record<string, any>) => http.post("/channel").data(channel).then(unwrap),
  updateChannel: (id: string, channel: Record<string, any>) => http.put(`/channel/${id}`).data(channel).then(unwrap),
  deleteChannel: (id: string) => http.delete(`/channel/${id}`).then(unwrap),
  getChannel: (id: string) => http.get(`/channel/${id}`).then(unwrap),
  listChannels: (deviceId: string) =>
    http.get("/channel/list").query({ deviceId }).then(unwrap),
  toggleChannelStatus: (id: string, status: string) =>
    http.put(`/channel/${id}/status?status=${status}`).then(unwrap),

  // ==================== 提供商配置（离线阈值） ====================
  listProviderConfigs: () => http.get("/provider-config").then(unwrap) as Promise<Record<string, number>>,
  updateProviderConfig: (vendor: string, threshold: number) =>
    http.put(`/provider-config/${vendor}?threshold=${threshold}`).then(unwrap),

  // ==================== 提供商凭据（厂商自定义的 AK/SK 等） ====================
  // 同一 (厂商, 平台类型) 可登记多套，如多个海康账号分属不同区域。
  listCredentials: (vendor?: string) =>
    http.get("/provider-credential/list").query({ vendor }).then(unwrap),
  getCredential: (id: string) => http.get(`/provider-credential/${id}`).then(unwrap),
  createCredential: (credential: Record<string, any>) =>
    http.post("/provider-credential").data(credential).then(unwrap),
  updateCredential: (id: string, credential: Record<string, any>) =>
    http.put(`/provider-credential/${id}`).data(credential).then(unwrap),
  deleteCredential: (id: string) => http.delete(`/provider-credential/${id}`).then(unwrap),
  testCredential: (id: string) => http.post(`/provider-credential/${id}/test`).then(unwrap) as Promise<boolean>,
  /**
   * 批量测试凭据连通性（凭据表「全部检测」）。
   *
   * <p>不传 IDs 表示检测全部启用中的凭据；后端并发 4、单条超时 20 秒、单次上限 50 条。</p>
   */
  testAllCredentials: (ids?: string[]) =>
    http.post('/provider-credential/test-all').data(ids ?? []).then(unwrap) as Promise<CredentialHealthResult[]>,
  /** 按厂商同步设备目录（拉取方向；未指定 vendor 则同步全部厂商） */
  syncDevices: (vendor?: string) =>
    http.post("/sync").query({ vendor }).then(unwrap) as Promise<SyncResult>,
  // ==================== 凭据维度同步（按 AK/SK 平台的厂商侧账本） ====================
  /** 按凭据 ID 同步设备目录（落库 device_info，台账行回写 deviceInfoCredentialId） */
  syncDevicesByCredential: (id: string) =>
    http.post(`/provider-credential/${id}/sync/devices`).then(unwrap) as Promise<SyncResult>,
  /** 按凭据 ID 同步组织树 */
  syncOrgByCredential: (id: string) =>
    http.post(`/provider-credential/${id}/sync/org`).then(unwrap) as Promise<SyncResult>,
  /** 按凭据 ID 同步人员列表 */
  syncPersonsByCredential: (id: string) =>
    http.post(`/provider-credential/${id}/sync/persons`).then(unwrap) as Promise<SyncResult>,
  /** 按凭据 ID 全量同步（设备 + 组织 + 人员） */
  syncCredential: (id: string) =>
    http.post(`/provider-credential/${id}/sync`).then(unwrap) as Promise<SyncResult[]>,

  // ==================== 机房拓扑 ====================
  /** 机房拓扑：根据设备的 IP 网段与区域生成（楼层/区域 → 网段 → 设备 → 通道） */
  topology: () =>
    http.get("/topology").then(unwrap) as Promise<{ nodes: TopologyNode[]; edges: TopologyEdge[] }>,

  // ==================== 时间轮 ====================
  /** 立即执行一个时间轮任务（支持凭据级任务名，如 offlineDetect_{credId}） */
  runTask: (taskName: string) =>
    http.post(`/tasks/${encodeURIComponent(taskName)}/run`).then(unwrap) as Promise<boolean>,

  // ==================== 定时任务状态 ====================
  /** 全部时间轮任务状态（interval / running / lastRunAt） */
  listTaskStates: () =>
    http.get("/tasks/list").then(unwrap) as Promise<Array<{
      deviceTaskStateId: string
      deviceTaskStateName: string
      deviceTaskStateRunning: boolean
      deviceTaskStateLastRunAt?: string
      deviceTaskStateInterval?: number
      deviceTaskStateDescription?: string
    }>>,
  /** 更新任务运行间隔（秒） */
  updateTaskInterval: (taskName: string, interval: number) =>
    http.put(`/tasks/${encodeURIComponent(taskName)}/interval?interval=${interval}`).then(unwrap),

  // ==================== 设备告警 ====================
  /** 告警概览指标（总数/未处理/严重/今日新增） */
  alarmStats: () => http.get("/alarms/stats").then(unwrap) as Promise<Record<string, number>>,
  /** 过车筛选统计（与过车分页同一套筛选参数）：总数/入场/出场/涉及车闸，与当前页大小无关 */
  vehiclePassStats: (params: Record<string, unknown>) =>
    http.get("/barrier/pass/stats").query(params).then(unwrap) as Promise<{
      total?: number
      inCount?: number
      outCount?: number
      gateCount?: number
    }>,
  /** 分页查询告警；后端 PageResult 用 records 承载行 */
  listAlarms: (params: Record<string, unknown>) =>
    http.get("/alarms").query(params).then(unwrap) as Promise<{
      records?: DeviceAlarm[]
      data?: DeviceAlarm[]
      total?: number
      pageNo?: number
      pageSize?: number
    }>,
  /** 更新告警处理状态（不传 handler 时不带该字段，避免空串落库） */
  updateAlarmStatus: (id: string, status: string, handler?: string) =>
    http.put(`/alarms/${id}/status`).data({ status, ...(handler ? { handler } : {}) }).then(unwrap),
  /** 批量更新告警处理状态（批量处理 / 批量忽略），返回实际更新条数 */
  batchUpdateAlarmStatus: (ids: string[], status: string, handler?: string) =>
    http.put("/alarms/batch-status").data({ ids, status, ...(handler ? { handler } : {}) }).then(unwrap) as Promise<number>,

  // ==================== Webhook appKey（告警/记录入站鉴权） ====================
  /** appKey 列表（不含 secret） */
  listWebhookAppKeys: () => http.get("/webhook/appkeys").then(unwrap) as Promise<WebhookAppKey[]>,
  /** 新建 appKey；明文 secret 仅创建这一次返回 */
  createWebhookAppKey: (req: { name: string; scopes?: string; expiresAt?: string }) =>
    http.post("/webhook/appkeys").data(req).then(unwrap) as Promise<WebhookAppKey>,
  /** 停用 appKey */
  disableWebhookAppKey: (id: string) => http.post(`/webhook/appkeys/${id}/disable`).then(unwrap),
  /** 启用 appKey（恢复已停用的入站推送） */
  enableWebhookAppKey: (id: string) => http.post(`/webhook/appkeys/${id}/enable`).then(unwrap),
  /** 删除 appKey */
  deleteWebhookAppKey: (id: string) => http.delete(`/webhook/appkeys/${id}`).then(unwrap),

  // ==================== 厂商设备目录同步（写回方向） ====================
  /** 把本地设备写回厂商侧（仅厂商实现写回 SPI 生效） */
  pushDevice: (deviceId: string) =>
    http.post(`/sync/${deviceId}/push`).then(unwrap) as Promise<boolean>,
  /** 批量把本地设备写回厂商侧（失败自动入重试队列），返回逐台结果与汇总 */
  pushDevicesBatch: (ids: string[]) =>
    http.post("/sync/push/batch").data(ids).then(unwrap) as Promise<SyncPushResult>,
  /** 删除厂商侧设备（按 externalId） */
  removeRemoteDevice: (deviceId: string) =>
    http.delete(`/sync/${deviceId}/remote`).then(unwrap) as Promise<boolean>,

  // ==================== 同步记录（执行记录 + 推送队列） ====================
  /** 分页查询同步执行记录（后端 PageResult 用 records 承载行） */
  pageSyncRecords: (params: Record<string, unknown>) =>
    http.get("/sync-records/page").query(params).then(unwrap) as Promise<{
      records?: DeviceSyncRecord[]
      total?: number
      pageNo?: number
      pageSize?: number
    }>,
  /** 分页查询推送队列（outbox，写回失败待重试清单） */
  pageSyncOutbox: (params: Record<string, unknown>) =>
    http.get("/sync-records/outbox/page").query(params).then(unwrap) as Promise<{
      records?: DeviceSyncOutbox[]
      total?: number
      pageNo?: number
      pageSize?: number
    }>,
  /** 同步记录 / 推送队列概览计数 */
  syncRecordsSummary: () => http.get("/sync-records/summary").then(unwrap) as Promise<SyncRecordsSummary>,
  /** 批量查询各凭据最近一条同步记录（凭据表「最近同步」列），返回 {credentialId: 记录} */
  latestSyncRecords: (credentialIds: string[]) =>
    http
      .get("/sync-records/latest")
      .query({ credentialIds: credentialIds.filter(Boolean).join(",") })
      .then(unwrap) as Promise<Record<string, DeviceSyncRecord>>,
  /** 重试一条推送队列记录（重新写回厂商） */
  retrySyncOutbox: (id: string) =>
    http.post(`/sync-records/outbox/${id}/retry`).then(unwrap) as Promise<DeviceSyncOutbox>,
  /** 批量重试推送队列记录（逐条写回厂商），返回每条结果（顺序与入参一致） */
  retrySyncOutboxBatch: (ids: string[]) =>
    http.post('/sync-records/outbox/retry-batch').data({ ids }).then(unwrap) as Promise<DeviceSyncOutboxRetryItem[]>,

  // ==================== 厂商描述符：支持的厂商/平台/能力位由后端 SPI 决定 ====================
  listVendors: () =>
    http.get("/provider/vendors").then(unwrap) as Promise<DeviceVendorDescriptor[]>,
  getVendor: (vendor: string) =>
    http.get(`/provider/vendors/${vendor}`).then(unwrap) as Promise<DeviceVendorDescriptor>,

  // ==================== 平台能力矩阵（平台 × 能力位，四态） ====================
  /**
   * 全部平台的能力矩阵：{ 平台标识: { platform, title, cells } }。
   *
   * <p>cells 里每个能力格带 support（YES / IMPLEMENTED_UNVERIFIED / TODO / NO）、
   * apiCount 与 note；前端据此展示「为什么这个平台没有视频」，而不是只靠猜。</p>
   */
  listCapabilityMatrix: () =>
    http.get('/capability/matrix').then(unwrap) as Promise<Record<string, PlatformCapabilityMatrix>>,
  /** 能力位字典（编码 + 展示名），用于渲染能力矩阵表头与未声明项 */
  listCapabilityDictionary: () =>
    http
      .get('/capability/capabilities')
      .then(unwrap) as Promise<Array<{ code: DeviceCapability; name: string }>>,

  // ==================== 设备离线阈值 ====================
  updateOfflineThreshold: (deviceId: string, threshold: number) =>
    http.put(`/${deviceId}/offline-threshold?threshold=${threshold}`).then(unwrap),

  // ==================== 设备分组 ====================
  /** 分组树（含每个分组的直接设备数） */
  groupTree: () => http.get("/group/tree").then(unwrap) as Promise<import('../types/device').DeviceGroupNode[]>,
  createGroup: (req: Record<string, any>) =>
    http.post("/group").data(req).then(unwrap),
  updateGroup: (groupId: string, req: Record<string, any>) =>
    http.put(`/group/${groupId}`).data(req).then(unwrap),
  deleteGroup: (groupId: string) => http.delete(`/group/${groupId}`).then(unwrap),
  /** 分组下的设备 */
  groupDevices: (groupId: string) =>
    http.get(`/group/${groupId}/devices`).then(unwrap) as Promise<DeviceInfo[]>,
  /** 分配设备到分组（全量替换） */
  assignGroupDevices: (groupId: string, deviceIds: string[]) =>
    http.put(`/group/${groupId}/devices`).data(deviceIds).then(unwrap),
  /** 设备所属分组ID */
  deviceGroups: (deviceId: string) =>
    http.get(`/group/device/${deviceId}/groups`).then(unwrap) as Promise<string[]>,
  /** 设置设备所属分组（全量替换该设备的关联） */
  assignDeviceGroups: (deviceId: string, groupIds: string[]) =>
    http.put(`/group/device/${deviceId}/groups`).data(groupIds).then(unwrap),
  /** 所有设备-分组关联（列表批量回显） */
  groupAssignments: () =>
    http.get("/group/assignments").then(unwrap) as Promise<Array<{ deviceId: string; groupId: string }>>,

  // ==================== 人员台账 ====================
  pagePersons: (params: Record<string, unknown>) =>
    http.get("/person/page").query(params).then(unwrap),
  listPersons: (params: Record<string, unknown>) =>
    http.get("/person/list").query(params).then(unwrap),
  addPerson: (person: Record<string, any>) =>
    http.post("/person").data(person).then(unwrap),
  updatePerson: (id: string, person: Record<string, any>) =>
    http.put(`/person/${id}`).data(person).then(unwrap),
  deletePerson: (id: string) => http.delete(`/person/${id}`).then(unwrap),
  updatePersonFace: (id: string, imageBase64: string) =>
    http.post(`/person/${id}/face`).data({ imageBase64 }).then(unwrap),
  deletePersonFace: (id: string) => http.delete(`/person/${id}/face`).then(unwrap),

  // ==================== 车辆档案 ====================
  pageVehicles: (params: Record<string, unknown>) =>
    http.get("/vehicle/page").query(params).then(unwrap),
  listVehicles: (keyword?: string) =>
    http.get("/vehicle/list").query({ keyword }).then(unwrap),
  getVehicleByPlate: (plateNo: string) =>
    http.get("/vehicle/by-plate").query({ plateNo }).then(unwrap),
  addVehicle: (vehicle: Record<string, any>) =>
    http.post("/vehicle").data(vehicle).then(unwrap),
  updateVehicle: (id: string, vehicle: Record<string, any>) =>
    http.put(`/vehicle/${id}`).data(vehicle).then(unwrap),
  deleteVehicle: (id: string) => http.delete(`/vehicle/${id}`).then(unwrap),
  /** 车辆续期：months 按月顺延，validTo 指定新的有效期止 */
  renewVehicle: (id: string, payload: { months?: number; validTo?: string }) =>
    http.post(`/vehicle/${id}/renew`).data(payload).then(unwrap),

  // ==================== 考勤记录（只读） ====================
  pageAttendance: (params: Record<string, unknown>) =>
    http.get("/attendance/page").query(params).then(unwrap),
  listAttendance: (params: Record<string, unknown>) =>
    http.get("/attendance/list").query(params).then(unwrap),

  // ==================== 车闸 / 过车 ====================
  pageBarriers: (params: Record<string, unknown>) =>
    http.get("/barrier/page").query(params).then(unwrap),
  listBarriers: (params: Record<string, unknown>) =>
    http.get("/barrier/list").query(params).then(unwrap),
  addBarrier: (gate: Record<string, any>) =>
    http.post("/barrier").data(gate).then(unwrap),
  updateBarrier: (id: string, gate: Record<string, any>) =>
    http.put(`/barrier/${id}`).data(gate).then(unwrap),
  deleteBarrier: (id: string) => http.delete(`/barrier/${id}`).then(unwrap),
  /** 过车记录分页（后端 PageResult：records/total；参数名 page/size） */
  pageVehiclePasses: (params: Record<string, unknown>) =>
    http.get("/barrier/pass/page").query(params).then(unwrap) as Promise<{
      records?: Array<Record<string, unknown>>
      total?: number
      pageNo?: number
      pageSize?: number
    }>,
  recordVehiclePass: (pass: Record<string, any>) =>
    http.post("/barrier/pass").data(pass).then(unwrap),
  /** 从平台拉取过车记录并落库（按设备会话 + 时间窗），返回新增条数 */
  pullVehiclePasses: (deviceId: string, start: string, end: string) =>
    http.post("/barrier/pass/pull").query({ deviceId, start, end }).then(unwrap) as Promise<number>,

  // ==================== 门禁授权下发 ====================
  /**
   * 给指定人员下发某扇门的授权（同步命令）。
   *
   * <p>personId / doorId 都是厂商侧标识；设备不在线时后端直接抛错，
   * 调用方按失败提示「先让设备上线再下发」。</p>
   */
  grantAccess: (deviceId: string, personId: string, doorId: string | number) =>
    http.post("/access/grant").query({ deviceId, personId, doorId: String(doorId) }).then(unwrap),

  // ==================== 凭据启用 / 停用 ====================
  /** 启用 / 停用一套接入凭据（停用后该凭据维度的时间轮任务与路由都不再使用它） */
  toggleCredentialEnabled: (id: string, enabled: boolean) =>
    http.put(`/provider-credential/${id}/enabled`).query({ enabled }).then(unwrap),

  // ==================== 平台接口目录 / 探活 / 调试调用 ====================
  /** 某套凭据对应平台的接口目录（含版本与认证方式；domain 按能力域过滤） */
  listPlatformApis: (credentialId: string, domain?: string) =>
    http
      .get(`/platform/${credentialId}/apis`)
      .query(domain ? { domain } : {})
      .then(unwrap) as Promise<PlatformApiCatalog>,
  /** 只读接口探活（按能力域过滤；写操作接口不探测，避免产生副作用） */
  probePlatformApis: (credentialId: string, domain?: string) =>
    http
      .get(`/platform/${credentialId}/probe`)
      .query(domain ? { domain } : {})
      .then(unwrap) as Promise<PlatformApiProbeResult[]>,
  /** 调试调用：按接口编码透传参数执行一次（联调用，返回原始负载） */
  invokePlatformApi: (credentialId: string, code: string, params?: Record<string, unknown>) =>
    http
      .post(`/platform/${credentialId}/invoke/${encodeURIComponent(code)}`)
      .data(params ?? {})
      .then(unwrap),

  // ==================== 生命周期回调（清单 + 手工重放） ====================
  /** 当前容器内已注册的回调实现名称 */
  listCallbacks: () => http.get("/callbacks").then(unwrap) as Promise<string[]>,
  /** 手工向全部回调重放一条生命周期事件（联调 / 失败补发），返回逐回调执行结果 */
  dispatchCallback: (event: DeviceLifecycleEventPayload & Record<string, unknown>) =>
    http.post("/callbacks/dispatch").data(event).then(unwrap) as Promise<DeviceCallbackResult[]>,

  // ==================== 时序数据治理 ====================
  /** 时序数据量（category：metric / access / vehicle；可再按设备 / 键 / 时间窗收敛） */
  seriesCount: (params: { category?: string; deviceId?: string; key?: string; start?: string; end?: string } = {}) =>
    http.get("/series/count").query(params).then(unwrap) as Promise<number>,
  /**
   * 清理时序数据。before 为空 = 按后端保留期（retention-days）清理；
   * 返回清理的点位数（后端 Integer，可能为 null 表示未启用清理）。
   */
  purgeSeries: (params: { category?: string; before?: string } = {}) =>
    http.delete("/series").query(params).then(unwrap) as Promise<number | null>
}

export default deviceApi
