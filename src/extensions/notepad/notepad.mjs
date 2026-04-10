/**
 * notepad.mjs — 终端记事本扩展插件
 *
 * 提供命令：
 *   /notepad            — 使用说明（同 help）
 *   /notepad help       — 使用说明
 *   /notepad edit       — 进入编辑模式，ESC 退出后输入文件名保存
 *   /notepad list       — 列出 files/ 目录下所有文章
 *   /notepad re-edit    — 选择已有文章重新编辑（原内容预加载）
 *   /notepad remove     — 选择文章并删除
 *
 * 文件存储：extensions/notepad/files/<name>.md
 *
 * 编辑器设计：
 *   不使用 raw mode，通过 readline.emitKeypressEvents 监听 ESC 键。
 *   IME（拼音等输入法）由终端自然处理，无重复字符问题。
 *   ESC 触发后调用 rl.write('\n') 提交当前行，清除 readline 缓冲区。
 *
 * 按键：
 *   普通字符  — 输入（含中文 IME）
 *   Enter     — 换行
 *   ESC       — 结束编辑，提示保存
 *   Ctrl+C    — 取消，不保存
 *
 * ctx 依赖：
 *   rl  — readline.Interface
 */

import rl_mod from "readline";
import chalk  from "chalk";
import {
  mkdirSync, readdirSync,
  readFileSync, writeFileSync, unlinkSync, statSync,
} from "fs";
import { join, dirname } from "path";
import { fileURLToPath }  from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const FILES_DIR = join(__dirname, "files");
const EXT       = ".md";

// ── 文件工具 ──────────────────────────────────────────────────────────────────

function ensureDir() {
  mkdirSync(FILES_DIR, { recursive: true });
}

function listFiles() {
  ensureDir();
  return readdirSync(FILES_DIR)
    .filter((f) => f.endsWith(EXT))
    .sort();
}

function filePath(name) {
  return join(FILES_DIR, name.endsWith(EXT) ? name : name + EXT);
}

// ── 编辑器（emitKeypressEvents 方案，IME 兼容） ───────────────────────────────
/**
 * 逐行收集用户输入，通过 ESC 键信号结束。
 *
 * 原理：
 *   - readline 处于正常（非 raw）模式 → IME 由终端自然处理，无重复字符
 *   - readline.emitKeypressEvents 为 stdin 启用 keypress 事件
 *   - 捕获到 ESC 时调用 rl.write('\n') 提交当前行并退出循环
 *   - 退出后调用 Ctrl+U 清除 readline 内部行缓冲，避免提示符残留
 *
 * @param {readline.Interface} rl
 * @param {string} initialContent  预填内容（re-edit 使用）
 * @returns {Promise<string|null>}  编辑完成文本；Ctrl+C 返回 null
 */
async function runEditor(rl, initialContent = "") {
  console.log(chalk.gray("  （ESC 完成并保存，Ctrl+C 取消）\n"));

  // 启用 keypress 事件（不进入 raw mode，IME 正常工作）
  rl_mod.emitKeypressEvents(process.stdin, rl);

  const initLines  = initialContent ? initialContent.split("\n") : [];
  const lines      = [];
  let   escPressed = false;
  let   cancelled  = false;
  let   lineIndex  = 0;

  function onKeypress(_, key) {
    if (!key) return;
    if (key.name === "escape") {
      escPressed = true;
      rl.write("\n"); // 提交当前行，解锁 rl.question 的 Promise
    }
    if (key.ctrl && key.name === "c") {
      cancelled = true;
      rl.write("\n");
    }
  }

  process.stdin.on("keypress", onKeypress);

  try {
    while (!escPressed && !cancelled) {
      const initLine = lineIndex < initLines.length ? initLines[lineIndex] : "";
      const line = await new Promise((resolve) => {
        rl.question("", resolve);
        if (initLine) rl.write(initLine); // 将原内容注入 readline 输入缓冲区
      });
      lineIndex++;
      // ESC/Ctrl+C 可能在 question 等待期间触发
      if (escPressed || cancelled) {
        if (line.trim()) lines.push(line); // 保留已输入的半行内容
        break;
      }
      lines.push(line);
    }
  } finally {
    process.stdin.removeListener("keypress", onKeypress);
    // 清除 readline 行缓冲（Ctrl+U = 清除当前行），消除提示符残留
    rl.write(null, { ctrl: true, name: "u" });
    process.stdout.write("\r\x1b[K"); // 清除终端当前行显示
  }

  return cancelled ? null : lines.join("\n");
}

// ── 交互式文件选择器 ──────────────────────────────────────────────────────────

async function pickFile(rl, label) {
  const files = listFiles();
  if (files.length === 0) {
    console.log(chalk.gray("\n暂无文章。\n"));
    return null;
  }

  const ask = (p) => new Promise((r) => rl.question(p, r));

  console.log(chalk.bold(`\n${label}`));
  files.forEach((f, i) => {
    const st    = statSync(join(FILES_DIR, f));
    const size  = st.size < 1024
      ? st.size + " B"
      : (st.size / 1024).toFixed(1) + " KB";
    const mtime = st.mtime.toISOString().slice(0, 16).replace("T", " ");
    console.log(
      `  ${chalk.cyan(String(i + 1).padStart(2))}. ` +
      `${chalk.bold(f.replace(EXT, "").padEnd(24))}` +
      `${chalk.gray(size.padStart(8))}  ${chalk.gray(mtime)}`
    );
  });
  console.log(`  ${chalk.gray(" 0. 取消")}`);

  const ans = await ask(chalk.cyan("选择编号: "));
  const n   = parseInt(ans.trim(), 10);
  if (!n || n < 1 || n > files.length) {
    console.log(chalk.gray("已取消。\n"));
    return null;
  }
  return files[n - 1];
}

