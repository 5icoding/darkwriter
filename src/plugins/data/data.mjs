/**
 * data.mjs — 数据库浏览插件
 *
 * 读取扩展插件 plugin.json 中的 schema 描述，提供表结构查看与 SELECT 查询。
 *
 * 提供命令：
 *   /data                        — 列出所有携带 schema 描述的扩展插件
 *   /data <ext>                  — 同 /data <ext> tables
 *   /data <ext> tables           — 显示该扩展的数据表结构
 *   /data <ext> select <body>    — 执行 SELECT 查询（自动补全 SELECT 前缀）
 *   /data help                   — 显示使用说明
 *
 * 安全：只允许 SELECT 语句，拒绝任何写操作。
 *
 * ctx 依赖：
 *   db  — better-sqlite3 实例
 * 直接导入 pluginManager.getMetadata() 获取扩展元数据。
 */

import chalk from "chalk";
import { getMetadata } from "../../core/pluginManager.mjs";

// ── 工具 ─────────────────────────────────────────────────────────────────────

/** 检查是否为纯 SELECT 语句（防止写操作） */
function isSafeSelect(sql) {
  const normalized = sql.trim().replace(/\/\*[\s\S]*?\*\//g, "").trim().toLowerCase();
  return normalized.startsWith("select") &&
    !/\b(insert|update|delete|drop|alter|create|replace|attach|detach|pragma)\b/.test(normalized);
}

/** 收集所有携带 schema 字段的扩展插件 */
function getSchemaExtensions() {
  return [...getMetadata().entries()]
    .filter(([, { meta }]) => meta.schema)
    .map(([name, { meta }]) => ({ name, meta }));
}

// ── 格式化输出 ────────────────────────────────────────────────────────────────

/** 根据列宽渲染 ASCII 表格 */
function renderTable(rows) {
  if (rows.length === 0) {
    console.log(chalk.gray("  （无数据）"));
    return;
  }

  const keys   = Object.keys(rows[0]);
  const widths = keys.map((k) =>
    Math.max(k.length, ...rows.map((r) => String(r[k] ?? "").length))
  );

  const sep  = "  +" + widths.map((w) => "-".repeat(w + 2)).join("+") + "+";
  const head = "  |" + keys.map((k, i) => ` ${chalk.bold(k.padEnd(widths[i]))} `).join("|") + "|";

  console.log(chalk.gray(sep));
  console.log(head);
  console.log(chalk.gray(sep));

  for (const row of rows) {
    const line = "  |" + keys.map((k, i) => {
      const v = String(row[k] ?? "");
      const colored =
        k === "status" ? colorStatus(v) :
        /^\d+$/.test(v) ? chalk.yellow(v.padStart(widths[i])) :
        v.padEnd(widths[i]);
      return ` ${colored} `;
    }).join("|") + "|";
    console.log(line);
  }

  console.log(chalk.gray(sep));
  console.log(chalk.gray(`  共 ${chalk.yellow(rows.length)} 行\n`));
}

function colorStatus(v) {
  if (v === "completed") return chalk.green(v);
  if (v === "removed")   return chalk.red(v);
  if (v === "pending")   return chalk.gray(v);
  return v;
}

// ── 子命令 ────────────────────────────────────────────────────────────────────

const USAGE = `  /data                     — 列出所有有 schema 描述的扩展
  /data <ext>               — 查看该扩展的表结构
  /data <ext> tables        — 同上
  /data <ext> select <body> — 执行查询（body 为 SELECT 后的部分）
    例：/data task select * from todos
    例：/data task select id, text from todos where status='pending'
    例：/data task select count(*) as total from todos
  /data help                — 显示本帮助`;

function showHelp() {
  console.log(chalk.bold("\n数据库浏览 /data"));
  console.log(chalk.gray("─".repeat(48)));
  console.log(USAGE);
  console.log();
}

function listAll() {
  const exts = getSchemaExtensions();
  if (exts.length === 0) {
    console.log(chalk.gray("\n暂无携带 schema 描述的扩展插件。\n"));
    return;
  }
  console.log(chalk.bold("\n可浏览的扩展数据表："));
  console.log(chalk.gray("─".repeat(48)));
  for (const { name, meta } of exts) {
    const schema = meta.schema;
    const cols   = schema.columns?.length ?? "?";
    console.log(
      `  ${chalk.cyan(name.padEnd(16))}` +
      `表：${chalk.yellow(schema.table.padEnd(14))}` +
      chalk.gray(`${cols} 列`)
    );
  }
  console.log();
  console.log(chalk.gray(`  查看表结构：${chalk.cyan("/data <ext> tables")}`));
  console.log(chalk.gray(`  执行查询：  ${chalk.cyan("/data <ext> select <body>")}`));
  console.log(chalk.gray(`              例：${chalk.cyan("/data task select * from todos")}`));
  console.log(chalk.gray(`              例：${chalk.cyan("/data task select id, text from todos where status='pending'")}\n`));
}

function showTables(extName) {
  const entry = getMetadata().get(extName);
  if (!entry?.meta?.schema) {
    console.log(chalk.red(`\nERROR: 扩展 "${extName}" 未定义 schema，或扩展不存在。\n`));
    const available = getSchemaExtensions().map((e) => e.name).join(" / ");
    if (available) console.log(chalk.gray(`  可用扩展：${available}\n`));
    return;
  }

  const { meta } = entry;
  const schema   = meta.schema;

  console.log(chalk.bold(`\n${meta.displayName ?? extName}  数据表结构`));
  console.log(chalk.gray("─".repeat(52)));
  console.log(`  表名：${chalk.yellow(schema.table)}\n`);

  if (!schema.columns?.length) {
    console.log(chalk.gray("  （未定义列信息）\n"));
    return;
  }

  // 表头
  const W = { name: 10, type: 10, constraints: 28 };
  console.log(
    "  " +
    chalk.bold("列名".padEnd(W.name)) +
    chalk.bold("类型".padEnd(W.type)) +
    chalk.bold("约束")
  );
  console.log(chalk.gray("  " + "─".repeat(W.name + W.type + W.constraints)));

  for (const col of schema.columns) {
    const enumStr = col.enum ? chalk.gray(`  [${col.enum.join(", ")}]`) : "";
    console.log(
      `  ${chalk.cyan(col.name.padEnd(W.name))}` +
      `${chalk.yellow(col.type.padEnd(W.type))}` +
      `${chalk.gray(col.constraints ?? "")}` +
      enumStr
    );
  }
  console.log();
}

function runSelect(db, extName, body) {
  // 验证扩展存在（schema 可选，但扩展名应合法）
  const metadata = getMetadata();
  if (!metadata.has(extName)) {
    console.log(chalk.red(`\nERROR: 未知扩展 "${extName}"。\n`));
    return;
  }

  if (!body.trim()) {
    console.log(chalk.red("\nERROR: 请提供查询语句，例如：/data task select * from todos\n"));
    return;
  }

  // 补全 SELECT 前缀（用户输入 "* from todos" 即可）
  const sql = /^\s*select\b/i.test(body) ? body.trim() : `SELECT ${body.trim()}`;

  if (!isSafeSelect(sql)) {
    console.log(chalk.red("\nERROR: 仅允许 SELECT 查询，禁止写操作。\n"));
    return;
  }

  let rows;
  try {
    rows = db.prepare(sql).all();
  } catch (e) {
    console.log(chalk.red(`\nERROR: ${e.message}\n`));
    return;
  }

  console.log(chalk.gray(`\n  SQL: ${chalk.cyan(sql)}\n`));
  renderTable(rows);
}

// ── register ─────────────────────────────────────────────────────────────────

export function register({ db }) {
  const commands = {
    "/data": {
      desc: "数据库浏览，查看扩展表结构或执行 SELECT 查询",
      run: (_, args) => {
        const parts  = (args ?? "").trim().split(/\s+/);
        const ext    = parts[0]?.toLowerCase() ?? "";
        const sub    = parts[1]?.toLowerCase() ?? "";
        const body   = parts.slice(2).join(" ");

        if (!ext || ext === "help")          return ext === "help" ? showHelp() : listAll();
        if (!sub || sub === "tables")        return showTables(ext);
        if (sub === "select")                return runSelect(db, ext, body);

        console.log(chalk.yellow(`\n未知操作 "${sub}"。\n`));
        showHelp();
      },
    },
  };

  return { commands };
}
