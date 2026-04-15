/**
 * sl.mjs — Steam Locomotive
 *
 * 命令：/sl
 * 效果：一列蒸汽火车从右向左横穿终端
 * 操作：↑ 上升  ↓ 下降  空格 鸣笛  q/ESC 退出
 */

import rl_mod from "readline";
import { spawn } from "child_process";
import { existsSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const WHISTLE_PATH = join(__dirname, "whistle.wav");

// ── 汽笛声生成与播放 ─────────────────────────────────────────────────────────
function generateWhistleWav(path) {
  const sampleRate = 22050;
  const duration = 1.2;
  const numSamples = Math.floor(sampleRate * duration);
  const dataSize = numSamples * 2;

  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(dataSize, 40);

  const data = Buffer.alloc(dataSize);
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    // 频率滑动：500→700→900→700→500，模拟汽笛
    let freq;
    if (t < 0.2) freq = 500 + (t / 0.2) * 200;
    else if (t < 0.6) freq = 700 + ((t - 0.2) / 0.4) * 200;
    else if (t < 0.8) freq = 900 - ((t - 0.6) / 0.2) * 200;
    else freq = 700 - ((t - 0.8) / 0.4) * 200;

    // 淡入淡出包络
    let env = 1;
    if (t < 0.1) env = t / 0.1;
    else if (t > duration - 0.2) env = (duration - t) / 0.2;

    const val = Math.sin(2 * Math.PI * freq * t) * 0.4 * env;
    data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(val * 32767))), i * 2);
  }

  writeFileSync(path, Buffer.concat([header, data]));
}

function ensureWhistle() {
  if (existsSync(WHISTLE_PATH)) return;
  try {
    generateWhistleWav(WHISTLE_PATH);
  } catch {
    /* 静默忽略，不影响动画 */
  }
}

function playWhistle() {
  if (!existsSync(WHISTLE_PATH)) return;

  // spawn 错误是异步的（error 事件），且命令内部失败只体现为非零退出码。
  // 必须同时监听 error 和 close 才能正确回落到下一个候选命令。
  function tryPlay(candidates, idx) {
    if (idx >= candidates.length) return;
    const [cmd, args] = candidates[idx];
    let advanced = false;
    const next = () => { if (!advanced) { advanced = true; tryPlay(candidates, idx + 1); } };
    let cp;
    try {
      cp = spawn(cmd, args, { stdio: "ignore", windowsHide: true });
    } catch {
      next();
      return;
    }
    cp.unref(); // 不阻塞事件循环退出
    cp.on("error", next);
    cp.on("close", (code) => { if (code !== 0) next(); });
  }

  if (process.platform === "win32") {
    // 单引号路径：在 PowerShell 中不需要转义反斜杠，比 \" 更可靠
    tryPlay([
      ["powershell.exe", ["-NoProfile", "-Command", `(New-Object System.Media.SoundPlayer '${WHISTLE_PATH}').PlaySync()`]],
      ["pwsh.exe",       ["-NoProfile", "-Command", `Add-Type -AssemblyName System.Windows.Forms; (New-Object System.Media.SoundPlayer '${WHISTLE_PATH}').PlaySync()`]],
      ["cmd.exe",        ["/c", "start", "", WHISTLE_PATH]],
    ], 0);
  } else if (process.platform === "darwin") {
    tryPlay([["afplay", [WHISTLE_PATH]]], 0);
  } else {
    tryPlay([
      ["paplay",  [WHISTLE_PATH]],
      ["aplay",   [WHISTLE_PATH]],
      ["ffplay",  ["-nodisp", "-autoexit", WHISTLE_PATH]],
    ], 0);
  }
}

// ── 终端控制序列 ──────────────────────────────────────────────────────────────
const T = {
  write:       (...s) => process.stdout.write(s.join("")),
  move:        (r, c) => `\x1b[${r};${c}H`,
  clearLine:   `\x1b[2K`,
  clearScreen: `\x1b[2J\x1b[H`,
  hideCursor:  `\x1b[?25l`,
  showCursor:  `\x1b[?25h`,
  altOn:       `\x1b[?1049h`,
  altOff:      `\x1b[?1049l`,
  // 颜色
  gray:   (s) => `\x1b[90m${s}\x1b[0m`,
  yellow: (s) => `\x1b[33m${s}\x1b[0m`,
  red:    (s) => `\x1b[31m${s}\x1b[0m`,
  white:  (s) => `\x1b[97m${s}\x1b[0m`,
  cyan:   (s) => `\x1b[36m${s}\x1b[0m`,
};

