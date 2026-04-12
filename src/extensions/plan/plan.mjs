/**
 * plan.mjs — 每日固定学习计划插件
 *
 * 职责：管理每天固定不变的学习清单（区别于 task 的临时想法记录）
 *
 * 存储：plan_records 表（id, text, date, status）
 *   - 每天的固定计划条目，按日期独立存储
 *   - 模板在本文件中维护，/plan reset 可重新生成当日计划
 *
 * 命令：
 *   /plan           — 显示今日计划（默认）
 *   /plan done      — 打卡完成一项
 *   /plan reset     — 重置今日计划（清空后重新生成）
 *   /plan yesterday — 查看昨日完成情况
 *
 * 依赖通过 ctx 注入：
 *   ctx.db   better-sqlite3 实例
 *   ctx.rl   readline.Interface
 */

import chalk from "chalk";

// ── 每日固定学习计划模板 ──────────────────────────────────────────────────────
// 修改这里即可调整每天的固定计划内容
const PLAN_TEMPLATE = [
  { text: "语文 · 写作训练（一段誊写 + 错字记录）", subject: "语文" },
  { text: "语文 · 古文朗读 + AI 解说",              subject: "语文" },
  { text: "语文 · 高考阅读理解真题（复盘）",        subject: "语文" },
  { text: "英语 · 培生写作（一节）",                subject: "英语" },
  { text: "英语 · 单词背诵",                        subject: "英语" },
  { text: "英语 · 课本背诵（100字短文）",            subject: "英语" },
  { text: "数学 · 视频教学（记笔记）",              subject: "数学" },
  { text: "数学 · 练习题（5道 + 错题讲解）",        subject: "数学" },
];

// ── 工具 ──────────────────────────────────────────────────────────────────────
function today()     { return new Date().toISOString().slice(0, 10); }
function yesterday() {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.toISOString().slice(0, 10);
}

