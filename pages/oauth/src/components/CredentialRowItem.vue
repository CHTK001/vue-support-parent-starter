<!-- 凭据行（密钥表行）：密钥图标 + 名称 + 脱敏标识 + 眼睛切换 + 标签 + 更多操作 -->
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
    <span class="crow__icon" aria-hidden="true">
      <ReIcon name="Key" :size="16" />
    </span>
    <div class="crow__body">
      <div class="crow__head">
        <span class="crow__name" :title="row.name">{{ row.name || "未命名凭据" }}</span>
        <span class="crow__kind" :class="`crow__kind--${row.kind === 'APPKEY' ? 'appkey' : 'aksk'}`">
          {{ row.kind === "APPKEY" ? "APPKEY" : "AK/SK" }}
        </span>
        <span v-if="row.purpose === 'AI'" class="crow__kind crow__kind--ai" title="AI key：调用模型网关">AI</span>
      </div>
      <div class="crow__meta">
        <span class="crow__ident" :title="row.appKey">{{ showIdent ? row.appKey : maskedIdent }}</span>
        <button
          type="button"
          class="crow__eye"
          :aria-label="showIdent ? '隐藏标识' : '显示标识'"
          :title="showIdent ? '隐藏标识' : '显示标识'"
          @click.stop="showIdent = !showIdent"
        >
          <ReIcon :name="showIdent ? 'Hide' : 'View'" :size="13" />
        </button>
        <button
          type="button"
          class="crow__eye"
          aria-label="复制标识"
          title="复制标识"
          @click.stop="onCopy"
        >
          <ReIcon name="CopyDocument" :size="13" />
        </button>
      </div>
      <div class="crow__foot">
        <span class="crow__state" :class="`crow__state--${badge.state}`">{{ badge.text }}</span>
        <span class="crow__dot">·</span>
        <span class="crow__expiry">{{ remainText(row) }}</span>
        <span v-if="badge.callLimit > 0" class="crow__quota" :class="{ 'is-out': badge.quotaExhausted, 'is-warn': badge.quotaWarn }">
          · {{ badge.quotaExhausted ? `额度已用尽 ${badge.callCount}/${badge.callLimit}` : `额度 ${badge.callCount}/${badge.callLimit}` }}
        </span>
      </div>
      <div v-if="badge.callLimit > 0" class="crow__track" aria-hidden="true">
        <span class="crow__track-fill" :class="{ 'is-out': badge.quotaExhausted }" :style="{ width: ratioPct }" />
      </div>
    </div>

    <button
      type="button"
      class="crow__more"
      aria-label="更多操作"
      title="更多操作"
      @click.stop="toggleMenu"
    >
      <ReIcon name="MoreFilled" :size="15" />
    </button>

    <div v-if="menuOpen" class="crow__menu" role="menu" @click.stop>
      <button type="button" role="menuitem" @click="act('edit')">编辑</button>
      <button type="button" role="menuitem" @click="act('rotate')">
        轮换 {{ row.kind === "APPKEY" ? "Secret" : "SK" }}
      </button>
      <button type="button" role="menuitem" @click="act('toggle')">
        {{ row.status === 1 ? "停用" : "启用" }}
      </button>
      <button v-if="badge.callLimit > 0" type="button" role="menuitem" @click="act('reset')">重置额度</button>
      <button type="button" role="menuitem" @click="act('copy')">复制标识</button>
      <button type="button" role="menuitem" class="crow__menu-danger" @click="act('delete')">删除</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import ReIcon from "@repo/ui/re-icon";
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
  (e: "action", payload: { row: CredentialRow; action: RowAction }): void;
}>();

type RowAction = "edit" | "rotate" | "toggle" | "reset" | "delete" | "copy";

const badge = computed(() => badgeOf(props.row));
const ratioPct = computed(() => `${Math.round(badge.value.quotaRatio * 100)}%`);

/** 标识是否已展开（默认脱敏，眼睛切换） */
const showIdent = ref(false);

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
  if (menuOpen.value) {
    menuOpen.value = false;
    return;
  }
  emit("pick", props.row);
}

/** 行内复制标识：高频动作，不必先点开检视 */
function onCopy(): void {
  emit("copy", props.row);
}

