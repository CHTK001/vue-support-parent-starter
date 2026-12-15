<template>
  <ReDialog
    v-model="visible"
    :title="t('settings.providerDetail.fetchModelsTitle')"
    width="720px"
    align-center
    class="model-fetch-dialog"
    append-to-body
  >
    <div class="dialog-content">
      <div class="fetch-search">
        <el-input
          v-model="searchName"
          class="fetch-input"
          :placeholder="t('settings.providerDetail.searchModelName')"
          clearable
        >
          <template #prefix>
            <el-icon><SearchOutlined /></el-icon>
          </template>
        </el-input>
        <!--
          免费模型一键全选：上游 pricing 里输入/输出价均为 0 的行标记为免费。
          没有免费行时**整颗按钮不渲染**——原先用 disabled 保留，
          但 Element Plus 的 disabled 是 opacity .55 的白底按钮，压在白色弹窗上
          等于「透明文字」，还被吸顶行滚过的列表内容透上来，看起来像坏了。
        -->
        <ReButton
          v-if="freeRows.length > 0"
          :disabled="fetching"
          @click="toggleSelectFree"
        >
          {{ allFreeSelected
            ? t('settings.providerDetail.clearFreeSelection')
            : t('settings.providerDetail.selectAllFree', { n: freeRows.length }) }}
        </ReButton>
        <!--
          全选当前筛选结果：网关渠道路径下动辄上百个模型，逐条勾不现实。
          只勾「筛选后且还没入库」的行，按钮上把条数写出来，
          避免用户以为这是「全选全部 186 条」。
        -->
        <ReButton
          v-if="filteredImportable.length > 0"
          :disabled="fetching"
          @click="toggleSelectFiltered"
        >
          {{ allFilteredSelected
            ? t('settings.providerDetail.clearFilteredSelection')
            : t('settings.providerDetail.selectAllFiltered', { n: filteredImportable.length }) }}
        </ReButton>
        <!--
          只看未加入：一次拉取常带回上百条，其中大半库里已经有了。
          勾上后列表只留「还没入库」的行，和「全部录入」提交的集合完全一致。
          没有任何已加入行时整颗不渲染（没什么可过滤的）。
        -->
        <el-checkbox
          v-if="knownInFetched > 0"
          v-model="onlyImportable"
          size="small"
          class="fetch-only-new"
        >
          {{ t('settings.providerDetail.onlyImportable') }}
        </el-checkbox>
      </div>
      <div class="fetch-actions">
        <span class="fetch-selected-count">
          <!-- 拉到的总数 / 已加入 / 已选：三个数字回答「还差多少」，比只给已选有用。
               「已加入」只统计本次拉取里已经在库的行，不把库内其它模型算进来。 -->
          {{ t('settings.providerDetail.fetchTotal', { n: fetched.length }) }}
          <template v-if="knownInFetched > 0">
            · {{ t('settings.providerDetail.fetchKnownCount', { n: knownInFetched }) }}
          </template>
          · {{ t('settings.providerDetail.fetchSelectedCount', { n: selected.length }) }}
        </span>
        <ReButton
          type="primary"
          :loading="importing"
          :disabled="selected.length === 0 || fetching"
          @click="handleImportSelected"
        >
          <template #icon><Download /></template>
          {{ importing
            ? t('settings.providerDetail.importing')
            : t('settings.providerDetail.importSelected', { n: selected.length }) }}
        </ReButton>
        <!--
          一键批量录入：只提交本次拉取里还没入库的行，整批走后端
          POST /providers/{id}/models/import-all，后端负责落库（已存在的跳过）。
          条数写进按钮，用户点之前就知道会新增多少。
        -->
        <ReButton
          :loading="importingAll"
          :disabled="importableRows.length === 0 || fetching"
          @click="handleImportAll"
        >
          <template #icon><Download /></template>
          {{ importingAll
            ? t('settings.providerDetail.importing')
            : t('settings.providerDetail.importAll', { n: importableRows.length }) }}
        </ReButton>
      </div>

      <div v-if="fetching" class="fetch-loading">
        <el-icon class="is-loading" style="font-size: 32px; color: var(--color-primary);">
          <Loading />
        </el-icon>
      </div>
      <div v-else class="pb-4">
        <div v-if="groups.length > 0" class="fetch-groups">
          <!--
            按「输入模态」分组：一行只归一个组（组键是它完整的输入集合，如 文本+图片），
            多模态模型不会被并进纯文本组里；组内按模型名自然排序，找起来不用从上往下扫。
            组标题右边的数字是当前筛选结果里该组的条数。
          -->
          <section v-for="group in groups" :key="group.key" class="fetch-group">
            <header class="fetch-group-head">
              <el-icon class="fetch-group-icon" :class="`kind-${group.key}`" :size="13">
                <component :is="group.icon" />
              </el-icon>
              <span class="fetch-group-label">{{ group.label }}</span>
              <span class="fetch-group-count">{{ group.rows.length }}</span>
            </header>
            <ul class="fetch-list">
              <li v-for="model in visibleRowsOf(group)" :key="model.modelName" class="fetch-row"
                :class="{ 'is-picked': isSelected(model), 'is-known': isKnown(model) }"
                @click="toggleRow(model)">
                <!-- 多选：默认不勾，用户逐条勾选后「录入选中」批量落库。
                     整行可点：点行内任意空白处就是勾上/取消，不必非要点中那个小方块；
                     方块自己 .stop，否则 change 与冒泡会各勾一次、等于没点。
                     已加入的行不参与勾选（disabled）：再选一次只会走「已存在」跳过，
                     却让「已选 N 条」这个数字骗人。 -->
                <el-checkbox
                  class="fetch-check"
                  :model-value="isSelected(model)"
                  :disabled="isKnown(model)"
                  @click.stop
                  @change="toggleRow(model)"
                />
                <!-- 模型行图标：模型自身 logo → 上游通道品牌 → 供应商 logo → 首字。
                     只画通道徽标时，取不到通道的行是空白，用户看到的就是「没有模型图标」。 -->
                <ModelRowLogo
                  class="fetch-brand"
                  :model="model"
                  :provider="currentProvider"
                  :size="20"
                />
                <div class="fetch-main">
                  <div class="fetch-id">
                    <span class="fetch-name" :title="fetchRowName(model)">{{ fetchRowDisplayName(model) }}</span>
                    <button
                      v-if="fetchRowId(model)"
                      type="button"
                      class="fetch-real-id"
                      :title="`真实模型 id：${fetchRowId(model)}（点击复制）`"
                      @click.stop="copyFetchId(model)"
                    >{{ fetchRowId(model) }}</button>
                    <!-- 价格 / 免费：上游 pricing 经后端归一成每百万 token 美元 -->
                    <span
                      v-if="modelPriceOf(model).known"
                      class="fetch-price"
                      :class="{ 'is-free': modelPriceOf(model).free }"
                    >
                      {{ priceText(model) }}
                    </span>
                    <!--
                      行内标签统一走 ModelTagStrip（图标 + tooltip）：
                      类型 / 细分类型 / 来源（本地·云 API）/ 管线角色（检测·识别·矫正）/ 特性。
                    -->
                    <ModelTagStrip :tags="rowTags(model)" :max="2" />
                  </div>
                  <!-- 输入 → 输出模态 + 上游规格并排：
                       模态与模型管理卡片 / 会话页选择面板同一口径（中间必须有箭头）；
                       规格（上下文 / 输出上限 / 知识截止 / 家族 / 缓存价 / 开源·附件）
                       全部来自上游 /models 的真实字段，缺哪项就不画哪项，不编造。 -->
                  <div class="fetch-meta">
                    <span
                      v-if="ioOf(model).input.length || ioOf(model).output.length"
                      class="fetch-io"
                      :title="ioTitleOf(model)"
                    >
                      <el-icon v-for="(k, i) in ioOf(model).input" :key="'fio-in-' + i"
                        class="io-i" :class="'kind-' + k" :size="12">
                        <component :is="MODALITY_ICON[k] || DocumentText24Regular" />
                      </el-icon>
                      <el-icon class="io-arrow" :size="10"><ArrowRight24Regular /></el-icon>
                      <el-icon v-for="(k, i) in ioOf(model).output" :key="'fio-out-' + i"
                        class="io-i" :class="'kind-' + k" :size="12">
                        <component :is="MODALITY_ICON[k] || DocumentText24Regular" />
                      </el-icon>
                    </span>
                    <!-- 规格条：整条 title 里给出原始数值与其余字段（发布日期、最后更新、
                         缓存写入价、任务清单），列表里只留一眼能读的短标签 -->
                    <span
                      v-if="specsOf(model).length"
                      class="fetch-specs"
                      :title="specTitleOf(model)"
                    >
                      <template v-for="(spec, i) in specsOf(model)" :key="'fs-' + i">
                        <span v-if="i" class="spec-sep">·</span>
                        <span class="spec-item">{{ spec }}</span>
                      </template>
                    </span>
                  </div>
                  <!-- 行内小字描述：后端 description 优先（ONNX 本地行自带真实描述），
                       云端上游目录不带描述时按 task 推类型说明，都没有则不渲染 -->
                  <div v-if="describeFetchRow(model)" class="fetch-desc">
                    {{ describeFetchRow(model) }}
                  </div>
                </div>
                <!-- 已加入的行给出明确的静止状态，不再给「选择」按钮：
                     点了只会预填一个已经存在的模型，用户会以为没生效。 -->
                <span v-if="isKnown(model)" class="fetch-known-badge">{{ t('settings.providerDetail.alreadyImported') }}</span>
                <ReButton v-else link type="primary" @click.stop="handleSelect(model)">
                  {{ t('settings.providerDetail.select') }}
                </ReButton>
              </li>
            </ul>
            <!-- 渐进渲染：大组先只渲染前 N 条，其余收进「展开全部」按钮 -->
            <button
              v-if="group.rows.length > visibleRowsOf(group).length || expandedGroups.has(group.key)"
              type="button"
              class="fetch-group-more"
              @click="toggleGroupExpand(group)"
            >
              {{ expandedGroups.has(group.key)
                ? t('settings.providerDetail.collapseGroup')
                : t('settings.providerDetail.expandAll', { n: group.rows.length }) }}
            </button>
          </section>
        </div>
        <!-- 拉取失败时显示错误信息，并提供「重新拉取」按钮（Connection 失败等可恢复错误） -->
        <ReErrorBar
          v-else-if="loadError"
          :message="loadError"
          :retry-text="t('settings.providerDetail.retryFetch')"
          @retry="retryFetch"
        />
        <!-- 无模型不是「操作成功」：统一 ReEmpty，保留明确的重新拉取动作 -->
        <ReEmpty v-else-if="hasFetched && routeHint" :description="routeHint">
          <ReButton type="primary" @click="retryFetch">{{ t('settings.providerDetail.retryFetch') }}</ReButton>
        </ReEmpty>
        <!-- 只有真正拉取过且无数据时才显示空状态；初始未拉取时不显示任何列表内容 -->
        <ReEmpty v-else-if="hasFetched && fetched.length === 0" :description="t('settings.providerDetail.noModelsReturned')">
          <ReButton type="primary" @click="retryFetch">{{ t('settings.providerDetail.retryFetch') }}</ReButton>
        </ReEmpty>
        <!-- 有数据但当前搜索词筛不出结果 -->
        <ReEmpty v-else-if="hasFetched" :description="t('settings.providerDetail.noMatchFound')" />
      </div>

      <!-- 逐条挑完就走；只想手工建一个（或供应商还没配好地址/Key）时走这里 -->
      <div class="fetch-foot">
        <ReButton link type="primary" @click="handleManual">
          {{ t('settings.providerDetail.manualAdd') }}
        </ReButton>
      </div>
    </div>
  </ReDialog>
