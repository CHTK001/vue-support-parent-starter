<script setup lang="ts">
/**
 * MarkingTaskTable —— 阅卷任务记录表（老师端 / 管理端共用）
 *
 * 列：任务号 / 类型 / 试卷 / 学生 / 状态 / AI 总分 / 老师总分 / 创建时间 / 操作。
 * 类型与状态走 ReTag；总分快照由父组件补齐——
 * 已完成的任务后端不冗余存总分，列表按任务号
 * 查一次结果再交给本组件展示。
 */
import { computed, ref } from 'vue';
import ReButton from '@repo/ui/re-button';
import ReTable from '@repo/ui/re-table';
import type { ReTableColumn, ReTableLoader } from '@repo/ui/re-table';
import ReTag from '@repo/ui/re-tag';
import PaperPreview from '../paper/PaperPreview.vue';
import { eduaiApi } from '../../api/eduaiApi';
import { failToast } from '../../api/errorText';
import type { Paper, PaperQuestionItem, TeacherMarkingTask } from '../../api/types';

const props = withDefaults(
  defineProps<{
    tasks: TeacherMarkingTask[];
    /** 试卷列表（SELF 卷按 paperId 反查名称） */
    papers: Paper[];
    /** 任务号 → 总分快照（failed = 判分失败题数，决定列表层是否给「重判失败题」入口） */
    scores: Record<string, { ai: number; final: number; failed?: number }>;
    loading?: boolean;
    /** 是否显示多选框（批量完成/撤销用） */
    selectable?: boolean;
    /**
     * 远程分页加载器（ReTable 的 :loader）。传了就走 ReTable 自带的分页与刷新，
     * 父组件不再自己写「刷新」按钮与 el-pagination —— 否则一个页面两套分页。
     */
    loader?: ReTableLoader;
    /** 记录总数（ReTable 远端分页回传，用于卡片头部「N 份」） */
    total?: number;
  }>(),
  { papers: () => [], scores: () => ({}), loading: false, selectable: false, loader: undefined, total: 0 },
);

/** ReTable 的 data 约定 Record<string, unknown>[]（与 StudentManageView 同口径） */
const tableData = computed(() => props.tasks as unknown as Record<string, unknown>[]);

const emit = defineEmits<{
  (e: 'view', task: TeacherMarkingTask): void;
  /** 下载该任务对应的试卷 */
  (e: 'paper', task: TeacherMarkingTask): void;
  /** 打开内置卷的试卷模板（组卷页）；仅自有卷(SELF)关联了 paperId 时触发 */
  (e: 'paper-template', task: TeacherMarkingTask): void;
  /** 多选变化（批量操作用；未勾选时传空数组） */
  (e: 'selection-change', rows: TeacherMarkingTask[]): void;
  /** 重判该任务的 AI 判分失败题（只重跑失败行，已批改/已确认的题不动） */
  (e: 'regrade', task: TeacherMarkingTask): void;
  /** 远端加载后回传总数，父级卡片头部「N 份」由 ReTable 的 update:total 驱动 */
  (e: 'update:total', total: number): void;
}>();

/** ReTable 实例：remote loader 模式下刷新/翻页交给它自己，父级增删改后可主动 reload */
const tableRef = ref<{ reload: () => Promise<void> } | null>(null);

defineExpose({
  reload: () => tableRef.value?.reload(),
});

const columns: ReTableColumn[] = [
  { prop: 'markingTaskTaskId', label: '任务号', minWidth: 190, showOverflowTooltip: true },
  { prop: 'markingTaskMode', label: '类型', width: 80, slot: 'mode' },
  { prop: 'taskPaper', label: '试卷', minWidth: 140, showOverflowTooltip: true, slot: 'paper' },
  { prop: 'taskStudent', label: '学生', width: 130, slot: 'student' },
  { prop: 'markingTaskStatus', label: '状态', width: 90, slot: 'status' },
  { prop: 'taskAiScore', label: 'AI 总分', width: 80, slot: 'aiScore' },
  { prop: 'taskFinalScore', label: '老师总分', width: 90, slot: 'finalScore' },
  { prop: 'teacherFinished', label: '完成', width: 90, slot: 'teacherFinished' },
  { prop: 'markingTaskStartTime', label: '创建时间', minWidth: 150 },
  { prop: 'taskActions', label: '操作', width: 150, slot: 'actions' },
];

const modeLabel = (task: TeacherMarkingTask) =>
  task.markingTaskMode === 'ANY' ? '任意卷' : '自有卷';

const paperName = (task: TeacherMarkingTask): string => {
  if (task.markingTaskPaperId) {
    const hit = props.papers.find((p) => p.paperId === task.markingTaskPaperId);
    return hit?.paperName ?? `试卷#${task.markingTaskPaperId}`;
  }
  return task.markingTaskMode === 'ANY' ? '任意卷' : '—';
};

