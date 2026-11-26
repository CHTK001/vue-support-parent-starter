<template>
  <div class="h-full overflow-hidden flex flex-col" data-page="model-pricing">
    <PageHeader title="模型价格">
      <template #actions>
        <ReButtonGroup
          v-model="viewMode"
          :options="viewModes"
          ariaLabel="视图切换"
          class="mp-view-toggle"
        />
        <el-button circle :loading="loading" title="刷新" @click="() => load(false)">
          <el-icon><Refresh /></el-icon>
        </el-button>
      </template>
    </PageHeader>

    <div v-loading="loading && models.length === 0" class="mp-body">
      <!-- 热门 Top：当前筛选结果里热度最高的模型（近 30 天用量令牌 TOP 8） -->
      <section v-if="hotModels.length > 0" class="mp-hot" aria-label="热门模型">
        <header class="mp-hot__head">
          <span class="mp-hot__title">
            <el-icon :size="13" class="mp-hot__fire"><HotWater /></el-icon>
            热门模型
          </span>
          <span class="mp-hot__sub">近 30 天用量 {{
            overview.hotCount > 0 && hotModels.length < overview.hotCount
              ? `TOP ${hotModels.length} / 共 ${overview.hotCount} 个`
              : `共 ${overview.hotCount} 个`
          }}</span>
        </header>
        <div class="mp-hot__chips">
          <button
            v-for="(m, i) in hotModels"
            :key="m"
            type="button"
            class="mp-hot__chip"
            :class="{ 'is-active': keyword === m }"
            :title="`${m}（近 30 天用量 TOP ${rankOf(m)}）`"
            @click="toggleHotFilter(m)"
          >
            <span class="mp-hot__rank">{{ i + 1 }}</span>
            <span class="mp-hot__name">{{ m }}</span>
          </button>
        </div>
      </section>

      <!-- 概览：可比价模型数 / 提供商数 / 热度模型数 / 价格带分布（点选即筛选） -->
      <section class="mp-summary">
        <div class="mp-stat">
          <span class="mp-stat__num">{{ overview.withPrice }}</span>
          <span class="mp-stat__label">可比价模型</span>
        </div>
        <div class="mp-stat">
          <span class="mp-stat__num">{{ overview.providerCount }}</span>
          <span class="mp-stat__label">提供商</span>
        </div>
        <div class="mp-stat">
          <span class="mp-stat__num" data-stat="hot">{{ overview.hotCount ?? 0 }}</span>
          <span class="mp-stat__label">热门模型</span>
        </div>
        <div class="mp-bands" role="group" aria-label="按价格带筛选">
          <button
            v-for="b in bandChips"
            :key="b.key"
            type="button"
            class="mp-band"
            :class="{ active: band === b.key }"
            :aria-pressed="band === b.key"
            @click="toggleBand(b.key)"
          >
            <span class="mp-band__dot" :data-band="b.key" />
            <span class="mp-band__name">{{ b.label }}</span>
            <span class="mp-band__count">{{ overview.bands[b.key] ?? 0 }}</span>
          </button>
        </div>
      </section>

      <!-- 筛选条：关键字 / 提供商 / 排序 -->
      <section class="mp-toolbar">
        <el-input
          v-model="keyword"
          clearable
          class="mp-search"
          placeholder="搜索模型名或提供商"
          :prefix-icon="Search"
        />
        <el-select v-model="provider" clearable class="mp-provider" placeholder="全部提供商">
          <el-option
            v-for="p in overview.providers"
            :key="p.provider"
            :label="`${p.provider}（${p.count}）`"
            :value="p.provider"
          />
        </el-select>
        <el-select v-model="sortKey" class="mp-sort">
          <el-option label="价格最低优先" value="price" />
          <el-option label="性价比最高优先" value="value" />
          <el-option label="智能指数最高优先" value="index" />
          <el-option label="热门优先" value="popularity" />
        </el-select>
        <span class="mp-total">共 {{ overview.total }} 个模型</span>
      </section>

      <!-- 空态 -->
      <div v-if="!loading && models.length === 0" class="mp-empty">
        <p class="mp-empty__title">暂无可比价的模型</p>
        <p class="mp-empty__sub">指标库中还没有带价格的模型数据，可到「设置 → 模型指标」手动同步指标后重试。</p>
      </div>

      <!-- 卡片墙：每卡一个模型，卡内按提供商列报价并画相对价格条 -->
      <section v-if="viewMode === 'card'" class="mp-grid">
        <article v-for="m in models" :key="m.model" class="mp-card">
          <header class="mp-card__head">
            <div class="mp-card__title-wrap">
              <h3 class="mp-card__title" :title="m.model">{{ m.model }}</h3>
              <span v-if="m.popularityRank && m.popularityRank > 0" class="mp-card__top" :title="`近 30 天用量 TOP ${m.popularityRank}`">
                TOP {{ m.popularityRank }}
              </span>
              <span v-if="m.band" class="mp-card__band" :data-band="m.band">{{ bandLabel(m.band) }}</span>
            </div>
            <div class="mp-card__price">
              <span class="mp-card__price-num">{{ cardPrice(m).num }}</span>
              <span v-if="cardPrice(m).unit" class="mp-card__price-unit">{{ cardPrice(m).unit }}</span>
            </div>
          </header>

          <!-- 档位/峰值/计费徽标（单档模型不显示，观感不变） -->
          <div v-if="cardFlags(m).length || hasDetail(m)" class="mp-card__flags">
            <span v-for="f in cardFlags(m)" :key="f.key" class="mp-flag" :class="`mp-flag--${f.key}`" :title="f.title">
              {{ f.label }}
            </span>
            <button
              v-if="hasDetail(m)"
              type="button"
              class="mp-expand"
              :aria-expanded="expanded === m.model"
              @click="toggleExpand(m.model)"
            >
              {{ expanded === m.model ? '收起明细' : '展开明细' }}
              <el-icon :size="12" class="mp-expand__icon" :class="{ 'is-open': expanded === m.model }">
                <ArrowDown />
              </el-icon>
            </button>
          </div>

          <div class="mp-card__meta">
            <span v-if="m.intelligenceIndex != null">智能指数 {{ m.intelligenceIndex }}</span>
            <span v-if="m.valueScore != null">性价比 {{ m.valueScore }}</span>
            <span>{{ m.providers.length }} 个报价</span>
          </div>

          <ul class="mp-quotes">
            <li
              v-for="q in m.providers"
              :key="q.provider ?? ''"
              class="mp-quote"
              :class="{ 'is-cheapest': q.cheapest }"
            >
              <div class="mp-quote__row">
                <span class="mp-quote__provider">
                  <template v-if="q.website">
                    <a
                      class="mp-quote__site"
                      :href="q.website"
                      target="_blank"
                      rel="noopener"
                      :title="`打开 ${q.provider || '未标注'} 官网`"
                      @click.stop
                    >{{ q.provider || '未标注' }}</a>
                  </template>
                  <template v-else>{{ q.provider || '未标注' }}</template>
                </span>
                <span v-if="q.cheapest" class="mp-quote__tag">最便宜</span>
                <span class="mp-quote__price">{{ fmtPrice(q.price) }}</span>
              </div>
              <div
                class="mp-quote__bar"
                role="img"
                :aria-label="`${q.provider || '未标注'} 报价 ${fmtPrice(q.price)}/1M token`"
              >
                <i :style="{ width: barWidth(q, m) }" />
              </div>
              <div class="mp-quote__detail">
                <span>入 {{ fmtPrice(q.input) }}</span>
                <span>出 {{ fmtPrice(q.output) }}</span>
                <span v-if="q.cacheHit != null">缓存命中 {{ fmtPrice(q.cacheHit) }}</span>
                <span v-if="q.perRequestPrice != null">按次 {{ fmtPrice(q.perRequestPrice) }}/次</span>
                <span v-if="tiersOf(q).length > 1" class="mp-quote__tierhint">{{ tiersOf(q).length }} 档</span>
              </div>
            </li>
          </ul>

          <!-- 档位明细面板：分档四价 + 峰值时段 + 分组差异 + 官方价对照 -->
          <div v-if="expanded === m.model" class="mp-tiers">
            <div v-for="q in m.providers" :key="`t-${q.provider ?? ''}`" class="mp-tiers__quote">
              <div class="mp-tiers__head">
                <span class="mp-tiers__provider">{{ q.provider || '未标注' }}</span>
                <span v-if="q.groupName" class="mp-tiers__group">{{ q.groupName }}</span>
                <span v-if="q.rateMultiplier != null" class="mp-tiers__rate">分组倍率 ×{{ q.rateMultiplier }}</span>
              </div>
              <table v-if="tiersOf(q).length" class="mp-tiers__table">
                <thead>
                  <tr>
                    <th>档位</th><th>Token 区间</th><th>输入 /M</th><th>输出 /M</th>
                    <th>缓存读 /M</th><th>缓存写 /M</th><th>按次</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(t, i) in tiersOf(q)" :key="i">
                    <td>{{ t.label ?? `档 ${i + 1}` }}</td>
                    <td>{{ tokenRange(t) }}</td>
                    <td>{{ fmtPrice(t.inputPerM) }}</td>
                    <td>{{ fmtPrice(t.outputPerM) }}</td>
                    <td>{{ fmtPrice(t.cacheReadPerM) }}</td>
                    <td>{{ fmtPrice(t.cacheWritePerM) }}</td>
                    <td>{{ t.perRequestPrice != null ? `${fmtPrice(t.perRequestPrice)}/次` : '—' }}</td>
                  </tr>
                </tbody>
              </table>
              <p v-if="peakText(q)" class="mp-tiers__peak">{{ peakText(q) }}</p>
              <div v-if="groupQuotesOf(q).length" class="mp-tiers__groups">
                <span v-for="g in groupQuotesOf(q)" :key="`g-${g.group ?? ''}`" class="mp-tiers__group-row">
                  {{ g.group || '未标注' }}：入 {{ fmtPrice(g.inputPerM) }} / 出 {{ fmtPrice(g.outputPerM) }}<template v-if="g.perRequestPrice != null"> / {{ fmtPrice(g.perRequestPrice) }}/次</template><template v-if="g.rateMultiplier != null">（×{{ g.rateMultiplier }}）</template>
                </span>
              </div>
              <p v-if="officialText(q)" class="mp-tiers__official">{{ officialText(q) }}</p>
            </div>
          </div>
        </article>
      </section>

      <!-- 表格模式：模型 × 提供商报价明细 -->
      <section v-else class="mp-table-wrap">
        <el-table :data="tableRows" class="mp-table" size="small" stripe>
          <el-table-column label="模型" min-width="200">
            <template #default="{ row }">
              <span class="mp-table__model" :title="row.model">{{ row.model }}</span>
              <span v-if="row.cheapest" class="mp-quote__tag">最便宜</span>
            </template>
          </el-table-column>
          <el-table-column label="提供商" min-width="120">
            <template #default="{ row }">{{ row.provider || '未标注' }}</template>
          </el-table-column>
          <el-table-column label="计费" width="90">
            <template #default="{ row }">{{ row.billingMode === 'image' ? '按张/次' : '按 token' }}</template>
          </el-table-column>
          <el-table-column label="输入 $/M" width="100" align="right">
            <template #default="{ row }">{{ fmtPrice(row.input) }}</template>
          </el-table-column>
          <el-table-column label="输出 $/M" width="100" align="right">
            <template #default="{ row }">{{ fmtPrice(row.output) }}</template>
          </el-table-column>
          <el-table-column label="缓存读 $/M" width="110" align="right">
            <template #default="{ row }">{{ fmtPrice(row.cacheHit) }}</template>
          </el-table-column>
          <el-table-column label="按次" width="90" align="right">
            <template #default="{ row }">{{ row.perRequestPrice != null ? fmtPrice(row.perRequestPrice) : '—' }}</template>
          </el-table-column>
          <el-table-column label="档位" width="80" align="center">
            <template #default="{ row }">{{ tiersOf(row).length > 1 ? `共 ${tiersOf(row).length} 档` : '—' }}</template>
          </el-table-column>
          <el-table-column label="峰值" width="80" align="center">
            <template #default="{ row }">{{ peakText(row) ? '有' : '—' }}</template>
          </el-table-column>
          <el-table-column label="来源" min-width="100">
            <template #default="{ row }">{{ sourceLabel(row.source) }}</template>
          </el-table-column>
        </el-table>
      </section>

      <!-- 加载更多（分页追加） -->
      <div v-if="models.length < overview.total" class="mp-more">
        <el-button :loading="loading" @click="loadMore">
          加载更多（还有 {{ overview.total - models.length }} 个）
        </el-button>
      </div>

      <p v-if="overview.cnyPricingSkipped > 0" class="mp-note">
        已跳过 {{ overview.cnyPricingSkipped }} 条非 USD 定价行（人工 CNY 单价不参与本页比价）
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { message } from '@repo/core'
import { Search, Refresh, HotWater, ArrowDown } from '@element-plus/icons-vue'