// ── 子命令 ────────────────────────────────────────────────────────────────────

function showHelp() {
  console.log(chalk.bold("\n记事本 /notepad"));
  console.log(chalk.gray("─".repeat(52)));
  console.log(`  ${chalk.cyan("/notepad edit")}      进入编辑模式，ESC 完成后保存为 .md`);
  console.log(`  ${chalk.cyan("/notepad list")}      列出所有已保存的文章`);
  console.log(`  ${chalk.cyan("/notepad re-edit")}   重新编辑已有文章（原内容预加载）`);
  console.log(`  ${chalk.cyan("/notepad remove")}    删除文章`);
  console.log(`  ${chalk.cyan("/notepad help")}      显示本帮助`);
  console.log();
  console.log(chalk.gray("  按键：普通字符（含中文 IME）· Enter 换行 · ESC 保存 · Ctrl+C 取消"));
  console.log();
}

async function cmdEdit(rl) {
  const ask = (p) => new Promise((r) => rl.question(p, r));

  console.log(chalk.bold.cyan("\n╔══════════════════════════════════════╗"));
  console.log(chalk.bold.cyan("║            记  事  本  编  辑         ║"));
  console.log(chalk.bold.cyan("╚══════════════════════════════════════╝\n"));

  const content = await runEditor(rl);
  if (content === null) {
    console.log(chalk.gray("已取消，未保存。\n"));
    return;
  }
  if (!content.trim()) {
    console.log(chalk.gray("内容为空，未保存。\n"));
    return;
  }

  let name = (await ask(chalk.cyan("文件名（不含扩展名）: "))).trim();
  if (!name) {
    console.log(chalk.gray("文件名为空，未保存。\n"));
    return;
  }
  name = name.replace(/[\\/:*?"<>|]/g, "_");

  ensureDir();
  const fp    = filePath(name);
  const lines = content.split("\n").length;
  writeFileSync(fp, content, "utf-8");
  console.log(chalk.green(`\n✓ 已保存：${name}${EXT}  （${lines} 行，${content.length} 字符）\n`));
}

function cmdList() {
  const files = listFiles();
  if (files.length === 0) {
    console.log(chalk.gray("\n暂无文章。使用 /notepad edit 创建。\n"));
    return;
  }

  console.log(chalk.bold(`\n已保存的文章（共 ${files.length} 篇）：`));
  console.log(chalk.gray("─".repeat(60)));

  for (let i = 0; i < files.length; i++) {
    const f       = files[i];
    const fp      = join(FILES_DIR, f);
    const st      = statSync(fp);
    const content = readFileSync(fp, "utf-8");
    const lines   = content.split("\n").length;
    const size    = st.size < 1024
      ? st.size + " B"
      : (st.size / 1024).toFixed(1) + " KB";
    const mtime   = st.mtime.toISOString().slice(0, 16).replace("T", " ");
    const preview = content.trim().replace(/\n/g, " ").slice(0, 36);
    const more    = content.trim().length > 36 ? "…" : "";

    console.log(`  ${chalk.cyan(String(i + 1).padStart(2))}. ${chalk.bold(f.replace(EXT, ""))}`);
    console.log(`      ${chalk.gray(lines + " 行")}  ${chalk.gray(size)}  ${chalk.gray(mtime)}`);
    console.log(`      ${chalk.gray(preview + more)}`);
  }
  console.log();
}

async function cmdReEdit(rl) {
  const filename = await pickFile(rl, "选择要重新编辑的文章：");
  if (!filename) return;

  const fp       = join(FILES_DIR, filename);
  const existing = readFileSync(fp, "utf-8");
  const title    = filename.replace(EXT, "");

  console.log(chalk.bold(`\n重新编辑：${title}`));
  console.log(chalk.gray("─".repeat(44)));

  const content = await runEditor(rl, existing);
  if (content === null) {
    console.log(chalk.gray("已取消，原文件未修改。\n"));
    return;
  }
  if (!content.trim()) {
    console.log(chalk.gray("内容为空，原文件未修改。\n"));
    return;
  }

  const lines = content.split("\n").length;
  writeFileSync(fp, content, "utf-8");
  console.log(chalk.green(`\n✓ 已更新：${filename}  （${lines} 行，${content.length} 字符）\n`));
}

async function cmdRemove(rl) {
  const filename = await pickFile(rl, "选择要删除的文章：");
  if (!filename) return;

  const ask     = (p) => new Promise((r) => rl.question(p, r));
  const confirm = await ask(chalk.red(`确认删除 "${filename.replace(EXT, "")}"？(y/N): `));

  if (confirm.trim().toLowerCase() !== "y") {
    console.log(chalk.gray("已取消。\n"));
    return;
  }

  unlinkSync(join(FILES_DIR, filename));
  console.log(chalk.red(`\n已删除：${filename}\n`));
}

// ── 主入口 ────────────────────────────────────────────────────────────────────

export async function runNotepad(rl, sub) {
  if (!sub || sub === "help") return showHelp();
  if (sub === "edit")         return cmdEdit(rl);
  if (sub === "list")         return cmdList();
  if (sub === "re-edit")      return cmdReEdit(rl);
  if (sub === "remove")       return cmdRemove(rl);
  console.log(chalk.yellow(`\n未知子命令：${sub}\n`));
  showHelp();
}

// ── 插件注册接口 ──────────────────────────────────────────────────────────────

export function register({ rl }) {
  return {
    commands: {
      "/notepad": {
        desc: "记事本编辑器（edit / list / re-edit / remove / help）",
        run:  (_, args) => runNotepad(rl, (args ?? "").trim().toLowerCase()),
      },
    },
  };
}
