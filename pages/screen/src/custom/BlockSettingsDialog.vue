<!--
  BlockSettingsDialog —— 区块设置弹窗：标题 + 数据源 + 按类型的展示选项。

  数据源三态：不接数据（text / clock 等静态块）/ SQL 受限查询 / URL 直取。
  SQL 下拉只列已启用数据源（真实台账），SQL 文本交给后端白名单校验；
  校验失败由区块显示错误态，这里不做前端语法审查（避免双口径漂移）。
-->
<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from "vue";
import { fetchDatasourceOptions } from "./api";
import type { DataSourceOption } from "@pages/datasource/src/api";
import type { BigscreenBlock, BigscreenBlockOptions, BigscreenBlockSource } from "./types";

const props = defineProps<{
  /** 当前编辑的区块；null = 关闭 */
  block: BigscreenBlock | null;
}>();

const emit = defineEmits<{
  (e: "save", patch: Partial<BigscreenBlock>): void;
  (e: "close"): void;
}>();

const visible = computed(() => !!props.block);

const form = reactive({
  title: "",
  kind: "sql" as "sql" | "url",
  datasourceId: "",
  sql: "",
  url: "",
  method: "GET" as "GET" | "POST",
  intervalSec: 0,
  options: {} as BigscreenBlockOptions,
});

const datasourceOptions = ref<DataSourceOption[]>([]);
const datasourceLoading = ref(false);

onMounted(async () => {
  datasourceLoading.value = true;
  try {
    datasourceOptions.value = await fetchDatasourceOptions();
  } catch {
    datasourceOptions.value = [];
  } finally {
    datasourceLoading.value = false;
  }
});

watch(
  () => props.block,
  (block) => {
    if (!block) {
      return;
    }
    form.title = block.title;
    form.kind = block.source?.kind ?? "sql";
    form.datasourceId = block.source?.datasourceId ?? "";
    form.sql = block.source?.sql ?? "";
    form.url = block.source?.url ?? "";
    form.method = block.source?.method ?? "GET";
    form.intervalSec = block.source?.intervalSec ?? 0;
    form.options = { ...block.options };
  },
  { immediate: true },
);

/** 静态块（不接数据源）：文本 / 时钟 / 内嵌页面 / 图片 / 视频的地址走 source.url */
const STATIC_BLOCKS = new Set(["text", "clock"]);

const needsSource = computed(() => {
  const type = props.block?.type;
  return !!type && !STATIC_BLOCKS.has(type);
});

/** URL 直取形态的块（iframe / image / video 只用 url，不给 SQL 选项） */
const URL_ONLY = new Set(["iframe", "image", "video"]);
const urlOnly = computed(() => URL_ONLY.has(props.block?.type ?? ""));

const chartTypeOptions = [
  { value: "line", label: "折线图" },
  { value: "bar", label: "柱状图" },
  { value: "pie", label: "饼图" },
];

/** table 列头映射的文本形态（每行「字段=列头」） */
const columnsText = computed({
  get: () =>
    Object.entries(form.options.columns ?? {})
      .map(([field, label]) => `${field}=${label}`)
      .join("\n"),
  set: (text: string) => {
    const columns: Record<string, string> = {};
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) {
        continue;
      }
      const eq = trimmed.indexOf("=");
      if (eq > 0) {
        columns[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
      }
    }
    form.options.columns = columns;
  },
});

function save(): void {
  const block = props.block;
  if (!block) {
    return;
  }
  let source: BigscreenBlockSource | undefined;
  if (needsSource.value) {
    source = {
      kind: urlOnly.value ? "url" : form.kind,
      ...(urlOnly.value || form.kind === "url"
        ? { url: form.url.trim(), method: form.method }
        : { datasourceId: form.datasourceId, sql: form.sql }),
      intervalSec: form.intervalSec > 0 ? form.intervalSec : undefined,
    };
  }
  emit("save", { title: form.title.trim() || block.title, source, options: { ...form.options } });
  emit("close");
}
</script>