import PageHeader from '@/components/PageHeader.vue'
import { modelMetricsApi } from '@/services/javaApi'
import ReButtonGroup from '@repo/ui/re-button-group'

/** 分档计价的一档（后端已折算 USD/百万 token；按次价保留 USD/次） */
interface PriceTier {
  label?: string | null
  minTokens?: number | null
  maxTokens?: number | null
  inputPerM?: number | null
  outputPerM?: number | null
  cacheReadPerM?: number | null
  cacheWritePerM?: number | null
  cacheWrite1hPerM?: number | null
  perRequestPrice?: number | null
}

/** 分档计价结构（sys_ai_pricing.tiers 透出） */
interface TiersPayload {
  billingMode?: string
  /** 长文本计费口径：whole_request=超门槛整笔按高档计 */
  basis?: string
  tiers?: PriceTier[]
}

/** 峰值时段价结构（sys_ai_pricing.peak 透出） */
interface PeakPayload {
  enabled?: boolean
  start?: string
  end?: string
  multiplier?: number
}

/** 跨分组差异的一行（sys_ai_pricing.group_quotes 透出） */
interface GroupQuoteRow {
  group?: string | null
  rateMultiplier?: number | null
  inputPerM?: number | null
  outputPerM?: number | null
  perRequestPrice?: number | null
}

