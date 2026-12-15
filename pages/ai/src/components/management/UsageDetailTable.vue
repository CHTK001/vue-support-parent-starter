<template>
  <!--
    用量管理 · 明细表（业务区块，三个变体共享）

    <p>原 {@code UsagePage.vue} 用量明细区块原样抽出：15 列全部保留（含计费口径三态：
    本地定价 / 上游自报 / 上游估算，口径与后端 {@code SysAiUsageServiceImpl} 落库一致；
    时间列 + 模型速率 popover + Token 明细 + 耗时指示 + 费用敏感开关 + 类型/调用标签 +
    ReIpText 等），数据/loader 全部来自 {@code board}（由各变体 {@code reactive(useUsageBoard())} 注入）。</p>
  -->
  <section class="usage-detail" :class="{ 'is-compact': compact }">
    <header class="ud-head">
      <div class="ud-title-wrap">
        <h3 class="ud-title">用量明细</h3>
        <span class="ud-hint">{{ board.rangeLabel }}</span>
      </div>
      <div class="ud-actions">
        <!-- 多维过滤：分组/服务商/状态。值都进 detailQueryParams，ReTable watch 到
             params 变化会自动回到第 1 页重新取数，无需手动触发 -->
        <el-select v-model="board.detailGroupFilter" placeholder="按分组" clearable filterable class="ud-filter ud-filter--sel">
          <ReOption v-for="g in board.detailGroupOptions" :key="g" :label="g" :value="g" />
        </el-select>
        <el-select v-model="board.detailProviderFilter" placeholder="按服务商" clearable filterable class="ud-filter ud-filter--sel">
          <ReOption v-for="p in board.detailProviderOptions" :key="p.value" :label="p.label" :value="p.value" />
        </el-select>
        <el-select v-model="board.detailStatusFilter" placeholder="按状态" clearable class="ud-filter ud-filter--sel ud-filter--status">
          <ReOption label="成功" value="success" />
          <ReOption label="失败" value="failed" />
        </el-select>
        <!-- 模型过滤：值进了 detailQueryParams，ReTable 会 watch params 变化
             自动回到第 1 页重新取数，无需再手动触发 -->
        <el-input v-model="board.detailModelFilter" placeholder="按模型筛选" clearable class="ud-filter" />
        <!-- 列显隐：13 列横滚是常态，按需裁剪 -->
        <el-popover placement="bottom-end" :width="190" trigger="click" popper-class="ud-cols-popper">
          <template #reference>
            <ReButton text size="small" class="ud-cols-btn" title="选择要显示的列">列</ReButton>
          </template>
          <div class="ud-cols">
            <el-checkbox
              v-for="c in board.detailColumns"
              :key="c.prop"
              :model-value="isColVisible(c.prop)"
              @change="(v: any) => setColVisible(c.prop, !!v)"
            >{{ c.label }}</el-checkbox>
          </div>
        </el-popover>
        <!-- 敏感数据（费用）显示开关：默认隐藏，点眼睛才露出金额 -->
        <ReButton link type="primary" class="ud-cost-toggle" @click="board.costVisible = !board.costVisible"
          :title="board.costVisible ? '隐藏费用等敏感数据' : '显示费用等敏感数据'">
          <el-icon><Eye24Regular v-if="board.costVisible" /><EyeOff24Regular v-else /></el-icon>
          {{ board.costVisible ? '隐藏费用' : '显示费用' }}
        </ReButton>
      </div>
    </header>
    <div class="ud-body">
      <ReTable
        ref="tableRef"
        :data="board.detailRecords"
        :loading="board.detailLoading"
        :columns="visibleColumns"
        :show-index="false"
        table-id="usage-detail"
        class="ud-table"
        row-key="sysAiUsageId"
        :pagination="true"
        :page-size="20"
        :row-height="72"
        :layout-table="layoutTable"
        :loader="board.loadDetailPage"
        :params="board.detailQueryParams"
        :page-sizes="[10, 20, 50]"
      >
        <template #col-time="{ row }"><span class="ud-cell-time">{{ board.formatTime(row.sysAiUsageCallTime) }}</span></template>
        <template #col-model="{ row }">
          <div class="ud-cell-model">
            <span class="ud-model-name" :title="row.sysAiUsageModel || '-'">{{ row.sysAiUsageModel || '-' }}</span>
            <!-- 解码速率：hover 弹完整阶段明细（首字/前段等待/总耗 + Token 明细 + 速率）。 -->
            <el-popover trigger="hover" placement="top" :show-arrow="true" :width="265">
              <template #reference>
                <span class="ud-model-sub is-speed" :style="{ color: board.speedColor(row) }">{{ board.formatSpeed(row.sysAiUsageTokensPerSecond) }}</span>
              </template>
              <div class="speed-pop">
                <div class="speed-pop-title">速率阶段明细</div>
                <div class="speed-pop-row">
                  <span class="sp-label">首字耗时</span>
                  <span class="sp-val" :style="{ color: board.getFirstColor(row) }">{{ board.formatLatency(row.sysAiUsageFirstTokenLatency) }}</span>
                </div>
                <div class="speed-pop-row">
                  <span class="sp-label">前段等待</span>
                  <span class="sp-val" :style="{ color: board.decodeWindowColor(row) }">{{ board.formatLatency(board.decodeWindowMs(row)) }}</span>
                </div>
                <div class="speed-pop-row">
                  <span class="sp-label">总耗时</span>
                  <span class="sp-val" :style="{ color: board.getTotalColor(row) }">{{ board.formatLatency(row.sysAiUsageTotalLatency) }}</span>
                </div>
                <div class="speed-pop-divider"></div>
                <div class="speed-pop-row">
                  <span class="sp-label">输入 Token</span>
                  <span class="sp-val">{{ board.formatNumber(row.sysAiUsagePromptTokens) }}</span>
                </div>
                <div class="speed-pop-row">
                  <span class="sp-label">输出 Token</span>
                  <span class="sp-val">{{ board.formatNumber(row.sysAiUsageCompletionTokens) }}</span>
                </div>
                <div class="speed-pop-row">
                  <span class="sp-label">缓存读取</span>
                  <span class="sp-val">{{ board.formatNumber(row.sysAiUsageCachedTokens) }}</span>
                </div>
                <div class="speed-pop-row">
                  <span class="sp-label">总 Token</span>
                  <span class="sp-val">{{ board.formatNumber(row.sysAiUsageTotalTokens) }}</span>
                </div>
                <div class="speed-pop-divider"></div>
                <div class="speed-pop-row">
                  <span class="sp-label">解码速率</span>
                  <span class="sp-val" :style="{ color: board.speedColor(row) }">{{ board.formatSpeed(row.sysAiUsageTokensPerSecond) }}</span>
                </div>
                <div v-if="board.isSuspiciousSpeed(row)" class="speed-pop-note">{{ board.speedTitle(row) }}</div>
                <div class="speed-pop-hint">绿/橙/红 = 快/中/慢；前段等待或总耗时不足 1s 标灰（批量推送假象/疑似缓存回放）</div>
              </div>
            </el-popover>
          </div>
        </template>
        <template #col-group="{ row }">{{ row.sysAiUsageGroupName }}</template>
        <template #col-user="{ row }">
          <ReTag :type="userTagType(row)" :title="row.sysAiUsageUserId ? `账号标识：${row.sysAiUsageUserId}` : '无归属账号'">
            {{ userDisplay(row) }}
          </ReTag>
        </template>
        <template #col-provider="{ row }">
          <span class="ud-provider">
            <i class="ud-provider__dot" :style="{ background: board.nameColor(row.sysAiUsageProvider) }" />
            <span class="ud-provider__name" :title="row.sysAiUsageProvider || ''">{{ board.providerDisplay(row.sysAiUsageProvider) }}</span>
            <span v-if="board.providerTag(row.sysAiUsageProvider)" class="ud-provider__tag">{{ board.providerTag(row.sysAiUsageProvider) }}</span>
          </span>
        </template>
        <template #col-endpoint="{ row }">
          <span class="ud-cell-endpoint">{{ board.endpointDisplay(row) }}</span>
        </template>
        <template #col-strength="{ row }">
          <ReTag v-if="row.sysAiUsageInferenceStrength && row.sysAiUsageInferenceStrength !== '默认'"
            type="info">{{ row.sysAiUsageInferenceStrength }}</ReTag>
          <span v-else class="ud-cell-muted">默认</span>
        </template>
        <template #col-ip="{ row }">
          <ReIpText v-if="row.sysAiUsageIp" :ip="row.sysAiUsageIp" :address="row.sysAiUsageLocation" />
          <span v-else class="ud-cell-muted">—</span>
        </template>
        <template #col-tokens="{ row }">
          <el-popover trigger="hover" placement="top" :show-arrow="true" :width="200">
            <template #reference>
              <div class="ud-cell-tokens" :class="{ 'is-estimated': row.sysAiUsageEstimatedTokens === 1 }">
                <span class="ud-tk-col">
                  <span class="ud-tk-inline">
                    <span class="ud-tk tk-in">
                      <svg class="ud-tk-ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5v8.2M4.6 7.3 8 10.8l3.4-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>{{ board.fmtToken(row.sysAiUsagePromptTokens) }}
                    </span>
                    <span class="ud-tk tk-out">
                      <svg class="ud-tk-ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13.5V5.3M4.6 8.7 8 5.2l3.4 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>{{ board.fmtToken(row.sysAiUsageCompletionTokens) }}
                    </span>
                  </span>
                  <span v-if="Number(row.sysAiUsageCachedTokens) > 0" class="ud-tk tk-cache-line" :title="'缓存读取 ' + board.formatNumber(row.sysAiUsageCachedTokens)">
                    <svg class="ud-tk-ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 5.5h10v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6ZM3 5.5 8 3l5 2.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>{{ board.fmtToken(row.sysAiUsageCachedTokens) }}
                  </span>
                  <div class="td-rate-body">
                    <span class="td-rate-bar"><i :style="{ width: board.cacheRatePct(row) + '%' }" /></span>
                    <span class="td-val">{{ board.cacheRateText(row) }}</span>
                  </div>
                </span>
              </div>
            </template>
            <div class="tk-detail">
              <div class="tk-detail-title"><i class="td-dot" />Token 明细</div>
              <div class="tk-detail-row"><span class="td-label">输入</span><span class="td-val tk-in">{{ board.formatNumber(row.sysAiUsagePromptTokens) }}</span></div>
              <div class="tk-detail-row"><span class="td-label">输出</span><span class="td-val tk-out">{{ board.formatNumber(row.sysAiUsageCompletionTokens) }}</span></div>
              <div class="tk-detail-row"><span class="td-label">缓存读取</span><span class="td-val tk-cache">{{ board.formatNumber(row.sysAiUsageCachedTokens) }}</span></div>
              <div class="tk-detail-divider"></div>
              <div class="tk-detail-row is-total"><span class="td-label">总计</span><span class="td-val">{{ board.formatNumber(row.sysAiUsageTotalTokens) }}</span></div>
              <div class="tk-detail-row is-rate">
                <span class="td-label">缓存率</span>
                <span class="td-rate-body">
                  <span class="td-rate-bar"><i :style="{ width: board.cacheRatePct(row) + '%' }" /></span>
                  <span class="td-val">{{ board.cacheRateText(row) }}</span>
                </span>
              </div>
              <div v-if="row.sysAiUsageEstimatedTokens === 1" class="tk-detail-note">Token 为估算值（Qoder 按积分计费，未上报真实 token）</div>
            </div>
          </el-popover>
        </template>
        <template #col-billing="{ row }">
          <ReTag :type="board.billingModeTag(row)" :title="board.billingModeTitle(row)">{{ board.billingModeLabel(row) }}</ReTag>
        </template>
        <template #col-cost="{ row }">
          <!-- 敏感数据：默认只给眼睛图标，由「用量明细」头部的显示费用开关统一控制 -->
          <span v-if="board.costVisible" class="ud-cell-cost">{{ board.money(row.sysAiUsageTotalCost) }}</span>
          <el-icon v-else class="ud-cost-eye" title="费用已隐藏，点击上方「显示费用」查看"><EyeOff24Regular /></el-icon>
        </template>
        <template #col-latency="{ row }">
          <el-popover trigger="hover" placement="top" :show-arrow="true" :width="220">
            <template #reference>
              <div class="ud-latency-inline">
                <!-- 色条自上而下由首字色渐变到总耗时色：一条记录的两个阶段（等首字 / 解码）在同一根条上连成一段 -->
                <span class="ud-latency-vbar" :style="{ background: board.latencyBarGradient(row) }"></span>
                <div class="ud-latency-lines">
                  <div class="ud-latency-line"><span class="ud-latency-k">首字</span><span class="ud-latency-v" :style="{ color: board.getFirstColor(row) }">{{ board.formatLatency(row.sysAiUsageFirstTokenLatency) }}</span></div>
                  <div class="ud-latency-line"><span class="ud-latency-k">总耗时</span><span class="ud-latency-v" :style="{ color: board.getTotalColor(row) }">{{ board.formatLatency(row.sysAiUsageTotalLatency) }}</span></div>
                  <div class="ud-latency-line"><span class="ud-latency-k">每秒</span><span class="ud-latency-v" :style="{ color: board.speedColor(row) }">{{ board.formatSpeed(row.sysAiUsageTokensPerSecond) }}</span></div>
                  <div class="ud-latency-line"><span class="ud-latency-k">前段等待</span><span class="ud-latency-v" :style="{ color: board.decodeWindowColor(row) }">{{ board.formatLatency(board.decodeWindowMs(row)) }}</span></div>
                </div>
              </div>
            </template>
            <div class="latency-pop">
              <div class="latency-pop-row">
                <span class="latency-pop-dot" :style="{ background: board.getFirstColor(row) }"></span>
                <span class="latency-pop-label">首字</span>
                <span class="latency-pop-value" :style="{ color: board.getFirstColor(row) }">{{ board.formatLatency(row.sysAiUsageFirstTokenLatency) }}</span>
              </div>
              <div class="latency-pop-row">
                <span class="latency-pop-dot" :style="{ background: board.getTotalColor(row) }"></span>
                <span class="latency-pop-label">总耗时</span>
                <span class="latency-pop-value" :style="{ color: board.getTotalColor(row) }">{{ board.formatLatency(row.sysAiUsageTotalLatency) }}</span>
              </div>
              <div class="latency-pop-row">
                <span class="latency-pop-dot" :style="{ background: board.speedColor(row) }"></span>
                <span class="latency-pop-label">每秒</span>
                <span class="latency-pop-value" :style="{ color: board.speedColor(row) }">{{ board.formatSpeed(row.sysAiUsageTokensPerSecond) }}</span>
              </div>
              <div class="latency-pop-row">
                <span class="latency-pop-dot" :style="{ background: board.decodeWindowColor(row) }"></span>
                <span class="latency-pop-label">前段等待</span>
                <span class="latency-pop-value" :style="{ color: board.decodeWindowColor(row) }">{{ board.formatLatency(board.decodeWindowMs(row)) }}</span>
              </div>
              <div class="latency-pop-divider"></div>
              <div class="latency-pop-row">
                <span class="latency-pop-dot" style="background: var(--el-color-success)"></span>
                <span class="latency-pop-label">输入 Token</span>
                <span class="latency-pop-value">{{ board.formatNumber(row.sysAiUsagePromptTokens) }}</span>
              </div>
              <div class="latency-pop-row">
                <span class="latency-pop-dot" style="background: var(--el-color-primary)"></span>
                <span class="latency-pop-label">输出 Token</span>
                <span class="latency-pop-value">{{ board.formatNumber(row.sysAiUsageCompletionTokens) }}</span>
              </div>
              <div class="latency-pop-row">
                <span class="latency-pop-dot" style="background: var(--el-text-color-primary)"></span>
                <span class="latency-pop-label">总 Token</span>
                <span class="latency-pop-value">{{ board.formatNumber(row.sysAiUsageTotalTokens) }}</span>
              </div>
              <div v-if="board.isSuspiciousSpeed(row)" class="latency-pop-note">{{ board.speedTitle(row) }}</div>
              <div class="latency-pop-hint">绿/橙/红=快/中/慢（耗时与速率）</div>
            </div>
          </el-popover>
        </template>
        <template #col-type="{ row }">
          <ReTag :type="board.typeTagType(row.sysAiUsageType)">{{ board.formatTypeLabel(row.sysAiUsageType) }}</ReTag>
        </template>
        <template #col-callType="{ row }">
          <ReTag :type="board.callModeTag(row)">{{ board.callModeLabel(row) }}</ReTag>
        </template>
        <template #col-status="{ row }">
          <ReTag :type="row.sysAiUsageStatus === 'failed' ? 'danger' : 'success'">
            {{ row.sysAiUsageStatus === 'failed' ? '失败' : '成功' }}
          </ReTag>
        </template>
      </ReTable>
    </div>
  </section>