</template>

<script setup lang="ts">
import { ref, computed, reactive } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Model } from '@/types/api'
import ReDialog from '@repo/ui/re-dialog'
import ReErrorBar from '@repo/ui/re-error-bar'
import ReEmpty from '@repo/ui/re-empty'
import {
  describeFetchRow, sourceBadgeFor, taskHintForName,
  deriveFetchedModelConfig, modelPriceOf, inferModelType,
} from './model.utils'
import {
  MODEL_SUBTYPE_LABELS, MODEL_TYPE_ICON, MODEL_TYPE_KIND, TASK_TO_TYPE, TYPE_TO_TASK,
} from './model.constants'
import { isChannelProvider, isKeylessChannelProvider, isWebProviderId } from './model.constants'
import { channelApi } from '@/services/javaApi'
import { SearchOutlined, ScienceOutlined } from '@vicons/material'
import {
  WrenchScrewdriver24Regular, LightbulbFilament24Regular,
  Desktop24Regular, Cloud24Regular, Scan24Regular, DocumentText24Regular, Wand24Regular,
  TextT24Regular, Image24Regular, Speaker224Regular, Video24Regular, Folder24Regular,
  ArrowRight24Regular,
} from '@vicons/fluent'
import { Loading, Download } from '@element-plus/icons-vue'
import { apiService } from '../../services/ApiService'
import { message } from '@repo/core'
import ModelTagStrip from './ModelTagStrip.vue'
import ModelRowLogo from './ModelRowLogo.vue'
import ReButton from '@repo/ui/re-button'

const emit = defineEmits<{
  /** 逐条挑一个模型 → 预填表单 */
  select: [model: any]
  /** 已经批量录入完成，父组件据此刷新供应商的模型列表 */
  imported: []
  /**
   * 全部录入（或渠道逐条）全部成功后发出：父组件据此关闭背后已打开的
   * 「新建模型」表单弹框——fetch 弹框自身关闭不会连带关掉它。
   */
  importFinished: []
  /** 打开手动新建模型表单（列表看不看得到都行，这里是逃生口） */
  manual: []
}>()

const { t } = useI18n()

const visible = ref(false)
const fetching = ref(false)
const importing = ref(false)
const searchName = ref('')
/** 只看未加入：渠道拉出来上百条时，过滤掉库内已有的行 */
const onlyImportable = ref(false)
const fetched = ref<any[]>([])
/** 正在批量录入「全部」 */
const importingAll = ref(false)
/** 已勾选的模型名（多选批量录入） */
const selected = ref<string[]>([])
const loadError = ref('')
/** 当前参数：open() 记住供应商，fetch 失败后「重新拉取」按钮用 */
const currentProvider = ref<any>(null)
/** 免费渠道提示：后端合并路由为空时只回传 hint，前端展示它而不是空状态 */
const routeHint = ref('')
/** 当前供应商标识：批量录入要按它落库，open 时记下，避免再以 props 里猜 */
const providerId = ref('')
/** 本次 open 的是否渠道 provider（决定 handleImportAll 走逐条 createModel 还是后端 import-all） */
const openIsChannel = ref(false)
/**
 * 本次列出的目录是否来自「免登录渠道」的内置清单。
 *
 * <p>免登录渠道的清单本身就是可用集合，逐条录入时应当直接启用；
 * 账号渠道的目录只是「上游有这些模型」，仍然默认不启用。</p>
 */
const openKeyless = ref(false)
/** 是否已经真正执行过拉取（用于区分「还没拉取」和「拉完了但没数据」） */
const hasFetched = ref(false)
let existingModels: any[] = []
/**
 * 已知在库里的模型名（打开时来自既有模型，每次录入成功后并入返回的新行）。
 * 用来判断「上游这次没返回的，是不是本来就录过了」——否则上游短返回时会误报
 * 「部分录入」，让用户对着已经录全的列表反复点。
 *
 * <p>用 {@code reactive(Set)} 而不是裸 Set：行上的「已加入」标记要在录入成功后
 * 立刻消失，裸 Set 的 {@code add()} 不会触发视图更新。</p>
 */
const knownPresent = reactive(new Set<string>())
/** 拉取列表行的模型名（上游条目字段名不统一，modelName/name/id 三处都可能有） */
const fetchRowName = (m: any) => String(m?.modelName ?? m?.name ?? m?.id ?? '')

/**
 * 行内展示名：优先别名（用户好记的展示名），无别名回退模型名。
 * 真实可调用 id 另外以次行展示（fetchRowId），避免「看懂了名字却复制不到 id」。
 */
const fetchRowDisplayName = (m: any): string => {
  const alias = String(m?.alias ?? '').trim()
  return alias || fetchRowName(m)
}

/** 行内真实 id（落库键）：优先上游 id，其次模型名；与展示名相同则不重复展示。 */
const fetchRowId = (m: any): string => {
  const id = String(m?.id ?? m?.model ?? m?.modelName ?? m?.name ?? '').trim()
  const name = fetchRowName(m)
  return id && id !== name ? id : ''
}

/** 复制真实 id（行点击是勾选，复制钮必须 stop 冒泡，避免误勾选）。 */
const copyFetchId = async (m: any) => {
  const id = fetchRowId(m)
  if (!id) return
  try {
    await navigator.clipboard.writeText(id)
    message.success(`已复制模型 id：${id}`, { duration: 2000 })
  } catch {
    message.warning(`模型 id：${id}`, { duration: 3000 })
  }
}

/** 非空数组优先，否则回退推导值 */
const listOr = (primary: any, fallback: any) =>
  Array.isArray(primary) && primary.length ? primary : fallback

/**
 * 归一错误文案，并按失败成因归类。
 *
 * <p>后端信封的成功 msg 是「操作成功」，个别链路会把它带进 error.message；
 * 这种成功文案绝不能当成错误展示，否则会出现「操作成功 + 重新拉取」的怪状态。
 * 在拿到真实错误后，再按 HTTP 状态 / 错误码 / 文案特征分成鉴权、地址、超时、
 * 网络四类，让用户知道「下一步该查什么」，而不是只回显上游错误原文。
 * 拿不到真实错误时返回空串，交给上层走「无数据 / 正常」分支。</p>
 *
 * @param error 捕获到的异常
 * @returns 可展示的错误文案；无有效错误时为空串
 */
