/**
 * ide.mjs — 终端代码编辑器扩展插件
 *
 * 命令：
 *   /ide             — 基础信息（同 help）
 *   /ide help        — 使用说明
 *   /ide new         — 新建代码文件（ESC 保存）
 *   /ide run         — 选择文件，在浏览器中打开
 *   /ide re-edit     — 重新编辑已有文件（原内容预加载）
 *   /ide remove      — 选择并删除文件
 *
 * 文件存储：extensions/ide/files/<name>.<ext>
 * 支持后缀：.html .css .js .json .md .txt
 *
 * 按键（编辑模式）：
 *   普通字符 / Enter  — 输入 / 换行
 *   ESC               — 完成编辑并保存
 *   Ctrl+C            — 取消，不保存
 *
 * ctx 依赖：
 *   rl  — readline.Interface
 */

import rl_mod     from "readline";
import chalk      from "chalk";
import { exec }   from "child_process";
import {
  mkdirSync, readdirSync,
  readFileSync, writeFileSync, unlinkSync, statSync, existsSync,
} from "fs";
import { join, dirname, extname, basename } from "path";
import { fileURLToPath } from "url";

const __dirname  = dirname(fileURLToPath(import.meta.url));
const FILES_DIR  = join(__dirname, "files");

// 支持直接在浏览器打开的后缀
const BROWSER_EXTS = new Set([".html", ".htm", ".svg"]);
// 所有允许新建的后缀
const ALLOWED_EXTS = [".html", ".css", ".js", ".json", ".md", ".txt"];

// ── 文件工具 ──────────────────────────────────────────────────────────────────

function ensureDir() { mkdirSync(FILES_DIR, { recursive: true }); }

function listFiles() {
  ensureDir();
  return readdirSync(FILES_DIR)
    .filter((f) => ALLOWED_EXTS.includes(extname(f).toLowerCase()))
    .sort();
}

// ── 浏览器打开（跨平台）──────────────────────────────────────────────────────

function openInBrowser(filePath) {
  const url = "file:///" + filePath.replace(/\\/g, "/");
  const cmd =
    process.platform === "win32"  ? `start "" "${url}"` :
    process.platform === "darwin" ? `open "${url}"` :
                                    `xdg-open "${url}"`;
  exec(cmd, (err) => {
    if (err) console.log(chalk.red(`  无法打开浏览器：${err.message}`));
  });
  return url;
}

// ── 编辑器（emitKeypressEvents，IME 兼容，与 notepad 相同方案）──────────────

async function runEditor(rl, initialContent = "") {
  console.log(chalk.gray("  （ESC 完成并保存，Ctrl+C 取消）\n"));

  rl_mod.emitKeypressEvents(process.stdin, rl);

  const initLines = initialContent ? initialContent.split("\n") : [];
  const lines     = [];
  let escPressed  = false;
  let cancelled   = false;
  let lineIndex   = 0;

  function onKeypress(_, key) {
    if (!key) return;
    if (key.name === "escape")             { escPressed = true; rl.write("\n"); }
    if (key.ctrl && key.name === "c")      { cancelled  = true; rl.write("\n"); }
  }

  process.stdin.on("keypress", onKeypress);

  try {
    while (!escPressed && !cancelled) {
      const initLine = lineIndex < initLines.length ? initLines[lineIndex] : "";
      const line = await new Promise((resolve) => {
        rl.question("", resolve);
        if (initLine) rl.write(initLine);
      });
      lineIndex++;
      if (escPressed || cancelled) {
        if (line.trim()) lines.push(line);
        break;
      }
      lines.push(line);
    }
  } finally {
    process.stdin.removeListener("keypress", onKeypress);
    rl.write(null, { ctrl: true, name: "u" });
    process.stdout.write("\r\x1b[K");
  }

  return cancelled ? null : lines.join("\n");
}

// ── 交互式文件选择器 ──────────────────────────────────────────────────────────