</template>

<script setup lang="ts">
/**
 * 用量明细表（业务区块）。
 *
 * <p>props.board 由各变体 {@code reactive(useUsageBoard())} 注入 —— 复用了同一份
 * 业务逻辑（loader 分页 / 格式化 / 压缩开关），本组件不持有任何状态。</p>
 */
import ReTable from '@/components/ui/ReTable.vue';
import ReTag from '@/components/ui/ReTag.vue';
import ReIpText from '@repo/ui/re-ip-text';
import { Eye24Regular, EyeOff24Regular } from '@vicons/fluent';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { ReOption } from '@repo/ui/re-kit';
import ReButton from '@repo/ui/re-button';

const props = defineProps<{ board: any; compact?: boolean }>();

/**
 * 把「重载明细」入口交给 board。
 *
 * <p>明细由 ReTable 按 params 自己取数，切范围/改筛选都会触发重载；但「刷新」
 * 按钮不改 params，只能由页面显式调用这里注册的 reload —— 否则明细会停在旧数据上。</p>
 */
const tableRef = ref<any>(null);
onMounted(() => {
  props.board?.registerDetailReloader?.(() => tableRef.value?.reload?.());
});
onBeforeUnmount(() => {
  props.board?.registerDetailReloader?.(null);
});

/**
 * 表格高度口径。
 *
 * <p>普通版按内容定高（最多 560px）；紧凑版吃满父容器，让表体在块内滚动，
 * 而不是撑破卡片。</p>
 *
 * <p>⚠ 紧凑版不能带 {@code minHeight}（哪怕写成 0）：完整版 ReTable 的
 * {@code hasMinHeight} 只判 {@code !== undefined/null}，命中后直接
 * {@code fillActive = false}，表格退回「按内容撑开」——20 行 × 51px 全铺在
 * 块里，被外层 {@code overflow: hidden} 裁掉，连分页条都看不到。这也是
 * adapter 里特意写过的坑（见 components/ui/ReTable.vue 的 layoutTable 注释）。</p>
 */
