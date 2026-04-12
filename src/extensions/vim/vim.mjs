/**
 * vim.mjs — 全屏终端代码编辑器（Vim 风格）
 *
 * 命令：
 *   /vim          — 列出文件并选择打开
 *   /vim new      — 新建文件
 *   /vim help     — 显示帮助 + 按键说明
 *
 * 模式：
 *   NORMAL  （默认）导航 + 命令输入
 *   INSERT  字符录入
 *   COMMAND 底部命令行（:w :q :wq :q!）
 *
 * 按键（NORMAL）：
 *   h j k l / 方向键  移动光标
 *   gg / G            文件头 / 尾
 *   0 / $             行首 / 行尾
 *   i a o O           进入 INSERT（光标前/后/下行/上行）
 *   x                 删除光标处字符
 *   dd                删除当前行
 *   D                 删除到行尾
 *   :                 进入 COMMAND 模式
 *
 * 按键（INSERT）：
 *   ESC    返回 NORMAL
 *   Tab    插入 2 空格
 *   Enter  换行
 *   BS     退格（支持中文字符单位退格）
 *
 * 命令（COMMAND）：
 *   :w     保存
 *   :q     退出（有未保存修改时阻止）
 *   :wq    保存并退出
 *   :q!    强制退出不保存
 *
 * ctx 依赖：rl — readline.Interface
 */

import rl_mod        from "readline";
import { spawn, exec } from "child_process";
import {
  mkdirSync, readdirSync,
  readFileSync, writeFileSync, existsSync, statSync,
} from "fs";
import { join, dirname, extname, basename } from "path";
import { fileURLToPath } from "url";

const __dirname   = dirname(fileURLToPath(import.meta.url));
const FILES_DIR   = join(__dirname, "files");
const COURSE_DIR  = join(__dirname, "course");
const RECORD_FILE = join(__dirname, "record.json");
const ALLOWED     = [".html", ".css", ".js", ".mjs", ".json", ".md", ".txt", ".svg", ".py"];

function ensureDir() { mkdirSync(FILES_DIR, { recursive: true }); }
function listFiles() {
  ensureDir();
  return readdirSync(FILES_DIR)
    .filter((f) => ALLOWED.includes(extname(f).toLowerCase()))
    .sort();
}

// ── 终端控制序列 ──────────────────────────────────────────────────────────────
const T = {
  write:        (...s) => process.stdout.write(s.join("")),
  move:         (r, c) => `\x1b[${r};${c}H`,
  clearLine:    `\x1b[2K`,
  clearScreen:  `\x1b[2J\x1b[H`,
  hideCursor:   `\x1b[?25l`,
  showCursor:   `\x1b[?25h`,
  altOn:        `\x1b[?1049h`,  // 进入备用屏幕缓冲
  altOff:       `\x1b[?1049l`,  // 恢复主屏幕缓冲
  // 颜色（直接 ANSI，不依赖 chalk，避免打包问题）
  gray:   (s) => `\x1b[90m${s}\x1b[0m`,
  yellow: (s) => `\x1b[33m${s}\x1b[0m`,
  cyan:   (s) => `\x1b[36m${s}\x1b[0m`,
  green:  (s) => `\x1b[32m${s}\x1b[0m`,
  red:    (s) => `\x1b[31m${s}\x1b[0m`,
  blue:   (s) => `\x1b[34m${s}\x1b[0m`,
  bold:   (s) => `\x1b[1m${s}\x1b[0m`,
};

// ── VimEditor 核心类 ──────────────────────────────────────────────────────────
class VimEditor {
  constructor(content, filename) {
    this.filename = filename;
    this.lines    = content.split("\n");
    if (this.lines.length === 0) this.lines = [""];

    this.cursor   = { row: 0, col: 0 };
    this.scroll   = 0;          // 第一个可见行的索引
    this.mode     = "NORMAL";
    this.cmd      = "";         // COMMAND 模式输入
    this.message  = "";
    this.modified = false;
    this.saved    = false;
    this.done     = false;
    this.lastSeq  = "";         // 用于检测 dd / gg 双击
  }

  // ── 尺寸 ─────────────────────────────────────────────────────────────────
  get tRows()      { return process.stdout.rows    || 24; }
  get tCols()      { return process.stdout.columns || 80; }
  get editorRows() { return this.tRows - 2; }  // 除状态栏和命令栏外的行数
  get lineNumW()   { return String(this.lines.length).length + 1; } // 行号宽度

  // ── 光标约束 ─────────────────────────────────────────────────────────────
  clamp() {
    this.cursor.row = Math.max(0, Math.min(this.cursor.row, this.lines.length - 1));
    const lineLen   = [...this.lines[this.cursor.row]].length; // Unicode 字符数
    const maxCol    = this.mode === "INSERT" ? lineLen : Math.max(0, lineLen - 1);
    this.cursor.col = Math.max(0, Math.min(this.cursor.col, maxCol));
  }

