#!/usr/bin/env node
/**
 * test_plugin/index.mjs — 最小扩展测试框架
 *
 * 功能：
 *   - 动态加载 extensions/ 目录下的扩展插件
 *   - 提供 /help、/list、/test、/publish、/exit 等测试命令
 *   - 模拟主程序的 ctx 上下文，验证插件兼容性
 *
 * 命令列表：
 *   /help              显示帮助
 *   /list              列出已加载的扩展插件
 *   /test  <name>      执行指定插件的 register 并打印返回值结构
 *   /publish <name>    验证插件是否符合发布规范
 *   /exit              退出测试框架
 */

import { existsSync, readdirSync, readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath, pathToFileURL } from "url";
import readline from "readline";
import chalk from "chalk";

const __dirname = dirname(fileURLToPath(import.meta.url));
const EXT_DIR = join(__dirname, "extensions");

// ── 符号常量 ─────────────────────────────────────────────────────────────────
const EXIT_SIGNAL = Symbol("exit");
const NOT_FOUND = Symbol("not_found");

// ── 模拟上下文 ───────────────────────────────────────────────────────────────
const mockCtx = {
  config: {
    model: "claude-3-5-sonnet",
    apiKey: "sk-test",
    backendUrl: "http://localhost:3000",
    workdir: process.cwd(),
  },
  rl: null, // 在 init 后设置
  loadSession: () => ({}),
  saveSession: () => {},
  clearSession: () => {},
  getAgentTools: () => ({ tools: [], handlers: {} }),
  createAgent: () => ({ loop: async () => {} }),
  db: null,
};

// ── 命令注册表 ───────────────────────────────────────────────────────────────
const commands = new Map();

function register(name, desc, run) {
  commands.set(name, { desc, run });
}

async function dispatch(input) {
  const spaceIdx = input.indexOf(" ");
  const name = (spaceIdx === -1 ? input : input.slice(0, spaceIdx)).toLowerCase();
  const args = spaceIdx === -1 ? "" : input.slice(spaceIdx + 1);
  const cmd = commands.get(name);
  if (!cmd) return NOT_FOUND;
  return cmd.run(null, args);
}

// ── 扩展插件加载 ─────────────────────────────────────────────────────────────
const loadedPlugins = new Map(); // name → { meta, module, result }