const layoutTable = computed(() =>
  props.compact
    ? { fill: true }
    : { minHeight: 0, maxHeight: props.board.detailTotal > 0 ? 560 : 200 },
);

/**
 * 列显隐：15 列在 1280~1600 宽度下必然横滚，给用户一个「只留关心的几列」的出口。
 *
 * <p>状态只活在本组件（不写 localStorage）：明细表是排查用的临时视图，
 * 下次进来回到默认列组比记住上次的裁剪更可预期。</p>
 *
 * <p>14 列默认全展示：端点 / 强度 / 请求 IP / 调用类型等诊断字段与主表同层，
 * 无需进「列」弹层才能看见；用户仍可按需在弹层里收起任意列。</p>
 */
const hiddenProps = ref<string[]>([]);
const isColVisible = (prop: string) => !hiddenProps.value.includes(prop);
function setColVisible(prop: string, visible: boolean): void {
  if (visible) {
    hiddenProps.value = hiddenProps.value.filter((p) => p !== prop);
  } else if (!hiddenProps.value.includes(prop) && hiddenProps.value.length < props.board.detailColumns.length - 1) {
    hiddenProps.value = [...hiddenProps.value, prop];
  }
}

/**
 * 调度线程同步外部工具时写入的兜底归属（后端 {@code SysAiUsageService.ORPHAN_OWNER}）。
 *
 * <p>库里没有主键为 {@code admin} 的账号，这个值代表「机器级、没有登录态」的用量，
 * 例如 opencode / claude-code 的定时同步。管理员的查询范围是全部账号，明细里会同时
 * 出现本人、其它账号和这一批兜底行，必须分开显示，不能都当成账号名。</p>
 */