/* 更多菜单：点击外部 / Esc 关闭 */
const menuOpen = ref(false);
function closeMenu(): void {
  menuOpen.value = false;
}
function toggleMenu(): void {
  menuOpen.value = !menuOpen.value;
  if (menuOpen.value) {
    window.addEventListener("click", closeMenu);
    window.addEventListener("keydown", onMenuKeydown);
  } else {
    detachMenuListeners();
  }
}
function onMenuKeydown(e: KeyboardEvent): void {
  if (e.key === "Escape") closeMenu();
}
function detachMenuListeners(): void {
  window.removeEventListener("click", closeMenu);
  window.removeEventListener("keydown", onMenuKeydown);
}
function act(action: RowAction): void {
  closeMenu();
  detachMenuListeners();
  emit("action", { row: props.row, action });
}
onBeforeUnmount(detachMenuListeners);
</script>

<style scoped>
.crow {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 9px 10px 9px 12px;
  border-bottom: 1px solid var(--border-subtle);
  background: transparent;
  cursor: pointer;
  transition: background var(--ease-out);
}

.crow:hover {
  background: var(--bg-hover);
}

.crow:focus-visible {
  outline: none;
  box-shadow: inset var(--focus-ring);
}

.crow.is-active {
  background: var(--brand-50);
  box-shadow: inset 2px 0 0 var(--brand-500);
}

.crow__check {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  margin-top: 5px;
  border: 1.5px solid var(--border-strong);
  border-radius: 4px;
  background: var(--bg-container);
  flex: none;
}

.crow__check.is-on {
  border-color: var(--brand-500);
  background: var(--brand-500);
  box-shadow: inset 0 0 0 2px var(--bg-container);
}

/* Infisical 风：密钥图标方片 */
.crow__icon {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: var(--bg-fill);
  color: var(--text-secondary);
}

.crow.is-active .crow__icon {
  background: var(--brand-50);
  color: var(--brand-600);
}

.crow__body {
  flex: 1;
  min-width: 0;
}

.crow__head {
  display: flex;
  align-items: center;
  gap: 6px;
}

.crow__name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-family-mono);
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}

.crow__kind {
  flex: none;
  padding: 0 6px;
  border-radius: 4px;
  font-family: var(--font-family-mono);
  font-size: 10px;
  line-height: 17px;
  letter-spacing: 0.4px;
}

.crow__kind--appkey {
  color: var(--brand-600);
  background: var(--brand-50);
}

.crow__kind--aksk {
  color: var(--text-secondary);
  background: var(--bg-fill);
}

.crow__kind--ai {
  color: var(--sev-p3-text);
  background: var(--sev-p3-bg);
}

.crow__meta {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-top: 3px;
  min-width: 0;
}

.crow__ident {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-family-mono);
  font-size: 12px;
  color: var(--text-secondary);
}

.crow__eye {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--text-tertiary);
  cursor: pointer;
}

.crow__eye:hover {
  background: var(--bg-elevated);
  color: var(--brand-600);
}

.crow__foot {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 4px;
  font-size: 11px;
  color: var(--text-tertiary);
}

.crow__state {
  font-weight: 600;
}

.crow__state--ok {
  color: var(--status-online);
}
.crow__state--soon {
  color: var(--sev-p3-text);
}
.crow__state--expired {
  color: var(--sev-p1-text);
}
.crow__state--quota {
  color: var(--sev-p2-text);
}
.crow__state--off {
  color: var(--text-tertiary);
}

.crow__dot {
  opacity: 0.6;
}

.crow__quota.is-out {
  color: var(--sev-p2-text);
}

.crow__quota.is-warn {
  color: var(--sev-p3-text);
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

/* 更多「…」（Infisical 行尾） */
.crow__more {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  margin-top: 2px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-tertiary);
  cursor: pointer;
  opacity: 0.65;
}

.crow__more:hover,
.crow__menu-open .crow__more {
  background: var(--bg-elevated);
  color: var(--brand-600);
  opacity: 1;
}

.crow__menu {
  position: absolute;
  top: calc(100% - 4px);
  right: 8px;
  z-index: 30;
  display: flex;
  flex-direction: column;
  min-width: 148px;
  padding: 4px;
  border: 1px solid var(--border-subtle);
  border-radius: 10px;
  background: var(--bg-container);
  box-shadow: var(--shadow-lg);
}

.crow__menu button {
  padding: 6px 10px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  text-align: left;
  font-size: 12px;
  color: var(--text-primary);
  cursor: pointer;
}

.crow__menu button:hover {
  background: var(--bg-hover);
}

.crow__menu-danger {
  color: var(--sev-p1-text);
}
</style>