const normalizeLoadError = (error: any): string => {
  if (!error) return ''
  const candidates = [
    error?.response?.data?.error,
    error?.response?.data?.msg,
    error?.data?.error,
    error?.data?.msg,
    error?.error,
    error?.message,
  ]
  let detail = ''
  for (const c of candidates) {
    const text = String(c ?? '').trim()
    if (text && text !== t('common.operationSuccess')) {
      detail = text
      break
    }
  }
  if (!detail) return ''
  const status = Number(error?.response?.status ?? error?.status ?? 0)
  const code = String(error?.code ?? error?.response?.data?.code ?? '').toUpperCase()
  if (status === 401 || status === 403
    || /401|403|unauthorized|forbidden|invalid.{0,12}key|api.?key|认证|鉴权|授权/i.test(detail)) {
    return t('settings.providerDetail.loadErrorAuth', { detail })
  }
  if (status === 404 || code === 'NOT_FOUND' || /404|not.?found/i.test(detail)) {
    return t('settings.providerDetail.loadErrorNotFound', { detail })
  }
  if (code === 'ETIMEDOUT' || code === 'ECONNABORTED'
    || /timeout|timed?.?out|超时/i.test(detail)) {
    return t('settings.providerDetail.loadErrorTimeout', { detail })
  }
  if (/network|socket|ECONNREFUSED|ENOTFOUND|ECONNRESET|ERR_NETWORK|Failed to fetch|连接/i.test(detail)) {
    return t('settings.providerDetail.loadErrorNetwork', { detail })
  }
  return t('settings.providerDetail.loadErrorGeneric', { detail })
}

/** 勾选状态 */
const isSelected = (m: any) => selected.value.includes(fetchRowName(m))

/**
 * 勾选/取消一行。
 *
 * @param m 上游模型行
 */
const toggleRow = (m: any) => {
  const key = fetchRowName(m)
  if (!key) return
  // 已经加入当前供应商的模型不参与勾选：再选一次只会走「已存在」跳过，
  // 却让「已选 N 条」这个数字骗人。
  if (knownPresent.has(key)) return
  const index = selected.value.indexOf(key)
  if (index >= 0) selected.value.splice(index, 1)
  else selected.value.push(key)
}

/** 这一行是否已经在库里（已加入当前供应商） */
const isKnown = (m: any): boolean => {
  const key = fetchRowName(m)
  return !!key && knownPresent.has(key)
}

/** 本次拉取里还没入库的行：只有这些值得勾选 / 批量录入 */
const importableRows = computed(() => fetched.value.filter((m: any) => !isKnown(m)))

/** 本次拉取里已经在库的行数（用于「共 N 条 · 已加入 M」的口径） */
const knownInFetched = computed(() => fetched.value.filter((m: any) => isKnown(m)).length)

/** 当前筛选结果里还没入库的行 */
const filteredImportable = computed(() => filtered.value.filter((m: any) => !isKnown(m)))

/** 当前筛选结果是否已全选（只算还没入库的行） */
const allFilteredSelected = computed(() =>
  filteredImportable.value.length > 0
  && filteredImportable.value.every((m: any) => isSelected(m)))

/**
 * 全选 / 取消全选当前筛选结果。
 *
 * <p>只作用于「筛选后且还没入库」的行：用户搜完 duckduckgo 再点全选，
 * 拿到的就是这 5 条，而不是把 186 条网关模型一起勾上。</p>
 */
const toggleSelectFiltered = () => {
  const keys = filteredImportable.value.map(fetchRowName).filter(Boolean)
  if (allFilteredSelected.value) {
    selected.value = selected.value.filter((k) => !keys.includes(k))
    return
  }
  for (const key of keys) {
    if (!selected.value.includes(key)) selected.value.push(key)
  }
}

/** 当前筛选结果里的免费模型（价格已知且输入输出均为 0） */
const freeRows = computed(() =>
  filtered.value.filter((m: any) => !isKnown(m) && modelPriceOf(m).free))

/** 免费行是否已全选 */
const allFreeSelected = computed(() =>
  freeRows.value.length > 0 && freeRows.value.every((m) => isSelected(m)))

/**
 * 全选/取消全选免费模型（只作用于当前筛选结果，配合搜索使用）。
 */
const toggleSelectFree = () => {
  const keys = freeRows.value.map(fetchRowName).filter(Boolean)
  if (allFreeSelected.value) {
    selected.value = selected.value.filter((k) => !keys.includes(k))
  } else {
    for (const key of keys) {
      if (!selected.value.includes(key)) selected.value.push(key)
    }
  }
}

/**
 * 价格文案：免费直接标注；有价格时显示「输入/输出 $/M」；未知不占位。
 *
 * @param m 上游模型行
 * @returns 文案；无价格信息时返回空串
 */
const priceText = (m: any): string => {
  const price = modelPriceOf(m)
  if (!price.known) return ''
  if (price.free) return t('settings.providerDetail.freeModel')
  const fmt = (v: number | null) => (v == null ? '—' : `$${Number(v.toFixed(4))}`)
  return t('settings.providerDetail.paidPrice', { input: fmt(price.input), output: fmt(price.output) })
}

/** 模态 → i18n 键（settings.providerDetail 下）：展示文案统一走 t()，不再硬编码中文 */
const MODALITY_LABEL_KEYS: Record<string, string> = {
  text: 'modalityText', image: 'modalityImage', audio: 'modalityAudio',
  video: 'modalityVideo', file: 'modalityFile', vector: 'modalityVector',
}
/** 模态展示名：未知模态回退原值，不编一个假名字 */
const modalityLabelOf = (k: string): string => {
  const key = MODALITY_LABEL_KEYS[k]
  return key ? t(`settings.providerDetail.${key}`) : k
}

const MODALITY_ICON: Record<string, any> = {
  text: TextT24Regular,
  image: Image24Regular,
  audio: Speaker224Regular,
  video: Video24Regular,
  file: DocumentText24Regular,
  vector: Folder24Regular,
}

/**
 * 输入 / 输出模态，拆成两个数组供「输入 → 输出」并排渲染。
 *
 * <p>上游 /models 极少携带价格，输入输出模态也不一定齐全；
 * 只展示上游 genuinely 声明的模态，没有时不渲染，不做假能力。</p>
 *
 * @param m 上游模型行
 * @returns { input, output }：小写模态键数组
 */
const ioOf = (m: any): { input: string[]; output: string[] } => {
  const cfg = m?.config || deriveFetchedModelConfig(m, String(m?.modelType || inferModelType(m) || 'text'))
  const norm = (list: any) =>
    (Array.isArray(list) ? list : [])
      .map((v: any) => String(v).toLowerCase())
      .filter((v: string) => !!v)
  return { input: norm(cfg?.inputCapabilities), output: norm(cfg?.outputCapabilities) }
}

/**
 * 「输入 → 输出」整行 tooltip：中文模态名，缺失一侧时留空。
 *
 * @param m 上游模型行
 * @returns 形如「输入：文本 → 输出：文本」
 */
const ioTitleOf = (m: any): string => {
  const io = ioOf(m)
  const label = (list: string[]) =>
    list.length ? list.map((v) => modalityLabelOf(v)).join(' + ') : '—'
  return t('settings.providerDetail.ioTitle', { input: label(io.input), output: label(io.output) })
}

const filtered = computed(() => {
  // 「只看未加入」先过一遍：渠道拉出来的 186 条里常常已经录了大半，
  // 用户要的是「还差哪些」，不是再从头翻一遍。
  const rows = onlyImportable.value
    ? fetched.value.filter((m) => !isKnown(m))
    : fetched.value
  if (!searchName.value) return rows
  const term = searchName.value.toLowerCase()
  // 除模型名外，同时匹配来源渠道（provider，如 duckduckgo）与描述：
  // 渠道模型的模型名不含渠道名（如 gpt-6-luna ← duckduckgo 渠道），
  // 只按名称搜会漏掉整个渠道，用户没法按「来源」挑模型
  return rows.filter((m) =>
    m.modelName.toLowerCase().includes(term)
    || String((m as any).provider || '').toLowerCase().includes(term)
    || String((m as any).description || '').toLowerCase().includes(term))
})

/** 输入模态的展示顺序，同时是「具体程度」顺序：越靠后越具体（文本 → 向量） */
const GROUP_PRIORITY = ['text', 'image', 'audio', 'video', 'file', 'vector']

/** 输入模态短名：组标题用它拼成「文本 + 图片输入」；文案与行内模态同源（走 i18n） */

/** 分组图标：与行内「输入 → 输出」的模态图标同一套 */
const GROUP_ICONS: Record<string, any> = {
  text: TextT24Regular,
  image: Image24Regular,
  audio: Speaker224Regular,
  video: Video24Regular,
  file: DocumentText24Regular,
  vector: Folder24Regular,
}

