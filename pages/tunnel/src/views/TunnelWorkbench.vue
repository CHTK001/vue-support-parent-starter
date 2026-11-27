<script setup lang="ts">
/**
 * 内网穿透隧道工作台（@pages/tunnel）
 *
 * <p>支持 ngrok 与 Cloudflare Tunnel 两种 Provider，配置、启用、启停、删除全功能，
 * 状态通过 SSE 实时推送。</p>
 *
 * @author CH
 * @since 4.0.0.52
 */
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import {
  ElButton,
  ElForm,
  ElFormItem,
  ElInput,
  ElMessage,
  ElPopconfirm,
  ElSelect,
  ElSwitch,
  ElTag,
} from "element-plus";
import ReTable from "@repo/ui/re-table";
import { MagicStick, Refresh } from "@element-plus/icons-vue";
import { http, type SseClient } from "@repo/utils";
import type { TunnelProvider, TunnelRecord, TunnelView } from "../api/tunnelApi";
import { ReFormItem, ReOption } from "@repo/ui/re-kit";
import ReButton from "@repo/ui/re-button";
import ReTag from "@repo/ui/re-tag";
import {
  ngrokList,
  ngrokCreate,
  ngrokUpdate,
  ngrokDelete,
  ngrokStart,
  ngrokStop,
  ngrokStreamUrl,
  cloudflaredList,
  cloudflaredCreate,
  cloudflaredUpdate,
  cloudflaredDelete,
  cloudflaredStart,
  cloudflaredStop,
  cloudflaredStreamUrl,
} from "../api/tunnelApi";

/* ==================== Provider 切换 ==================== */

/** 工作区 Provider：ngrok / cloudflared */
const props = defineProps<{ provider: TunnelProvider }>();

/** 抽屉标题（新建/编辑） */
const drawerTitle = computed(() =>
  selected.value ? `编辑 ${props.provider} 隧道` : `新建 ${props.provider} 隧道`,
);

/** Provider 切换的 API 出口 */
const api = computed(() => ({
  list: props.provider === "ngrok" ? ngrokList : cloudflaredList,
  create: props.provider === "ngrok" ? ngrokCreate : cloudflaredCreate,
  update: props.provider === "ngrok" ? ngrokUpdate : cloudflaredUpdate,
  delete: props.provider === "ngrok" ? ngrokDelete : cloudflaredDelete,
  start: props.provider === "ngrok" ? ngrokStart : cloudflaredStart,
  stop: props.provider === "ngrok" ? ngrokStop : cloudflaredStop,
  streamUrl: props.provider === "ngrok" ? ngrokStreamUrl() : cloudflaredStreamUrl(),
}));

/* ==================== 表格 ==================== */

/** 隧道列表 */
const list = ref<TunnelView[]>([]);

/** 选中行 */
const selected = ref<TunnelView | null>(null);

/** 工作区抽屉：新建/编辑 */
const drawerVisible = ref(false);
const formRef = ref<InstanceType<typeof ElForm>>();

/** 表单初始模型 */
const emptyForm: TunnelRecord = {
  id: "",
  provider: props.provider,
  name: "",
  localPort: 8080,
  mode: "http",
  domain: "",
  remoteAddress: "",
  basicAuth: "",
  authtoken: "",
  token: "",
  metadata: "",
  autoStart: false,
  enabled: true,
  remark: "",
  createdAt: 0,
  updatedAt: 0,
};

const formModel = ref<TunnelRecord>(JSON.parse(JSON.stringify(emptyForm)));
const formLoading = ref(false);

/** 表单校验规则 */
const rules = {
  name: [{ required: true, message: "请输入映射名称", trigger: "blur" }],
  localPort: [
    { required: true, message: "请输入本地端口", trigger: "blur" },
    { type: "number", min: 1, max: 65535, message: "端口必须在 1 - 65535 之间", trigger: "blur" },
  ],
  mode: [{ required: true, message: "请选择隧道模式", trigger: "change" }],
};

/* ==================== SSE 实时流 ==================== */

/** SSE 连接（携带审计 Header） */
let sseClient: SseClient | null = null;

function connectSSE() {
  if (sseClient) {
    sseClient.close();
    sseClient = null;
  }
  sseClient = http().get(api.value.streamUrl).sse({
    onMessage: (event) => {
      if (Array.isArray(event.data)) {
        list.value = event.data as TunnelView[];
        // 保持选中的行不闪烁
        if (selected.value) {
          const current = selected.value;
          const updated = list.value.find((r) => r.id === current.id);
          if (updated) {
            selected.value = updated;
          } else {
            selected.value = null;
          }
        }
      }
    },
    onError: (err) => {
      console.warn("[tunnel] SSE 错误", err);
    },
    onOpen: () => {
      console.log("[tunnel] SSE 连接已建立");
    },
    reconnect: true,
  });
}

