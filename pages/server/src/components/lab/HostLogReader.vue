<script setup lang="ts">
/** 主机日志阅读器：事件导航、原始记录核对与登录上下文。 */
import { computed, ref } from "vue";
import HostRecordWorkspace from "../HostRecordWorkspace.vue";
import type { HostRecord } from "../HostRecordWorkspace.types";
import ReButtonGroup from "@repo/ui/re-button-group";
interface LoginRecord {
  time: string;
  user: string;
  ip: string;
  method: string;
  result: string;
  raw: string;
}
const props = defineProps<{
  hostName: string;
  title: string;
  os: string;
  windows: boolean;
  login: boolean;
  rows: string[];
  output: string;
  loginRows: LoginRecord[];
  keyword: string;
  count: number;
  loading: boolean;
  error: string;
  command: string;
  costMs: number | null;
  copied: boolean;
}>();
const emit = defineEmits<{
  keyword: [value: string];
  count: [value: number];
  refresh: [];
  copy: [];
}>();
const level = ref("all"),
  rawMode = ref(false);
type LogEvent = {
  index: number;
  title: string;
  time: string;
  source: string;
  eventId: string;
  category: string;
  tone: "ok" | "bad" | "warn" | "mute";
  raw: string;
  user?: string;
  ip?: string;
  method?: string;
  result?: string;
};
function textField(raw: string, label: string): string {
  return (
    raw
      .match(
        new RegExp(`(?:^|\\n)\\s*(?:${label})\\s*[:：]\\s*([^\\n]+)`, "i"),
      )?.[1]
      ?.trim() || ""
  );
}
function tone(raw: string): LogEvent["tone"] {
  if (
    /\b(error|failed|failure|fatal|panic|denied|refused|critical)\b|错误|失败|严重/i.test(
      raw,
    )
  )
    return "bad";
  if (/\b(warn|warning)\b|警告/i.test(raw)) return "warn";
  if (/\b(accepted|success|successful)\b|成功/i.test(raw)) return "ok";
  return "mute";
}
const events = computed<LogEvent[]>(() => {
  if (props.login && props.loginRows.length)
    return props.loginRows.map((r, index) => ({
      ...r,
      index,
      title: r.user,
      category: r.result,
      tone:
        r.result === "失败"
          ? "bad"
          : /成功|在线/.test(r.result)
            ? "ok"
            : "mute",
      source: r.method,
      eventId: "",
      raw: r.raw,
    }));
  const blocks =
    props.windows && /Event\[\d+\]:?/.test(props.output)
      ? props.output
          .replace(/\r\n?/g, "\n")
          .split(/(?=Event\[\d+\]:?)/)
          .filter((s) => s.trim())
      : props.rows;
  return blocks.map((raw, index) => {
    const eventId = textField(raw, "Event ID|事件 ID|事件ID");
    const source =
      textField(raw, "Source|来源|提供程序") ||
      raw.match(/\b([\w.@/-]+?)(?:\[\d+\])?:\s/)?.[1] ||
      "";
    const time =
      textField(raw, "Date and Time|Date|日期|时间") ||
      raw.match(
        /^(?:\w{3}\s+\d{1,2}\s+[\d:]+|\d{4}-\d{2}-\d{2}[T ][\d:.+-]+)/,
      )?.[0] ||
      "";
    const rawLevel = textField(raw, "Level|级别");
    const category = rawLevel
      ? rawLevel.includes("\uFFFD")
        ? "级别未识别"
        : rawLevel.replace(/\u0000/g, "")
      : tone(raw) === "bad"
        ? "错误关键字"
        : tone(raw) === "warn"
          ? "警告关键字"
          : tone(raw) === "ok"
            ? "成功关键字"
            : "普通记录";
    const description = raw
      .match(/(?:Description|描述)\s*[:：]\s*([\s\S]*)/i)?.[1]
      ?.trim();
    const title = description?.split("\n")[0] || source || raw;
    return {
      index,
      title: title.includes("\uFFFD")
        ? [source || "事件记录", eventId && `ID ${eventId}`, "正文编码异常"]
            .filter(Boolean)
            .join(" · ")
        : title,
      time,
      source,
      eventId,
      category,
      tone: tone(rawLevel || raw),
      raw,
    };
  });
});
const levels = computed(() => [
  { value: "all", label: "全部", count: events.value.length, icon: "Tickets" },
  {
    value: "bad",
    label: props.login ? "失败" : "错误 / 失败",
    count: events.value.filter((e) => e.tone === "bad").length,
    icon: "CircleClose",
    tone: "bad" as const,
  },
  {
    value: "warn",
    label: "警告",
    count: events.value.filter((e) => e.tone === "warn").length,
    icon: "Warning",
    tone: "warn" as const,
  },
  {
    value: "ok",
    label: props.login ? "成功 / 在线" : "成功",
    count: events.value.filter((e) => e.tone === "ok").length,
    icon: "CircleCheck",
    tone: "ok" as const,
  },
]);
const filtered = computed(() =>
  events.value.filter(
    (e) =>
      (level.value === "all" || e.tone === level.value) &&
      `${e.title} ${e.raw} ${e.time}`
        .toLowerCase()
        .includes(props.keyword.trim().toLowerCase()),
  ),
);
const records = computed<HostRecord[]>(() =>
  filtered.value.map((e) => ({
    key: String(e.index),
    title: e.title,
    subtitle: e.time || e.source,
    tone: e.tone,
    status: e.category,
    icon: props.login
      ? "User"
      : e.tone === "bad"
        ? "CircleClose"
        : e.tone === "warn"
          ? "Warning"
          : "Document",
    raw: e,
  })),
);
</script>
<template>
  <div class="log-reader">
    <div class="log-context">
      <span class="log-context__icon"
        ><ReIcon :name="login ? 'Unlock' : 'Tickets'" :size="23"
      /></span>
      <div>
        <strong
          >{{ hostName || "目标主机" }}<span>{{ title }}</span></strong
        ><small
          >{{
            windows
              ? login
                ? "Security 事件通道"
                : "System 事件通道"
              : login
                ? "认证记录与登录会话"
                : "系统运行记录"
          }}
          · {{ os }} · 只读</small
        >
      </div>
      <div class="log-context__count">
        <b>{{ events.length }}</b
        ><span>{{
          login && loginRows.length ? "次登录" : windows ? "个事件" : "条记录"
        }}</span>
      </div>
      <div class="log-context__cost">
        <b>{{ costMs == null ? "—" : costMs }}</b
        ><span>读取耗时 ms</span>
      </div>
    </div>
    <div class="log-toolbar">
      <ReButtonGroup
        v-model="level"
        :options="levels"
        aria-label="日志分类"
      />
      <label class="log-search"
        ><ReIcon name="Search" :size="15" /><input
          type="search"
          :value="keyword"
          :placeholder="
            login ? '查找用户 / IP / 结果' : '查找事件 / 来源 / 原文'
          "
          aria-label="查找日志"
          @input="
            emit('keyword', ($event.target as HTMLInputElement).value)
          " /></label
      ><select
        class="log-limit"
        :value="count"
        aria-label="读取行数"
        @change="
          emit('count', Number(($event.target as HTMLSelectElement).value))
        "
      >
        <option v-for="n in [200, 300, 500, 1000]" :key="n" :value="n">
          {{ n }} {{ windows ? "事件" : "行" }}
        </option></select
      ><ReButton
        layout="square"
        :icon="rawMode ? 'Tickets' : 'Document'"
        :show-text="false"
        :tip="rawMode ? '事件阅读' : '完整原始输出'"
        :aria-label="rawMode ? '事件阅读' : '完整原始输出'"
        @click="rawMode = !rawMode"
      /><ReButton
        layout="square"
        icon="CopyDocument"
        :show-text="false"
        :tip="copied ? '已复制' : '复制完整原始输出'"
        aria-label="复制完整原始输出"
        :disabled="!output"
        @click="emit('copy')"
      /><ReButton
        layout="square"
        icon="RefreshRight"
        :show-text="false"
        tip="重新从主机读取"
        aria-label="重新从主机读取"
        :loading="loading"
        @click="emit('refresh')"
      />
    </div>
    <div v-if="error" class="log-alert" role="status">
      <ReIcon name="WarningFilled" :size="18" /><span>{{ error }}</span
      ><button type="button" :disabled="loading" @click="emit('refresh')">
        重新读取
      </button>
    </div>
    <div
      v-if="output.includes('\uFFFD')"
      class="log-encoding-note"
      role="status"
    >
      <ReIcon
        name="InfoFilled"
        :size="14"
      />主机返回的部分文本存在编码异常，已按来源和事件 ID
      定位；原始记录保留返回内容。
    </div>
    <div v-if="loading && !output" class="log-empty">
      <ReIcon name="Loading" :size="28" /><strong
        >正在读取 {{ hostName || "目标主机" }} 的日志</strong
      ><span>主机返回后展示原始记录</span>
    </div>
    <div v-else-if="!output" class="log-empty">
      <ReIcon
        :name="error ? 'Warning' : 'DocumentChecked'"
        :size="30"
      /><strong>{{ error ? "暂未获得可读记录" : "当前没有日志记录" }}</strong
      ><span>{{
        error ? "请核对主机连接与日志读取权限" : "可调整读取条数后重试"
      }}</span>
    </div>
    <pre v-else-if="rawMode" class="log-full-raw" tabindex="0">{{
      output
    }}</pre>
    <HostRecordWorkspace
      v-else
      class="log-records"
      :records="records"
      :label="login && loginRows.length ? '登录记录' : '事件清单'"
      empty-text="没有匹配的日志，调整分类或关键字后重试"
    >
      <template #rail-item="{ row, picked }"
        ><span
          class="log-event"
          :class="[`is-${row.tone}`, { 'is-picked': picked }]"
          ><span class="log-event__marker"
            ><i></i><small>{{ row.index + 1 }}</small></span
          ><span class="log-event__text"
            ><span
              ><time>{{ row.time || "时间未解析" }}</time
              ><b>{{ row.category }}</b></span
            ><strong>{{ row.title }}</strong
            ><small>{{
              row.ip ||
              row.source ||
              (row.eventId ? `事件 ${row.eventId}` : "原始日志")
            }}</small></span
          ></span
        ></template
      >
      <template #detail-head="{ row }"
        ><div class="log-record-head">
          <span class="log-record-head__icon" :class="`is-${row.tone}`"
            ><ReIcon :name="login ? 'User' : 'Document'" :size="23"
          /></span>
          <div>
            <small
              >{{ login && loginRows.length ? "登录上下文" : "事件记录" }} ·
              {{ row.index + 1 }}</small
            >
            <h3>{{ row.source || row.user || title }}</h3>
            <span>{{ row.time || "原始记录未解析出时间" }}</span>
          </div>
          <b :class="`is-${row.tone}`">{{ row.category }}</b>
        </div></template
      >
      <template #default="{ row }"
        ><dl class="log-facts">
          <template v-if="login && loginRows.length"
            ><div>
              <dt>登录用户</dt>
              <dd>{{ row.user }}</dd>
            </div>
            <div>
              <dt>来源地址</dt>
              <dd class="log-mono">{{ row.ip }}</dd>
            </div>
            <div>
              <dt>认证 / 会话方式</dt>
              <dd>{{ row.method }}</dd>
            </div>
            <div>
              <dt>结果</dt>
              <dd :class="`is-${row.tone}`">{{ row.result }}</dd>
            </div></template
          ><template v-else
            ><div>
              <dt>事件来源</dt>
              <dd>{{ row.source || "未解析" }}</dd>
            </div>
            <div>
              <dt>事件 ID</dt>
              <dd class="log-mono">{{ row.eventId || "未提供" }}</dd>
            </div>
            <div>
              <dt>时间</dt>
              <dd class="log-mono">{{ row.time || "未解析" }}</dd>
            </div>
            <div>
              <dt>级别 / 文本分类</dt>
              <dd :class="`is-${row.tone}`">{{ row.category }}</dd>
            </div></template
          >
        </dl>
        <div class="log-raw-label">
          <ReIcon name="Document" :size="15" />原始记录<span
            >完整保留事件内容</span
          >
        </div>
        <pre class="log-record-raw" tabindex="0">{{ row.raw }}</pre>
      </template>
      <template #actions="{ row }"
        ><span class="log-record-note"
          ><ReIcon name="InfoFilled" :size="13" />{{
            row.eventId
              ? "事件级别以主机返回内容为准"
              : "文本分类按关键字辅助阅读，以原文为准"
          }}</span
        ></template
      >
    </HostRecordWorkspace>
    <div class="log-foot">
      <ReIcon name="Monitor" :size="13" /><span
        >{{ filtered.length }} / {{ events.length }} 条记录</span
      >
      <details>
        <summary>查看本次读取命令</summary>
        <code>{{ command || "—" }}</code>
      </details>
      <span>{{ rows.length }} 行原始输出</span>
    </div>
  </div>
