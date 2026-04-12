/**
 * keyTrain.mjs — 键盘指法练习模块
 *
 * 导出 runKeyTrain(rl) 供 darkwriter 的 /key-train 命令调用。
 */

import chalk from "chalk";
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const { FINGER_MAP, HOME_ROW } = JSON.parse(
  readFileSync(join(__dirname, "trainKey.json"), "utf-8")
);

// ── 练习文本生成 ──────────────────────────────────────────────────────────────
function generatePractice(finger, groups = 8, groupLen = 4) {
  if (finger.keys === null) {
    // 大拇指：用 home row 生成随机"词"，以空格分隔，练空格节奏
    return Array.from({ length: groups }, () => {
      const len = 3 + Math.floor(Math.random() * 3);
      return Array.from({ length: len }, () =>
        HOME_ROW[Math.floor(Math.random() * HOME_ROW.length)]
      ).join("");
    }).join(" ");
  }
  // 其他手指：随机字符分组
  return Array.from({ length: groups }, () =>
    Array.from({ length: groupLen }, () =>
      finger.keys[Math.floor(Math.random() * finger.keys.length)]
    ).join("")
  ).join(" ");
}

// ── 比对输入与目标，返回彩色字符串 + 正确字符数 ──────────────────────────────
function compare(target, typed) {
  let correct = 0;
  const parts = [];

  for (let i = 0; i < target.length; i++) {
    if (i >= typed.length) {
      parts.push(chalk.bgRed(" ")); // 漏打
    } else if (typed[i] === target[i]) {
      correct++;
      parts.push(chalk.green(target[i] === " " ? "·" : target[i])); // 正确
    } else {
      const show = typed[i] === " " ? "·" : typed[i];
      parts.push(chalk.bgRed(show)); // 错误
    }
  }
  // 多余字符
  if (typed.length > target.length) {
    parts.push(chalk.gray(typed.slice(target.length)));
  }

  return { display: parts.join(""), correct };
}

// ── 准确率进度条 ──────────────────────────────────────────────────────────────
function buildBar(pct) {
  const filled = Math.round(pct / 5); // 20 格
  const empty = 20 - filled;
  const color = pct >= 90 ? chalk.green : pct >= 70 ? chalk.yellow : chalk.red;
  return color("█".repeat(filled)) + chalk.gray("░".repeat(empty));
}

