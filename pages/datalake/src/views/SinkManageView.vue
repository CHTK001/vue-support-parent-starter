<script setup lang="ts">
/**
 * Sink 管理（`/datalake/sinks`）· 被动 / 主动 Sink 盘点。
 *
 * Sink 由宿主 SPI 装配，页面不改注册表，只做只读盘点：
 *  - 被动 Sink（存储 / 数据出口型）：把事件落库或落史，如 jdbc、history；
 *  - 主动 Sink（广播 / 访问型）：把事件广播给订阅客户端、写日志或做统计，如 realtime、log、statistic。
 * 列表使用 ReTable 的 view 布局（一行一个 Sink），过滤条件仍由页面顶部过滤栏维护。
 */
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { ElInput, ElOption, ElSelect } from "element-plus";
import { getConfig } from "@repo/config";
import ReButton from "@repo/ui/re-button";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import { createDatalakeApi, DatalakeError } from "../api/datalakeApi";
import { readPipelineSinks } from "../utils/pipelineForm";
import type { DatalakePipeline, DatalakeSink, DlService, DlSpiItem, DlSubscription } from "../types/datalake";

defineOptions({ name: "DatalakeSinkManage" });
const props = defineProps<{ apiBase?: string; embedded?: boolean }>();
const api = createDatalakeApi(props.apiBase ?? getConfig().http?.baseUrl ?? "");
const router = useRouter();

/** 已知 Sink 类型的说明（未收录的实现按分类给通用说明，不编造能力） */
const SINK_DESCRIPTIONS: Record<string, string> = {
  realtime: "实时广播：把管线事件广播给已登记的订阅客户端（SSE / Socket），是订阅注册表的数据来源。",
  log: "日志输出：把投递事件写入宿主日志，联调排查用。",
  statistic: "统计计数：累计每条管线的投递条数与吞吐，驾驶舱趋势与管线计数来自这里。",
  jdbc: "JDBC 写入：按编排参数把事件写入目标数据库表，入库后可供查询引擎读取。",
  history: "时间回溯：把管线事件（含 CDC 被动采集的变更）写入时间回溯存储，供差异台账、行版本与回滚预览查询。",
  http: "HTTP 推送：按编排参数把事件推送到远端 HTTP 端点。",
  kafka: "Kafka 投递：按编排参数把事件写入 Kafka 主题。",
  redis: "Redis 写入：按编排参数把事件写入 Redis。",
  elasticsearch: "Elasticsearch 写入：按编排参数把事件写入索引。",
};
/** 主动 Sink（广播 / 日志 / 统计 / 回调型）名单：其余已注册类型归为被动（存储 / 数据出口型） */
const ACTIVE_TYPES = new Set(["realtime", "log", "statistic", "webhook", "http-callback", "sse", "socket", "access", "metrics"]);

interface SinkUsage {
  pipelineId: string;
  detail: string;
  raw: Record<string, unknown>;
}
interface SinkCard {
  type: string;
  /** true = 被动（存储 / 数据出口型）；false = 主动（广播 / 日志 / 统计型） */
  passive: boolean;
  /** 后端原始标记：Sink 是否提供可查询的 EngineDataSource */
  hasDataSource: boolean;
  described: boolean;
  note: string;
  source: string;
  usages: SinkUsage[];
}

const registeredSinks = ref<DatalakeSink[]>([]);
const spiSinks = ref<DlSpiItem[]>([]);
const pipelines = ref<DatalakePipeline[]>([]);
const subscriptions = ref<DlSubscription[]>([]);
const services = ref<DlService[]>([]);

const loading = ref(false);
const bootstrapped = ref(false);
const loadError = ref("");
const notEnabled = ref(false);

type KindFilter = "all" | "passive" | "active";
const kindFilter = ref<KindFilter>("all");
const keyword = ref("");
const pipelineFilter = ref("");

