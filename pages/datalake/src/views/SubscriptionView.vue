<script setup lang="ts">
import { onActivated, onMounted, ref } from "vue";
import { ElButton, ElDialog, ElEmpty, ElInput, ElTable, ElTableColumn, ElTag } from "element-plus";
import { Plus } from "@element-plus/icons-vue";
import { getConfig } from "@repo/config";
import { message, msgError, msgSuccess } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import { createDatalakeApi, DatalakeError } from "../api/datalakeApi";
import type { DlSubscription } from "../types/datalake";

defineOptions({ name: "DatalakeSubscriptionManage" });
const props = defineProps<{ apiBase?: string; embedded?: boolean }>();
const api = createDatalakeApi(props.apiBase ?? getConfig().http?.baseUrl ?? "");

const rows = ref<DlSubscription[]>([]);
const loading = ref(false);
const loadError = ref("");
const notEnabled = ref(false);
const mutating = ref("");
const createVisible = ref(false);
const creating = ref(false);
const form = ref({ id: "", url: "", topics: "", secret: "" });

function errorText(error: unknown): string { return error instanceof Error ? error.message : String(error); }

async function load(): Promise<void> {
  if (loading.value) return;
  loading.value = true;
  try {
    rows.value = await api.listSubscriptions();
    notEnabled.value = false;
    loadError.value = "";
  } catch (error) {
    if (error instanceof DatalakeError && error.status === 404) notEnabled.value = true;
    else loadError.value = errorText(error);
  } finally {
    loading.value = false;
  }
}

async function toggle(row: DlSubscription): Promise<void> {
  if (mutating.value) return;
  mutating.value = row.subscriberId;
  try {
    if (row.enabled) await api.disableSubscriber(row.subscriberId);
    else await api.enableSubscriber(row.subscriberId);
    msgSuccess(row.enabled ? "已禁用" : "已启用");
    await load();
  } catch (error) { msgError(errorText(error)); }
  finally { mutating.value = ""; }
}

async function replay(row: DlSubscription): Promise<void> {
  try { await message.confirm(`把「${row.subscriberId}」的位点重置为 0 并全量重放？`, "全量重放", "重放"); } catch { return; }
  mutating.value = row.subscriberId;
  try {
    const result = await api.replaySubscriber(row.subscriberId, 0);
    msgSuccess(`位点已重置为 ${result.offset}`);
    await load();
  } catch (error) { msgError(errorText(error)); }
  finally { mutating.value = ""; }
}

async function remove(row: DlSubscription): Promise<void> {
  try { await message.confirm(`删除订阅器「${row.subscriberId}」？`, "删除订阅器", "删除"); } catch { return; }
  mutating.value = row.subscriberId;
  try {
    await api.deleteSubscriber(row.subscriberId);
    msgSuccess("订阅器已删除");
    await load();
  } catch (error) { msgError(errorText(error)); }
  finally { mutating.value = ""; }
}

