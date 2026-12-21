<!--
  Meta2D 组态设计器。

  左侧图元与绑定面板 / 中间画布 / 右侧属性与遥测。画布由 @meta2d/core 的
  <le5le-meta2d> 自定义元素承载（内核 4 个 module Worker 由 vite 直接处理），
  本页只负责：加载工程 → open() 打开图纸 → 绑定面板读写 → 遥测回填图元 → 保存/发布。

  @author CH
  @since 4.0.0.51
-->
<template>
  <div class="m2d-studio">
    <!-- 顶部工具条：工程信息 + 全局动作 -->
    <div class="m2d-bar">
      <div class="m2d-bar__title">
        <ReButton layout="square" icon="ArrowLeft" tip="返回工程列表" aria-label="返回工程列表" @click="goBack" />
        <span class="m2d-bar__name">{{ project?.meta2dProjectName || "未命名工程" }}</span>
        <ReTag v-if="dirty" type="warning" size="small">未保存</ReTag>
        <ReTag v-if="project?.meta2dProjectPublishVersion" type="success" size="small">
          已发布 v{{ project.meta2dProjectPublishVersion }}
        </ReTag>
        <span class="m2d-bar__meta">
          图元 {{ penCount }} · 数据源 {{ datasourceLabel }} · 凭据
          {{ telemetryState === "ok" ? "正常" : telemetryState === "error" ? "失败" : "未读取" }}
        </span>
      </div>
      <div class="m2d-bar__actions">
        <ReButton icon="Refresh" :loading="loading" @click="reloadCanvas">重新加载</ReButton>
        <ReButton icon="Download" @click="exportJson">导出 JSON</ReButton>
        <ReButton icon="Picture" @click="exportPng">导出 PNG</ReButton>
        <ReButton icon="Promotion" :disabled="!project" @click="onPublish">发布</ReButton>
        <ReButton type="primary" icon="DocumentChecked" :loading="saving" @click="onSave">保存</ReButton>
      </div>
    </div>

    <div class="m2d-body">
      <!-- 左栏：图元库 + 绑定列表 -->
      <aside class="m2d-side">
        <ReCard title="图元库" :is-flex="false">
          <div class="m2d-pens">
            <button
              v-for="item in penPalette"
              :key="item.type"
              class="m2d-pen"
              type="button"
              :title="item.hint"
              @click="addPen(item)"
            >
              {{ item.label }}
            </button>
          </div>
          <p class="m2d-hint">点击图元添加到画布中心；画布内可拖拽、缩放与连线。</p>
        </ReCard>

        <ReCard title="图元绑定" :is-flex="false">
          <div class="m2d-bind">
            <div class="m2d-bind__target">
              <span>当前图元</span>
              <strong>{{ activePen ? (activePen.text || activePen.name || activePen.id) : "未选中" }}</strong>
            </div>
            <ReSelect
              v-model="draft.mode"
              :options="modeOptions"
              placeholder="绑定模式"
              class="m2d-field"
            />
            <ReSelect
              v-model="draft.key"
              :options="telemetryOptions"
              :loading="telemetryLoading"
              filterable
              allow-create
              default-first-option
              placeholder="数据点（可手填键名）"
              class="m2d-field"
            />
            <ReSelect
              v-model="draft.property"
              :options="propertyOptions"
              placeholder="写入属性"
              class="m2d-field"
            />
            <ReInput v-model="draft.unit" placeholder="单位（可空）" class="m2d-field" />
            <ReInput
              v-if="draft.mode === 'rpc'"
              v-model="draft.rpcMethod"
              placeholder="RPC 方法名"
              class="m2d-field"
            />
            <div class="m2d-bind__actions">
              <ReButton
                type="primary"
                icon="Plus"
                :disabled="!activePen || !draft.key"
                @click="addBinding"
              >
                添加绑定
              </ReButton>
            </div>
          </div>

          <div class="m2d-bind-list">
            <div v-if="!bindings.length" class="m2d-empty">该工程还没有绑定</div>
            <div v-for="row in bindings" :key="row.meta2dBindingPenId + '|' + row.meta2dBindingKey" class="m2d-bind-row">
              <div class="m2d-bind-row__main">
                <ReTag size="small" :type="row.meta2dBindingMode === 'rpc' ? 'warning' : 'info'">
                  {{ row.meta2dBindingMode === "rpc" ? "RPC" : "遥测" }}
                </ReTag>
                <span class="m2d-bind-row__pen">{{ row.meta2dBindingPenName || row.meta2dBindingPenId }}</span>
                <code class="m2d-bind-row__key">{{ row.meta2dBindingKey }}</code>
                <span class="m2d-bind-row__prop">→ {{ row.meta2dBindingProperty || "text" }}</span>
                <span v-if="latestOf(row.meta2dBindingKey)" class="m2d-bind-row__value">
                  {{ latestOf(row.meta2dBindingKey) }}
                </span>
              </div>
              <ReButton
                layout="square"
                type="danger"
                icon="Delete"
                tip="删除绑定"
                aria-label="删除绑定"
                @click="removeBinding(row)"
              />
            </div>
          </div>
          <div class="m2d-bind__footer">
            <ReButton icon="Select" :loading="telemetryLoading" @click="loadTelemetry">读取遥测</ReButton>
            <ReButton icon="Refresh" :disabled="!bindings.length" @click="applyTelemetry">回填图元</ReButton>
            <ReButton type="primary" icon="Upload" :loading="savingBindings" :disabled="!project" @click="saveBindings">
              保存绑定
            </ReButton>
          </div>
        </ReCard>
      </aside>

      <!-- 中间：画布 -->
      <section class="m2d-canvas-wrap">
        <le5le-meta2d ref="canvasRef" class="m2d-canvas" />
        <div v-if="canvasError" class="m2d-canvas__error">
          <ReErrorState :title="canvasError" description="画布内核未能初始化，请检查浏览器是否支持 OffscreenCanvas 与 module Worker。" />
        </div>
        <div v-if="!projectId" class="m2d-canvas__error">
          <ReErrorState title="缺少工程 ID" description="请从「组态工程」列表进入设计器。" />
        </div>
      </section>

      <!-- 右栏：属性 + 遥测 -->
      <aside class="m2d-side m2d-side--right">
        <ReCard title="图元属性" :is-flex="false">
          <div v-if="!activePen" class="m2d-empty">画布中选中一个图元</div>
          <template v-else>
            <ReInput v-model="penDraft.text" placeholder="显示文本" class="m2d-field" @change="commitPenText" />
            <ReInput v-model="penDraft.name" placeholder="图元名称" class="m2d-field" />
            <div class="m2d-prop-grid">
              <label class="m2d-prop">
                <span>X</span>
                <ReInputNumber v-model="penDraft.x" @change="commitPenGeometry" />
              </label>
              <label class="m2d-prop">
                <span>Y</span>
                <ReInputNumber v-model="penDraft.y" @change="commitPenGeometry" />
              </label>
              <label class="m2d-prop">
                <span>宽</span>
                <ReInputNumber v-model="penDraft.width" @change="commitPenGeometry" />
              </label>
              <label class="m2d-prop">
                <span>高</span>
                <ReInputNumber v-model="penDraft.height" @change="commitPenGeometry" />
              </label>
            </div>
          </template>
        </ReCard>

        <ReCard title="实时遥测" :is-flex="false">
          <div class="m2d-tele">
            <div class="m2d-tele__toolbar">
              <ReSelect
                v-model="telemetryDatasourceId"
                :options="datasourceSelectOptions"
                placeholder="选择数据源"
                class="m2d-field"
              />
              <ReButton icon="Refresh" :loading="telemetryLoading" @click="loadTelemetry">读取</ReButton>
            </div>
            <div v-if="telemetryError" class="m2d-error">{{ telemetryError }}</div>
            <div v-else-if="!telemetry.length" class="m2d-empty">
              {{ telemetryLoaded ? "该数据源当前没有上报数据" : "尚未读取" }}
            </div>
            <table v-else class="m2d-tele-table">
              <thead>
                <tr>
                  <th>数据点</th>
                  <th>读数</th>
                  <th>时间</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="point in telemetry" :key="point.key">
                  <td :title="point.name || point.key">{{ point.name || point.key }}</td>
                  <td class="m2d-num">{{ point.value ?? "—" }}<small v-if="point.unit"> {{ point.unit }}</small></td>
                  <td class="m2d-dim">{{ point.timestamp || "—" }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </ReCard>

        <ReCard title="RPC 控制" :is-flex="false">
          <div class="m2d-rpc">
            <ReInput v-model="rpcForm.method" placeholder="方法名，如 setState" class="m2d-field" />
            <ReInput v-model="rpcForm.params" placeholder='参数 JSON，如 {"value":1}' class="m2d-field" />
            <ReButton type="primary" icon="Position" :loading="rpcLoading" @click="sendRpcCommand">下发</ReButton>
            <div v-if="rpcResult" class="m2d-rpc__result" :class="{ 'is-error': !rpcResult.success }">
              {{ rpcResult.message }}
            </div>
          </div>
        </ReCard>
      </aside>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import ReButton from "@repo/ui/re-button";
import ReCard from "@repo/ui/re-card";
import ReErrorState from "@repo/ui/re-error-state";
import ReInput from "@repo/ui/re-input";
import ReInputNumber from "@repo/ui/re-input-number";
import ReSelect from "@repo/ui/re-select";
import ReTag from "@repo/ui/re-tag";
import { msgError, msgSuccess, msgWarning } from "@repo/core";
import type { Meta2d, Meta2dData, Pen } from "@meta2d/core";
import {
  datasourceOptions,
  fetchTelemetry,
  getProject,
  listBindings,
  publishProject,
  replaceBindings,
  saveProject,
  sendRpc,
} from "../api/meta2dApi";
import type { Meta2dBinding, Meta2dDatasource, Meta2dProject, Meta2dRpcResult, Meta2dTelemetryPoint } from "../api/types";

/** 路由 */
const route = useRoute();
/** 路由跳转 */
const router = useRouter();

/** 工程 ID（来自路由参数） */
const projectId = computed(() => String(route.params.projectId ?? ""));

/** 画布元素引用 */
const canvasRef = ref<HTMLElement | null>(null);
/** Meta2d 实例（挂载后从自定义元素取得） */
let meta2d: Meta2d | null = null;

/** 当前工程 */
const project = ref<Meta2dProject | null>(null);
/** 图纸是否有未保存改动 */
const dirty = ref(false);
/** 保存中 */
const saving = ref(false);
/** 保存绑定中 */
const savingBindings = ref(false);
/** 画布加载中 */
const loading = ref(false);
/** 画布初始化错误 */
const canvasError = ref("");
/** 画布图元数 */
const penCount = ref(0);
/** 当前选中图元 */
const activePen = ref<Pen | null>(null);

/** 图元绑定 */
const bindings = ref<Meta2dBinding[]>([]);
/** 数据源清单 */
const datasources = ref<Meta2dDatasource[]>([]);
/** 遥测读取所用的数据源 ID */
const telemetryDatasourceId = ref("");
/** 遥测数据 */
const telemetry = ref<Meta2dTelemetryPoint[]>([]);
/** 遥测是否已读取过一次（区分空态与未读取） */
const telemetryLoaded = ref(false);
/** 遥测读取中 */
const telemetryLoading = ref(false);
/** 遥测错误（后端业务错误原文） */
const telemetryError = ref("");
/** 遥测状态：idle / ok / error */
const telemetryState = ref<"idle" | "ok" | "error">("idle");

/** 绑定草稿 */
const draft = reactive({
  mode: "telemetry" as "telemetry" | "rpc",
  key: "",
  property: "text",
  unit: "",
  rpcMethod: "",
});

/** 图元属性草稿 */
const penDraft = reactive({
  text: "",
  name: "",
  x: 0,
  y: 0,
  width: 0,
  height: 0,
});

/** RPC 表单 */
const rpcForm = reactive({ method: "", params: "" });
/** RPC 下发中 */
const rpcLoading = ref(false);
/** RPC 结果 */
const rpcResult = ref<Meta2dRpcResult | null>(null);

/** 图元库（内置 SVG 图元，meta2d 内核已注册） */
const penPalette = [
  { type: "rectangle", label: "矩形", hint: "通用容器 / 设备外框" },
  { type: "circle", label: "圆形", hint: "指示灯 / 状态点" },
  { type: "diamond", label: "菱形", hint: "判断 / 阀门" },
  { type: "hexagon", label: "六边形", hint: "泵 / 执行器" },
  { type: "cloud", label: "云", hint: "云端 / 外部系统" },
  { type: "people", label: "人", hint: "操作员 / 人员" },
  { type: "text", label: "文本", hint: "数值标签（常用遥测载体）" },
];

/** 绑定模式选项 */
const modeOptions = [
  { label: "遥测（读）", value: "telemetry" },
  { label: "RPC（写）", value: "rpc" },
];

/** 图元属性选项（可写入的字段） */
const propertyOptions = [
  { label: "文本 text", value: "text" },
  { label: "文本颜色 textColor", value: "textColor" },
  { label: "背景色 background", value: "background" },
  { label: "进度 progress", value: "progress" },
  { label: "图片 image", value: "image" },
];

/** 数据源下拉选项 */
const datasourceSelectOptions = computed(() =>
  datasources.value.map((item) => ({
    label: `${item.meta2dDatasourceName}（${item.meta2dDatasourceType}）`,
    value: item.meta2dDatasourceId ?? "",
  })),
);

/** 数据点下拉选项（来自最近一次遥测） */
const telemetryOptions = computed(() =>
  telemetry.value.map((point) => ({
    label: `${point.name || point.key}${point.value ? ` = ${point.value}` : ""}`,
    value: point.key,
  })),
);

/** 工程数据源的展示名 */
const datasourceLabel = computed(() => {
  const id = project.value?.meta2dProjectDatasourceId;
  if (!id) {
    return "未绑定";
  }
  const hit = datasources.value.find((item) => item.meta2dDatasourceId === id);
  return hit ? hit.meta2dDatasourceName : id;
});

/**
 * 取某个数据点的最新读数（供绑定列表展示）。
 *
 * @param key 数据点标识
 * @returns 读数文本，未命中返回空串
 */
function latestOf(key: string): string {
  const point = telemetry.value.find((item) => item.key === key);
  return point?.value ?? "";
}

/** 返回工程列表 */
function goBack(): void {
  void router.push("/meta2d/projects");
}

/**
 * 等待画布内核就绪并取到实例。
 *
 * <p>自定义元素在挂载后异步初始化（4 个 Worker + 主题样式），
 * 必须等 {@code ready} 再 open()，否则图纸会被随后的初始化覆盖。</p>
 */
async function waitForCanvas(): Promise<Meta2d | null> {
  const el = canvasRef.value as (HTMLElement & { ready?: Promise<void> }) | null;
  if (!el) {
    return null;
  }
  if (el.ready) {
    await el.ready;
  }
  return el as unknown as Meta2d;
}

/**
 * 打开画布（按工程 JSON）。
 *
 * @param data 画布数据
 */
function openCanvas(data: Meta2dData): void {
  if (!meta2d) {
    return;
  }
  meta2d.open(data);
  penCount.value = data.pens?.length ?? 0;
}

/** 重新加载：从后端取图纸并 open */
async function reloadCanvas(): Promise<void> {
  if (!projectId.value) {
    return;
  }
  loading.value = true;
  try {
    const detail = await getProject(projectId.value);
    project.value = detail;
    let data: Meta2dData = { pens: [] };
    if (detail.meta2dProjectData) {
      try {
        data = JSON.parse(detail.meta2dProjectData) as Meta2dData;
      } catch {
        msgError("画布 JSON 解析失败，已按空画布打开");
      }
    }
    openCanvas(data);
    dirty.value = false;
    msgSuccess("画布已加载");
  } catch (e) {
    msgError(e instanceof Error ? e.message : "加载工程失败");
  } finally {
    loading.value = false;
  }
}

/** 序列化当前画布 */
function currentData(): Meta2dData | null {
  // 必须用 getData()：内核 open 后 1 秒会清空 data.pens（penMap 才是实时数据），
  // 直接 JSON.stringify(meta2d.data) 会存出一张没有图元的空图纸。
  return meta2d ? meta2d.getData() : null;
}

/** 保存工程 */
async function onSave(): Promise<void> {
  if (!project.value) {
    msgWarning("工程尚未加载");
    return;
  }
  const data = currentData();
  saving.value = true;
  try {
    const saved = await saveProject({
      meta2dProjectId: project.value.meta2dProjectId,
      meta2dProjectName: project.value.meta2dProjectName,
      meta2dProjectCategory: project.value.meta2dProjectCategory,
      meta2dProjectRemark: project.value.meta2dProjectRemark,
      meta2dProjectDatasourceId: project.value.meta2dProjectDatasourceId,
      meta2dProjectWidth: data?.width,
      meta2dProjectHeight: data?.height,
      meta2dProjectData: data ? JSON.stringify(data) : null,
    });
    project.value = { ...project.value, ...saved };
    dirty.value = false;
    penCount.value = data?.pens?.length ?? penCount.value;
    msgSuccess("已保存");
  } catch (e) {
    msgError(e instanceof Error ? e.message : "保存失败");
  } finally {
    saving.value = false;
  }
}

/** 发布工程 */
async function onPublish(): Promise<void> {
  if (!project.value) {
    return;
  }
  if (dirty.value) {
    msgWarning("有未保存改动，请先保存再发布");
    return;
  }
  try {
    const published = await publishProject(project.value.meta2dProjectId);
    project.value = { ...project.value, ...published };
    msgSuccess(`已发布 v${published.meta2dProjectPublishVersion}`);
  } catch (e) {
    msgError(e instanceof Error ? e.message : "发布失败");
  }
}

/** 导出 JSON（浏览器下载） */
function exportJson(): void {
  const data = currentData();
  if (!data) {
    return;
  }
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${project.value?.meta2dProjectName || "meta2d"}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * 导出 PNG。
 *
 * <p>内核的 {@code toPng} 走 renderWorker 离屏回读，回调给的是 ArrayBuffer，
 * 由本页转 Blob 下载；失败时给出可读提示而不是静默无反应。</p>
 */
function exportPng(): void {
  if (!meta2d) {
    return;
  }
  // 内核 toPng 是回调式 API（回调给 ArrayBuffer），只调一次；失败给出可读提示而不是静默。
  meta2d.toPng({}, (buffer: ArrayBuffer, error?: string) => {
    if (error || !buffer) {
      msgError(error || "导出 PNG 失败");
      return;
    }
    const blob = new Blob([buffer], { type: "image/png" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${project.value?.meta2dProjectName || "meta2d"}.png`;
    link.click();
    URL.revokeObjectURL(url);
  });
}

/**
 * 添加图元到画布中心。
 *
 * @param item 图元定义
 */
function addPen(item: { type: string; label: string }): void {
  if (!meta2d) {
    return;
  }
  const rect = meta2d.getBoundingClientRect();
  const width = item.type === "text" ? 120 : 140;
  const height = item.type === "text" ? 40 : 100;
  const pen = {
    id: `${item.type}-${Date.now().toString(36)}`,
    name: item.label,
    type: item.type,
    x: Math.round(rect.width / 2 - width / 2),
    y: Math.round(rect.height / 2 - height / 2),
    width,
    height,
    text: item.type === "text" ? "0" : item.label,
    textAlign: "center",
    textVerticalAlign: "middle",
  } as unknown as Pen;
  void meta2d.addPens([pen]);
  penCount.value += 1;
  dirty.value = true;
}

/**
 * 同步选中图元的属性草稿。
 *
 * @param pen 选中的图元
 */
function syncPenDraft(pen: Pen | null): void {
  penDraft.text = String(pen?.text ?? "");
  penDraft.name = String(pen?.name ?? "");
  penDraft.x = Number(pen?.x ?? 0);
  penDraft.y = Number(pen?.y ?? 0);
  penDraft.width = Number(pen?.width ?? 0);
  penDraft.height = Number(pen?.height ?? 0);
}

/**
 * 提交图元文本到画布。
 */
function commitPenText(): void {
  if (!meta2d || !activePen.value) {
    return;
  }
  meta2d.setValue({ id: String(activePen.value.id), text: penDraft.text });
  dirty.value = true;
}

/**
 * 提交图元几何到画布。
 */
function commitPenGeometry(): void {
  if (!meta2d || !activePen.value) {
    return;
  }
  meta2d.setValue({
    id: String(activePen.value.id),
    x: penDraft.x,
    y: penDraft.y,
    width: penDraft.width,
    height: penDraft.height,
  });
  dirty.value = true;
}

/** 读取数据源清单 */
async function loadDatasources(): Promise<void> {
  try {
    datasources.value = await datasourceOptions();
    if (!telemetryDatasourceId.value) {
      telemetryDatasourceId.value =
        project.value?.meta2dProjectDatasourceId ?? datasources.value[0]?.meta2dDatasourceId ?? "";
    }
  } catch (e) {
    msgError(e instanceof Error ? e.message : "读取数据源失败");
  }
}

/**
 * 读取遥测。
 *
 * <p>后端把「依赖未装配 / 凭据缺失 / 远端不可达」翻成 {@code success=false} 的业务错误，
 * 这里原样展示给用户——「连不上」不能被显示成「没有数据」。</p>
 */
async function loadTelemetry(): Promise<void> {
  const id = telemetryDatasourceId.value || project.value?.meta2dProjectDatasourceId || "";
  if (!id) {
    msgWarning("未选择数据源");
    return;
  }
  telemetryLoading.value = true;
  telemetryError.value = "";
  try {
    telemetry.value = await fetchTelemetry(id);
    telemetryLoaded.value = true;
    telemetryState.value = "ok";
    const points = telemetry.value.length;
    msgSuccess(points ? `已读取 ${points} 个数据点` : "数据源当前没有上报数据");
  } catch (e) {
    telemetryError.value = e instanceof Error ? e.message : "读取遥测失败";
    telemetryLoaded.value = true;
    telemetryState.value = "error";
    telemetry.value = [];
  } finally {
    telemetryLoading.value = false;
  }
}

/**
 * 把遥测回填到图元（按绑定规则写属性）。
 *
 * <p>只在读到对应键时改写；缺键保持原值，避免把「这次没上报」写成空字符串。</p>
 */
function applyTelemetry(): void {
  if (!meta2d) {
    return;
  }
  const values = new Map(telemetry.value.map((point) => [point.key, point.value ?? ""]));
  let applied = 0;
  for (const row of bindings.value) {
    if (row.meta2dBindingMode !== "telemetry") {
      continue;
    }
    const raw = values.get(row.meta2dBindingKey);
    if (raw === undefined) {
      continue;
    }
    const property = row.meta2dBindingProperty || "text";
    const value = property === "progress" ? Number(raw) : row.meta2dBindingUnit ? `${raw}${row.meta2dBindingUnit}` : raw;
    meta2d.setValue({ id: row.meta2dBindingPenId, [property]: value });
    applied += 1;
  }
  if (applied) {
    dirty.value = true;
    msgSuccess(`已回填 ${applied} 个图元`);
  } else {
    msgWarning("没有可回填的绑定（先读取遥测或检查数据点）");
  }
}

/** 添加绑定 */
function addBinding(): void {
  const pen = activePen.value;
  if (!pen) {
    msgWarning("请先在画布中选中图元");
    return;
  }
  const exists = bindings.value.some(
    (row) => row.meta2dBindingPenId === pen.id && row.meta2dBindingKey === draft.key && row.meta2dBindingMode === draft.mode,
  );
  if (exists) {
    msgWarning("该图元已绑定同一数据点");
    return;
  }
  bindings.value.push({
    meta2dBindingPenId: String(pen.id),
    meta2dBindingPenName: String(pen.text || pen.name || pen.id),
    meta2dBindingMode: draft.mode,
    meta2dBindingKey: draft.key,
    meta2dBindingProperty: draft.property,
    meta2dBindingUnit: draft.unit || null,
    meta2dBindingRpcMethod: draft.mode === "rpc" ? draft.rpcMethod || null : null,
    meta2dBindingSort: bindings.value.length,
  });
}

/**
 * 删除绑定。
 *
 * @param row 目标绑定
 */
function removeBinding(row: Meta2dBinding): void {
  bindings.value = bindings.value.filter((item) => item !== row);
}

/** 保存绑定（全量替换） */
async function saveBindings(): Promise<void> {
  if (!project.value) {
    return;
  }
  savingBindings.value = true;
  try {
    const count = await replaceBindings(project.value.meta2dProjectId, bindings.value);
    msgSuccess(`已保存 ${count} 条绑定`);
  } catch (e) {
    msgError(e instanceof Error ? e.message : "保存绑定失败");
  } finally {
    savingBindings.value = false;
  }
}

/** 下发 RPC 控制命令 */
async function sendRpcCommand(): Promise<void> {
  const id = telemetryDatasourceId.value || project.value?.meta2dProjectDatasourceId || "";
  if (!id) {
    msgWarning("未选择数据源");
    return;
  }
  if (!rpcForm.method.trim()) {
    msgWarning("请填写 RPC 方法名");
    return;
  }
  let params: unknown = {};
  if (rpcForm.params.trim()) {
    try {
      params = JSON.parse(rpcForm.params);
    } catch {
      msgError("参数不是合法 JSON");
      return;
    }
  }
  rpcLoading.value = true;
  rpcResult.value = null;
  try {
    const result = await sendRpc(id, rpcForm.method.trim(), params);
    rpcResult.value = result;
    if (result.success) {
      msgSuccess(result.message || "已下发");
    } else {
      msgError(result.message || "下发失败");
    }
  } catch (e) {
    const message = e instanceof Error ? e.message : "下发失败";
    rpcResult.value = { success: false, message };
    msgError(message);
  } finally {
    rpcLoading.value = false;
  }
}

/**
 * 挂载画布：等 ready → 取实例 → 订阅事件 → 打开图纸。
 */
async function mountCanvas(): Promise<void> {
  try {
    const instance = await waitForCanvas();
    if (!instance) {
      canvasError.value = "画布元素未挂载";
      return;
    }
    meta2d = instance;
    const emitter = instance.emitter as { on?: (name: string, handler: (...args: unknown[]) => void) => void } | undefined;
    emitter?.on?.("active", (pens: unknown) => {
      const list = Array.isArray(pens) ? (pens as Pen[]) : [];
      activePen.value = list.length ? list[list.length - 1] : null;
      syncPenDraft(activePen.value);
    });
    emitter?.on?.("patch", () => {
      dirty.value = true;
      // penMap 是实时数据源（data.pens 在 open 后会被内核清空）。
      penCount.value = instance.penMap?.size ?? penCount.value;
    });
    await reloadCanvas();
  } catch (e) {
    canvasError.value = e instanceof Error ? e.message : "画布初始化失败";
  }
}

onMounted(async () => {
  await loadDatasources();
  await mountCanvas();
});

onBeforeUnmount(() => {
  // 内核在元素卸载时自行 dispose（disconnectedCallback），这里只断开引用避免泄漏。
  meta2d = null;
  activePen.value = null;
});

watch(
  () => project.value?.meta2dProjectDatasourceId,
  (id) => {
    if (id && !telemetryDatasourceId.value) {
      telemetryDatasourceId.value = id;
    }
  },
);
</script>

<style scoped>
.m2d-studio {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  gap: 0;
}

.m2d-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border-base);
  background: var(--bg-surface);
  flex: 0 0 auto;
}

.m2d-bar__title {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.m2d-bar__name {
  font-weight: 600;
  font-size: 15px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 320px;
}

.m2d-bar__meta {
  color: var(--text-secondary);
  font-size: 12px;
  white-space: nowrap;
}

.m2d-bar__actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}

.m2d-body {
  flex: 1 1 auto;
  min-height: 0;
  display: grid;
  grid-template-columns: 300px minmax(0, 1fr) 320px;
  gap: 8px;
  padding: 8px;
  overflow: hidden;
}

.m2d-side {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
  overflow-y: auto;
}

.m2d-canvas-wrap {
  position: relative;
  min-height: 0;
  min-width: 0;
  border: 1px solid var(--border-base);
  border-radius: var(--radius-base);
  background: var(--bg-container);
  overflow: hidden;
}

.m2d-canvas {
  display: block;
  width: 100%;
  height: 100%;
}

.m2d-canvas__error {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: var(--bg-container);
}

.m2d-pens {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
}

.m2d-pen {
  padding: 8px 4px;
  font-size: 12px;
  border: 1px solid var(--border-base);
  border-radius: var(--radius-base);
  background: var(--bg-container);
  color: var(--text-primary);
  cursor: pointer;
  transition: border-color var(--ease-out), background var(--ease-out);
}

.m2d-pen:hover {
  border-color: var(--brand-500);
  background: var(--bg-hover);
}

.m2d-hint {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--text-secondary);
}

.m2d-field {
  width: 100%;
}

.m2d-bind {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.m2d-bind__target {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  color: var(--text-secondary);
  padding: 4px 0;
}

.m2d-bind__target strong {
  color: var(--text-primary);
  font-weight: 600;
  max-width: 170px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.m2d-bind__actions {
  display: flex;
  justify-content: flex-end;
}

.m2d-bind__footer {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
  margin-top: 8px;
  flex-wrap: wrap;
}

.m2d-bind-list {
  margin-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 240px;
  overflow-y: auto;
}

.m2d-bind-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 4px 6px;
  border: 1px solid var(--border-base);
  border-radius: var(--radius-base);
}

.m2d-bind-row__main {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: 12px;
}

.m2d-bind-row__pen {
  max-width: 90px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.m2d-bind-row__key {
  font-family: var(--font-mono);
  color: var(--text-secondary);
}

.m2d-bind-row__prop {
  color: var(--text-secondary);
}

.m2d-bind-row__value {
  color: var(--brand-500);
  font-weight: 600;
}

.m2d-prop-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 6px;
}

.m2d-prop {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.m2d-prop > span {
  flex: 0 0 22px;
  font-size: 12px;
  color: var(--text-secondary);
}

.m2d-prop :deep(.el-input),
.m2d-prop :deep(.rm-number) {
  width: 100%;
  min-width: 0;
}

.m2d-tele__toolbar {
  display: flex;
  align-items: center;
  gap: 6px;
}

.m2d-tele-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
  margin-top: 6px;
}

.m2d-tele-table th,
.m2d-tele-table td {
  text-align: left;
  padding: 4px 6px;
  border-bottom: 1px solid var(--border-base);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 120px;
}

.m2d-tele-table th {
  color: var(--text-secondary);
  font-weight: 500;
}

.m2d-num {
  font-family: var(--font-mono);
  font-weight: 600;
}

.m2d-dim {
  color: var(--text-secondary);
}

.m2d-rpc {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.m2d-rpc__result {
  font-size: 12px;
  color: var(--status-success);
}

.m2d-rpc__result.is-error {
  color: var(--status-danger);
}

.m2d-empty {
  padding: 12px 0;
  text-align: center;
  color: var(--text-secondary);
  font-size: 12px;
}

.m2d-error {
  margin-top: 6px;
  font-size: 12px;
  color: var(--status-danger);
  word-break: break-all;
}

@media (max-width: 1400px) {
  .m2d-body {
    grid-template-columns: 260px minmax(0, 1fr) 280px;
  }
}
</style>
