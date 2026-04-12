/**
 * trainParagraph.mjs — 英语段落练习模块
 *
 * 三种模式：
 *   1. 抄写   — 显示段落，逐句打出，统计准确率 / WPM
 *   2. 听写   — TTS 逐句朗读，打出每句内容
 *   3. 填空   — 段落多处挖空，依次填入缺失单词
 */

import chalk from "chalk";
import { exec } from "child_process";
import { promisify } from "util";
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const execAsync = promisify(exec);

const __dirname = dirname(fileURLToPath(import.meta.url));
const { PARAGRAPH_BANK } = JSON.parse(
  readFileSync(join(__dirname, "trainParagraph.json"), "utf-8")
);

// ── TTS ───────────────────────────────────────────────────────────────────────
async function speak(text) {
  try {
    const safe = text.replace(/'/g, " ").replace(/"/g, " ");
    if (process.platform === "win32") {
      await execAsync(
        `powershell -NoProfile -Command "Add-Type -AssemblyName System.Speech;` +
          `$s=New-Object System.Speech.Synthesis.SpeechSynthesizer;$s.Rate=-2;$s.Speak('${safe}')"`,
        { timeout: 20000 }
      );
    } else if (process.platform === "darwin") {
      await execAsync(`say -r 130 "${safe}"`, { timeout: 20000 });
    } else {
      await execAsync(`espeak -s 120 "${safe}" 2>/dev/null`, { timeout: 20000 });
    }
  } catch {}
}

// ── 工具函数 ──────────────────────────────────────────────────────────────────

// 将段落按句子分割（以 . ! ? 结尾）
function splitSentences(text) {
  return text
    .match(/[^.!?]+[.!?]+/g)
    ?.map((s) => s.trim())
    .filter(Boolean) ?? [text];
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function normalize(s) { return s.toLowerCase().trim().replace(/\s+/g, " "); }

// 字符级 diff，返回彩色字符串和正确字符数
function charDiff(target, typed) {
  let correct = 0;
  const parts = [];
  for (let i = 0; i < target.length; i++) {
    if (i >= typed.length) {
      parts.push(chalk.bgRed(" "));
    } else if (typed[i] === target[i]) {
      correct++;
      parts.push(chalk.green(typed[i]));
    } else {
      parts.push(chalk.bgRed(typed[i] === " " ? "·" : typed[i]));
    }
  }
  if (typed.length > target.length) parts.push(chalk.gray(typed.slice(target.length)));
  return { display: parts.join(""), correct };
}

// 常见功能词（填空时跳过）
const FUNC_WORDS = new Set(
  "the a an is are was were be been being have has had do does did will would could should may might must shall can in on at to for of with by from up about into through during before after above below but and or not nor so yet both either neither if when as that this these those it its he she they we you i his her their our my your".split(" ")
);

// 从句子中提取可填空的实词
function extractKeyword(sentence) {
  const words = sentence.match(/[a-zA-Z]+/g) || [];
  const candidates = words.filter(
    (w) => w.length > 3 && !FUNC_WORDS.has(w.toLowerCase())
  );
  if (candidates.length > 0) return candidates[Math.floor(Math.random() * candidates.length)];
  const fallback = words.filter((w) => w.length > 2 && !FUNC_WORDS.has(w.toLowerCase()));
  return fallback.length > 0 ? fallback[Math.floor(Math.random() * fallback.length)] : null;
}

// 显示段落（带行号）
function printParagraph(text, zh) {
  const sentences = splitSentences(text);
  console.log(chalk.gray("  " + "─".repeat(56)));
  sentences.forEach((s, i) =>
    console.log(`  ${chalk.gray(String(i + 1).padStart(2) + ".")} ${s}`)
  );
  if (zh) console.log("\n  " + chalk.gray(zh));
  console.log(chalk.gray("  " + "─".repeat(56)));
}

// ── 模式 1：抄写 ──────────────────────────────────────────────────────────────
async function runCopy(rl, paragraphs) {
  const ask = (p) => new Promise((r) => rl.question(p, r));
  console.log(chalk.bold.cyan("\n[ 模式 1：抄写 ]  阅读段落，逐句打出\n"));

  let totalCorrect = 0, totalChars = 0, totalSecs = 0;

  for (let pi = 0; pi < paragraphs.length; pi++) {
    const para = paragraphs[pi];
    const sentences = splitSentences(para.en);

    console.log(
      chalk.bold(`\n  【${pi + 1}/${paragraphs.length}】${para.topic}`) +
      chalk.gray(`  （${sentences.length} 句）`)
    );
    printParagraph(para.en, para.zh);

    console.log(chalk.gray("\n  请逐句打出，Enter 提交每句，q 跳过本段\n"));

    let paraCorrect = 0, paraChars = 0, skip = false;

    for (let si = 0; si < sentences.length; si++) {
      const s = sentences[si];
      console.log(
        chalk.gray(`  句子 ${si + 1}/${sentences.length}：`) +
        chalk.bold.white(s)
      );

      const t0    = Date.now();
      const typed = await ask(chalk.cyan("  ▶ "));
      if (typed.trim().toLowerCase() === "q") { skip = true; break; }

      const elapsed = (Date.now() - t0) / 1000;
      const { display, correct } = charDiff(s, typed);
      const acc = ((correct / s.length) * 100).toFixed(1);

      console.log("    " + display);

      if (correct === s.length && typed === s) {
        console.log(chalk.green("    ✓ 完全正确！"));
      } else {
        console.log(
          chalk.yellow(`    准确率：${acc}%  用时：${elapsed.toFixed(1)}s`) +
          (typed !== s ? "\n    " + chalk.gray("原句：") + s : "")
        );
      }

      paraCorrect += correct;
      paraChars   += s.length;
      totalSecs   += elapsed;
      console.log();
    }

    if (skip) { console.log(chalk.gray("  已跳过。\n")); }
    else {
      const paraAcc = paraChars > 0 ? ((paraCorrect / paraChars) * 100).toFixed(1) : "—";
      console.log(chalk.bold(`  段落准确率：`) +
        (parseFloat(paraAcc) >= 80 ? chalk.green(paraAcc + "%") : chalk.yellow(paraAcc + "%")));

      process.stdout.write(chalk.gray("  🔊 朗读全文..."));
      await speak(para.en);
      console.log();
    }

    totalCorrect += paraCorrect;
    totalChars   += paraChars;

    if (pi < paragraphs.length - 1) {
      const cont = await ask(chalk.gray("  继续下一段? [Enter / q 退出]："));
      if (cont.trim().toLowerCase() === "q") break;
    }
    console.log();
  }

  return { correct: totalCorrect, total: totalChars, secs: totalSecs };
}

// ── 模式 2：听写 ──────────────────────────────────────────────────────────────
async function runDictation(rl, paragraphs) {
  const ask = (p) => new Promise((r) => rl.question(p, r));
  console.log(chalk.bold.cyan("\n[ 模式 2：听写 ]  TTS 逐句朗读，打出所听内容\n"));
  console.log(chalk.gray("  提示：每句先播放一次，输入后再播放一次对答案。\n"));

  let correct = 0, total = 0;

  for (let pi = 0; pi < paragraphs.length; pi++) {
    const para = paragraphs[pi];
    const sentences = splitSentences(para.en);

    console.log(
      chalk.bold(`\n  【${pi + 1}/${paragraphs.length}】${para.topic}`) +
      chalk.gray(`  （${sentences.length} 句）`)
    );
    console.log("  " + chalk.gray(para.zh) + "\n");

    let skip = false;

    for (let si = 0; si < sentences.length; si++) {
      const s = sentences[si];
      console.log(chalk.gray(`  ─ 句子 ${si + 1}/${sentences.length} ─`));

      process.stdout.write(chalk.cyan("  🔊 正在朗读..."));
      await speak(s);
      console.log(chalk.gray(" 完成\n"));

      const typed = await ask(chalk.cyan("  听写："));
      if (typed.trim().toLowerCase() === "q") { skip = true; break; }

      total++;
      const { display, correct: c } = charDiff(s, typed);
      const acc = ((c / s.length) * 100).toFixed(1);
      console.log("    " + display);

      if (c === s.length && typed === s) {
        correct++;
        console.log(chalk.green("    ✓ 完全正确！"));
      } else {
        console.log(
          chalk.yellow(`    准确率：${acc}%`) +
          "\n    " + chalk.gray("原句：") + chalk.bold.white(s)
        );
        process.stdout.write(chalk.gray("    🔊 再听一次..."));
        await speak(s);
        console.log();
      }
      console.log();
    }

    if (skip) { console.log(chalk.gray("  已跳过。\n")); break; }

    if (pi < paragraphs.length - 1) {
      const cont = await ask(chalk.gray("  继续下一段? [Enter / q 退出]："));
      if (cont.trim().toLowerCase() === "q") break;
    }
    console.log();
  }

  return { correct, total };
}

// ── 模式 3：填空 ──────────────────────────────────────────────────────────────
async function runFillBlank(rl, paragraphs) {
  const ask = (p) => new Promise((r) => rl.question(p, r));
  console.log(chalk.bold.cyan("\n[ 模式 3：填空 ]  段落中多处挖空，依次填入\n"));

  let correct = 0, total = 0;

  for (let pi = 0; pi < paragraphs.length; pi++) {
    const para = paragraphs[pi];
    const sentences = splitSentences(para.en);

    // 为每句随机抽一个关键词挖空（过短句子跳过）
    const blanks = [];
    for (const s of sentences) {
      const kw = s.split(" ").length >= 4 ? extractKeyword(s) : null;
      blanks.push(kw ?? null);
    }

    const hasBlank = blanks.some(Boolean);
    if (!hasBlank) continue;

    console.log(
      chalk.bold(`\n  【${pi + 1}/${paragraphs.length}】${para.topic}`)
    );

    // 显示挖空后的段落
    console.log(chalk.gray("  " + "─".repeat(56)));
    sentences.forEach((s, i) => {
      const kw = blanks[i];
      const display = kw
        ? s.replace(new RegExp(`\\b${kw}\\b`, "gi"), chalk.underline.yellow("_____"))
        : s;
      console.log(`  ${chalk.gray(String(i + 1).padStart(2) + ".")} ${display}`);
    });
    console.log("  " + chalk.gray(para.zh));
    console.log(chalk.gray("  " + "─".repeat(56) + "\n"));

    // 逐个挖空作答
    let skip = false;
    for (let si = 0; si < sentences.length; si++) {
      const kw = blanks[si];
      if (!kw) continue;

      const s = sentences[si];
      console.log(
        chalk.gray(`  句子 ${si + 1}：`) +
        s.replace(new RegExp(`\\b${kw}\\b`, "gi"), chalk.underline.yellow("_____"))
      );
      console.log(chalk.gray(`  提示：首字母 "${chalk.bold(kw[0])}"，共 ${kw.length} 个字母`));

      const typed = await ask(chalk.cyan("  填入："));
      if (typed.trim().toLowerCase() === "q") { skip = true; break; }

      total++;
      if (typed.trim().toLowerCase() === kw.toLowerCase()) {
        correct++;
        console.log(
          chalk.green("  ✓ 正确！") + "  " +
          s.replace(new RegExp(`\\b${kw}\\b`, "gi"), chalk.green.bold(kw))
        );
      } else {
        console.log(
          chalk.red(`  ✗  你输入了：${typed.trim() || "(空)"}`) +
          "\n  " + chalk.gray("正确答案：") + chalk.bold.white(kw) +
          "\n  " + chalk.gray("原句：") + s
        );
      }
      console.log();
    }

    if (skip) { console.log(chalk.gray("  已跳过。\n")); break; }

    process.stdout.write(chalk.gray("  🔊 朗读全文..."));
    await speak(para.en);
    console.log("\n");

    if (pi < paragraphs.length - 1) {
      const cont = await ask(chalk.gray("  继续下一段? [Enter / q 退出]："));
      if (cont.trim().toLowerCase() === "q") break;
    }
    console.log();
  }

  return { correct, total };
}

// ── 主入口 ────────────────────────────────────────────────────────────────────
export async function runTrainParagraph(rl) {
  const ask = (p) => new Promise((r) => rl.question(p, r));

  console.log(chalk.bold.magenta("\n╔══════════════════════════════════════╗"));
  console.log(chalk.bold.magenta("║       英 语 段 落 练 习 模 块        ║"));
  console.log(chalk.bold.magenta("╚══════════════════════════════════════╝\n"));

  // 模式选择
  console.log(`  ${chalk.cyan("1")}. ${chalk.bold("抄写")}   阅读段落，逐句打出，统计准确率`);
  console.log(`  ${chalk.cyan("2")}. ${chalk.bold("听写")}   TTS 逐句朗读，打出所听内容`);
  console.log(`  ${chalk.cyan("3")}. ${chalk.bold("填空")}   段落多处挖空，依次填入关键词`);
  console.log(`  ${chalk.gray("q. 退出")}\n`);

  const modeInput = await ask(chalk.magenta("选择模式 (1-3, q退出): "));
  if (modeInput.trim().toLowerCase() === "q") { console.log(); return; }
  const mode = parseInt(modeInput.trim(), 10);
  if (![1, 2, 3].includes(mode)) {
    console.log(chalk.red("ERROR: 请输入 1-3\n")); return;
  }

  // 难度选择
  console.log();
  const levels  = Object.keys(PARAGRAPH_BANK);
  const totalAll = Object.values(PARAGRAPH_BANK).reduce((s, v) => s + v.length, 0);
  console.log(`  ${chalk.cyan("0")}. ${chalk.bold("全部")}  ${chalk.gray("(" + totalAll + " 篇)")}`);
  levels.forEach((lv, i) =>
    console.log(`  ${chalk.cyan(i + 1)}. ${chalk.bold(lv)}  ${chalk.gray("(" + PARAGRAPH_BANK[lv].length + " 篇)")}`)
  );
  console.log();

  const lvInput = await ask(chalk.magenta("选择难度 (0-" + levels.length + ", q退出): "));
  if (lvInput.trim().toLowerCase() === "q") { console.log(); return; }

  const lvIdx = parseInt(lvInput.trim(), 10);
  let paragraphs, lvLabel;

  if (lvIdx === 0) {
    paragraphs = shuffle(Object.values(PARAGRAPH_BANK).flat());
    lvLabel    = "全部";
  } else if (lvIdx >= 1 && lvIdx <= levels.length) {
    lvLabel    = levels[lvIdx - 1];
    paragraphs = shuffle([...PARAGRAPH_BANK[lvLabel]]);
  } else {
    console.log(chalk.red("ERROR: 无效选择\n")); return;
  }

  console.log(chalk.gray(`\n已选「${lvLabel}」，共 ${paragraphs.length} 篇。输入 q 随时跳过或退出。\n`));

  // 执行模式
  let stats;
  if (mode === 1)      stats = await runCopy(rl, paragraphs);
  else if (mode === 2) stats = await runDictation(rl, paragraphs);
  else                 stats = await runFillBlank(rl, paragraphs);

  // 总结
  const modeNames = { 1: "抄写", 2: "听写", 3: "填空" };
  const rate = stats.total > 0
    ? ((stats.correct / stats.total) * 100).toFixed(1)
    : "—";
  const rateColor = parseFloat(rate) >= 80 ? chalk.green : chalk.yellow;

  console.log(chalk.bold.magenta("── 练习总结 ──────────────────────────────"));
  console.log(`  模式     ${chalk.bold(modeNames[mode])}`);
  console.log(`  难度     ${chalk.bold(lvLabel)}`);
  if (mode === 1) {
    console.log(`  字符准确率   ${rateColor(rate + "%")}`);
    if (stats.secs > 0) {
      const wpm = Math.round((stats.correct / 5) / (stats.secs / 60));
      console.log(`  WPM          ${chalk.cyan(wpm)}`);
    }
  } else {
    console.log(`  正确     ${chalk.green(stats.correct)} / ${stats.total}`);
    console.log(`  正确率   ${rateColor(rate + "%")}`);
  }
  console.log(chalk.bold.magenta("─".repeat(44) + "\n"));
}

// ── 插件注册 ──────────────────────────────────────────────────────────────────
export function register({ rl, db }) {
  const dashboard = {
    key:   "train-paragraph",
    title: "段落练习记录",
    run(db) {
      let rows = [];
      try {
        rows = db.prepare(`
          SELECT created_at FROM actions
          WHERE action = 'train-paragraph'
          ORDER BY created_at DESC LIMIT 60
        `).all();
      } catch {}

      if (rows.length === 0) {
        console.log(chalk.gray("  暂无练习记录。")); return;
      }

      const byDay = new Map();
      for (const r of rows) {
        const day = String(r.created_at).slice(0, 10);
        if (!byDay.has(day)) byDay.set(day, 0);
        byDay.set(day, byDay.get(day) + 1);
      }

      const maxCnt = Math.max(...byDay.values());
      console.log(chalk.bold("段落练习（近期）："));
      for (const [day, cnt] of [...byDay.entries()].sort().reverse()) {
        const bar = chalk.magenta("█".repeat(Math.round((cnt / maxCnt) * 16))) +
                    chalk.gray("░".repeat(16 - Math.round((cnt / maxCnt) * 16)));
        console.log(`  ${chalk.cyan(day)}  ${bar}  ${chalk.yellow(cnt + " 次")}`);
      }
    },
  };

  return {
    commands: {
      "/train-paragraph": {
        desc: "英语段落练习（抄写 / 听写 / 填空）",
        run:  () => runTrainParagraph(rl),
      },
    },
    dashboard,
  };
}