  adjustScroll() {
    if (this.cursor.row < this.scroll)
      this.scroll = this.cursor.row;
    if (this.cursor.row >= this.scroll + this.editorRows)
      this.scroll = this.cursor.row - this.editorRows + 1;
    this.scroll = Math.max(0, this.scroll);
  }

  // ── 渲染 ─────────────────────────────────────────────────────────────────
  render() {
    const { tRows, tCols, editorRows, lineNumW, scroll, cursor, mode } = this;
    const contentW = tCols - lineNumW - 1;
    const out      = [];

    out.push(T.hideCursor, T.clearScreen);

    // 内容区
    for (let i = 0; i < editorRows; i++) {
      const lineIdx  = scroll + i;
      const isCurrent = lineIdx === cursor.row;

      out.push(T.move(i + 1, 1), T.clearLine);

      if (lineIdx < this.lines.length) {
        const numStr  = String(lineIdx + 1).padStart(lineNumW);
        const numColor = isCurrent ? "\x1b[33m" : "\x1b[90m";
        // 截取显示宽度（简单按字符数，中文两列问题见注释）
        const lineText = [...this.lines[lineIdx]].slice(0, contentW).join("");
        out.push(`${numColor}${numStr}\x1b[0m \x1b[0m${lineText}`);
      } else {
        out.push(`\x1b[34m${" ".repeat(lineNumW - 1)}~\x1b[0m`);
      }
    }

    // 状态栏（倒数第 2 行）
    const modeLabelMap = { NORMAL: " NORMAL ", INSERT: " INSERT ", COMMAND: " COMMAND" };
    const modeBgMap    = { NORMAL: "\x1b[44;97m", INSERT: "\x1b[42;30m", COMMAND: "\x1b[43;30m" };
    const modeLabel = modeLabelMap[mode] ?? " NORMAL ";
    const modeBg    = modeBgMap[mode]    ?? "\x1b[44;97m";
    const mod       = this.modified ? " [+]" : "";
    const pos       = `${cursor.row + 1}:${cursor.col + 1}`;
    const fname     = ` ${this.filename}${mod} `;
    const filler    = " ".repeat(Math.max(0, tCols - modeLabel.length - fname.length - pos.length - 2));

    out.push(
      T.move(tRows - 1, 1), T.clearLine,
      `${modeBg}${modeLabel}\x1b[0m`,
      `\x1b[7m${fname}${filler} ${pos} \x1b[0m`,
    );

    // 命令/消息栏（最后一行）
    out.push(T.move(tRows, 1), T.clearLine);
    if (mode === "COMMAND") {
      out.push(`:${this.cmd}`);
    } else if (this.message) {
      out.push(`\x1b[33m${this.message}\x1b[0m`);
    } else {
      const hints = mode === "NORMAL"
        ? "\x1b[90m i=插入  :w=保存  :q=退出  :wq=保存退出  :q!=强退  /vim help=按键\x1b[0m"
        : "\x1b[90m ESC=普通模式  Tab=2空格  Enter=换行  BS=退格\x1b[0m";
      out.push(hints);
    }

    // 重定位光标
    const screenRow = cursor.row - scroll + 1;
    const screenCol = lineNumW + 1 + cursor.col + 1;
    out.push(T.move(screenRow, screenCol), T.showCursor);

    T.write(...out);
  }

  // ── NORMAL 模式 ───────────────────────────────────────────────────────────
  handleNormal(str, key) {
    const seq = key.sequence ?? str ?? "";
    const nm  = key.name ?? "";

    if (key.ctrl && nm === "c") { this.done = true; return; }

    // 移动
    if (nm === "up"    || seq === "k") this.cursor.row--;
    if (nm === "down"  || seq === "j") this.cursor.row++;
    if (nm === "left"  || seq === "h") this.cursor.col--;
    if (nm === "right" || seq === "l") this.cursor.col++;
    if (nm === "pageup")               this.cursor.row -= Math.floor(this.editorRows / 2);
    if (nm === "pagedown")             this.cursor.row += Math.floor(this.editorRows / 2);

    // gg / G / 0 / $
    if (seq === "g" && this.lastSeq === "g") { this.cursor.row = 0; this.cursor.col = 0; }
    if (seq === "G")  this.cursor.row = this.lines.length - 1;
    if (seq === "0")  this.cursor.col = 0;
    if (seq === "$")  this.cursor.col = Math.max(0, [...this.lines[this.cursor.row]].length - 1);

    // 进入 INSERT
    if (seq === "i") { this.mode = "INSERT"; }
    if (seq === "a") { this.cursor.col++; this.mode = "INSERT"; }
    if (seq === "A") { this.cursor.col = [...this.lines[this.cursor.row]].length; this.mode = "INSERT"; }
    if (seq === "o") {
      this.lines.splice(this.cursor.row + 1, 0, "");
      this.cursor.row++; this.cursor.col = 0;
      this.mode = "INSERT"; this.modified = true;
    }
    if (seq === "O") {
      this.lines.splice(this.cursor.row, 0, "");
      this.cursor.col = 0;
      this.mode = "INSERT"; this.modified = true;
    }

    // 删除字符
    if (seq === "x") {
      const chars = [...this.lines[this.cursor.row]];
      if (this.cursor.col < chars.length) {
        chars.splice(this.cursor.col, 1);
        this.lines[this.cursor.row] = chars.join("");
        this.modified = true;
      }
    }

    // dd — 删除当前行
    if (seq === "d" && this.lastSeq === "d") {
      if (this.lines.length > 1) {
        this.lines.splice(this.cursor.row, 1);
        this.cursor.row = Math.min(this.cursor.row, this.lines.length - 1);
      } else {
        this.lines[0] = "";
      }
      this.modified = true;
    }

    // D — 删除到行尾
    if (seq === "D") {
      const chars = [...this.lines[this.cursor.row]];
      this.lines[this.cursor.row] = chars.slice(0, this.cursor.col).join("");
      this.modified = true;
    }

    // 进入 COMMAND
    if (seq === ":") { this.mode = "COMMAND"; this.cmd = ""; }

    this.lastSeq = seq;
    this.clamp();
    this.adjustScroll();
  }

