import { ref, reactive } from 'vue'

/**
 * 设置中心面板保存状态注册表（单例）。
 *
 * <p>设置中心 38 个面板的保存形态不一：自动保存（防抖）、即时保存（改即存）、
 * 手动保存（点保存才落库）混在一起，且没有任何未保存拦截 —— 手动保存型面板
 * 改了切页签就静默丢弃。本注册表只负责「报告状态」：每个面板在自己的生命周期内
 * 上报 {@link SettingsPanelSaveState}（dirty / saving / savedAt / lastError），
 * 壳层据此渲染状态条并在离开时拦截。</p>
 *
 * <p>约定：</p>
 * <ul>
 *   <li>手动保存型面板：表单与已落库值不一致时上报 dirty=true，保存成功清零。</li>
 *   <li>自动/即时保存型面板：防抖等待期上报 dirty=true（表示「改动还没落库」），
 *       保存开始上报 saving=true，成功写 savedAt 并清 dirty，失败写 lastError
 *       且恢复 dirty=true（避免状态条显示「已保存」误导）。</li>
 *   <li>面板卸载时自动注销，避免已销毁面板的状态残留阻塞离开拦截。</li>
 * </ul>
 */

/** 单个面板的保存状态 */
export interface SettingsPanelSaveState {
    /** 面板标识（tab path） */
    id: string
    /** 有未落库改动 */
    dirty: boolean
    /** 正在保存 */
    saving: boolean
    /** 最近一次保存成功的时间戳（毫秒），无则为 null */
    savedAt: number | null
    /** 最近一次保存失败的原因，无则为空串 */
    error: string
}

/** 全部已注册面板状态（按 tab path 索引） */
const panelStates = reactive<Record<string, SettingsPanelSaveState>>({})

/** 当前 tab 的状态（壳层状态条用）；未注册时为 undefined */
const currentState = ref<SettingsPanelSaveState | undefined>(undefined)

/**
 * 上报面板保存状态。
 *
 * <p>面板在 mounted 后把状态对象登记进来（直接持有同一引用并原地改字段），
 * 组件内状态变化会自动反映到壳层状态条上，因为对象是响应式的。</p>
 *
 * @param state 面板状态对象（会被登记进注册表）
 * @returns 注销函数（面板卸载时调用）
 */
export function registerSettingsPanel(state: SettingsPanelSaveState): () => void {
    panelStates[state.id] = state
    return () => {
        if (panelStates[state.id] === state) delete panelStates[state.id]
    }
}

/**
 * 取得指定 tab 的保存状态（响应式）。
 *
 * @param id tab path
 * @returns 状态对象引用；未注册时为 undefined
 */
export function getSettingsPanelState(id: string): SettingsPanelSaveState | undefined {
    return panelStates[id]
}

/**
 * 是否还有任意已注册面板处于未保存状态。
 *
 * @returns 任一面板 dirty 或 saving 时为 true
 */
export function hasUnsavedSettings(): boolean {
    return Object.values(panelStates).some((s) => s.dirty || s.saving)
}

/**
 * 设置当前 tab（供壳层状态条订阅）。
 *
 * @param id 当前 tab path；空串表示无当前面板时清空
 */
export function setCurrentSettingsPanel(id: string): void {
    currentState.value = id ? panelStates[id] : undefined
}

/**
 * 切换当前 tab 时同步 currentState 引用（在 watch 里调用）。
 *
 * <p>注意：panelStates 是 reactive 字典，按 id 取值即可拿到响应式对象；
 * tab 切换时若新面板尚未 mounted（状态未注册），currentState 为 undefined，
 * 状态条不渲染，符合「还没改动就不显示」的预期。</p>
 */
export function useSettingsSaveStatus() {
    return {
        panelStates,
        currentState,
        registerSettingsPanel,
        getSettingsPanelState,
        hasUnsavedSettings,
        setCurrentSettingsPanel,
    }
}
