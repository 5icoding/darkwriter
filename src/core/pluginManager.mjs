/**
 * pluginManager.mjs — 插件管理器
 *
 * 内置插件：静态 import（esbuild 可追踪，打包进 exe）
 * 扩展插件：运行时动态加载，路径适配 SEA / 开发两种环境
 *
 * 返回结构：
 *   commands    — 所有插件命令合集
 *   agentTools  — 所有插件 agent 工具合集 { tools, handlers }
 *   startups    — 所有插件启动钩子数组
 */

import { existsSync, readdirSync, readFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath, pathToFileURL } from "url";
import { isSea } from "node:sea";
import * as cmd from "./cmd.mjs";

// ── 分类定义（顺序固定，编号固定）────────────────────────────────────────
// plugins 字段为插件 name 列表（对应 plugin.json 中的 name 字段）
// direct: true 表示选中该分类时直接执行第一个工具命令，跳过子菜单
const CATEGORIES = [
  { num: 1, icon: '[管]', name: '自我管理', plugins: ['task', 'plan'],                                        direct: false },
  { num: 2, icon: '[英]', name: '英语学习', plugins: ['trainWord', 'trainSentence', 'trainParagraph'],         direct: false },
  { num: 3, icon: '[文]', name: '语文学习', plugins: [],                                                      direct: false },
  { num: 4, icon: '[AI]', name: 'AI 对话',  plugins: ['chat'],                                                direct: true  },
  { num: 5, icon: '[数]', name: '数学学习', plugins: [],                                                      direct: false },
  { num: 6, icon: '[写]', name: '写作训练', plugins: ['notepad'],                                             direct: false },
  { num: 7, icon: '[码]', name: '编程学习', plugins: ['vim', 'ide'],                                          direct: false },
  { num: 8, icon: '[键]', name: '基础训练', plugins: ['trainKey'],                                            direct: false },
  { num: 9, icon: '[乐]', name: '娱乐游戏', plugins: ['sl', 'paino'],                                         direct: false },
];

// ── 静态内置插件注册表 ──────────────────────────────────────────────────────
// esbuild 在构建时跟踪这些静态 import，将所有插件代码打包进 bundle.cjs
import * as configPlugin   from "../plugins/config/config.mjs";
import * as dashboardPlugin from "../plugins/dashboard/dashboard.mjs";
import * as dataPlugin      from "../plugins/data/data.mjs";
import * as pluginPlugin    from "../plugins/plugin/plugin.mjs";
import * as sitePlugin      from "../plugins/site/site.mjs";
import * as systemPlugin    from "../plugins/system/system.mjs";
import * as themePlugin     from "../plugins/theme/theme.mjs";
const BUILTIN_PLUGINS = [
  {
    name: "config",
    meta: {
      displayName: "配置信息",
      groups: { config: ["/config"] },
    },
    module: configPlugin,
  },
  {
    name: "site",
    meta: {
      displayName: "站点信息",
      groups: { site: ["/site"] },
    },
    module: sitePlugin,
  },
  {
    name: "system",
    meta: {
      displayName: "系统命令",
      groups: {
        system:  ["/help", "/clear"],
        auth:    ["/login", "/logout", "/whoami"],
        process: ["/exit", "/quit"],
        version: ["/version", "/update"],
      },
      pointcuts: {
        "/login": { category: "login", action: "login" },
        "/exit":  { category: "login", action: "exit" },
      },
    },
    module: systemPlugin,
  },
  {
    name: "dashboard",
    meta: {
      displayName: "数据看板",
      groups: { dashboard: ["/dashboard"] },
    },
    module: dashboardPlugin,
  },
  {
    name: "theme",
    meta: {
      displayName: "控制台主题",
      groups: { theme: ["/theme"] },
    },
    module: themePlugin,
  },
  {
    name: "data",
    meta: {
      displayName: "数据库浏览",
      groups: { data: ["/data"] },
    },
    module: dataPlugin,
  },
  {
    name: "plugin",
    meta: {
      displayName: "插件管理",
      groups: { plugin: ["/plugin"] },
    },
    module: pluginPlugin,
  },
];

// ── 路径解析 ────────────────────────────────────────────────────────────────
const __dirname = dirname(fileURLToPath(import.meta.url));

/** SEA 环境下扩展插件目录 = exe 所在目录/extensions；开发模式沿用源码目录 */
function getExtensionsDir() {
  if (isSea()) {
    return join(dirname(process.execPath), "extensions");
  }
  return join(__dirname, "..", "extensions");
}

const _metadata = new Map();

/**
 * 根据已加载插件元数据构建分类数组。
 * 每个 category.items 只包含实际已加载的插件条目。
 *
 * @param {Map} metadata  pluginManager._metadata (name → { meta, type })
 * @returns {Array<{ num, icon, name, direct, items: Array<{ num, label, desc, command }> }>}
 */