  // ── INSERT 模式 ───────────────────────────────────────────────────────────
  handleInsert(str, key) {
    const seq = key.sequence ?? "";
    const nm  = key.name ?? "";

    if (nm === "escape") {
      this.mode = "NORMAL";
      this.cursor.col = Math.max(0, this.cursor.col - 1);
      return;
    }
    if (key.ctrl && nm === "c") { this.mode = "NORMAL"; return; }

    // 方向键在 INSERT 下仍可用
    if (nm === "up")    { this.cursor.row--; }
    else if (nm === "down")  { this.cursor.row++; }
    else if (nm === "left")  { this.cursor.col--; }
    else if (nm === "right") { this.cursor.col++; }

    else if (nm === "return") {
      const chars  = [...this.lines[this.cursor.row]];
      const before = chars.slice(0, this.cursor.col).join("");
      const after  = chars.slice(this.cursor.col).join("");
      this.lines[this.cursor.row] = before;
      this.lines.splice(this.cursor.row + 1, 0, after);
      this.cursor.row++; this.cursor.col = 0;
      this.modified = true;

    } else if (nm === "backspace" || seq === "\x7f") {
      if (this.cursor.col > 0) {
        const chars = [...this.lines[this.cursor.row]];
        chars.splice(this.cursor.col - 1, 1);
        this.lines[this.cursor.row] = chars.join("");
        this.cursor.col--;
        this.modified = true;
      } else if (this.cursor.row > 0) {
        const prev = [...this.lines[this.cursor.row - 1]];
        const cur  = [...this.lines[this.cursor.row]];
        this.cursor.col = prev.length;
        this.lines[this.cursor.row - 1] = prev.concat(cur).join("");
        this.lines.splice(this.cursor.row, 1);
        this.cursor.row--;
        this.modified = true;
      }

    } else if (nm === "tab") {
      const chars  = [...this.lines[this.cursor.row]];
      chars.splice(this.cursor.col, 0, " ", " ");
      this.lines[this.cursor.row] = chars.join("");
      this.cursor.col += 2;
      this.modified = true;

    } else if (str && !key.ctrl && !key.meta) {
      // 普通字符（含中文 IME 输出）
      const inputChars = [...str].filter((c) => c.charCodeAt(0) >= 32);
      if (inputChars.length > 0) {
        const chars = [...this.lines[this.cursor.row]];
        chars.splice(this.cursor.col, 0, ...inputChars);
        this.lines[this.cursor.row] = chars.join("");
        this.cursor.col += inputChars.length;
        this.modified = true;
      }
    }

    this.clamp();
    this.adjustScroll();
  }

  // ── COMMAND 模式 ──────────────────────────────────────────────────────────
  handleCommand(str, key) {
    const seq = key.sequence ?? "";
    const nm  = key.name ?? "";

    if (nm === "escape") { this.mode = "NORMAL"; this.cmd = ""; return; }
    if (nm === "backspace" || seq === "\x7f") { this.cmd = this.cmd.slice(0, -1); return; }
    if (nm === "return") {
      this.execCmd(this.cmd.trim());
      if (!this.done && this.mode === "COMMAND") this.mode = "NORMAL";
      this.cmd = "";
      return;
    }
    if (str && str.charCodeAt(0) >= 32) this.cmd += str;
  }

  execCmd(cmd) {
    if (cmd === "w" || cmd === "w!") {
      this.save();
      this.message = `已保存：${this.filename}`;
    } else if (cmd === "q") {
      if (this.modified) {
        this.message = "有未保存修改！:q! 强退  :wq 保存退出";
        this.mode = "NORMAL";
      } else {
        this.done = true;
      }
    } else if (cmd === "q!") {
      this.done = true;
    } else if (cmd === "wq" || cmd === "x") {
      this.save();
      this.done = true;
    } else {
      this.message = `未知命令：${cmd}`;
      this.mode = "NORMAL";
    }
  }