onMounted(() => {
  connectSSE();
});

onBeforeUnmount(() => {
  sseClient?.close();
  sseClient = null;
});

/* ==================== 操作 ==================== */

function openCreate() {
  selected.value = null;
  formModel.value = JSON.parse(JSON.stringify(emptyForm));
  drawerVisible.value = true;
}

function openEdit(row: TunnelView) {
  selected.value = row;
  formModel.value = { ...row };
  drawerVisible.value = true;
}

function createTunnelRecord(model: TunnelRecord) {
  return api.value.create(model);
}

function updateTunnelRecord(id: string, model: TunnelRecord) {
  return api.value.update(id, model);
}

/** 行级操作忙碌态：同一行操作进行中时禁止重复触发 */
const rowBusy = ref<Record<string, boolean>>({});

/** 统一执行行操作：失败给出提示（最新状态由 SSE 回推），进行中防重入 */
async function runRowAction(id: string, action: () => Promise<unknown>, successText: string) {
  if (rowBusy.value[id]) return;
  rowBusy.value = { ...rowBusy.value, [id]: true };
  try {
    await action();
    ElMessage.success(successText);
  } catch (e) {
    ElMessage.error((e as Error)?.message ?? "操作失败");
  } finally {
    rowBusy.value = { ...rowBusy.value, [id]: false };
  }
}

function deleteTunnelRecord(id: string) {
  return runRowAction(id, () => api.value.delete(id), "删除成功");
}

function startTunnelRecord(id: string) {
  return runRowAction(id, () => api.value.start(id), "已启动");
}

function stopTunnelRecord(id: string) {
  return runRowAction(id, () => api.value.stop(id), "已停止");
}

function onFormSubmit() {
  formRef.value!.validate((valid) => {
    if (!valid) return;
    formLoading.value = true;
    const done = selected.value
      ? updateTunnelRecord(selected.value.id, formModel.value).then(() => {
          ElMessage.success("更新成功");
          drawerVisible.value = false;
        })
      : createTunnelRecord(formModel.value).then(() => {
          ElMessage.success("创建成功");
          drawerVisible.value = false;
        });
    done
      .catch((e: unknown) => {
        ElMessage.error((e as Error)?.message ?? "保存失败");
      })
      .finally(() => {
        formLoading.value = false;
      });
  });
}

function onFormCancel() {
  drawerVisible.value = false;
  formRef.value?.resetFields();
}

function onRowClick(row: TunnelView) {
  selected.value = row;
}

</script>