</template>
<style scoped>
.log-reader {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  gap: var(--space-3);
  padding: var(--space-4);
  box-sizing: border-box;
  color: var(--text-primary);
  background: var(--bg-container);
  container-type: inline-size;
}
.log-context {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  flex: none;
  padding: var(--space-4);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-lg);
  background: linear-gradient(
    110deg,
    var(--brand-100),
    var(--brand-50) 35%,
    var(--bg-container) 70%
  );
}
.log-context__icon {
  display: grid;
  place-items: center;
  width: 44px;
  height: 48px;
  border-radius: var(--radius-md);
  background: var(--bg-container);
  color: var(--brand-600);
  border: 1px solid var(--brand-100);
  box-shadow: var(--shadow-sm);
}
.log-context > div:nth-child(2) {
  flex: 1;
  min-width: 0;
}
.log-context strong {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--font-size-title);
  font-weight: 600;
  overflow-wrap: anywhere;
}
.log-context strong > span {
  font-size: var(--font-size-small);
  font-weight: 400;
  color: var(--text-secondary);
}
.log-context small {
  display: block;
  margin-top: var(--space-2);
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}
.log-context__count,
.log-context__cost {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding-left: var(--space-5);
  border-left: 1px solid var(--border-default);
}
.log-context__count b,
.log-context__cost b {
  font-size: var(--font-size-heading);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.log-context__count span,
.log-context__cost span {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}
.log-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  flex: none;
  gap: var(--space-2);
}
.log-search {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex: 1;
  min-width: 150px;
  margin-left: auto;
  padding: 0 var(--space-2);
  min-height: var(--control-height-md);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  color: var(--text-tertiary);
}
.log-search input {
  width: 100%;
  min-width: 0;
  outline: 0;
  border: 0;
  background: transparent;
  color: var(--text-primary);
  font: inherit;
  font-size: var(--font-size-small);
}
.log-search:focus-within {
  border-color: var(--brand-300);
  box-shadow: var(--focus-ring);
}
.log-limit {
  min-height: var(--control-height-md);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  background: var(--bg-container);
  color: var(--text-secondary);
  font: inherit;
  font-size: var(--font-size-caption);
}
.log-toolbar :deep(.rs-btn) {
  margin: 0;
}
.log-alert {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  flex: none;
  padding: var(--space-3);
  border: 1px solid var(--sev-p2-border);
  border-radius: var(--radius-md);
  background: var(--sev-p2-bg);
  color: var(--sev-p2-text);
  font-size: var(--font-size-small);
  line-height: 1.8;
}
.log-alert > span {
  flex: 1;
}
.log-alert button {
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.log-empty {
  display: flex;
  flex: 1;
  min-height: 220px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-3);
  border: 1px dashed var(--border-default);
  border-radius: var(--radius-lg);
  background: var(--bg-elevated);
  color: var(--text-tertiary);
  font-size: var(--font-size-small);
}
.log-empty strong {
  font-weight: 500;
  color: var(--text-secondary);
}
.log-records :deep(.pk-rail) {
  width: clamp(280px, 43%, 480px);
}
.log-records :deep(.pk-rail__item) {
  padding: 0;
}
.log-event {
  display: flex;
  align-items: stretch;
  gap: var(--space-2);
  width: 100%;
  padding: var(--space-3);
  box-sizing: border-box;
  border-radius: inherit;
}
.log-event.is-bad {
  background: linear-gradient(
    100deg,
    var(--status-error-bg),
    var(--bg-container) 38%
  );
}
.log-event.is-warn {
  background: linear-gradient(
    100deg,
    var(--sev-p2-bg),
    var(--bg-container) 38%
  );
}
.log-event.is-picked {
  background: var(--brand-50);
}
.log-event__marker {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
  width: 20px;
  flex: none;
  border-right: 1px solid var(--border-subtle);
  padding-right: var(--space-2);
}
.log-event__marker i {
  width: 6px;
  height: 6px;
  margin-top: 5px;
  border-radius: var(--el-radius-full);
  background: currentColor;
}
.log-event__marker small {
  color: var(--text-tertiary);
  font-size: 9px;
  font-variant-numeric: tabular-nums;
}
.log-event__text {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  flex: 1;
  min-width: 0;
}
.log-event__text > span {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: 10px;
}
.log-event time {
  flex: 1;
  font-family: var(--font-family-mono);
  color: var(--text-tertiary);
}
.log-event__text b {
  font-weight: 400;
  font-size: 10px;
}
.log-event__text > strong {
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  font-size: var(--font-size-small);
  line-height: 1.7;
  color: var(--text-primary);
  font-weight: 500;
  overflow-wrap: anywhere;
}
.log-event__text > small {
  color: var(--text-tertiary);
  font-size: 10px;
  overflow-wrap: anywhere;
}
.is-bad {
  color: var(--status-error-text);
}
.is-warn {
  color: var(--sev-p2-text);
}
.is-ok {
  color: var(--sev-p3-text);
}
.is-mute {
  color: var(--text-tertiary);
}
.log-record-head {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}
.log-record-head__icon {
  display: grid;
  place-items: center;
  width: 42px;
  height: 46px;
  flex: none;
  background: var(--bg-container);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
}
.log-record-head > div {
  flex: 1;
  min-width: 0;
}
.log-record-head small,
.log-record-head > div > span {
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
}
.log-record-head h3 {
  margin: var(--space-1) 0;
  font-size: var(--font-size-title);
  font-weight: 600;
  overflow-wrap: anywhere;
}
.log-record-head > b {
  font-size: var(--font-size-caption);
  font-weight: 500;
}
.log-facts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
  margin: 0 0 var(--space-4);
}
.log-facts > div {
  padding-bottom: var(--space-2);
  border-bottom: 1px solid var(--border-subtle);
  min-width: 0;
}
.log-facts dt {
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
  margin-bottom: var(--space-2);
}
.log-facts dd {
  margin: 0;
  font-size: var(--font-size-small);
  line-height: 1.8;
  overflow-wrap: anywhere;
}
.log-mono {
  font-family: var(--font-family-mono);
}
.log-raw-label {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--font-size-small);
  color: var(--text-secondary);
}
.log-raw-label span {
  margin-left: auto;
  color: var(--text-tertiary);
  font-size: 10px;
}
.log-record-raw,
.log-full-raw {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-family: var(--font-family-mono);
  font-size: var(--font-size-small);
  line-height: 1.9;
  color: var(--text-primary);
  background: var(--bg-elevated);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  padding: var(--space-3);
}
.log-full-raw {
  flex: 1;
  min-height: 0;
  overflow: auto;
  margin: 0;
}
.log-record-raw {
  margin: var(--space-3) 0 0;
}
.log-record-note {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
}
.log-foot {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex: none;
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
}
.log-foot > span:last-child {
  margin-left: auto;
}
.log-foot details {
  margin-left: var(--space-2);
}
.log-foot summary {
  cursor: pointer;
}
.log-foot code {
  position: absolute;
  bottom: 24px;
  left: 0;
  right: 0;
  display: block;
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--border-default);
  background: var(--bg-container);
  box-shadow: var(--shadow-md);
  font-family: var(--font-family-mono);
  overflow-wrap: anywhere;
  line-height: 1.8;
  z-index: 2;
}
.log-encoding-note {
  display: flex;
  flex: none;
  align-items: center;
  gap: var(--space-2);
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
  line-height: 1.6;
}
button:focus-visible,
select:focus-visible {
  outline: 2px solid var(--brand-500);
  outline-offset: 2px;
}
@container (max-width:650px) {
  .log-context__cost {
    display: none;
  }
  .log-context__count {
    padding-left: var(--space-3);
  }
  .log-records {
    flex-direction: column;
    flex: none;
    min-height: 750px;
    height: 750px;
  }
  .log-records :deep(.pk-rail) {
    width: 100%;
    max-height: 240px;
    height: 240px;
    flex: 0 0 240px;
  }
  .log-records :deep(.pk-detail) {
    flex: 1;
  }
  .log-facts {
    grid-template-columns: 1fr;
  }
  .log-record-head {
    flex-wrap: wrap;
  }
  .log-record-head h3 {
    font-size: var(--font-size-body);
  }
  .log-context strong {
    font-size: var(--font-size-body);
  }
  .log-context__icon {
    display: none;
  }
}
@media (max-width: 600px) {
  .log-reader {
    height: auto;
    min-height: 100%;
    overflow: visible;
  }
  .log-full-raw {
    min-height: 500px;
    max-height: 750px;
    flex: none;
  }
  .log-foot {
    flex-wrap: wrap;
  }
}
</style>