  save() {
    ensureDir();
    writeFileSync(join(FILES_DIR, this.filename), this.lines.join("\n"), "utf-8");
    this.modified = false;
    this.saved    = true;
  }

  // ── 主事件循环 ────────────────────────────────────────────────────────────
  run() {
    return new Promise((resolve) => {
      this.render();

      const onKey = (str, key) => {
        if (!key) return;
        this.message = ""; // 新按键清除消息

        if      (this.mode === "NORMAL")  this.handleNormal(str, key);
        else if (this.mode === "INSERT")  this.handleInsert(str, key);
        else if (this.mode === "COMMAND") this.handleCommand(str, key);

        if (this.done) {
          process.stdin.removeListener("keypress", onKey);
          resolve({ saved: this.saved, filename: this.filename });
          return;
        }
        this.render();
      };

      process.stdin.on("keypress", onKey);
    });
  }
}

// ── 编辑器启动器 ──────────────────────────────────────────────────────────────
async function openEditor(rl, filename, content = "") {
  if (!process.stdin.isTTY) {
    console.log("\x1b[31m  /vim 需要 TTY 终端，当前环境不支持\x1b[0m\n");
    return;
  }

  // 暂停 readline，接管 stdin
  rl.pause();
  rl_mod.emitKeypressEvents(process.stdin);
  const wasRaw = !!process.stdin.isRaw;
  try { process.stdin.setRawMode(true); } catch (e) {
    console.log(`\x1b[31m  无法进入 raw 模式：${e.message}\x1b[0m\n`);
    rl.resume(); return;
  }
  process.stdin.resume();

  // 进入备用屏幕缓冲
  T.write(T.altOn, T.clearScreen);

  const editor = new VimEditor(content, filename);
  const result = await editor.run();

  // 恢复终端
  T.write(T.altOff);
  try { process.stdin.setRawMode(wasRaw); } catch {}
  rl.resume();

  if (result.saved) {
    console.log(`\x1b[32m\n  ✓ 已保存：${filename}\x1b[0m\n`);
  } else {
    console.log(`\x1b[90m\n  未保存退出。\x1b[0m\n`);
  }
}

// ── 子命令 ────────────────────────────────────────────────────────────────────
function showHelp() {
  const row = (key, desc) =>
    `  ${T.yellow(key.padEnd(18))} ${desc}`;

  console.log(T.bold("\n  ⌨️  VIM — 全屏终端代码编辑器"));
  console.log(T.gray("  " + "─".repeat(52)));
  console.log(row("/vim",          "选择文件打开编辑"));
  console.log(row("/vim new",      "新建文件"));
  console.log(row("/vim re-edit",  "选择已有文件重新编辑"));
  console.log(row("/vim run",      "运行文件（HTML→浏览器 / .py→Python）"));
  console.log(row("/vim course",   "课程阅读器（选课程→逐节学习）"));
  console.log(row("/vim help",     "显示本帮助"));

  console.log(T.bold("\n  NORMAL 模式"));
  console.log(T.gray("  " + "─".repeat(52)));
  console.log(row("h j k l / ↑↓←→", "移动光标"));
  console.log(row("gg / G",           "跳到文件头 / 尾"));
  console.log(row("0 / $",            "跳到行首 / 行尾"));
  console.log(row("PageUp / PageDown","半屏翻页"));
  console.log(row("i",                "在光标前进入 INSERT"));
  console.log(row("a",                "在光标后进入 INSERT"));
  console.log(row("A",                "在行尾进入 INSERT"));
  console.log(row("o / O",            "在下/上方新建行并进入 INSERT"));
  console.log(row("x",                "删除光标处字符"));
  console.log(row("dd",               "删除当前行（连按两次 d）"));
  console.log(row("D",                "删除到行尾"));
  console.log(row(":",                "进入 COMMAND 模式"));

  console.log(T.bold("\n  INSERT 模式"));
  console.log(T.gray("  " + "─".repeat(52)));
  console.log(row("ESC",             "返回 NORMAL 模式"));
  console.log(row("Tab",             "插入 2 个空格"));
  console.log(row("Enter",           "换行"));
  console.log(row("Backspace",       "退格（支持中文字符单位）"));

  console.log(T.bold("\n  COMMAND 模式（输入 : 后）"));
  console.log(T.gray("  " + "─".repeat(52)));
  console.log(row(":w",    "保存文件"));
  console.log(row(":q",    "退出（有未保存修改时阻止）"));
  console.log(row(":wq",   "保存并退出"));
  console.log(row(":q!",   "强制退出不保存"));

  console.log(T.gray("\n  注：中文输入建议使用 INSERT 模式，光标位置以字符数计\n"));
}