function parseObj(text?: string): Record<string, unknown> {
  if (!text) return {};
  try {
    const value: unknown = JSON.parse(text);
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch { return {}; }
}

/** 每类 Sink 被哪些管线引用（读各管线 DSL 的 stages.default.sink） */
const usageMap = computed<Record<string, SinkUsage[]>>(() => {
  const map: Record<string, SinkUsage[]> = {};
  pipelines.value.forEach((pipeline) => {
    readPipelineSinks(parseObj(pipeline.dsl)).forEach((sink) => {
      if (!sink.type) return;
      const raw = { ...sink.config };
      delete raw.type;
      const detailKeys = Object.keys(raw).filter((key) => raw[key] !== "" && raw[key] !== null && raw[key] !== undefined);
      const detail = detailKeys.length
        ? detailKeys.slice(0, 3).map((key) => `${key}=${typeof raw[key] === "object" ? JSON.stringify(raw[key]) : String(raw[key])}`).join(" · ")
        : "默认参数";
      const list = map[sink.type] ?? [];
      if (!list.some((item) => item.pipelineId === pipeline.id)) list.push({ pipelineId: pipeline.id, detail, raw });
      map[sink.type] = list;
    });
  });
  return map;
});

/** 在 SPI 目录里找某注册类型的实现来源：SPI 名称是大写类名（如 JDBC / JDBCSINK），按大小写无关匹配 */
function spiSourceOf(type: string): string {
  const key = type.toLowerCase();
  return spiSinks.value.find((item) => {
    const name = item.name.toLowerCase();
    return name === key || name === `${key}sink`;
  })?.source ?? "";
}

/** 运行时已注册的 Sink 清单（以 /sinks 为准）；SPI 目录只用来补实现来源 */
const sinkCards = computed<SinkCard[]>(() => {
  return registeredSinks.value
    .map((sink) => {
      const key = sink.type.toLowerCase();
      const passive = !ACTIVE_TYPES.has(key);
      const described = sink.type in SINK_DESCRIPTIONS;
      return {
        type: sink.type,
        passive,
        hasDataSource: sink.hasDataSource === true,
        described,
        note: SINK_DESCRIPTIONS[key] ?? (passive
          ? "存储 / 数据出口型 Sink：把事件写入后可供查询或回溯；具体参数以编排配置为准。"
          : "广播 / 访问型 Sink：把事件广播或推给下游；具体行为以宿主 SPI 实现为准。"),
        source: spiSourceOf(sink.type) || sink.type,
        usages: (usageMap.value[sink.type] ?? []).slice(),
      };
    })
    .sort((a, b) => Number(a.passive) - Number(b.passive) || a.type.localeCompare(b.type));
});

/** SPI 目录里对不上任何已注册类型的实现名（只计数提示，不单独成行，避免大小写别名刷屏） */
const unmappedSpiNames = computed(() => {
  const registered = new Set(registeredSinks.value.map((item) => item.type.toLowerCase()));
  return spiSinks.value
    .map((item) => item.name)
    .filter((name) => {
      const key = name.toLowerCase();
      return !registered.has(key) && !registered.has(key.replace(/sink$/, ""));
    });
});

const passiveCards = computed(() => sinkCards.value.filter((card) => card.passive));
const activeCards = computed(() => sinkCards.value.filter((card) => !card.passive));

const visibleCards = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return sinkCards.value.filter((card) => {
    if (kindFilter.value === "passive" && !card.passive) return false;
    if (kindFilter.value === "active" && card.passive) return false;
    if (pipelineFilter.value && !card.usages.some((usage) => usage.pipelineId === pipelineFilter.value)) return false;
    if (kw) {
      const haystack = `${card.type} ${card.note} ${card.usages.map((usage) => `${usage.pipelineId} ${usage.detail}`).join(" ")}`.toLowerCase();
      if (!haystack.includes(kw)) return false;
    }
    return true;
  });
});
/** ReTable 的 data 约定是 Record 行，SinkCard 在 #view 插槽内按原类型读回 */
const sinkRows = computed<Array<Record<string, unknown>>>(() =>
  visibleCards.value.map((card) => ({ ...card } as Record<string, unknown>)),
);
function cardOf(row: Record<string, unknown>): SinkCard {
  return row as unknown as SinkCard;
}
const sinkColumns: ReTableColumn[] = [
  { prop: "type", label: "Sink" },
  { prop: "note", label: "说明" },
  { prop: "source", label: "来源" },
];