/**
 * 一行的输入模态集合（按 {@link GROUP_PRIORITY} 排好序）。
 *
 * <p>按「能吃什么输入」分组，不是按主项归类：视觉模型（文本 + 图片）自成一组，
 * 不会被并进纯文本组里、让人以为它只吃文字；上游没给模态时 {@link ioOf}
 * 已按类型兜底成文本，所以这里一定有组可归。</p>
 *
 * @param m 上游模型行
 * @returns 模态键列表，至少一项
 */
const groupInputsOf = (m: any): string[] => {
  const inputs = ioOf(m).input
  const known = GROUP_PRIORITY.filter((key) => inputs.includes(key))
  return known.length ? known : ['text']
}

/** 组内按模型名自然排序（claude-3-9 在 claude-3-10 前面，大小写不敏感） */
const sortByName = (rows: any[]) =>
  [...rows].sort((a, b) =>
    fetchRowName(a).localeCompare(fetchRowName(b), undefined, { numeric: true, sensitivity: 'base' }))

/**
 * 当前筛选结果按输入模态分组。
 *
 * @returns 组列表：同级里「输入种类少」的在前，同模态下按模型名排序
 */
const groups = computed(() => {
  const bucket = new Map<string, { inputs: string[]; rows: any[] }>()
  for (const m of filtered.value) {
    const inputs = groupInputsOf(m)
    const key = inputs.join('+')
    const hit = bucket.get(key)
    if (hit) hit.rows.push(m)
    else bucket.set(key, { inputs, rows: [m] })
  }
  // 组序：先按最具体的那个模态（文本组在最前、向量组在最后），再按输入种类数
  const rank = (inputs: string[]) => GROUP_PRIORITY.indexOf(inputs[inputs.length - 1])
  return [...bucket.entries()]
    .sort((a, b) => rank(a[1].inputs) - rank(b[1].inputs)
      || a[1].inputs.length - b[1].inputs.length)
    .map(([key, value]) => ({
      key,
      label: t('settings.providerDetail.groupInputsLabel', {
        inputs: value.inputs.map((k) => modalityLabelOf(k)).join(' + '),
      }),
      icon: GROUP_ICONS[value.inputs[value.inputs.length - 1]] || TextT24Regular,
      rows: sortByName(value.rows),
    }))
})

/**
 * 渐进渲染：一次拉取常带回上百条模型，全量挂载会卡住弹窗滚动。
 * 每组先只渲染前 {@link GROUP_PREVIEW_COUNT} 条，其余点「展开全部」再看；
 * 展开状态记在组键上（搜索过滤后组会重建，但键不变，展开态仍保留）。
 */
const GROUP_PREVIEW_COUNT = 30
const expandedGroups = reactive(new Set<string>())
/** 该组当前实际渲染的行：未展开时只取前 N 条 */
const visibleRowsOf = (group: any) => {
  const rows = group.rows || []
  if (rows.length <= GROUP_PREVIEW_COUNT || expandedGroups.has(group.key)) return rows
  return rows.slice(0, GROUP_PREVIEW_COUNT)
}
/** 展开 / 收起一组的全部行 */
const toggleGroupExpand = (group: any) => {
  if (expandedGroups.has(group.key)) expandedGroups.delete(group.key)
  else expandedGroups.add(group.key)
}

/** 宽松布尔：上游元数据有 boolean / 字符串 / 数字三种形态 */
const flagOn = (value: any): boolean =>
  value === true || value === 'true' || value === 1 || value === '1'

/**
 * 窗口 / 上限一类的数：1M / 128K / 800，无值返回空串。
 *
 * @param value 上游原始值
 * @returns 紧凑文案；不是正数时为空串
 */
const fmtWindow = (value: any): string => {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return ''
  if (n >= 1_000_000) return `${Math.round(n / 100_000) / 10}M`
  if (n >= 1000) return `${Math.round(n / 1000)}K`
  return String(n)
}

/**
 * 行内规格条：只挑一眼能读、且上游真的给了的字段。
 *
 * <p>上游 {@code /models} 的 {@code metrics} 已由后端提到行顶层
 * （{@code context_window} / {@code max_tokens} / {@code knowledge} / {@code family} /
 * {@code price_cache_hit_per_musd} / {@code open_weights} / {@code attachment}）。
 * 缺失项直接不画——空着比编一个默认值可信。</p>
 *
 * @param m 上游模型行
 * @returns 规格文案列表（可能为空）
 */
const specsOf = (m: any): string[] => {
  const specs: string[] = []
  const context = fmtWindow(m?.context_window ?? m?.contextWindow)
  if (context) specs.push(t('settings.providerDetail.specContext', { n: context }))
  const maxOutput = fmtWindow(m?.max_tokens ?? m?.maxTokens)
  if (maxOutput) specs.push(t('settings.providerDetail.specOutput', { n: maxOutput }))
  const knowledge = String(m?.knowledge ?? '').trim()
  if (knowledge) specs.push(t('settings.providerDetail.specKnowledge', { v: knowledge }))
  const family = String(m?.family ?? '').trim()
  if (family) specs.push(family)
  const cacheHit = Number(m?.price_cache_hit_per_musd ?? NaN)
  if (Number.isFinite(cacheHit) && cacheHit > 0) specs.push(t('settings.providerDetail.specCachePrice', { v: cacheHit }))
  if (flagOn(m?.open_weights ?? m?.config?.open_weights)) specs.push(t('settings.providerDetail.specOpenWeights'))
  if (flagOn(m?.attachment ?? m?.config?.attachment)) specs.push(t('settings.providerDetail.specAttachment'))
  return specs
}

/**
 * 规格条的悬停明细：原始数值 + 列表里没位置放的字段。
 *
 * @param m 上游模型行
 * @returns 多行合并成一行、以 · 分隔；无任何字段时为空串
 */
const specTitleOf = (m: any): string => {
  const parts: string[] = []
  const push = (label: string, value: any) => {
    const text = value === null || value === undefined ? '' : String(value).trim()
    if (text) parts.push(`${label} ${text}`)
  }
  push(t('settings.providerDetail.ttContext'), m?.context_window ?? m?.contextWindow)
  push(t('settings.providerDetail.ttMaxOutput'), m?.max_tokens ?? m?.maxTokens)
  push(t('settings.providerDetail.ttKnowledge'), m?.knowledge)
  push(t('settings.providerDetail.ttReleaseDate'), m?.release_date)
  push(t('settings.providerDetail.ttLastUpdated'), m?.last_updated)
  push(t('settings.providerDetail.ttCacheHit'), m?.price_cache_hit_per_musd)
  push(t('settings.providerDetail.ttCacheWrite'), m?.price_cache_write_per_musd)
  push(t('settings.providerDetail.ttFamily'), m?.family)
  const tasks = Array.isArray(m?.tasks) ? m.tasks.filter((task: any) => typeof task === 'string') : []
  if (tasks.length) parts.push(`${t('settings.providerDetail.ttTasks')} ${tasks.join(', ')}`)
  if (flagOn(m?.open_weights)) parts.push(t('settings.providerDetail.specOpenWeights'))
  if (flagOn(m?.attachment)) parts.push(t('settings.providerDetail.specAttachment'))
  if (flagOn(m?.reasoning)) parts.push(t('settings.providerDetail.ttReasoning'))
  if (flagOn(m?.tool_call)) parts.push(t('settings.providerDetail.ttToolCall'))
  return parts.join(' · ')
}

const getLableName = (type: string) => {
  switch (type) {
    case 'visual':
      return t('settings.providerDetail.visual')
    case 'tools':
      return t('settings.providerDetail.toolCalling')
    case 'thinking':
      return t('settings.providerDetail.mixedThinking')
    default:
      return type
  }
}

/**
 * 打开拉取列表。
 *
 * @param provider 供应商对象（含 id/apiUrl/apiKey）
 * @param models 该供应商已有的模型（用于「已有」标记）
 * @param fallbackToManual 拉不动时是否回退手工表单。**只有「添加模型」这个主入口
 *   才该回退**；从模型表单里点「获取」触发时不能回退——那会把用户已经填好的字段
 *   重置掉（openAdd 会清空表单）。
 */
