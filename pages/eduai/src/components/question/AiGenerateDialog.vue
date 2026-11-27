<template>
  <ReDialog v-model="visible" title="AI 出题" width="880" :close-on-click-modal="false">
    <!-- AI 能力探测：不可用时给出明确原因，而不是让老师点了生成再吃报错 -->
    <ReAlert
      v-if="capTip"
      :title="capTip"
      type="warning"
      :closable="false"
      show-icon
      class="cap-tip"
    />

    <!-- 第一步：出题条件 -->
    <el-form label-width="64px" class="gen-form" @submit.prevent>
      <div class="gen-form__grid">
        <ReFormItem label="学科" required>
          <el-select v-model="form.subject" filterable placeholder="选择学科" style="width: 100%">
            <ReOption v-for="s in subjects" :key="s.subjectCode" :label="s.subjectName" :value="s.subjectName" />
          </el-select>
        </ReFormItem>
        <ReFormItem label="学段" required>
          <el-select v-model="form.gradeLevel" placeholder="选择学段" style="width: 100%" @change="onLevelChange">
            <ReOption v-for="l in GRADE_LEVEL_OPTIONS" :key="l.value" :label="l.label" :value="l.value" />
          </el-select>
        </ReFormItem>
        <ReFormItem label="年级">
          <el-select v-model="form.grade" clearable placeholder="不限" style="width: 100%">
            <ReOption v-for="g in gradeOptions" :key="g.gradeName" :label="gradeDisplayName(g.gradeName)" :value="g.gradeName" />
          </el-select>
        </ReFormItem>
        <ReFormItem label="数量">
          <el-input-number v-model="form.count" :min="1" :max="20" :step="1" step-strictly controls-position="right" style="width: 100%" />
        </ReFormItem>
        <ReFormItem label="难度">
          <el-select v-model="form.difficulty" clearable placeholder="AI 自定" style="width: 100%">
            <ReOption v-for="d in DIFFICULTIES" :key="d.value" :label="d.label" :value="d.value" />
          </el-select>
        </ReFormItem>
        <ReFormItem label="题型">
          <el-select
            v-model="form.types"
            multiple
            collapse-tags
            collapse-tags-tooltip
            placeholder="不限，AI 搭配"
            style="width: 100%"
          >
            <ReOption v-for="t in QUESTION_TYPES" :key="t.value" :label="t.label" :value="t.value" />
          </el-select>
        </ReFormItem>
        <ReFormItem label="知识点" class="gen-form__kp">
          <el-select
            v-model="knowledgeIds"
            multiple
            filterable
            remote
            :remote-method="searchKnowledge"
            :loading="kpLoading"
            collapse-tags
            collapse-tags-tooltip
            placeholder="不限；输入关键字远程搜索"
            style="width: 100%"
          >
            <ReOption
              v-for="kp in kpOptions"
              :key="kp.knowledgePointId"
              :label="kp.knowledgePointName"
              :value="String(kp.knowledgePointId)"
            />
          </el-select>
        </ReFormItem>
      </div>
      <div class="gen-form__actions">
        <ReButton type="primary" :loading="generating" :disabled="!aiReady" @click="generate">
          <el-icon v-if="!generating" class="gen-icon"><MagicStick /></el-icon>
          {{ generating ? "生成中…" : "生成草稿" }}
        </ReButton>
        <span class="gen-hint">
          AI 生成的是草稿（不入库）：可逐条修订后勾选采纳；采纳的题目以「AI 生成」来源进入待审核队列
        </span>
      </div>
    </el-form>

    <!-- 第二步：草稿列表（可编辑、可勾选） -->
    <template v-if="drafts.length">
      <div class="draft-head">
        <el-checkbox :model-value="allChecked" :indeterminate="indeterminate" @change="toggleAll">全选</el-checkbox>
        <span class="draft-head__meta">已生成 {{ drafts.length }} 题 · 选中 {{ selectedDrafts.length }} 题</span>
      </div>
      <div class="draft-list">
        <div v-for="(d, i) in drafts" :key="i" class="draft-card" :class="{ 'is-checked': d.checked }">
          <div class="draft-card__head">
            <el-checkbox v-model="d.checked" />
            <span class="tag-pill" :class="typeClass(d.questionType)">{{ typeLabel(d.questionType) }}</span>
            <span class="draft-card__no">#{{ i + 1 }}</span>
            <span class="draft-card__spacer" />
            <ReButton text type="danger" :icon="Delete" @click="removeDraft(i)">移除</ReButton>
          </div>

          <el-input v-model="d.questionStem" type="textarea" :rows="2" placeholder="题干" class="draft-stem" />

          <!-- 选择题：选项 + 字母答案 -->
          <div v-if="isChoice(d.questionType)" class="draft-options">
            <div v-for="(opt, oi) in d.questionOptions" :key="oi" class="draft-option">
              <button
                type="button"
                class="option-badge"
                :class="{ 'is-active': hasLetter(d, oi) }"
                :title="hasLetter(d, oi) ? '取消该答案' : '设为答案'"
                @click="toggleLetter(d, oi)"
              >
                {{ letter(oi) }}
              </button>
              <el-input v-model="d.questionOptions![oi]" placeholder="选项内容" />
              <ReButton text type="danger" :icon="Close" title="删除选项" @click="removeOption(d, oi)" />
            </div>
            <ReButton text type="primary" size="small" :disabled="d.questionOptions!.length >= 8" @click="addOption(d)">
              + 添加选项
            </ReButton>
          </div>

          <!-- 判断题：对 / 错 -->
          <div v-else-if="d.questionType === 'JUDGE'" class="judge-toggle">
            <button type="button" class="judge-btn" :class="{ 'is-active': d.questionAnswer === '对' }" @click="d.questionAnswer = '对'">对</button>
            <button type="button" class="judge-btn" :class="{ 'is-active': d.questionAnswer === '错' }" @click="d.questionAnswer = '错'">错</button>
          </div>

          <!-- 填空/简答/主观/作文：参考答案文字 -->
          <el-input v-else v-model="d.questionAnswer" type="textarea" :rows="2" placeholder="参考答案" />

          <el-input v-model="d.questionAnalysis" type="textarea" :rows="2" placeholder="解析（考点 + 解题思路）" class="draft-analysis" />

          <div class="draft-card__meta">
            <span class="meta-label">难度</span>
            <el-select v-model="d.questionDifficulty" style="width: 110px">
              <ReOption v-for="x in DIFFICULTIES" :key="x.value" :label="x.label" :value="x.value" />
            </el-select>
            <span class="meta-label">分值</span>
            <el-input-number v-model="d.questionScore" :min="1" :max="150" :step="1" step-strictly controls-position="right" style="width: 110px" />
          </div>
        </div>
      </div>
    </template>
    <ReEmpty v-else-if="!generating" description="填写条件后点击「生成草稿」" :image-size="60" />

    <template #footer>
      <ReButton @click="visible = false">取消</ReButton>
      <ReButton type="primary" :loading="saving" :disabled="!selectedDrafts.length" @click="adopt">
        采纳入库{{ selectedDrafts.length ? `（${selectedDrafts.length}）` : "" }}
      </ReButton>
    </template>
  </ReDialog>
