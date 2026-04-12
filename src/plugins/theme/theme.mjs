/**
 * theme.mjs — 控制台主题插件
 *
 * 提供命令：
 *   /theme            — 列出所有主题，标注当前激活项
 *   /theme <name>     — 切换到指定主题（立即生效并持久化）
 *
 * 持久化：src/data/theme.json { "active": "<name>" }
 *
 * 依赖：
 *   core/theme.mjs    — apply() / currentName() / t
 *   plugins/theme/theme.json — 主题定义
 */

import chalk from "chalk";
import { writeFileSync, existsSync, mkdirSync, readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { isSea } from "node:sea";
import { apply, currentName, t } from "../../core/theme.mjs";
import themeJson from "./theme.json" with { type: "json" };

const DEFS = themeJson.themes;

// SEA 模式：数据目录与 exe 同级；开发模式：相对源码目录
const DATA_DIR = isSea()
  ? join(dirname(process.execPath), "data")
  : join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data");
const STATE_FILE = join(DATA_DIR, "theme.json");

// ── 持久化 ───────────────────────────────────────────────────────────────────

function loadActive() {
  try {
    if (existsSync(STATE_FILE))
      return JSON.parse(readFileSync(STATE_FILE, "utf-8")).active ?? "one-dark";
  } catch {}
  return "one-dark";
}

function saveActive(name) {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(STATE_FILE, JSON.stringify({ active: name }, null, 2), "utf-8");
}

// ── 显示逻辑 ─────────────────────────────────────────────────────────────────

const ROLE_LABELS = {
  primary:   "主色调",
  secondary: "次色调",
  success:   "成功",
  warning:   "警告",
  error:     "错误",
  info:      "信息",
  muted:     "弱化",
};

function printTheme(name, def, isCurrent) {
  const tag    = isCurrent ? chalk.bold(" ◀ 当前") : "";
  const title  = isCurrent
    ? chalk.bold.underline(def.displayName)
    : chalk.bold(def.displayName);

  console.log(`\n  ${title}  ${chalk.hex(def.colors.muted)(name)}${tag}`);
  console.log(`  ${chalk.hex(def.colors.muted)(def.description)}`);
  console.log();

  for (const [role, hex] of Object.entries(def.colors)) {
    const label  = (ROLE_LABELS[role] ?? role).padEnd(4);
    const swatch = chalk.bgHex(hex)("   ");
    console.log(`    ${swatch}  ${chalk.hex(hex)(hex)}  ${chalk.hex(def.colors.muted)(label)}`);
  }
}

function listAll() {
  const current = currentName();
  console.log(chalk.bold("\n控制台主题"));
  console.log(chalk.hex("#5C6370")("─".repeat(48)));

  for (const [name, def] of Object.entries(DEFS)) {
    printTheme(name, def, name === current);
    console.log(chalk.hex("#3E4451")("  " + "─".repeat(44)));
  }

  console.log();
  console.log(`  切换主题：${t.primary("/theme <name>")}   例：${t.muted("/theme dracula")}`);
  console.log();
}

// ── 切换主题 ─────────────────────────────────────────────────────────────────

function setTheme(name) {
  const def = DEFS[name];
  if (!def) {
    console.log(chalk.red(`\nERROR: 未知主题 "${name}"，可用：${Object.keys(DEFS).join(" / ")}\n`));
    return;
  }
  apply(name, def.colors);
  saveActive(name);
  console.log(`\n${t.success("✓")} 已切换至 ${t.primaryBold(def.displayName)}\n`);
  printTheme(name, def, true);
  console.log();
}

// ── register ─────────────────────────────────────────────────────────────────

export function register() {
  async function onStart() {
    const name = loadActive();
    const def  = DEFS[name];
    if (def) {
      apply(name, def.colors);
      console.log(chalk.hex(def.colors.muted)(`主题：${def.displayName}`));
    }
  }

  const commands = {
    "/theme": {
      desc: "控制台主题，/theme 列出所有，/theme <name> 切换",
      run: (_, args) => {
        const name = (args ?? "").trim().toLowerCase();
        if (!name) return listAll();
        setTheme(name);
      },
    },
  };

  return { commands, onStart };
}
