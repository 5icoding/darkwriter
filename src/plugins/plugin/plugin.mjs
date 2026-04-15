/**
 * plugin.mjs — 插件管理插件
 *
 * 提供命令：
 *   /plugin help                  — 显示所有子命令说明
 *   /plugin list                  — 显示已安装扩展插件列表
 *   /plugin remove                — 交互式选择并删除已安装扩展插件
 *   /plugin marketplace list      — 显示插件市场全部插件（Mock）
 *   /plugin marketplace install   — 交互式从市场安装插件
 *
 * ctx 依赖：
 *   rl  — readline.Interface
 *
 * 直接导入 pluginManager.getMetadata() / getExtensionsDir()
 */

import chalk from "chalk";
import { existsSync, rmSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { isSea } from "node:sea";
import { getMetadata } from "../../core/pluginManager.mjs";
import marketplaceJson from "./marketplace.json" with { type: "json" };

const __dirname = dirname(fileURLToPath(import.meta.url));

// ── 扩展目录解析（与 pluginManager 保持一致）────────────────────────────────
function getExtensionsDir() {
  if (isSea()) return join(dirname(process.execPath), "extensions");
  return join(__dirname, "..", "..", "extensions");
}

// ── marketplace mock 数据 ────────────────────────────────────────────────────
const MARKETPLACE = marketplaceJson;

// ── 工具 ─────────────────────────────────────────────────────────────────────

/** 获取已安装的扩展插件列表 */
function getInstalledExtensions() {
  const meta = getMetadata();
  return [...meta.entries()]
    .filter(([, { type }]) => type === "extension")
    .map(([name, { meta: m }]) => ({ name, displayName: m.displayName ?? name, description: m.description ?? "", version: m.version ?? "—", cmd: m.cmd ?? (Object.values(m.groups ?? {})[0]?.[0] ?? "—") }));
}

/** 交互式选择列表。返回选中项，或 null（取消） */
function pickItem(rl, items, labelFn) {
  return new Promise((resolve) => {
    if (items.length === 0) { resolve(null); return; }
    items.forEach((item, i) =>
      console.log(`  ${chalk.cyan(String(i + 1).padStart(3))}. ${labelFn(item)}`)
    );
    console.log(chalk.gray("    0. 取消"));
    rl.question(chalk.cyan("\n选择编号: "), (ans) => {
      const n = parseInt(ans.trim(), 10);
      if (!n || n < 1 || n > items.length) { console.log(chalk.gray("已取消。\n")); resolve(null); }
      else resolve(items[n - 1]);
    });
  });
}

/** 确认提示，输入 yes 返回 true */
function confirm(rl, message) {
  return new Promise((resolve) =>
    rl.question(chalk.yellow(message), (ans) => resolve(ans.trim().toLowerCase() === "yes"))
  );
}

// ── 子命令 ───────────────────────────────────────────────────────────────────

const USAGE = `
  /plugin list                    — 显示已安装扩展插件
  /plugin remove                  — 删除已安装扩展插件
  /plugin marketplace list        — 浏览插件市场
  /plugin marketplace install     — 从市场安装插件
  /plugin help                    — 显示本帮助
`;

function cmdList() {
  const exts = getInstalledExtensions();
  if (exts.length === 0) {
    console.log(chalk.gray("\n  暂无已安装的扩展插件。\n"));
    return;
  }
  console.log(chalk.bold("\n  已安装扩展插件："));
  console.log(chalk.gray("  " + "─".repeat(62)));
  console.log(chalk.gray(`  ${"名称".padEnd(14)}${"命令".padEnd(18)}${"版本".padEnd(8)}说明`));
  console.log(chalk.gray("  " + "─".repeat(62)));
  for (const ext of exts) {
    const name = chalk.cyanBright(ext.displayName.padEnd(14));
    const cmd  = chalk.magentaBright(ext.cmd.padEnd(18));
    const ver  = chalk.gray(ext.version.padEnd(8));
    const desc = chalk.gray(ext.description);
    console.log(`  ${name}${cmd}${ver}${desc}`);
  }
  console.log();
}

async function cmdRemove(rl) {
  const exts = getInstalledExtensions();
  if (exts.length === 0) {
    console.log(chalk.gray("\n  暂无已安装的扩展插件。\n"));
    return;
  }

  console.log(chalk.bold("\n  选择要删除的插件："));
  const target = await pickItem(rl, exts, (e) =>
    `${chalk.cyanBright(e.displayName.padEnd(14))} ${chalk.gray(e.cmd.padEnd(18))} ${chalk.gray(e.description)}`
  );
  if (!target) return;

  const ok = await confirm(rl,
    `\n  确认删除插件 "${target.displayName}"（${target.name}）？此操作不可恢复。\n  输入 yes 确认: `
  );
  if (!ok) { console.log(chalk.gray("  已取消。\n")); return; }

  const extDir = join(getExtensionsDir(), target.name);
  if (!existsSync(extDir)) {
    console.log(chalk.red(`\n  ERROR: 目录不存在：${extDir}\n`));
    return;
  }

  try {
    rmSync(extDir, { recursive: true, force: true });
    console.log(chalk.green(`\n  ✓ 已删除插件：${target.displayName}\n`));
    console.log(chalk.gray("  注意：需重新启动程序以使更改完全生效。\n"));
  } catch (e) {
    console.log(chalk.red(`\n  ERROR: 删除失败：${e.message}\n`));
  }
}

function cmdMarketplaceList() {
  if (MARKETPLACE.length === 0) {
    console.log(chalk.gray("\n  插件市场暂无数据。\n"));
    return;
  }

  // 按分类分组
  const byCategory = {};
  for (const p of MARKETPLACE) {
    (byCategory[p.category] ??= []).push(p);
  }

  const installed = new Set(getInstalledExtensions().map((e) => e.name));

  console.log(chalk.bold("\n  插件市场"));
  console.log(chalk.gray("  " + "─".repeat(68)));

  for (const [cat, plugins] of Object.entries(byCategory)) {
    console.log(`\n  ${chalk.bold.cyan(cat)}`);
    for (const p of plugins) {
      const status = installed.has(p.name)
        ? chalk.green(" [已安装]")
        : chalk.gray(" [未安装]");
      const name = chalk.cyanBright(p.displayName.padEnd(12));
      const cmd  = chalk.magentaBright(p.cmd.padEnd(18));
      const ver  = chalk.gray(`v${p.version}`.padEnd(8));
      console.log(`    ${name} ${cmd} ${ver}${status}`);
      console.log(`    ${chalk.gray("└ " + p.description)}`);
    }
  }
  console.log();
}

async function cmdMarketplaceInstall(rl) {
  if (MARKETPLACE.length === 0) {
    console.log(chalk.gray("\n  插件市场暂无数据。\n"));
    return;
  }

  const installed = new Set(getInstalledExtensions().map((e) => e.name));
  const available = MARKETPLACE.filter((p) => !installed.has(p.name));

  if (available.length === 0) {
    console.log(chalk.green("\n  所有市场插件均已安装。\n"));
    return;
  }

  console.log(chalk.bold("\n  选择要安装的插件："));
  const target = await pickItem(rl, available, (p) =>
    `${chalk.cyanBright(p.displayName.padEnd(14))} ${chalk.magentaBright(p.cmd.padEnd(18))} ${chalk.gray(p.description)}`
  );
  if (!target) return;

  console.log(chalk.gray(`\n  正在安装 ${target.displayName}...`));
  console.log(chalk.gray(`  （当前为 Mock 模式，实际下载功能待接入）`));
  console.log(chalk.yellow(`\n  插件下载地址：${target.downloadUrl}`));
  console.log(chalk.gray("  安装完成后需重新启动程序加载插件。\n"));
}

// ── 注册 ─────────────────────────────────────────────────────────────────────

export function register({ rl }) {
  const commands = {
    "/plugin": {
      desc: "插件管理：list / remove / marketplace list|install",
      run: async (_, args) => {
        const parts = (args ?? "").trim().split(/\s+/).filter(Boolean);
        const sub   = parts[0] ?? "help";

        if (sub === "help" || sub === "") {
          console.log(chalk.bold("\n  /plugin 插件管理"));
          console.log(chalk.yellow(USAGE));

        } else if (sub === "list") {
          cmdList();

        } else if (sub === "remove") {
          await cmdRemove(rl);

        } else if (sub === "marketplace") {
          const action = parts[1] ?? "list";
          if (action === "list") {
            cmdMarketplaceList();
          } else if (action === "install") {
            await cmdMarketplaceInstall(rl);
          } else {
            console.log(chalk.red(`\n  未知子命令 "marketplace ${action}"。\n`));
            console.log(chalk.yellow(USAGE));
          }

        } else {
          console.log(chalk.red(`\n  未知子命令 "${sub}"。\n`));
          console.log(chalk.yellow(USAGE));
        }
      },
    },
  };

  return { commands };
}
