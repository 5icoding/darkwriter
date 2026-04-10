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
 * @param {string}   [ctx.hint]        非命令输入时的提示文字
 */
export function createRepl({
  rl,
  cmd,
  config,
  loadSession,
  exitKeywords = ["q", "exit", ""],
  hint = "提示：使用 /chat <消息> 与 AI 对话",
}) {
  function prompt() {
    return new Promise((res) => rl.question(chalk.cyan("darkwriter >> "), res));
  }

  function showBanner() {
    const sess = loadSession();
    console.log(chalk.green(`Light Writer | model: ${config.model}`));
    if (sess?.username) console.log(chalk.gray(`已登录：${sess.username}  |  /logout 退出登录`));
    else                console.log(chalk.gray("未登录  |  /login 登录"));
    console.log(chalk.gray(`输入 /help 查看命令，${hint}，q 或 /exit 退出\n`));
  }

  async function run() {
    showBanner();

    while (true) {
      let query;
      try { query = await prompt(); } catch { break; }
      const trimmed = query.trim();

      if (exitKeywords.includes(trimmed.toLowerCase())) break;

      if (trimmed.startsWith("/")) {
        const result = await cmd.dispatch(trimmed, null);
        if (result === cmd.NOT_FOUND) {
          console.log(chalk.red(`ERROR: 未知命令 "${trimmed.split(" ")[0].toLowerCase()}"，输入 /help 查看可用命令。\n`));
        } else if (result === cmd.EXIT_SIGNAL) {
          break;
        }
      } else {
        console.log(chalk.gray(`${hint}\n`));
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
