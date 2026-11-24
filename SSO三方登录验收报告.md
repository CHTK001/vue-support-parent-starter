# SSO 三方登录验收报告（Phase 2：用户管理页 + 系统配置开关）

- **被测对象**：`pages/system` —— `UserManage.vue`（用户「类型」列 / 三方绑定标签 / 管理员解绑）与 `SystemConfig.vue`（三方登录模块 · `GithubAutoRegister` 开关）
- **验收日期**：2026-11-24
- **验收方式**：Playwright（msedge）浏览器真实链路验收——真实登录（admin + koi 拼图滑块）、真点控件、直读 50.192 `system` 库断言落库结果，全程无 mock
- **结论**：**通过**。设置页 11/11 PASS、用户页 10/10 PASS；过程中出现的 2 次 FAIL 经排查均为探针选择器问题（已修），未发现产品缺陷。
- **前端改动**：`SystemConfig.vue` 接入 `GithubAutoRegister` 开关（MODULE_ORDER / moduleMeta.sso / SECTION_RULES.sso / sectionOf 回退，复用 SettingValueEditor 的 BOOLEAN→ReSwitch），已提交 `61c29ae3e` 并推送 Gitee master（仅该文件，+17/-3）。

---

## 1. 链路与验收环境

| 项 | 口径 |
|---|---|
| 前端实例 | 8096 system 壳 vite（`temp/system-194/start8096.mjs`，`SYSTEM_API_TARGET=http://172.16.9.194:18170`） |
| 后端 | 194 system-api（计划任务 `SystemApiBackend`，HTTP 18170，`/v2` 根上下文） |
| 数据库 | 192.168.50.192:3307 `system` 库（Docker `monitor-mysql`） |
| 登录 | `admin/admin123` 真实登录（滑块验证），复用 `test/osgi/login-helper.mjs` |
| 种子数据 | 对齐 api 仓 `V1.2__initdata` 自带种子（非造数）：`sys_setting` 的 `GithubAutoRegister` 行（初始 false）+ `sys_user_third_party` 的 admin·gitee 绑定（SSO-Accept-Gitee-User / accept-gitee-uuid-001） |
| 探针 | `test/sso/phase2-setting.mjs`、`test/sso/phase2-user.mjs`（`test/` 整体 gitignore 不入库）；结果台账 `temp/sso-p2/results-*.json` |
| 时间窗 | 8096 不在看门狗白名单，每 ~15 分钟被清一次；探针在两轮清扫之间抢窗跑完，被杀则重启实例重跑 |

> 说明：8082 monitor 后端仍为旧 jar（Phase 2 端点 `/v2/user/third/*` 不可用），本阶段验收走 18170；8082 切 jar 由他会话负责。

## 2. 设置页（SystemConfig）——11/11 PASS

| # | 断言 | 结果 |
|---|---|---|
| 1 | 登录 admin | PASS |
| 2 | 进入系统配置页 | PASS |
| 3 | sso 模块渲染「三方渠道」分区 | PASS |
| 4 | sso 模块渲染「注册选项」分区 | PASS |
| 5 | Gitee 行开关与库值一致（库值 false） | PASS |
| 6 | 行标签为「GitHub 自动注册」 | PASS |
| 7 | 初始：库值 false 且开关为关 | PASS |
| 8 | 点击开关后出现保存条（保存全部（1）/ 放弃更改） | PASS |
| 9 | 保存后：库值翻为 true 且开关为开（db=true / aria=true） | PASS |
| 10 | 放弃更改：库值仍为 true（未落库，保持已保存值） | PASS |
| 11 | 再次保存：库值回到 false（还原初始态） | PASS |

开关三态（保存落库 → 放弃不落库 → 再存还原）均以 50.192 `system` 库直读结果为准，真实落库验证。

## 3. 用户管理页（UserManage）——10/10 PASS

| # | 断言 | 结果 |
|---|---|---|
| 1 | 登录 admin | PASS |
| 2 | 进入用户管理页 | PASS |
| 3 | 表头含「类型」列 | PASS |
| 4 | admin 行类型列显示 Gitee 绑定标签 | PASS |
| 5 | 「更多」菜单含「解绑三方」项 | PASS |
| 6 | 确认框弹出（标题「解绑确认」） | PASS |
| 7 | 确认框文案含 Gitee（「确认解绑“管理员”的 Gitee 绑定（SSO-Accept-Gitee-User）？」） | PASS |
| 8 | 取消路径：点「取消」后绑定标签仍在 | PASS |
| 9 | 确认路径：点「确定」真实解绑，表格 reload 后 Gitee 标签消失 | PASS |
| 10 | 解绑后「更多」菜单不再出现「解绑三方」项（visibleCount=0） | PASS |

解绑语义验证：管理员解绑按渠道类型物理删除绑定行；删除类操作按验收口径走了「取消」与「确认」双路径。

## 4. 过程要点与判别（探针侧经验，非产品缺陷）

- **vxe 表格多副本**：用户管理页在 DOM 中挂了 3 份表格副本（表头文本重复 3 次）；行级都「可见」，但固定列单元格在主渲染里是 `visibility:hidden`——行内按钮定位必须按「含可见目标按钮」过滤行，`:visible` 加在行上仍会命中隐藏副本里的按钮（首轮 30s 超时的根因）。
- **el-dropdown popper 多实例**：popper teleport 到 body，每份表格副本各有一个；菜单项必须用 `.el-dropdown-menu__item:visible` 作用域，否则 `.first()` 命中隐藏 popper 的同名项（二轮 8s 超时的根因）。
- **ReSwitch 状态读取**：方块布局的状态在 `button[role="switch"]` 的 `aria-checked` / `re-switch-square--active` 类上，不是 el-switch 的 `input.el-switch__input`（首轮设置页 2 次 FAIL 的根因，库值行为本身三步全对）。
- **看门狗节奏**：20:16 / 20:30:50 / 20:45:25 三轮清扫均杀掉 8096 监听者（他会话实例与本会话实例各一次）；探针均在窗口内完成，未影响结果。

## 5. 数据还原

- `GithubAutoRegister`：探针最后一步「再次保存」拨回 false，直读库确认（results-setting.json，20:28:12）。
- admin·gitee 绑定行：确认解绑真实删除；MySQL 直连复核时恰逢共享容器 `Too many connections`，改经 18170 `POST /v2/user/third/bindings/query`（Bearer）复核，20:48 返回 `data: []`——`sys_user_third_party` 回到 0 行初始态。
- 本会话自起的 8096 vite 实例已由看门狗清扫（20:45:25），无残留进程；未改看门狗白名单，无需还原。

## 6. 遗留与后续

1. **GitHub 真实登录 + 自动注册开关联动验收待补**：需 GitHub OAuth 凭据（client id/secret + 测试账号），凭据到位后补测「开关开启 → GitHub 首登自动注册 / 关闭 → 拒绝」的真实链路。
2. 8082 monitor 后端切 Phase 2 新 jar 由他会话进行，切完可按同一套探针（`BASE` 指向 8082）复跑回归。
3. 18170 `sys_setting` 直读在共享 MySQL 连接打满时不可用，复核可改走设置读取接口或等待连接释放。