</template>

<script setup lang="ts">
/**
 * AiGenerateDialog —— AI 出题对话框（题库管理）。
 *
 * 流程：条件表单（学科/学段/年级/题型/难度/数量/知识点）→ 调 AI 出题接口拿草稿 →
 * 教师逐条修订、勾选 → 采纳时按普通保存接口逐条入库（来源「AI 生成」，走待审核队列，
 * 与手工新增同一审核口径——AI 内容不自动过审）。
 *
 * 组件独立成文件而非塞进 QuestionView：题库页已 2200+ 行，AI 出题是完整子流程
 * （条件 → 草稿编辑 → 采纳），拆出去便于后续维护。
 */
import { computed, reactive, ref } from "vue";
import { Close, Delete, MagicStick } from "@element-plus/icons-vue";
import { message } from "@repo/core";
import ReDialog from "@repo/ui/re-dialog";
import { eduaiApi } from "../../api/eduaiApi";
import type { EduGrade, EduSubject, KnowledgePoint, Question, QuestionDraft } from "../../api/types";
import { GRADE_LEVEL_OPTIONS, gradeDisplayName, gradeLevelLabel } from "../../utils/dict";
import { ReAlert, ReFormItem, ReOption } from "@repo/ui/re-kit";
import ReButton from "@repo/ui/re-button";
import ReEmpty from "@repo/ui/re-empty";

