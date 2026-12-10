import type { Component } from "vue";

/** 顶栏大屏入口注册表：宿主注册一个可渲染的 Vue 页面组件。 */
export type HeaderBigscreenLoader = () => Promise<Component>;

let loader: HeaderBigscreenLoader | null = null;

export function registerHeaderBigscreen(next: HeaderBigscreenLoader): void { loader = next; }
export function readHeaderBigscreenLoader(): HeaderBigscreenLoader | null { return loader; }