// ── 火车画面（4 帧车轮动画）──────────────────────────────────────────────────
// 车头 12 行（不含轨道）
const ENGINE = [
  ``,
  ``,
  `      ====        ________`,
  `  _D _|  |_______/        \\__I_I_____===__`,
  `   | (_)---  |   H\\________/ |   |        =`,
  `   /     |  |   H  |  |     |   |         ||`,
  `  |      |  |   H  |__--------------------| [___]`,
  `  | ________|___H__/__|_____/[][]\\~_______|     |`,
  `  |/ |   |-----------I_____I [][] []  D   |======`,
];

// 煤水车 / 车厢 12 行（与车头对齐）
const CAR = [
  ``,
  ``,
  `   _______________`,
  `  |                \\_____A`,
  `  =|                        |`,
  `  -|                        |`,
  `  _|________________________|_`,
];

// 车轮帧（4 帧）— 每帧 3 行
const WHEELS = [
  [ // frame 0
    `__/ =| o |=-O=====O=====O=====O \\ ____Y___________|__|_`,
    ` |/-=|___|=    ||    ||    ||    |_____/~\\___/          `,
    `  \\_/      \\__/  \\__/  \\__/  \\__/      \\_/           `,
  ],
  [ // frame 1
    `__/ =| o |=-+--+--+--+--+--+--+- \\ ____Y___________|__|_`,
    ` |/-=|___|=    ||    ||    ||    |_____/~\\___/          `,
    `  \\_/      \\__/  \\__/  \\__/  \\__/      \\_/           `,
  ],
  [ // frame 2
    `__/ =| o |=--O-----O-----O-----O- \\ ____Y___________|__|_`,
    ` |/-=|___|=    ||    ||    ||    |_____/~\\___/          `,
    `  \\_/      \\__/  \\__/  \\__/  \\__/      \\_/           `,
  ],
  [ // frame 3
    `__/ =| o |=-+--+--+--+--+--+--+-- \\ ____Y___________|__|_`,
    ` |/-=|___|=    ||    ||    ||    |_____/~\\___/          `,
    `  \\_/      \\__/  \\__/  \\__/  \\__/      \\_/           `,
  ],
];

// 车厢车轮（4 帧）— 每帧 3 行
const CAR_WHEELS = [
  [ // frame 0
    `     |_D__D__D_|  |_D__D__D_|  |_D__D__D_|  |_D__D__D_|`,
    `      \\_/   \\_/    \\_/   \\_/    \\_/   \\_/    \\_/   \\_/ `,
    `                                                        `,
  ],
  [ // frame 1
    `     |_D__D__D_|  |_D__D__D_|  |_D__D__D_|  |_D__D__D_|`,
    `      \\_/   \\_/    \\_/   \\_/    \\_/   \\_/    \\_/   \\_/ `,
    `                                                        `,
  ],
  [ // frame 2
    `     |_D__D__D_|  |_D__D__D_|  |_D__D__D_|  |_D__D__D_|`,
    `      \\_/   \\_/    \\_/   \\_/    \\_/   \\_/    \\_/   \\_/ `,
    `                                                        `,
  ],
  [ // frame 3
    `     |_D__D__D_|  |_D__D__D_|  |_D__D__D_|  |_D__D__D_|`,
    `      \\_/   \\_/    \\_/   \\_/    \\_/   \\_/    \\_/   \\_/ `,
    `                                                        `,
  ],
];