/** 题型词表（与后端码值一致） */
const QUESTION_TYPES = [
  { value: "SINGLE_CHOICE", label: "单选题" },
  { value: "MULTIPLE_CHOICE", label: "多选题" },
  { value: "JUDGE", label: "判断题" },
  { value: "FILL", label: "填空题" },
  { value: "SHORT_ANSWER", label: "简答题" },
  { value: "SUBJECTIVE", label: "主观题" },
  { value: "ESSAY", label: "作文" },
] as const;

/** 难度词表（1-5，与题库页口径一致） */
const DIFFICULTIES = [1, 2, 3, 4, 5].map((n) => ({
  value: n,
  label: `${n} · ${["很易", "较易", "中等", "较难", "很难"][n - 1]}`,
}));

const emit = defineEmits<{ (e: "success"): void }>();

const visible = ref(false);
const generating = ref(false);
const saving = ref(false);

/** AI 能力探测结果：null=未探测；available=false 时禁用生成入口 */
const aiCapability = ref<{ available: boolean; reason: string } | null>(null);
const aiReady = computed(() => aiCapability.value?.available === true);
const capTip = computed(() => {
  if (!aiCapability.value) return "";
  return aiCapability.value.available ? "" : `AI 出题不可用：${aiCapability.value.reason}`;
});

/** 出题条件 */
const form = reactive({
  subject: "",
  gradeLevel: "",
  grade: "",
  types: [] as string[],
  difficulty: null as number | null,
  count: 5,
});

/** 学科 / 年级元数据 */
const subjects = ref<EduSubject[]>([]);
const grades = ref<EduGrade[]>([]);
const gradeOptions = computed(() => {
  // 后端 gradeMeta[].gradeLevel 存中文名，前端绑码值，必须先转 label 再比对
  const levelName = gradeLevelLabel(form.gradeLevel);
  const list = grades.value.filter((g) => !levelName || !g.gradeLevel || g.gradeLevel === levelName);
  return list.length ? list : grades.value;
});

/** 知识点远程多选 */
const knowledgeIds = ref<string[]>([]);
const kpOptions = ref<KnowledgePoint[]>([]);
const kpLoading = ref(false);
const kpPinned = ref<Map<string, KnowledgePoint>>(new Map());

async function searchKnowledge(keyword: string) {
  kpLoading.value = true;
  try {
    const list = (await eduaiApi.listKnowledge({ keyword: keyword || "", limit: 50 })) ?? [];
    const byId = new Map<string, KnowledgePoint>();
    kpPinned.value.forEach((v, k) => byId.set(k, v));
    list.forEach((kp) => byId.set(String(kp.knowledgePointId), kp));
    knowledgeIds.value.forEach((id) => {
      if (!byId.has(id) && kpPinned.value.has(id)) byId.set(id, kpPinned.value.get(id)!);
    });
    kpOptions.value = [...byId.values()];
  } catch {
    kpOptions.value = [...kpPinned.value.values()];
  } finally {
    kpLoading.value = false;
  }
}

/** 草稿（本地可编辑态：增加勾选位） */
type EditableDraft = QuestionDraft & { checked: boolean };
const drafts = ref<EditableDraft[]>([]);

const selectedDrafts = computed(() => drafts.value.filter((d) => d.checked));
const allChecked = computed(() => drafts.value.length > 0 && drafts.value.every((d) => d.checked));
const indeterminate = computed(() => {
  const n = selectedDrafts.value.length;
  return n > 0 && n < drafts.value.length;
});

const toggleAll = (v: unknown) => {
  drafts.value.forEach((d) => (d.checked = Boolean(v)));
};

const typeLabel = (t?: string) => QUESTION_TYPES.find((x) => x.value === t)?.label ?? t ?? "-";
const typeClass = (t?: string) => {
  const m: Record<string, string> = {
    SINGLE_CHOICE: "is-blue",
    MULTIPLE_CHOICE: "is-green",
    JUDGE: "is-purple",
    FILL: "is-cyan",
    SHORT_ANSWER: "is-orange",
    ESSAY: "is-pink",
  };
  return m[t || ""] || "is-gray";
};
const isChoice = (t?: string) => t === "SINGLE_CHOICE" || t === "MULTIPLE_CHOICE";
const letter = (i: number) => String.fromCharCode(65 + i);
const hasLetter = (d: EditableDraft, idx: number) =>
  String(d.questionAnswer || "")
    .split(",")
    .map((s) => s.trim())
    .includes(letter(idx));

