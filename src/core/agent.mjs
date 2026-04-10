/**
 * agent.mjs — Anthropic Agent 核心（工具无关）
 *
 * 职责：
 *   - 封装 Anthropic 原生协议的 agent loop
 *   - 提供文件系统核心工具（bash / read_file / write_file / edit_file）
 *   - 通过 extraTools / extraHandlers 接收插件注入的扩展工具（开闭原则）
 *
 * 不包含任何业务工具（todo 等），业务工具由各插件自行声明并注入。
 */

import chalk from "chalk";
import { exec } from "child_process";
import { promisify } from "util";
import { readFile, writeFile, editFile } from "./utils.mjs";

const execAsync = promisify(exec);

// ── 核心工具：bash ────────────────────────────────────────────────────────────
async function runBash(command, workdir) {
  const dangerous = ["rm -rf /", "sudo", "shutdown", "reboot", "> /dev/"];
  if (dangerous.some((d) => command.includes(d))) return "Error: Dangerous command blocked";
  try {
    const { stdout, stderr } = await execAsync(command, {
      shell: true, cwd: workdir, timeout: 120_000, maxBuffer: 2 * 1024 * 1024,
    });
    const out = (stdout + stderr).trim();
    return out ? out.slice(0, 50_000) : "(no output)";
  } catch (e) {
    if (e.killed && e.signal === "SIGTERM") return "Error: Timeout (120s)";
    const out = ((e.stdout || "") + (e.stderr || "")).trim();
    return out ? out.slice(0, 50_000) : `Error: ${e.message}`;
  }
}

// ── 核心工具 Schema ───────────────────────────────────────────────────────────
export const CORE_TOOLS = [
  {
    name: "bash",
    description: "Run a shell command.",
    input_schema: {
      type: "object",
      properties: { command: { type: "string" } },
      required: ["command"],
    },
  },
  {
    name: "read_file",
    description: "Read file contents.",
    input_schema: {
      type: "object",
      properties: { path: { type: "string" }, limit: { type: "integer" } },
      required: ["path"],
    },
  },
  {
    name: "write_file",
    description: "Write content to file.",
    input_schema: {
      type: "object",
      properties: { path: { type: "string" }, content: { type: "string" } },
      required: ["path", "content"],
    },
  },
  {
    name: "edit_file",
    description: "Replace exact text in file.",
    input_schema: {
      type: "object",
      properties: {
        path:     { type: "string" },
        old_text: { type: "string" },
        new_text: { type: "string" },
      },
      required: ["path", "old_text", "new_text"],
    },
  },
];

// ── 核心工具处理器 ────────────────────────────────────────────────────────────
function createCoreHandlers(workdir) {
  return {
    bash:       (input) => runBash(input.command, workdir),
    read_file:  (input) => readFile(input.path, input.limit, workdir),
    write_file: (input) => writeFile(input.path, input.content, workdir),
    edit_file:  (input) => editFile(input.path, input.old_text, input.new_text, workdir),
  };
}

// ── Agent 工厂 ────────────────────────────────────────────────────────────────
/**
 * @param {object}   ctx
 * @param {object}   ctx.client          Anthropic 客户端
 * @param {string}   ctx.model           模型 ID
 * @param {string}   ctx.system          系统提示
 * @param {string}   ctx.workdir         工作目录
 * @param {Array}    ctx.extraTools      插件注入的额外工具 schema（默认 []）
 * @param {object}   ctx.extraHandlers   插件注入的额外工具处理器（默认 {}）
 */
export function createAgent({ client, model, system, workdir, extraTools = [], extraHandlers = {} }) {
  const tools    = [...CORE_TOOLS, ...extraTools];
  const handlers = { ...createCoreHandlers(workdir), ...extraHandlers };

  return {
    async loop(messages) {
      let roundsSinceTodo = 0;
      while (true) {
        const response = await client.messages.create({
          model, system, messages, tools, max_tokens: 8_000,
        });
        messages.push({ role: "assistant", content: response.content });
        if (response.stop_reason !== "tool_use") return;

        const toolResults = [];
        let usedTodo = false;

        for (const block of response.content) {
          if (block.type !== "tool_use") continue;
          const handler = handlers[block.name];
          let output;
          try {
            output = handler ? await handler(block.input) : `Unknown tool: ${block.name}`;
          } catch (e) {
            output = `Error: ${e.message}`;
          }
          console.log(chalk.yellow(`> ${block.name}:`));
          console.log(String(output).slice(0, 200));
          toolResults.push({ type: "tool_result", tool_use_id: block.id, content: String(output) });
          if (block.name === "todo") usedTodo = true;
        }

        roundsSinceTodo = usedTodo ? 0 : roundsSinceTodo + 1;
        if (roundsSinceTodo >= 3) {
          toolResults.push({ type: "text", text: "<reminder>Update your todos.</reminder>" });
          roundsSinceTodo = 0;
        }
        messages.push({ role: "user", content: toolResults });
      }
    },
  };
}
