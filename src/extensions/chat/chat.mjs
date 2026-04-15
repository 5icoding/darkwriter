/**
 * chat.mjs — AI 对话扩展插件（无 SDK 依赖版）
 *
 * 提供命令：
 *   /chat [消息]   — 有参数时单次对话；无参数时进入连续对话子循环
 *   /chat clear    — 清除对话历史
 *   /chat history  — 显示当前对话轮数与模型
 *
 * ctx 依赖：
 *   config        — 运行时配置 { model, apiKey, workdir }
 *   rl            — readline.Interface，连续对话子循环使用
 */

import chalk from "chalk";

const API_URL = "https://api.anthropic.com/v1/messages";

// ── 单次发送 ───────────────────────────────────────────────────────────────────
async function send(message, chatHistory, config) {
  chatHistory.push({ role: "user", content: message });

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": config.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: config.model,
        max_tokens: 8_000,
        system: `You are a helpful assistant working at ${config.workdir}.`,
        messages: chatHistory,
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`API ${res.status}: ${text}`);
    }

    const data = await res.json();
    const reply = data.content?.find((c) => c.type === "text")?.text || "(无回复)";
    chatHistory.push({ role: "assistant", content: reply });
    console.log(reply);
  } catch (e) {
    // 回滚失败消息
    chatHistory.pop();
    console.log(chalk.red(`\nERROR: ${e.message}\n`));
    return;
  }

  console.log();
}

// ── 连续对话主入口 ─────────────────────────────────────────────────────────────
export async function runChat(rl, chatHistory, config) {
  const ask = (prompt) => new Promise((r) => rl.question(prompt, r));

  console.log(chalk.cyan(`\n进入对话模式（模型：${config.model}）`));
  console.log(chalk.gray("输入空行或 /back /99 返回主菜单\n"));

  while (true) {
    let line;
    try { line = await ask(chalk.magenta("chat >> ")); } catch { break; }
    const msg = line.trim();
    if (!msg || msg.toLowerCase() === "/back" || msg === "/99") break;
    await send(msg, chatHistory, config);
  }

  console.log(chalk.gray("已退出对话模式\n"));
}

// ── 插件注册接口 ───────────────────────────────────────────────────────────────
export function register({ config, rl }) {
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
          await send(input, chatHistory, config);

        } else {
          await runChat(rl, chatHistory, config);
        }
      },
    },
  };

  return { commands };
}