const open = async (provider: any, models: any[], fallbackToManual = true) => {
  // 注册供应商：重新拉取（模型源连不上时 ReErrorBar 上的「重新拉取」）用
  currentProvider.value = provider
  // 账号渠道 provider：模型目录由渠道管理页统一管理，不走云端 fetchRemoteModels（没有 apiKey）
  const channelProviderFlag = isChannelProvider(provider)
  // 原始平台标识（后端 sys_account_channel.platform，如 DUCKDUCKGO / IMAGE-POLLINATIONS）。
  // ⚠️ 不能用 provider.platform：mapProvider 已把 platform 覆盖成「品牌名」，
  // 认不出品牌时会变成 custom，拿去查渠道会落到一个不存在的渠道上。
  const rawPlatform = String(provider?.rawPlatform || provider?.platform || provider?.provider || '').toLowerCase()
  const channelPlatform = String(rawPlatform || provider?.id || '').toLowerCase()
  // FreeChannel 是路由聚合渠道，不是 OAuth 渠道：即使不配置自身 Key，也应直接
  // 读取后端运行时合并的模型清单（渠道管理已启用模型 + 静态兜底），
  // 而不是拦在「请先配 API 地址与 Key」。
  const freeChannelProvider = rawPlatform === 'free-channel' || rawPlatform === 'free'
  // 免登录内置渠道（DuckDuckGo 等）：没有地址、没有 Key，模型目录由后端 ChatClient
  // 扩展提供；渠道管理物化出来的 chat-<渠道> 行同样按这个口径处理（不走去 /api/channels 查账号）
  const keylessProvider = isKeylessChannelProvider(provider)

  // 本地推理（ONNX / GGUF）无需 base_url 与 Key：模型目录由后端本地模型门面/注册表提供，
  // 不能沿用云端提供商的「必须配好地址和 Key 才允许拉取」的前置校验，否则加模型流程会被堵死
  // Web 浏览器推理与 ONNX 同为本地范畴：没有上游地址与 Key，
  // 模型目录由后端内置目录（fetchWebModelsCatalog）提供，不走 Key 前置校验
  const isLocalProvider =
    provider?.id === 'onnx' ||
    provider?.provider_id === 'onnx' ||
    String(provider?.platform || provider?.provider || '').toLowerCase().includes('onnx') ||
    provider?.id === 'gguf' ||
    provider?.provider_id === 'gguf' ||
    String(provider?.platform || provider?.provider || '').toLowerCase().includes('gguf') ||
    isWebProviderId(provider?.id) || isWebProviderId(provider?.provider_id) ||
    isWebProviderId(provider?.platform) || isWebProviderId(provider?.provider)

  if (channelProviderFlag && !keylessProvider) {
    // 渠道 provider：从渠道管理页拉取已启用模型（渠道总开关 + 单模型开关双重过滤）
    providerId.value = provider?.id || provider?.provider_id || ''
    openIsChannel.value = true
    openKeyless.value = false
    existingModels = models || []
    knownPresent.clear()
    for (const m of existingModels) {
      const n = String(m?.model ?? m?.modelName ?? '')
      if (n) knownPresent.add(n)
    }
    searchName.value = ''
    onlyImportable.value = false
    fetched.value = []
    selected.value = []
    loadError.value = ''
    routeHint.value = ''
    visible.value = true
    fetching.value = true
    hasFetched.value = false
    try {
      const res: any = await channelApi.list()
      const allChannels: any[] = (res as any)?.data ?? res
      const channelList = Array.isArray(allChannels) ? allChannels : []
      const hit = channelList.find((c: any) => c.channel === channelPlatform || c.providerId === provider?.id)
      // /api/channels 只列「需要登录账号」的 AI 渠道；文生图 / 视频 / 3D 这类免登录
      // 内置渠道不在里面，但它们在 /api/providers 里同样是 oauth 形态的行。
      // 所以这里不再一找不到就报错：先按渠道标识问一次内置目录，能拿到就照常展示。
      if (hit && hit.enabled === false) throw new Error(t('settings.providerDetail.errChannelDisabled'))
      // 渠道摘要里的 models 是「这个渠道已导入的模型行」（含未启用），不是「已启用」。
      // 获取模型要回答的是「这个渠道有哪些模型」：只取 enabled 会让 82 个模型的渠道
      // 只显示 1 个，其它渠道看起来一个都没有。
      let rawModels: any[] = Array.isArray(hit?.models) ? hit.models : []
      // 免登录渠道不在 /api/channels 里（那份清单只有账号渠道），但从渠道管理页
      // 「拉取模型」落库的行是真实存在的。不补这一次读取，弹框只显示实时目录，
      // 目录为空（如视频渠道）时还会误报「未找到该渠道」。
      if (!hit) {
        try {
          const cfg: any = await channelApi.modelConfig(channelPlatform)
          const savedRows = (cfg?.data ?? cfg)?.models
          if (Array.isArray(savedRows) && savedRows.length) rawModels = savedRows
        } catch {
          // 渠道存在但还没有落库行：保持空列表，由实时目录决定
        }
      }
      // 实时目录：账号渠道 = 该账号此刻可用的模型（未绑定账号时拿不到，不算错误）；
      // 免登录渠道 = 客户端内置清单（含文生图 / 视频 / 3D 渠道的生成模型）。
      let liveModels: any[] = []
      // 后端确认这是免登录渠道（keyless）：此时「0 个模型」是实现没声明清单，
      // 不是渠道不存在，提示语要分开，否则用户会去找一个已经存在的渠道。
      let liveKeyless = false
      try {
        const primary = (hit?.connections ?? []).find((x: any) => x?.primary)
        const live: any = await channelApi.listModels(
          channelPlatform,
          primary?.label ? { label: primary.label } : {},
        )
        const liveBody = live?.data ?? live
        if (liveBody?.keyless === true) {
          openKeyless.value = true
          liveKeyless = true
        }
        const rows = liveBody?.models
        if (Array.isArray(rows)) liveModels = rows
      } catch (error: any) {
        // 「还没有绑定账号」是正常状态：库里已导入的行依然可用，只在顶部说明原因。
        const msg = String(error?.message ?? '').trim()
        if (msg) routeHint.value = msg
      }
      // 渠道摘要、库内行、内置目录全都拿不到：说明这个 provider 既不是账号渠道，
      // 也没有对应 SPI，报一条能指导操作的话，而不是给一个空列表。
      if (!hit && liveModels.length === 0 && rawModels.length === 0) {
        throw new Error(liveKeyless
          ? t('settings.providerDetail.errKeylessNoCatalog')
          : t('settings.providerDetail.errChannelNotFound'))
      }
      // 免登录渠道的清单为空但库里已有行：说明实现没声明目录，展示已落库的模型，
      // 顶部说明原因，而不是把用户已有模型藏起来。
      if (liveKeyless && liveModels.length === 0 && rawModels.length > 0 && !routeHint.value) {
        routeHint.value = t('settings.providerDetail.hintKeylessNoCatalog')
      }
      // 以模型名为键合并：库里行优先（带 enabled / alias / 价格 / 上下文窗口），
      // 实时目录补上「还没导入」的模型。这样每个渠道都能列出自己的 chat + image 模型。
      const merged = new Map<string, any>()
      for (const m of rawModels) {
        const name = m.model || m.modelName || m.alias || m.id
        if (name) merged.set(String(name), { ...m })
      }
      for (const m of liveModels) {
        const name = m.id || m.name || m.model
        if (!name) continue
        const key = String(name)
        const saved = merged.get(key)
        merged.set(key, saved ? { ...m, ...saved } : { ...m })
      }
      const apiModels: any[] = [...merged.values()].map((m: any) => {
        // 不要把渠道管理返回的价格、modality、tasks 等元数据裁掉；模型列表要能说明
        // 输入/输出能力以及是否免费。渠道摘要字段可能是 contextWindow 驼峰形式。
        const modelName = m.model || m.modelName || m.alias || m.id
        const modelType = String(m.modelType || inferModelType(m) || 'text')
        const config = deriveFetchedModelConfig({
          ...m,
          context_window: m.context_window ?? m.contextWindow,
        }, modelType)
        return { ...m, modelName, modelType, config }
      })
      const enriched = apiModels.map((apiModel: any) => {
        const existing = existingModels.find((m: any) => m.modelName === apiModel.modelName || m.model === apiModel.modelName)
        if (!existing) return apiModel
        const oldConfig = existing.config || {}
        return {
          ...apiModel,
          id: existing.id,
          config: {
            ...apiModel.config,
            ...oldConfig,
            inputCapabilities: listOr(oldConfig.inputCapabilities, apiModel.config.inputCapabilities),
            outputCapabilities: listOr(oldConfig.outputCapabilities, apiModel.config.outputCapabilities),
            features: listOr(oldConfig.features, apiModel.config.features),
          },
        }
      })
      fetched.value = enriched
      // 明确清除旧错误：渠道拉取成功，不能留上一次的痕迹
      loadError.value = ''
      if (enriched.length > 0) {
        message.success(
          t('settings.providerDetail.fetchSuccess', { n: enriched.length }),
          { duration: 2000 },
        )
      }
    } catch (error: any) {
      fetched.value = []
      loadError.value = normalizeLoadError(error)
      console.error('拉取渠道模型失败:', error)
    } finally {
      fetching.value = false
      hasFetched.value = true
    }
    return
  }

  if (!isLocalProvider && !freeChannelProvider && !keylessProvider) {
    const hasApiKey =
      provider.apiKey ||
      (provider.apiKeyList && provider.apiKeyList.length > 0) ||
      (provider.api_keys && provider.api_keys.length > 0)
    if (!provider.apiUrl || !hasApiKey) {
      message.error(
        t('settings.providerDetail.configApiError'),
        { duration: 2000 },
      )
      // 没配地址/Key 就拉不到目录，此时如果既不开列表也不开表单，
      // 用户会被卡死在「添加模型」按钮上 —— 主入口直接退回手工新建表单；
      // 表单内点「获取」的分支不回退（见 open 的 fallbackToManual）。
      if (fallbackToManual) {
        emit('manual')
      }
      return
    }
  }

  providerId.value = provider?.id || provider?.provider_id || ''
  openIsChannel.value = false
  openKeyless.value = false
  existingModels = models || []
  knownPresent.clear()
  for (const m of existingModels) {
    const n = String(m?.model ?? m?.modelName ?? '')
    if (n) knownPresent.add(n)
  }
  searchName.value = ''
  fetched.value = []
  selected.value = []
  loadError.value = ''
  routeHint.value = ''
  visible.value = true
  fetching.value = true
  hasFetched.value = false
  try {
    const data = await apiService.fetchRemoteModels(provider.id)
    // 上游鉴权失败时后端返回 200 + success:false（避免被误判为会话过期而登出）
    if (data && data.success === false) {
      throw new Error(data.error || t('settings.providerDetail.fetchFailed'))
    }
    // 免费渠道：模型列表来自后端运行时合并的路由表（渠道管理已启用模型 +
    // 静态兜底 + Magpie 网关，不是调上游 /models），行用 route_keys 标记
    // （key 即路由键，也是模型名，命中 ChatClient.route(model) 的路由键）。
    // 无可用模型时只有 hint 没有模型——后端不抛错，前端也不抛：给用户提示，
    // 让用户去渠道管理启用模型、检查上游连接后再拉。
    const dataField = data?.data as any | undefined
    const isFreeChannel = Boolean(data?.route_keys) || Boolean(dataField?.route_keys)
    const routeHintMessage = (data?.hint as string | undefined) || (dataField?.hint as string | undefined) || ''
    // hint 不限于免费渠道：连接失败时后端回空列表 + hint，这里同样展示，
    // 避免用户只看到一句「无匹配」而不知道原因。
    routeHint.value = routeHintMessage
    const models = isFreeChannel
      ? (Array.isArray(dataField?.models) ? dataField.models : [])
      : (data.items ?? (Array.isArray(dataField) ? dataField : dataField?.items) ?? [])
    const apiModels: Model[] = models
    const enriched = apiModels.map((apiModel: any) => {
      const key = String(apiModel?.id ?? apiModel?.name ?? apiModel?.modelName ?? '')
      // 规范类型：上游行的 tasks / 模型名推断；输入输出能力、窗口、采样参数、
      // 能力开关由 deriveFetchedModelConfig 从上游元数据推导，避免选中后表单全空。
      const type = String(apiModel?.modelType || inferModelType(apiModel) || 'text')
      const derived = deriveFetchedModelConfig(apiModel, type)
      const rowName = apiModel?.modelName || apiModel?.name || key
      const existing = existingModels.find((m: any) =>
        m?.modelName === rowName || m?.model === rowName)
      // 已存在的模型：以库里的配置为准，但空数组/空值不能盖掉从上游推导出的能力，
      // 否则重新拉取后表单里的输入输出又回到空。
      const config = existing?.config
        ? {
            ...derived,
            ...existing.config,
            inputCapabilities: listOr(existing.config.inputCapabilities, derived.inputCapabilities),
            outputCapabilities: listOr(existing.config.outputCapabilities, derived.outputCapabilities),
            features: listOr(existing.config.features, derived.features),
          }
        : derived
      return {
        ...apiModel,
        modelName: rowName,
        modelType: existing?.modelType || type,
        ...(existing?.id ? { id: existing.id } : {}),
        config,
      }
    })
    fetched.value = enriched
    // 明确清除旧错误：上游拉取成功，不能留上一次的痕迹
    loadError.value = ''
    if (isFreeChannel) {
      // 有模型时提示拉取完成；无可用模型时只展示 hint（空列表不是成功，不要贺电）
      if (routeHintMessage) {
        message.warning(routeHintMessage, { duration: 5000 })
      } else if (enriched.length) {
        message.success(t('settings.providerDetail.fetchSuccess', { n: enriched.length }), { duration: 2000 })
      }
    } else {
      if (enriched.length) {
        message.success(t('settings.providerDetail.fetchSuccess', { n: enriched.length }), { duration: 2000 })
      } else if (routeHintMessage) {
        message.warning(routeHintMessage, { duration: 5000 })
      }
    }
  } catch (error: any) {
    fetched.value = []
    loadError.value = normalizeLoadError(error)
    console.error('获取模型列表失败:', error)
  } finally {
    fetching.value = false
    hasFetched.value = true
  }
}

