/**
 * task.mjs — 任务管理插件（本地 SQLite）
 *
 * 通过 register(ctx) 工厂函数创建并返回：
 *   - commands   命令定义对象
 *   - onStart    启动钩子（加载任务数）
 *   - agentTools AI agent 可调用的 todo 工具
 *
 * 依赖通过 ctx 注入：
 *   ctx.db   better-sqlite3 实例（core/db.mjs 初始化）
 *   ctx.rl   readline.Interface（pickTask 交互使用）
 */

import chalk from "chalk";

export function register({ db, rl }) {

  // ── TodoManager（SQLite 直接操作） ─────────────────────────────────────────
  class TodoManager {
    items = [];

    load() {
      this.items = db.prepare("SELECT id, text, status FROM todos ORDER BY id").all()
        .map((r) => ({ id: String(r.id), text: r.text, status: r.status }));
    }

    async update(items) {
      if (items.length > 20) throw new Error("Max 20 todos allowed");
      const inProgress = items.filter((i) => String(i.status ?? "pending") === "removed");
      if (inProgress.length > 1) throw new Error("Only one task can be removed at a time");

      // 全量替换：清空后重新插入
      const insert = db.prepare("INSERT INTO todos (text, status) VALUES (?, ?)");
      db.transaction(() => {
        db.prepare("DELETE FROM todos").run();
        for (const item of items) {
          insert.run(String(item.text ?? "").trim(), String(item.status ?? "pending"));
        }
      })();

      this.load();
      return this.render();
    }

    render() {
      if (this.items.length === 0) return "No todos.";
      const marker = { pending: "[ ]", removed: "[>]", completed: "[x]" };
      const lines  = this.items.map((t) => `${marker[t.status] ?? "[ ]"} #${t.id}: ${t.text}`);
      const done   = this.items.filter((t) => t.status === "completed").length;
      lines.push(`\n(${done}/${this.items.length} completed)`);
      return lines.join("\n");
    }
  }

  const todo = new TodoManager();

  // ── 交互式任务选择器 ────────────────────────────────────────────────────────
  function pickTask(filter, label) {
    const candidates = todo.items.filter(filter);
    if (candidates.length === 0) return Promise.resolve(null);
    const marker = { pending: "[ ]", removed: "[>]", completed: "[x]" };
    console.log(chalk.bold(`\n${label}`));
    candidates.forEach((t, i) => {
      console.log(`  ${chalk.cyan(String(i + 1).padStart(2))}. ${marker[t.status] ?? "[ ]"} ${t.text}`);
    });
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
  const TASK_USAGE = "用法：/task <list | add <内容> | remove | finish>";

  const commands = {
    "/task": {
      desc: "任务管理命令,有list,add,remove,finish命令",
      run: async (_, args) => {
        const parts = (args ?? "").trim().split(/\s+/);
        const sub   = parts[0];
        const rest  = parts.slice(1).join(" ");

        if (sub === "list") {
          todo.load();
          console.log(chalk.bold("\n当前任务："));
          console.log(todo.render());
          console.log();

        } else if (sub === "add") {
          const text = rest.trim();
          if (!text) { console.log(chalk.red("ERROR: 请提供任务内容，例如：/task add 下午钓鱼\n")); return; }
          db.prepare("INSERT INTO todos (text) VALUES (?)").run(text);
          todo.load();
          console.log(chalk.green(`已添加任务：${text}\n`));
          console.log(todo.render());
          console.log();

        } else if (sub === "remove") {
          todo.load();
          if (todo.items.length === 0) { console.log(chalk.gray("任务列表为空。\n")); return; }
          const target = await pickTask(() => true, "选择要删除的任务：");
          if (!target) return;
          db.prepare("DELETE FROM todos WHERE id = ?").run(target.id);
          todo.load();
          console.log(chalk.red(`已删除任务：${target.text}\n`));
          if (todo.items.length) console.log(todo.render());
          console.log();

        } else if (sub === "finish") {
          todo.load();
          if (todo.items.filter((t) => t.status !== "completed").length === 0) {
            console.log(chalk.gray("没有未完成的任务。\n")); return;
          }
          const target = await pickTask((t) => t.status !== "completed", "选择要完成的任务：");
          if (!target) return;
          db.prepare("UPDATE todos SET status = 'completed' WHERE id = ?").run(target.id);
          todo.load();
          console.log(chalk.green(`已完成任务：${target.text}\n`));
          console.log(todo.render());
          console.log();

        } else {
          console.log(chalk.yellow(`\n${TASK_USAGE}\n`));
        }
      },
    },
  };

  // ── onStart ─────────────────────────────────────────────────────────────────
  async function onStart() {
    todo.load();
    if (todo.items.length > 0)
      console.log(chalk.gray(`已加载 ${todo.items.length} 条任务`));
  }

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
      // 当前 todos 状态
      let todos = [];
      try { todos = db.prepare("SELECT status FROM todos").all(); } catch {}

      console.log(chalk.bold("当前任务状态："));
      if (todos.length === 0) {
        console.log(chalk.gray("  暂无任务记录。"));
      } else {
        const total     = todos.length;
        const completed = todos.filter((t) => t.status === "completed").length;
        const removed   = todos.filter((t) => t.status === "removed").length;
        const pending   = todos.filter((t) => t.status === "pending").length;
        const rate      = (completed / total) * 100;
        const rateStr   = rate.toFixed(1) + "%";
        console.log(`  总数      ${chalk.cyan(total)} 条`);
        console.log(`  已完成    ${chalk.green(completed)} 条`);
        console.log(`  已移除    ${chalk.red(removed)} 条`);
        console.log(`  未开始    ${chalk.gray(pending)} 条`);
        console.log(`  完成占比  ${rate >= 80 ? chalk.green(rateStr) : rate >= 50 ? chalk.yellow(rateStr) : chalk.red(rateStr)}`);
      }

      // /task 每日使用次数
      let rows = [];
      try {
        rows = db.prepare(`
          SELECT date(created_at) AS day, COUNT(*) AS cnt
          FROM actions WHERE category = 'task'
          GROUP BY day ORDER BY day DESC LIMIT 14
        `).all();
      } catch {}

      if (rows.length > 0) {
        const maxCnt = Math.max(...rows.map((r) => r.cnt));
        console.log(chalk.bold("\n/task 每日使用次数（近 14 天）："));
        console.log(chalk.gray("  日期          次数  分布"));
        console.log(chalk.gray("  " + "─".repeat(42)));
        for (const r of rows) {
          const bar = chalk.green("█".repeat(Math.round((r.cnt / maxCnt) * 16))) +
                      chalk.gray("░".repeat(16 - Math.round((r.cnt / maxCnt) * 16)));
          console.log(`  ${chalk.cyan(r.day)}  ${chalk.yellow(String(r.cnt).padStart(3))}  ${bar}`);
        }
      }
    },
  };

  return { commands, onStart, agentTools, dashboard };
}
