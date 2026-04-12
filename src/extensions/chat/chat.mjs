/**
 * chat.mjs — AI 对话扩展插件
 *
 * 提供命令：
 *   /chat [消息]   — 有参数时单次对话；无参数时进入连续对话子循环
 *   /chat clear    — 清除对话历史
 *   /chat history  — 显示当前对话轮数与模型
 *
 * ctx 依赖：
 *   config        — 运行时配置 { model, apiKey, workdir }
 *   getAgentTools — () => { tools, handlers }，延迟求值
 *   createAgent   — agent 工厂函数，由 index.mjs 注入
 *   rl            — readline.Interface，连续对话子循环使用
 */

import Anthropic from "@anthropic-ai/sdk";
import chalk     from "chalk";

// ── 连续对话主入口 ─────────────────────────────────────────────────────────────
export async function runChat(rl, makeAgent, config) {
  const ask = (prompt) => new Promise((r) => rl.question(prompt, r));
  const chatHistory = [];

  console.log(chalk.cyan(`\n进入对话模式（模型：${config.model}）`));
  console.log(chalk.gray("输入空行或 /back /99 返回主菜单\n"));

  while (true) {
    let line;
    try { line = await ask(chalk.magenta("chat >> ")); } catch { break; }
    const msg = line.trim();
    if (!msg || msg.toLowerCase() === "/back" || msg === "/99") break;
    await send(msg, chatHistory, makeAgent);
  }

  console.log(chalk.gray("已退出对话模式\n"));
}

// ── 单次发送 ───────────────────────────────────────────────────────────────────
async function send(message, chatHistory, makeAgent) {
  const agent = makeAgent();
  chatHistory.push({ role: "user", content: message });
  try {
    await agent.loop(chatHistory);
  } catch (e) {
    // 回滚失败消息
    while (chatHistory.length && chatHistory.at(-1).role !== "user") chatHistory.pop();
    chatHistory.pop();
    console.log(chalk.red(`\nERROR: ${e.message}\n`));
    return;
  }
  const last = chatHistory.at(-1);
  if (last?.role === "assistant" && Array.isArray(last.content)) {
    for (const block of last.content) {
      if (block.type === "text") console.log(block.text);
    }
  }
  console.log();
}

// ── 插件注册接口 ───────────────────────────────────────────────────────────────
export function register({ config, getAgentTools, createAgent, rl }) {
  const client = new Anthropic({ apiKey: config.apiKey });

  const SYSTEM = `You are a helpful assistant working at ${config.workdir}.
Use the todo tool to plan multi-step tasks. Mark removed before starting, completed when done.
Prefer tools over prose.`;

  // 每次调用重新构建 agent，确保读取最新 config.model 与已注册工具
  function makeAgent() {
    const { tools = [], handlers = {} } = getAgentTools();
    return createAgent({
      client, model: config.model, system: SYSTEM, workdir: config.workdir,
      extraTools: tools, extraHandlers: handlers,
    });
  }

  // 每个 /chat 会话独立维护对话历史
  const chatHistory = [];

  const commands = {
    "/chat": {
      desc: "AI 对话；/chat [消息] 单次，无参数进入连续模式；clear / history 子命令",
      run: async (_, args) => {
        const input = (args ?? "").trim();

        if (input === "clear") {
          chatHistory.length = 0;
          console.log(chalk.gray("AI 对话历史已清除。\n"));

        } else if (input === "history") {
          const turns = chatHistory.filter((m) => m.role === "user").length;
          console.log(chalk.gray(`\nAI 对话：${turns} 轮，共 ${chatHistory.length} 条消息。当前模型：${config.model}\n`));

        } else if (input) {
          await send(input, chatHistory, makeAgent);

        } else {
          await runChat(rl, makeAgent, config);
        }
      },
    },
  };

  return { commands };
}
