/**
 * repl.mjs — REPL 交互层（单一职责）
 *
 * 封装所有用户交互逻辑，与业务编排解耦：
 *   createReadline()  — 创建 readline 实例（供插件和 REPL 共享同一输入流）
 *   createRepl(ctx)   — 返回 { run() }，负责横幅展示与命令循环
 *
 * 设计原则：
 *   SRP  — 只负责 I/O 交互（横幅、提示符、输入解析、命令调度结果呈现）
 *   DIP  — 通过 ctx.cmd / ctx.loadSession 依赖抽象接口，不直接调用业务逻辑
 *   OCP  — 退出关键字、提示文字通过 ctx.exitKeywords / ctx.hint 注入，可扩展
 *   LoD  — 不访问 config 内部字段以外的任何嵌套结构
 */

import chalk from "chalk";
import { showMainBanner, showSubMenu } from "./banner.mjs";
import readline from "readline";

/**
 * 创建共享的 readline 实例。
 * 在 pluginManager.loadAll() 之前调用，确保插件（todo/chat）可复用同一输入流。
 */
export function createReadline() {
  return readline.createInterface({ input: process.stdin, output: process.stdout });
}

/**
 * 创建 REPL 实例。
 *
 * @param {object}   ctx
 * @param {object}   ctx.rl            readline 实例
 * @param {object}   ctx.cmd           命令系统（dispatch / NOT_FOUND / EXIT_SIGNAL）
 * @param {object}   ctx.config        配置对象，含 model 字段
 * @param {Function} ctx.loadSession   读取本地 session
 * @param {string[]} [ctx.exitKeywords] 触发退出的关键字（默认 ["q","exit",""]）
 */
export function createRepl({
  rl,
  cmd,
  config,
  loadSession,
  categories   = [],
  version      = "v?.??.?",
  exitKeywords = ["q", "exit"],
}) {
  function prompt() {
    return new Promise((res) => rl.question(chalk.cyan("darkwriter >> "), res));
  }

  function showBanner() {
    showMainBanner({ config, session: loadSession(), version, categories });
  }

  /** 子菜单循环。返回 true 表示用户要退出整个程序。 */
  async function runSubMenu(category) {
    showSubMenu({ category });

    while (true) {
      let query;
      try { query = await prompt(); } catch { return true; }
      const trimmed = query.trim();
      const lower   = trimmed.toLowerCase();

      // /exit /quit /q 退出，/99 返回主菜单
      if (trimmed === "/exit" || trimmed === "/quit" || trimmed === "/q") return true;
      if (trimmed === "99" || trimmed === "/99") return false;

      // 工具编号（数字快捷键）
      const n = parseInt(trimmed, 10);
      if (!isNaN(n) && n >= 1 && n <= category.items.length) {
        const item   = category.items[n - 1];
        const result = await cmd.dispatch(item.command, null);
        if (result === cmd.EXIT_SIGNAL) return true;
        continue;
      }

      // /命令（工具命令 或 其他系统命令）
      if (trimmed.startsWith("/")) {
        const result = await cmd.dispatch(trimmed, null);
        if (result === cmd.NOT_FOUND) {
          console.log(chalk.red(`ERROR: 未知命令 "${lower.split(" ")[0]}"，输入 /help 查看可用命令。\n`));
        } else if (result === cmd.EXIT_SIGNAL) {
          return true;
        }
        continue;
      }

      if (trimmed !== "") {
        console.log(chalk.gray(`提示：输入编号或命令选择工具，/99 返回主菜单，/q 退出。\n`));
      }
    }
  }

  async function run() {
    showBanner();

    while (true) {
      let query;
      try { query = await prompt(); } catch { break; }
      const trimmed = query.trim();

      if (trimmed === "/exit" || trimmed === "/quit" || trimmed === "/q") break;

      // 数字快捷键：1-9 进入分类
      const numMatch = /^([1-9])$/.exec(trimmed);
      if (numMatch) {
        const category = categories[parseInt(numMatch[1], 10) - 1];
        if (category) {
          // direct 分类但插件未安装
          if (category.direct && category.items.length === 0) {
            console.log(chalk.yellow(`提示："${category.name}" 所需插件未安装。\n`));
            continue;
          }
          // direct 分类（AI 对话）：直接执行第一个工具，不走子菜单
          if (category.direct && category.items.length > 0) {
            const result = await cmd.dispatch(category.items[0].command, null);
            if (result === cmd.EXIT_SIGNAL) break;
          } else {
            const shouldExit = await runSubMenu(category);
            if (shouldExit) break;
          }
          showBanner();
          continue;
        }
      }

      if (trimmed === "/99") {
        console.log(chalk.gray("已在主菜单。\n"));
      } else if (trimmed.startsWith("/")) {
        const result = await cmd.dispatch(trimmed, null);
        if (result === cmd.NOT_FOUND) {
          console.log(chalk.red(`ERROR: 未知命令 "${trimmed.split(" ")[0].toLowerCase()}"，输入 /help 查看可用命令。\n`));
        } else if (result === cmd.EXIT_SIGNAL) {
          break;
        }
      } else if (trimmed !== "") {
        console.log(chalk.gray(`提示：输入 1-9 选择分类，或直接输入 /命令，/q 退出。\n`));
      }
    }

    // 清除 stdin 上由 readline.emitKeypressEvents（notepad 等插件调用）
    // 留下的持久监听器，防止 libuv async handle 在 UV_HANDLE_CLOSING
    // 状态下被再次触发，引发 Windows 断言崩溃。
    process.stdin.removeAllListeners("data");
    process.stdin.removeAllListeners("keypress");
    process.stdin.pause();
    rl.once("close", () => process.exit(0));
    rl.close();
  }

  return { run };
}