// ── 主入口 ────────────────────────────────────────────────────────────────────
export async function runKeyTrain(rl) {
  const ask = (prompt) => new Promise((r) => rl.question(prompt, r));

  // ─ 标题 ─
  console.log(chalk.bold.cyan("\n╔══════════════════════════════════════╗"));
  console.log(chalk.bold.cyan("║       键 盘 指 法 练 习 模 块        ║"));
  console.log(chalk.bold.cyan("╚══════════════════════════════════════╝\n"));

  // ─ 指法菜单 ─
  for (const [num, f] of Object.entries(FINGER_MAP)) {
    const keysStr = f.keys
      ? f.keys.map((k) => chalk.bold.white(k.toUpperCase())).join(" ")
      : chalk.bold.white("SPACE");
    console.log(
      `  ${chalk.cyan(num)}. ${chalk.bold(f.name.padEnd(4))}  ` +
        `${keysStr.padEnd(60)}  ${chalk.gray(f.hint)}`
    );
  }
  console.log(`  ${chalk.gray("q. 退出")}\n`);

  // ─ 选手指 ─
  const choice = await ask(chalk.cyan("选择练习手指 (1-5, q退出): "));
  if (choice.trim().toLowerCase() === "q") {
    console.log();
    return;
  }

  const finger = FINGER_MAP[choice.trim()];
  if (!finger) {
    console.log(chalk.red("ERROR: 请输入 1-5\n"));
    return;
  }

  // ─ 显示键位示意图 ─
  console.log(chalk.bold(`\n── ${finger.name} 键位示意 ──`));
  console.log(chalk.gray(finger.ascii));
  console.log();

  // ─ 练习循环 ─
  let round = 1;
  let totalCorrect = 0;
  let totalChars = 0;
  let totalTime = 0;

  while (true) {
    const target = generatePractice(finger);

    console.log(chalk.bold.cyan(`▶  第 ${round} 轮  `) + chalk.gray(`(${finger.name})`));
    console.log(chalk.gray("─".repeat(54)));
    console.log(chalk.gray("目标 ") + chalk.bold.white(target));
    process.stdout.write(chalk.gray("输入 "));

    const t0 = Date.now();
    const typed = await ask("");
    const elapsed = (Date.now() - t0) / 1000;

    const { display, correct } = compare(target, typed);
    const accuracy = target.length > 0
      ? (correct / target.length) * 100
      : 0;
    const chars = typed.replace(/ /g, "").length;
    const wpm = elapsed > 0 ? Math.round((chars / 5) / (elapsed / 60)) : 0;

    totalCorrect += correct;
    totalChars   += target.length;
    totalTime    += elapsed;

    console.log(chalk.gray("结果 ") + display);
    console.log(
      "\n" +
        buildBar(accuracy) +
        `  ${chalk.green(accuracy.toFixed(1) + "%")} 准确率` +
        `   ${chalk.blue(elapsed.toFixed(1) + "s")}` +
        `   ${chalk.magenta(wpm + " WPM")}\n`
    );

    round++;
    const cont = await ask(chalk.gray("继续? [Enter 继续 / q 退出 / /99 返回主菜单]: "));
    const contVal = cont.trim().toLowerCase();
    if (contVal === "q" || contVal === "/99") break;
    console.log();
  }

  // ─ 总结 ─
  const cumAccuracy = totalChars > 0
    ? ((totalCorrect / totalChars) * 100).toFixed(1)
    : 0;
  const avgWpm = totalTime > 0
    ? Math.round((totalChars / 5) / (totalTime / 60))
    : 0;

  console.log(chalk.bold.cyan("\n── 练习总结 ──────────────────────────────"));
  console.log(`  手指    ${chalk.bold(finger.name)}`);
  console.log(`  轮数    ${chalk.cyan(round - 1)} 轮`);
  console.log(`  总准确率 ${chalk.green(cumAccuracy + "%")}`);
  console.log(`  平均速度 ${chalk.magenta(avgWpm + " WPM")}`);
  console.log(`  总用时   ${chalk.blue(totalTime.toFixed(1) + "s")}`);
  console.log(chalk.bold.cyan("─".repeat(44) + "\n"));
}

// ── 插件注册接口 ──────────────────────────────────────────────────────────────
export function register({ rl }) {
  const dashboard = {
    key:   "train-key",
    title: "键盘练习记录",
    run(db) {
      let rows = [];
      try {
        rows = db.prepare(`
          SELECT created_at
          FROM actions WHERE action = 'train-key'
          ORDER BY created_at DESC LIMIT 60
        `).all();
      } catch {}

      if (rows.length === 0) {
        console.log(chalk.gray("  暂无练习记录。"));
        return;
      }

      // 按日期分组
      const byDay = new Map();
      for (const r of rows) {
        const day = String(r.created_at).slice(0, 10);
        if (!byDay.has(day)) byDay.set(day, []);
        byDay.get(day).push(String(r.created_at).slice(0, 16).replace("T", " "));
      }

      for (const [day, times] of [...byDay.entries()].sort().reverse()) {
        console.log(`  ${chalk.cyan(day)}  ${chalk.gray("共 " + chalk.yellow(times.length) + " 次")}`);
        for (const t of times) {
          console.log(`    ${chalk.gray(t)}`);
        }
      }
    },
  };

  return {
    commands: {
      "/train-key": {
        desc: "键盘指法练习（选择手指，随机生成练习内容）",
        run:  () => runKeyTrain(rl),
      },
    },
    dashboard,
  };
}