export function register({ db, rl }) {

  // ── 建表（首次运行）──────────────────────────────────────────────────────────
  db.prepare(`
    CREATE TABLE IF NOT EXISTS plan_records (
      id      INTEGER PRIMARY KEY AUTOINCREMENT,
      text    TEXT    NOT NULL,
      date    TEXT    NOT NULL,
      status  TEXT    NOT NULL DEFAULT 'pending'
    )
  `).run();

  // ── 生成指定日期的计划（若当天已有记录则跳过已存在条目）────────────────────
  function ensurePlan(date) {
    const insert = db.prepare(
      "INSERT INTO plan_records (text, date, status) VALUES (?, ?, 'pending')"
    );
    db.transaction(() => {
      for (const item of PLAN_TEMPLATE) {
        const dup = db.prepare(
          "SELECT id FROM plan_records WHERE text = ? AND date = ?"
        ).get(item.text, date);
        if (!dup) insert.run(item.text, date);
      }
    })();
  }

  // ── 读取指定日期的计划条目 ────────────────────────────────────────────────
  function loadPlan(date) {
    return db.prepare(
      "SELECT id, text, status FROM plan_records WHERE date = ? ORDER BY id"
    ).all(date);
  }

  // ── 渲染计划列表 ───────────────────────────────────────────────────────────
  function renderPlan(items, date) {
    if (items.length === 0) return chalk.gray("  （暂无计划）");

    const done  = items.filter((i) => i.status === "completed").length;
    const total = items.length;
    const pct   = Math.round((done / total) * 20);
    const bar   = chalk.green("█".repeat(pct)) + chalk.gray("░".repeat(20 - pct));
    const color = done === total ? chalk.green : done >= total / 2 ? chalk.yellow : chalk.red;

    const lines = [`  ${bar}  ${color(done + "/" + total + " 完成")}`, ""];

    // 按科目分组显示
    const subjects = [...new Set(PLAN_TEMPLATE.map((t) => t.subject))];
    for (const subj of subjects) {
      const subjItems = items.filter((i) =>
        PLAN_TEMPLATE.find((t) => t.text === i.text)?.subject === subj
      );
      if (subjItems.length === 0) continue;

      lines.push(`  ${chalk.bold.cyan(subj)}`);
      for (const item of subjItems) {
        const mark = item.status === "completed"
          ? chalk.green("[✓]")
          : chalk.yellow("[ ]");
        const label = item.status === "completed"
          ? chalk.gray(item.text)
          : chalk.white(item.text);
        lines.push(`    ${mark} ${label}  ${chalk.gray("#" + item.id)}`);
      }
      lines.push("");
    }

    return lines.join("\n");
  }

  // ── 交互式选择器 ───────────────────────────────────────────────────────────
  function pickItem(candidates, label) {
    if (candidates.length === 0) return Promise.resolve(null);
    console.log(chalk.bold(`\n${label}`));
    candidates.forEach((item, i) =>
      console.log(`  ${chalk.cyan(String(i + 1).padStart(2))}. ${item.text}`)
    );
    console.log(`  ${chalk.gray(" 0. 取消")}`);
    return new Promise((resolve) => {
      rl.question(chalk.cyan("选择编号: "), (ans) => {
        const n = parseInt(ans.trim(), 10);
        if (!n || n < 1 || n > candidates.length) {
          console.log(chalk.gray("已取消。\n"));
          resolve(null);
        } else {
          resolve(candidates[n - 1]);
        }
      });
    });
  }

  // ── 命令定义 ────────────────────────────────────────────────────────────────
  const USAGE = `
  /plan               — 今日固定学习计划
  /plan done          — 打卡完成一项
  /plan reset         — 重置今日计划
  /plan yesterday     — 昨日完成情况
`;

  const commands = {
    "/plan": {
      desc: "每日固定学习计划 · 打卡",
      run: async (_, args) => {
        const sub = (args ?? "").trim().split(/\s+/)[0];

        // ── 默认：显示今日计划 ────────────────────────────────────────────────
        if (!sub || sub === "today") {
          const d = today();
          ensurePlan(d);
          const items = loadPlan(d);
          console.log(chalk.bold(`\n  📅 今日学习计划  ${chalk.gray(d)}`));
          console.log(renderPlan(items, d));

        // ── done：打卡完成 ────────────────────────────────────────────────────
        } else if (sub === "done") {
          const d = today();
          ensurePlan(d);
          const pending = loadPlan(d).filter((i) => i.status !== "completed");
          if (pending.length === 0) {
            console.log(chalk.green("\n  🎉 今日计划已全部完成！\n"));
            return;
          }
          const target = await pickItem(pending, "选择已完成的计划项：");
          if (!target) return;
          db.prepare("UPDATE plan_records SET status = 'completed' WHERE id = ?").run(target.id);
          const items = loadPlan(d);
          const done  = items.filter((i) => i.status === "completed").length;
          console.log(chalk.green(`\n  ✓ 已打卡：${target.text}`));
          if (done === items.length)
            console.log(chalk.green.bold("  🎉 今日计划全部完成！"));
          console.log();
          console.log(renderPlan(items, d));
          console.log();

        // ── reset：重置今日计划 ───────────────────────────────────────────────
        } else if (sub === "reset") {
          const d = today();
          const ans = await new Promise((r) =>
            rl.question(chalk.yellow("  重置今日计划？所有打卡记录将清空 [y/N]: "), r)
          );
          if (ans.trim().toLowerCase() !== "y") {
            console.log(chalk.gray("  已取消。\n")); return;
          }
          db.prepare("DELETE FROM plan_records WHERE date = ?").run(d);
          ensurePlan(d);
          console.log(chalk.green("  ✓ 今日计划已重置。\n"));
          console.log(renderPlan(loadPlan(d), d));
          console.log();

        // ── yesterday：昨日情况 ───────────────────────────────────────────────
        } else if (sub === "yesterday") {
          const d = yesterday();
          const items = loadPlan(d);
          if (items.length === 0) {
            console.log(chalk.gray(`\n  昨日（${d}）无计划记录。\n`)); return;
          }
          console.log(chalk.bold(`\n  📅 昨日学习计划  ${chalk.gray(d)}`));
          console.log(renderPlan(items, d));
          console.log();

        } else {
          console.log(chalk.yellow(USAGE));
        }
      },
    },
  };

  // ── dashboard ───────────────────────────────────────────────────────────────
  const dashboard = {
    key:   "plan",
    title: "每日计划统计",
    run(db) {
      const d = today();

      // 今日计划
      let items = [];
      try { items = db.prepare("SELECT text, status FROM plan_records WHERE date = ?").all(d); } catch {}

      console.log(chalk.bold(`今日学习计划（${d}）：`));
      if (items.length === 0) {
        console.log(chalk.gray("  今日暂无计划记录"));
      } else {
        const done  = items.filter((i) => i.status === "completed").length;
        const total = items.length;
        const pct   = Math.round((done / total) * 20);
        const bar   = chalk.green("█".repeat(pct)) + chalk.gray("░".repeat(20 - pct));
        console.log(`  ${bar}  ${done}/${total} 完成`);
        items.forEach((i) => {
          const mark = i.status === "completed" ? chalk.green("[✓]") : chalk.yellow("[ ]");
          console.log(`  ${mark} ${i.status === "completed" ? chalk.gray(i.text) : i.text}`);
        });
      }

      // 近7天每日完成率
      let rows = [];
      try {
        rows = db.prepare(`
          SELECT date,
                 COUNT(*) AS total,
                 SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS done
          FROM plan_records
          WHERE date >= date('now', '-6 days')
          GROUP BY date ORDER BY date DESC
        `).all();
      } catch {}

      if (rows.length > 0) {
        console.log(chalk.bold("\n近7天计划完成率："));
        for (const r of rows) {
          const pct  = r.total === 0 ? 0 : Math.round((r.done / r.total) * 16);
          const bar  = chalk.green("█".repeat(pct)) + chalk.gray("░".repeat(16 - pct));
          const rate = r.total === 0 ? "—" : Math.round((r.done / r.total) * 100) + "%";
          const col  = r.done === r.total ? chalk.green : r.done >= r.total / 2 ? chalk.yellow : chalk.red;
          console.log(
            `  ${chalk.cyan(r.date)}  ${bar}  ${col(r.done + "/" + r.total)}  ${chalk.gray(rate)}`
          );
        }
      }
    },
  };

  return { commands, dashboard };
}