async function cmdOpen(rl) {
  const files = listFiles();
  if (files.length === 0) {
    console.log(T.gray("\n  暂无文件，使用 /vim new 新建。\n"));
    return;
  }

  console.log(T.bold("\n  选择要编辑的文件："));
  console.log(T.gray("  " + "─".repeat(56)));
  files.forEach((f, i) => {
    const st    = statSync(join(FILES_DIR, f));
    const size  = st.size < 1024 ? st.size + " B" : (st.size / 1024).toFixed(1) + " KB";
    const mtime = st.mtime.toISOString().slice(0, 16).replace("T", " ");
    console.log(
      `  ${T.cyan(String(i + 1).padStart(2))}. ` +
      `${f.padEnd(28)}` +
      T.gray(`${size.padStart(8)}  ${mtime}`)
    );
  });
  console.log(T.gray("   0. 取消"));

  const ans = await new Promise((r) => rl.question(T.cyan("\n  选择编号: "), r));
  const n   = parseInt(ans.trim(), 10);
  if (!n || n < 1 || n > files.length) {
    console.log(T.gray("  已取消。\n")); return;
  }

  const fname   = files[n - 1];
  const content = readFileSync(join(FILES_DIR, fname), "utf-8");
  await openEditor(rl, fname, content);
}

