<!-- 检视区：单条凭据的完整属性 + 一次性明文 + 操作按钮 -->
<template>
  <aside class="insp" aria-label="凭据详情">
    <template v-if="row">
      <header class="insp__head">
        <div class="insp__head-main">
          <span class="insp__kind" :class="`insp__kind--${row.kind === 'APPKEY' ? 'appkey' : 'aksk'}`">
            {{ row.kind === "APPKEY" ? "APPKEY" : "AK/SK" }}
          </span>
          <span class="insp__tag" :class="`insp__tag--${badge.state}`">{{ badge.text }}</span>
          <span v-if="hint" class="insp__hint">建议轮换</span>
        </div>
        <h2 class="insp__title" :title="row.name">{{ row.name || "未命名凭据" }}</h2>
        <p class="insp__owner">{{ ownerText }}</p>
      </header>

      <!-- 一次性明文：只在刚签发 / 轮换后出现 -->
      <section v-if="revealLive" class="insp__reveal reveal" role="note">
        <div class="insp__reveal-head">
          <span class="insp__reveal-badge">仅显示一次</span>
          <span class="insp__reveal-label">{{ revealed?.label }}</span>
          <button type="button" class="insp__copy" @click="copySecret">复制</button>
        </div>
        <code class="insp__reveal-code">{{ revealed?.secret }}</code>
        <p class="insp__reveal-tip">请立刻复制到调用方的配置里。之后只能通过「轮换」重新签发，旧值会立即失效。</p>
      </section>

      <dl class="insp__dl">
        <div class="insp__row">
          <dt>KEY</dt>
          <dd class="insp__key">
            <code>{{ row.appKey || "—" }}</code>
            <button type="button" class="insp__copy insp__copy--sm" @click="copyKey">复制</button>
          </dd>
        </div>
        <div class="insp__row">
          <dt>key 类型</dt>
          <dd>
            <span class="insp__tag-chip">{{
              row.kind === "APPKEY" ? (row.purpose === "AI" ? "AI key" : "项目 key") : "AK/SK 签名"
            }}</span>
          </dd>
        </div>
        <div v-if="row.purpose === 'AI' && row.baseUrl" class="insp__row">
          <dt>baseUrl</dt>
          <dd class="insp__key">
            <code>{{ row.baseUrl }}</code>
            <button type="button" class="insp__copy insp__copy--sm" @click="copyBaseUrl">复制</button>
          </dd>
        </div>
        <div class="insp__row">
          <dt>到期时间</dt>
          <dd>
            {{ row.expireAt ? absoluteTime(row.expireAt) : "永不过期" }}
            <span class="insp__muted"> · {{ remainText(row) }}</span>
          </dd>
        </div>
        <div class="insp__row">
          <dt>最近使用</dt>
          <dd>{{ row.lastUsedAt ? absoluteTime(row.lastUsedAt) : "从未使用" }}</dd>
        </div>
        <div class="insp__row">
          <dt>调用次数</dt>
          <dd>
            <span v-if="!badge.callLimit" class="insp__muted">已用 {{ badge.callCount }} 次 · 不限次</span>
            <span v-else :class="{ 'insp__warn': badge.quotaExhausted, 'insp__warn--soft': badge.quotaWarn }">
              已用 {{ badge.callCount }} / {{ badge.callLimit }} 次
              <template v-if="!badge.quotaExhausted">· 剩余 {{ badge.callLimit - badge.callCount }}</template>
            </span>
          </dd>
        </div>
        <div class="insp__row">
          <dt>{{ row.kind === "APPKEY" ? "权限范围" : "API 前缀" }}</dt>
          <dd>
            <template v-if="scopeList.length">
              <span class="insp__tags">
                <span v-for="s in scopeList" :key="s" class="insp__tag-chip">{{ s }}</span>
              </span>
            </template>
            <span v-else class="insp__muted">不限制</span>
          </dd>
        </div>
        <div v-if="row.kind === 'APPKEY'" class="insp__row">
          <dt>OAuth 授权</dt>
          <dd>
            <span v-if="grantList.length" class="insp__tags">
              <span v-for="g in grantList" :key="g" class="insp__tag-chip">{{ g }}</span>
            </span>
            <span v-else class="insp__muted">—</span>
          </dd>
        </div>
        <div v-if="row.kind === 'APPKEY'" class="insp__row">
          <dt>回调地址</dt>
          <dd>
            <template v-if="redirectList.length">
              <span v-for="u in redirectList" :key="u" class="insp__uri">{{ u }}</span>
            </template>
            <span v-else class="insp__muted">—</span>
          </dd>
        </div>
        <div class="insp__row">
          <dt>IP 白名单</dt>
          <dd>{{ row.ipWhitelist || "任意来源" }}</dd>
        </div>
        <div v-if="row.kind === 'AKSK'" class="insp__row">
          <dt>IP 黑名单</dt>
          <dd>{{ row.ipBlacklist || "无" }}</dd>
        </div>
        <div v-if="row.kind === 'AKSK'" class="insp__row">
          <dt>每秒限流</dt>
          <dd>{{ row.rateLimit > 0 ? `${row.rateLimit} 次/秒` : "不限速" }}</dd>
        </div>
        <div class="insp__row">
          <dt>备注</dt>
          <dd>{{ row.remark || "—" }}</dd>
        </div>
        <div class="insp__row">
          <dt>创建时间</dt>
          <dd>{{ absoluteTime(row.createdAt) }}</dd>
        </div>
        <div class="insp__row">
          <dt>更新时间</dt>
          <dd>{{ absoluteTime(row.updatedAt) }}</dd>
        </div>
      </dl>

      <section class="insp__sample insp__code">
        <div class="insp__sample-head">
          <span>接入示例</span>
          <button type="button" class="insp__copy insp__copy--sm" @click="copySample">复制</button>
        </div>
        <pre class="insp__sample-code">{{ sampleText }}</pre>
      </section>

      <footer class="insp__acts">
        <ReButton type="primary" @click="emit('rotate', row)">轮换 {{ row.kind === "APPKEY" ? "Secret" : "SK" }}</ReButton>
        <ReButton @click="emit('edit', row)">编辑</ReButton>
        <ReButton @click="emit('toggleStatus', row)">{{ row.status === 1 ? "停用" : "启用" }}</ReButton>
        <ReButton v-if="badge.callLimit > 0" @click="emit('resetQuota', row)">重置额度</ReButton>
        <ReButton type="danger" @click="emit('remove', row)">删除</ReButton>
      </footer>
    </template>

    <div v-else class="insp__empty">
      <p>从左侧选择一个凭据查看详情</p>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { message } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import { absoluteTime, badgeOf, remainText, rotationHint } from "../utils/credential";
