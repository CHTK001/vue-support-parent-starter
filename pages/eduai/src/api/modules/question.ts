/**
 * 教育 AI API —— 题库。
 * 由 eduaiApi.ts 按业务域拆分而来；聚合出口见 ../eduaiApi.ts。
 */
import { http } from "@repo/utils";
import type {
  PageResult,
  Question,
  QuestionDraft,
  QuestionGradeDimension,
  QuestionImportResult,
} from "../types";
import { unwrap } from "./unwrap";

/** AI 出题请求载荷，对应后端 QuestionAiGenerateDTO */
export interface QuestionAiGeneratePayload {
  subject: string;
  gradeLevel: string;
  grade?: string;
  /** 限定题型；空 = 不限，由模型搭配 */
  types?: string[];
  /** 目标难度 1-5；空 = 模型自定 */
  difficulty?: number;
  /** 知识点 ID 列表；空 = 不限 */
  knowledgePointIds?: number[];
  /** 期望题目数（1-20） */
  count?: number;
}

export const questionApi = {
  // 题库
  pageQuestions: (params: { pageNum?: number; pageSize?: number; keyword?: string; subject?: string; gradeLevel?: string; grade?: string; type?: string; difficulty?: number; status?: number; auditStatus?: number; orderBy?: string; orderDir?: "asc" | "desc" }) =>
    http()
      .get("/v2/edu/question/page")
      .query(params)
      .then<PageResult<Question>>(unwrap),
  questionStats: () =>
    http()
      .get("/v2/edu/question/stats")
      .then<{ total?: number; pendingAudit?: number; todayNew?: number; yesterdayNew?: number; subjectCount?: number }>(unwrap),
  getQuestion: (id: number) =>
    http()
      .get(`/v2/edu/question/${id}`)
      .then<Question>(unwrap),
  questionGradeDimensions: (params: { status?: number } = {}) =>
    http()
      .get("/v2/edu/question/grade-dimensions")
      .query(params)
      .then<QuestionGradeDimension[]>(unwrap),
  saveQuestion: (data: Partial<Question>) =>
    http()
      .post("/v2/edu/question/save")
      .data(data as unknown as Record<string, unknown>)
      .then<number>(unwrap),
  importQuestions: (list: Partial<Question>[]) =>
    http()
      .post("/v2/edu/question/import")
      .data(list as unknown as Record<string, unknown>)
      .then<QuestionImportResult>(unwrap),
  deleteQuestion: (id: number) =>
    http()
      .delete(`/v2/edu/question/${id}`)
      .then<boolean>(unwrap),
  /** 审核单条题目（通过/驳回，仅管理员） */
  auditQuestion: (id: number, passed: boolean, remark?: string) =>
    http()
      .post(`/v2/edu/question/audit/${id}`)
      .query({ passed, ...(remark ? { remark } : {}) })
      .then<boolean>(unwrap),
  /** 批量审核题目（通过/驳回，仅管理员），返回成功条数 */
  auditQuestions: (ids: number[], passed: boolean, remark?: string) =>
    http()
      .post("/v2/edu/question/audit-batch")
      .query({ passed, ...(remark ? { remark } : {}) })
      .data(ids as unknown as Record<string, unknown>)
      .then<number>(unwrap),
  /**
   * AI 出题：按条件让 AI 原创一批题目草稿（未入库）。
   *
   * 与 aiSelectQuestions 的区别：选题是模型从已有题库挑题号；出题是生成新题内容。
   * 草稿由教师审核修订后走 saveQuestion 逐条采纳入库。AI 未配置/生成失败时后端抛业务异常。
   */
  aiGenerateQuestions: (data: QuestionAiGeneratePayload) =>
    http()
      .post("/v2/edu/question/ai-generate")
      .data(data as unknown as Record<string, unknown>)
      .then<QuestionDraft[]>(unwrap),
};
