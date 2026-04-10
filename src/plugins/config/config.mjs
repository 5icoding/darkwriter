/**
 * config.mjs — 配置信息插件
 *
 * /config <type> <action> [args...]
 *   type   : model | database
 *   action : list | add | remove
 *
 * model list                          — 列出所有已保存的模型配置
 * model add <TITLE> <MODEL_ID> <API_KEY> — 追加一条模型配置到列表末尾
 * model remove <序号>                 — 按序号删除一条模型配置
 *
 * database list            — 显示 BACKEND_URL 并检测连通性
 * database add <url>       — 运行时切换后端地址（重启后失效）
 * database remove          — 重置为 .env 中的 BACKEND_URL
 *
 * 持久化：src/data/config-models.json
 *
 * ctx 依赖：
 *   config  — 运行时配置对象（model / apiKey / backendUrl / workdir）
 */

import chalk from "chalk";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { isSea } from "node:sea";
import { loadConfig } from "../../core/env.mjs";

const VALID_TYPES   = ["model", "database"];
const VALID_ACTIONS = ["list", "add", "remove"];

const USAGE = `用法：/config <model | database> <list | add | remove>
  model    list                              — 列出所有模型配置
  model    add <TITLE> <MODEL_ID> <API_KEY>  — 追加模型配置
  model    remove <序号>                     — 删除指定序号的模型配置
  database list                              — 查看后端地址并检测连通性
  database add <url>                         — 切换运行时后端地址
  database remove                            — 重置为 .env 默认后端地址`;

// ── 持久化（src/data/config-models.json） ─────────────────────────────────────────

const STORE_DIR = isSea()
  ? join(dirname(process.execPath), "data")
  : join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data");
const STORE_FILE = join(STORE_DIR, "config-models.json");

function loadModels() {
  try {
    if (existsSync(STORE_FILE)) return JSON.parse(readFileSync(STORE_FILE, "utf-8"));
  } catch {}
  return [];
}

function saveModels(models) {
  mkdirSync(STORE_DIR, { recursive: true });
  writeFileSync(STORE_FILE, JSON.stringify(models, null, 2), "utf-8");
}

// ── model 操作 ─────────────────────────────────────────────────────────────────

function modelList() {
  const models = loadModels();
  if (models.length === 0) {
    console.log(chalk.gray("\n暂无保存的模型配置。使用 /config model add 添加。\n"));
    return;
  }
  console.log(chalk.bold("\n已保存的模型配置：\n"));
  models.forEach((m, i) => {
    console.log(`  ${chalk.cyan(String(i + 1).padStart(2))}. ${chalk.bold(m.title)}`);
    console.log(`      MODEL_ID ：${chalk.cyan(m.modelId)}`);
    console.log(`      API_KEY  ：${maskKey(m.apiKey)}`);
  });
  console.log();
}

function modelAdd(parts) {
  const title   = parts[0];
  const modelId = parts[1];
  const apiKey  = parts[2];

  if (!title || !modelId || !apiKey) {
    console.log(chalk.red("ERROR: 请提供完整参数，例如：/config model add MyModel claude-opus-4-6 sk-ant-xxx\n"));
    return;
  }

  const models = loadModels();
  models.push({ title, modelId, apiKey });
  saveModels(models);
  console.log(chalk.green(`\n已添加模型配置 #${models.length}：${chalk.bold(title)}\n`));
  modelList();
}

function modelRemove(indexStr) {
  const models = loadModels();
  if (models.length === 0) {
    console.log(chalk.gray("\n暂无保存的模型配置。\n"));
    return;
  }
  const n = parseInt(indexStr, 10);
  if (!n || n < 1 || n > models.length) {
    console.log(chalk.red(`ERROR: 请提供有效序号（1-${models.length}），例如：/config model remove 1\n`));
    return;
  }
  const removed = models.splice(n - 1, 1)[0];
  saveModels(models);
  console.log(chalk.red(`\n已删除模型配置：${removed.title}\n`));
  if (models.length) modelList();
}

// ── database 操作 ──────────────────────────────────────────────────────────────

async function databaseList(config) {
  const def = loadConfig();
  console.log(chalk.bold("\n后端连接配置"));
  console.log(`  BACKEND_URL ：${chalk.cyan(config.backendUrl)}`);
  if (config.backendUrl !== def.backendUrl)
    console.log(chalk.yellow(`  ⚠ 运行时已覆盖（.env 默认：${def.backendUrl}）`));

  process.stdout.write("  连通状态   ：检测中...");
  try {
    const res = await fetch(`${config.backendUrl}/`, { signal: AbortSignal.timeout(3000) });
    process.stdout.write(`\r  连通状态   ：${chalk.green("✓ 在线")} (HTTP ${res.status})\n`);
  } catch {
    process.stdout.write(`\r  连通状态   ：${chalk.red("✗ 离线")}（无法连接）\n`);
  }
  console.log();
}

function databaseAdd(value, config) {
  if (!value) {
    const exampleUrl = process.env.BACKEND_URL || "http://<host>:<port>";
    console.log(chalk.red(`ERROR: 请提供后端地址，例如：/config database add ${exampleUrl}\n`));
    return;
  }
  config.backendUrl = value;
  console.log(chalk.green(`\nBACKEND_URL 已切换为：${chalk.bold(config.backendUrl)}\n`));
}

function databaseRemove(config) {
  config.backendUrl = loadConfig().backendUrl;
  console.log(chalk.gray(`\nBACKEND_URL 已重置为 .env 默认值：${chalk.bold(config.backendUrl)}\n`));
}

// ── 工具函数 ───────────────────────────────────────────────────────────────────

function maskKey(key) {
  if (!key || key.length < 8) return chalk.red("（未设置）");
  return chalk.gray(key.slice(0, 6) + "****" + key.slice(-4));
}

// ── register ───────────────────────────────────────────────────────────────────

export function register({ config }) {
  const commands = {
    "/config": {
      desc: "配置管理，有 model、database 两类，各支持 list、add、remove",
      run: async (_history, args) => {
        const parts  = (args ?? "").trim().split(/\s+/);
        const type   = parts[0];
        const action = parts[1];
        const rest   = parts.slice(2);

        if (!VALID_TYPES.includes(type) || !VALID_ACTIONS.includes(action)) {
          console.log(chalk.yellow(`\n${USAGE}\n`));
          return;
        }

        if (type === "model") {
          if (action === "list")        modelList();
          else if (action === "add")    modelAdd(rest);
          else                          modelRemove(rest[0]);
        } else {
          if (action === "list")        await databaseList(config);
          else if (action === "add")    databaseAdd(rest.join(" "), config);
          else                          databaseRemove(config);
        }
      },
    },
  };

  return { commands };
}