const ORPHAN_OWNER = 'admin';

/** 明细「账号」列展示文本。
 *  本人 → 用户名；兜底归属 → 「三方同步」；其它账号 → 原 userId（无用户表可查名）。 */
const userDisplay = (row: any): string => {
  const raw = row.sysAiUsageUserId;
  if (raw == null || raw === '') return '三方';
  const id = String(raw);
  const u = props.board.currentUser;
  if (u && String(u.id) === id) {
    return u.username || u.nickname || id;
  }
  if (id === ORPHAN_OWNER) return '三方同步';
  return id;
};

/** 账号标签配色：本人/兜底行都算正常归属，空值才是真正的无主数据。 */
const userTagType = (row: any): 'primary' | 'info' => {
  const raw = row.sysAiUsageUserId;
  if (raw == null || raw === '') return 'info';
  return 'primary';
};
const visibleColumns = computed(() =>
  (props.board.detailColumns || []).filter((c: any) => !hiddenProps.value.includes(c.prop)),
);
</script>

<style scoped>
/* ============================================================================
   明细表区块 —— 三个变体共用，样式收敛在 scoped 内，避免各变体重复
   ============================================================================ */
.usage-detail {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border-radius: var(--u-radius, 8px);
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  overflow: hidden;
}
.ud-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 20px 12px;
}
.ud-title-wrap { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.ud-title { margin: 0; font-size: 16px; font-weight: 600; letter-spacing: -0.01em; color: var(--el-text-color-primary); white-space: nowrap; }
.ud-hint { font-size: 12px; color: var(--el-text-color-placeholder); white-space: nowrap; }
.ud-actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; flex-wrap: wrap; row-gap: 6px; }
.ud-filter { width: 180px; }
/* 新增的多维筛选：分组/服务商下拉带搜索，状态只有两档取窄 */
.ud-filter--sel { width: 150px; }
.ud-filter--status { width: 110px; }
.ud-cost-toggle { margin-left: 8px; }
.ud-body { padding: 0 0 10px; min-width: 0; }
.ud-cols-btn { padding: 0 6px; }
.ud-cols { display: flex; flex-direction: column; gap: 2px; max-height: 320px; overflow-y: auto; }
.ud-cols :deep(.el-checkbox) { margin-right: 0; height: 26px; }

