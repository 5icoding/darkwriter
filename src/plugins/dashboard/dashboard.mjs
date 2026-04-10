/**
 * dashboard.mjs — 数据看板插件
 *
 * 完全数据驱动：所有展示逻辑由各扩展插件通过 dashboard 条目自行提供，
 * 本插件只负责路由和渲染框架，不内置任何具体统计逻辑。
 *
 * 扩展插件 register() 可返回：
 *   dashboard: { key: string, title: string, run(db): void }
 *
 * 子命令：
 *   /dashboard           — 依次运行所有已注册 dashboard
 *   /dashboard all       — 同上
 *   /dashboard <key>     — 运行指定扩展的 dashboard（如 task、train-key）
 *   /dashboard help      — 使用说明 + 已注册 dashboard 列表
 *
 * ctx 依赖：
 *   db             — better-sqlite3 实例，透传给各 dashboard.run(db)
 *   getDashboards  — () => Map<key, { key, title, run(db) }>，延迟求值
 */

import chalk from "chalk";

export function register({ db, getDashboards }) {

  function showHelp() {
    const boards = getDashboards();
    console.log(chalk.bold("\n数据看板 /dashboard"));
    console.log(chalk.gray("─".repeat(48)));
    console.log("  /dashboard           — 运行所有已注册看板");
    console.log("  /dashboard all       — 同上");
    console.log("  /dashboard help      — 显示本帮助");
    if (boards.size > 0) {
      console.log("  /dashboard <key>     — 运行指定看板，可用 key：");
      for (const [key, entry] of boards) {
        console.log(`    ${chalk.cyan(key.padEnd(16))} ${entry.title}`);
      }
    } else {
      console.log(chalk.gray("\n  （暂无已注册的扩展看板）"));
    }
    console.log();
  }

  function runAll() {
    const boards = getDashboards();
    if (boards.size === 0) {
      console.log(chalk.gray("\n暂无已注册的扩展看板。\n"));
      return;
    }
    for (const [, entry] of boards) {
      console.log(chalk.bold(`\n── ${entry.title} ${"─".repeat(Math.max(0, 40 - entry.title.length))}`));
      entry.run(db);
    }
    console.log();
  }

  function runOne(key) {
    const boards = getDashboards();
    const entry  = boards.get(key);
    if (!entry) {
      console.log(chalk.yellow(`\n未找到看板：${key}\n`));
      showHelp();
      return;
    }
    console.log(chalk.bold(`\n── ${entry.title} ${"─".repeat(Math.max(0, 40 - entry.title.length))}`));
    entry.run(db);
    console.log();
  }

  const commands = {
    "/dashboard": {
      desc: "数据看板，汇总各扩展插件统计（all / <key> / help）",
      run: (_, args) => {
        const sub = (args ?? "").trim().toLowerCase();
        if (!sub || sub === "all") return runAll();
        if (sub === "help")        return showHelp();
        runOne(sub);
      },
    },
  };

  return { commands };
}
