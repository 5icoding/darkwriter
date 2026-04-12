/**
 * task.mjs — 任务管理插件（本地 SQLite）
 *
 * 核心概念：今日任务清单
 *   - todos 表新增 date 字段，区分今日任务与历史任务
 *   - onStart 显示今日清单 + 完成进度
 *   - /task plan  一键生成今日标准学习清单
 *   - /task today 查看今日任务
 *   - /task list  查看全部任务
 *   - /task add   新增任务（归属今日）
 *   - /task finish 完成任务
 *   - /task remove 删除任务
 *
 * 依赖通过 ctx 注入：
 *   ctx.db   better-sqlite3 实例
 *   ctx.rl   readline.Interface
 */

import chalk from "chalk";

// ── 今日日期（YYYY-MM-DD）─────────────────────────────────────────────────────
function today() {
  return new Date().toISOString().slice(0, 10);
}

export function register({ db, rl }) {

  // ── 数据库迁移：补 date 字段（已有列时静默跳过）────────────────────────────
  try { db.prepare("ALTER TABLE todos ADD COLUMN date TEXT").run(); } catch {}

  // ── TodoManager ───────────────────────────────────────────────────────────
  class TodoManager {
    items = [];

    load(dateFilter = null) {
      const sql = dateFilter
        ? "SELECT id, text, status, date FROM todos WHERE date = ? ORDER BY id"
        : "SELECT id, text, status, date FROM todos ORDER BY id";
      const rows = dateFilter
        ? db.prepare(sql).all(dateFilter)
        : db.prepare(sql).all();
      this.items = rows.map((r) => ({
        id:     String(r.id),
        text:   r.text,
        status: r.status,
        date:   r.date ?? "",
      }));
    }

    loadAll()   { this.load(null); }
    loadToday() { this.load(today()); }

    // 渲染任务列表
    render(label = "任务列表") {
      if (this.items.length === 0) return chalk.gray("  （暂无任务）");

      const marker = {
        pending:   chalk.yellow("[ ]"),
        completed: chalk.green("[✓]"),
        removed:   chalk.gray("[✗]"),
      };

      const pending   = this.items.filter((t) => t.status === "pending");
      const completed = this.items.filter((t) => t.status === "completed");
      const removed   = this.items.filter((t) => t.status === "removed");

      const lines = [];

      if (pending.length)
        pending.forEach((t) =>
          lines.push(`  ${marker.pending} ${chalk.white(t.text)}  ${chalk.gray("#" + t.id)}`)
        );

      if (completed.length)
        completed.forEach((t) =>
          lines.push(`  ${marker.completed} ${chalk.gray(t.text)}  ${chalk.gray("#" + t.id)}`)
        );

      if (removed.length)
        removed.forEach((t) =>
          lines.push(`  ${marker.removed} ${chalk.gray(t.text)}  ${chalk.gray("#" + t.id)}`)
        );

      // 进度条
      const total = this.items.length;
      const done  = completed.length;
      const pct   = total === 0 ? 0 : Math.round((done / total) * 20);
      const bar   = chalk.green("█".repeat(pct)) + chalk.gray("░".repeat(20 - pct));
      const ratio = `${done}/${total}`;
      const color = done === total ? chalk.green : done >= total / 2 ? chalk.yellow : chalk.red;

      lines.push("");
      lines.push(`  ${bar}  ${color(ratio + " 完成")}`);

      return lines.join("\n");
    }

    // agent 用：全量更新
    async update(items) {
      if (items.length > 20) throw new Error("Max 20 todos allowed");
      const insert = db.prepare("INSERT INTO todos (text, status, date) VALUES (?, ?, ?)");
      db.transaction(() => {
        db.prepare("DELETE FROM todos").run();
        for (const item of items) {
          insert.run(
            String(item.text ?? "").trim(),
            String(item.status ?? "pending"),
            item.date ?? today(),
          );
        }
      })();
      this.load(null);
      return this.render();
    }
  }

  const todo = new TodoManager();

  // ── 交互式任务选择器 ────────────────────────────────────────────────────────
  function pickTask(candidates, label) {
    if (candidates.length === 0) return Promise.resolve(null);
    const marker = { pending: "[ ]", completed: "[✓]", removed: "[✗]" };
    console.log(chalk.bold(`\n${label}`));
    candidates.forEach((t, i) =>
      console.log(`  ${chalk.cyan(String(i + 1).padStart(2))}. ${marker[t.status] ?? "[ ]"} ${t.text}`)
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
  /task today          — 今日临时任务
  /task list           — 全部任务
  /task add <内容>     — 新增今日任务
  /task finish         — 完成一项任务
  /task remove         — 删除一项任务
`;

  const commands = {
    "/task": {
      desc: "任务管理 · 今日学习清单",
      run: async (_, args) => {
        const parts = (args ?? "").trim().split(/\s+/);
        const sub   = parts[0];
        const rest  = parts.slice(1).join(" ");

        // ── today ────────────────────────────────────────────────────────────
        if (!sub || sub === "today") {
          todo.loadToday();
          const d = today();
          console.log(chalk.bold(`\n  📋 今日任务清单  ${chalk.gray(d)}`));
          console.log(todo.render());
          console.log();

        // ── list ─────────────────────────────────────────────────────────────
        } else if (sub === "list") {
          todo.loadAll();
          console.log(chalk.bold("\n  全部任务："));
          console.log(todo.render("全部任务"));
          console.log();

        // ── add ──────────────────────────────────────────────────────────────
        } else if (sub === "add") {
          const text = rest.trim();
          if (!text) {
            console.log(chalk.red("  请提供任务内容，例如：/task add 复习三角函数\n"));
            return;
          }
          db.prepare("INSERT INTO todos (text, status, date) VALUES (?, 'pending', ?)").run(text, today());
          todo.loadToday();
          console.log(chalk.green(`  已添加：${text}\n`));
          console.log(todo.render());
          console.log();

        // ── finish ───────────────────────────────────────────────────────────
        } else if (sub === "finish" || sub === "done") {
          todo.loadToday();
          const pending = todo.items.filter((t) => t.status !== "completed");
          if (pending.length === 0) {
            // 尝试从全部任务中选
            todo.loadAll();
            const allPending = todo.items.filter((t) => t.status !== "completed");
            if (allPending.length === 0) {
              console.log(chalk.gray("  没有未完成的任务。\n")); return;
            }
            const target = await pickTask(allPending, "选择要完成的任务：");
            if (!target) return;
            db.prepare("UPDATE todos SET status = 'completed' WHERE id = ?").run(target.id);
            console.log(chalk.green(`  ✓ 已完成：${target.text}\n`));
          } else {
            const target = await pickTask(pending, "选择要完成的任务：");
            if (!target) return;
            db.prepare("UPDATE todos SET status = 'completed' WHERE id = ?").run(target.id);
            todo.loadToday();
            console.log(chalk.green(`  ✓ 已完成：${target.text}\n`));
            console.log(todo.render());
          }
          console.log();

        // ── remove ───────────────────────────────────────────────────────────
        } else if (sub === "remove") {
          todo.loadAll();
          if (todo.items.length === 0) { console.log(chalk.gray("  任务列表为空。\n")); return; }
          const target = await pickTask(todo.items, "选择要删除的任务：");
          if (!target) return;
          db.prepare("DELETE FROM todos WHERE id = ?").run(target.id);
          console.log(chalk.red(`  已删除：${target.text}\n`));
          todo.loadToday();
          if (todo.items.length) console.log(todo.render());
          console.log();

        } else {
          console.log(chalk.yellow(USAGE));
        }
      },
    },
  };

  // ── agentTools ──────────────────────────────────────────────────────────────
  const agentTools = {
    tools: [
      {
        name: "todo",
        description: "Update task list. Track progress on multi-step tasks.",
        input_schema: {
          type: "object",
          properties: {
            items: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  id:     { type: "string" },
                  text:   { type: "string" },
                  status: { type: "string", enum: ["pending", "removed", "completed"] },
                  date:   { type: "string" },
                },
                required: ["id", "text", "status"],
              },
            },
          },
          required: ["items"],
        },
      },
    ],
    handlers: {
      todo: async (input) => {
        try { return await todo.update(input.items); }
        catch (e) { return `Error: ${e.message}`; }
      },
    },
  };

  // ── dashboard ───────────────────────────────────────────────────────────────
  const dashboard = {
    key:   "task",
    title: "任务统计",
    run(db) {
      const d = today();

      // 今日任务
      let todayTasks = [];
      try { todayTasks = db.prepare("SELECT text, status FROM todos WHERE date = ?").all(d); } catch {}

      console.log(chalk.bold(`今日任务清单（${d}）：`));
      if (todayTasks.length === 0) {
        console.log(chalk.gray("  今日暂无任务，运行 /task plan 生成"));
      } else {
        const done  = todayTasks.filter((t) => t.status === "completed").length;
        const total = todayTasks.length;
        const pct   = Math.round((done / total) * 20);
        const bar   = chalk.green("█".repeat(pct)) + chalk.gray("░".repeat(20 - pct));
        console.log(`  ${bar}  ${done}/${total} 完成`);
        todayTasks.forEach((t) => {
          const mark = t.status === "completed" ? chalk.green("[✓]") : chalk.yellow("[ ]");
          console.log(`  ${mark} ${t.status === "completed" ? chalk.gray(t.text) : t.text}`);
        });
      }

      // 近7天完成率
      let rows = [];
      try {
        rows = db.prepare(`
          SELECT date,
                 COUNT(*) AS total,
                 SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS done
          FROM todos
          WHERE date >= date('now', '-6 days')
          GROUP BY date ORDER BY date DESC
        `).all();
      } catch {}

      if (rows.length > 0) {
        console.log(chalk.bold("\n近7天完成率："));
        for (const r of rows) {
          const pct  = r.total === 0 ? 0 : Math.round((r.done / r.total) * 16);
          const bar  = chalk.green("█".repeat(pct)) + chalk.gray("░".repeat(16 - pct));
          const rate = r.total === 0 ? "—" : Math.round((r.done / r.total) * 100) + "%";
          const col  = r.done === r.total ? chalk.green : r.done >= r.total / 2 ? chalk.yellow : chalk.red;
          console.log(`  ${chalk.cyan(r.date)}  ${bar}  ${col(r.done + "/" + r.total)}  ${chalk.gray(rate)}`);
        }
      }
    },
  };

  return { commands, agentTools, dashboard };
}
