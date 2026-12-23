<!-- 签发 / 编辑凭据弹窗：类型分段 + 名称 + 到期 + IP 白名单 + 调用上限 + 专属字段 -->
<template>
  <ElDialog
    v-model="visible"
    :title="isEdit ? '编辑凭据' : '签发凭据'"
    width="560px"
    class="koi-dialog-shell"
    append-to-body
    :close-on-click-modal="false"
    @closed="onClosed"
  >
    <form class="cred-form" @submit.prevent="submit">
      <!-- 类型：仅新建时可切换 -->
      <div class="cred-form__item">
        <label class="cred-form__label">类型</label>
        <ElSegmented v-model="form.kind" :options="kindOptions" :disabled="isEdit" />
      </div>

      <div class="cred-form__item">
        <label class="cred-form__label" for="cred-name">名称</label>
        <ReInput
          id="cred-name"
          v-model="form.name"
          placeholder="给它一个可识别的名字"
          :maxlength="128"
          show-word-limit
        />
      </div>

      <div class="cred-form__item">
        <label class="cred-form__label" for="cred-expire">到期时间</label>
        <ElDatePicker
          id="cred-expire"
          v-model="expireAt"
          type="datetime"
          placeholder="留空表示永不过期"
          clearable
          style="width: 100%"
        />
      </div>

      <div class="cred-form__item">
        <label class="cred-form__label" for="cred-ip">IP 白名单</label>
        <ReInput
          id="cred-ip"
          v-model="form.ipWhitelist"
          placeholder="逗号分隔，支持 CIDR，如 10.0.0.0/8"
          :maxlength="512"
        />
      </div>

      <div class="cred-form__item">
        <label class="cred-form__label" for="cred-limit">调用上限</label>
        <ElInputNumber
          id="cred-limit"
          v-model="form.callLimit"
          :min="0"
          :step="1"
          :precision="0"
          placeholder="0 表示不限制"
          controls-position="right"
          style="width: 100%"
        />
        <p class="cred-form__tip">0 表示不限制；达到上限后该凭据将拒绝继续调用，可在此页「重置额度」恢复。</p>
      </div>

      <!-- AppKey 专属：key 类型（项目 key / AI key）+ AI key 的模型网关 baseUrl -->
      <template v-if="form.kind === 'APPKEY'">
        <div class="cred-form__item">
          <label class="cred-form__label">key 类型</label>
          <ElSegmented v-model="form.purpose" :options="purposeOptions" />
        </div>
        <div v-if="form.purpose === 'AI'" class="cred-form__item">
          <label class="cred-form__label" for="cred-base-url">baseUrl</label>
          <ReInput
            id="cred-base-url"
            v-model="form.baseUrl"
            placeholder="https://api.example.com/v1"
            :maxlength="512"
          />
          <p class="cred-form__tip">AI key 调用的模型网关地址（OpenAI 兼容）。此处只保存凭据，不探测模型 / 余额 / 价格。</p>
        </div>
      </template>

      <!-- AppKey 专属：OAuth 客户端三字段 -->
      <template v-if="form.kind === 'APPKEY'">
        <div class="cred-form__item">
          <label class="cred-form__label" for="cred-scope">授权范围</label>
          <ReInput
            id="cred-scope"
            v-model="form.scope"
            placeholder="逗号分隔，例如 read:hosts,write:jobs"
            :maxlength="512"
          />
        </div>
        <div class="cred-form__item">
          <label class="cred-form__label" for="cred-grant">授权类型</label>
          <ReInput
            id="cred-grant"
            v-model="form.grantTypes"
            placeholder="逗号分隔，例如 client_credentials,authorization_code"
            :maxlength="512"
          />
        </div>
        <div class="cred-form__item">
          <label class="cred-form__label" for="cred-redirect">回调地址</label>
          <ElInput
            id="cred-redirect"
            v-model="form.redirectUris"
            type="textarea"
            :rows="2"
            placeholder="逗号分隔；授权码模式必填"
            :maxlength="512"
          />
        </div>
      </template>

      <!-- AK/SK 专属：API 前缀白名单、IP 黑名单、限流 -->
      <template v-else>
        <div class="cred-form__item">
          <label class="cred-form__label" for="cred-ip-black">IP 黑名单</label>
          <ReInput
            id="cred-ip-black"
            v-model="form.ipBlacklist"
            placeholder="逗号分隔，命中即拒绝，优先于白名单"
            :maxlength="512"
          />
        </div>
        <div class="cred-form__item">
          <label class="cred-form__label" for="cred-rate">每秒限流</label>
          <ElInputNumber
            id="cred-rate"
            v-model="form.rateLimit"
            :min="0"
            :step="1"
            :precision="0"
            placeholder="0 表示不限速"
            controls-position="right"
            style="width: 100%"
          />
          <p class="cred-form__tip">按 AK 维度令牌桶限流；0 表示不限速，配置变更后立即生效。</p>
        </div>
        <div class="cred-form__item">
          <label class="cred-form__label" for="cred-scopes">API 前缀</label>
          <ElInput
            id="cred-scopes"
            v-model="form.scopes"
            type="textarea"
            :rows="2"
            placeholder="逗号分隔；留空表示不限制，例如 /api/v2/device/**"
            :maxlength="512"
          />
        </div>
      </template>

      <div class="cred-form__item">
        <label class="cred-form__label" for="cred-remark">备注</label>
        <ElInput id="cred-remark" v-model="form.remark" type="textarea" :rows="2" placeholder="用途说明" :maxlength="512" />
      </div>

      <div class="cred-form__item">
        <label class="cred-form__label">状态</label>
        <ElSegmented v-model="form.status" :options="statusOptions" />
      </div>
    </form>

    <template #footer>
      <div class="cred-form__footer">
        <ReButton @click="visible = false">取消</ReButton>
        <ReButton type="primary" :loading="submitting" :disabled="!canSubmit" @click="submit">{{ isEdit ? "保存" : "签发" }}</ReButton>
      </div>
    </template>
  </ElDialog>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { ElDialog, ElSegmented, ElDatePicker, ElInputNumber, ElInput } from "element-plus";
