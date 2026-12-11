/**
 * 树形结构工具（迁移自 koi/utils/index.ts 中无 i18n 依赖的部分）
 */

/** 路径匹配器（支持 * / ** 通配） */
export function isPathMatch(pattern: string, path: string): boolean {
  const regexPattern = pattern
    .replace(/\//g, "\\/")
    .replace(/\*\*/g, "__DOUBLE_STAR__")
    .replace(/\*/g, "[^\\/]*")
    .replace(/__DOUBLE_STAR__/g, ".*");
  const regex = new RegExp(`^${regexPattern}$`);
  return regex.test(path);
}

/**
 * 构造树型结构数据
 * @param data 数据源
 * @param id id 字段 默认 'id'
 * @param parentId 父节点字段 默认 'parentId'
 * @param children 孩子节点字段 默认 'children'
 */
export function handleTree(data: any, id?: any, parentId?: any, children?: any) {
  const config = {
    id: id || "id",
    parentId: parentId || "parentId",
    childrenList: children || "children",
  };

  const childrenListMap: any = {};
  const nodeIds: any = {};
  const tree: any = [];

  for (const d of data) {
    const pId = d[config.parentId];
    if (childrenListMap[pId] == null) {
      childrenListMap[pId] = [];
    }
    nodeIds[d[config.id]] = d;
    childrenListMap[pId].push(d);
  }

  for (const d of data) {
    const pId = d[config.parentId];
    if (nodeIds[pId] == null) {
      tree.push(d);
    }
  }

  for (const t of tree) {
    adaptToChildrenList(t);
  }

  function adaptToChildrenList(o: any) {
    if (childrenListMap[o[config.id]] !== null) {
      o[config.childrenList] = childrenListMap[o[config.id]];
    }
    if (o[config.childrenList]) {
      for (const c of o[config.childrenList]) {
        adaptToChildrenList(c);
      }
    }
  }

  return tree;
}

/** 将扁平列表转换为树形结构 */
export function handleToTree(data: any, id?: any, parentId?: any, children?: any) {
  const config = {
    id: id || "id",
    parentId: parentId || "parentId",
    childrenList: children || "children",
  };

  const map = new Map();
  const tree: any = [];

  data.forEach((item: any) => {
    const node = { ...item };
    node[config.childrenList] = [];
    map.set(String(node[config.id]), node);
  });

  data.forEach((item: any) => {
    const node = map.get(String(item[config.id]));
    const pId = String(item[config.parentId]);
    if (pId !== "null" && pId !== "undefined" && map.has(pId)) {
      map.get(pId)[config.childrenList].push(node);
    } else {
      tree.push(node);
    }
  });

  return tree;
}

/** 把日期范围构造成 beginTime AND endTime */
export function koiDatePicker(searchParams: object, dateRange: any, propName1?: string, propName2?: string) {
  searchParams = typeof searchParams === "object" && searchParams !== null && !Array.isArray(searchParams) ? searchParams : {};
  dateRange = Array.isArray(dateRange) ? dateRange : [];
  if (propName1 != null && propName1 != "" && propName2 != null && propName2 != "") {
    const dataParams: any = {};
    dataParams[propName1] = dateRange[0];
    dataParams[propName2] = dateRange[1];
    return Object.assign({}, searchParams, dataParams);
  }
  const dataParams = {
    beginTime: dateRange[0],
    endTime: dateRange[1],
  };
  return Object.assign({}, searchParams, dataParams);
}

/** 回显数据字典，进行状态翻译（数组对象） */
export function selectDictLabel(dataList: any, value: any) {
  if (value === undefined || value === null || value === "") {
    return "";
  }
  const actions = [];
  Object.keys(dataList).forEach((key) => {
    if (dataList[key].dictValue === "" + value) {
      actions.push(dataList[key].dictLabel);
    }
  });
  if (actions.length === 0) {
    actions.push(value);
  }
  return actions.join("");
}

/** 使用递归过滤出需要渲染在左侧菜单动态数据的列表（剔除 isVisible == 0 隐藏菜单与 remind 脱离菜单控制的行） */
export function getShowStaticAndDynamicMenuList(menuList: any) {
  const newMenuList: any = JSON.parse(JSON.stringify(menuList));
  return newMenuList.filter((item: any) => {
    // remind = true 只注册路由，不被当作菜单处理
    const remind = item.remind !== undefined ? item.remind : item.meta?.remind;
    if (remind === true || remind === 1 || remind === "1") return false;
    const v = item.isVisible !== undefined ? item.isVisible : item.meta?.isVisible;
    if (v == null) return true;
    return v == 1 || v === true;
  });
}

/**
 * 递归剪枝：把「只注册路由、不进菜单」的节点从菜单树里摘掉。
 *
 * <p>{@link getShowStaticAndDynamicMenuList} 只过滤顶层数组，分组 children 里的
 * showLink:false / isVisible:0 子项原样保留。分组布局（LayoutGroup）的
 * ReAsideSubMenu 会在 isGroup 分支再过滤一次，而垂直 / 经典 / 双栏 / 分栏 / 横向
 * 布局的递归菜单组件直接渲染 children —— 切一次布局，「告警策略 / 远程控制 /
 * 主机账号 / APM 旧地址」这类隐藏路由就会冒到侧边栏。</p>
 *
 * <p>在菜单数据层统一剪一次，所有布局共用同一份结论；没有可见子项的分组
 * 整组丢弃，避免出现点不开的空分组。面包屑用的列表不经过这里（隐藏页仍按
 * activeMenu 高亮）。</p>
 */
export function pruneHiddenMenuTree(menuList: any): any[] {
  if (!Array.isArray(menuList)) return [];
  const result: any[] = [];
  for (const item of menuList) {
    if (!item) continue;
    const remind = item.remind !== undefined ? item.remind : item.meta?.remind;
    if (remind === true || remind === 1 || remind === "1") continue;
    // showLink:false 是路由原始字段（buildMenuFromRoutes 会换算成 isVisible:0），
    // 这里一并识别，菜单树/路由树两种输入都不会漏。
    const showLink = item.showLink !== undefined ? item.showLink : item.meta?.showLink;
    if (showLink === false) continue;
    const visible = item.isVisible !== undefined ? item.isVisible : item.meta?.isVisible;
    if (visible != null && !(visible == 1 || visible === true)) continue;
    const hadChildren = Array.isArray(item.children) && item.children.length > 0;
    const children = pruneHiddenMenuTree(item.children);
    // 没有标题的节点不能渲染成菜单：叶子直接丢弃；有子项则把可见子项提升上来，
    // 不能留一个空标题的分组头（真实事故：兼容跳板路由没有 meta，侧栏出现空白项）。
    const rawTitle = item.title ?? item.meta?.title;
    if (rawTitle == null || String(rawTitle).trim() === "") {
      if (children.length) result.push(...children);
      continue;
    }
    // 原本是分组（没有页面入口）、子项全被剪掉 → 整组丢弃，避免空分组；
    // 自身有 component / redirect 的节点仍保留（它本身是可打开的页面）。
    if (hadChildren && children.length === 0 && !item.component && !item.redirect) continue;
    result.push(children.length ? { ...item, children } : { ...item, children: undefined });
  }
  return result;
}

/**
 * 单根炸开：当顶级只有一个一级「分组菜单」（含 children）时，把它的子菜单提升为顶级。
 * 首页/工作台等非分组节点始终保留，不参与分组计数。
 *
 * 判定「非分组节点」：path 为 "/" 或 name 为 "layout"（首页 layout 节点）。
 * @returns 新数组；不满足条件时原样返回（深拷贝后）。
 */
export function applyFlattenSingleRoot(menuList: any) {
  const list: any[] = JSON.parse(JSON.stringify(menuList || []));
  const isHomeNode = (it: any) => it.path === "/" || it.name === "layout";
  const groups = list.filter((it) => !isHomeNode(it) && Array.isArray(it.children) && it.children.length > 0);
  if (groups.length !== 1) return list;
  const root = groups[0];
  // 用该分组的子菜单替换它在顶级的位置；首页等其它节点保持原位
  return list.flatMap((it) => (it === root ? it.children : [it]));
}

/** 使用递归找出所有面包屑存储到 pinia 中 */
export const getAllBreadcrumbList = (menuList: any, parent = [], result: { [key: string]: any } = {}) => {
  for (const item of menuList) {
    result[item.path] = [...parent, item];
    if (item.children) getAllBreadcrumbList(item.children, result[item.path], result);
  }
  return result;
};

/** 根据 activeMenu 找到所有层级面包屑 */
export const findRouteByActiveMenu = (routes: any, activeMenu: any) => {
  const dfs = (node: any, path: any) => {
    const currentNode = { ...node };
    delete currentNode.children;
    const currentPath = [...path, currentNode];
    if (node.path === activeMenu) {
      return currentPath;
    }
    if (node.children && node.children.length > 0) {
      for (const child of node.children) {
        const result: any = dfs(child, currentPath);
        if (result) return result;
      }
    }
    return null;
  };
  for (const route of routes) {
    const result = dfs(route, []);
    if (result) return result;
  }
  return null;
};

/** 根据 activeMenu 找到所有层级面包屑和里面的 children */
export const findRouteChildrenByActiveMenu = (routes: any, activeMenu: any) => {
  const dfs = (node: any, path: any) => {
    const currentNode = { ...node };
    const currentPath = [...path, currentNode];
    if (node.path === activeMenu) {
      return currentPath;
    }
    if (node.children && node.children.length > 0) {
      for (const child of node.children) {
        const result: any = dfs(child, currentPath);
        if (result) return result;
      }
    }
    return null;
  };
  for (const route of routes) {
    const result = dfs(route, []);
    if (result) return result;
  }
  return null;
};
