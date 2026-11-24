/**
 * 确认弹窗布尔语义 —— 统一从 @repo/core 导出（B1 收口：单一实现）。
 *
 * 语义：确认返回 true，取消 / 关闭 / 确认框自身失败一律返回 false，永不抛出。
 * 本文件保留为兼容 shim：既有 `../../shared/confirmThen` 导入点无需改动。
 */
export { confirmThen } from '@repo/core';