async function loadPlugins() {
  if (!existsSync(EXT_DIR)) {
    console.log(chalk.yellow("extensions/ 目录不存在，已自动创建。"));
    return;
  }

  const dirs = readdirSync(EXT_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  for (const name of dirs) {
    const metaPath = join(EXT_DIR, name, "plugin.json");
    if (!existsSync(metaPath)) continue;

    let meta;
    try {
      meta = JSON.parse(readFileSync(metaPath, "utf-8"));
    } catch (e) {
      console.warn(chalk.yellow(`[跳过] ${name}/plugin.json 解析失败：${e.message}`));
      continue;
    }

    const entryPath = join(EXT_DIR, name, meta.entry);
    if (!existsSync(entryPath)) {
      console.warn(chalk.yellow(`[跳过] ${name} 入口文件不存在：${meta.entry}`));
      continue;
    }

    let module;
    try {
      module = await import(pathToFileURL(entryPath).href);
    } catch (e) {
      console.warn(chalk.yellow(`[跳过] ${name} 加载失败：${e.message}`));
      continue;
    }

    if (typeof module.register !== "function") {
      console.warn(chalk.yellow(`[跳过] ${name} 未导出 register() 函数`));
      continue;
    }

    let result;
    try {
      result = await module.register(mockCtx);
    } catch (e) {
      console.warn(chalk.yellow(`[跳过] ${name} register() 执行失败：${e.message}`));
      continue;
    }

    loadedPlugins.set(name, { meta, module, result });

    // 将插件命令注入测试框架命令系统
    if (result?.commands) {
      for (const [cmdName, cmdDef] of Object.entries(result.commands)) {
        commands.set(cmdName, cmdDef);
      }
    }
  }
}

// ── 内置测试命令 ─────────────────────────────────────────────────────────────

register("/help", "显示帮助信息", () => {
  console.log(chalk.cyan("\n=== 测试框架命令列表 ==="));
  console.log("  /help              显示本帮助");
  console.log("  /list              列出已加载的扩展插件");
  console.log("  /test  <name>      测试指定插件的 register 返回值");
  console.log("  /publish <name>    验证插件是否符合发布规范");
  console.log("  /exit              退出测试框架\n");
  console.log(chalk.gray("已注入的插件命令："));
  const pluginCmds = Array.from(commands.keys()).filter(
    (k) => !"/help,/list,/test,/publish,/exit".split(",").includes(k)
  );
  if (pluginCmds.length === 0) {
    console.log("  （无）\n");
  } else {
    console.log("  " + pluginCmds.join(", ") + "\n");
  }
});

register("/list", "列出已加载的扩展插件", () => {
  if (loadedPlugins.size === 0) {
    console.log(chalk.yellow("\n当前没有成功加载的扩展插件。\n"));
    return;
  }
  console.log(chalk.cyan("\n=== 已加载扩展插件 ==="));
  for (const [name, { meta }] of loadedPlugins) {
    console.log(`  ${chalk.green(name)}  v${meta.version}  —  ${meta.displayName}`);
  }
  console.log();
});

register("/test", "测试指定插件", (args) => {
  const name = args.trim();
  if (!name) {
    console.log(chalk.red("\n用法：/test <plugin-name>\n"));
    return;
  }
  const plugin = loadedPlugins.get(name);
  if (!plugin) {
    console.log(chalk.red(`\n插件 "${name}" 未加载，先用 /list 查看。\n`));
    return;
  }

  const { result } = plugin;
  console.log(chalk.cyan(`\n=== 插件 "${name}" 测试结果 ===`));
  console.log("commands    :", result?.commands ? Object.keys(result.commands) : "无");
  console.log("onStart     :", typeof result?.onStart === "function" ? "已定义" : "无");
  console.log("agentTools  :", result?.agentTools ? "已定义" : "无");
  console.log("dashboard   :", result?.dashboard ? "已定义" : "无");
  console.log();
});

register("/publish", "验证插件发布规范", (args) => {
  const name = args.trim();
  if (!name) {
    console.log(chalk.red("\n用法：/publish <plugin-name>\n"));
    return;
  }

  const pluginDir = join(EXT_DIR, name);
  const metaPath = join(pluginDir, "plugin.json");

  const errors = [];
  const checks = [];

  // 1. plugin.json 存在
  if (!existsSync(metaPath)) {
    errors.push("plugin.json 不存在");
  } else {
    checks.push("plugin.json 存在");

    // 2. 合法 JSON
    let meta;
    try {
      meta = JSON.parse(readFileSync(metaPath, "utf-8"));
      checks.push("plugin.json 为合法 JSON");
    } catch (e) {
      errors.push(`plugin.json 解析失败：${e.message}`);
      meta = null;
    }

    if (meta) {
      // 3. name 与文件夹一致
      if (meta.name !== name) {
        errors.push(`name 字段 "${meta.name}" 与文件夹名 "${name}" 不一致`);
      } else {
        checks.push("name 与文件夹名一致");
      }

      // 4. entry 存在
      if (!meta.entry) {
        errors.push("缺少 entry 字段");
      } else {
        const entryPath = join(pluginDir, meta.entry);
        if (!existsSync(entryPath)) {
          errors.push(`入口文件不存在：${meta.entry}`);
        } else {
          checks.push(`入口文件存在：${meta.entry}`);
        }
      }

      // 5. 语义化版本
      const semVer = /^\d+\.\d+\.\d+$/;
      if (!semVer.test(meta.version)) {
        errors.push(`version "${meta.version}" 不符合语义化版本规范 (x.y.z)`);
      } else {
        checks.push("version 符合语义化版本规范");
      }

      // 6. 加载后检查
      const loaded = loadedPlugins.get(name);
      if (!loaded) {
        errors.push("插件未能成功加载（register 可能失败）");
      } else {
        checks.push("插件成功加载");
        const cmds = loaded.result?.commands;
        if (!cmds || Object.keys(cmds).length === 0) {
          errors.push("commands 为空，至少应注册一个命令");
        } else {
          const allSlash = Object.keys(cmds).every((k) => k.startsWith("/"));
          if (!allSlash) {
            errors.push("所有命令必须以 / 开头");
          } else {
            checks.push(`已注册 ${Object.keys(cmds).length} 个合法命令`);
          }
        }
      }
    }
  }

  console.log(chalk.cyan(`\n=== 插件 "${name}" 发布验证结果 ===`));
  checks.forEach((c) => console.log(chalk.green(`  ✓ ${c}`)));
  errors.forEach((e) => console.log(chalk.red(`  ✗ ${e}`)));

  if (errors.length === 0) {
    console.log(chalk.green("\n✅ 验证通过，可以发布！\n"));
  } else {
    console.log(chalk.red(`\n❌ 验证失败，共 ${errors.length} 个问题。\n`));
  }
});

register("/exit", "退出测试框架", () => EXIT_SIGNAL);

// ── REPL 主循环 ──────────────────────────────────────────────────────────────
async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  mockCtx.rl = rl;

  // 必须立即注册 readline 事件，防止管道输入在 loadPlugins 期间被错过
  const inputQueue = [];
  let resolveInput = null;
  let rlEnded = false;

  rl.on("line", (line) => {
    if (resolveInput) {
      resolveInput(line);
      resolveInput = null;
    } else {
      inputQueue.push(line);
    }
  });

  rl.on("close", () => {
    rlEnded = true;
    if (resolveInput) {
      resolveInput(null);
      resolveInput = null;
    }
  });

  console.log(chalk.cyan("\n╔══════════════════════════════════════╗"));
  console.log(chalk.cyan("║    Light Writer 扩展插件测试框架      ║"));
  console.log(chalk.cyan("╚══════════════════════════════════════╝"));
  console.log(chalk.gray("正在加载 extensions/ 目录下的插件...\n"));

  await loadPlugins();

  if (loadedPlugins.size > 0) {
    console.log(chalk.green(`成功加载 ${loadedPlugins.size} 个插件：`));
    for (const name of loadedPlugins.keys()) {
      console.log(`  • ${name}`);
    }
  } else {
    console.log(chalk.yellow("未加载到任何扩展插件。"));
  }

  console.log(chalk.gray("\n输入 /help 查看命令，/exit 退出。\n"));

  function prompt() {
    if (inputQueue.length > 0) {
      return Promise.resolve(inputQueue.shift());
    }
    if (rlEnded) return Promise.resolve(null);
    return new Promise((res) => { resolveInput = res; });
  }

  // 非 TTY 环境下，手动输出提示符
  if (!process.stdin.isTTY) {
    process.stdout.write(chalk.cyan("test >> "));
  }

  while (true) {
    const line = await prompt();
    if (line === null) break;
    const trimmed = line.trim();
    if (!trimmed) {
      if (!process.stdin.isTTY) process.stdout.write(chalk.cyan("test >> "));
      continue;
    }

    const result = await dispatch(trimmed);
    if (result === NOT_FOUND) {
      console.log(chalk.red(`未知命令：${trimmed.split(" ")[0]}，输入 /help 查看可用命令。\n`));
    } else if (result === EXIT_SIGNAL) {
      break;
    }
    if (!process.stdin.isTTY) process.stdout.write(chalk.cyan("test >> "));
  }

  if (!rlEnded) rl.close();
  console.log(chalk.gray("\n测试框架已退出。\n"));
}

main().catch((e) => {
  console.error(chalk.red("框架异常："), e);
  process.exit(1);
});
