import type { ApiContext } from "./api-context";
import type {
  Character,
  CharacterListResponse,
  CharacterGroup,
} from "@/types/character";
import { fixFrontendAssetUrl } from "@/utils/url";

export interface CharacterApi {
  fetchCharacters(groupId?: string): Promise<CharacterListResponse>;
  fetchCharacterGroups(): Promise<CharacterGroup[]>;
  createCharacterGroup(data: { name: string }): Promise<CharacterGroup>;
  updateCharacterGroup(groupId: string, data: { name: string }): Promise<CharacterGroup>;
  deleteCharacterGroup(groupId: string): Promise<{ success: boolean }>;
  fetchCharacter(characterId: string): Promise<Character>;
  createCharacter(characterData: any): Promise<Character>;
  updateCharacter(characterId: string, characterData: any): Promise<Character>;
  deleteCharacter(characterId: string): Promise<{ success: boolean }>;
  /**
   * 通用助手 logo：产品自带静态资源路径，不走头像上传链路。
   * 通用助手头像由产品统一维护，不允许用户替换。
   */
  genericAssistantLogo(): string;
  importCharacters(files: { content: string; filename: string }[]): Promise<CharacterImportResult[]>;
  fetchBuiltinCharacterCatalog(): Promise<CharacterCatalogItem[]>;
  fetchBuiltinCharacterDetail(id: string): Promise<CharacterCatalogDetail>;
  addBuiltinCharacterToRoles(id: string): Promise<{ success: boolean; message: string; alreadyAdded?: boolean; roleId?: string }>;
  fetchRolePrompts(characterId: string): Promise<RolePromptMap>;
  saveRolePrompt(characterId: string, mode: RolePromptMode, data: { content?: string; enabled?: boolean }): Promise<boolean>;
  deleteRolePrompt(characterId: string, mode: RolePromptMode): Promise<boolean>;
  fetchPromptForms(): Promise<PromptForm[]>;
  createPromptForm(data: { formKey: string; formName: string; formIcon?: string; formDescription?: string }): Promise<PromptForm | null>;
  updatePromptForm(formKey: string, data: { formName?: string; formIcon?: string; formDescription?: string; formSort?: number }): Promise<boolean>;
  deletePromptForm(formKey: string): Promise<boolean>;
}

/** 后端逐文件返回的助手导入结果；一个文件可以包含多个助手。 */
export interface CharacterImportResult {
  filename: string;
  status: string;
  imported?: number;
  failed?: number;
  roleId?: number;
  roleIds?: number[];
  message?: string;
}

/** 角色提示词适用形态。build 恒存，其余由用户在角色配置里自定义 */
export type RolePromptMode = string;

/**
 * 提示词形态定义。
 *
 * <p>形态是用户可自定义的（build / plan / 评审 / 只读排查…），会话里的形态切换器
 * 与角色编辑器里的提示词分栏渲染的是<b>同一份</b>列表，所以切换器上每一项都必须
 * 带上中文名、图标和说明——这三样正是 {@link RunModePopover} 直接消费的字段。</p>
 */
export interface PromptForm {
  /** 形态标识，会话的 runMode 存的就是它 */
  formKey: RolePromptMode;
  /** 形态中文名 */
  formName: string;
  /** 图标标识（前端图标注册表 key） */
  formIcon: string | null;
  /** 形态说明 */
  formDescription: string | null;
  /** 是否内置形态（build 恒存，不可删除） */
  builtin: number;
  formSort: number;
}

/** 单个形态下的提示词配置 */
export interface RolePromptEntry {
  /** 正文是否命中分形态表；false 表示继承角色默认 */
  fromTable: boolean;
  /** 实际生效的正文 */
  content: string | null;
  /** 当前角色保存的独立正文；停用时仍供编辑器回显。 */
  configuredContent?: string | null;
  enabled: boolean;
}

/** 形态 → 配置 的映射 */
export interface RolePromptMap {
  roleId: number;
  modes: Record<RolePromptMode, RolePromptEntry>;
  error?: string;
}

export interface CharacterCatalogItem {
  id: string;
  name: string;
  title: string;
  description: string;
  category: string;
  avatar: string;
  added: boolean;
  /** 仅管理员可见模板；后端已对非管理员隐藏，前端据此做第二层过滤 */
  adminOnly?: boolean;
}

export interface CharacterCatalogSkill {
  id: string;
  name: string;
}

export interface CharacterCatalogDetail {
  id: string;
  name: string;
  title: string;
  description: string;
  category: string;
  avatar: string;
  modelType: string;
  added: boolean;
  tags: string[];
  prompts: string[];
  skills: CharacterCatalogSkill[];
  /** 仅管理员可见模板；非管理员市场卡片据此隐藏 */
  adminOnly?: boolean;
}

