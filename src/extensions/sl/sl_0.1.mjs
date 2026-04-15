/**
 * sl.mjs — Steam Locomotive
 *
 * 命令：/sl
 * 效果：一列蒸汽火车从右向左横穿终端
 * 操作：任意键退出动画
 */

import rl_mod from "readline";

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
  }

  onResize() {
    this.cols = process.stdout.columns || 80;
    this.rows = process.stdout.rows || 24;
  }

  addSmoke() {
    // 烟囱大致在 offset + 15 的位置，高度在行 6
    const stackX = this.offset + 15;
    const stackY = 6;
    if (stackX > 0 && stackX < this.cols) {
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

  render() {
    const { rows, cols, offset, frame } = this;
    const out = [];

    // 清屏
    out.push(T.clearScreen);

    // 计算轨道行（火车底部 + 2）
    const railRow = rows - 3;
    const baseRow = railRow - 10; // 火车顶部行

    // 绘制轨道
    if (baseRow + 11 >= 1 && baseRow + 11 <= rows - 2) {
      const rail = T.gray("═".repeat(cols));
      out.push(T.move(baseRow + 11, 1) + rail);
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

    // 提示文字
    const hint = "按任意键退出";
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

        // 随机生成烟雾
        if (Math.random() > 0.3) this.addSmoke();
        this.updateSmoke();
        this.render();

        // 火车完全离开屏幕左侧后结束
        if (this.offset < -this.trainWidth - 10) {
          this.done = true;
          clearInterval(timer);
          resolve();
        }
      }, 60);

      const onKey = () => {
        this.done = true;
        process.stdin.removeListener("keypress", onKey);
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