// 车厢车轮其实是想做成转动的，但上面没变化。让我给车厢车轮也加动画。
// 重新设计车厢车轮，使其有转动效果。
const CAR_WHEELS_ANIMATED = [
  [ // frame 0
    `     |_O__D__O_|  |_O__D__O_|  |_O__D__O_|  |_O__D__O_|`,
    `      \\_/   \\_/    \\_/   \\_/    \\_/   \\_/    \\_/   \\_/ `,
    `                                                        `,
  ],
  [ // frame 1
    `     |_D__O__D_|  |_D__O__D_|  |_D__O__D_|  |_D__O__D_|`,
    `      \\_/   \\_/    \\_/   \\_/    \\_/   \\_/    \\_/   \\_/ `,
    `                                                        `,
  ],
  [ // frame 2
    `     |_O__D__O_|  |_O__D__O_|  |_O__D__O_|  |_O__D__O_|`,
    `      \\_/   \\_/    \\_/   \\_/    \\_/   \\_/    \\_/   \\_/ `,
    `                                                        `,
  ],
  [ // frame 3
    `     |_D__O__D_|  |_D__O__D_|  |_D__O__D_|  |_D__O__D_|`,
    `      \\_/   \\_/    \\_/   \\_/    \\_/   \\_/    \\_/   \\_/ `,
    `                                                        `,
  ],
];

const ENGINE_WIDTH = 55;
const CAR_WIDTH = 58;
const TRAIN_HEIGHT = 12; // 0-based: 0..11

// ── 动画状态 ─────────────────────────────────────────────────────────────────
class SLAnimation {
  constructor() {
    this.cols = process.stdout.columns || 80;
    this.rows = process.stdout.rows || 24;
    this.offset = this.cols;          // 从右侧外开始
    this.frame = 0;
    this.smoke = [];                  // {x, y, life, char, dx, dy}
    this.done = false;
    this.trainWidth = ENGINE_WIDTH + CAR_WIDTH * 2; // 1 车头 + 2 车厢
    this.trainRowOffset = 0; // 垂直偏移（负数向上）
    this.whistleTimer = 0;   // 汽笛视觉反馈倒计时
  }

  onResize() {
    this.cols = process.stdout.columns || 80;
    this.rows = process.stdout.rows || 24;
  }

  addSmoke(baseRow) {
    // 烟囱大致在 offset + 15 的位置
    const stackX = this.offset + 15;
    const stackY = baseRow + 6;
    if (stackX > 0 && stackX < this.cols && stackY >= 1) {
      const chars = ['O', 'o', '( )', '(( ))', 'O'];
      const char = chars[Math.floor(Math.random() * chars.length)];
      this.smoke.push({
        x: stackX,
        y: stackY,
        life: 20 + Math.floor(Math.random() * 15),
        char,
        dx: -0.5 - Math.random() * 0.8,
        dy: -0.4 - Math.random() * 0.5,
      });
    }
  }

  updateSmoke() {
    for (const p of this.smoke) {
      p.x += p.dx;
      p.y += p.dy;
      p.life--;
    }
    this.smoke = this.smoke.filter((p) => p.life > 0);
  }

  drawLine(row, text, offset) {
    if (row < 1 || row > this.rows - 2) return "";
    const start = Math.max(0, -offset);
    const end = Math.min(text.length, this.cols - offset);
    if (end <= start) return "";
    const visible = text.slice(start, end);
    return T.move(row, offset + start + 1) + visible;
  }

