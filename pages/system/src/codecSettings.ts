import type { SysSetting } from "./api/types";

/**
 * 传输加密开关之间存在响应依赖：响应加密（CodecResponseOpen）需要请求侧
 * 协商材料（keylog 的临时公钥经请求头携带），请求关闭时后端不产出响应
 * 信封，单独打开响应开关不会加密任何响应，界面必须显式拦截而不是
 * 静默保存。判定只认配置行本身的值，与分组无关。
 */
export const CODEC_REQUEST_OPEN = "CodecRequestOpen";
export const CODEC_RESPONSE_OPEN = "CodecResponseOpen";

/** 配置行当前值是否为真（与 SettingValueEditor 的布尔口径一致） */
export function settingValueOn(row: SysSetting | undefined): boolean {
  return row?.sysSettingValue === "true";
}

/** 按名称取配置行（名称唯一决定开关语义，不按分组/编码猜） */
export function findSettingByName(rows: SysSetting[], name: string): SysSetting | undefined {
  return rows.find((r) => r.sysSettingName === name);
}

/**
 * 校验即将保存的配置集合中响应加密依赖是否成立。
 *
 * @param rows 保存后的全量配置（含本次改动），用于读请求开关的最终值
 * @returns 违规说明；通过返回空串
 */
export function codecDependencyError(rows: SysSetting[]): string {
  const responseRow = findSettingByName(rows, CODEC_RESPONSE_OPEN);
  if (!settingValueOn(responseRow)) return "";
  const requestRow = findSettingByName(rows, CODEC_REQUEST_OPEN);
  if (settingValueOn(requestRow)) return "";
  return "响应体加密依赖请求体加密：请先开启「请求体加密」，或关闭「响应体加密」后再保存。";
}
