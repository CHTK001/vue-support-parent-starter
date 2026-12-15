/**
 * onlineStats 门户测试：只测在线统计的公开 API（登录类型映射、账号聚合、按类型日汇总）。
 *
 * 运行：node --experimental-strip-types onlineStats.test.ts
 * 说明：多类型真实登录在当前环境不可构造（无短信/SMTP 通道、无三方授权账号），
 * 因此以真实契约数据验证「同账号多类型分组 + 按类型下钻汇总」的逻辑边界。
 */
import {
  accountKeyOf,
  aggregateOnlineAccounts,
  loginTypeLabel,
  normalizeLoginType,
  sumAccountsOnDay,
  sumAccountsOnDayByType,
} from "./onlineStats.ts";
import type { OnlineUser } from "../api/types.ts";

let passed = 0;
let failed = 0;
function check(label: string, cond: boolean, detail = "") {
  if (cond) {
    passed++;
    console.log(`PASS ${label}`);
  } else {
    failed++;
    console.log(`FAIL ${label} ${detail}`);
  }
}

function user(partial: Partial<OnlineUser>): OnlineUser {
  return partial as OnlineUser;
}

// 1. 登录类型全量映射（AuthType 各入口）
const labels: Array<[string, string]> = [
  ["WEB", "\u7f51\u9875"],
  ["GITEE", "Gitee"],
  ["SMS", "\u77ed\u4fe1"],
  ["EMAIL", "\u90ae\u7bb1"],
  ["THIRD_PARTY", "\u7b2c\u4e09\u65b9"],
  ["WECHAT_ENTERPRISE", "\u4f01\u4e1a\u5fae\u4fe1"],
  ["WX_MINI_APP", "\u5fae\u4fe1\u5c0f\u7a0b\u5e8f"],
  ["TENANT", "\u79df\u6237"],
  ["STUDENT", "\u5b66\u751f"],
  ["TEMPORARY", "\u4e34\u65f6"],
  ["STATIC", "\u9759\u6001\u8d26\u53f7"],
  ["SYSTEM", "\u7cfb\u7edf"],
];
for (const [key, expected] of labels) {
  check(`label-${key}`, loginTypeLabel(key) === expected, loginTypeLabel(key));
}

// 2. 未知/空值不得冒充具体类型
for (const v of [null, undefined, "", "  ", "UNKNOWN"]) {
  check(`label-unknown-${String(v)}`, loginTypeLabel(v) === "\u672a\u8fd4\u56de\u767b\u5f55\u65b9\u5f0f", loginTypeLabel(v));
}
check("label-unknown-keeps-raw", loginTypeLabel("wechat-mini") === "\u5176\u4ed6\uff08WECHAT_MINI\uff09", loginTypeLabel("wechat-mini"));

// 3. 类型归一化：空格/短横线/大小写同源
check("norm-trim-dash", normalizeLoginType("  wechat-mini ") === "WECHAT_MINI", normalizeLoginType("  wechat-mini "));
check("norm-space", normalizeLoginType("Github QQ") === "GITHUB_QQ", normalizeLoginType("Github QQ"));
check("norm-empty", normalizeLoginType("") === "UNKNOWN", normalizeLoginType(""));

// 4. 账号聚合键：userId 优先，缺失回落用户名，都没有则丢弃
check("key-userId", accountKeyOf(user({ userId: 9, username: "a" })) === "id:9", accountKeyOf(user({ userId: 9, username: "a" })));
check("key-username", accountKeyOf(user({ username: "only-name" })) === "name:only-name", accountKeyOf(user({ username: "only-name" })));
check("key-empty", accountKeyOf(user({})) === "", accountKeyOf(user({})));

// 5. 同账号多类型：会话真实类型各自入组，日聚合按账号取最大值
const multi = aggregateOnlineAccounts([
  user({
    userId: 2,
    username: "admin",
    loginType: "WEB",
    loginDays: [{ date: "2026-12-10", total: 5, success: 5, fail: 0 } as never],
  }),
  user({
    userId: 2,
    username: "admin",
    loginType: "GITEE",
    loginDays: [{ date: "2026-12-10", total: 3, success: 2, fail: 1 } as never],
  }),
]);
check("multi-account-count", multi.length === 1, String(multi.length));
check("multi-sessions", multi[0]?.sessions === 2, String(multi[0]?.sessions));
check(
  "multi-type-keys",
  JSON.stringify(multi[0]?.loginTypeKeys) === JSON.stringify(["WEB", "GITEE"]),
  JSON.stringify(multi[0]?.loginTypeKeys),
);
check("multi-day-max", multi[0]?.days.get("2026-12-10")?.total === 5, String(multi[0]?.days.get("2026-12-10")?.total));
check(
  "multi-day-by-type-web",
  multi[0]?.daysByType.get("2026-12-10")?.get("WEB")?.total === 5,
  String(multi[0]?.daysByType.get("2026-12-10")?.get("WEB")?.total),
);
check(
  "multi-day-by-type-gitee",
  multi[0]?.daysByType.get("2026-12-10")?.get("GITEE")?.total === 3,
  String(multi[0]?.daysByType.get("2026-12-10")?.get("GITEE")?.total),
);

// 6. 下钻汇总：按账号去重后按类型取当日口径
const allDay = sumAccountsOnDay(multi, "2026-12-10");
check("sum-day-account", allDay.total === 5 && allDay.success === 5, JSON.stringify(allDay));
const giteeDay = sumAccountsOnDayByType(multi, "2026-12-10", "GITEE");
check("sum-day-type-gitee", giteeDay.total === 3 && giteeDay.success === 2 && giteeDay.fail === 1, JSON.stringify(giteeDay));
const smsDay = sumAccountsOnDayByType(multi, "2026-12-10", "SMS");
check("sum-day-type-absent", smsDay.total === 0 && smsDay.success === 0 && smsDay.fail === 0, JSON.stringify(smsDay));

// 7. 行内 loginType 优先于会话类型（后端列表行透传类型时不得落回会话首行）
const dayLevel = aggregateOnlineAccounts([
  user({
    userId: 7,
    username: "day-type",
    loginType: "WEB",
    loginDays: [{ date: "2026-12-11", total: 4, success: 4, fail: 0, loginType: "SMS" } as never],
  }),
]);
check(
  "day-type-overrides-session",
  dayLevel[0]?.daysByType.get("2026-12-11")?.get("SMS")?.total === 4
    && !dayLevel[0]?.daysByType.get("2026-12-11")?.has("WEB"),
  JSON.stringify([...(dayLevel[0]?.daysByType.get("2026-12-11")?.entries() ?? [])]),
);

// 8. 同名不同账号不得被合并（聚合键是 userId）
const sameName = aggregateOnlineAccounts([
  user({ userId: 11, username: "dup", loginType: "WEB" }),
  user({ userId: 12, username: "dup", loginType: "WEB" }),
]);
check("same-name-distinct", sameName.length === 2, String(sameName.length));

console.log(`==== RESULT ${passed}/${passed + failed} ====`);
process.exit(failed === 0 ? 0 : 1);
