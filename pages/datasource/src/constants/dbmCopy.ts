/**
 * 复制表进度浮层用的纯数据声明。
 *
 * <p>从 {@code DatabaseManagerView.vue} 抽出的零状态常量：首帧快照到达前先铺出来的
 * 三步（步骤键与后端一致）。状态轮询、SSE 订阅等有副作用的逻辑仍留在页面里。</p>
 *
 * @author CH
 * @since 4.0.0
 */
import type { ProgressStep } from "@repo/ui/re-progress-dialog";

/** 首帧快照到达前先铺出来的三步（与后端步骤键一致） */
export const copyStepDefs: ProgressStep[] = [
  { key: "structure", title: "读取表结构", description: "取源表建表语句并改写目标表名" },
  { key: "create", title: "创建目标表", description: "在目标库执行建表语句" },
  { key: "data", title: "复制数据", description: "分批搬运行数据" },
];