const STATUS_LABEL: Record<number, string> = {
  0: '排队中',
  1: '处理中',
  2: '已完成',
  3: '失败',
};
const STATUS_TYPE: Record<number, 'info' | 'warning' | 'success' | 'danger'> = {
  0: 'info',
  1: 'warning',
  2: 'success',
  3: 'danger',
};
const statusLabel = (task: TeacherMarkingTask) =>
  STATUS_LABEL[Number(task.markingTaskStatus) ?? 0] ?? '排队中';
const statusType = (task: TeacherMarkingTask) =>
  STATUS_TYPE[Number(task.markingTaskStatus) ?? 0] ?? 'info';

/**
 * 学生列拆分：姓名（主行）与学号（副标题）。
 *
 * <p>姓名由后端补齐（答题卡卷面识别的姓名优先，其次按学号查学生档案）。
 * 匿名阅卷时后端把学号兜底成 {@code anonymous}、也没有姓名，此时姓名位
 * 直接显示该标识，学号副行不渲染，避免出现两行一样的「anonymous」。</p>
 */
const studentNo = (task: TeacherMarkingTask): string => (task.markingTaskStudentId ?? '').trim();

const studentName = (task: TeacherMarkingTask): string => {
  // 姓名是后端在实体上补的非库字段，api/types.ts 为只读文件不追加声明，按扩展字段宽松取值
  const name = String((task as unknown as Record<string, unknown>).markingTaskStudentName ?? '').trim();
  return name || studentNo(task) || '匿名';
};

const scoreOf = (task: TeacherMarkingTask) =>
  task.markingTaskTaskId ? props.scores[task.markingTaskTaskId] ?? null : null;

/** AI 判分失败题数：列表层据此给出「重判失败题」入口（0 = 无可重判的失败行） */
const failedOf = (task: TeacherMarkingTask) => Number(scoreOf(task)?.failed ?? 0);

/* ==================== 试卷列 popover 预览 ==================== */

/** 当前弹开的试卷预览（popover 内容）；null = 未展开 */
const previewPaper = ref<Paper | null>(null);
const previewLoading = ref(false);

/** 试卷 popover 用的卷头（与 PaperPreview 的 PreviewHeader 对齐） */
const previewHeader = computed(() => ({
  paperId: previewPaper.value?.paperId ?? '',
  name: previewPaper.value?.paperName ?? '',
  subject: previewPaper.value?.paperSubject ?? '',
  gradeLevel: previewPaper.value?.paperGradeLevel ?? '',
  grade: previewPaper.value?.paperGrade ?? '',
  pageSize: previewPaper.value?.paperPageSize ?? 'A4',
  pageOrientation: previewPaper.value?.paperPageOrientation ?? 'PORTRAIT',
  titleStyle: previewPaper.value?.paperTitleStyle ?? 'classic',
  header: previewPaper.value?.paperHeader ?? '',
  footer: previewPaper.value?.paperFooter ?? '',
}));

/** 试卷 popover 用的题目列表，按 order 升序（与阅卷详情/下载试卷同口径） */
const previewQuestions = computed(() =>
  [...(previewPaper.value?.questions ?? [])]
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((q) => ({
      questionId: q.id,
      type: q.type,
      stem: q.stem,
      options: q.options,
      score: q.score,
      paperQuestionNo: q.questionNo,
      answer: q.answer,
      analysis: q.analysis,
    })),
);

/** 点击试卷名：拉试卷详情，popover 内直接预览组好的试卷（不再跳组卷编辑页） */
const onOpenPaperPreview = async (task: TeacherMarkingTask) => {
  const paperId = task.markingTaskPaperId;
  if (paperId == null) return;
  if (previewLoading.value) return;
  previewLoading.value = true;
  previewPaper.value = null;
  try {
    const detail = await eduaiApi.getPaper(paperId);
    previewPaper.value = detail;
  } catch (e) {
    failToast('加载试卷预览失败', e);
  } finally {
    previewLoading.value = false;
  }
};

/** popover 关闭：清空已加载的详情，避免下回打开闪旧内容 */
const clearPreview = () => {
  previewPaper.value = null;
};
</script>