async function pickFile(rl, label, filter = () => true) {
  const files = listFiles().filter(filter);
  if (files.length === 0) {
    console.log(chalk.gray("\n  暂无文件。使用 /ide new 新建。\n"));
    return null;
  }

  console.log(chalk.bold(`\n  ${label}`));
  console.log(chalk.gray("  " + "─".repeat(56)));

  files.forEach((f, i) => {
    const fp    = join(FILES_DIR, f);
    const st    = statSync(fp);
    const size  = st.size < 1024 ? st.size + " B" : (st.size / 1024).toFixed(1) + " KB";
    const mtime = st.mtime.toISOString().slice(0, 16).replace("T", " ");
    const ext   = extname(f).toLowerCase();
    const tag   = BROWSER_EXTS.has(ext) ? chalk.green("⚡") : chalk.gray("·");
    console.log(
      `  ${chalk.cyan(String(i + 1).padStart(2))}. ${tag} ` +
      `${chalk.bold(basename(f).padEnd(28))}` +
      `${chalk.gray(size.padStart(8))}  ${chalk.gray(mtime)}`
    );
  });
  console.log(`  ${chalk.gray(" 0. 取消")}`);

  const ans = await new Promise((r) => rl.question(chalk.cyan("\n  选择编号: "), r));
  const n   = parseInt(ans.trim(), 10);
  if (!n || n < 1 || n > files.length) {
    console.log(chalk.gray("  已取消。\n"));
    return null;
  }
  return files[n - 1];
}

// ── 子命令 ────────────────────────────────────────────────────────────────────

function showHelp() {
  console.log(chalk.bold("\n  💻 IDE — 终端代码编辑器"));
  console.log(chalk.gray("  " + "─".repeat(50)));
  console.log(`  ${chalk.cyan("/ide new")}       新建代码文件（ESC 完成，提示输入文件名）`);
  console.log(`  ${chalk.cyan("/ide run")}       选择文件，在浏览器中预览`);
  console.log(`  ${chalk.cyan("/ide re-edit")}   重新编辑已有文件（原内容预加载）`);
  console.log(`  ${chalk.cyan("/ide remove")}    删除文件`);
  console.log(`  ${chalk.cyan("/ide help")}      显示本帮助`);
  console.log();
  console.log(chalk.gray("  支持后缀：.html .css .js .json .md .txt"));
  console.log(chalk.gray("  ⚡ 标记表示可在浏览器直接预览（.html .htm .svg）"));
  console.log(chalk.gray("  文件存储：" + FILES_DIR));
  console.log();
}

