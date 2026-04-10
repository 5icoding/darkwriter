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

// ── 静态内置插件注册表 ──────────────────────────────────────────────────────
// esbuild 在构建时跟踪这些静态 import，将所有插件代码打包进 bundle.cjs
import * as configPlugin   from "../plugins/config/config.mjs";
import * as dashboardPlugin from "../plugins/dashboard/dashboard.mjs";
import * as dataPlugin      from "../plugins/data/data.mjs";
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
        process: ["/exit"],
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

  return { commands, agentTools, startups, dashboards };
}

/** 返回已加载的插件元数据 Map（name → { meta, type }） */
export function getMetadata() {
  return _metadata;
}