async function create(): Promise<void> {
  const id = form.value.id.trim();
  const url = form.value.url.trim();
  if (!id || !url) { msgError("订阅器标识与推送地址都必须填写"); return; }
  if (!/^https?:\/\//.test(url)) { msgError("推送地址必须是 http(s)://"); return; }
  creating.value = true;
  try {
    await api.createSubscriber({
      id,
      url,
      topics: form.value.topics.split(/[,，\s]+/).map((item) => item.trim()).filter(Boolean),
      secret: form.value.secret.trim() || undefined,
    });
    msgSuccess("订阅器已创建");
    form.value = { id: "", url: "", topics: "", secret: "" };
    createVisible.value = false;
    await load();
  } catch (error) { msgError(errorText(error)); }
  finally { creating.value = false; }
}

onMounted(() => { void load(); });
onActivated(() => { void load(); });
</script>

<template>
  <div class="dl-sub data-workspace data-console" :class="{ 'is-embedded': embedded }" :aria-busy="loading">
    <div class="workspace-tools">
      <span class="workspace-tools__subject">订阅管理<small>订阅关系；可禁用，可从位点 0 全量重放</small></span>
      <div class="workspace-tools__actions">
        <ReButton size="small" icon="Refresh" tip="刷新订阅" show-text :loading="loading" @click="load">刷新</ReButton>
        <ReButton size="small" type="primary" icon="Plus" tip="新建订阅" show-text :disabled="notEnabled" @click="createVisible = true">新建订阅</ReButton>
      </div>
    </div>

    <div class="dl-sub-body">
      <div class="dl-sub-card">
        <ElEmpty v-if="notEnabled" description="数据湖服务未启用" :image-size="100" />
        <ElEmpty v-else-if="loadError" :description="loadError" :image-size="80"><ElButton @click="load">重试</ElButton></ElEmpty>
        <ElEmpty v-else-if="!rows.length && !loading" description="还没有订阅器" :image-size="80" />

        <ElTable v-else :data="rows" class="dl-sub-table" height="100%">
      <ElTableColumn prop="subscriberId" label="订阅器" min-width="200" show-overflow-tooltip />
      <ElTableColumn label="类型" width="180"><template #default="{ row }"><span class="dl-sub-mono">{{ row.type || "—" }}</span></template></ElTableColumn>
      <ElTableColumn label="主题" min-width="220"><template #default="{ row }">
        <div class="dl-sub-topics">
          <ElTag v-if="!row.topics?.length" size="small" type="info">全部主题</ElTag>
          <ElTag v-for="topic in row.topics" :key="topic" size="small">{{ topic }}</ElTag>
        </div>
      </template></ElTableColumn>
      <ElTableColumn label="位点" width="120" align="right"><template #default="{ row }"><span class="dl-sub-mono">{{ row.offset ?? "—" }}</span></template></ElTableColumn>
      <ElTableColumn label="状态" width="100"><template #default="{ row }">
        <ElTag size="small" :type="row.enabled ? 'success' : 'info'">{{ row.enabled ? "启用" : "已禁用" }}</ElTag>
      </template></ElTableColumn>
      <ElTableColumn label="操作" width="260" align="right"><template #default="{ row }">
        <ElButton size="small" :loading="mutating === row.subscriberId" @click="toggle(row as DlSubscription)">{{ row.enabled ? "禁用" : "启用" }}</ElButton>
        <ElButton size="small" :loading="mutating === row.subscriberId" @click="replay(row as DlSubscription)">全量重放</ElButton>
        <ElButton size="small" type="danger" plain :loading="mutating === row.subscriberId" @click="remove(row as DlSubscription)">删除</ElButton>
      </template></ElTableColumn>
      <template #empty><ElEmpty description="没有匹配的订阅器" :image-size="64" /></template>
      </ElTable>
      </div>
    </div>

    <ElDialog v-model="createVisible" title="新建 webhook 订阅器" width="520px" :close-on-click-modal="false">
      <div class="dl-sub-field"><label for="dl-sub-id">订阅器标识</label><ElInput id="dl-sub-id" v-model="form.id" placeholder="如 warehouse-events" /></div>
      <div class="dl-sub-field"><label for="dl-sub-url">推送地址</label><ElInput id="dl-sub-url" v-model="form.url" placeholder="https://example.com/hook" /></div>
      <div class="dl-sub-field"><label for="dl-sub-topics">主题（可选）</label><ElInput id="dl-sub-topics" v-model="form.topics" placeholder="逗号分隔，留空接收全部" /></div>
      <div class="dl-sub-field"><label for="dl-sub-secret">验签密钥（可选）</label><ElInput id="dl-sub-secret" v-model="form.secret" placeholder="配置后请求带 X-Datalake-Signature" /></div>
      <template #footer>
        <ElButton :disabled="creating" @click="createVisible = false">取消</ElButton>
        <ElButton type="primary" :loading="creating" @click="create">创建订阅器</ElButton>
      </template>
    </ElDialog>
  </div>
</template>

<style scoped>
.dl-sub { height: 100%; min-height: 0; display: flex; flex-direction: column; overflow: hidden; color: var(--text-primary); }
.dl-sub-body { flex: 1; min-height: 0; padding: var(--space-4); display: flex; flex-direction: column; }
.dl-sub-card { flex: 1; min-height: 0; display: flex; flex-direction: column; border: 1px solid var(--border-default); border-radius: var(--radius-lg); background: var(--bg-container); overflow: hidden; }
.dl-sub-table { flex: 1; min-height: 0; }
.dl-sub-mono { font-family: var(--font-family-mono); font-size: var(--font-size-small); }
.dl-sub-topics { display: flex; gap: var(--space-1); flex-wrap: wrap; }
.dl-sub-field { display: flex; flex-direction: column; gap: var(--space-2); margin-bottom: var(--space-3); }
.dl-sub-field label { color: var(--text-secondary); font-size: var(--font-size-small); }
</style>
