<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { message } from "@repo/core";
import ReDialog from "@repo/ui/re-dialog";
import { ReFormItem, ReOption, ReAlert } from "@repo/ui/re-kit";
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

watch(dialogVisible, (v) => {
  if (!v) return;
  const src = props.account;
  Object.assign(form, {
    acmeAccountId: src?.acmeAccountId,
    acmeAccountEmail: src?.acmeAccountEmail ?? "",
    acmeAccountServer: src?.acmeAccountServer || "https://acme-v02.api.letsencrypt.org/directory",
    acmeAccountProviderType: src?.acmeAccountProviderType || "acme",
    acmeAccountEabKid: src?.acmeAccountEabKid ?? "",
    acmeAccountEabHmacKey: src?.acmeAccountEabHmacKey ?? "",
    acmeAccountTimeoutSeconds: src?.acmeAccountTimeoutSeconds ?? 60,
    acmeAccountRemark: src?.acmeAccountRemark ?? "",
  });
});

function validate(): string {
  if (!form.acmeAccountEmail.trim()) return "请填写邮箱";
  if (!form.acmeAccountServer.trim()) return "请选择 ACME 服务商";
  if (showEab.value && (!form.acmeAccountEabKid?.trim() || !form.acmeAccountEabHmacKey?.trim())) {
    return "该服务商需要 EAB Key ID 与 HMAC Key";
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
        <el-input v-model="form.acmeAccountEmail" placeholder="example@domain.com" :disabled="isEdit" />
      </ReFormItem>

      <ReFormItem label="ACME 服务商" required>
        <el-select v-model="form.acmeAccountServer" filterable allow-create default-first-option placeholder="选择或输入 ACME 目录" style="width:100%">
          <el-option-group v-for="g in ACME_SERVER_GROUPS" :key="g.label" :label="g.label">
            <ReOption v-for="s in g.options" :key="s.value" :value="s.value" :label="s.label">
              <span>{{ s.label }}</span>
              <ReTag v-if="s.eab" size="small" type="warning" effect="plain" style="margin-left:8px">EAB</ReTag>
            </ReOption>
          </el-option-group>
        </el-select>
      </ReFormItem>

      <template v-if="showEab">
        <ReAlert type="warning" :closable="false" class="mb12">
          <template #title>该服务商需要 EAB 凭证，请从服务商控制台获取后填写。</template>
        </ReAlert>
        <ReFormItem label="EAB Key ID">
          <el-input v-model="form.acmeAccountEabKid" placeholder="EAB Key ID (KID)" />
        </ReFormItem>
        <ReFormItem label="EAB HMAC Key">
          <el-input v-model="form.acmeAccountEabHmacKey" type="password" show-password placeholder="EAB HMAC Key (Base64)" />
        </ReFormItem>
      </template>

      <ReFormItem label="连接超时">
        <el-input-number v-model="form.acmeAccountTimeoutSeconds" :min="10" :max="600" :step="10" style="width:180px" />
        <div class="field-hint">ACME 网络请求超时（秒），默认 60；公网 CA 握手慢时调大，避免申请失败。</div>
      </ReFormItem>

      <ReFormItem label="备注">
        <el-input v-model="form.acmeAccountRemark" type="textarea" :rows="2" placeholder="可选" />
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