function buildCategories(metadata) {
  return CATEGORIES.map((cat, idx) => {
    const items = [];
    let toolNum = 1;
    for (const pluginName of cat.plugins) {
      const entry = metadata.get(pluginName);
      if (!entry) continue;                          // 插件未加载，跳过

      const { meta } = entry;
      // 解析命令：优先 meta.cmd（字符串），其次 meta.groups 第一个数组的第一个元素
      let command = null;
      if (typeof meta.cmd === 'string') {
        command = meta.cmd;
      } else if (meta.groups) {
        const firstGroup = Object.values(meta.groups)[0];
        if (Array.isArray(firstGroup) && firstGroup.length > 0) command = firstGroup[0];
      }
      if (!command) continue;                        // 无法确定命令，跳过

      items.push({
        num:     toolNum++,
        label:   meta.menuLabel ?? meta.displayName ?? pluginName,
        desc:    meta.description ?? '',
        command,
      });
    }
    return { num: idx + 1, icon: cat.icon, name: cat.name, direct: cat.direct, items };
  });
}

// ── 内置插件加载 ─────────────────────────────────────────────────────────────
async function loadBuiltins(ctx, commands, startups, agentTools) {
  const loaded = [];

  for (const { name, meta, module } of BUILTIN_PLUGINS) {
    _metadata.set(name, { meta, type: "builtin" });

    if (typeof module.register !== "function") {
      throw new Error(`内置插件 "${name}" 缺少 register() 导出`);
    }

    const result = await module.register(ctx);

    if (result?.commands) Object.assign(commands, result.commands);

    if (meta.pointcuts) {
      for (const [cmdName, point] of Object.entries(meta.pointcuts)) {
        cmd.addPointcut(cmdName, point);
      }
    }

    if (typeof result?.onStart === "function") startups.push(result.onStart);

    if (result?.agentTools) {
      if (Array.isArray(result.agentTools.tools)) agentTools.tools.push(...result.agentTools.tools);
      if (result.agentTools.handlers) Object.assign(agentTools.handlers, result.agentTools.handlers);
    }

    loaded.push(meta.displayName ?? name);
  }

  return loaded;
}

// ── 扩展插件加载（动态，运行时文件系统）─────────────────────────────────────
async function loadDir(dir, type, ctx, commands, startups, agentTools, dashboards) {
  if (!existsSync(dir)) return [];
  const loaded = [];

  const dirs = readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  for (const name of dirs) {
    const metaPath = join(dir, name, "plugin.json");
    if (!existsSync(metaPath)) continue;

    let meta;
    try {
      meta = JSON.parse(readFileSync(metaPath, "utf-8"));
    } catch (e) {
      console.warn(`[pluginManager] [${type}] 读取 ${name}/plugin.json 失败：${e.message}`);
      continue;
    }
    _metadata.set(name, { meta, type });

    const entryPath = join(dir, name, meta.entry);
    if (!existsSync(entryPath)) {
      console.warn(`[pluginManager] [${type}] 插件入口不存在：${entryPath}`);
      continue;
    }

    let module;
    try {
      module = await import(pathToFileURL(entryPath).href);
    } catch (e) {
      console.warn(`[pluginManager] [${type}] 加载插件 "${name}" 失败：${e.message}`);
      continue;
    }

    if (typeof module.register !== "function") {
      console.warn(`[pluginManager] [${type}] 插件 "${name}" 缺少 register() 导出，已跳过`);
      continue;
    }

    let result;
    try {
      result = await module.register(ctx);
    } catch (e) {
      console.warn(`[pluginManager] [${type}] 插件 "${name}" register() 执行失败：${e.message}`);
      continue;
    }

    if (result?.commands) Object.assign(commands, result.commands);

    if (meta.pointcuts) {
      for (const [cmdName, point] of Object.entries(meta.pointcuts)) {
        cmd.addPointcut(cmdName, point);
      }
    }

    if (typeof result?.onStart === "function") startups.push(result.onStart);

    if (result?.agentTools) {
      if (Array.isArray(result.agentTools.tools)) agentTools.tools.push(...result.agentTools.tools);
      if (result.agentTools.handlers) Object.assign(agentTools.handlers, result.agentTools.handlers);
    }

    if (result?.dashboard?.key) {
      dashboards.set(result.dashboard.key, result.dashboard);
    }

    loaded.push(meta.displayName ?? name);
  }

  return loaded;
}

// ── 主入口 ──────────────────────────────────────────────────────────────────
export async function loadAll(ctx) {
  const commands   = {};
  const startups   = [];
  const agentTools = { tools: [], handlers: {} };
  const dashboards = new Map();

  const systemPlugins = await loadBuiltins(ctx, commands, startups, agentTools);
  const userPlugins   = await loadDir(getExtensionsDir(), "extension", ctx, commands, startups, agentTools, dashboards);

  if (systemPlugins.length) console.log(`已加载系统插件：${systemPlugins.join("、")}`);
  if (userPlugins.length)   console.log(`已加载用户插件：${userPlugins.join("、")}`);

  const categories = buildCategories(_metadata);
  return { commands, agentTools, startups, dashboards, categories };
}

/** 返回已加载的插件元数据 Map（name → { meta, type }） */
export function getMetadata() {
  return _metadata;
}