/**
 * 上游 task → i18n 键（settings.providerDetail 下）。与 TYPE_META /
 * DefaultModelSettings 的 TYPE_LABELS 同义，这里只为弹窗服务，不动那两处。
 */
const FETCH_TASK_LABEL_KEYS: Record<string, string> = {
  embedding: 'taskEmbedding',
  rerank: 'taskRerank',
  image_generation: 'taskImageGeneration',
  image_edit: 'taskImageGeneration',
  video_generation: 'taskVideoGeneration',
  speech_recognition: 'taskSpeechRecognition',
  speech_synthesis: 'taskSpeechSynthesis',
  asr: 'taskSpeechRecognition',
  tts: 'taskSpeechSynthesis',
  image: 'taskImageGeneration',
  video: 'taskVideoGeneration',
  image_cv: 'taskImageCv',
  detection: 'taskDetection',
  detect: 'taskDetection',
  object_detection: 'taskDetection',
  ocr: 'taskOcr',
  ocr_recognition: 'taskOcr',
  face: 'taskFace',
  face_recognition: 'taskFace',
  layout: 'taskLayout',
}
const typeLabelFor = (task: any): string => {
  const tl = String(task || '').toLowerCase()
  const key = FETCH_TASK_LABEL_KEYS[tl]
  return key ? t(`settings.providerDetail.${key}`) : String(task || '')
}

const subTypeFor = (m: any): string => {
  const direct = m?.subtype ?? m?.subType ?? m?.modelSubType ?? m?.config?.subType ?? m?.config?.modelSubType
  if (direct) return String(direct).trim()
  if (Array.isArray(m?.capabilities)) {
    for (const c of m.capabilities) {
      const sub = typeof c === 'object' ? (c?.subtype ?? c?.subType) : undefined
      if (sub) return String(sub).trim()
    }
  }
  return ''
}

/**
 * 类型徽标（修复 Q3 报告的误标）。
 *
 * <p>云端上游条目没有 modelType（落库时才有），原模板 `modelType !== 'text'` 恒真，
 * 对话模型也被打上「嵌入」。这里走 capabilities.task / task / tasks 的真实信息
 * 推断：chat/realtime_conversation 这类不显示徽标，其它类型显示中文。</p>
 *
 * @param m 上游条目
 * @returns { label, kind }；不该显示时返回 null
 */
const fetchTypeBadge = (m: any): { label: string; kind: string } | null => {
  const direct = String(m?.modelType ?? '').trim()
  if (direct) {
    if (direct === 'text') return null
    const label = typeLabelFor(direct) || direct
    const sub = subTypeFor(m)
    const subLabel = sub ? MODEL_SUBTYPE_LABELS[sub] || sub : ''
    return { label: subLabel ? `${label} · ${subLabel}` : label, kind: direct }
  }
  const tasks: string[] = []
  const push = (t: any) => {
    if (typeof t === 'string' && t.trim() && !tasks.includes(t.trim())) tasks.push(t.trim())
  }
  const one = (m?.task ?? m?.model_type ?? m?.type)
  if (typeof one === 'string') push(one)
  if (Array.isArray(m?.tasks)) m.tasks.forEach(push)
  if (Array.isArray(m?.capabilities)) {
    m.capabilities.forEach((c: any) => push(typeof c === 'string' ? c : c?.task))
  }
  for (const t of tasks) {
    const tl = t.toLowerCase()
    if (tl === 'chat' || tl === 'realtime_conversation' || tl === 'text' || tl === 'text_generation') continue
    const label = typeLabelFor(t) || t
    const sub = subTypeFor(m)
    const subLabel = sub ? MODEL_SUBTYPE_LABELS[sub] || sub : ''
    return { label: subLabel ? `${label} · ${subLabel}` : label, kind: tl }
  }
  return null
}

/** 来源徽标：整场弹窗同一个供应商，算一次即可 */
const fetchSourceBadge = computed(() => sourceBadgeFor(providerId.value))

/** 管线角色（检测/识别/矫正）→ 图标 */
const HINT_ICONS: Record<string, any> = {
  检测: Scan24Regular,
  识别: DocumentText24Regular,
  矫正: Wand24Regular,
}

/** 特性 key → 图标 */
const FEATURE_ICONS: Record<string, any> = {
  tools: WrenchScrewdriver24Regular,
  thinking: LightbulbFilament24Regular,
  visual: ScienceOutlined,
  'web-search': ScienceOutlined,
}