async function cmdNew(rl) {
  let fname = (await new Promise((r) =>
    rl.question(T.cyan("  文件名（如 index.html）: "), r)
  )).trim();

  if (!fname) { console.log(T.gray("  已取消。\n")); return; }
  fname = fname.replace(/[\\/:*?"<>|]/g, "_");
  if (!extname(fname)) fname += ".html";

  ensureDir();
  const fp  = join(FILES_DIR, fname);
  const ext = extname(fname).toLowerCase();
  let content = "";

  if (existsSync(fp)) {
    const ans = await new Promise((r) =>
      rl.question(`\x1b[33m  "${fname}" 已存在，打开现有文件编辑？[Y/n]: \x1b[0m`, r)
    );
    if (ans.trim().toLowerCase() === "n") {
      console.log(T.gray("  已取消。\n")); return;
    }
    content = readFileSync(fp, "utf-8");
  } else {
    // 代码骨架
    const name = basename(fname, ext);
    if (ext === ".html") {
      content =
`<!DOCTYPE html>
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
    } else if (ext === ".css") {
      content = `/* ${fname} */\n\n* {\n  box-sizing: border-box;\n}\n`;
    } else if (ext === ".js" || ext === ".mjs") {
      content = `// ${fname}\n\n`;
    } else if (ext === ".json") {
      content = `{\n  \n}\n`;
    } else if (ext === ".py") {
      content = `# ${fname}\n\n\ndef main():\n    pass\n\n\nif __name__ == "__main__":\n    main()\n`;
    }
  }

  await openEditor(rl, fname, content);
}

// ── /vim run ──────────────────────────────────────────────────────────────────

// 检测系统中可用的 Python 命令
async function detectPython() {
  for (const cmd of ["python", "python3", "py"]) {
    const ok = await new Promise((r) => {
      exec(`${cmd} --version`, (err) => r(!err));
    });
    if (ok) return cmd;
  }
  return null;
}

// 在浏览器中打开 HTML 文件
function openBrowser(filePath) {
  const url = "file:///" + filePath.replace(/\\/g, "/");
  const cmd =
    process.platform === "win32"  ? `start "" "${url}"` :
    process.platform === "darwin" ? `open "${url}"` :
                                    `xdg-open "${url}"`;
  exec(cmd, (err) => {
    if (err) console.log(T.red(`  无法打开浏览器：${err.message}`));
  });
  return url;
}

// 在终端内运行 Python 脚本，实时输出
function runPython(pythonCmd, filePath) {
  return new Promise((resolve) => {
    console.log(T.gray(`\n  ─── 运行输出 ─────────────────────────────────────`));

    const child = spawn(pythonCmd, [filePath], {
      stdio: ["inherit", "pipe", "pipe"],
      env:   process.env,
    });

    child.stdout.on("data", (d) => process.stdout.write(d));
    child.stderr.on("data", (d) => process.stdout.write(T.red(d.toString())));

    child.on("close", (code) => {
      console.log(T.gray(`  ─── 结束（退出码 ${code}）──────────────────────────\n`));
      resolve(code);
    });

    child.on("error", (err) => {
      console.log(T.red(`  启动失败：${err.message}\n`));
      resolve(1);
    });
  });
}

async function cmdRun(rl) {
  const files = listFiles();
  if (files.length === 0) {
    console.log(T.gray("\n  暂无文件，使用 /vim new 新建。\n"));
    return;
  }

  // 运行时只显示可运行的文件（html + python）
  const RUNNABLE = new Set([".html", ".htm", ".svg", ".py"]);
  const runnable = files.filter((f) => RUNNABLE.has(extname(f).toLowerCase()));

  if (runnable.length === 0) {
    console.log(T.yellow("\n  暂无可运行的文件（支持 .html / .py）\n"));
    return;
  }

  const typeTag = (f) => {
    const ext = extname(f).toLowerCase();
    if ([".html", ".htm", ".svg"].includes(ext)) return T.cyan("🌐 浏览器");
    if (ext === ".py")                           return T.green("🐍 Python");
    return T.gray("  —  ");
  };

  console.log(T.bold("\n  选择要运行的文件："));
  console.log(T.gray("  " + "─".repeat(58)));
  runnable.forEach((f, i) => {
    const st    = statSync(join(FILES_DIR, f));
    const mtime = st.mtime.toISOString().slice(0, 16).replace("T", " ");
    console.log(
      `  ${T.cyan(String(i + 1).padStart(2))}. ${typeTag(f)}  ` +
      `${f.padEnd(26)}` +
      T.gray(mtime)
    );
  });
  console.log(T.gray("   0. 取消"));

  const ans = await new Promise((r) => rl.question(T.cyan("\n  选择编号: "), r));
  const n   = parseInt(ans.trim(), 10);
  if (!n || n < 1 || n > runnable.length) {
    console.log(T.gray("  已取消。\n")); return;
  }

  const fname = runnable[n - 1];
  const fp    = join(FILES_DIR, fname);
  const ext   = extname(fname).toLowerCase();

  // ── HTML：浏览器打开 ────────────────────────────────────────────────────
  if ([".html", ".htm", ".svg"].includes(ext)) {
    const url = openBrowser(fp);
    console.log(T.green(`\n  ✓ 已在浏览器中打开：`));
    console.log(T.cyan(`  ${url}\n`));
    return;
  }

  // ── Python：终端内运行 ──────────────────────────────────────────────────
  if (ext === ".py") {
    console.log(T.gray("  正在检测 Python 环境..."));
    const pythonCmd = await detectPython();

    if (!pythonCmd) {
      console.log(T.red("  未找到 Python，请先安装 Python 并确保在 PATH 中。\n"));
      return;
    }

    console.log(T.green(`  使用：${pythonCmd}`) + T.gray(`  文件：${fname}`));
    await runPython(pythonCmd, fp);
    return;
  }
}

// ── /vim course ───────────────────────────────────────────────────────────────
//
// record.json 结构（与磁盘文件保持一致）：
// {
//   "version": "1.0.0",
//   "currentBook": "python-basics",      // 书名（无 .json）
//   "currentChapter": 2,                 // 数字
//   "currentSection": 1,                 // 数字
//   "lastStudied": "<ISO>",
//   "books": [
//     { "name": "python-basics",
//       "chapters": [
//         { "name": "chapter-1",
//           "sections": [
//             { "name": "section-1", "lastStudied": "<ISO>", "note": "..." }
//           ]
//         }
//       ]
//     }
//   ]
// }

const EMPTY_REC = () => ({
  version: "1.0.0",
  currentBook: null,
  currentChapter: 1,
  currentSection: 1,
  lastStudied: null,
  books: [],
});

function loadRecord() {
  if (!existsSync(RECORD_FILE)) return EMPTY_REC();
  try { return JSON.parse(readFileSync(RECORD_FILE, "utf-8")); }
  catch { return EMPTY_REC(); }
}

function saveRecord(rec) {
  writeFileSync(RECORD_FILE, JSON.stringify(rec, null, 2), "utf-8");
}

// 书名：去掉 .json 后缀
function toBookName(fname) { return fname.replace(/\.json$/i, ""); }

// 从 books 数组中找到（或创建）指定书的记录
function getBookEntry(rec, name) {
  let b = rec.books.find((b) => b.name === name);
  if (!b) { b = { name, chapters: [] }; rec.books.push(b); }
  return b;
}

// 从 book.chapters 中找到（或创建）指定章
function getChapterEntry(book, chNum) {
  const key = `chapter-${chNum}`;
  let c = book.chapters.find((c) => c.name === key);
  if (!c) { c = { name: key, sections: [] }; book.chapters.push(c); }
  return c;
}

// 从 chapter.sections 中找到（或创建）指定节
function getSectionEntry(chapter, secNum) {
  const key = `section-${secNum}`;
  let s = chapter.sections.find((s) => s.name === key);
  if (!s) { s = { name: key, lastStudied: null }; chapter.sections.push(s); }
  return s;
}

// 判断某节是否已学习
function isStudied(rec, bookName, chNum, secNum) {
  const b = rec.books.find((b) => b.name === bookName);
  if (!b) return false;
  const c = b.chapters.find((c) => c.name === `chapter-${chNum}`);
  if (!c) return false;
  return c.sections.some((s) => s.name === `section-${secNum}` && s.lastStudied);
}

// 获取某节的笔记
function getNote(rec, bookName, chNum, secNum) {
  const b = rec.books.find((b) => b.name === bookName);
  if (!b) return "";
  const c = b.chapters.find((c) => c.name === `chapter-${chNum}`);
  if (!c) return "";
  const s = c.sections.find((s) => s.name === `section-${secNum}`);
  return s?.note ?? "";
}

// 将课程展平为顺序节列表
function flatSections(course) {
  const list = [];
  for (const ch of (course.chapters ?? [])) {
    for (const sec of (ch.sections ?? [])) {
      list.push({
        chapter:      ch.chapter,
        chapterTitle: ch.title,
        section:      sec.section,
        title:        sec.title,
        content:      sec.content   ?? "",
        keypoints:    sec.keypoints ?? [],
        exercises:    sec.exercises ?? [],
      });
    }
  }
  return list;
}

// 渲染一节内容
function renderSection(item, label, dim = false) {
  const cols = process.stdout.columns || 80;

  if (dim) {
    console.log(T.gray(`\n  ${label}：第${item.chapter}章 ${item.chapterTitle} › 第${item.section}节 ${item.title}`));
    const preview = item.content.replace(/\n/g, " ").slice(0, 100);
    console.log(T.gray(`    ${preview}${item.content.length > 100 ? " ..." : ""}`));
    return;
  }

  console.log(T.bold(`\n  ● 第${item.chapter}章  ${item.chapterTitle}`));
  console.log(T.bold(T.yellow(`    第${item.section}节  ${item.title}`)));
  console.log(T.gray("  " + "─".repeat(Math.min(cols - 4, 54))));

  // 内容按换行符分行输出
  for (const line of item.content.split("\n")) {
    console.log(`  ${line}`);
  }

  if (item.keypoints.length) {
    console.log(T.bold("\n  重点"));
    item.keypoints.forEach((k) => console.log(`    ${T.yellow("·")} ${k}`));
  }
  if (item.exercises.length) {
    console.log(T.bold("\n  练习"));
    item.exercises.forEach((e, i) => console.log(`    ${T.cyan(i + 1 + ".")} ${e}`));
  }
}

// 课程阅读器主循环
async function runCourseReader(rl, fname, course) {
  const ask     = (p) => new Promise((r) => rl.question(p, r));
  const flat    = flatSections(course);
  const bname   = toBookName(fname);

  if (flat.length === 0) {
    console.log(T.red("  课程内容为空。\n")); return;
  }

  // 加载记录，确定当前位置
  const rec = loadRecord();

  // 如果切换了书，重置当前节为第一节
  if (rec.currentBook !== bname) {
    rec.currentBook    = bname;
    rec.currentChapter = flat[0].chapter;
    rec.currentSection = flat[0].section;
    saveRecord(rec);
  }

  while (true) {
    const curCh  = rec.currentChapter;
    const curSec = rec.currentSection;
    const idx    = flat.findIndex((s) => s.chapter === curCh && s.section === curSec);
    const safeIdx = idx < 0 ? 0 : idx;
    const cur    = flat[safeIdx];
    const prev   = safeIdx > 0               ? flat[safeIdx - 1] : null;
    const next   = safeIdx < flat.length - 1 ? flat[safeIdx + 1] : null;

    const cols = process.stdout.columns || 80;
    console.log();
    console.log(
      T.bold(T.cyan(`  📖 ${course.booktitle}`)) +
      T.gray(`  （${safeIdx + 1}/${flat.length} 节）`)
    );
    console.log(T.gray("  " + "═".repeat(Math.min(cols - 4, 56))));

    // 上一节（灰色预览）
    if (prev) renderSection(prev, "▲ 上一节", true);

    // 当前节（完整）
    renderSection(cur, "", false);

    // 学习笔记
    const note = getNote(rec, bname, cur.chapter, cur.section);
    const studied = isStudied(rec, bname, cur.chapter, cur.section);
    if (studied || note) {
      console.log(T.bold("\n  学习记录"));
      if (studied) {
        const b = getBookEntry(rec, bname);
        const c = getChapterEntry(b, cur.chapter);
        const s = getSectionEntry(c, cur.section);
        const dt = s.lastStudied ? s.lastStudied.slice(0, 10) : "";
        console.log(`    ${T.green("✓ 已学习")}  ${T.gray(dt)}`);
      }
      if (note) console.log(`    ${T.yellow("✎")} ${note}`);
    }

    // 下一节（灰色预览）
    if (next) renderSection(next, "▼ 下一节", true);
    else      console.log(T.green("\n  🎉 已是最后一节"));

    // 导航菜单
    console.log(T.gray("\n  " + "─".repeat(Math.min(cols - 4, 54))));
    const opts = [];
    if (prev) opts.push(`${T.cyan("p")} 上一节`);
    if (next) opts.push(`${T.cyan("n")} 下一节`);
    opts.push(`${T.cyan("note")} 记笔记`);
    opts.push(`${T.cyan("jump")} 跳转`);
    opts.push(`${T.cyan("q")} 退出`);
    opts.push(`${T.cyan("/99")} 返回主菜单`);
    console.log("  " + opts.join("   "));

    const input = (await ask(T.cyan("\n  > "))).trim().toLowerCase();

    if (input === "q" || input === "/99") {
      console.log(T.gray("\n  已退出课程阅读器。\n")); break;

    } else if (input === "p" && prev) {
      rec.currentChapter = prev.chapter;
      rec.currentSection = prev.section;
      rec.lastStudied    = new Date().toISOString();
      saveRecord(rec);

    } else if (input === "n" && next) {
      // 标记当前节为已学习
      const b = getBookEntry(rec, bname);
      const c = getChapterEntry(b, cur.chapter);
      const s = getSectionEntry(c, cur.section);
      if (!s.lastStudied) s.lastStudied = new Date().toISOString();

      rec.currentChapter = next.chapter;
      rec.currentSection = next.section;
      rec.lastStudied    = new Date().toISOString();
      saveRecord(rec);

    } else if (input === "note") {
      const newNote = (await ask(T.cyan("  记录笔记（Enter 确认）: "))).trim();
      if (newNote) {
        const b = getBookEntry(rec, bname);
        const c = getChapterEntry(b, cur.chapter);
        const s = getSectionEntry(c, cur.section);
        s.note        = newNote;
        s.lastStudied = s.lastStudied ?? new Date().toISOString();
        saveRecord(rec);
        console.log(T.green("  ✓ 笔记已保存。"));
      }

    } else if (input === "jump") {
      console.log(T.bold("\n  选择跳转目标："));
      flat.forEach((s, i) => {
        const done = isStudied(rec, bname, s.chapter, s.section);
        const mark = (s.chapter === curCh && s.section === curSec)
          ? T.yellow("●") : done ? T.green("✓") : T.gray("○");
        console.log(
          `  ${mark} ${T.cyan(String(i + 1).padStart(3))}. ` +
          `第${s.chapter}章›第${s.section}节  ${s.title}`
        );
      });
      const j = parseInt((await ask(T.cyan("  跳转到编号: "))).trim(), 10);
      if (j >= 1 && j <= flat.length) {
        rec.currentChapter = flat[j - 1].chapter;
        rec.currentSection = flat[j - 1].section;
        rec.lastStudied    = new Date().toISOString();
        saveRecord(rec);
      } else {
        console.log(T.gray("  无效编号，已取消。"));
      }
    }
  }
}

async function cmdCourse(rl) {
  mkdirSync(COURSE_DIR, { recursive: true });

  const files = readdirSync(COURSE_DIR).filter((f) => f.endsWith(".json")).sort();
  if (files.length === 0) {
    console.log(T.gray(`\n  course/ 目录为空，请添加课程 JSON 文件。`));
    console.log(T.gray(`  目录：${COURSE_DIR}\n`));
    return;
  }

  const rec = loadRecord();
  console.log(T.bold("\n  📚 可用课程："));
  console.log(T.gray("  " + "─".repeat(56)));

  files.forEach((f, i) => {
    const bname = toBookName(f);
    let course;
    try { course = JSON.parse(readFileSync(join(COURSE_DIR, f), "utf-8")); } catch {}

    const title = course?.booktitle ?? bname;
    const flat  = course ? flatSections(course) : [];
    const total = flat.length;

    // 已学节数：统计 books 数组中此书有 lastStudied 的 section 数量
    const bookEntry = rec.books.find((b) => b.name === bname);
    const doneCount = bookEntry
      ? bookEntry.chapters.reduce(
          (sum, ch) => sum + ch.sections.filter((s) => s.lastStudied).length, 0
        )
      : 0;

    // 当前进度
    const isCurrent = rec.currentBook === bname;
    const progress  = isCurrent
      ? T.yellow(` ▶ 第${rec.currentChapter}章第${rec.currentSection}节`) +
        T.gray(`  ${doneCount}/${total}节已学`)
      : doneCount > 0
        ? T.gray(` · ${doneCount}/${total}节已学`)
        : T.gray(" · 未开始");

    console.log(`  ${T.cyan(String(i + 1).padStart(2))}. ${T.bold(title)}${progress}`);
  });
  console.log(T.gray("   0. 取消"));

  const ans = await new Promise((r) => rl.question(T.cyan("\n  选择课程: "), r));
  const n   = parseInt(ans.trim(), 10);
  if (!n || n < 1 || n > files.length) {
    console.log(T.gray("  已取消。\n")); return;
  }

  const fname = files[n - 1];
  let course;
  try { course = JSON.parse(readFileSync(join(COURSE_DIR, fname), "utf-8")); }
  catch (e) { console.log(T.red(`  课程文件解析失败：${e.message}\n`)); return; }

  await runCourseReader(rl, fname, course);
}

// ── 插件注册 ──────────────────────────────────────────────────────────────────
export function register({ rl }) {
  return {
    commands: {
      "/vim": {
        desc: "全屏 Vim 编辑器（new / help，或直接选文件）",
        run: async (_, args) => {
          const sub = (args ?? "").trim().toLowerCase();
          if (!sub)              return cmdOpen(rl);
          if (sub === "new")     return cmdNew(rl);
          if (sub === "run")     return cmdRun(rl);
          if (sub === "re-edit") return cmdOpen(rl);
          if (sub === "course")  return cmdCourse(rl);
          if (sub === "help")    return showHelp();
          console.log(T.yellow(`\n  未知子命令：${sub}`));
          showHelp();
        },
      },
    },
  };
}