/* 紧凑模式：块高由父级给定（04 版面最低 280px），表头收紧、表体在块内滚动。
   同时把 ReTable 自带的卡片外壳收掉：外层 .usage-detail 已经是同一张卡片，
   再叠根容器 12px + 主体区 16px 的上下内边距（共 56px），表体只剩几十像素，
   分页条会被挤到卡片外面裁掉。 */
.usage-detail.is-compact { flex: 1 1 auto; min-height: 0; }
.usage-detail.is-compact .ud-head { padding: 4px 10px 2px; gap: 8px; }
.usage-detail.is-compact .ud-title { font-size: 12.5px; }
.usage-detail.is-compact .ud-hint { font-size: 10px; }
.usage-detail.is-compact .ud-filter { width: 132px; }
.usage-detail.is-compact .ud-filter--sel { width: 126px; }
.usage-detail.is-compact .ud-filter--status { width: 100px; }
.usage-detail.is-compact .ud-actions { gap: 6px; }
.usage-detail.is-compact .ud-cost-toggle { margin-left: 2px; font-size: 11px; }
.usage-detail.is-compact .ud-body {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  padding: 0 0 2px;
  /* 尺寸与内容脱钩：这一层是 ReTable 根节点的直接父级，写 contain: size 等于
     告诉它「高度由 flex 分配、与表格内容无关」。完整版 ReTable 的父链探测
     （detectParentHeight）按 contain 是否含 size 认出「固定容器」，直接走
     .re-table--fill 的 height: 100%，不再退回「量到最近滚动容器下沿」的像素补偿。
     不写的话补偿值从表格上沿量到整页内容下沿，比块内可用高度多出表头那几像素，
     分页条底边就会被 .usage-detail 的 overflow: hidden 裁掉一条。 */
  contain: layout size;
}
.usage-detail.is-compact .ud-body > * { flex: 1 1 auto; min-height: 0; }