/** 单选直接置答案；多选切换字母后用逗号连接（与题库保存口径一致） */
const toggleLetter = (d: EditableDraft, idx: number) => {
  const l = letter(idx);
  if (d.questionType === "SINGLE_CHOICE") {
    d.questionAnswer = d.questionAnswer === l ? "" : l;
    return;
  }
  const cur = String(d.questionAnswer || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const next = cur.includes(l) ? cur.filter((x) => x !== l) : [...cur, l].sort();
  d.questionAnswer = next.join(",");
};

const addOption = (d: EditableDraft) => {
  d.questionOptions = [...(d.questionOptions ?? []), ""];
};
const removeOption = (d: EditableDraft, idx: number) => {
  const next = [...(d.questionOptions ?? [])];
  next.splice(idx, 1);
  d.questionOptions = next;
  // 选项被删后答案字母可能越界，同步收缩
  if (isChoice(d.questionType)) {
    const valid = next.map((_, i) => letter(i));
    d.questionAnswer = String(d.questionAnswer || "")
      .split(",")
      .map((s) => s.trim())
      .filter((l) => valid.includes(l))
      .join(",");
  }
};
const removeDraft = (idx: number) => {
  drafts.value.splice(idx, 1);
};

const onLevelChange = () => {
  const ok = gradeOptions.value.some((g) => g.gradeName === form.grade);
  if (!ok) form.grade = "";
};

/** 打开对话框：拉元数据 + 探测 AI 能力 + 重置状态 */
const open = () => {
  visible.value = true;
  drafts.value = [];
  form.subject = "";
  form.gradeLevel = "";
  form.grade = "";
  form.types = [];
  form.difficulty = null;
  form.count = 5;
  knowledgeIds.value = [];
  kpOptions.value = [];
  kpPinned.value = new Map();
  void loadMeta();
  void probeCapability();
};

async function loadMeta() {
  try {
    const res = await eduaiApi.dimensionDropdown();
    subjects.value = res?.subjects ?? [];
    grades.value = res?.grades ?? [];
  } catch {
    try {
      subjects.value = (await eduaiApi.listSubjects()) ?? [];
      grades.value = (await eduaiApi.listGrades()) ?? [];
    } catch {
      subjects.value = [];
      grades.value = [];
    }
  }
  void searchKnowledge("");
}

async function probeCapability() {
  aiCapability.value = null;
  try {
    aiCapability.value = await eduaiApi.aiCapability();
  } catch {
    aiCapability.value = { available: false, reason: "AI 能力探测失败，请检查后端服务" };
  }
}

/** 生成草稿 */
const generate = async () => {
  if (!form.subject) {
    message.warning("请选择学科");
    return;
  }
  if (!form.gradeLevel) {
    message.warning("请选择学段");
    return;
  }
  generating.value = true;
  try {
    const list =
      (await eduaiApi.aiGenerateQuestions({
        subject: form.subject,
        gradeLevel: form.gradeLevel,
        grade: form.grade || undefined,
        types: form.types.length ? form.types : undefined,
        difficulty: form.difficulty ?? undefined,
        knowledgePointIds: knowledgeIds.value.map((id) => Number(id)).filter((n) => n > 0),
        count: form.count,
      })) ?? [];
    drafts.value = list.map((d) => ({ ...d, checked: true }));
    if (drafts.value.length) {
      message.success(`已生成 ${drafts.value.length} 题草稿，请审核修订后采纳`);
    } else {
      message.warning("AI 未返回可用题目，请调整条件后重试");
    }
  } catch (e) {
    message.error("AI 出题失败: " + (e instanceof Error ? e.message : String(e)));
  } finally {
    generating.value = false;
  }
};

/** 草稿 → 题库保存载荷（来源「AI 生成」，审核态由服务端裁定为待审核） */
const toPayload = (d: EditableDraft): Partial<Question> => {
  const choice = isChoice(d.questionType);
  return {
    questionType: d.questionType,
    questionSubject: form.subject,
    questionGradeLevel: form.gradeLevel,
    questionGrade: form.grade || "",
    questionDifficulty: d.questionDifficulty ?? 3,
    questionScore: d.questionScore && d.questionScore > 0 ? d.questionScore : 5,
    questionStem: d.questionStem,
    questionOptions: choice ? JSON.stringify((d.questionOptions ?? []).map((s) => s.trim()).filter(Boolean)) : "",
    questionAnswer: d.questionAnswer,
    questionAnalysis: d.questionAnalysis || "",
    questionKnowledgePointIds: knowledgeIds.value.join(","),
    questionSource: "AI 生成",
    questionSourceType: "AI",
    questionStatus: 1,
  };
};

/** 采纳：逐条走既有 save 链路入库；单条失败不阻断其余 */
const adopt = async () => {
  const list = selectedDrafts.value;
  if (!list.length) return;
  saving.value = true;
  let ok = 0;
  const errors: string[] = [];
  for (let i = 0; i < list.length; i++) {
    const d = list[i];
    try {
      if (!d.questionStem.trim()) {
        errors.push(`第 ${i + 1} 题：题干为空`);
        continue;
      }
      await eduaiApi.saveQuestion(toPayload(d));
      ok++;
      d.checked = false;
    } catch (e) {
      errors.push(`第 ${i + 1} 题：${e instanceof Error ? e.message : String(e)}`);
    }
  }
  saving.value = false;
  if (ok) {
    message.success(`已采纳 ${ok} 题入库（待审核）`);
    emit("success");
  }
  if (errors.length) {
    message.error(`${errors.length} 题采纳失败：${errors.join("；")}`);
  }
  // 全部成功才关对话框并清空草稿；有失败的留下供修正后重试
  if (ok && !errors.length) {
    drafts.value = [];
    visible.value = false;
  }
};

defineExpose({ open });
</script>

<style scoped>
.cap-tip {
  margin-bottom: 12px;
}

.gen-form__grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0 16px;
}

