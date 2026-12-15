<template>
  <div class="mp-page h-full overflow-hidden flex flex-col" data-page="model-pricing">
    <PageHeader title="模型价格">
      <template #actions>
        <ReButtonGroup
          v-model="viewMode"
          :options="viewModes"
          ariaLabel="视图切换"
          class="mp-view-toggle"
        />
        <ReButton circle :icon="Refresh" :loading="loading" title="刷新报价" aria-label="刷新报价" @click="() => load(false)" />
      </template>
    </PageHeader>

    <div class="mp-body" :aria-busy="loading">
      <span v-if="loading && models.length > 0" class="mp-scanline" aria-hidden="true"></span>
      <!-- 首载骨架：与概览/筛选/列表同盒形，数据到达即替换，不用整块遮罩盖住空壳 -->
      <template v-if="loading && models.length === 0">
        <section class="mp-summary mp-skeleton-summary" role="status" aria-label="加载中">
          <span class="mp-skel mp-skel--stat" />
          <span class="mp-skel mp-skel--stat" />
          <span class="mp-skel mp-skel--stat" />
          <span class="mp-skel mp-skel--unit" />
        </section>
        <section class="mp-toolbar mp-skeleton-toolbar" aria-hidden="true">
          <span class="mp-skel mp-skel--search" />
          <span class="mp-skel mp-skel--select" />
          <span class="mp-skel mp-skel--select" />
        </section>
        <div class="mp-skeleton-rows" aria-hidden="true">
          <span v-for="n in 6" :key="`mp-sk-${n}`" class="mp-skel mp-skel--row" />
        </div>
        <span class="mp-loading-text" role="status">正在加载报价…</span>
      </template>
      <template v-else>
      <!-- 概览与筛选分层，标尺只使用接口返回的 USD 报价。 -->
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
        <span class="mp-unit">USD · Token 单价 / 百万；按张 / 次、按小时、按秒单价按各自单位</span>
      </section>

      <!-- 筛选条：关键字 / 提供商 / 排序 -->
      <section class="mp-toolbar">
        <el-input
          v-model="keyword"
          clearable
          class="mp-search"
          placeholder="搜索模型名或提供商"
          aria-label="搜索模型名或提供商"
          :prefix-icon="Search"
        />
        <el-select v-model="provider" clearable class="mp-provider" placeholder="全部提供商" aria-label="筛选提供商">
          <ReOption
            v-for="p in overview.providers"
            :key="p.provider"
            :label="`${p.provider}（${p.count}）`"
            :value="p.provider"
          />
        </el-select>
        <el-select v-model="sortKey" class="mp-sort" aria-label="报价排序">
          <ReOption label="价格最低优先" value="price" />
          <ReOption label="性价比最高优先" value="value" />
          <ReOption label="智能指数最高优先" value="index" />
          <ReOption label="热门优先" value="popularity" />
        </el-select>
        <span class="mp-total" role="status">共 {{ overview.total }} 个模型</span>
      </section>

      <div class="mp-discovery">
        <div class="mp-bands" role="group" aria-label="按价格带筛选">
          <button type="button" class="mp-band" :class="{ active: !band }" :aria-pressed="!band" @click="band = ''">全部</button>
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
        <section v-if="hotModels.length > 0" class="mp-hot" aria-label="热门模型">
          <span class="mp-hot__title">
            <el-icon :size="13" class="mp-hot__fire"><HotWater /></el-icon>
            近 30 天热门
          </span>
          <div class="mp-hot__chips">
            <button
              v-for="(m, i) in hotModels"
              :key="m"
              type="button"
              class="mp-hot__chip"
              :class="{ 'is-active': keyword === m }"
              :aria-pressed="keyword === m"
              :title="`${m}（近 30 天用量 TOP ${rankOf(m)}）`"
              @click="toggleHotFilter(m)"
            >
              <span class="mp-hot__rank">{{ i + 1 }}</span>
              <span class="mp-hot__name">{{ m }}</span>
            </button>
          </div>
          <span class="mp-hot__sub">共 {{ overview.hotCount }} 个</span>
        </section>
      </div>

      <!-- 空态 -->
      <div v-if="!loading && models.length === 0" class="mp-empty">
        <p class="mp-empty__title">{{ hasFilters ? '没有符合条件的报价' : '暂无可比价的模型' }}</p>
        <p class="mp-empty__sub">{{ hasFilters ? '试试其他模型名、提供商或价格带。' : '指标库中还没有带价格的模型数据，可到「设置 → 模型指标」手动同步指标后重试。' }}</p>
        <ReButton v-if="hasFilters" @click="clearFilters">清除筛选</ReButton>
      </div>

      <!-- 价格标尺：同一行识别模型和报价范围，下方展示选中模型的完整报价列。 -->
      <section v-if="viewMode === 'range' && selectedModel" class="mp-comparison" aria-label="模型价格标尺与提供商报价" :aria-busy="loading">
        <section class="mp-range-panel" aria-label="模型价格分布">
          <header class="mp-range-head">
            <div>
              <h2>模型价格分布</h2>
              <p>已载入 {{ models.length }} / {{ overview.total }} 个模型 · {{ activeBilling === 'token' ? '基准价输出优先，缺失取输入' : '按次报价独立比较' }}</p>
            </div>
            <div class="mp-billing" role="group" aria-label="标尺计费单位">
              <button type="button" :aria-pressed="activeBilling === 'token'" :disabled="billingCounts.token === 0" @click="billing = 'token'">Token 单价 <small>{{ billingCounts.token }}</small></button>
              <button type="button" :aria-pressed="activeBilling === 'request'" :disabled="billingCounts.request === 0" @click="billing = 'request'">按次单价 <small>{{ billingCounts.request }}</small></button>
              <button type="button" :aria-pressed="activeBilling === 'hour'" :disabled="billingCounts.hour === 0" @click="billing = 'hour'">按小时 <small>{{ billingCounts.hour }}</small></button>
              <button type="button" :aria-pressed="activeBilling === 'second'" :disabled="billingCounts.second === 0" @click="billing = 'second'">按秒 <small>{{ billingCounts.second }}</small></button>
            </div>
          </header>
          <div class="mp-range-columns mp-range-axis" aria-hidden="true">
            <span>模型 / 提供商</span>
            <span class="mp-range-ticks"><span v-for="tick in rangeScale.ticks" :key="tick" :style="{ left: `${rangePosition(tick, rangeScale.max)}%` }">{{ fmtPrice(tick) }}</span></span>
            <span>最低 → 最高 · USD / {{ activeBilling === 'request' ? '次' : activeBilling === 'hour' ? '小时' : activeBilling === 'second' ? '秒' : '百万' }}</span>
          </div>
          <div class="mp-range-list" role="group" aria-label="选择模型查看下方报价" tabindex="0">
            <button
              v-for="row in rangeRows"
              :key="row.model.model"
              type="button"
              class="mp-range-columns mp-range-row"
              :class="{ 'is-active': selectedModel.model === row.model.model }"
              :aria-pressed="selectedModel.model === row.model.model"
              :aria-label="`${row.model.model}，最低 ${fmtPrice(row.min)}，最高 ${fmtPrice(row.max)}，${activeBilling === 'request' ? 'USD / 次' : activeBilling === 'hour' ? 'USD / 小时' : activeBilling === 'second' ? 'USD / 秒' : 'USD / 百万 tokens'}，查看下方报价`"
              @click="selectedModelName = row.model.model"
            >
              <span class="mp-range-model">
                <span class="mp-range-name"><strong>{{ row.model.model }}</strong><span v-if="row.model.popularityRank && row.model.popularityRank > 0" class="mp-range-rank">TOP {{ row.model.popularityRank }}</span></span>
                <span class="mp-range-meta">{{ row.model.providers.length }} 个提供商 · 智能指数 {{ row.model.intelligenceIndex ?? '—' }}<template v-if="row.model.band"> · {{ bandLabel(row.model.band) }}</template></span>
              </span>
              <svg class="mp-range-plot" aria-hidden="true" focusable="false">
                <line v-for="tick in rangeScale.ticks" :key="tick" class="mp-range-grid" :x1="`${rangePosition(tick, rangeScale.max)}%`" :x2="`${rangePosition(tick, rangeScale.max)}%`" y1="0" y2="32" />
                <template v-if="row.min != null && row.max != null">
                  <line class="mp-range-line" :x1="`${rangePosition(row.min, rangeScale.max)}%`" :x2="`${rangePosition(row.max, rangeScale.max)}%`" y1="16" y2="16" />
                  <circle v-for="(point, i) in row.points" :key="i" class="mp-range-dot" :cx="`${rangePosition(point.price, rangeScale.max)}%`" cy="16" r="4"><title>{{ point.provider || '未标注' }} {{ fmtPrice(point.price) }}</title></circle>
                  <circle class="mp-range-dot mp-range-dot--low" :cx="`${rangePosition(row.min, rangeScale.max)}%`" cy="16" r="5" />
                </template>
              </svg>
              <span v-if="bestOf(row)" class="mp-range-best">最低 {{ bestOf(row)?.provider || '未标注' }}<template v-if="savePct(row)"> · 省 {{ savePct(row) }}%</template></span>
              <span class="mp-range-price"><b>{{ fmtPrice(row.min) }}</b><small>{{ row.max == null ? '未登记基准价' : `最高 ${fmtPrice(row.max)}` }}</small></span>
            </button>
          </div>
          <footer class="mp-range-foot">
            <span class="mp-range-legend"><i />最低{{ activeBilling === 'request' ? '按次价' : activeBilling === 'hour' ? '按小时价' : activeBilling === 'second' ? '按秒价' : '基准价' }}</span>
            <span class="mp-range-legend"><i class="is-secondary" />其他报价</span>
            <span>同价圆点重合</span>
            <span class="mp-range-hint">从零开始的线性标尺 · 点选模型查看下方报价 ↓</span>
          </footer>
        </section>

        <article class="mp-quotes-panel" aria-label="当前模型的提供商报价">
          <header class="mp-quotes-head">
            <div class="mp-quotes-head__info">
              <span class="mp-eyebrow">当前模型 · {{ selectedModel.providers.length }} 个提供商</span>
              <div class="mp-quotes-title">
                <h2>{{ selectedModel.model }}</h2>
                <span v-if="selectedModel.popularityRank && selectedModel.popularityRank > 0" class="mp-flag mp-flag--tier">
                  TOP {{ selectedModel.popularityRank }}
                </span>
                <span v-if="selectedModel.band" class="mp-flag mp-flag--neutral">{{ bandLabel(selectedModel.band) }}</span>
              </div>
              <div class="mp-meta">
                <span>智能指数 <b>{{ selectedModel.intelligenceIndex ?? '—' }}</b></span>
                <span>性价比 <b>{{ selectedModel.valueScore ?? '—' }}</b></span>
                <span v-if="selectedModel.popularityTokens != null">近 30 天用量 <b>{{ selectedModel.popularityTokens.toLocaleString() }} tokens</b></span>
              </div>
            </div>
            <div class="mp-quotes-actions">
              <ReButton link type="primary" aria-haspopup="dialog" @click="toggleExpand(selectedModel.model)">完整计费明细 ↗</ReButton>
              <div class="mp-quotes-flags"><span v-for="f in cardFlags(selectedModel)" :key="f.key" class="mp-flag" :class="`mp-flag--${f.key}`" :title="f.title">{{ f.label }}</span></div>
            </div>
          </header>

          <div class="mp-quotes-scroll" role="region" :aria-label="`${selectedModel.model} 提供商报价，可横向滚动`" tabindex="0">
            <table class="mp-quotes" :class="{ 'mp-quotes--request': !selectedHasToken }">
              <caption class="mp-sr-only">{{ selectedModel.model }} 报价对比，Token 价格为 USD / 百万，按张/次、按小时、按秒价格按各自单位。</caption>
              <thead>
                <tr>
                  <th scope="col">提供商</th>
                  <template v-if="selectedHasToken"><th scope="col">输入 /M</th><th scope="col">输出 /M</th><th scope="col">缓存读 /M</th><th scope="col">缓存写 /M</th></template>
                  <th v-if="selectedHasRequest" scope="col">按次 / 次</th>
                  <th v-if="selectedHasHour" scope="col">按小时 / 小时</th>
                  <th v-if="selectedHasSecond" scope="col">按秒 / 秒</th>
                  <th scope="col">来源 / 官网</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(q, i) in selectedModel.providers" :key="`${q.provider}-${i}`" :class="{ 'is-cheapest': q.cheapest }">
                  <th scope="row">
                    <span class="mp-provider-name">
                      <span class="mp-provider-avatar" aria-hidden="true">{{ (q.provider || '?').trim().charAt(0) || '?' }}</span>
                      <span>{{ q.provider || '未标注' }}</span>
                    </span>
                    <span v-if="q.cheapest" class="mp-cheapest">{{ unitOf(q) === 'token' ? '最低基准价' : '同单位最低价' }}</span>
                  </th>
                  <template v-if="selectedHasToken"><td>{{ fmtPrice(q.input) }}</td><td><strong>{{ fmtPrice(q.output) }}</strong></td><td>{{ fmtPrice(q.cacheHit) }}</td><td>{{ fmtPrice(q.cacheWrite) }}</td></template>
                  <td v-if="selectedHasRequest"><strong>{{ unitOf(q) === 'request' ? fmtPrice(q.perRequestPrice) : '—' }}</strong></td>
                  <td v-if="selectedHasHour"><strong>{{ unitOf(q) === 'hour' ? fmtPrice(q.perRequestPrice) : '—' }}</strong></td>
                  <td v-if="selectedHasSecond"><strong>{{ unitOf(q) === 'second' ? fmtPrice(q.perRequestPrice) : '—' }}</strong></td>
                  <td><span class="mp-source">{{ sourceLabel(q.source) }}</span><a v-if="q.website" class="mp-site" :href="q.website" target="_blank" rel="noopener noreferrer" :aria-label="`打开 ${q.provider || '未标注'} 官网`">官网 ↗</a></td>
                </tr>
              </tbody>
            </table>
          </div>
          <footer class="mp-quotes-foot">
            <span>缓存、分档与时段可能影响最终费用</span>
            <span>分组倍率、跨分组报价与官方价均可在完整明细查看</span>
          </footer>
        </article>
      </section>

      <!-- 表格模式：模型 × 提供商报价明细（分页追加后行数可达数千，固定高度 + 纵向虚拟滚动） -->
      <section v-else-if="viewMode === 'table' && models.length" class="mp-table-wrap">
        <ReTable
          :data="pricingTableRows"
          :columns="pricingColumns"
          :pagination="false"
          :toolbar="false"
          :virtual-scroll="true"
          :layout-table="{ fill: false, height: 640 }"
          :settings="{ border: false, stripe: true }"
          table-id="ai-model-pricing"
          class="mp-table"
        >
          <template #col-model="{ row }">
            <span class="mp-table__model" :title="String(row.model ?? '')">{{ row.model }}</span>
            <span v-if="row.cheapest" class="mp-cheapest">{{ row.billingMode === 'token' || !row.billingMode ? '最低基准价' : '同单位最低价' }}</span>
          </template>
          <template #col-provider="{ row }">
            <a v-if="row.website" class="mp-site" :href="row.website as string" target="_blank" rel="noopener noreferrer">{{ row.provider || '未标注' }} ↗</a>
            <span v-else>{{ row.provider || '未标注' }}</span>
          </template>
          <template #col-billing="{ row }">{{ billingLabel(row.billingMode as string | null | undefined) }}</template>
          <template #col-input="{ row }">{{ fmtPrice(row.input as number | null) }}</template>
          <template #col-output="{ row }">{{ fmtPrice(row.output as number | null) }}</template>
          <template #col-cacheHit="{ row }">{{ fmtPrice(row.cacheHit as number | null) }}</template>
          <template #col-cacheWrite="{ row }">{{ fmtPrice(row.cacheWrite as number | null) }}</template>
          <template #col-unitPrice="{ row }">{{ row.perRequestPrice != null ? `${fmtPrice(row.perRequestPrice as number)} ${unitSuffix(row.billingMode as string | null | undefined)}` : '—' }}</template>
          <template #col-tiers="{ row }">{{ tiersOf(asQuote(row as TableRow)).length > 1 ? `共 ${tiersOf(asQuote(row as TableRow)).length} 档` : '—' }}</template>
          <template #col-peak="{ row }">{{ peakText(asQuote(row as TableRow)) ? '有' : '—' }}</template>
          <template #col-source="{ row }">{{ sourceLabel(String(row.source ?? '')) }}</template>
          <template #col-detail="{ row }">
            <ReButton layout="square" icon="View" tip="查看完整报价明细" :aria-label="`查看 ${String(row.model ?? '')} 完整报价明细`" type="primary" aria-haspopup="dialog" @click="toggleExpand(String(row.model ?? ''))" />
          </template>
        </ReTable>
      </section>

      <!-- 加载更多（分页追加） -->
      <div v-if="models.length < overview.total" class="mp-more">
        <span>已载入 {{ models.length }} / {{ overview.total }} 个模型</span>
        <ReButton :loading="loading" @click="loadMore">
          加载更多（还有 {{ overview.total - models.length }} 个）
        </ReButton>
      </div>

      <p class="mp-note">
        <span>Token 价格：USD / 百万 · 按张/按次、按小时、按秒价格按各自单位 · 缺失值“—”不代表免费</span>
        <span v-if="overview.cnyPricingSkipped > 0">已跳过 {{ overview.cnyPricingSkipped }} 条非 USD 定价行（人工 CNY 单价不参与本页比价）</span>
      </p>
      <ModelProviderGraph :models="models" />
      </template>
    </div>

    <el-dialog v-model="detailVisible" :title="`${detailModel?.model ?? ''} · 完整报价明细`" width="min(960px, calc(100vw - 32px))" top="6vh" append-to-body destroy-on-close>
      <div v-if="detailModel" class="mp-detail">
        <p class="mp-detail__note">Token 单价为 USD / 百万；按张/次、按小时、按秒单价按各自单位，互不折算比价。最低基准价不代表所有用量场景成本最低。</p>
        <section v-for="(q, qi) in detailModel.providers" :key="`${q.provider}-${qi}`" class="mp-detail__quote">
          <header class="mp-detail__head">
            <h3>{{ q.provider || '未标注' }}</h3>
            <span v-if="q.cheapest" class="mp-cheapest">最低基准价</span>
            <span class="mp-flag mp-flag--neutral">{{ sourceLabel(q.source) }}</span>
            <a v-if="q.website" class="mp-site" :href="q.website" target="_blank" rel="noopener noreferrer">官网 ↗</a>
          </header>
          <dl class="mp-detail__prices">
            <div v-for="item in quotePrices(q)" :key="item.label"><dt>{{ item.label }}</dt><dd>{{ fmtPrice(item.value) }}</dd></div>
          </dl>
          <p v-if="q.groupName || q.rateMultiplier != null" class="mp-detail__note">
            <span v-if="q.groupName">同步分组：{{ q.groupName }}</span>
            <span v-if="q.rateMultiplier != null"> · 分组倍率 ×{{ q.rateMultiplier }}</span>
          </p>
          <template v-for="section in tierSections(q)" :key="section.label">
            <div v-if="section.tiers.length" class="mp-detail__scroll" role="region" :aria-label="`${q.provider || '未标注'} ${section.label}`" tabindex="0">
              <table class="mp-tiers-table">
                <caption>{{ section.label }}<span v-if="section.basis"> · {{ section.basis }}</span></caption>
                <thead>
                  <tr><th scope="col">档位</th><th scope="col">Token 区间</th><th scope="col">输入 /M</th><th scope="col">输出 /M</th><th scope="col">缓存读 /M</th><th scope="col">缓存写 /M</th><th scope="col">缓存写 1h /M</th><th scope="col">按次 $/次</th></tr>
                </thead>
                <tbody>
                  <tr v-for="(t, i) in section.tiers" :key="i">
                    <th scope="row">{{ t.label ?? `档 ${i + 1}` }}</th>
                    <td>{{ tokenRange(t) }}</td><td>{{ fmtPrice(t.inputPerM) }}</td><td>{{ fmtPrice(t.outputPerM) }}</td><td>{{ fmtPrice(t.cacheReadPerM) }}</td><td>{{ fmtPrice(t.cacheWritePerM) }}</td><td>{{ fmtPrice(t.cacheWrite1hPerM) }}</td><td>{{ fmtPrice(t.perRequestPrice) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
          <p v-if="peakText(q)" class="mp-detail__peak">{{ peakText(q) }}</p>
          <div v-if="groupQuotesOf(q).length" class="mp-detail__groups">
            <h4>跨分组报价</h4>
            <p v-for="(g, i) in groupQuotesOf(q)" :key="`${g.group}-${i}`">
              {{ g.group || '未标注' }}：输入 {{ fmtPrice(g.inputPerM) }} / 输出 {{ fmtPrice(g.outputPerM) }}<template v-if="g.perRequestPrice != null"> / 按次 {{ fmtPrice(g.perRequestPrice) }}/次</template><template v-if="g.rateMultiplier != null">（倍率 ×{{ g.rateMultiplier }}）</template>
            </p>
          </div>
          <template v-if="officialOf(q)">
            <h4>官方价对照</h4>
            <dl class="mp-detail__prices">
              <div><dt>输入 /M</dt><dd>{{ fmtPrice(officialOf(q)?.inputPerM) }}</dd></div>
              <div><dt>输出 /M</dt><dd>{{ fmtPrice(officialOf(q)?.outputPerM) }}</dd></div>
              <div><dt>缓存读 /M</dt><dd>{{ fmtPrice(officialOf(q)?.cacheReadPerM) }}</dd></div>
              <div><dt>缓存写 /M</dt><dd>{{ fmtPrice(officialOf(q)?.cacheWritePerM) }}</dd></div>
            </dl>
          </template>
        </section>
      </div>
      <template #footer><ReButton @click="detailVisible = false">关闭明细</ReButton></template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { message } from '@repo/core'
import { Search, Refresh, HotWater } from '@element-plus/icons-vue'

import PageHeader from '@/components/PageHeader.vue'
import { modelMetricsApi } from '@/services/javaApi'
import ReButtonGroup from '@repo/ui/re-button-group'
import { ReOption } from '@repo/ui/re-kit'
import ReButton from '@repo/ui/re-button'
import ReTable from '@repo/ui/re-table'
import type { ReTableColumn } from '@repo/ui/re-table'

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

/** 底部关系图：异步加载，避免 G6 进入首屏包 */
const ModelProviderGraph = defineAsyncComponent(() => import('./ModelProviderGraph.vue'))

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

const priceFormatter = new Intl.NumberFormat('en-US', { useGrouping: false, maximumSignificantDigits: 6 })

/** 价格显示保留有效数字；零价不丢失，整数尾零不截断，缺失值不作免费。 */
const fmtPrice = (v: number | null | undefined) => {
  if (v == null || !Number.isFinite(Number(v))) return '—'
  return `$${priceFormatter.format(Number(v))}`
}

/** 标尺按计费单位分别展示；表格保留所有模型与报价。 */
const viewMode = ref<'range' | 'table'>('range')
const viewModes = [
  { value: 'range', label: '价格标尺' },
  { value: 'table', label: '表格' },
]
type Billing = 'token' | 'request' | 'hour' | 'second'
const billing = ref<Billing>('token')
const validPrice = (value: number | null | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

/** 报价计费单位；hour/second 与按张同属非 token 轴，互不折算成 USD/百万 token */
const unitOf = (q: ProviderQuote): Billing => {
  const mode = (q.billingMode || '').toLowerCase()
  if (mode === 'image') return 'request'
  if (mode === 'hour' || mode === 'hours' || mode === 'asr') return 'hour'
  if (mode === 'second' || mode === 'seconds' || mode === 'video') return 'second'
  if (mode === 'token') return 'token'
  return q.perRequestPrice != null && !validPrice(q.price) ? 'request' : 'token'
}
const hasRequestQuotes = (model: ModelCard) =>
  model.providers.some(q => unitOf(q) === 'request' && validPrice(q.perRequestPrice))
const hasHourQuotes = (model: ModelCard) =>
  model.providers.some(q => unitOf(q) === 'hour' && validPrice(q.perRequestPrice))
const hasSecondQuotes = (model: ModelCard) =>
  model.providers.some(q => unitOf(q) === 'second' && validPrice(q.perRequestPrice))
const hasTokenQuotes = (model: ModelCard) =>
  model.providers.some(q => unitOf(q) === 'token' && [q.price, q.input, q.output, q.cacheHit, q.cacheWrite].some(validPrice))
  || (!hasRequestQuotes(model) && !hasHourQuotes(model) && !hasSecondQuotes(model))
const hasUnit = (model: ModelCard, unit: Billing) => unit === 'token' ? hasTokenQuotes(model)
  : unit === 'request' ? hasRequestQuotes(model)
  : unit === 'hour' ? hasHourQuotes(model) : hasSecondQuotes(model)
const billingCounts = computed(() => ({
  token: models.value.filter(hasTokenQuotes).length,
  request: models.value.filter(hasRequestQuotes).length,
  hour: models.value.filter(hasHourQuotes).length,
  second: models.value.filter(hasSecondQuotes).length,
}))
const BILLING_ORDER: Billing[] = ['token', 'request', 'hour', 'second']
// 筛选后当前单位为空时回落到第一个有报价的单位；混合计费模型可在各单位下分别查看。
const activeBilling = computed<Billing>(() => {
  if (billingCounts.value[billing.value] > 0) return billing.value
  return BILLING_ORDER.find(unit => billingCounts.value[unit] > 0) ?? 'token'
})
const rangeModels = computed(() => models.value.filter(m => hasUnit(m, activeBilling.value)))
const selectedModelName = ref('')
// 筛选后原模型不在结果中时，直接显示当前结果的首个模型；追加分页保持选择。
const selectedModel = computed(() => rangeModels.value.find(m => m.model === selectedModelName.value) ?? rangeModels.value[0] ?? null)
const selectedHasToken = computed(() => selectedModel.value != null && hasTokenQuotes(selectedModel.value))
const selectedHasRequest = computed(() => selectedModel.value != null && hasRequestQuotes(selectedModel.value))
const selectedHasHour = computed(() => selectedModel.value != null && hasHourQuotes(selectedModel.value))
const selectedHasSecond = computed(() => selectedModel.value != null && hasSecondQuotes(selectedModel.value))

/** Token 标尺只采用后端 price 基准价；不以缺失值或前端推算代替报价。 */
const rangeRow = (model: ModelCard, unit: Billing) => {
  const points = model.providers.flatMap(q => {
    if (unitOf(q) !== unit) return []
    const price = unit === 'token' ? q.price : q.perRequestPrice
    return validPrice(price) ? [{ provider: q.provider, price }] : []
  })
  const prices = points.map(point => point.price)
  return { model, points, min: prices.length ? Math.min(...prices) : null, max: prices.length ? Math.max(...prices) : null }
}
const rangeRows = computed(() => rangeModels.value.map(model => rangeRow(model, activeBilling.value)))

/** 零起点线性刻度仅控制图形坐标，不改写精确报价；全零或缺失时只标零点。 */
const scaleFor = (prices: number[]) => {
  const top = prices.reduce((max, value) => validPrice(value) ? Math.max(max, value) : max, 0)
  if (top === 0) return { max: 0, ticks: [0] }
  const magnitude = 10 ** Math.floor(Math.log10(top / 4))
  const step = magnitude * ([1, 2, 2.5, 5, 10].find(value => value >= top / 4 / magnitude) ?? 10)
  if (!Number.isFinite(step) || step === 0) return { max: top, ticks: [0, top] }
  const count = Math.ceil(top / step)
  if (!Number.isFinite(count * step)) return { max: top, ticks: [0, top / 2, top] }
  const ticks = Array.from({ length: count + 1 }, (_, i) => Number((i * step).toPrecision(12)))
  return { max: Math.max(top, ticks[ticks.length - 1] ?? top), ticks }
}
const rangeScale = computed(() => scaleFor(rangeRows.value.flatMap(row => row.points.map(point => point.price))))
const rangePosition = (price: number, max: number) => max > 0 ? 3 + 94 * Math.max(0, Math.min(1, price / max)) : 3
/** 明细始终使用当前真实报价，同时只打开一个模型。 */
const expanded = ref<string | null>(null)
const detailModel = computed(() => models.value.find(m => m.model === expanded.value) ?? null)
const detailVisible = computed({
  get: () => detailModel.value != null,
  set: (visible: boolean) => { if (!visible) expanded.value = null },
})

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
/** 当前模型的最低报价点（用于「最低价提供商 / 省 X%」徽章） */
const bestOf = (row: { points?: { provider?: string | null; price: number }[] }) => {
  const points = (row.points || []).filter((p) => p.price != null)
  if (!points.length) {
    return null
  }
  return points.reduce((a, b) => (b.price < a.price ? b : a))
}

/** 最低价相对最高价的节省比例（整数百分比）；无最高价返回 null */
const savePct = (row: { points?: { provider?: string | null; price: number }[]; max?: number | null }) => {
  const best = bestOf(row)
  if (!best || row.max == null || row.max <= 0) {
    return null
  }
  return Math.round((1 - best.price / row.max) * 100)
}

/** 把 el-table 的 scoped slot 推成 DefaultRow，这里收回业务类型（仅类型断言，无运行时开销） */
const asQuote = (row: unknown): ProviderQuote => row as ProviderQuote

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
  m.providers.some(q => unitOf(q) === 'request')

/** 计费模式中文标签（表格「计费」列） */
const billingLabel = (mode?: string | null): string => {
  const value = (mode || '').toLowerCase()
  if (value === 'image') return '按张/次'
  if (value === 'hour' || value === 'hours' || value === 'asr') return '按小时'
  if (value === 'second' || value === 'seconds' || value === 'video') return '按秒'
  return '按 token'
}

/** 非 token 单位价后缀 */
const unitSuffix = (mode?: string | null): string => {
  const value = (mode || '').toLowerCase()
  if (value === 'image') return '$/次'
  if (value === 'hour' || value === 'hours' || value === 'asr') return '$/小时'
  if (value === 'second' || value === 'seconds' || value === 'video') return '$/秒'
  return ''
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
  if (isImage(m)) flags.push({ key: 'image', label: '按次计费', title: '该模型含按张/按次计费报价' })
  if (m.providers.some(q => unitOf(q) === 'hour')) flags.push({ key: 'hour', label: '按小时计费', title: '该模型含按音频小时计费报价（USD/小时）' })
  if (m.providers.some(q => unitOf(q) === 'second')) flags.push({ key: 'second', label: '按秒计费', title: '该模型含按秒计费报价（USD/秒）' })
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

/** 明细复用同一组字段，保留缓存写与按次价。 */
const quotePrices = (q: ProviderQuote) => [
  { label: '输入 /M', value: q.input },
  { label: '输出 /M', value: q.output },
  { label: '缓存读 /M', value: q.cacheHit },
  { label: '缓存写 /M', value: q.cacheWrite },
  { label: unitOf(q) === 'token' ? '按次 $/次' : `单位价 ${unitSuffix(q.billingMode)}`, value: q.perRequestPrice },
]

const tierSections = (q: ProviderQuote) => {
  const payload = asJson<TiersPayload>(q.tiers)
  const officialTiers = officialOf(q)?.tiers
  return [
    {
      label: '分档计价', tiers: tiersOf(q),
      basis: payload?.basis === 'whole_request' ? '超过门槛后整笔请求按高档计费' : payload?.basis || '',
    },
    { label: '官方分档对照', tiers: Array.isArray(officialTiers) ? officialTiers : [], basis: '' },
  ]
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

/** ReTable 统一宽类型入口（与原 el-table 同一份展平数据，不做分页截断） */
const pricingTableRows = computed(() => tableRows.value as unknown as Array<Record<string, unknown>>)

/** 列定义与原 el-table 逐列对齐；明细列改为方形按钮，操作列宽随单枚按钮固定 */
const pricingColumns: ReTableColumn[] = [
  { prop: 'model', label: '模型', slot: 'model', minWidth: 200 },
  { prop: 'provider', label: '提供商', slot: 'provider', minWidth: 120 },
  { prop: 'billing', label: '计费', slot: 'billing', width: 90 },
  { prop: 'input', label: '输入 $/M', slot: 'input', width: 100, align: 'right' },
  { prop: 'output', label: '输出 $/M', slot: 'output', width: 100, align: 'right' },
  { prop: 'cacheHit', label: '缓存读 $/M', slot: 'cacheHit', width: 110, align: 'right' },
  { prop: 'cacheWrite', label: '缓存写 $/M', slot: 'cacheWrite', width: 110, align: 'right' },
  { prop: 'unitPrice', label: '非 token 单位价', slot: 'unitPrice', width: 140, align: 'right' },
  { prop: 'tiers', label: '档位', slot: 'tiers', width: 80, align: 'center' },
  { prop: 'peak', label: '峰值', slot: 'peak', width: 80, align: 'center' },
  { prop: 'source', label: '来源', slot: 'source', minWidth: 100 },
  { prop: 'detail', label: '明细', slot: 'detail', width: 50, fixed: 'right', align: 'right' },
]

const SOURCE_LABELS: Record<string, string> = {
  metrics: '指标库',
  'pricing:manual': '人工定价',
  'pricing:sync': '同步价',
}
const sourceLabel = (s: string) => SOURCE_LABELS[s] ?? s

const hasFilters = computed(() => Boolean(keyword.value || provider.value || band.value))
const clearFilters = () => {
  keyword.value = ''
  provider.value = ''
  band.value = ''
}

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
onBeforeUnmount(() => { if (searchTimer) clearTimeout(searchTimer) })
</script>

<style scoped>
.mp-page { color: var(--text-primary); }
.mp-body {
  flex: 1; min-width: 0; min-height: 0; overflow-y: auto;
  padding: 16px 24px 24px;
  display: flex; flex-direction: column; gap: 16px;
}
.mp-body > * { flex-shrink: 0; }

/* 概览与筛选沿用应用令牌，把主要空间留给标尺与报价。 */
.mp-summary { display: flex; align-items: center; gap: 24px; flex-wrap: wrap; }
.mp-stat { display: flex; align-items: baseline; gap: 6px; }
.mp-stat__num { font-size: 20px; font-weight: 600; color: var(--text-primary); font-variant-numeric: tabular-nums; }
.mp-stat__label, .mp-unit, .mp-total { font-size: 12px; color: var(--text-secondary); }
.mp-unit { margin-left: auto; }
.mp-discovery { display: flex; align-items: center; gap: 12px 24px; flex-wrap: wrap; min-width: 0; }
.mp-bands { display: flex; gap: 6px; flex-wrap: wrap; }
.mp-band {
  display: inline-flex; align-items: center; gap: 7px;
  min-height: 32px; padding: 5px 10px;
  border: 1px solid var(--border-default); border-radius: var(--radius-md);
  background: var(--bg-container); color: var(--text-secondary);
  font-size: 12px; cursor: pointer;
}
.mp-band:hover { border-color: var(--brand-500); }
.mp-band.active { border-color: var(--brand-500); background: var(--el-color-primary-light-9); color: var(--el-color-primary); }
.mp-band__dot { width: 6px; height: 6px; border-radius: 50%; }
.mp-band__dot[data-band='economy'] { background: var(--status-success); }
.mp-band__dot[data-band='value'] { background: var(--status-info); }
.mp-band__dot[data-band='standard'] { background: var(--band-standard); }
.mp-band__dot[data-band='flagship'] { background: var(--band-flagship); }
.mp-band__count { font-variant-numeric: tabular-nums; }
.mp-toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.mp-search { flex: 1 1 240px; min-width: 180px; }
.mp-provider { width: 210px; }
.mp-sort { width: 180px; }
.mp-total { white-space: nowrap; }
.mp-view-toggle { margin-right: 8px; }
.mp-hot {
  display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1 1 300px;
}
.mp-hot__title {
  display: inline-flex; align-items: center; gap: 5px; flex: none;
  font-size: 11px; color: var(--text-secondary);
}
.mp-hot__fire { color: var(--el-color-warning); }
.mp-hot__sub { flex: none; font-size: 11px; color: var(--text-secondary); }
.mp-hot__chips { display: flex; gap: 6px; overflow-x: auto; min-width: 0; padding: 3px; flex: 1; }
.mp-hot__chip {
  display: inline-flex; align-items: center; gap: 6px; flex: none;
  min-height: 30px; padding: 5px 9px; border-radius: var(--radius-sm);
  border: 1px solid var(--border-default);
  background: var(--bg-container); color: var(--text-secondary);
  font-size: 11px; cursor: pointer;
}
.mp-hot__chip:hover, .mp-hot__chip.is-active { border-color: var(--brand-500); color: var(--el-color-primary); background: var(--el-color-primary-light-9); }
.mp-hot__rank { font-size: 11px; font-weight: 600; color: var(--el-color-primary); }
.mp-hot__name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 220px; }

/* 模型名、标尺与精确价格同排，选中模型的报价在下方展开。 */
.mp-comparison { min-width: 0; display: flex; flex-direction: column; gap: 16px; }
.mp-range-panel, .mp-quotes-panel { min-width: 0; overflow: hidden; border: 1px solid var(--border-default); border-radius: var(--radius-lg); background: var(--bg-container); }
.mp-range-head { display: flex; align-items: center; justify-content: space-between; gap: 12px 20px; padding: 16px 20px; flex-wrap: wrap; }
.mp-range-head h2 { margin: 0; font-size: 14px; font-weight: 600; }
.mp-range-head p { margin: 5px 0 0; font-size: 11px; color: var(--text-tertiary); line-height: 1.8; }
.mp-billing { display: flex; gap: 4px; padding: 3px; border: 1px solid var(--border-default); border-radius: var(--radius-md); background: var(--bg-elevated); }
.mp-billing button { min-height: 32px; padding: 4px 10px; border: 1px solid transparent; border-radius: var(--radius-sm); background: transparent; color: var(--text-secondary); font-size: 12px; cursor: pointer; white-space: nowrap; }
.mp-billing button[aria-pressed='true'] { border-color: var(--border-default); background: var(--bg-container); color: var(--el-color-primary); }
.mp-billing button:disabled { opacity: .5; cursor: default; }
.mp-billing small { margin-left: 4px; font-size: 10px; color: var(--text-tertiary); }
.mp-range-columns { display: grid; grid-template-columns: minmax(220px, 1fr) minmax(0, 1.5fr) 152px; gap: 16px; align-items: center; padding: 0 20px; }
.mp-range-axis { min-height: 30px; font-size: 10px; color: var(--text-tertiary); border-bottom: 1px solid var(--border-subtle); }
.mp-range-axis > :last-child { text-align: right; }
.mp-range-ticks { position: relative; height: 20px; font-variant-numeric: tabular-nums; }
.mp-range-ticks > span { position: absolute; transform: translateX(-50%); white-space: nowrap; }
.mp-range-list { max-height: 256px; overflow-y: auto; scrollbar-gutter: stable; }
.mp-range-axis { overflow-y: hidden; scrollbar-gutter: stable; }
.mp-range-row { width: 100%; min-height: 64px; padding-top: 10px; padding-bottom: 10px; padding-left: 17px; border: 0; border-left: 3px solid transparent; background: transparent; color: var(--text-primary); text-align: left; cursor: pointer; }
.mp-range-row + .mp-range-row { border-top: 1px solid var(--border-subtle); }
.mp-range-row:hover { background: var(--bg-elevated); }
.mp-range-row.is-active { border-left-color: var(--el-color-primary); background: var(--el-color-primary-light-9); }
.mp-range-model { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.mp-range-name { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.mp-range-name strong { font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }
.mp-range-rank { flex: none; color: var(--el-color-primary); font-size: 10px; }
.mp-range-meta { color: var(--text-tertiary); font-size: 10px; line-height: 1.8; }
.mp-range-plot { width: 100%; height: 32px; overflow: visible; }
.mp-range-grid { stroke: var(--border-default); stroke-width: 1; stroke-dasharray: 2 5; }
.mp-range-line { stroke: var(--el-color-primary); stroke-width: 3; opacity: .35; }
.mp-range-dot { fill: var(--text-tertiary); stroke: var(--bg-container); stroke-width: 1.5; }
.mp-range-dot--low { fill: var(--el-color-primary); stroke-width: 2; }
.mp-range-price { text-align: right; font-variant-numeric: tabular-nums; min-width: 0; }
.mp-range-price b { display: block; font-size: 18px; font-weight: 600; overflow-wrap: anywhere; }
.mp-range-price small { display: block; font-size: 10px; color: var(--text-tertiary); margin-top: 2px; overflow-wrap: anywhere; }
.mp-range-row.is-active .mp-range-price b { color: var(--el-color-primary); }
.mp-range-best { display: inline-block; margin-left: 6px; padding: 0 6px; border-radius: 8px; font-size: 10px; line-height: 18px; color: var(--el-color-success); background: var(--el-color-success-light-9); white-space: nowrap; }
.mp-range-foot { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 16px; padding: 10px 20px; border-top: 1px solid var(--border-default); color: var(--text-tertiary); font-size: 10px; line-height: 1.8; }
.mp-range-legend { display: inline-flex; align-items: center; gap: 6px; }
.mp-range-legend i { width: 7px; height: 7px; border-radius: 50%; background: var(--el-color-primary); }
.mp-range-legend i.is-secondary { background: var(--text-tertiary); }
.mp-range-hint { margin-left: auto; }
.mp-quotes-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; padding: 18px 20px; }
.mp-quotes-head__info { flex: 1; min-width: 0; }
.mp-eyebrow { display: block; margin-bottom: 4px; font-size: 11px; color: var(--text-tertiary); }
.mp-quotes-title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; }
.mp-quotes-title h2 { margin: 0; font-size: 19px; font-weight: 600; line-height: 1.5; overflow-wrap: anywhere; }
.mp-meta { display: flex; gap: 8px 18px; flex-wrap: wrap; color: var(--text-secondary); font-size: 11px; line-height: 1.8; }
.mp-meta b { font-weight: 500; color: var(--text-primary); font-variant-numeric: tabular-nums; }
.mp-quotes-actions { display: flex; flex-direction: column; align-items: flex-end; gap: 10px; flex: none; }
.mp-quotes-flags { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.mp-quotes-scroll { overflow-x: auto; max-width: 100%; }
.mp-quotes { width: 100%; min-width: 800px; border-collapse: collapse; font-size: 12px; font-variant-numeric: tabular-nums; }
.mp-quotes--request { min-width: 520px; }
.mp-quotes th, .mp-quotes td { padding: 12px 16px; text-align: right; border-top: 1px solid var(--border-subtle); line-height: 1.7; white-space: nowrap; }
.mp-quotes thead th { font-size: 10px; font-weight: 500; color: var(--text-tertiary); background: var(--bg-elevated); }
.mp-quotes th:first-child { text-align: left; min-width: 220px; max-width: 310px; white-space: normal; }
.mp-quotes tbody th { font-weight: 500; }
.mp-quotes strong { font-weight: 600; }
.mp-quotes tr.is-cheapest { background: var(--el-color-primary-light-9); }
.mp-quotes tbody .mp-cheapest { margin-left: 8px; }
.mp-provider-name { display: inline-flex; align-items: center; gap: 8px; vertical-align: middle; font-size: 12px; line-height: 1.7; max-width: 100%; }
.mp-provider-name > :last-child { overflow-wrap: anywhere; min-width: 0; }
.mp-provider-avatar { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 26px; height: 26px; border-radius: var(--radius-sm); color: var(--text-secondary); background: var(--bg-fill); font-size: 12px; }
.mp-cheapest { display: inline-block; padding: 2px 7px; border-radius: var(--radius-sm); color: var(--status-success-text); background: var(--el-color-success-light-9); font-size: 10px; font-weight: 500; line-height: 1.7; }
.mp-source { margin-right: 8px; }
.mp-site { color: var(--el-color-primary); text-decoration: none; font-size: 12px; }
.mp-site:hover { text-decoration: underline; }
.mp-quotes-foot { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 5px 16px; padding: 10px 20px; border-top: 1px solid var(--border-subtle); color: var(--text-tertiary); font-size: 11px; line-height: 1.8; }
.mp-flag {
  display: inline-flex; align-items: center; padding: 2px 8px;
  border-radius: var(--radius-sm); font-size: 10px; line-height: 20px;
}
.mp-flag--tier { color: var(--el-color-primary); background: var(--el-color-primary-light-9); }
.mp-flag--peak { color: var(--status-warning-text); background: var(--el-color-warning-light-9); }
.mp-flag--image { color: var(--status-success-text); background: var(--el-color-success-light-9); }
.mp-flag--neutral { color: var(--text-secondary); background: var(--bg-fill); }

/* 两种视图共用完整报价明细，不复制报价逻辑。 */
.mp-detail { max-height: 68vh; overflow-y: auto; min-width: 0; color: var(--text-primary); }
.mp-detail__note { margin: 0; font-size: 12px; line-height: 1.8; color: var(--text-secondary); overflow-wrap: anywhere; }
.mp-detail__quote { display: flex; flex-direction: column; gap: 16px; padding: 20px 0; border-bottom: 1px solid var(--border-default); }
.mp-detail__quote:last-child { border-bottom: 0; padding-bottom: 0; }
.mp-detail__head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.mp-detail__head h3 { margin: 0; font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.mp-detail__head .mp-site { margin-left: auto; }
.mp-detail h4 { margin: 0; font-size: 12px; font-weight: 600; }
.mp-detail__prices { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 16px; margin: 0; }
.mp-detail__prices dt { font-size: 11px; color: var(--text-secondary); margin-bottom: 8px; }
.mp-detail__prices dd { margin: 0; font-size: 18px; font-weight: 600; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.mp-detail__scroll { overflow-x: auto; }
.mp-tiers-table { width: 100%; border-collapse: collapse; font-size: 11px; }
.mp-tiers-table caption { text-align: left; padding-bottom: 12px; color: var(--text-secondary); line-height: 1.8; }
.mp-tiers-table th, .mp-tiers-table td { padding: 10px; text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; border-bottom: 1px solid var(--border-default); }
.mp-tiers-table th { color: var(--text-secondary); font-weight: 500; }
.mp-tiers-table th:first-child { text-align: left; }
.mp-detail__peak { margin: 0; font-size: 12px; color: var(--status-warning-text); line-height: 1.8; }
.mp-detail__groups p { margin: 8px 0 0; font-size: 12px; color: var(--text-secondary); line-height: 1.8; overflow-wrap: anywhere; }

.mp-table-wrap { min-width: 0; overflow: hidden; border: 1px solid var(--border-default); border-radius: var(--radius-lg); }
.mp-table { font-variant-numeric: tabular-nums; }
.mp-table__model { font-weight: 600; color: var(--text-primary); margin-right: 6px; }
.mp-more { display: flex; align-items: center; justify-content: center; gap: 16px; flex-wrap: wrap; }
.mp-more > span { color: var(--text-tertiary); font-size: 11px; }
.mp-note { display: flex; justify-content: space-between; gap: 8px 20px; flex-wrap: wrap; margin: 0; font-size: 11px; line-height: 1.8; color: var(--text-secondary); }
.mp-empty { display: flex; align-items: center; flex-direction: column; gap: 14px; padding: 60px 20px; text-align: center; border: 1px dashed var(--border-default); border-radius: var(--radius-lg); }
.mp-empty__title { margin: 0; font-size: 15px; font-weight: 600; color: var(--text-primary); }
.mp-empty__sub { margin: 0; font-size: 13px; color: var(--text-secondary); }
.mp-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

/* 首载骨架：与概览/筛选/列表行同盒形；刷新时只在顶部挂扫描条，已有数据保持可读 */
.mp-body { position: relative; }
.mp-scanline {
  position: absolute; top: 0; left: 0; right: 0; height: 2px; z-index: 3;
  background: linear-gradient(90deg, transparent, var(--brand-500), transparent);
  background-size: 200% 100%;
  animation: mp-scan 1s linear infinite;
}
@keyframes mp-scan { from { background-position: 100% 0; } to { background-position: -100% 0; } }
.mp-skel { display: block; border-radius: var(--radius-md); background: var(--bg-fill, var(--bg-container)); }
.mp-skel--stat { width: 150px; height: 22px; }
.mp-skel--unit { margin-left: auto; width: 260px; height: 13px; }
.mp-skel--search { flex: 1 1 240px; min-width: 180px; height: 32px; }
.mp-skel--select { width: 170px; height: 32px; }
.mp-skeleton-rows { display: flex; flex-direction: column; gap: 10px; }
.mp-skel--row { width: 100%; height: 64px; }
.mp-loading-text { font-size: 12px; color: var(--text-secondary); }
@media (prefers-reduced-motion: no-preference) {
  .mp-skel { animation: mp-skel-pulse 1.4s var(--ease-out, ease) infinite; }
  @keyframes mp-skel-pulse { 0%, 100% { opacity: 0.55; } 50% { opacity: 1; } }
}
@media (prefers-reduced-motion: reduce) {
  .mp-scanline { animation: none; }
  .mp-skel { animation: none; }
}
.mp-band:focus-visible, .mp-range-row:focus-visible, .mp-billing button:focus-visible, .mp-hot__chip:focus-visible, .mp-site:focus-visible, .mp-range-list:focus-visible, .mp-quotes-scroll:focus-visible, .mp-detail__scroll:focus-visible { outline: 2px solid var(--brand-500); outline-offset: -2px; }
.mp-band, .mp-range-row, .mp-hot__chip { transition: border-color .15s var(--ease-out), background-color .15s var(--ease-out); }

@media (max-width: 1000px) {
  .mp-summary { gap: 12px 22px; }
  .mp-unit { width: 100%; margin-left: 0; }
  .mp-provider { width: 190px; }
  .mp-sort { width: 170px; }
  .mp-total { width: 100%; }
  .mp-range-columns { grid-template-columns: minmax(180px, 1fr) minmax(0, 1.15fr) 135px; gap: 12px; }
}
@media (max-width: 650px) {
  .mp-body { padding: 12px 16px 20px; gap: 14px; }
  .mp-summary { gap: 10px 18px; }
  .mp-stat__num { font-size: 18px; }
  .mp-stat__label { font-size: 11px; }
  .mp-unit { font-size: 10px; }
  .mp-bands { width: 100%; flex-wrap: nowrap; overflow-x: auto; padding: 2px; }
  .mp-band { flex: none; min-height: 44px; }
  .mp-search { flex-basis: 100%; }
  .mp-provider, .mp-sort { flex: 1; width: 0; min-width: 0; }
  .mp-toolbar :deep(.el-input__wrapper), .mp-toolbar :deep(.el-select__wrapper) { min-height: 44px; }
  .mp-hot { flex-wrap: wrap; flex-basis: 100%; }
  .mp-hot__chips { order: 1; width: 100%; }
  .mp-hot__sub { margin-left: auto; }
  .mp-hot__chip { min-height: 44px; }
  .mp-range-head { padding: 14px; }
  .mp-billing button { min-height: 44px; }
  .mp-range-axis { display: none; }
  .mp-range-columns { grid-template-columns: minmax(0, 1fr) 96px; gap: 2px 10px; }
  .mp-range-row { min-height: 100px; padding: 10px 14px 8px 11px; }
  .mp-range-list { max-height: 300px; }
  .mp-range-name strong { font-size: 12px; }
  .mp-range-plot { grid-row: 2; grid-column: 1 / -1; }
  .mp-range-price b { font-size: 17px; }
  .mp-range-foot { padding: 10px 14px; gap: 5px 12px; }
  .mp-range-hint { width: 100%; margin: 0; }
  .mp-quotes-head { padding: 16px 14px; gap: 10px; flex-wrap: wrap; }
  .mp-quotes-head__info { flex-basis: 100%; }
  .mp-quotes-actions { flex-direction: row; align-items: center; justify-content: space-between; flex-wrap: wrap; width: 100%; }
  .mp-quotes-actions > :deep(.el-button) { min-height: 44px; }
  .mp-quotes-title h2 { font-size: 18px; }
  .mp-quotes th, .mp-quotes td { padding: 12px; }
  .mp-quotes-foot { padding: 10px 14px; }
  .mp-detail__prices { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .mp-detail__prices dd { font-size: 16px; }
  .mp-detail__head .mp-site { display: inline-flex; align-items: center; min-height: 44px; }
}
@media (prefers-reduced-motion: reduce) {
  .mp-band, .mp-range-row, .mp-hot__chip { transition: none; }
}
</style>
