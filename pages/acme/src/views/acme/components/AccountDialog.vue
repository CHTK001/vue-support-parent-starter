<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { message } from "@repo/core";
import ReDialog from "@repo/ui/re-dialog";
import { ReFormItem, ReOption, ReAlert } from "@repo/ui/re-kit";
import ReInput from "@repo/ui/re-input";
import ReSelect from "@repo/ui/re-select";
import ReInputNumber from "@repo/ui/re-input-number";
import ReButton from "@repo/ui/re-button";
import ReTag from "@repo/ui/re-tag";
import {
  saveAccount,
  ACME_SERVER_GROUPS,
  isEabRequired,
  type AcmeAccount,
} from "../../../api/acmeApi";

const props = defineProps<{
  modelValue: boolean;
  account?: AcmeAccount | null;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: boolean];
  success: [];
}>();

const dialogVisible = computed({
  get: () => props.modelValue,
  set: (v) => emit("update:modelValue", v),
});

const submitting = ref(false);
const form = reactive<AcmeAccount>({
  acmeAccountId: undefined,
  acmeAccountEmail: "",
  acmeAccountServer: "https://acme-v02.api.letsencrypt.org/directory",
  acmeAccountProviderType: "acme",
  acmeAccountEabKid: "",
  acmeAccountEabHmacKey: "",
  acmeAccountTimeoutSeconds: 60,
  acmeAccountRemark: "",
});

const isEdit = computed(() => form.acmeAccountId != null);
const showEab = computed(() => isEabRequired(form.acmeAccountServer || ""));

// 账户私钥与 EAB HMAC 只入不出（后端 WRITE_ONLY）：编辑时留空 = 不改（后端按库保留），
// 因此打开弹窗时这两项一律清空，绝不把「后端不回传」误显示成「未填写」。
const eabHmacPlaceholder = computed(() =>
  isEdit.value ? "已保存，留空表示不改（不回显）" : "EAB HMAC Key（Base64）",
);

watch(dialogVisible, (v) => {
  if (!v) return;
  const src = props.account;
  Object.assign(form, {
    acmeAccountId: src?.acmeAccountId,
    acmeAccountEmail: src?.acmeAccountEmail ?? "",
    acmeAccountServer: src?.acmeAccountServer || "https://acme-v02.api.letsencrypt.org/directory",
    acmeAccountProviderType: src?.acmeAccountProviderType || "acme",
    acmeAccountEabKid: src?.acmeAccountEabKid ?? "",
    // 只入不出字段回显恒为空：打开时清空，提交时留空即由后端按库保留
    acmeAccountPrivateKeyPem: "",
    acmeAccountEabHmacKey: "",
    acmeAccountTimeoutSeconds: src?.acmeAccountTimeoutSeconds ?? 60,
    acmeAccountRemark: src?.acmeAccountRemark ?? "",
  });
});

function validate(): string {
  if (!form.acmeAccountEmail.trim()) return "请填写邮箱";
  if (!form.acmeAccountServer.trim()) return "请选择 ACME 服务商";
  // EAB 为只入不出：新增时必须填全；编辑时 HMAC 留空 = 保持库里已有的，KID 仍可改但不得清空已有值。
  if (showEab.value) {
    if (!isEdit.value && (!form.acmeAccountEabKid?.trim() || !form.acmeAccountEabHmacKey?.trim())) {
      return "该服务商需要 EAB Key ID 与 HMAC Key";
    }
    if (isEdit.value && !form.acmeAccountEabKid?.trim()) {
      return "EAB Key ID 不能为空（留空保持已有 HMAC 也需保留 KID）";
    }
  }
  return "";
}

async function submit(): Promise<void> {
  const err = validate();
  if (err) {
    message.warning(err);
    return;
  }
  submitting.value = true;
  try {
    await saveAccount({
      ...form,
      acmeAccountEmail: form.acmeAccountEmail.trim(),
      acmeAccountServer: form.acmeAccountServer.trim(),
      acmeAccountRemark: form.acmeAccountRemark?.trim() || undefined,
      acmeAccountTimeoutSeconds: form.acmeAccountTimeoutSeconds ?? 60,
      // 空字符串显式传给后端 = 不改；后端据此保留库里既有的私钥/HMAC
      acmeAccountPrivateKeyPem: form.acmeAccountPrivateKeyPem?.trim() || undefined,
      acmeAccountEabHmacKey: form.acmeAccountEabHmacKey?.trim() || undefined,
    });
    message.success(isEdit.value ? "ACME 账户已更新" : "ACME 账户已创建");
    dialogVisible.value = false;
    emit("success");
  } catch (e) {
    message.error(String((e as Error)?.message ?? e));
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <ReDialog v-model="dialogVisible" :title="isEdit ? '编辑 ACME 账户' : '添加 ACME 账户'" width="560px" append-to-body :close-on-click-modal="false">
    <el-form label-width="120px">
      <ReFormItem label="邮箱" required>
        <ReInput v-model="form.acmeAccountEmail" placeholder="example@domain.com" :disabled="isEdit" />
      </ReFormItem>

      <ReFormItem label="ACME 服务商" required>
        <ReSelect v-model="form.acmeAccountServer" filterable allow-create default-first-option placeholder="选择或输入 ACME 目录" style="width:100%">
          <el-option-group v-for="g in ACME_SERVER_GROUPS" :key="g.label" :label="g.label">
            <ReOption v-for="s in g.options" :key="s.value" :value="s.value" :label="s.label">
              <span>{{ s.label }}</span>
              <ReTag v-if="s.eab" size="small" type="warning" effect="plain" style="margin-left:8px">EAB</ReTag>
            </ReOption>
          </el-option-group>
        </ReSelect>
      </ReFormItem>

      <template v-if="showEab">
        <ReAlert type="warning" :closable="false" class="mb12">
          <template #title>该服务商需要 EAB 凭证，请从服务商控制台获取后填写。</template>
        </ReAlert>
        <ReFormItem label="EAB Key ID">
          <ReInput v-model="form.acmeAccountEabKid" placeholder="EAB Key ID (KID)" />
        </ReFormItem>
        <ReFormItem label="EAB HMAC Key">
          <ReInput v-model="form.acmeAccountEabHmacKey" type="password" show-password :placeholder="eabHmacPlaceholder" />
        </ReFormItem>
      </template>

      <ReFormItem label="连接超时">
        <ReInputNumber v-model="form.acmeAccountTimeoutSeconds" :min="10" :max="600" :step="10" style="width:180px" />
        <div class="field-hint">ACME 网络请求超时（秒），默认 60；公网 CA 握手慢时调大，避免申请失败。</div>
      </ReFormItem>

      <ReFormItem label="备注">
        <ReInput v-model="form.acmeAccountRemark" type="textarea" :rows="2" placeholder="可选" />
      </ReFormItem>
    </el-form>

    <template #footer>
      <ReButton @click="dialogVisible = false">取消</ReButton>
      <ReButton type="primary" :loading="submitting" @click="submit">保存</ReButton>
    </template>
  </ReDialog>
</template>

<style scoped>
.mb12 {
  margin-bottom: 12px;
}
</style>