/**
 * 把一行上游模型的各项标识组装成标签条标签（图标 + tooltip）。
 *
 * <p>组成顺序：类型 → 细分类型 → 来源 → 管线角色 → 特性。
 * 由 {@link ModelTagStrip} 统一渲染为「最多 2 个，其余 +N，悬停看全」。</p>
 *
 * <p>类型徽标原先是一个复合字符串（`OCR识别 · 文字识别`），在 600px 的弹框里
 * 单独就占 100px 以上。这里把它拆成**两个独立标签**，各自带图标，tooltip 各自
 * 给出名称；kind 经 {@link TASK_TO_TYPE} 归一到规范类型，以便取到图标与配色。</p>
 *
 * @param m 上游模型行
 * @returns 标签项列表（可能为空）
 */
const rowTags = (m: any) => {
  const tags: Array<{ key: string; label: string; icon: any; kind: string }> = []

  // ① 类型 + 细分类型（fetchTypeBadge 已做推断，这里只拆开展示）
  const badge = fetchTypeBadge(m)
  if (badge) {
    const rawKind = String(badge.kind || '').toLowerCase()
    const typeKey = TASK_TO_TYPE[rawKind] || rawKind || 'text'
    const [mainLabel, subLabel] = String(badge.label || '').split('·').map((s) => s.trim())
    if (mainLabel) {
      tags.push({
        key: `type:${typeKey}`,
        label: mainLabel,
        icon: MODEL_TYPE_ICON[typeKey] || ScienceOutlined,
        kind: MODEL_TYPE_KIND[typeKey] || 'chat',
      })
    }
    if (subLabel) {
      tags.push({
        key: `sub:${subLabel}`,
        label: subLabel,
        icon: MODEL_TYPE_ICON[typeKey] || Scan24Regular,
        kind: MODEL_TYPE_KIND[typeKey] || 'info',
      })
    }
  }

  // ② 来源：本地推理 vs 云 API（本地/云必须一眼分开，图标也要能区分）
  const src = fetchSourceBadge.value
  if (src?.label) {
    const local = src.kind === 'local'
    tags.push({
      key: `src:${src.kind}`,
      label: src.label,
      icon: local ? Desktop24Regular : Cloud24Regular,
      kind: local ? 'tool' : 'info',
    })
  }

  // ③ 管线角色（检测 / 识别 / 矫正）——只影响显示，不动任何分组
  const hint = taskHintForName(m?.modelName)
  if (hint) {
    tags.push({
      key: `hint:${hint}`,
      label: t('settings.providerDetail.pipelineRole', { role: hint }),
      icon: HINT_ICONS[hint] || Scan24Regular,
      kind: 'doc',
    })
  }

  // ④ 特性
  for (const f of m?.config?.features || []) {
    tags.push({
      key: `feat:${f}`,
      label: getLableName(f),
      icon: FEATURE_ICONS[f] || ScienceOutlined,
      kind: 'tool',
    })
  }

  return tags
}

const close = () => { visible.value = false }

/**
 * 重新拉取：用 open() 记住的供应商再跑一次（远程拉取 / 渠道拉取两者的错误都归到
 * loadError，所以只靠它就能决定走哪条路）。loadError 由 open() 在 fetch 前清空、
 * fetch 成功后再次确认清空，确保重新拉取成功时错误的痕迹不残留。
 */
const retryFetch = async () => {
  if (!currentProvider.value) return
  loadError.value = ''
  await open(currentProvider.value, existingModels)
}
/** 点击「手动添加」：先关掉 fetchDialog，让表单-dialog 露出来。
 * 表单-dialog 在「添加模型」时就已打开，这里不能调 openAdd 重置用户内容。 */
const handleManual = () => {
  visible.value = false
  emit('manual')
}
defineExpose({ open, close })

const handleSelect = (model: any) => {
  visible.value = false
  emit('select', model)
}

/**
 * 取模型行自己声明的任务类型。
 *
 * <p>渠道行（尤其视频 / 3D）的 {@code tasks} 是后端 SPI 给的权威能力，
 * {@code inferModelType} 认不出 {@code model_3d} 时会退回 {@code text}，
 * 直接用它会把这个模型录成「对话」。所以先信 {@code tasks}，再按类型兜底。</p>
 *
 * @param m 上游模型行
 * @returns 任务类型；无声明返回空串
 */
const rowTask = (m: any): string => {
  const list = Array.isArray(m?.tasks) ? m.tasks : []
  for (const t of list) {
    const key = String(t ?? '').trim().toLowerCase()
    if (key) return key
  }
  const single = String(m?.task ?? '').trim().toLowerCase()
  return single
}

/**
 * 把一行上游模型整理成「保存模型」接口的入参。
 *
 * <p>渠道 provider 没有后端 import-all 通路，只能逐条 createModel；
 * 这里带上推导出的能力/参数，避免录进来的模型丢失上游元数据。</p>
 *
 * @param m 上游模型行
 * @returns createModel 入参
 */
const createModelPayload = (m: any) => {
  const type = String(m?.modelType || inferModelType(m) || 'text')
  const cfg = m?.config && Object.keys(m.config).length ? m.config : deriveFetchedModelConfig(m, type)
  const caps = Array.isArray((cfg as any).capabilities) ? (cfg as any).capabilities : []
  return {
    providerId: providerId.value,
    modelName: fetchRowName(m),
    alias: m?.alias || '',
    modelType: type,
    // 开关取自上游行，不预设常量：账号渠道没声明就按关闭录入，由管理员按需开启；
    // 免登录渠道（对话 / 出图 / 视频 / 3D）的清单本身就是可用集合，直接启用。
    enabled: openKeyless.value ? true : m?.enabled === true,
    sort_order: 0,
    config: cfg,
    capabilities: [{ task: rowTask(m) || TYPE_TO_TASK[type] || 'chat', traits: [] }],
    attachment: caps.includes('attachment'),
    reasoning: caps.includes('reasoning'),
    tool_call: caps.includes('tool_call'),
    temperature_supported: caps.includes('temperature'),
    open_weights: caps.includes('open_weights'),
    // 模型描述：上游 description（或 summary），与保存后的模型副标题保持一致
    ...(m?.description || m?.summary ? { description: m.description || m.summary } : {}),
    ...(m?.family ? { family: m.family } : {}),
    ...(m?.knowledge ? { knowledge: m.knowledge } : {}),
    ...(m?.release_date ? { release_date: m.release_date } : {}),
    ...(m?.last_updated ? { last_updated: m.last_updated } : {}),
    ...(m?.modalities ? { modalities: m.modalities } : {}),
    ...(Array.isArray(m?.thinking_efforts) ? { thinking_efforts: m.thinking_efforts } : {}),
  }
}

/**
 * 一键批量录入（全部还没入库的行）。
 *
 * <p>不再把已加入的模型一起提交：它们在库里已有行，重复提交只会得到一串
 * 「已存在」跳过，用户看到的「录入 N 条」和他实际新增的数量对不上。</p>
 */
const handleImportAll = async () => {
  if (importingAll.value || importing.value || !providerId.value || importableRows.value.length === 0) return
  importingAll.value = true
  try {
    await doImport(importableRows.value, true)
  } finally {
    importingAll.value = false
  }
}

/**
 * 录入勾选的模型（多选）。
 */
const handleImportSelected = async () => {
  if (importing.value || importingAll.value || !providerId.value || selected.value.length === 0) return
  importing.value = true
  try {
    await doImport(fetched.value.filter((m) => isSelected(m)), false)
  } finally {
    importing.value = false
  }
}

/**
 * 执行批量录入。
 *
 * <p>非渠道 provider 统一走后端 import-all：选中子集时把模型名放进
 * {@code models} 过滤，仍复用后端同一套元数据回填与去重逻辑
 * （逐条 createModel 会丢掉上游 metrics）。</p>
 *
 * @param rows  待录入行
 * @param isAll 是否「全部录入」
 */