/* 紧凑模式的表格：去外壳留白、去 120px 地板。
   地板是给「父级高度不确定」的页面兜底的；这里块高由 .usage-detail-wrap 的
   280px 下限保证，地板反而会跟分页条抢高度——宁可表体少一行，也不能让分页条消失。 */
.usage-detail.is-compact :deep(.re-table) {
  --rt-padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
}
.usage-detail.is-compact :deep(.re-table__main) { padding: 0; }
.usage-detail.is-compact :deep(.re-table__footer) { margin: 4px 0 0; }
.usage-detail.is-compact :deep(.re-table--fill > .re-table__main > .vxe-table),
.usage-detail.is-compact :deep(.re-table--fill > .re-table__main > .el-table) {
  min-height: 0;
}

/* 不再覆盖 vxe 的表格内部样式：固定列是独立渲染的三张表，任何只作用于其中一层的
   边框/内边距/圆角都会让表头与表体错开。外观交给 ReTable 的默认皮肤。 */

.ud-cell-time { font-variant-numeric: tabular-nums; }
.ud-cell-model { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.ud-model-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; max-width: 180px; }
.ud-model-sub { font-size: 11px; line-height: 14px; white-space: nowrap; font-weight: 600; font-variant-numeric: tabular-nums; }
.ud-model-sub.is-speed { cursor: default; }
.ud-cell-muted { color: var(--el-text-color-placeholder); }
.ud-cell-endpoint { font-size: 12px; font-variant-numeric: tabular-nums; }
.ud-cell-cost { font-variant-numeric: tabular-nums; }
.ud-cost-eye { color: var(--el-text-color-placeholder); }
.ud-cell-tokens { position: relative; display: inline-flex; align-items: center; justify-content: flex-end; cursor: default; }
.ud-cell-tokens.is-estimated { border-bottom: 1px dashed var(--el-color-warning); cursor: help; }
.ud-tk-col { display: inline-flex; flex-direction: column; align-items: flex-end; gap: 2px; }
.ud-tk-inline { display: inline-flex; align-items: center; gap: 10px; }
.ud-tk { display: inline-flex; align-items: center; gap: 3px; font-size: 12px; font-variant-numeric: tabular-nums; }
.ud-tk-ic { width: 13px; height: 13px; flex-shrink: 0; }
.ud-tk .tk-in { color: var(--el-color-success); }
.ud-tk .tk-out { color: var(--el-color-primary); }
.ud-tk .tk-cache { color: var(--el-color-info); }
.ud-tk .tk-cache-line { color: var(--el-color-info); }