const pipelineOptions = computed(() => pipelines.value.map((item) => item.id));
const usedPipelineCount = computed(() => new Set(sinkCards.value.flatMap((card) => card.usages.map((usage) => usage.pipelineId))).size);
const activeSubscriberCount = computed(() => subscriptions.value.length);
/** 绑定了「引用了 Sink 的管线」的服务数（只读统计） */
const boundServiceCount = computed(() => {
  const usedPipelines = new Set(sinkCards.value.flatMap((card) => card.usages.map((usage) => usage.pipelineId)));
  return services.value.filter((svc) => usedPipelines.has(svc.pipelineId) || svc.runtime?.pipelineId && usedPipelines.has(svc.runtime.pipelineId)).length;
});

function subscribersOf(card: SinkCard): DlSubscription[] {
  return card.type.toLowerCase() === "realtime" ? subscriptions.value : [];
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function load(): Promise<void> {
  if (loading.value) return;
  loading.value = true;
  loadError.value = "";
  try {
    const results = await Promise.allSettled([
      api.listSinks(),
      api.getSpi("sink"),
      api.listPipelines(),
      api.listSubscriptions(),
      api.listServices(),
    ]);
    const [sinkRes, spiRes, pipeRes, subRes, svcRes] = results;
    const coreRejected = [sinkRes, pipeRes].find((item): item is PromiseRejectedResult => item.status === "rejected");
    if (coreRejected) {
      const reason = coreRejected.reason;
      if (reason instanceof DatalakeError && reason.status === 404) { notEnabled.value = true; return; }
      loadError.value = errorText(reason);
    }
    notEnabled.value = false;
    registeredSinks.value = sinkRes.status === "fulfilled" ? sinkRes.value : [];
    spiSinks.value = spiRes.status === "fulfilled" ? (spiRes.value.sinks ?? []) : [];
    pipelines.value = pipeRes.status === "fulfilled" ? pipeRes.value : [];
    subscriptions.value = subRes.status === "fulfilled" ? subRes.value : [];
    services.value = svcRes.status === "fulfilled" ? svcRes.value : [];
  } finally {
    loading.value = false;
    bootstrapped.value = true;
  }
}

function goServices(): void { void router.push("/datalake/services"); }
function goSubscriptions(): void { void router.push("/datalake/subscriptions"); }

onMounted(() => { void load(); });
</script>

<template>
  <div class="dl-sinks data-workspace data-console dl-page" :class="{ 'is-embedded': embedded }" :aria-busy="loading">
    <!-- 主视觉 -->
    <section class="dl-hero dl-enter">
      <div class="dl-hero__main">
        <span class="dl-eyebrow">
          <i class="dl-eyebrow__dot" :class="notEnabled ? 'is-idle' : 'is-live'" />
          Sinks · Passive Storage &amp; Active Access
        </span>
        <h2 class="dl-hero__title">Sink <em>管理</em></h2>
        <p class="dl-hero__sub">
          数据湖的投递出口分两类：被动 Sink 是存储 / 数据出口型，负责把事件落库或落史（如 jdbc、history）；主动 Sink 是广播 / 访问型，负责把事件广播给订阅客户端、写日志或做统计（如 realtime、log、statistic）。Sink 由宿主 SPI 装配，本页只读盘点注册与引用情况，增删改在「服务管理 → 服务配置 → 编排配置」完成。
        </p>
        <div class="dl-hero__meta">
          <span class="dl-pill dl-pill--brand"><i />已注册 {{ registeredSinks.length }} 个 Sink</span>
          <span class="dl-pill dl-pill--muted">被动 {{ passiveCards.length }} · 主动 {{ activeCards.length }}</span>
          <span v-if="!bootstrapped" class="dl-pill dl-pill--muted">读取中…</span>
        </div>
      </div>
      <div class="dl-hero__side">
        <div class="dl-hero__actions">
          <ReButton size="small" icon="Refresh" tip="重新读取 Sink 注册表与引用关系" show-text :loading="loading" @click="load">刷新</ReButton>
          <ReButton size="small" icon="SetUp" tip="到服务管理 → 服务配置的编排配置里新增 / 调整 Sink" show-text @click="goServices">去服务配置编排</ReButton>
        </div>
        <div class="dl-hero__metrics">
          <div class="dl-hero-stat">
            <span class="dl-hero-stat__label">被动 Sink</span>
            <span class="dl-hero-stat__value">{{ bootstrapped ? passiveCards.length : "—" }}</span>
            <span class="dl-hero-stat__hint">存储 / 数据出口型 · 落库落史</span>
          </div>
          <div class="dl-hero-stat">
            <span class="dl-hero-stat__label">主动 Sink</span>
            <span class="dl-hero-stat__value is-brand">{{ bootstrapped ? activeCards.length : "—" }}</span>
            <span class="dl-hero-stat__hint">广播 / 日志 / 统计型</span>
          </div>
          <div class="dl-hero-stat">
            <span class="dl-hero-stat__label">被引用管线</span>
            <span class="dl-hero-stat__value">{{ bootstrapped ? usedPipelineCount : "—" }}</span>
            <span class="dl-hero-stat__hint">关联服务 {{ boundServiceCount }} 个 · 订阅客户端 {{ activeSubscriberCount }} 个</span>
          </div>
        </div>
      </div>
    </section>

    <!-- 未启用 -->
    <section v-if="notEnabled" class="dl-empty dl-enter">
      <span class="dl-empty__icon" aria-hidden="true">!</span>
      <h3 class="dl-empty__title">数据中台未启用</h3>
      <p class="dl-empty__desc">宿主未装配数据湖 Sink 注册表接口（<code>/v2/datalake/sinks</code> 返回 404）。</p>
    </section>

    <template v-else>
      <!-- 过滤栏：搜索框吃满剩余宽度 -->
      <section class="dl-card dl-sinks-bar dl-enter" aria-label="Sink 筛选">
        <div class="dl-seg" role="group" aria-label="Sink 分类">
          <button type="button" class="dl-seg__item" :class="{ on: kindFilter === 'all' }" :aria-pressed="kindFilter === 'all'" @click="kindFilter = 'all'">全部 · {{ sinkCards.length }}</button>
          <button type="button" class="dl-seg__item" :class="{ on: kindFilter === 'passive' }" :aria-pressed="kindFilter === 'passive'" @click="kindFilter = 'passive'">被动 Sink · {{ passiveCards.length }}</button>
          <button type="button" class="dl-seg__item" :class="{ on: kindFilter === 'active' }" :aria-pressed="kindFilter === 'active'" @click="kindFilter = 'active'">主动 Sink · {{ activeCards.length }}</button>
        </div>
        <ElSelect v-model="pipelineFilter" class="dl-sinks-pipe" aria-label="按管线筛选 Sink">
          <ElOption label="全部管线" value="" />
          <ElOption v-for="item in pipelineOptions" :key="item" :label="item" :value="item" />
        </ElSelect>
        <ElInput v-model="keyword" class="dl-sinks-search" clearable placeholder="搜索 Sink 类型 / 说明 / 使用它的管线" aria-label="搜索 Sink" />
        <span class="dl-sinks-bar__count">显示 {{ visibleCards.length }} / {{ sinkCards.length }} 个 Sink</span>
      </section>

      <!-- 加载骨架 -->
      <section v-if="!bootstrapped" class="dl-sinks-skeleton" role="status" aria-busy="true" aria-label="Sink 清单加载中">
        <div v-for="n in 4" :key="n" class="dl-skel dl-sink-skel-row"></div>
      </section>

      <!-- 加载失败 -->
      <section v-else-if="loadError" class="dl-empty dl-sinks-empty">
        <span class="dl-empty__icon" aria-hidden="true">!</span>
        <h3 class="dl-empty__title">Sink 清单暂时不可用</h3>
        <p class="dl-empty__desc">{{ loadError }}</p>
        <ReButton size="small" type="primary" icon="Refresh" show-text @click="load">重试</ReButton>
      </section>

      <!-- 空态 -->
      <section v-else-if="!visibleCards.length" class="dl-empty dl-sinks-empty">
        <span class="dl-empty__icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h11l4 5-4 5H4z" /><path d="M9 12h11" /></svg>
        </span>
        <h3 class="dl-empty__title">{{ sinkCards.length ? "没有符合筛选条件的 Sink" : "宿主还没有注册任何 Sink" }}</h3>
        <p class="dl-empty__desc">{{ sinkCards.length ? "调整分类、管线或关键字后再看。" : "确认宿主已装配数据湖 Sink 实现（如 realtime / log / statistic / jdbc / history），或在服务配置的编排里新增 Sink。" }}</p>
      </section>

      <!-- Sink 清单：ReTable view 一行一个 -->
      <ReTable
        v-else
        class="dl-sinks-table dl-enter"
        layout="view"
        :data="sinkRows"
        :columns="sinkColumns"
        :pagination="false"
        :toolbar="false"
        :search="false"
        :layout-switch="false"
        row-key="type"
        table-id="datalake-sinks"
        :layout-table="{ fill: false, minHeight: 0 }"
        :layout-view="{ minHeight: 76, gap: 8, radius: 12, showIndex: true }"
        :config="{ selection: { enable: false } }"
      >
        <template #view="{ row }">
          <div class="dl-sink-row" :class="cardOf(row).passive ? 'is-passive' : 'is-active'" :data-sink="cardOf(row).type" :data-sink-kind="cardOf(row).passive ? 'passive' : 'active'">
            <div class="dl-sink-row__main">
              <div class="dl-sink-row__title">
                <span class="dl-sink__kind" :class="cardOf(row).passive ? 'is-passive' : 'is-active'">{{ cardOf(row).passive ? "被动 Sink" : "主动 Sink" }}</span>
                <strong class="dl-sink__type dl-mono">{{ cardOf(row).type }}</strong>
                <span class="dl-sink__tag is-ok">已注册</span>
                <span class="dl-sink__source" :title="`SPI 来源：${cardOf(row).source || '未知'}`">{{ cardOf(row).source.split(".").pop() || (cardOf(row).passive ? "DataSink" : "AccessSink") }}</span>
                <span class="dl-sink__flag" :class="{ 'is-on': cardOf(row).hasDataSource }">hasDataSource · {{ cardOf(row).hasDataSource ? "true" : "false" }}</span>
              </div>
              <p class="dl-sink-row__desc">{{ cardOf(row).note }}</p>
              <div class="dl-sink-row__meta">
                <div v-if="cardOf(row).usages.length" class="dl-sink__chips">
                  <span v-for="usage in cardOf(row).usages" :key="usage.pipelineId" class="dl-sink__usage" :title="usage.detail">
                    <b class="dl-mono">{{ usage.pipelineId }}</b>
                    <small>{{ usage.detail }}</small>
                  </span>
                </div>
                <span v-else class="dl-sink__none">还没有管线引用它，可在服务配置的编排里新增</span>
                <div v-if="!cardOf(row).passive && cardOf(row).type.toLowerCase() === 'realtime'" class="dl-sink__chips">
                  <span class="dl-sink__meta-label">订阅客户端</span>
                  <template v-if="subscribersOf(cardOf(row)).length">
                    <span v-for="sub in subscribersOf(cardOf(row))" :key="sub.subscriberId" class="dl-sink__sub" :class="{ 'is-off': !sub.enabled }">
                      <i />{{ sub.subscriberId }}<small>{{ sub.enabled ? "启用" : "已禁用" }}<template v-if="(sub.topics ?? []).length"> · {{ (sub.topics ?? []).join(",") }}</template></small>
                    </span>
                  </template>
                  <span v-else class="dl-sink__none">暂无订阅客户端，实时广播没有下游消费者</span>
                </div>
              </div>
            </div>
            <div class="dl-sink-row__ops">
              <ReButton v-if="!cardOf(row).passive && cardOf(row).type.toLowerCase() === 'realtime'" layout="square" size="small" icon="Bell" tip="查看订阅客户端注册表" aria-label="查看订阅客户端注册表" @click="goSubscriptions" />
              <ReButton v-if="cardOf(row).usages.length" layout="square" size="small" icon="Setting" tip="到服务管理（编排入口已并入服务配置）" aria-label="到服务管理" @click="goServices" />
              <ReButton v-else layout="square" size="small" icon="Plus" tip="到服务配置的编排配置里给管线新增 Sink" aria-label="去新增 Sink" @click="goServices" />
            </div>
          </div>
        </template>
      </ReTable>

      <!-- 主动 Sink 下游：订阅客户端 -->
      <section v-if="bootstrapped && !loadError" class="dl-card dl-sinks-subs dl-enter" aria-label="订阅客户端">
        <header class="dl-sink__head dl-sinks-subs__head">
          <span class="dl-sink__kind is-active">主动 Sink 下游</span>
          <strong class="dl-sinks-subs__title">订阅客户端 <small>{{ subscriptions.length }} 个</small></strong>
          <span class="dl-card__spacer" />
          <span class="dl-sink__none">realtime Sink 把事件广播给这些客户端；订阅注册表只读，启用 / 禁用与区间重放在订阅注册表页操作。</span>
          <ReButton size="small" icon="Bell" tip="打开订阅注册表" show-text @click="goSubscriptions">管理订阅</ReButton>
        </header>
        <div v-if="!subscriptions.length" class="dl-sinks-subs__empty">
          <span class="dl-sink__none">还没有客户端向数据湖登记订阅；客户端接入后会自动出现在这里。</span>
        </div>
        <div v-else class="dl-sinks-subs__list">
          <div v-for="sub in subscriptions" :key="sub.subscriberId" class="dl-sinks-subs__item">
            <i :class="{ 'is-off': !sub.enabled }" />
            <b class="dl-mono">{{ sub.subscriberId }}</b>
            <span class="dl-sink__tag" :class="sub.enabled ? 'is-ok' : 'is-off'">{{ sub.enabled ? "启用" : "已禁用" }}</span>
            <span class="dl-sinks-subs__topics">{{ (sub.topics ?? []).length ? (sub.topics ?? []).join(" · ") : "全部主题" }}</span>
            <span class="dl-card__spacer" />
            <span class="dl-sinks-subs__offset">位点 {{ sub.offset ?? 0 }}</span>
          </div>
        </div>
      </section>

      <p class="dl-sinks-note">
        Sink 注册表来自 <code>GET /v2/datalake/sinks</code>；分类按 Sink 语义（存储 / 数据出口型 = 被动，广播 / 日志 / 统计型 = 主动），<code>hasDataSource</code> 为后端原始标记、原样展示不参与归类。引用关系来自各管线 DSL 的 <code>stages.default.sink</code>，订阅客户端来自 <code>GET /v2/datalake/subscriptions</code>。<template v-if="unmappedSpiNames.length">SPI 目录另有 {{ unmappedSpiNames.length }} 个未映射到运行时注册表的实现名（{{ unmappedSpiNames.join("、") }}），未单独成行。</template>
      </p>
    </template>
  </div>
</template>

<style src="../styles/console.css"></style>
<style scoped>
.dl-sinks { height: 100%; min-height: 0; overflow: auto; }

/* 过滤栏：搜索框吃满剩余宽度 */
.dl-sinks-bar { display: flex; align-items: center; gap: var(--dl-space-2) var(--dl-space-3); flex-wrap: wrap; width: 100%; min-width: 0; padding: var(--dl-space-3) var(--dl-space-4); }
.dl-sinks-pipe { flex: 0 0 190px; width: 190px; }
.dl-sinks-search { flex: 1 1 260px; min-width: 220px; }
.dl-sinks-bar__count { font-size: 11.5px; color: var(--text-tertiary); font-variant-numeric: tabular-nums; white-space: nowrap; }

/* ReTable view 一行一个 Sink */
.dl-sinks-table { background: transparent; padding: 0; overflow: visible; }
.dl-sinks-table :deep(.re-table__main) { padding: 0; }
.dl-sinks-table :deep(.re-table__view-list) { gap: 8px; padding-right: 0; }
.dl-sinks-table :deep(.re-table__view-item) { padding: 10px 14px; }
.dl-sink-row { display: flex; align-items: center; gap: 12px 16px; width: 100%; min-width: 0; }
.dl-sink-row__main { display: flex; flex-direction: column; gap: var(--dl-space-1); flex: 1 1 auto; min-width: 0; }
.dl-sink-row__title { display: flex; align-items: center; gap: var(--dl-space-2); flex-wrap: wrap; min-width: 0; }
.dl-sink-row__desc { margin: 0; font-size: 12px; line-height: 1.55; color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-sink-row__meta { display: flex; align-items: center; gap: var(--dl-space-1) var(--dl-space-3); flex-wrap: wrap; min-width: 0; }
.dl-sink-row__ops { display: flex; align-items: center; gap: var(--dl-space-sm); flex: 0 0 auto; margin-left: auto; }

.dl-sink__kind { display: inline-flex; align-items: center; height: 22px; padding: 0 9px; border-radius: 999px; font-size: 11px; font-weight: 650; white-space: nowrap; border: 1px solid var(--brand-300); background: var(--brand-50); color: var(--brand-600); }
.dl-sink__kind.is-active { border-color: var(--status-warning); background: var(--bg-container); color: var(--status-warning); }
.dl-sink__type { font-size: 14px; font-weight: 700; color: var(--text-primary); letter-spacing: -0.01em; }
.dl-sink__tag { display: inline-flex; align-items: center; height: 20px; padding: 0 7px; border-radius: 6px; font-size: 10.5px; font-weight: 650; white-space: nowrap; border: 1px solid var(--border-subtle); background: var(--bg-fill); color: var(--text-tertiary); }
.dl-sink__tag.is-ok { border-color: var(--pulse-online); color: var(--pulse-online); background: var(--bg-container); }
.dl-sink__tag.is-off { border-style: dashed; color: var(--text-tertiary); }
.dl-sink__source { font-family: var(--font-family-mono); font-size: 10.5px; color: var(--text-tertiary); max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-sink__flag { display: inline-flex; align-items: center; align-self: center; height: 20px; padding: 0 7px; border-radius: 6px; border: 1px dashed var(--border-default); background: var(--bg-container); color: var(--text-tertiary); font-family: var(--font-family-mono); font-size: 10px; }
.dl-sink__flag.is-on { border-style: solid; border-color: var(--pulse-online); color: var(--pulse-online); }
.dl-sink__meta-label { font-size: 10.5px; font-weight: 650; letter-spacing: 0.06em; color: var(--text-tertiary); white-space: nowrap; }
.dl-sink__chips { display: flex; align-items: center; flex-wrap: wrap; gap: var(--dl-space-1); min-width: 0; }
.dl-sink__usage { display: inline-flex; align-items: center; gap: var(--dl-space-sm); max-width: 100%; min-width: 0; height: 22px; padding: 0 var(--dl-space-2); border-radius: 7px; border: 1px solid var(--brand-300); background: var(--brand-50); color: var(--brand-600); font-size: 10.5px; }
.dl-sink__usage b { font-weight: 700; white-space: nowrap; }
.dl-sink__usage small { font-size: 10px; color: var(--text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.dl-sink__sub { display: inline-flex; align-items: center; gap: var(--dl-space-sm); height: 22px; max-width: 100%; padding: 0 var(--dl-space-2); border-radius: 999px; border: 1px solid var(--border-default); background: var(--bg-container); color: var(--text-secondary); font-family: var(--font-family-mono); font-size: 10.5px; font-weight: 600; }
.dl-sink__sub i { width: 6px; height: 6px; border-radius: 50%; background: var(--pulse-online); flex: 0 0 auto; }
.dl-sink__sub.is-off { border-style: dashed; color: var(--text-tertiary); }
.dl-sink__sub.is-off i { background: var(--text-tertiary); }
.dl-sink__sub small { font-family: var(--font-family-base); font-weight: 500; color: var(--text-tertiary); font-size: 10px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dl-sink__none { font-size: 11px; color: var(--text-tertiary); line-height: 1.5; }
.dl-sink__head { display: flex; align-items: center; gap: var(--dl-space-2); flex-wrap: wrap; min-width: 0; }

/* 骨架与空态 */
.dl-sinks-skeleton { display: flex; flex-direction: column; gap: var(--dl-space-2); }
.dl-sink-skel-row { height: 76px; border-radius: var(--radius-xl); }
.dl-sinks-empty { border: 1px dashed var(--border-default); }

/* 主动 Sink 下游 */
.dl-sinks-subs { display: flex; flex-direction: column; overflow: hidden; }
.dl-sinks-subs__head { padding: var(--dl-space-3) var(--dl-space-4); border-bottom: 1px solid var(--border-subtle); }
.dl-sinks-subs__title { font-size: 13.5px; font-weight: 700; color: var(--text-primary); }
.dl-sinks-subs__title small { font-size: 11px; font-weight: 600; color: var(--text-tertiary); margin-left: 4px; }
.dl-sinks-subs__head .dl-sink__none { flex: 1 1 220px; text-align: right; }
.dl-sinks-subs__empty { padding: var(--dl-space-4); }
.dl-sinks-subs__list { display: flex; flex-direction: column; }
.dl-sinks-subs__item { display: flex; align-items: center; gap: var(--dl-space-2); flex-wrap: wrap; padding: var(--dl-space-2) var(--dl-space-4); font-size: 12px; color: var(--text-secondary); border-top: 1px solid var(--border-subtle); }
.dl-sinks-subs__item:first-child { border-top: none; }
.dl-sinks-subs__item > i { width: 7px; height: 7px; border-radius: 50%; background: var(--pulse-online); flex: 0 0 auto; }
.dl-sinks-subs__item > i.is-off { background: var(--text-tertiary); }
.dl-sinks-subs__item b { font-size: 12px; font-weight: 700; color: var(--text-primary); }
.dl-sinks-subs__topics { font-size: 11.5px; color: var(--text-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 320px; }
.dl-sinks-subs__offset { font-size: 11.5px; color: var(--text-tertiary); font-variant-numeric: tabular-nums; }

.dl-sinks-note { margin: 0; font-size: 11.5px; line-height: 1.65; color: var(--text-tertiary); padding: 0 2px; }
.dl-sinks-note code { font-family: var(--font-family-mono); color: var(--text-secondary); }

@media (max-width: 900px) {
  .dl-sinks-pipe { flex: 0 0 100%; width: 100%; }
  .dl-sinks-subs__head .dl-sink__none { text-align: left; }
}
@media (prefers-reduced-motion: reduce) {
  .dl-sinks-table :deep(.re-table__view-item) { transition: none; }
}
</style>