import type { CredentialRow } from "../api/oauthApi";
import type { Revealed } from "../composables/useCredentials";

const props = defineProps<{
  row: CredentialRow | null;
  revealed?: Revealed | null;
}>();

const emit = defineEmits<{
  (e: "rotate", row: CredentialRow): void;
  (e: "edit", row: CredentialRow): void;
  (e: "toggleStatus", row: CredentialRow): void;
  (e: "remove", row: CredentialRow): void;
  (e: "resetQuota", row: CredentialRow): void;
}>();

const badge = computed(() =>
  props.row
    ? badgeOf(props.row)
    : {
        state: "off" as const,
        text: "已停用",
        callLimit: 0,
        callCount: 0,
        quotaRatio: 0,
        quotaExhausted: false,
        quotaWarn: false,
        quotaText: "",
      },
);
const hint = computed(() => (props.row ? rotationHint(props.row) : false));

/** 一次性明文只属于当前选中行（切换选中即清空） */
const revealLive = computed(() => !!props.revealed && !!props.row && props.revealed.id === props.row.id);

const ownerText = computed(() => {
  const o = props.row?.owner;
  if (!o || o === "0" || o === "admin") return "部署级共享";
  return "本人";
});

/** 逗号分隔字段 → 去空标签数组 */
const splitList = (raw: string | null): string[] =>
  (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

const scopeList = computed(() => splitList(props.row ? (props.row.kind === "APPKEY" ? props.row.scope : props.row.scopes) : null));
const grantList = computed(() => splitList(props.row?.grantTypes ?? null));
const redirectList = computed(() => splitList(props.row?.redirectUris ?? null));

/** 接入示例：一次性明文在手时填真实值，否则占位 */
const sampleText = computed(() => {
  const src = props.row;
  if (!src) return "";
  const secret = revealLive.value ? props.revealed?.secret ?? "" : src.kind === "APPKEY" ? "<your-secret>" : "<your-sk>";
  if (src.kind === "APPKEY") {
    return [
      `curl -X POST 'https://<host>/oauth/verify' \\`,
      `  -H 'Content-Type: application/json' \\`,
      `  -d '{"appKey":"${src.appKey}","secret":"${secret}"}'`,
    ].join("\n");
  }
  return [
    `# AK/SK 签名：signature = HMAC-SHA256(SK, method + path + timestamp + nonce)`,
    `AK=${src.appKey}`,
    `SK=${secret}`,
  ].join("\n");
});

async function copy(text: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    message.success(`${label}已复制`);
  } catch {
    message.error("复制失败，请手动选择文本");
  }
}