.ud-latency-inline { display: inline-flex; align-items: stretch; gap: 8px; cursor: default; }
.ud-latency-vbar { width: 4px; min-height: 44px; border-radius: var(--el-radius-full, 9999px); flex-shrink: 0; }
.ud-latency-lines { display: flex; flex-direction: column; gap: 1px; line-height: 15px; }
.ud-latency-line { display: flex; align-items: baseline; gap: 6px; }
.ud-latency-k { font-size: 11px; line-height: 15px; color: var(--el-text-color-secondary); flex-shrink: 0; width: 48px; }
.ud-latency-v { font-size: 12px; line-height: 15px; font-weight: 500; white-space: nowrap; font-variant-numeric: tabular-nums; }

/* —— popover 内容（速率/Token/耗时共用外观） —— */
.speed-pop,
.tk-detail,
.latency-pop { font-size: 12px; }
.speed-pop-title { font-weight: 600; margin-bottom: 6px; }
.speed-pop-row,
.tk-detail-row,
.latency-pop-row { display: flex; align-items: center; gap: 8px; height: 22px; }
.speed-pop-row .sp-label,
.tk-detail-row .td-label,
.latency-pop-label { color: var(--el-text-color-secondary); font-size: 12px; flex-shrink: 0; }
.speed-pop-row .sp-val,
.tk-detail-row .td-val,
.latency-pop-value { margin-left: auto; font-size: 12px; font-weight: 500; font-variant-numeric: tabular-nums; white-space: nowrap; }
.speed-pop-divider,
.tk-detail-divider,
.latency-pop-divider { height: 1px; background: var(--el-border-color-lighter); margin: 4px 0; }
.speed-pop-note,
.latency-pop-note { margin-top: 6px; font-size: 11px; color: var(--el-color-warning); line-height: 1.5; }
.speed-pop-hint,
.latency-pop-hint { margin-top: 6px; font-size: 11px; color: var(--el-text-color-placeholder); }
.tk-detail-title { font-size: 12px; color: var(--el-text-color-secondary); margin-bottom: 6px; display: flex; align-items: center; }
.td-dot { width: 6px; height: 6px; margin-right: 6px; border-radius: 1px; background: var(--el-color-info); flex-shrink: 0; }
.tk-detail-row.is-total .td-label { color: var(--el-text-color-primary); font-weight: 600; }
.tk-detail-row.is-total .td-val { color: var(--el-text-color-primary); font-weight: 700; }
.tk-detail-row.is-rate .td-label { color: var(--el-text-color-secondary); }
.td-rate-body { display: flex; align-items: center; gap: 8px; }
.td-rate-bar { width: 72px; height: 8px; border-radius: 2px; overflow: hidden; flex-shrink: 0; background: repeating-linear-gradient(90deg, var(--el-fill-color) 0 2px, transparent 2px 4px); }
.td-rate-bar > i { display: block; height: 100%; border-radius: 2px; background: repeating-linear-gradient(90deg, var(--el-color-info) 0 2px, transparent 2px 4px); }
.tk-detail-note { margin-top: 6px; font-size: 11px; line-height: 1.4; color: var(--el-color-warning); }
.latency-pop-dot { width: 8px; height: 8px; border-radius: var(--el-radius-full, 9999px); flex-shrink: 0; }

/* token 明细分色（与明细表内联一致） */
.tk-in { color: var(--el-color-success); }
.tk-out { color: var(--el-color-primary); }
.tk-cache { color: var(--el-color-info); }
.tk-detail-row .td-val.tk-in { color: var(--el-color-success); font-weight: 500; }
.tk-detail-row .td-val.tk-out { color: var(--el-color-primary); font-weight: 500; }
.tk-detail-row .td-val.tk-cache { color: var(--el-color-info); font-weight: 500; }

/* 服务商列：色点 + 名称 + 平台 tag */
.ud-provider { display: inline-flex; align-items: center; gap: 6px; min-width: 0; max-width: 100%; }
.ud-provider__dot { width: 7px; height: 7px; border-radius: 2px; flex-shrink: 0; }
.ud-provider__name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ud-provider__tag {
  flex-shrink: 0;
  font-size: 10px;
  line-height: 1;
  padding: 2px 5px;
  border-radius: 4px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-secondary);
  border: 1px solid var(--el-border-color-lighter);
}
</style>