<template>
  <!--
    两种数据形态共用一套列：
      - 传 loader：远程分页，ReTable 自带分页器与工具栏刷新按钮（父级不再自己写）
      - 只传 tasks：本地数据（老师端按 limit 拉全量再排序的场景）
  -->
  <ReTable
    ref="tableRef"
    :data="tableData"
    :loader="loader"
    :total="total"
    :page-size="10"
    :page-sizes="[10, 20, 50, 100]"
    :columns="columns"
    size="small"
    engine="element"
    :pagination="!!loader"
    :toolbar="!!loader"
    :loading="loading"
    :show-selection="selectable"
    row-key="markingTaskTaskId"
    border
    stripe
    @update:total="emit('update:total', $event)"
    @selection-change="emit('selection-change', ($event as Record<string, unknown>[]) as unknown as TeacherMarkingTask[])"
  >
    <template #col-mode="{ row }">
      <ReTag size="small" type="primary">{{ modeLabel(row as TeacherMarkingTask) }}</ReTag>
    </template>
    <template #col-paper="{ row }">
      <el-popover
        v-if="(row as TeacherMarkingTask).markingTaskPaperId != null"
        placement="right"
        :width="520"
        trigger="click"
        :persistent="false"
        @show="onOpenPaperPreview(row as TeacherMarkingTask)"
        @hide="clearPreview"
      >
        <template #reference>
          <el-button
            link
            type="primary"
            class="mt-paper-link"
            title="预览试卷"
            @click.stop
          >
            {{ paperName(row as TeacherMarkingTask) }}
          </el-button>
        </template>
        <div class="mt-paper-preview">
          <div v-if="previewLoading" class="mt-paper-preview__loading">正在加载试卷…</div>
          <template v-else-if="previewPaper">
            <PaperPreview
              :header="previewHeader"
              :questions="previewQuestions"
              :fit-width="480"
              mode="paper"
              empty-text="试卷还没有题目"
            />
            <div class="mt-paper-preview__foot">
              <el-button
                link
                type="primary"
                size="small"
                @click="emit('paper-template', row as TeacherMarkingTask)"
              >
                打开组卷编辑页
              </el-button>
            </div>
          </template>
          <div v-else class="mt-paper-preview__loading">—</div>
        </div>
      </el-popover>
      <span v-else>{{ paperName(row as TeacherMarkingTask) }}</span>
    </template>
    <template #col-student="{ row }">
      <!-- 姓名为主、学号作副标题：老师扫一眼先认人，要核对学号再看第二行。
           匿名阅卷（后端兜底 anonymous）没有姓名，此时主行直接显示该标识。 -->
      <span class="mt-student">
        <span class="mt-student__name">{{ studentName(row as TeacherMarkingTask) }}</span>
        <span v-if="studentNo(row as TeacherMarkingTask)" class="mt-student__no">
          {{ studentNo(row as TeacherMarkingTask) }}
        </span>
      </span>
    </template>
    <template #col-status="{ row }">
      <ReTag size="small" :type="statusType(row as TeacherMarkingTask)">
        {{ statusLabel(row as TeacherMarkingTask) }}
      </ReTag>
    </template>
    <template #col-aiScore="{ row }">{{ scoreOf(row as TeacherMarkingTask)?.ai ?? '—' }}</template>
    <template #col-finalScore="{ row }">
      <b class="mt-final">{{ scoreOf(row as TeacherMarkingTask)?.final ?? '—' }}</b>
    </template>
    <template #col-teacherFinished="{ row }">
      <template v-if="(row as TeacherMarkingTask).markingTaskTeacherFinished">
        <ReTag size="small" type="info">已完成</ReTag>
      </template>
      <template v-else>
        <ReTag size="small" type="info" plain>待完成</ReTag>
      </template>
    </template>
    <template #col-actions="{ row }">
      <span class="mt-actions">
        <ReButton
          layout="square"
          type="primary"
          icon="View"
          tip="查看"
          @click.stop="emit('view', row as TeacherMarkingTask)"
        />
        <ReButton
          layout="square"
          icon="Download"
          tip="下载试卷"
          @click.stop="emit('paper', row as TeacherMarkingTask)"
        />
        <!-- 判分失败题的入口放在列表层：老师看到「失败」不必先进详情再找按钮 -->
        <ReButton
          v-if="failedOf(row as TeacherMarkingTask) > 0"
          layout="square"
          type="warning"
          icon="RefreshRight"
          :tip="`重判失败题（${failedOf(row as TeacherMarkingTask)} 题）`"
          @click.stop="emit('regrade', row as TeacherMarkingTask)"
        />
      </span>
    </template>
    <!-- 空态：ReTable 默认 plot 图没有文字，这里补一句可读的说明 -->
    <template #empty>
      <div class="mt-empty">当前筛选下没有阅卷任务</div>
    </template>
  </ReTable>
</template>

<style scoped>
.mt-final {
  color: var(--el-color-primary);
}
.mt-empty {
  padding: 18px 0 8px;
  text-align: center;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
/* 学生列：姓名主行 + 学号副标题（副行小一档、弱化色，行高由内容决定） */
.mt-student {
  display: flex;
  flex-direction: column;
  line-height: 1.3;
}
.mt-student__name {
  color: var(--el-text-color-regular);
}
.mt-student__no {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
/* 操作列：两个按钮并排，不允许换行堆叠 */
.mt-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}
/* 试卷列（内置卷）：按钮化链接，颜色沿用 primary，单行不换行 */
.mt-paper-link {
  padding: 0;
  white-space: nowrap;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
}
/* 试卷 popover：预览区带最大高度滚动，防止整卷超高撑爆弹层 */
.mt-paper-preview {
  max-height: 60vh;
  overflow: auto;
}
.mt-paper-preview__loading {
  padding: 40px 0;
  text-align: center;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.mt-paper-preview__foot {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--el-border-color-lighter);
  text-align: right;
}
</style>