.gen-form__kp {
  grid-column: 1 / -1;
}

.gen-form__actions {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 4px;
}

.gen-icon {
  margin-right: 4px;
}

.gen-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  line-height: 1.5;
}

.draft-head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 0 6px;
  border-top: 1px solid var(--el-border-color-lighter);
  margin-top: 8px;
}

.draft-head__meta {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.draft-list {
  max-height: 46vh;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 4px 2px 8px;
}

.draft-card {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: var(--el-fill-color-blank);
}

.draft-card.is-checked {
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
}

.draft-card__head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.draft-card__no {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.draft-card__spacer {
  flex: 1;
}

.tag-pill {
  display: inline-flex;
  align-items: center;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 12px;
  line-height: 18px;
  background: var(--el-fill-color);
  color: var(--el-text-color-regular);
}

.tag-pill.is-blue {
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}

.tag-pill.is-green {
  background: var(--el-color-success-light-9);
  color: var(--el-color-success);
}

.tag-pill.is-purple {
  background: var(--el-color-danger-light-9);
  color: var(--el-color-danger);
}

.tag-pill.is-cyan {
  background: var(--el-color-info-light-9);
  color: var(--el-color-info);
}

.tag-pill.is-orange {
  background: var(--el-color-warning-light-9);
  color: var(--el-color-warning);
}

.tag-pill.is-pink {
  background: var(--el-color-error-light-9);
  color: var(--el-color-error);
}

.draft-options {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.draft-option {
  display: flex;
  align-items: center;
  gap: 8px;
}

.option-badge {
  width: 26px;
  height: 26px;
  flex: none;
  border-radius: 50%;
  border: 1px solid var(--el-border-color);
  background: var(--el-fill-color-blank);
  color: var(--el-text-color-regular);
  font-size: 12px;
  cursor: pointer;
}

.option-badge.is-active {
  background: var(--el-color-primary);
  border-color: var(--el-color-primary);
  color: #fff;
}

.judge-toggle {
  display: flex;
  gap: 8px;
}

.judge-btn {
  padding: 4px 18px;
  border-radius: 6px;
  border: 1px solid var(--el-border-color);
  background: var(--el-fill-color-blank);
  color: var(--el-text-color-regular);
  cursor: pointer;
}

.judge-btn.is-active {
  background: var(--el-color-primary);
  border-color: var(--el-color-primary);
  color: #fff;
}

.draft-card__meta {
  display: flex;
  align-items: center;
  gap: 8px;
}

.meta-label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

@media (max-width: 720px) {
  .gen-form__grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