<template>
  <div class="tunnel-workbench">
    <!-- 顶部栏 -->
    <div class="tunnel-header">
      <div class="tunnel-header-left">
        <h2 class="tunnel-header-title">隧道列表</h2>
        <ReTag :type="list.some((t) => t.running) ? 'success' : 'info'" size="default">
          总计 {{ list.length }} · 在线 {{ list.filter((t) => t.running).length }}
        </ReTag>
      </div>
      <div class="tunnel-header-right">
        <ReButton :icon="Refresh" plain size="small" @click="connectSSE" title="重新连接 SSE">刷新</ReButton>
        <ReButton :icon="MagicStick" plain size="small" @click="openCreate">新建隧道</ReButton>
      </div>
    </div>

    <!-- 表格 -->
    <ReTable
      :data="list"
      :border="false"
      style="width: 100%"
      :default-sort="{ prop: 'createdAt', order: 'descending' }"
      :config="{ pagination: { enable: false }, toolbar: { enable: false } }"
      @row-click="onRowClick"
    >
      <ReTableColumn prop="id" label="ID" width="180" />
      <ReTableColumn prop="name" label="名称" width="140" />
      <ReTableColumn prop="localPort" label="本地端口" width="120" sortable />
      <ReTableColumn prop="mode" label="模式" width="100" />
      <ReTableColumn prop="domain" label="域名" min-width="200" show-overflow-tooltip />
      <ReTableColumn prop="publicUrls" label="公网地址" min-width="240" show-overflow-tooltip>
        <template #default="{ row }">
          <div v-if="row.publicUrls.length">
            <ReTag
              v-for="url in row.publicUrls.slice(0, 2)"
              :key="url"
              size="small"
              class="mr-4"
              type="success"
            >
              {{ url }}
            </ReTag>
            <ReTag v-if="row.publicUrls.length > 2" size="small">+{{ row.publicUrls.length - 2 }}</ReTag>
          </div>
          <span v-else class="text-gray-400">未分配</span>
        </template>
      </ReTableColumn>
      <ReTableColumn prop="running" label="状态" width="100" sortable>
        <template #default="{ row }">
          <ReTag :type="row.running ? 'success' : 'info'" size="small">
            {{ row.running ? "运行中" : "已停止" }}
          </ReTag>
        </template>
      </ReTableColumn>
      <ReTableColumn prop="error" label="错误信息" min-width="180" show-overflow-tooltip>
        <template #default="{ row }">
          <span v-if="row.error" class="text-red-500">{{ row.error }}</span>
        </template>
      </ReTableColumn>
      <ReTableColumn label="操作" width="200" fixed="right">
        <template #default="{ row }">
          <el-popconfirm
            :title="row.running ? '确定要停止该隧道吗？' : '确定要启动该隧道吗？'"
            @confirm="row.running ? stopTunnelRecord(row.id) : startTunnelRecord(row.id)"
          >
            <template #reference>
              <ReButton size="small" :type="row.running ? 'danger' : 'success'" plain :loading="rowBusy[row.id]">
                {{ row.running ? "停止" : "启动" }}
              </ReButton>
            </template>
          </el-popconfirm>
          <ReButton size="small" plain @click="openEdit(row as TunnelView)">编辑</ReButton>
          <el-popconfirm title="确定要删除该隧道吗？" @confirm="deleteTunnelRecord(row.id)">
            <template #reference>
              <ReButton size="small" type="danger" plain :loading="rowBusy[row.id]">删除</ReButton>
            </template>
          </el-popconfirm>
        </template>
      </ReTableColumn>
    </ReTable>

    <!-- 新建/编辑抽屉 -->
    <el-drawer v-model="drawerVisible" :title="drawerTitle" size="520">
      <el-form ref="formRef" :model="formModel" :rules="rules" label-width="100" class="tunnel-form">
        <ReFormItem label="名称">
          <ElInput v-model="formModel.name" placeholder="必填" />
        </ReFormItem>

        <ReFormItem label="本地端口">
          <ElInput v-model.number="formModel.localPort" type="number" placeholder="如 8080" />
        </ReFormItem>

        <ReFormItem label="模式">
          <ElSelect v-model="formModel.mode" placeholder="选择模式">
            <template v-if="props.provider === 'ngrok'">
              <ReOption label="HTTP 转发" value="http" />
              <ReOption label="TCP 转发" value="tcp" />
              <ReOption label="TLS 隧道" value="tls" />
            </template>
            <template v-else>
              <ReOption label="Quick Tunnel (免账号)" value="quick" />
              <ReOption label="Named Tunnel (需 Token)" value="named" />
            </template>
          </ElSelect>
        </ReFormItem>

        <template v-if="formModel.mode === 'http' || formModel.mode === 'tls'">
          <ReFormItem label="域名">
            <ElInput v-model="formModel.domain" placeholder="可选" />
          </ReFormItem>
          <ReFormItem label="Basic 认证">
            <ElInput v-model="formModel.basicAuth" placeholder="user:password" />
          </ReFormItem>
        </template>

        <template v-if="formModel.mode === 'tcp'">
          <ReFormItem label="远程地址">
            <ElInput v-model="formModel.remoteAddress" placeholder="如 1.tcp.ngrok.io:20000" />
          </ReFormItem>
        </template>

        <template v-if="props.provider === 'cloudflared'">
          <ReFormItem label="Token">
            <ElInput v-model="formModel.token" placeholder="Zero Trust 隧道 Token（可选）" />
          </ReFormItem>
        </template>

        <ReFormItem label="自动启动">
          <ElSwitch v-model="formModel.autoStart" />
        </ReFormItem>

        <ReFormItem label="启用">
          <ElSwitch v-model="formModel.enabled" />
        </ReFormItem>

        <ReFormItem label="备注">
          <ElInput v-model="formModel.remark" type="textarea" />
        </ReFormItem>

        <div class="form-actions">
          <ElButton @click="onFormCancel">取消</ElButton>
          <ElButton type="primary" :loading="formLoading" @click="onFormSubmit">保存</ElButton>
        </div>
      </el-form>
    </el-drawer>
  </div>
</template>

<style scoped>
.tunnel-workbench {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--el-bg-color);
}

.tunnel-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 20px 0;
}

.tunnel-header-left {
  display: flex;
  align-items: center;
  gap: 16px;

  .tunnel-header-title {
    margin: 0;
    font-size: 20px;
    font-weight: 600;
  }
}

.tunnel-header-right {
  display: flex;
  align-items: center;
  gap: 8px;
}

.text-gray-400 {
  color: var(--el-text-color-secondary);
}

.mr-4 {
  margin-right: 8px;
}

.form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 24px;
}

:deep(.tunnel-form) {
  .el-form-item {
    margin-bottom: 20px;
  }
}
</style>