/**
 * 归一化角色 settings：字符串则解析，确保返回对象（无有效内容时返回 null）。
 */
const normalizeSettings = (raw: any): any => {
  let settings = raw;
  if (typeof settings === "string") {
    try {
      settings = JSON.parse(settings);
    } catch {
      settings = null;
    }
  }
  if (!settings || typeof settings !== "object") return null;
  return settings;
};

/**
 * 将后端 SysAiRole 实体字段映射为前端 Character 结构。
 * - settings 后端以 JSON 字符串存储，这里解析回对象
 * - model（角色绑定模型）映射为前端 modelId
 */
const mapRoleItem = (item: any) => {
  let settings: any = item.settings;
  if (typeof settings === "string" && settings.trim()) {
    try {
      settings = JSON.parse(settings);
    } catch {
      settings = {};
    }
  } else if (!settings || typeof settings !== "object") {
    settings = {};
  }
  const name = item.sysAiRoleName || item.name || "未命名角色";
  const boundModel = item.modelId ?? item.model ?? null;
  return {
    ...item,
    id: item.id,
    name,
    title: item.sysAiRoleName || item.title || name,
    description: item.description || "",
    avatarUrl: item.sysAiRoleAvatar || item.avatar || item.avatarUrl || "",
    systemPrompt: item.sysAiRoleSystemPrompt || item.systemPrompt || settings.systemPrompt || "",
    modelId: boundModel,
    model_id: boundModel,
    temperature: item.temperature ?? null,
    settings,
  };
};

