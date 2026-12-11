<!-- 凭据列表行：状态条 + 名称 + 标识 + 额度细条；多选时显示勾选位 -->
<template>
  <div
    class="crow"
    :class="{ 'is-active': active, 'is-multi': multiMode, 'is-picked': picked }"
    role="button"
    tabindex="0"
    :aria-pressed="active ? 'true' : 'false'"
    :aria-label="ariaText"
    @click="onClick"
    @keydown.enter.prevent="onClick"
    @keydown.space.prevent="onClick"
  >
    <span v-if="multiMode" class="crow__check" :class="{ 'is-on': picked }" aria-hidden="true" />
    <span class="crow__bar" :class="`crow__bar--${badge.state}`" aria-hidden="true" />
    <div class="crow__body">
      <div class="crow__head">
        <span class="crow__name" :title="row.name">{{ row.name || "未命名凭据" }}</span>
        <span class="crow__tag" :class="`crow__tag--${badge.state}`">{{ badge.text }}</span>
      </div>
      <div class="crow__meta">
        <span class="crow__kind">{{ row.kind === "APPKEY" ? "APPKEY" : "AK/SK" }}</span>
        <span class="crow__dot">·</span>
        <span class="crow__ident" :title="row.appKey">{{ maskedIdent }}</span>
      </div>
      <div class="crow__foot">
        <span class="crow__expiry">{{ remainText(row) }}</span>
        <span v-if="badge.callLimit > 0" class="crow__quota" :class="{ 'is-out': badge.quotaExhausted, 'is-warn': badge.quotaWarn }">
          {{ badge.quotaExhausted ? `额度已用尽 ${badge.callCount}/${badge.callLimit}` : `额度 ${badge.callCount}/${badge.callLimit}` }}
        </span>
        <button
          v-if="!multiMode"
          type="button"
          class="crow__copy"
          :aria-label="`复制 ${row.kind === 'APPKEY' ? 'AppKey' : 'AK'} 标识`"
          @click.stop="onCopy"
        >
          复制
        </button>
      </div>
      <div v-if="badge.callLimit > 0" class="crow__track" aria-hidden="true">
        <span class="crow__track-fill" :class="{ 'is-out': badge.quotaExhausted }" :style="{ width: ratioPct }" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { badgeOf, remainText } from "../utils/credential";
import type { CredentialRow } from "../api/oauthApi";

const props = defineProps<{
  row: CredentialRow;
  active?: boolean;
  multiMode?: boolean;
  picked?: boolean;
}>();

const emit = defineEmits<{
  (e: "pick", row: CredentialRow): void;
  (e: "copy", row: CredentialRow): void;
}>();

const badge = computed(() => badgeOf(props.row));
const ratioPct = computed(() => `${Math.round(badge.value.quotaRatio * 100)}%`);

/** 标识只露前后各 4 位，避免长串把行撑坏；完整值在 title 里 */
const maskedIdent = computed(() => {
  const s = props.row.appKey || "";
  if (s.length <= 12) return s;
  return `${s.slice(0, 7)}****${s.slice(-4)}`;
});

const ariaText = computed(
  () =>
    `${props.row.kind === "APPKEY" ? "AppKey" : "AK/SK"} ${props.row.name || "未命名"}，状态${badge.value.text}，${remainText(props.row)}` +
    (badge.value.callLimit > 0 ? `，${badge.value.quotaText}` : ""),
);

function onClick(): void {
  emit("pick", props.row);
}

/** 行内复制标识：高频动作，不必先点开检视 */
function onCopy(): void {
  emit("copy", props.row);
}
</script>

<style scoped>
.crow {
  position: relative;
  display: flex;
  gap: 10px;
  align-items: flex-start;
  padding: 10px 12px 10px 14px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
  cursor: pointer;
  transition: border-color var(--ease-out), background var(--ease-out);
}

.crow:hover {
  border-color: var(--border-strong);
  background: var(--bg-hover);
}

.crow:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}

.crow.is-active {
  border-color: var(--brand-500);
  background: var(--brand-50);
}

.crow__bar {
  position: absolute;
  left: 0;
  top: 8px;
  bottom: 8px;
  width: 3px;
  border-radius: 2px;
}

.crow__bar--ok {
  background: var(--pulse-online);
}
.crow__bar--soon {
  background: var(--pulse-unknown);
}
.crow__bar--expired {
  background: var(--pulse-alarm);
}
.crow__bar--quota {
  background: var(--sev-p2-text);
}
.crow__bar--off {
  background: var(--pulse-offline);
}

.crow__check {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  margin-top: 3px;
  border: 1.5px solid var(--border-strong);
  border-radius: 4px;
  background: var(--bg-container);
}

.crow__check.is-on {
  border-color: var(--brand-500);
  background: var(--brand-500);
  box-shadow: inset 0 0 0 2px var(--bg-container);
}

.crow__body {
  flex: 1;
  min-width: 0;
}

.crow__head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.crow__name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}

.crow__tag {
  flex: 0 0 auto;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  line-height: 16px;
}

.crow__tag--ok {
  color: var(--status-online);
  background: var(--bg-fill);
}

.crow__tag--soon {
  color: var(--sev-p3-text);
  background: var(--sev-p3-bg);
}

.crow__tag--expired {
  color: var(--sev-p1-text);
  background: var(--sev-p1-bg);
}

.crow__tag--quota {
  color: var(--sev-p2-text);
  background: var(--sev-p2-bg);
}

.crow__tag--off {
  color: var(--text-tertiary);
  background: var(--bg-fill);
}

.crow__meta {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 3px;
  font-size: 11px;
  color: var(--text-tertiary);
}

.crow__kind {
  font-family: var(--font-family-mono);
  letter-spacing: 0.4px;
}

.crow__ident {
  font-family: var(--font-family-mono);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.crow__foot {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 8px;
  margin-top: 4px;
  font-size: 11px;
  color: var(--text-tertiary);
}

.crow__quota.is-out {
  color: var(--sev-p2-text);
}

.crow__quota.is-warn {
  color: var(--sev-p3-text);
}

.crow__copy {
  margin-left: auto;
  padding: 1px 7px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  font-size: 11px;
  color: var(--text-tertiary);
  cursor: pointer;
  opacity: 0;
  transition: opacity var(--ease-out), border-color var(--ease-out);
}

.crow:hover .crow__copy,
.crow:focus-within .crow__copy {
  opacity: 1;
}

.crow__copy:hover {
  border-color: var(--brand-500);
  color: var(--brand-600);
}

.crow__track {
  margin-top: 5px;
  height: 3px;
  border-radius: 2px;
  background: var(--bg-fill);
  overflow: hidden;
}

.crow__track-fill {
  display: block;
  height: 100%;
  border-radius: 2px;
  background: var(--brand-400);
  transition: width var(--ease-out);
}

.crow__track-fill.is-out {
  background: var(--sev-p2-text);
}
</style>