<template>
  <el-dialog
    :model-value="visible"
    :title="`设置区块 — ${block?.title ?? ''}`"
    width="560px"
    append-to-body
    destroy-on-close
    @update:model-value="(value: boolean | string | number) => { if (!value) emit('close'); }"
  >
    <el-form label-width="92px" label-position="right">
      <el-form-item label="标题">
        <el-input v-model="form.title" placeholder="区块标题（舞台左上角角标）" maxlength="30" />
      </el-form-item>

      <template v-if="needsSource">
        <el-form-item label="数据来源">
          <el-radio-group v-if="!urlOnly" v-model="form.kind">
            <el-radio-button value="sql">SQL 查询</el-radio-button>
            <el-radio-button value="url">URL 接口</el-radio-button>
          </el-radio-group>
          <span v-else class="bs-settings__note">地址走「URL 接口」配置</span>
        </el-form-item>

        <template v-if="urlOnly || form.kind === 'url'">
          <el-form-item label="请求地址">
            <el-input v-model="form.url" placeholder="https://…（需对方允许跨域或同源）" />
          </el-form-item>
          <el-form-item label="请求方法">
            <el-radio-group v-model="form.method">
              <el-radio-button value="GET">GET</el-radio-button>
              <el-radio-button value="POST">POST</el-radio-button>
            </el-radio-group>
          </el-form-item>
        </template>

        <template v-else>
          <el-form-item label="数据源">
            <el-select
              v-model="form.datasourceId"
              placeholder="选择已启用的数据源"
              :loading="datasourceLoading"
              filterable
              style="width: 100%"
            >
              <el-option
                v-for="option in datasourceOptions"
                :key="option.value"
                :label="option.label"
                :value="option.value"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="查询语句">
            <el-input
              v-model="form.sql"
              type="textarea"
              :rows="4"
              placeholder="只读 SELECT / WITH 语句；DML/DDL 会被后端拒绝"
            />
          </el-form-item>
        </template>

        <el-form-item label="刷新间隔">
          <el-input-number v-model="form.intervalSec" :min="0" :max="86400" :step="5" controls-position="right" />
          <span class="bs-settings__note">秒；0 表示不自动刷新</span>
        </el-form-item>
      </template>

      <el-form-item v-if="block?.type === 'chart'" label="图表形态">
        <el-radio-group v-model="form.options.chartType">
          <el-radio-button v-for="option in chartTypeOptions" :key="option.value" :value="option.value">
            {{ option.label }}
          </el-radio-button>
        </el-radio-group>
      </el-form-item>

      <el-form-item v-if="block?.type === 'map'" label="地图区域">
        <el-radio-group v-model="form.options.mapRegion">
          <el-radio-button value="china">中国</el-radio-button>
          <el-radio-button value="world">世界</el-radio-button>
        </el-radio-group>
      </el-form-item>

      <el-form-item v-if="block?.type === 'text'" label="正文">
        <el-input v-model="form.options.content" type="textarea" :rows="5" placeholder="每行一条" />
      </el-form-item>

      <el-form-item v-if="block?.type === 'image'" label="缩放方式">
        <el-radio-group v-model="form.options.fit">
          <el-radio-button value="contain">等比包含</el-radio-button>
          <el-radio-button value="cover">等比铺满</el-radio-button>
          <el-radio-button value="fill">拉伸填充</el-radio-button>
        </el-radio-group>
      </el-form-item>

      <template v-if="block?.type === 'video'">
        <el-form-item label="静音">
          <el-switch v-model="form.options.muted" />
        </el-form-item>
        <el-form-item label="自动播放">
          <el-switch v-model="form.options.autoplay" />
          <span class="bs-settings__note">浏览器策略下需静音才可自动播放</span>
        </el-form-item>
        <el-form-item label="循环">
          <el-switch v-model="form.options.loop" />
        </el-form-item>
      </template>

      <template v-if="['kpi', 'gauge', 'chart', 'rank', 'map'].includes(block?.type ?? '')">
        <el-form-item label="数值字段">
          <el-input v-model="form.options.valueKey" placeholder="记录里的数值字段名" />
        </el-form-item>
        <el-form-item label="数值路径">
          <el-input v-model="form.options.valuePath" placeholder="如 data.value（接口单值场景）" />
        </el-form-item>
      </template>

      <template v-if="['chart', 'rank', 'scroll-list', 'map'].includes(block?.type ?? '')">
        <el-form-item label="标签字段">
          <el-input v-model="form.options.labelKey" placeholder="记录里的类别 / 名称字段名" />
        </el-form-item>
      </template>

      <el-form-item v-if="['kpi', 'gauge'].includes(block?.type ?? '')" label="单位">
        <el-input v-model="form.options.unit" placeholder="如：台、%、GB" />
      </el-form-item>

      <el-form-item v-if="['chart', 'rank', 'scroll-list', 'table'].includes(block?.type ?? '')" label="最大条数">
        <el-input-number v-model="form.options.limit" :min="0" :max="1000" controls-position="right" />
        <span class="bs-settings__note">0 表示不限</span>
      </el-form-item>

      <el-form-item v-if="block?.type === 'table'" label="列头映射">
        <el-input
          v-model="columnsText"
          type="textarea"
          :rows="4"
          placeholder="每行一条：字段名=列头&#10;留空则直接用字段名"
        />
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="emit('close')">取消</el-button>
      <el-button type="primary" @click="save">保存</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.bs-settings__note {
  margin-left: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
