/**
 * codecSettings 门户测试：只测公共 API 的业务结论
 * （响应加密依赖请求加密），不测内部实现细节。
 * 运行：node --experimental-strip-types codecSettings.test.ts（或经包内测试器）
 */
import { codecDependencyError, findSettingByName, settingValueOn } from "./codecSettings.ts";
import type { SysSetting } from "./api/types.ts";

function row(name: string, value: string): SysSetting {
  return { sysSettingName: name, sysSettingValue: value } as SysSetting;
}

let passed = 0;
let failed = 0;
function check(label: string, cond: boolean) {
  if (cond) {
    passed++;
    console.log(`PASS ${label}`);
  } else {
    failed++;
    console.log(`FAIL ${label}`);
  }
}

// 请求关 + 响应开：必须拦截并给出可读原因
check(
  "resp-on-req-off-blocked",
  codecDependencyError([row("CodecRequestOpen", "false"), row("CodecResponseOpen", "true")]) !== "",
);
// 请求开 + 响应开：放行
check(
  "both-on-ok",
  codecDependencyError([row("CodecRequestOpen", "true"), row("CodecResponseOpen", "true")]) === "",
);
// 请求开 + 响应关：放行
check(
  "resp-off-ok",
  codecDependencyError([row("CodecRequestOpen", "true"), row("CodecResponseOpen", "false")]) === "",
);
// 两者都关：放行
check(
  "both-off-ok",
  codecDependencyError([row("CodecRequestOpen", "false"), row("CodecResponseOpen", "false")]) === "",
);
// 无响应行：不误拦
check("no-response-row-ok", codecDependencyError([row("CodecRequestOpen", "false")]) === "");
// 无请求行且响应开：按依赖不成立拦截（前端不知道请求状态时不能放行假生效）
check(
  "resp-on-req-missing-blocked",
  codecDependencyError([row("CodecResponseOpen", "true")]) !== "",
);
// 名称查找精确匹配，不串名
check(
  "find-by-name-exact",
  findSettingByName([row("CodecRequestOpenX", "true"), row("CodecRequestOpen", "false")], "CodecRequestOpen")?.sysSettingValue === "false",
);
// 布尔口径：仅字面量 true 为开
check("value-on-true-only", settingValueOn(row("X", "true")) && !settingValueOn(row("X", "TRUE")) && !settingValueOn(row("X", "1")) && !settingValueOn(undefined));

console.log(`==== RESULT passed=${passed} failed=${failed} ====`);
if (failed > 0) process.exit(1);
