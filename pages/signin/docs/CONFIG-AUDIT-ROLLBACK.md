# 签到配置审计回滚：接入方案（前端已按此实现，后端端点待补）

> 状态：**前端已落码**（`SignInManage.vue` 审计抽屉行内「回滚到此版本」+ 确认 + 未支持明确提示）；
> **后端端点未实现**（当前只有 `GET /signin/config-audit/page`），本文件是给后端实现的契约与验收口径。
> 在端点部署前，前端点击会得到 404/405 并提示「后端未提供回滚能力」，不会写入任何配置。

## 1. 端点契约

```http
POST /signin/config-audit/{id}/rollback
Authorization: Bearer <token>    # 管理员
```

- 成功：`{ code: "00000", success: true, data: { action, targetId, appliedAt, alreadyApplied } }`
- 失败：
  - `404` 审计记录不存在
  - `400` 该记录不可回滚（`beforeJson` 为空/非法、动作不是 `LEVEL_CONFIG`/`POINTS_RULE`/`ROLLBACK`）
  - `403` 非管理员
  - `409` 配置已被并发修改（可选：本次不引入乐观锁则省略）

## 2. 语义与事务

1. 读取审计行 `id`，校验 `action ∈ {LEVEL_CONFIG, POINTS_RULE}` 且 `beforeJson` 可解析；否则 `400`。
2. **一个事务内**把当前配置替换为该快照：
   - `LEVEL_CONFIG`：快照 = `{ enabled, rules:[{xpThreshold,title,status}] }`，复用 `saveLevelConfig` 的校验（至少 1 个启用等级、Lv.1 门槛为 0、门槛严格递增），整表替换 `sign_in_level_rule` 并落 `sign_in_level_config`；
   - `POINTS_RULE`：快照 = `{ id, ruleType, points, description, status }`，按 `ruleType`（不是 id——id 可能已变）upsert 到 `sign_in_points_rule`。
3. 同事务写一条新审计：`action=ROLLBACK`、`targetId=被回滚行 id`、`beforeJson=回滚前现状`、`afterJson=回滚后现状`、`operatorId/operatorName=当前用户`。
4. 幂等：若当前配置与该快照等价，直接返回 `alreadyApplied=true`，不重复写审计（避免重复点击产生多条 ROLLBACK）。
5. 不回滚用户签到数据（`sign_in_record` / `sign_in_points_record` 不参与），只改配置；回滚后**新的一天**按回滚后的规则发分。

## 3. DDL

无需新增列：`targetId` 已在 `sign_in_config_audit` 表；`ROLLBACK` 只新增 `action` 取值，枚举在代码侧放宽即可（`auditActionLabel` 前端已加「回滚」）。
若希望显式记录「回滚来源」，可把被回滚 id 写进 `targetId`（本方案采用），不新增 `source_audit_id`。

## 4. 前端已完成

- `signinApi.rollbackConfigAudit(id)`：`POST /signin/config-audit/{id}/rollback`。
- 审计抽屉每行右侧方形按钮（`RefreshLeft`，`aria-label="回滚到此版本"`）：
  - 仅 `LEVEL_CONFIG`/`POINTS_RULE` 且 `beforeJson` 非空时可点；
  - 点击弹确认「将覆盖当前配置，并写入一条回滚审计」，取消零请求；
  - 成功回读等级配置、积分规则与审计列表；
  - 404/405 或报文含「不支持」→ 提示「后端未提供回滚能力（需部署含该端点的版本），本次未修改配置」，不做任何本地写入。

## 5. 验收口径（后端部署后补测）

1. 选一条 `LEVEL_CONFIG` 历史记录回滚 → 等级列表与门槛逐项等于该快照（含 `enabled`），页面回读一致；
2. 审计列表新增 1 条 `ROLLBACK`，`targetId` 指向被回滚行，`beforeJson` 为回滚前、`afterJson` 为回滚后；
3. 重复点击同一条 → `alreadyApplied=true` 且**不新增**审计行；
4. 对 `beforeJson` 为空的记录 → 按钮禁用（前端）且直调端点 `400`；
5. 回滚后用户签到仍按新配置发分（次日验证），历史签到记录不变；
6. 非管理员调用 → `403`，配置零变更。