const doImport = async (rows: any[], isAll: boolean) => {
  if (!providerId.value || rows.length === 0) return
  try {
    // 账号渠道 provider：后端 import-all 走 fetchModelsFromUpstream，对 oauth 类 provider 会失败
    // 渠道 provider 逐条走 createModel（PUT /api/provider-models）
    if (openIsChannel.value) {
      // 逐条创建，已存在的跳过
      let imported = 0
      let skipped = 0
      for (const m of rows) {
        const name = fetchRowName(m)
        if (!name || knownPresent.has(name)) { skipped++; continue }
        try {
          await apiService.createModel(createModelPayload(m))
          knownPresent.add(name)
          imported++
        } catch (e: any) {
          // 已存在等错误视为跳过
          if (String(e?.message || '').includes('已存在') || String(e?.message || '').includes('exist')) skipped++
          else throw e
        }
      }
      message.success(
        t('settings.providerDetail.importDone', { imported, skipped }),
        { duration: 3000 },
      )
      emit('imported')
      emit('importFinished')
      visible.value = false
      return
    }

    const names = rows.map(fetchRowName).filter(Boolean)
    const res = await apiService.importAllModels(
      providerId.value,
      isAll ? undefined : { models: names },
    )
    const imported = Number(res?.imported ?? 0)
    const skipped = Number(res?.skipped ?? 0)
    const total = Number(res?.total ?? imported + skipped)
    if (total === 0) {
      // 后端没返回/没有可录入模型不是成功：清空列表，交给 ReEmpty +「重新拉取」状态提示。
      fetched.value = []
      selected.value = []
      return
    }
    const processed = imported + skipped
    const expected = rows.length
    for (const row of res?.models || []) {
      const n = String(row?.model ?? row?.modelName ?? '')
      if (n) knownPresent.add(n)
    }
    const missingLocally = rows.filter((m) => !knownPresent.has(fetchRowName(m))).length
    if (processed < expected && missingLocally > 0) {
      message.warning(
        t('settings.providerDetail.importPartialDesc', { got: processed, expected, imported, skipped }),
        { duration: 6000 },
      )
      emit('imported')
      return
    }
    message.success(
      t('settings.providerDetail.importDone', { imported, skipped }),
      { duration: 3000 },
    )
    emit('imported')
    emit('importFinished')
    visible.value = false
  } catch (error: any) {
    message.error(
      error?.response?.data?.message
        || error?.response?.data?.msg
        || error?.data?.error
        || error?.message
        || String(error),
      { duration: 5000 },
    )
  }
}
</script>

<style scoped>
/* 吸顶行：内容是外层 .dialog-content-wrapper 在滚，
   这一行必须自带不透明底色，否则滚动的行会从它底下透出来
   （表现就是「全选免费」看起来透明、背景压到上面）。
   padding 与负 margin 配平，只为把色带上下撑开、不改原有布局间距；
   下方多留 10px，滚动时被裁掉的行不会紧贴搜索框底边。 */
.fetch-search {
  position: sticky;
  top: 0;
  z-index: 10;
  padding: 8px 0 10px;
  margin: -8px 0 2px;
  background: var(--el-bg-color);
  /* 搜索框 + 「全部录入」并排：录入是主操作，不能藏在列表里 */
  display: flex;
  align-items: center;
  gap: 8px;
  /* 窄屏 / 多颗辅助按钮时折行，不把搜索框压成一条细缝 */
  flex-wrap: wrap;
  row-gap: 8px;
}
.fetch-input { flex: 1; min-width: 0; }
/* 只看未加入：Element Plus 的 el-checkbox 自带 30px 右外边距，
   放在这排按钮末尾会把「全部录入」挤到换行，压掉 */
.fetch-only-new { flex-shrink: 0; margin-right: 0; font-size: 12px; }
/* 多选批量录入：勾选态 + 底部操作条 */
.fetch-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 12px;
  margin-bottom: 16px;
}
.fetch-selected-count {
  margin-right: auto;
  font-size: 12px;
  color: var(--color-text-gray);
}
.fetch-check { flex-shrink: 0; margin-right: 10px; }
.fetch-row.is-picked { background: color-mix(in srgb, var(--color-primary) 8%, transparent); }
/* 已加入的行：整行降饱和 + 不可点勾选，视觉上「这条已经处理过」。
   不用 opacity，否则文字会跟着发灰、读不清。 */
.fetch-row.is-known { cursor: default; background: var(--el-fill-color-lighter); }
.fetch-row.is-known:hover { background: var(--el-fill-color-lighter); }
.fetch-row.is-known .fetch-name { color: var(--el-text-color-secondary); }
.fetch-known-badge {
  flex-shrink: 0;
  padding: 0 8px;
  font-size: 11.5px;
  line-height: 20px;
  border-radius: 10px;
  color: var(--el-color-success);
  background: color-mix(in srgb, var(--el-color-success) 12%, transparent);
  white-space: nowrap;
}
.fetch-price {
  flex-shrink: 0;
  padding: 0 6px;
  font-size: 11.5px;
  line-height: 18px;
  color: var(--color-text-gray);
  border-radius: var(--el-radius-sm, 4px);
  background: var(--el-fill-color-light);
}
.fetch-price.is-free {
  color: var(--el-color-success);
  background: color-mix(in srgb, var(--el-color-success) 12%, transparent);
}
.fetch-price.is-unknown {
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color);
}
.fetch-foot {
  display: flex;
  justify-content: flex-end;
  padding-top: 4px;
}
.fetch-loading { display: flex; justify-content: center; align-items: center; padding: 48px 0; }
.fetch-list {
  border: 1px solid var(--el-border-color-lighter);
  /* 原值 10px → lg 档（距 8/12 等距，本仓统一取 12px） */
  border-radius: var(--el-radius-lg, 12px);
  overflow: hidden;
}
/* 按输入模态分组：每组一个标题 + 一个圆角列表，组间留 14px（与 koi 间距档一致） */
.fetch-groups { display: flex; flex-direction: column; gap: 14px; }
.fetch-group-head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--color-text);
}
.fetch-group-label { line-height: 16px; }
.fetch-group-count {
  font-size: 11px;
  font-weight: 400;
  line-height: 16px;
  padding: 0 6px;
  border-radius: 8px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
}
/* 渐进渲染的「展开全部 / 收起」：低调的链接式按钮，不抢列表主体 */
.fetch-group-more {
  display: inline-block;
  margin-top: 6px;
  padding: 0;
  border: none;
  background: transparent;
  font-size: 12px;
  line-height: 18px;
  color: var(--el-color-primary);
  cursor: pointer;
}
.fetch-group-more:hover { text-decoration: underline; }
/* 分组图标沿用「输入 → 输出」的模态配色，同一模态在标题和行里同一个颜色 */
.fetch-group-icon.kind-text { color: var(--el-color-primary); }
.fetch-group-icon.kind-image { color: var(--el-color-warning); }
.fetch-group-icon.kind-audio { color: var(--el-color-info); }
.fetch-group-icon.kind-video { color: var(--el-color-danger); }
.fetch-group-icon.kind-file { color: var(--el-color-info); }
.fetch-group-icon.kind-vector { color: var(--el-color-success); }
.fetch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 16px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  transition: background 0.15s ease;
  /* 整行可点：勾选/取消直接点行，不必瞄准小方块 */
  cursor: pointer;
}
.fetch-row:last-child { border-bottom: none; }
.fetch-row:hover { background: var(--el-fill-color-light); }
.fetch-main { display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 0; margin-right: 16px; }
.fetch-desc {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
/* 模态 + 上游规格同一行：放不下就折行，不靠省略号藏信息 */
.fetch-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  row-gap: 2px;
}
.fetch-specs {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  font-size: 11.5px;
  line-height: 18px;
  color: var(--el-text-color-secondary);
}
.fetch-specs .spec-sep { color: var(--el-text-color-placeholder); }
/* 输入 → 输出模态：图标 + 中间箭头，与模型管理卡片 / 会话页选择面板同一口径 */
.fetch-io {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 12px;
  line-height: 18px;
  color: var(--el-text-color-regular);
}
.fetch-io .io-arrow {
  color: var(--el-text-color-placeholder);
  margin: 0 1px;
}
.fetch-io .io-i.kind-text { color: var(--el-color-primary); }
.fetch-io .io-i.kind-image { color: var(--el-color-warning); }
.fetch-io .io-i.kind-audio { color: var(--el-color-info); }
.fetch-io .io-i.kind-video { color: var(--el-color-danger); }
.fetch-io .io-i.kind-file { color: var(--el-color-info); }
.fetch-io .io-i.kind-vector { color: var(--el-color-success); }
.fetch-id { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; margin-right: 16px; }
/* 通道徽标：放在行首（勾选框之后），20px 与 30px 行高成比例 */
.fetch-brand {
  width: 20px;
  height: 20px;
  margin-right: 8px;
  flex-shrink: 0;
}
.fetch-brand :deep(.el-image),
.fetch-brand :deep(.avatar-auto) {
  width: 20px !important;
  height: 20px !important;
}
.fetch-name {
  font-size: 13px;
  font-weight: 500;
  color: var(--color-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.fetch-real-id {
  flex-shrink: 0;
  font: inherit;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
  border: 1px dashed var(--el-border-color);
  border-radius: var(--el-radius-md, 8px);
  padding: 1px 6px;
  cursor: pointer;
  white-space: nowrap;
}
.fetch-real-id:hover { color: var(--el-color-primary); border-color: var(--el-color-primary); }
.fetch-real-id:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 1px; }
/* .fetch-badge / .fetch-feature 已随标签改造移除：
   类型、来源、管线角色、特性统一由 ModelTagStrip 以「图标 + tooltip」渲染，
   不再有纯文字徽标，配色也由该组件的 kind-* 负责。 */
/* 动效降级：系统开启「减少动态效果」时，供应商行的悬停底色直接到位。
   逐个列出，不写 `*` / .fetch-row * 通配，
   避免把 el-dialog / el-tag 内部 Element Plus 组件的合法过渡一起掐掉。 */
@media (prefers-reduced-motion: reduce) {
  .fetch-row {
    transition: none;
  }
}
</style>