async function cmdNew(rl) {
  const ask = (p) => new Promise((r) => rl.question(p, r));

  // 先问文件名（含后缀）
  let filename = (await ask(chalk.cyan("  文件名（含后缀，如 index.html）: "))).trim();
  if (!filename) {
    console.log(chalk.gray("  已取消。\n")); return;
  }

  // 安全化文件名
  filename = filename.replace(/[\\/:*?"<>|]/g, "_");

  // 没写后缀时默认 .html
  if (!extname(filename)) filename += ".html";

  const ext = extname(filename).toLowerCase();
  if (!ALLOWED_EXTS.includes(ext)) {
    console.log(chalk.red(`  不支持的后缀 ${ext}，允许：${ALLOWED_EXTS.join(" ")}\n`));
    return;
  }

  ensureDir();
  const fp = join(FILES_DIR, filename);
  if (existsSync(fp)) {
    const ans = await ask(chalk.yellow(`  文件 "${filename}" 已存在，覆盖？[y/N]: `));
    if (ans.trim().toLowerCase() !== "y") {
      console.log(chalk.gray("  已取消。\n")); return;
    }
  }

  // 根据后缀提供代码骨架
  const skeleton = buildSkeleton(filename, ext);

  console.log(chalk.bold.cyan("\n  ╔══════════════════════════════════════╗"));
  console.log(chalk.bold.cyan(`  ║  编辑：${filename.padEnd(30)}║`));
  console.log(chalk.bold.cyan("  ╚══════════════════════════════════════╝\n"));

  if (skeleton) {
    console.log(chalk.gray("  已预填代码骨架，可直接编辑或 ESC 保存：\n"));
  }

  const content = await runEditor(rl, skeleton);
  if (content === null) {
    console.log(chalk.gray("  已取消，未保存。\n")); return;
  }

  writeFileSync(fp, content, "utf-8");
  const lines = content.split("\n").length;
  console.log(chalk.green(`\n  ✓ 已保存：${filename}  （${lines} 行，${content.length} 字符）`));

  if (BROWSER_EXTS.has(ext)) {
    console.log(chalk.gray(`  运行 /ide run 在浏览器中预览`));
  }
  console.log();
}

async function cmdRun(rl) {
  const filename = await pickFile(rl, "选择要在浏览器中打开的文件：");
  if (!filename) return;

  const fp  = join(FILES_DIR, filename);
  const ext = extname(filename).toLowerCase();

  if (!BROWSER_EXTS.has(ext)) {
    console.log(chalk.yellow(`\n  注意：${ext} 文件不是 HTML，浏览器可能只显示源码。`));
    const ans = await new Promise((r) => rl.question(chalk.cyan("  仍然继续？[y/N]: "), r));
    if (ans.trim().toLowerCase() !== "y") {
      console.log(chalk.gray("  已取消。\n")); return;
    }
  }

  const url = openInBrowser(fp);
  console.log(chalk.green(`\n  ✓ 已在浏览器中打开：`));
  console.log(chalk.cyan(`  ${url}\n`));
}

async function cmdReEdit(rl) {
  const filename = await pickFile(rl, "选择要重新编辑的文件：");
  if (!filename) return;

  const fp      = join(FILES_DIR, filename);
  const existing = readFileSync(fp, "utf-8");

  console.log(chalk.bold(`\n  重新编辑：${filename}`));
  console.log(chalk.gray("  " + "─".repeat(44)));

  const content = await runEditor(rl, existing);
  if (content === null) {
    console.log(chalk.gray("  已取消，原文件未修改。\n")); return;
  }
  if (!content.trim()) {
    console.log(chalk.gray("  内容为空，原文件未修改。\n")); return;
  }

  writeFileSync(fp, content, "utf-8");
  const lines = content.split("\n").length;
  console.log(chalk.green(`\n  ✓ 已更新：${filename}  （${lines} 行，${content.length} 字符）\n`));
}

async function cmdRemove(rl) {
  const filename = await pickFile(rl, "选择要删除的文件：");
  if (!filename) return;

  const confirm = await new Promise((r) =>
    rl.question(chalk.red(`  确认删除 "${filename}"？(y/N): `), r)
  );

  if (confirm.trim().toLowerCase() !== "y") {
    console.log(chalk.gray("  已取消。\n")); return;
  }

  unlinkSync(join(FILES_DIR, filename));
  console.log(chalk.red(`\n  已删除：${filename}\n`));
}

// ── 代码骨架生成 ──────────────────────────────────────────────────────────────

function buildSkeleton(filename, ext) {
  const name = basename(filename, ext);
  if (ext === ".html") return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${name}</title>
  <style>
    body { font-family: sans-serif; padding: 20px; }
  </style>
</head>
<body>

</body>
</html>`;
  if (ext === ".css") return `/* ${name}.css */\n\n* {\n  box-sizing: border-box;\n}\n`;
  if (ext === ".js")  return `// ${name}.js\n\n`;
  if (ext === ".json") return `{\n  \n}\n`;
  return "";
}

// ── 插件注册接口 ──────────────────────────────────────────────────────────────

export function register({ rl }) {
  return {
    commands: {
      "/ide": {
        desc: "代码编辑器（new / run / re-edit / remove / help）",
        run: async (_, args) => {
          const sub = (args ?? "").trim().toLowerCase();
          if (!sub || sub === "help")   return showHelp();
          if (sub === "new")            return cmdNew(rl);
          if (sub === "run")            return cmdRun(rl);
          if (sub === "re-edit")        return cmdReEdit(rl);
          if (sub === "remove")         return cmdRemove(rl);
          console.log(chalk.yellow(`\n  未知子命令：${sub}`));
          showHelp();
        },
      },
    },
  };
}