const copyKey = (): void => void copy(props.row?.appKey ?? "", "Key");
const copyBaseUrl = (): void => void copy(props.row?.baseUrl ?? "", "baseUrl");
const copySecret = (): void => void copy(props.revealed?.secret ?? "", "明文");
const copySample = (): void => void copy(sampleText.value, "接入示例");
</script>

<style scoped>
.insp {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 14px;
  min-height: 0;
  margin: 8px 8px 8px 0;
  padding: 16px;
  overflow-y: auto;
  border: 1px solid var(--border-subtle);
  border-radius: 12px;
  background: var(--bg-card);
}

.insp__head-main {
  display: flex;
  align-items: center;
  gap: 8px;
}

.insp__kind {
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-family: var(--font-family-mono);
  letter-spacing: 0.5px;
}

.insp__kind--appkey {
  color: var(--brand-600);
  background: var(--brand-50);
}

.insp__kind--aksk {
  color: var(--text-secondary);
  background: var(--bg-fill);
}

.insp__tag {
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
}

.insp__tag--ok {
  color: var(--status-online);
  background: var(--bg-fill);
}

.insp__tag--soon {
  color: var(--sev-p3-text);
  background: var(--sev-p3-bg);
}

.insp__tag--expired {
  color: var(--sev-p1-text);
  background: var(--sev-p1-bg);
}

.insp__tag--quota {
  color: var(--sev-p2-text);
  background: var(--sev-p2-bg);
}

.insp__tag--off {
  color: var(--text-tertiary);
  background: var(--bg-fill);
}

.insp__hint {
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  color: var(--sev-p3-text);
  background: var(--sev-p3-bg);
}

.insp__title {
  margin: 8px 0 2px;
  font-size: 16px;
  font-weight: 600;
  color: var(--text-primary);
  word-break: break-all;
}

.insp__owner {
  margin: 0;
  font-size: 12px;
  color: var(--text-tertiary);
}

.insp__reveal {
  padding: 12px;
  border: 1px solid var(--sev-p3-border);
  border-radius: var(--radius-md);
  background: var(--sev-p3-bg);
}

.insp__reveal-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.insp__reveal-badge {
  font-size: 11px;
  font-weight: 600;
  color: var(--sev-p3-text);
}

.insp__reveal-label {
  font-size: 12px;
  color: var(--text-secondary);
}

.insp__reveal-code {
  display: block;
  margin-top: 8px;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  font-family: var(--font-family-mono);
  font-size: 12px;
  color: var(--text-primary);
  word-break: break-all;
}

.insp__reveal-tip {
  margin: 8px 0 0;
  font-size: 11px;
  line-height: 1.5;
  color: var(--text-tertiary);
}

.insp__dl {
  display: flex;
  flex-direction: column;
  gap: 0;
  margin: 0;
}

.insp__row {
  display: grid;
  grid-template-columns: 84px 1fr;
  gap: 10px;
  padding: 7px 0;
  border-bottom: 1px solid var(--border-subtle);
  font-size: 12px;
}

.insp__row dt {
  color: var(--text-tertiary);
}

.insp__row dd {
  margin: 0;
  color: var(--text-primary);
  word-break: break-all;
  white-space: normal;
}

.insp__key {
  display: flex;
  align-items: center;
  gap: 8px;
}

.insp__key code {
  font-family: var(--font-family-mono);
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.insp__muted {
  color: var(--text-tertiary);
  font-size: 11px;
}

.insp__warn {
  color: var(--sev-p2-text);
}

.insp__warn--soft {
  color: var(--sev-p3-text);
}

.insp__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.insp__tag-chip {
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  color: var(--text-secondary);
  background: var(--bg-fill);
}

.insp__uri {
  display: block;
  font-family: var(--font-family-mono);
  font-size: 11px;
  line-height: 1.6;
  color: var(--text-secondary);
}

.insp__copy {
  flex: 0 0 auto;
  padding: 2px 8px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  font-size: 11px;
  color: var(--text-secondary);
  cursor: pointer;
  transition: border-color var(--ease-out);
}

.insp__copy:hover {
  border-color: var(--brand-500);
  color: var(--brand-600);
}

.insp__copy--sm {
  padding: 1px 7px;
}

.insp__sample {
  margin-top: 4px;
}

.insp__sample-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  color: var(--text-tertiary);
}

.insp__sample-code {
  margin: 6px 0 0;
  padding: 10px;
  overflow-x: auto;
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  font-family: var(--font-family-mono);
  font-size: 11px;
  line-height: 1.6;
  color: var(--text-secondary);
}

.insp__acts {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: flex-end;
  margin-top: auto;
  padding-top: 8px;
}

.insp__empty {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  color: var(--text-tertiary);
  font-size: 13px;
}
</style>