/** 官方价对照结构（sys_ai_pricing.official 透出） */
interface OfficialPayload {
  inputPerM?: number | null
  outputPerM?: number | null
  cacheReadPerM?: number | null
  cacheWritePerM?: number | null
  tiers?: PriceTier[]
}

/** 单个提供商对某模型的一条报价（后端 price-overview 返回结构） */
interface ProviderQuote {
  provider: string | null
  input: number | null
  output: number | null
  cacheHit: number | null
  cacheWrite: number | null
  price: number | null
  source: string
  cheapest: boolean
  /** 官网地址（登记表解析；查不到为 null，不渲染跳转入口） */
  website?: string | null
  /** 计费模式：token=按 token / image=按张（按次） */
  billingMode?: string | null
  /** 按次计价基准价（USD/次） */
  perRequestPrice?: number | null
  /** 分组倍率（分组价 = 官方价 × 倍率） */
  rateMultiplier?: number | null
  /** 同步来源分组名 */
  groupName?: string | null
  /** 峰值时段价（对象或 JSON 字符串，防御性双兼容） */
  peak?: PeakPayload | string | null
  /** 分档计价（对象或 JSON 字符串） */
  tiers?: TiersPayload | string | null
  /** 跨分组差异（数组或 JSON 字符串） */
  groupQuotes?: GroupQuoteRow[] | string | null
  /** 官方价对照（对象或 JSON 字符串） */
  official?: OfficialPayload | string | null
}