  render(baseRow) {
    const { rows, cols, offset, frame } = this;
    const out = [];

    // 清屏
    out.push(T.clearScreen);

    // 计算轨道行（固定在屏幕底部，不随火车上下移动）
    const railRow = rows - 3;
    const fixedRailRow = railRow + 1;

    // 绘制轨道
    if (fixedRailRow >= 1 && fixedRailRow <= rows - 2) {
      const rail = T.gray("═".repeat(cols));
      out.push(T.move(fixedRailRow, 1) + rail);
    }

    // 绘制车厢（2 节，在车头右侧）
    for (let carIdx = 0; carIdx < 2; carIdx++) {
      const carOffset = offset + ENGINE_WIDTH + carIdx * CAR_WIDTH;
      for (let i = 0; i < CAR.length; i++) {
        const row = baseRow + i;
        out.push(this.drawLine(row, CAR[i], carOffset));
      }
      // 车厢车轮
      for (let i = 0; i < 3; i++) {
        const row = baseRow + CAR.length + i;
        out.push(this.drawLine(row, CAR_WHEELS_ANIMATED[frame][i], carOffset));
      }
    }

    // 绘制车头
    for (let i = 0; i < ENGINE.length; i++) {
      const row = baseRow + i;
      out.push(this.drawLine(row, ENGINE[i], offset));
    }
    for (let i = 0; i < 3; i++) {
      const row = baseRow + ENGINE.length + i;
      out.push(this.drawLine(row, WHEELS[frame][i], offset));
    }

    // 绘制烟雾
    for (const p of this.smoke) {
      const sx = Math.round(p.x);
      const sy = Math.round(p.y);
      if (sx >= 1 && sx <= cols && sy >= 1 && sy <= rows - 2) {
        const color = p.life > 20 ? T.white : p.life > 10 ? T.gray : T.gray;
        out.push(T.move(sy, sx) + color(p.char));
      }
    }

    // 汽笛视觉反馈
    if (this.whistleTimer > 0) {
      this.whistleTimer--;
      const whistleText = T.yellow(" ♪ CHOO CHOO! ♪ ");
      const wcol = Math.max(1, Math.floor((cols - whistleText.replace(/\x1b\[\d+m/g, "").length) / 2));
      out.push(T.move(Math.max(1, baseRow - 1), wcol) + whistleText);
    }

    // 提示文字
    const hint = "↑ 上升  ↓ 下降  空格 鸣笛  q/ESC 退出";
    const hintCol = Math.max(1, Math.floor((cols - hint.length) / 2));
    out.push(T.move(rows, hintCol) + T.gray(hint));

    T.write(...out);
  }

  async run() {
    return new Promise((resolve) => {
      const timer = setInterval(() => {
        if (this.done) {
          clearInterval(timer);
          resolve();
          return;
        }

        this.frame = (this.frame + 1) % 4;
        this.offset -= 2; // 每次左移 2 列

        const railRow = this.rows - 3;
        const baseRow = railRow - 10 + this.trainRowOffset;

        // 随机生成烟雾
        if (Math.random() > 0.3) this.addSmoke(baseRow);
        this.updateSmoke();
        this.render(baseRow);

        // 火车完全离开屏幕左侧后结束
        if (this.offset < -this.trainWidth - 10) {
          this.done = true;
          clearInterval(timer);
          resolve();
        }
      }, 60);

      const onKey = (str, key) => {
        if (!key) return;
        if (key.name === "up") {
          this.trainRowOffset = Math.max(this.trainRowOffset - 1, -Math.floor(this.rows / 2));
        } else if (key.name === "down") {
          this.trainRowOffset = Math.min(this.trainRowOffset + 1, 0);
        } else if (key.name === "space" || str === " " || str === "\x20") {
          this.whistleTimer = 15; // 约 15*60ms = 900ms 视觉反馈
          playWhistle();
        } else if (key.name === "escape" || (key.ctrl && key.name === "c") || str === "q") {
          this.done = true;
          process.stdin.removeListener("keypress", onKey);
        }
      };
      process.stdin.on("keypress", onKey);

      process.stdout.on("resize", () => this.onResize());
    });
  }
}

// ── 启动动画 ─────────────────────────────────────────────────────────────────
async function play(rl) {
  if (!process.stdin.isTTY) {
    console.log(T.red("  /sl 需要 TTY 终端，当前环境不支持\x1b[0m\n"));
    return;
  }

  // 暂停 readline，接管 stdin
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

  // 生成汽笛音频（首次运行）
  ensureWhistle();

  // 进入备用屏幕缓冲
  T.write(T.altOn, T.clearScreen, T.hideCursor);

  const anim = new SLAnimation();
  await anim.run();

  // 恢复终端
  T.write(T.altOff, T.showCursor);
  try {
    process.stdin.setRawMode(wasRaw);
  } catch {}
  rl.resume();
}

// ── 插件注册 ─────────────────────────────────────────────────────────────────
export function register(ctx) {
  const commands = {
    "/sl": {
      desc: "Steam Locomotive — 一列蒸汽火车横穿终端",
      run: async (_, args) => {
        await play(ctx.rl);
      },
    },
  };

  return { commands };
}