import ReButton from "@repo/ui/re-button";
import ReInput from "@repo/ui/re-input";
import type { CredentialKind, CredentialPayload, CredentialRow } from "../api/oauthApi";

const props = defineProps<{
  modelValue: boolean;
  /** 编辑的源行（null = 新建） */
  source?: CredentialRow | null;
  submitting?: boolean;
}>();

const emit = defineEmits<{
  (e: "update:modelValue", value: boolean): void;
  (e: "submit", payload: { kind: CredentialKind; data: CredentialPayload }): void;
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit("update:modelValue", v),
});

const isEdit = computed(() => !!props.source);

const kindOptions = [
  { label: "AppKey", value: "APPKEY" },
  { label: "AK / SK", value: "AKSK" },
];
const purposeOptions = [
  { label: "项目 key", value: "PROJECT" },
  { label: "AI key", value: "AI" },
];
const statusOptions = [
  { label: "启用", value: 1 },
  { label: "停用", value: 0 },
];

interface FormState {
  kind: CredentialKind;
  purpose: "PROJECT" | "AI";
  baseUrl: string;
  name: string;
  ipWhitelist: string;
  ipBlacklist: string;
  rateLimit: number;
  callLimit: number;
  scope: string;
  grantTypes: string;
  redirectUris: string;
  scopes: string;
  remark: string;
  status: number;
}

const blank = (): FormState => ({
  kind: "APPKEY",
  purpose: "PROJECT",
  baseUrl: "",
  name: "",
  ipWhitelist: "",
  ipBlacklist: "",
  rateLimit: 0,
  callLimit: 0,
  scope: "",
  grantTypes: "",
  redirectUris: "",
  scopes: "",
  remark: "",
  status: 1,
});

const form = reactive<FormState>(blank());
const expireAt = ref<Date | null>(null);

/** 打开时按 source 回填（null = 重置为空表单） */
watch(
  () => props.modelValue,
  (open) => {
    if (!open) return;
    const s = props.source;
    Object.assign(form, blank());
    if (s) {
      form.kind = s.kind;
      form.purpose = s.purpose === "AI" ? "AI" : "PROJECT";
      form.baseUrl = s.baseUrl ?? "";
      form.name = s.name ?? "";
      form.ipWhitelist = s.ipWhitelist ?? "";
      form.ipBlacklist = s.ipBlacklist ?? "";
      form.rateLimit = Number(s.rateLimit ?? 0);
      form.callLimit = Number(s.callLimit ?? 0);
      form.scope = s.scope ?? "";
      form.grantTypes = s.grantTypes ?? "";
      form.redirectUris = s.redirectUris ?? "";
      form.scopes = s.scopes ?? "";
      form.remark = s.remark ?? "";
      form.status = s.status ?? 1;
      expireAt.value = s.expireAt ? new Date(s.expireAt) : null;
    } else {
      expireAt.value = null;
    }
  },
);

/** 保存 / 签发按钮是否可用：名称必填；AI key 还必须有 baseUrl */
const canSubmit = computed(() => {
  if (!form.name.trim()) return false;
  if (form.kind === "APPKEY" && form.purpose === "AI" && !form.baseUrl.trim()) return false;
  return true;
});

async function submit(): Promise<void> {
  // 空名称拦截：不发出写请求
  if (!form.name.trim()) {
    return;
  }
  // AI key 必须有模型网关地址；缺了不发写请求（后端同样会拒）
  if (form.kind === "APPKEY" && form.purpose === "AI" && !form.baseUrl.trim()) {
    return;
  }
  const payload: CredentialPayload = {
    name: form.name.trim(),
    status: form.status,
    expireAt: expireAt.value ? expireAt.value.getTime() : null,
    ipWhitelist: form.ipWhitelist.trim() || null,
    ipBlacklist: form.ipBlacklist.trim() || null,
    rateLimit: Number(form.rateLimit) || 0,
    remark: form.remark.trim() || null,
    callLimit: Number(form.callLimit) || 0,
  };
  if (form.kind === "APPKEY") {
    payload.scope = form.scope.trim();
    payload.grantTypes = form.grantTypes.trim();
    payload.redirectUris = form.redirectUris.trim();
    payload.purpose = form.purpose;
    payload.baseUrl = form.purpose === "AI" ? form.baseUrl.trim() : null;
  } else {
    payload.scopes = form.scopes.trim() || null;
  }
  emit("submit", { kind: form.kind, data: payload });
}

function onClosed(): void {
  Object.assign(form, blank());
  expireAt.value = null;
}
</script>

<style scoped>
.cred-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.cred-form__item {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.cred-form__label {
  font-size: 12px;
  color: var(--text-secondary);
}

.cred-form__tip {
  margin: 0;
  font-size: 11px;
  line-height: 1.5;
  color: var(--text-tertiary);
}

.cred-form__footer {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
}
</style>
