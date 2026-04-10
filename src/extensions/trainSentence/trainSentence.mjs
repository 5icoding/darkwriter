/**
 * trainSentence.mjs — 英语句子练习模块
 *
 * 三种模式：
 *   1. 抄写   — 看句子，完整打出，统计准确率 / WPM
 *   2. 填空   — 遮住关键词，输入缺失单词
 *   3. 组合造句 — 打乱单词顺序，重新排列并与原句比较
 */

import chalk from "chalk";
import { exec } from "child_process";
import { promisify } from "util";
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const execAsync = promisify(exec);

const __dirname = dirname(fileURLToPath(import.meta.url));
const { SENTENCE_BANK } = JSON.parse(
  readFileSync(join(__dirname, "trainSentence.json"), "utf-8")
);

// ── TTS ───────────────────────────────────────────────────────────────────────
async function speak(text) {
  try {
    const safe = text.replace(/'/g, " ");
    if (process.platform === "win32") {
      await execAsync(
        `powershell -NoProfile -Command "Add-Type -AssemblyName System.Speech;` +
          `$s=New-Object System.Speech.Synthesis.SpeechSynthesizer;$s.Rate=-2;$s.Speak('${safe}')"`,
        { timeout: 15000 }
      );
    } else if (process.platform === "darwin") {
      await execAsync(`say -r 140 "${safe}"`, { timeout: 15000 });
    } else {
      await execAsync(`espeak -s 130 "${safe}" 2>/dev/null`, { timeout: 15000 });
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

// 去掉单词末尾标点，提取纯单词（用于比较）
function stripPunct(w) { return w.replace(/[.,;:!?'"()]+$/, "").replace(/^['"(]+/, ""); }

// 标准化句子（用于比较：小写 + 合并空格 + trim）
function normalize(s) { return s.toLowerCase().trim().replace(/\s+/g, " "); }

// 常见功能词，填空时跳过
const FUNC_WORDS = new Set(
  "the a an is are was were be been being have has had do does did will would could should may might must shall can in on at to for of with by from up about into through during before after above below but and or not nor so yet both either neither if when as that this these those it its he she they we you i his her their our my your".split(" ")
);

// 从句子中自动提取可挖空的关键词（长度 > 3 的实词）
function extractKeywords(sentence) {
  const words = sentence.match(/[a-zA-Z]+/g) || [];
  const unique = [...new Set(words.map((w) => w.toLowerCase()))];
  const candidates = unique.filter((w) => w.length > 3 && !FUNC_WORDS.has(w));
  return candidates.length > 0 ? candidates : unique.filter((w) => w.length > 2 && !FUNC_WORDS.has(w));
}

// 字符级彩色 diff（用于抄写模式）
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

// 单词级彩色 diff（用于组合造句模式）
function wordDiff(targetWords, typedWords) {
  const parts = [];
  let correct = 0;
  const maxLen = Math.max(targetWords.length, typedWords.length);
  for (let i = 0; i < maxLen; i++) {
    const t = (targetWords[i] || "").toLowerCase();
    const u = (typedWords[i] || chalk.bgRed("?"));
    if (i >= typedWords.length) {
      parts.push(chalk.bgRed("[" + targetWords[i] + "]"));
    } else if (stripPunct(t) === stripPunct(typedWords[i].toLowerCase())) {
      correct++;
      parts.push(chalk.green(typedWords[i]));
    } else {
      parts.push(chalk.red(typedWords[i]));
    }
  }
  return { display: parts.join(" "), correct };
}

// ── 模式 1：抄写 ──────────────────────────────────────────────────────────────
async function runCopy(rl, sentences) {
  const ask = (p) => new Promise((r) => rl.question(p, r));
  console.log(chalk.bold.cyan("\n[ 模式 1：抄写 ]  看句子，完整打出\n"));

  let correct = 0, total = 0;

  for (let i = 0; i < sentences.length; i++) {
    const s = sentences[i];
    console.log(chalk.gray(`[${i + 1}/${sentences.length}] `) + chalk.gray("─".repeat(50)));
    console.log("  " + chalk.bold.white(s.en));
    console.log("  " + chalk.gray(s.zh) + "\n");

    const t0 = Date.now();
    const typed = await ask(chalk.cyan("  抄写："));
    if (typed.trim().toLowerCase() === "q") break;
    const elapsed = (Date.now() - t0) / 1000;

    const { display, correct: c } = charDiff(s.en, typed);
    const acc = ((c / s.en.length) * 100).toFixed(1);
    const wpm = elapsed > 0 ? Math.round((typed.replace(/ /g, "").length / 5) / (elapsed / 60)) : 0;

    console.log("  " + display);

    if (c === s.en.length && typed === s.en) {
      console.log(chalk.green(`\n  ✓ 完全正确！`));
      process.stdout.write(chalk.gray("  🔊 "));
      await speak(s.en);
      console.log();
    } else {
      console.log(chalk.yellow(`\n  准确率：${acc}%  用时：${elapsed.toFixed(1)}s  WPM：${wpm}`));
      console.log(chalk.gray("  原句：") + s.en + "\n");
    }

    correct += c; total += s.en.length;
    const cont = await ask(chalk.gray("  继续? [Enter / q 退出]："));
    if (cont.trim().toLowerCase() === "q") break;
    console.log();
  }

  return { correct, total };
}

// ── 模式 2：填空 ──────────────────────────────────────────────────────────────
async function runFillBlank(rl, sentences) {
  const ask = (p) => new Promise((r) => rl.question(p, r));
  console.log(chalk.bold.cyan("\n[ 模式 2：填空 ]  找出被遮住的单词\n"));

  let correct = 0, total = 0;

  for (let i = 0; i < sentences.length; i++) {
    const s = sentences[i];
    const keywords = extractKeywords(s.en);
    if (keywords.length === 0) continue;

    // 随机选一个关键词挖空
    const target = keywords[Math.floor(Math.random() * keywords.length)];
    const blanked = s.en.replace(new RegExp(`\\b${target}\\b`, "gi"), chalk.underline("_____"));

    console.log(chalk.gray(`[${i + 1}/${sentences.length}] `) + chalk.gray("─".repeat(50)));
    console.log("  " + blanked);
    console.log("  " + chalk.gray(s.zh));
    console.log(chalk.gray(`  提示：首字母 "${chalk.bold(target[0])}"，共 ${target.length} 个字母\n`));

    const typed = await ask(chalk.cyan("  填入单词："));
    if (typed.trim().toLowerCase() === "q") break;

    total++;
    if (typed.trim().toLowerCase() === target.toLowerCase()) {
      correct++;
      console.log(chalk.green(`\n  ✓ 正确！`));
      const full = s.en.replace(new RegExp(`\\b${target}\\b`, "gi"), chalk.green.bold(target));
      console.log("  " + full);
      process.stdout.write(chalk.gray("  🔊 "));
      await speak(s.en);
      console.log();
    } else {
      console.log(chalk.red(`  ✗  你输入了：${typed.trim() || "(空)"}`));
      console.log(chalk.gray(`     正确答案：`) + chalk.bold.white(target));
      console.log("  " + s.en + "\n");
    }

    const cont = await ask(chalk.gray("  继续? [Enter / q 退出]："));
    if (cont.trim().toLowerCase() === "q") break;
    console.log();
  }

  return { correct, total };
}

// ── 模式 3：组合造句 ──────────────────────────────────────────────────────────
async function runScramble(rl, sentences) {
  const ask = (p) => new Promise((r) => rl.question(p, r));
  console.log(chalk.bold.cyan("\n[ 模式 3：组合造句 ]  将打乱的单词重新排列成句子\n"));

  let correct = 0, total = 0;

  for (let i = 0; i < sentences.length; i++) {
    const s = sentences[i];
    const words = s.en.split(" ");
    if (words.length < 3) continue;

    // 打乱，保证不与原句顺序相同
    let scrambled;
    do { scrambled = shuffle(words); }
    while (scrambled.join(" ") === s.en);

    console.log(chalk.gray(`[${i + 1}/${sentences.length}] `) + chalk.gray("─".repeat(50)));
    console.log("  " + chalk.gray(s.zh) + "\n");

    // 显示打乱的单词（每行最多 5 个）
    const chunks = [];
    for (let j = 0; j < scrambled.length; j += 5) chunks.push(scrambled.slice(j, j + 5));
    chunks.forEach((chunk) => {
      console.log("  " + chunk.map((w) => chalk.bold.yellow(`[ ${w} ]`)).join("  "));
    });
    console.log();

    const typed = await ask(chalk.cyan("  组合造句："));
    if (typed.trim().toLowerCase() === "q") break;
    total++;

    const targetNorm  = normalize(s.en);
    const typedNorm   = normalize(typed);
    const targetWords = targetNorm.split(" ");
    const typedWords  = typedNorm.split(" ");

    if (targetNorm === typedNorm) {
      correct++;
      console.log(chalk.green("\n  ✓ 完全正确！"));
      process.stdout.write(chalk.gray("  🔊 "));
      await speak(s.en);
      console.log();
    } else {
      const { display, correct: wordCorrect } = wordDiff(targetWords, typedWords);
      const wordAcc = ((wordCorrect / targetWords.length) * 100).toFixed(0);
      console.log(chalk.yellow(`\n  单词正确率：${wordAcc}%`));
      console.log("  你的句子：" + display);
      console.log(chalk.gray("  正确句子：") + chalk.bold.white(s.en) + "\n");
    }

    const cont = await ask(chalk.gray("  继续? [Enter / q 退出]："));
    if (cont.trim().toLowerCase() === "q") break;
    console.log();
  }

  return { correct, total };
}

// ── 主入口 ────────────────────────────────────────────────────────────────────
export async function runTrainSentence(rl) {
  const ask = (p) => new Promise((r) => rl.question(p, r));

  // ─ 标题 ─
  console.log(chalk.bold.magenta("\n╔══════════════════════════════════════╗"));
  console.log(chalk.bold.magenta("║       英 语 句 子 练 习 模 块        ║"));
  console.log(chalk.bold.magenta("╚══════════════════════════════════════╝\n"));

  // ─ 模式选择 ─
  console.log(`  ${chalk.cyan("1")}. ${chalk.bold("抄写")}       看到句子后完整打出，统计准确率 / WPM`);
  console.log(`  ${chalk.cyan("2")}. ${chalk.bold("填空")}       遮住关键词，输入缺失的单词`);
  console.log(`  ${chalk.cyan("3")}. ${chalk.bold("组合造句")}   单词乱序，重新排列成正确句子`);
  console.log(`  ${chalk.gray("q. 退出")}\n`);

  const modeInput = await ask(chalk.magenta("选择模式 (1-3, q退出): "));
  if (modeInput.trim().toLowerCase() === "q") { console.log(); return; }
  const mode = parseInt(modeInput.trim(), 10);
  if (![1, 2, 3].includes(mode)) {
    console.log(chalk.red("ERROR: 请输入 1-3\n"));
    return;
  }

  // ─ 难度选择 ─
  console.log();
  const levels = Object.keys(SENTENCE_BANK);
  const totalAll = Object.values(SENTENCE_BANK).reduce((s, v) => s + v.length, 0);
  console.log(`  ${chalk.cyan("0")}. ${chalk.bold("全部")}  ${chalk.gray("(" + totalAll + " 句)")}`);
  levels.forEach((lv, i) => {
    console.log(`  ${chalk.cyan(i + 1)}. ${chalk.bold(lv)}  ${chalk.gray("(" + SENTENCE_BANK[lv].length + " 句)")}`);
  });
  console.log();

  const lvInput = await ask(chalk.magenta("选择难度 (0-" + levels.length + ", q退出): "));
  if (lvInput.trim().toLowerCase() === "q") { console.log(); return; }

  const lvIdx = parseInt(lvInput.trim(), 10);
  let sentences, lvLabel;
  if (lvIdx === 0) {
    sentences = shuffle(Object.values(SENTENCE_BANK).flat());
    lvLabel = "全部";
  } else if (lvIdx >= 1 && lvIdx <= levels.length) {
    lvLabel = levels[lvIdx - 1];
    sentences = shuffle([...SENTENCE_BANK[lvLabel]]);
  } else {
    console.log(chalk.red("ERROR: 无效选择\n"));
    return;
  }

  console.log(chalk.gray(`\n已选「${lvLabel}」，共 ${sentences.length} 句。输入 q 随时退出。\n`));

  // ─ 执行所选模式 ─
  let stats;
  if (mode === 1) stats = await runCopy(rl, sentences);
  else if (mode === 2) stats = await runFillBlank(rl, sentences);
  else stats = await runScramble(rl, sentences);

  // ─ 总结 ─
  const modeNames = { 1: "抄写", 2: "填空", 3: "组合造句" };
  const rate = stats.total > 0 ? ((stats.correct / stats.total) * 100).toFixed(1) : "—";
  console.log(chalk.bold.magenta("── 练习总结 ──────────────────────────────"));
  console.log(`  模式     ${chalk.bold(modeNames[mode])}`);
  console.log(`  难度     ${chalk.bold(lvLabel)}`);
  if (mode === 1) {
    console.log(`  字符准确率  ${parseFloat(rate) >= 80 ? chalk.green(rate + "%") : chalk.yellow(rate + "%")}`);
  } else {
    console.log(`  正确     ${chalk.green(stats.correct)} / ${stats.total}`);
    console.log(`  正确率   ${parseFloat(rate) >= 80 ? chalk.green(rate + "%") : chalk.yellow(rate + "%")}`);
  }
  console.log(chalk.bold.magenta("─".repeat(44) + "\n"));
}

// ── 插件注册接口 ──────────────────────────────────────────────────────────────
export function register({ rl }) {
  const dashboard = {
    key:   "train-sentence",
    title: "句子练习记录",
    run(db) {
      let rows = [];
      try {
        rows = db.prepare(`
          SELECT created_at
          FROM actions WHERE action = 'train-sentence'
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
      "/train-sentence": {
        desc: "英语句子练习（抄写 / 填空 / 组合造句）",
        run:  () => runTrainSentence(rl),
      },
    },
    dashboard,
  };
}