/** 单个模型的聚合卡片（providers 按报价升序，最低价标 cheapest） */
interface ModelCard {
  model: string
  intelligenceIndex: number | null
  band: string | null
  minPrice: number | null
  maxPrice: number | null
  valueScore: number | null
  /** 近 30 天用量令牌合计（无热度为 0/undefined） */
  popularityTokens?: number
  /** 近 30 天用量排名（TOP 8 为 1..8，其余为 0/undefined） */
  popularityRank?: number
  providers: ProviderQuote[]
}

/** /api/model-metrics/price-overview 响应 */
interface Overview {
  total: number
  page: number
  size: number
  totalModels: number
  withPrice: number
  providerCount: number
  /** 当前筛选结果中有热度排名的模型数 */
  hotCount: number
  /** 当前筛选结果中热门模型（有热度排名）的模型名清单，按热度令牌降序 */
  hotModels: string[]
  bands: Record<string, number>
  providers: { provider: string; count: number }[]
  cnyPricingSkipped: number
  models: ModelCard[]
}

const PAGE_SIZE = 24

const loading = ref(false)
const models = ref<ModelCard[]>([])
const overview = ref<Overview>({
  total: 0, page: 1, size: PAGE_SIZE, totalModels: 0, withPrice: 0,
  providerCount: 0, hotCount: 0, hotModels: [],
  bands: {}, providers: [], cnyPricingSkipped: 0, models: [],
})

const keyword = ref('')
const provider = ref('')
const band = ref('')
const sortKey = ref<'price' | 'value' | 'index' | 'popularity'>('price')

/** 当前筛选结果中的热门模型名清单（来自后端 hotModels，含 keyword 命中过滤） */
const hotModels = computed(() => overview.value.hotModels ?? [])

/** 某模型在热门榜的排名（1..8）；不在榜返回 null */
const rankOf = (model: string) => {
  const i = hotModels.value.indexOf(model)
  return i >= 0 ? i + 1 : null
}

/** 点热门 chip 切换该模型的精准过滤（复用关键字搜索槽，命中即置顶） */
const toggleHotFilter = (model: string) => {
  const active = keyword.value === model
  keyword.value = active ? '' : model
}

const bandChips = [
  { key: 'economy', label: '经济 <$1' },
  { key: 'value', label: '实惠 $1–5' },
  { key: 'standard', label: '标准 $5–15' },
  { key: 'flagship', label: '旗舰 ≥$15' },
]

const BAND_LABELS: Record<string, string> = {
  economy: '经济档',
  value: '实惠档',
  standard: '标准档',
  flagship: '旗舰档',
}

const bandLabel = (b: string) => BAND_LABELS[b] ?? b

/** 价格显示：USD/百万 token，去掉多余尾零 */
const fmtPrice = (v: number | null | undefined) => {
  if (v == null || Number.isNaN(Number(v))) return '—'
  const n = Number(v)
  const s = n >= 100 ? n.toFixed(0) : n >= 1 ? n.toFixed(2) : n.toFixed(3)
  return `$${s.replace(/\.?0+$/, '')}`
}

