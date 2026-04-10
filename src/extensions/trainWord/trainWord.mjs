/**
 * trainWord.mjs — 英语单词练习模块
 *
 * 流程：显示汉语 → 用户输入英语 → 正确则播放 TTS + 展示单词信息
 * 导出 runTrainWord(rl) 供 darkwriter 的 /train-word 命令调用。
 */

import chalk from "chalk";
import { exec } from "child_process";
import { promisify } from "util";
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const execAsync = promisify(exec);

const __dirname = dirname(fileURLToPath(import.meta.url));
const { WORD_BANK } = JSON.parse(
  readFileSync(join(__dirname, "trainWord.json"), "utf-8")
);

// ── TTS 发音 ──────────────────────────────────────────────────────────────────
async function speak(word) {
  try {
    if (process.platform === "win32") {
      await execAsync(
        `powershell -NoProfile -Command "` +
          `Add-Type -AssemblyName System.Speech;` +
          `$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;` +
          `$s.Rate = -2;` +
          `$s.Speak('${word}')"`,
        { timeout: 8000 }
      );
    } else if (process.platform === "darwin") {
      await execAsync(`say -r 140 "${word}"`, { timeout: 8000 });
    } else {
      await execAsync(`espeak -s 130 "${word}" 2>/dev/null`, { timeout: 8000 });
    }
  } catch {}
}

// ── 工具函数 ──────────────────────────────────────────────────────────────────
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// 单词提示：首字母 + 横线（如 a____ 代表 apple）
function hint(word) {
  return word[0] + "─".repeat(word.length - 1);
}

// ── 主入口 ────────────────────────────────────────────────────────────────────
export async function runTrainWord(rl) {
  const ask = (prompt) => new Promise((r) => rl.question(prompt, r));

  // ─ 标题 ─
  console.log(chalk.bold.yellow("\n╔══════════════════════════════════════╗"));
  console.log(chalk.bold.yellow("║       英 语 单 词 练 习 模 块        ║"));
  console.log(chalk.bold.yellow("╚══════════════════════════════════════╝\n"));

  // ─ 类别菜单 ─
  const categories = Object.keys(WORD_BANK);
  const totalAll = Object.values(WORD_BANK).reduce((s, v) => s + v.length, 0);
  console.log(`  ${chalk.cyan("0")}. ${chalk.bold("全部词汇")}  ${chalk.gray("(" + totalAll + " 词)")}`);
  categories.forEach((cat, i) => {
    const cnt = WORD_BANK[cat].length;
    console.log(`  ${chalk.cyan(i + 1)}. ${chalk.bold(cat.padEnd(6))}  ${chalk.gray("(" + cnt + " 词)")}`);
  });
  console.log(`  ${chalk.gray("q. 退出")}\n`);

  const catInput = await ask(chalk.yellow("选择类别 (0-" + categories.length + ", q退出): "));
  if (catInput.trim().toLowerCase() === "q") { console.log(); return; }

  const catIdx = parseInt(catInput.trim(), 10);
  let words;
  let catLabel;
  if (catIdx === 0) {
    words = shuffle(Object.values(WORD_BANK).flat());
    catLabel = "全部词汇";
  } else if (catIdx >= 1 && catIdx <= categories.length) {
    catLabel = categories[catIdx - 1];
    words = shuffle(WORD_BANK[catLabel]);
  } else {
    console.log(chalk.red("ERROR: 无效选择\n"));
    return;
  }

  console.log(chalk.gray(`\n已选「${catLabel}」，共 ${words.length} 词。输入 q 随时退出。\n`));

  // ─ 练习循环 ─
  let correct = 0;
  let wrong   = 0;
  let skipped = 0;
  let i       = 0;

  while (i < words.length) {
    const word = words[i];
    const progress = chalk.gray(`[${i + 1}/${words.length}]`);

    console.log(`${progress} ${chalk.bold.yellow("─".repeat(44))}`);
    console.log(`  汉语：${chalk.bold.white(word.zh)}`);
    console.log(`  提示：${chalk.gray(hint(word.en))}  (${word.en.length}个字母)\n`);

    const input = await ask(chalk.yellow("拼写: "));
    const trimmed = input.trim().toLowerCase();

    if (trimmed === "q") break;

    if (trimmed === word.en.toLowerCase()) {
      // ✓ 正确
      correct++;
      console.log(
        chalk.green("\n  ✓  ") +
          chalk.bold.white(word.en) +
          "  " +
          chalk.gray(word.ipa) +
          "  " +
          chalk.yellow(word.zh)
      );
      process.stdout.write(chalk.gray("  🔊 播放发音... "));
      await speak(word.en);
      console.log(chalk.green("完成\n"));
      i++;
    } else {
      // ✗ 错误
      wrong++;
      console.log(
        chalk.red("\n  ✗  你输入了: ") +
          chalk.red.bold(trimmed || "(空)") +
          chalk.gray("  正确答案: ") +
          chalk.bold.white(word.en) +
          "  " +
          chalk.gray(word.ipa)
      );

      const retry = await ask(chalk.gray("  [r 重试 / Enter 下一词 / q 退出]: "));
      if (retry.trim().toLowerCase() === "q") break;
      if (retry.trim().toLowerCase() === "r") {
        wrong--; // 撤回本次错误记录，重试不计
        console.log();
        continue;  // 不 i++，重新出题
      }
      // 跳过：播放正确发音，展示答案
      skipped++;
      process.stdout.write(chalk.gray("  🔊 播放正确发音... "));
      await speak(word.en);
      console.log();
      i++;
    }
  }

  // ─ 总结 ─
  const total = correct + wrong + skipped;
  const rate  = total > 0 ? ((correct / total) * 100).toFixed(1) : 0;

  console.log(chalk.bold.yellow("\n── 练习总结 ──────────────────────────────"));
  console.log(`  类别     ${chalk.bold(catLabel)}`);
  console.log(`  完成     ${chalk.cyan(i)} / ${words.length} 词`);
  console.log(`  正确     ${chalk.green(correct)} 词`);
  console.log(`  错误     ${chalk.red(wrong)} 词`);
  console.log(`  跳过     ${chalk.gray(skipped)} 词`);
  console.log(`  正确率   ${rate >= 80 ? chalk.green(rate + "%") : chalk.yellow(rate + "%")}`);
  console.log(chalk.bold.yellow("─".repeat(44) + "\n"));
}

// ── 插件注册接口 ──────────────────────────────────────────────────────────────
export function register({ rl }) {
  const dashboard = {
    key:   "train-word",
    title: "单词练习记录",
    run(db) {
      let rows = [];
      try {
        rows = db.prepare(`
          SELECT created_at
          FROM actions WHERE action = 'train-word'
          ORDER BY created_at DESC LIMIT 60
        `).all();
      } catch {}

      if (rows.length === 0) {
        console.log(chalk.gray("  暂无练习记录。"));
        return;
      }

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
      "/train-word": {
        desc: "英语单词练习（汉译英，正确后播放 TTS 发音）",
        run:  () => runTrainWord(rl),
      },
    },
    dashboard,
  };
}
