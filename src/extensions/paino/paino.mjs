/**
 * paino.mjs — 终端钢琴
 *
 * 命令：/paino
 * 效果：用电脑键盘在终端里演奏钢琴
 * 操作：
 *   白键  a s d f g h j k l ; '  (C4 ~ F5)
 *   黑键    q w     e r t     y u  (C# D# F# G# A#)
 *   q / ESC / Ctrl+C  退出
 */

import rl_mod from "readline";
import { spawn } from "child_process";

const T = {
  write:       (...s) => process.stdout.write(s.join("")),
  clearScreen: "\x1b[2J\x1b[H",
  hideCursor:  "\x1b[?25l",
  showCursor:  "\x1b[?25h",
  altOn:       "\x1b[?1049h",
  altOff:      "\x1b[?1049l",
  move:        (row, col) => `\x1b[${row};${col}H`,
  yellow:      (s) => `\x1b[33m${s}\x1b[0m`,
  gray:        (s) => `\x1b[90m${s}\x1b[0m`,
  red:         (s) => `\x1b[31m${s}\x1b[0m`,
  reverse:     (s) => `\x1b[7m${s}\x1b[0m`,
};

function displayLen(s) {
  return s.replace(/\x1b\[[0-9;]*m/g, "").length;
}

// ── 音符映射（C4 ~ F5）────────────────────────────────────────────────────────
const NOTES = {
  // 白键
  a:   { note: "C4",  freq: 261.63, type: "white" },
  s:   { note: "D4",  freq: 293.66, type: "white" },
  d:   { note: "E4",  freq: 329.63, type: "white" },
  f:   { note: "F4",  freq: 349.23, type: "white" },
  g:   { note: "G4",  freq: 392.00, type: "white" },
  h:   { note: "A4",  freq: 440.00, type: "white" },
  j:   { note: "B4",  freq: 493.88, type: "white" },
  k:   { note: "C5",  freq: 523.25, type: "white" },
  l:   { note: "D5",  freq: 587.33, type: "white" },
  ";": { note: "E5",  freq: 659.25, type: "white" },
  "'": { note: "F5",  freq: 698.46, type: "white" },
  // 黑键
  q:   { note: "C#4", freq: 277.18, type: "black" },
  w:   { note: "D#4", freq: 311.13, type: "black" },
  e:   { note: "F#4", freq: 369.99, type: "black" },
  r:   { note: "G#4", freq: 415.30, type: "black" },
  t:   { note: "A#4", freq: 466.16, type: "black" },
  y:   { note: "C#5", freq: 554.37, type: "black" },
  u:   { note: "D#5", freq: 622.25, type: "black" },
};

// ── 发声 ─────────────────────────────────────────────────────────────────────
function playTone(freq) {
  if (!freq) return;
  const dur = 250; // ms

  // spawn 的错误是异步的（error 事件），try/catch 捕获不到。
  // 必须在 child.on('error') 里处理失败并尝试下一个候选命令。
  function trySpawn(candidates, i) {
    if (i >= candidates.length) {
      process.stdout.write("\x07"); // 最终 fallback：终端响铃
      return;
    }
    const [cmd, args] = candidates[i];
    let child;
    try {
      child = spawn(cmd, args, { stdio: "ignore", windowsHide: true });
    } catch {
      trySpawn(candidates, i + 1);
      return;
    }
    child.unref(); // 不阻塞事件循环
    child.on("error", () => trySpawn(candidates, i + 1));
  }

  if (process.platform === "win32") {
    trySpawn([
      ["powershell", ["-NoProfile", "-Command", `[console]::beep(${Math.round(freq)},${dur})`]],
    ], 0);
  } else if (process.platform === "darwin") {
    trySpawn([
      ["ffplay", ["-f", "lavfi", `sine=frequency=${freq}:duration=${dur / 1000}`, "-nodisp", "-autoexit", "-hide_banner"]],
      ["osascript", ["-e", "beep"]],
    ], 0);
  } else {
    trySpawn([
      ["ffplay", ["-f", "lavfi", `sine=frequency=${freq}:duration=${dur / 1000}`, "-nodisp", "-autoexit", "-hide_banner"]],
      ["play", ["-n", "synth", `${dur / 1000}`, "sine", `${freq}`]],
    ], 0);
  }
}

// ── 乐谱：两只老虎 ───────────────────────────────────────────────────────────
// 每个音符：[显示名, 对应按键]；'-' 表示延音/休止
const SCORE_TIGERS = {
  title: '两只老虎',
  lines: [
    // 第一乐段：两只老虎，两只老虎，跑得快，跑得快
    [
      [ ['C4','a'], ['D4','s'], ['E4','d'], ['C4','a'] ],
      [ ['C4','a'], ['D4','s'], ['E4','d'], ['C4','a'] ],
      [ ['E4','d'], ['F4','f'], ['G4','g'], ['-  ','   '] ],
      [ ['E4','d'], ['F4','f'], ['G4','g'], ['-  ','   '] ],
    ],
    // 第二乐段：一只没有耳朵，一只没有尾巴，真奇怪，真奇怪
    [
      [ ['G4','g'], ['A4','h'], ['G4','g'], ['F4','f'], ['E4','d'], ['C4','a'] ],
      [ ['G4','g'], ['A4','h'], ['G4','g'], ['F4','f'], ['E4','d'], ['C4','a'] ],
      [ ['C4','a'], ['G4','g'], ['C4','a'], ['-  ','   '] ],
      [ ['C4','a'], ['G4','g'], ['C4','a'], ['-  ','   '] ],
    ],
  ],
};

const SCORE_CELL = 3;   // 每音符占 3 显示宽度
const SCORE_BAR  = ' │ '; // 小节线（3 chars）

/** 将一行乐谱数据拼成 noteRow / keyRow 字符串 */
function buildScoreRows(line) {
  const noteRow = line.map(m => m.map(([n]) => n.padEnd(SCORE_CELL)).join('')).join(SCORE_BAR);
  const keyRow  = line.map(m => m.map(([,k]) => k.padEnd(SCORE_CELL)).join('')).join(SCORE_BAR);
  return { noteRow, keyRow };
}

// ── 动画状态 ─────────────────────────────────────────────────────────────────
class Paino {
  constructor() {
    this.cols = process.stdout.columns || 80;
    this.rows = process.stdout.rows || 24;
    this.activeKeys = new Set();
    this.done = false;
  }

  onResize() {
    this.cols = process.stdout.columns || 80;
    this.rows = process.stdout.rows || 24;
  }

  render() {
    const { rows, cols, activeKeys } = this;
    const out = [T.clearScreen, T.hideCursor];

    const white = [
      { k: "a", n: "C4" }, { k: "s", n: "D4" }, { k: "d", n: "E4" },
      { k: "f", n: "F4" }, { k: "g", n: "G4" }, { k: "h", n: "A4" },
      { k: "j", n: "B4" }, { k: "k", n: "C5" }, { k: "l", n: "D5" },
      { k: ";", n: "E5" }, { k: "'", n: "F5" },
    ];
    const black = [
      { k: "q", after: 0 }, { k: "w", after: 1 },
      { k: "e", after: 3 }, { k: "r", after: 4 }, { k: "t", after: 5 },
      { k: "y", after: 7 }, { k: "u", after: 8 },
    ];

    const keyW = 4; // 每白键占 4 显示列（含右边界）
    const totalW = 1 + white.length * keyW;
    const startCol = Math.max(1, Math.floor((cols - totalW) / 2));

    // ── 乐谱区（固定占 8 行，琴键固定从第 10 行起）────────────────────────
    const SCORE_TOP  = 2; // 乐谱标题行
    const PIANO_TOP  = 11; // 琴键起始行（乐谱 8 行 + 1 间隔）
    const startRow   = Math.max(PIANO_TOP, Math.min(PIANO_TOP, rows - 8));

    const score    = SCORE_TIGERS;
    const titleStr = `── ${score.title} ${'─'.repeat(48)}`;
    out.push(T.move(SCORE_TOP, startCol) + T.yellow(titleStr));

    let sRow = SCORE_TOP + 2;
    for (const line of score.lines) {
      const { noteRow, keyRow } = buildScoreRows(line);
      out.push(T.move(sRow,     startCol) + T.gray(noteRow));
      out.push(T.move(sRow + 1, startCol) + T.yellow(keyRow));
      sRow += 3;
    }

    // 黑键图形行
    let blackTop = " ".repeat(startCol);
    for (let i = 0; i < white.length; i++) {
      const b = black.find((x) => x.after === i);
      if (b) {
        const pos = startCol + (i + 1) * keyW - 1;
        const need = pos - displayLen(blackTop);
        if (need > 0) blackTop += " ".repeat(need);
        blackTop += activeKeys.has(b.k) ? T.reverse("██") : "██";
      }
    }

    // 黑键标签行
    let blackLabel = " ".repeat(startCol);
    for (let i = 0; i < white.length; i++) {
      const b = black.find((x) => x.after === i);
      if (b) {
        const pos = startCol + (i + 1) * keyW - 1;
        const need = pos - displayLen(blackLabel);
        if (need > 0) blackLabel += " ".repeat(need);
        const label = ` ${b.k.toUpperCase()} `;
        blackLabel += activeKeys.has(b.k) ? T.reverse(label) : label;
      }
    }

    // 白键边框与内容
    const topBorder = " ".repeat(startCol) + "┌" + "───┬".repeat(white.length - 1) + "───┐";
    const botBorder = " ".repeat(startCol) + "└" + "───┴".repeat(white.length - 1) + "───┘";

    let noteLine = " ".repeat(startCol) + "│";
    let keyLine  = " ".repeat(startCol) + "│";
    for (const w of white) {
      const active = activeKeys.has(w.k);
      const nn = ` ${w.n.padEnd(2)}`;
      const kk = ` ${w.k.toUpperCase()} `;
      noteLine += (active ? T.reverse(nn) : nn) + "│";
      keyLine  += (active ? T.reverse(kk) : kk) + "│";
    }

    out.push(T.move(startRow, 1)     + blackTop);
    out.push(T.move(startRow + 1, 1) + blackLabel);
    out.push(T.move(startRow + 2, 1) + topBorder);
    out.push(T.move(startRow + 3, 1) + noteLine);
    out.push(T.move(startRow + 4, 1) + keyLine);
    out.push(T.move(startRow + 5, 1) + botBorder);

    // 提示
    const hint = "白键: a s d f g h j k l ; '   黑键: q w e r t y u   按上方乐谱演奏  ESC/q 退出";
    const hintCol = Math.max(1, Math.floor((cols - hint.length) / 2));
    out.push(T.move(rows, hintCol) + T.gray(hint));

    T.write(...out);
  }

  async run() {
    return new Promise((resolve) => {
      this.render();
      const timer = setInterval(() => {
        if (this.done) {
          clearInterval(timer);
          resolve();
          return;
        }
        this.render();
      }, 60);

      const onKey = (str, key) => {
        if (!key && !str) return;
        const ch = (str || key.sequence || "").toLowerCase();
        if (ch === "q" || key?.name === "escape" || (key?.ctrl && key?.name === "c")) {
          this.done = true;
          process.stdin.removeListener("keypress", onKey);
          clearInterval(timer);
          resolve();
          return;
        }
        if (NOTES[ch]) {
          this.activeKeys.add(ch);
          playTone(NOTES[ch].freq);
          setTimeout(() => this.activeKeys.delete(ch), 180);
        }
      };

      process.stdin.on("keypress", onKey);
      process.stdout.on("resize", () => this.onResize());
    });
  }
}

// ── 启动 ─────────────────────────────────────────────────────────────────────
async function startPaino(rl) {
  if (!process.stdin.isTTY) {
    console.log(T.red("  /paino 需要 TTY 终端，当前环境不支持\x1b[0m\n"));
    return;
  }

  rl.pause();
  rl_mod.emitKeypressEvents(process.stdin);
  const wasRaw = !!process.stdin.isRaw;
  try {
    process.stdin.setRawMode(true);
  } catch (e) {
    console.log(T.red(`  无法进入 raw 模式：${e.message}\x1b[0m\n`));
    rl.resume();
    return;
  }
  process.stdin.resume();

  T.write(T.altOn, T.clearScreen, T.hideCursor);

  const paino = new Paino();
  await paino.run();

  T.write(T.altOff, T.showCursor);
  try {
    process.stdin.setRawMode(wasRaw);
  } catch {}
  rl.resume();
}

// ── 插件注册 ─────────────────────────────────────────────────────────────────
export function register(ctx) {
  const commands = {
    "/paino": {
      desc: "键盘模拟演奏钢琴",
      run: async (_, args) => {
        await startPaino(ctx.rl);
      },
    },
  };
  return { commands };
}