/** 进度条宽度 = 该报价 ÷ 本卡最高价（单报价或零价时拉满） */
const barWidth = (q: ProviderQuote, m: ModelCard) => {
  if (q.price == null) return '0%'
  const max = m.maxPrice ?? q.price
  if (!max || max <= 0) return '100%'
  return `${Math.max(4, Math.round((q.price / max) * 100))}%`
}

/** 视图模式：卡片墙 / 报价表格 */
const viewMode = ref<'card' | 'table'>('card')
const viewModes = [
  { value: 'card', label: '卡片' },
  { value: 'table', label: '表格' },
]
/** 已展开档位明细面板的模型名（同时只展开一个） */
const expanded = ref<string | null>(null)

/** 后端结构化列可能以 JSON 字符串或对象透出，这里统一还原为对象（空/非法返回 null） */
function asJson<T>(v: T | string | null | undefined): T | null {
  if (v == null || v === '') return null
  if (typeof v === 'string') {
    try {
      return JSON.parse(v) as T
    } catch {
      return null
    }
  }
  return v
}

/** 报价的分档清单（已折算 USD/百万 token；按次价 USD/次） */
const tiersOf = (q: ProviderQuote): PriceTier[] => {
  const tiers = asJson<TiersPayload>(q.tiers)?.tiers
  return Array.isArray(tiers) ? tiers : []
}

/** 报价的峰值时段价（未启用返回 null） */
const peakOf = (q: ProviderQuote): PeakPayload | null => {
  const p = asJson<PeakPayload>(q.peak)
  return p?.enabled ? p : null
}

/** 报价的跨分组差异清单 */
const groupQuotesOf = (q: ProviderQuote): GroupQuoteRow[] => {
  const g = asJson<GroupQuoteRow[]>(q.groupQuotes)
  return Array.isArray(g) ? g : []
}

/** 报价的官方价对照 */
const officialOf = (q: ProviderQuote): OfficialPayload | null => asJson<OfficialPayload>(q.official)

/** 单条报价的分档数 */
const tierCount = (q: ProviderQuote): number => tiersOf(q).length

/** 模型卡的分档数（取各提供商最大值） */
const tierCountOf = (m: ModelCard): number => m.providers.reduce((n, q) => Math.max(n, tierCount(q)), 0)

/** 模型卡是否含按张/按次计价报价 */
const isImage = (m: ModelCard): boolean =>
  m.providers.some(q => q.billingMode === 'image' || q.perRequestPrice != null)

/** 模型卡是否有可展开的档位明细（多档 / 峰值 / 分组差异 / 按次价 / 官方价） */
const hasDetail = (m: ModelCard): boolean =>
  m.providers.some(q =>
    tierCount(q) > 1 || peakOf(q) != null || groupQuotesOf(q).length > 0
    || q.perRequestPrice != null || officialOf(q) != null)

/** 卡片价格区文案：有 token 单价显 /1M 起价；纯按次模型显按次起价 */
const cardPrice = (m: ModelCard): { num: string; unit: string } => {
  if (m.minPrice != null) return { num: fmtPrice(m.minPrice), unit: '/1M tok 起' }
  const req = m.providers.map(q => q.perRequestPrice).filter((v): v is number => v != null)
  if (req.length > 0) return { num: fmtPrice(Math.min(...req)), unit: '/次 起' }
  return { num: '—', unit: '' }
}

/** 卡片档位/峰值/计费徽标（V3：单档不显示，多档一行徽标 + 悬浮全价提示） */
interface CardFlag { key: string; label: string; title: string }
const cardFlags = (m: ModelCard): CardFlag[] => {
  const flags: CardFlag[] = []
  const n = tierCountOf(m)
  if (n > 1) {
    const q = m.providers.find(x => tierCount(x) > 1)
    if (q) {
      const tip = tiersOf(q)
        .map(t => `${t.label ?? '档'}：入 ${fmtPrice(t.inputPerM)} / 出 ${fmtPrice(t.outputPerM)}${t.perRequestPrice != null ? ` / ${fmtPrice(t.perRequestPrice)}/次` : ''}`)
        .join('；')
      flags.push({ key: 'tier', label: `共 ${n} 档`, title: tip })
    }
  }
  const peak = m.providers.map(peakOf).find(p => p != null)
  if (peak) {
    flags.push({
      key: 'peak',
      label: `峰值 ×${peak.multiplier ?? '—'}`,
      title: `峰值时段 ${peak.start ?? ''}–${peak.end ?? ''}，价格上浮 ×${peak.multiplier ?? '—'}`,
    })
  }
  if (isImage(m)) flags.push({ key: 'image', label: '按张计价', title: '该模型按张/按次计费' })
  return flags
}