export const characterApi: CharacterApi = {
  async fetchCharacters(this: ApiContext, groupId?: string) {
    const params = groupId ? `?groupId=${groupId}` : "";
    const raw = await this._request(`/roles${params}`);
    // 后端返回数组，映射字段名到前端期望格式
    const list = Array.isArray(raw) ? raw : (raw?.items || []);
    // 通用助手（code=general-assistant）头像：产品自带 logo，不走上传链路 —— 后端 avatar 字段
    // 存的是接口路径且 1.svg 只是首字占位图，这里统一换成产品 logo。
    // 只认 code：种子角色会占用小主键，按 id 判定会把普通角色头像换成产品 logo。
    const logo = characterApi.genericAssistantLogo();
    const items = list.map((item: any) => {
      const mapped = mapRoleItem(item);
      if (mapped.code === 'general-assistant') {
        mapped.avatarUrl = logo;
      }
      return mapped;
    });
    return {
      items,
      total: items.length,
      page: 1,
      pageSize: items.length,
    };
  },

  async fetchCharacterGroups(this: ApiContext) {
    const raw = await this._request("/role-groups");
    return Array.isArray(raw) ? raw : (raw?.items || []);
  },

  async createCharacterGroup(this: ApiContext, data: { name: string }) {
    return await this._request("/role-groups", { method: "POST", data });
  },

  async updateCharacterGroup(this: ApiContext, groupId: string, data: { name: string }) {
    return await this._request(`/role-groups/${groupId}`, {
      method: "PUT",
      data,
    });
  },

  async deleteCharacterGroup(this: ApiContext, groupId: string) {
    return await this._request(`/role-groups/${groupId}`, {
      method: "DELETE",
    });
  },

  async fetchCharacter(this: ApiContext, characterId: string) {
    const raw = await this._request(`/roles/${characterId}`);
    // 后端字段名映射到前端期望格式；通用助手头像同样换产品 logo（与列表同口径，只认 code）
    const mapped = mapRoleItem(raw);
    if (mapped.code === 'general-assistant') {
      mapped.avatarUrl = characterApi.genericAssistantLogo();
    }
    return mapped;
  },

  async createCharacter(this: ApiContext, characterData: any) {
    // 前端字段名映射到后端实体字段名
    const settings = normalizeSettings(characterData.settings);
    const backendData = {
      code: characterData.code || characterData.name || characterData.sysAiRoleCode,
      name: characterData.title || characterData.name || characterData.sysAiRoleName,
      description: characterData.description || "",
      systemPrompt: characterData.systemPrompt || settings?.systemPrompt || "",
      model: characterData.modelId ?? characterData.model ?? null,
      temperature: characterData.temperature ?? null,
      groupId: characterData.groupId ?? null,
      settings: settings ? JSON.stringify(settings) : null,
    };
    const res = await this._request("/roles", {
      method: "POST",
      data: backendData,
    });
    // 后端返回保存后的实体，映射为前端 Character 结构（含 id，供头像上传使用）
    return mapRoleItem(res);
  },

  async updateCharacter(this: ApiContext, characterId: string, characterData: any) {
    // 通用助手头像锁死产品 logo：即使设置面板传了 avatarUrl/avatarFile 也忽略，
    // 防止用户替换（产品统一维护）。其它字段正常更新。
    // 注意 backendData 原本就不含 avatar/avatarUrl 字段（头像走独立上传接口），
    // 这里只需把回显用的 characterData 锁死，uploadAvatar 调用方同样会看到 null 而跳过。
    if (String(characterId) === '1') {
      characterData = { ...characterData, avatarUrl: characterApi.genericAssistantLogo(), avatarFile: null };
    }
    const settings = normalizeSettings(characterData.settings);
    const backendData = {
      name: characterData.title || characterData.name,
      description: characterData.description,
      systemPrompt: characterData.systemPrompt || settings?.systemPrompt,
      ...(Object.prototype.hasOwnProperty.call(characterData, "modelId") ||
        Object.prototype.hasOwnProperty.call(characterData, "model")
        ? { model: characterData.modelId ?? characterData.model ?? null }
        : {}),
      temperature: characterData.temperature ?? null,
      ...(Object.prototype.hasOwnProperty.call(characterData, "groupId")
        ? { groupId: characterData.groupId ?? null }
        : {}),
      settings: settings ? JSON.stringify(settings) : null,
    };
    return await this._request(`/roles/${characterId}`, {
      method: "PUT",
      data: backendData,
    });
  },

  async deleteCharacter(this: ApiContext, characterId: string) {
    // 通用助手（id=1）系统内置不可删除：前端隐藏按钮是第一道，后端接口同样拒绝，
    // 这里提前拦截，省一次失败请求，错误信息与后端口径对齐。
    if (String(characterId) === '1') {
      throw new Error('通用助手为系统内置，不允许删除');
    }
    return await this._request(`/roles/${characterId}`, {
      method: "DELETE",
    });
  },

  /**
   * 通用助手 logo：产品自带静态资源（public/images/guada_logo.png），
   * 不走角色头像上传链路 —— 通用助手头像由产品统一维护，不允许用户替换。
   */
  genericAssistantLogo(): string {
    // 2026-11-20 修复 DEF-04：裸相对路径在 /chat/** 深层路由下被解析成
    // /chat/images/**（public 资源实际在 /images/**），roles 页反复 404。
    // 走 fixFrontendAssetUrl 拼应用 base：独立运行 '/'、内嵌宿主 '/system/' 均命中。
    return fixFrontendAssetUrl("/images/guada_logo.png");
  },

  async importCharacters(this: ApiContext, files: { content: string; filename: string }[]) {
    return await this._request("/roles/import", {
      method: "POST",
      data: { files },
    });
  },

  async fetchBuiltinCharacterCatalog(this: ApiContext) {
    const raw = await this._request("/roles/catalog/builtin");
    return Array.isArray(raw) ? raw : (raw?.items || []);
  },

  async fetchBuiltinCharacterDetail(this: ApiContext, id: string) {
    return await this._request(`/roles/catalog/builtin/${encodeURIComponent(id)}`);
  },

  async addBuiltinCharacterToRoles(this: ApiContext, id: string) {
    return await this._request(`/roles/catalog/builtin/${id}/add`, {
      method: "POST",
    });
  },

  async fetchRolePrompts(this: ApiContext, characterId: string) {
    return (await this._request(`/roles/${characterId}/prompts`)) as RolePromptMap;
  },

  async saveRolePrompt(this: ApiContext, characterId: string, mode: RolePromptMode,
                        data: { content?: string; enabled?: boolean }) {
    return await this._request(`/roles/${characterId}/prompts/${mode}`, {
      method: "PUT",
      data,
    });
  },

  async deleteRolePrompt(this: ApiContext, characterId: string, mode: RolePromptMode) {
    return await this._request(`/roles/${characterId}/prompts/${mode}`, {
      method: "DELETE",
    });
  },

  async fetchPromptForms(this: ApiContext) {
    const raw = await this._request("/prompt-forms");
    return Array.isArray(raw) ? raw : (raw?.items || []);
  },

  async createPromptForm(this: ApiContext, data: { formKey: string; formName: string; formIcon?: string; formDescription?: string }) {
    return await this._request("/prompt-forms", { method: "POST", data });
  },

  async updatePromptForm(this: ApiContext, formKey: string,
                         data: { formName?: string; formIcon?: string; formDescription?: string; formSort?: number }) {
    return await this._request(`/prompt-forms/${encodeURIComponent(formKey)}`, {
      method: "PUT",
      data,
    });
  },

  async deletePromptForm(this: ApiContext, formKey: string) {
    return await this._request(`/prompt-forms/${encodeURIComponent(formKey)}`, {
      method: "DELETE",
    });
  },
};
