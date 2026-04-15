#!/usr/bin/env node
/**
 * index.mjs — Light Writer CLI 入口（纯编排）
 *
 * 唯一职责：按正确顺序组装各模块，启动程序。
 * 不含任何业务逻辑、I/O 实现或具体配置。
 *
 *   配置初始化  → core/config.mjs
 *   readline    → core/repl.mjs
 *   插件加载    → core/pluginManager.mjs
 *   命令注册    → core/cmd.mjs
 *   AOP 织入    → core/aop.mjs
 *   REPL 循环   → core/repl.mjs
 */

// 清除 npm 启动信息，让界面更干净
if (process.stdout.isTTY) {
  process.stdout.write("\x1b[2J\x1b[H");
}

import * as cmd           from "./core/cmd.mjs";
import * as pluginManager from "./core/pluginManager.mjs";
import { initConfig }     from "./core/config.mjs";
import { loadSession, saveSession, clearSession } from "./core/session.mjs";
import { createAdvice }   from "./core/aop.mjs";
import { createReadline, createRepl } from "./core/repl.mjs";
import db                 from "./core/db.mjs";

const config = initConfig();
const rl     = createReadline();

// 延迟引用：builtin 插件（chat/dashboard）先于 extension 加载，需延迟求值
let _agentTools  = null;
let _dashboards  = null;

const { commands, agentTools, startups, dashboards, categories } = await pluginManager.loadAll({
  config,
  loadSession,
  saveSession,
  clearSession,
  rl,
  db,
  getAgentTools:  () => _agentTools  ?? { tools: [], handlers: {} },
  getDashboards:  () => _dashboards  ?? new Map(),
});
_agentTools  = agentTools;
_dashboards  = dashboards;

for (const [name, { desc, run }] of Object.entries(commands)) {
  cmd.register(name, desc, run);
}

cmd.weave(createAdvice({ backendUrl: config.backendUrl, loadSession }));

for (const fn of startups) await fn();

// 从 versions 表读取当前版本，读取失败时降级为占位符
let version = "v?.??.?";
try {
  const row = db.prepare("SELECT version FROM versions ORDER BY id DESC LIMIT 1").get();
  if (row?.version) version = `v${row.version}`;
} catch { /* 静默忽略，不影响启动 */ }

await createRepl({ rl, cmd, config, loadSession, categories, version }).run();