/** 档位 Token 区间文案（272K 形式） */
const tokenRange = (t: PriceTier): string => {
  const fmt = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}K` : `${n}`)
  if (t.minTokens != null && t.maxTokens != null) return `${fmt(t.minTokens)}–${fmt(t.maxTokens)}`
  if (t.minTokens != null) return `≥ ${fmt(t.minTokens)}`
  if (t.maxTokens != null) return `≤ ${fmt(t.maxTokens)}`
  return '—'
}

/** 峰值时段说明文案（未启用返回 null） */
const peakText = (q: ProviderQuote): string | null => {
  const p = peakOf(q)
  if (!p) return null
  return `峰值时段 ${p.start || '—'}–${p.end || '—'}，价格上浮 ×${p.multiplier ?? '—'}`
}

/** 官方价对照文案（无数据返回 null） */
const officialText = (q: ProviderQuote): string | null => {
  const o = officialOf(q)
  if (!o) return null
  return `官方价：入 ${fmtPrice(o.inputPerM)} / 出 ${fmtPrice(o.outputPerM)}`
}

/** 展开收起档位明细面板 */
const toggleExpand = (model: string) => {
  expanded.value = expanded.value === model ? null : model
}

/** 表格模式的行：模型 × 提供商报价展平 */
type TableRow = ProviderQuote & { model: string; band: string | null }
const tableRows = computed<TableRow[]>(() =>
  models.value.flatMap(m => m.providers.map(q => ({ ...q, model: m.model, band: m.band }))),
)

const SOURCE_LABELS: Record<string, string> = {
  metrics: '指标库',
  'pricing:manual': '人工定价',
  'pricing:sync': '同步价',
}
const sourceLabel = (s: string) => SOURCE_LABELS[s] ?? s

const toggleBand = (key: string) => {
  band.value = band.value === key ? '' : key
}

const load = async (append = false) => {
  loading.value = true
  const page = append ? overview.value.page + 1 : 1
  try {
    const res = await modelMetricsApi.priceOverview({
      page,
      size: PAGE_SIZE,
      keyword: keyword.value || undefined,
      provider: provider.value || undefined,
      band: band.value || undefined,
      sort: sortKey.value,
      // 价格升序找便宜；性价比 / 智能指数 / 热度降序找最强
      order: sortKey.value === 'price' ? 'asc' : 'desc',
    })
    const data = (res?.data ?? res) as Overview
    if (!append) {
      overview.value = { ...overview.value, ...data }
      models.value = Array.isArray(data?.models) ? data.models : []
    } else {
      overview.value = { ...overview.value, ...data }
      models.value = [...models.value, ...(Array.isArray(data?.models) ? data.models : [])]
    }
  } catch (e) {
    console.error('加载模型价格失败:', e)
    message.error('加载模型价格失败')
  } finally {
    loading.value = false
  }
}

const loadMore = () => load(true)

// 关键字防抖；其余筛选/排序变更立即回第一页重查
let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(keyword, () => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => load(false), 300)
})
watch([provider, band, sortKey], () => load(false))

onMounted(() => load(false))
</script>

<style scoped>
.mp-body {
  flex: 1; min-height: 0; overflow-y: auto;
  padding: 14px 20px 32px;
  display: flex; flex-direction: column; gap: 14px;
}

/* ===== 热门 Top 区块 ===== */
.mp-hot {
  padding: 10px 16px;
  background: linear-gradient(135deg, var(--el-color-primary-light-9), var(--el-color-warning-light-9));
  border: 1px solid var(--el-color-primary-light-7);
  border-radius: 10px;
  display: flex; flex-direction: column; gap: 8px;
}
.mp-hot__head { display: flex; align-items: center; gap: 8px; }
.mp-hot__title {
  display: inline-flex; align-items: center; gap: 5px;
  font-size: 13px; font-weight: 700; color: var(--el-text-color-primary);
}
.mp-hot__fire { color: var(--flame-orange); }
.mp-hot__sub { font-size: 11px; color: var(--el-text-color-secondary); }
.mp-hot__chips { display: flex; gap: 6px; flex-wrap: wrap; }
.mp-hot__chip {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 4px 10px 4px 6px; border-radius: 999px;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-bg-color);
  color: var(--el-text-color-regular);
  font-size: 12px; cursor: pointer; user-select: none;
  transition: border-color .15s, background .15s;
}
.mp-hot__chip:hover { border-color: var(--el-color-primary); }
.mp-hot__chip.is-active {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary);
  color: var(--el-color-white, #ffffff);
}
.mp-hot__rank {
  display: inline-flex; align-items: center; justify-content: center;
  min-width: 18px; height: 18px; padding: 0 4px;
  border-radius: 999px;
  background: var(--el-color-primary-light-7);
  color: var(--el-color-primary);
  font-size: 11px; font-weight: 700;
}
.mp-hot__chip.is-active .mp-hot__rank { background: color-mix(in srgb, var(--el-color-white, #ffffff) 25%, transparent); color: var(--el-color-white, #ffffff); }
.mp-hot__name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 220px; }

/* ===== 概览条 ===== */
.mp-summary {
  display: flex; align-items: center; gap: 22px; flex-wrap: wrap;
  padding: 12px 16px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
}
.mp-stat { display: flex; flex-direction: column; gap: 2px; }
.mp-stat__num { font-size: 22px; font-weight: 700; line-height: 1.1; color: var(--el-text-color-primary); }
.mp-stat__label { font-size: 12px; color: var(--el-text-color-secondary); }
.mp-bands { display: flex; gap: 8px; flex-wrap: wrap; margin-left: auto; }
.mp-band {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 5px 10px; border-radius: 999px;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-lighter);
  color: var(--el-text-color-regular);
  font-size: 12px; cursor: pointer; user-select: none;
  transition: border-color .15s, background .15s;
}
.mp-band:hover { border-color: var(--el-color-primary); }
.mp-band.active {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
  font-weight: 600;
}
.mp-band__dot { width: 8px; height: 8px; border-radius: 50%; }
.mp-band__dot[data-band='economy'] { background: var(--status-success); }
.mp-band__dot[data-band='value'] { background: var(--status-info); }
.mp-band__dot[data-band='standard'] { background: var(--band-standard); }
.mp-band__dot[data-band='flagship'] { background: var(--band-flagship); }
.mp-band__count { font-variant-numeric: tabular-nums; color: var(--el-text-color-secondary); }
.mp-band.active .mp-band__count { color: var(--el-color-primary); }

/* ===== 筛选条 ===== */
.mp-toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.mp-search { width: 240px; }
.mp-provider { width: 190px; }
.mp-sort { width: 170px; }
.mp-total { margin-left: auto; font-size: 12px; color: var(--el-text-color-secondary); }

/* ===== 卡片墙 ===== */
.mp-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
  gap: 14px;
}
.mp-card {
  display: flex; flex-direction: column; gap: 10px;
  padding: 14px 16px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  transition: box-shadow .15s, border-color .15s;
}
.mp-card:hover {
  border-color: var(--el-border-color);
  box-shadow: var(--el-box-shadow-light);
}
.mp-card__head {
  display: flex; align-items: flex-start; justify-content: space-between; gap: 10px;
}
.mp-card__title-wrap { display: flex; align-items: center; gap: 8px; min-width: 0; }
.mp-card__title {
  margin: 0; font-size: 14px; font-weight: 600; color: var(--el-text-color-primary);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 230px;
}
.mp-card__band {
  flex: none; padding: 1px 8px; border-radius: 999px;
  font-size: 11px; line-height: 18px; color: var(--el-color-white, #ffffff);
}
.mp-card__top {
  flex: none; padding: 1px 7px; border-radius: 999px;
  font-size: 11px; line-height: 18px; font-weight: 700;
  color: var(--el-color-white, #ffffff); background: linear-gradient(135deg, var(--flame-orange), var(--status-error));
}
.mp-card__band[data-band='economy'] { background: var(--status-success); }
.mp-card__band[data-band='value'] { background: var(--status-info); }
.mp-card__band[data-band='standard'] { background: var(--band-standard); }
.mp-card__band[data-band='flagship'] { background: var(--band-flagship); }
.mp-card__price { display: flex; align-items: baseline; gap: 4px; flex: none; }
.mp-card__price-num { font-size: 18px; font-weight: 700; color: var(--el-text-color-primary); font-variant-numeric: tabular-nums; }
.mp-card__price-unit { font-size: 11px; color: var(--el-text-color-secondary); }
.mp-card__meta {
  display: flex; gap: 12px; flex-wrap: wrap;
  font-size: 12px; color: var(--el-text-color-secondary);
}

/* ===== 卡内报价行 ===== */
.mp-quotes { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.mp-quote {
  padding: 8px 10px; border-radius: 8px;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-lighter);
}
.mp-quote.is-cheapest {
  border-color: var(--el-color-success);
  background: var(--el-color-success-light-9);
}
.mp-quote__row { display: flex; align-items: center; gap: 8px; }
.mp-quote__provider {
  font-size: 12px; font-weight: 600; color: var(--el-text-color-primary);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.mp-quote__site {
  color: var(--el-color-primary);
  text-decoration: none;
  border-bottom: 1px dashed transparent;
  transition: border-color .15s;
}
.mp-quote__site:hover { border-bottom-color: currentColor; }
.mp-quote__tag {
  flex: none; padding: 0 6px; border-radius: 999px;
  font-size: 10px; line-height: 16px;
  color: var(--el-color-white, #ffffff); background: var(--el-color-success);
}
.mp-quote__price {
  margin-left: auto; font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums;
  color: var(--el-text-color-primary);
}
.mp-quote.is-cheapest .mp-quote__price { color: var(--el-color-success); }
.mp-quote__bar {
  margin-top: 6px; height: 6px; border-radius: 999px; overflow: hidden;
  background: var(--el-fill-color);
}
.mp-quote__bar i {
  display: block; height: 100%; border-radius: inherit;
  background: var(--el-color-primary); opacity: .55;
}
.mp-quote.is-cheapest .mp-quote__bar i { background: var(--el-color-success); opacity: .9; }
.mp-quote__detail {
  margin-top: 4px; display: flex; gap: 10px; flex-wrap: wrap;
  font-size: 11px; color: var(--el-text-color-secondary); font-variant-numeric: tabular-nums;
}

/* ===== 视图切换 ===== */
.mp-view-toggle { margin-right: 8px; }

/* ===== 卡片徽标与展开按钮 ===== */
.mp-card__flags {
  display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
}
.mp-flag {
  display: inline-flex; align-items: center;
  padding: 1px 8px; border-radius: 999px;
  font-size: 11px; line-height: 18px; cursor: default;
}
.mp-flag--tier {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  border: 1px solid var(--el-color-primary-light-7);
}
.mp-flag--peak {
  color: var(--el-color-warning);
  background: var(--el-color-warning-light-9);
  border: 1px solid var(--el-color-warning-light-7);
}
.mp-flag--image {
  color: var(--el-color-success);
  background: var(--el-color-success-light-9);
  border: 1px solid var(--el-color-success-light-7);
}
.mp-expand {
  display: inline-flex; align-items: center; gap: 3px;
  padding: 1px 8px; border-radius: 999px;
  border: 1px solid var(--el-border-color-lighter);
  background: transparent;
  color: var(--el-text-color-secondary);
  font-size: 11px; line-height: 18px; cursor: pointer;
  transition: color .15s, border-color .15s;
}
.mp-expand:hover { color: var(--el-color-primary); border-color: var(--el-color-primary); }
.mp-expand__icon { transition: transform .15s var(--el-transition-duration); }
.mp-expand__icon.is-open { transform: rotate(180deg); }
.mp-quote__tierhint { color: var(--el-color-primary); }

/* ===== 档位明细面板 ===== */
.mp-tiers {
  display: flex; flex-direction: column; gap: 10px;
  padding: 10px 12px;
  border: 1px dashed var(--el-border-color);
  border-radius: 8px;
  background: var(--el-fill-color-lighter);
}
.mp-tiers__quote { display: flex; flex-direction: column; gap: 6px; }
.mp-tiers__head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.mp-tiers__provider { font-size: 12px; font-weight: 600; color: var(--el-text-color-primary); }
.mp-tiers__group, .mp-tiers__rate {
  font-size: 11px; color: var(--el-text-color-secondary);
  padding: 0 6px; border-radius: 999px;
  background: var(--el-fill-color);
}
.mp-tiers__table { width: 100%; border-collapse: collapse; font-size: 11px; }
.mp-tiers__table th, .mp-tiers__table td {
  padding: 4px 6px; text-align: right; font-variant-numeric: tabular-nums;
  border-bottom: 1px solid var(--el-border-color-lighter);
  white-space: nowrap;
}
.mp-tiers__table th:first-child, .mp-tiers__table td:first-child { text-align: left; }
.mp-tiers__table th { color: var(--el-text-color-secondary); font-weight: 500; }
.mp-tiers__table td { color: var(--el-text-color-regular); }
.mp-tiers__peak { margin: 0; font-size: 11px; color: var(--el-color-warning); }
.mp-tiers__groups { display: flex; flex-direction: column; gap: 2px; }
.mp-tiers__group-row { font-size: 11px; color: var(--el-text-color-secondary); font-variant-numeric: tabular-nums; }
.mp-tiers__official { margin: 0; font-size: 11px; color: var(--el-text-color-secondary); }

/* ===== 表格模式 ===== */
.mp-table-wrap {
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  padding: 8px;
}
.mp-table__model {
  font-weight: 600; color: var(--el-text-color-primary);
  margin-right: 6px;
}

/* ===== 其余 ===== */
.mp-more { display: flex; justify-content: center; padding: 4px 0 0; }
.mp-note { margin: 0; font-size: 12px; color: var(--el-text-color-secondary); }
.mp-empty {
  padding: 60px 20px; text-align: center;
  border: 1px dashed var(--el-border-color-lighter); border-radius: 10px;
}
.mp-empty__title { margin: 0 0 6px; font-size: 15px; font-weight: 600; color: var(--el-text-color-primary); }
.mp-empty__sub { margin: 0; font-size: 13px; color: var(--el-text-color-secondary); }
</style>
