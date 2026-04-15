/**
 * sea-entry.mjs — SEA 构建专用入口
 *
 * esbuild 不支持 CJS 格式的 top-level await，
 * 所以在这里把所有 top-level await 包裹进 async main()。
 */

import * as cmd           from "./core/cmd.mjs";
import * as pluginManager from "./core/pluginManager.mjs";
import { initConfig }     from "./core/config.mjs";
import { loadSession, saveSession, clearSession } from "./core/session.mjs";
import { createAdvice }   from "./core/aop.mjs";
import { createReadline, createRepl } from "./core/repl.mjs";
import db                 from "./core/db.mjs";

async function main() {
  const config = initConfig();
  const rl     = createReadline();

  // agentTools / dashboards 延迟引用：chat 插件早于 todo 插件加载，需延迟求值
  let _agentTools = null;
  let _dashboards = null;

  const { commands, agentTools, startups, dashboards, categories } = await pluginManager.loadAll({
    config,
    loadSession,
    saveSession,
    clearSession,
    rl,
    db,
    getAgentTools:  () => _agentTools ?? { tools: [], handlers: {} },
    getDashboards:  () => _dashboards ?? new Map(),
  });
  _agentTools = agentTools;
  _dashboards = dashboards;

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
}

main().catch(e => { console.error(e); process.exit(1); });
