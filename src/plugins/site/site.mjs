/**
 * site.mjs — 站点信息插件
 *
 * /site <mode> <page>
 *   mode : page | cli
 *   page : dashboard | docs | membership
 *
 * page 模式：用系统命令打开对应网页（无需登录）
 * cli  模式：带 x-session-id 请求 /cli/<page>，chalk 格式化输出
 *
 * ctx 依赖：
 *   config.backendUrl  — 构造 URL
 *   loadSession        — 获取 session_id（cli 模式）
 */

import chalk from "chalk";
import { exec } from "child_process";
import { promisify } from "util";

const execAsync = promisify(exec);

const VALID_MODES = ["page", "cli"];
const VALID_PAGES = ["dashboard", "docs", "membership"];

const USAGE = `用法：/site <page|cli> <dashboard|docs|membership>
  page  — 在浏览器中打开对应网站页面
  cli   — 在控制台中展示对应 JSON 数据`;

async function openBrowser(url) {
  const openCmd =
    process.platform === "win32"  ? `start "" "${url}"` :
    process.platform === "darwin" ? `open "${url}"` :
    `xdg-open "${url}"`;
  try {
    await execAsync(openCmd);
    console.log(chalk.cyan(`\n已在浏览器中打开：${url}\n`));
  } catch {
    console.log(chalk.red(`ERROR: 无法打开浏览器，请手动访问：${url}\n`));
  }
}

async function fetchCli(page, backendUrl, loadSession) {
  const session = loadSession();
  if (!session?.session_id) {
    console.log(chalk.red("\nERROR: 未登录，请先运行 /login\n"));
    return;
  }

  let data;
  try {
    const res = await fetch(`${backendUrl}/cli/${page}`, {
      headers: { "x-session-id": session.session_id },
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `HTTP ${res.status}`);
    }
    data = await res.json();
  } catch (e) {
    console.log(chalk.red(`\nERROR: ${e.message}\n`));
    return;
  }

  if (page === "dashboard") renderDashboard(data);
  else if (page === "docs")  renderDocs(data);
  else                       renderMembership(data);
}

function renderDashboard(d) {
  console.log(chalk.bold("\n控制台信息"));
  console.log(`  用户名：${chalk.green(d.username)}`);
  console.log(`  套餐：  ${chalk.cyan(d.plan.name)}（${d.plan.model} · ${d.plan.modelDesc}）`);
  console.log(chalk.bold("\n用量统计"));
  console.log(`  本周用量：  ${d.weekly.used} / ${d.weekly.total}`);
  console.log(`  频限（5h）：${d.rate.used} / ${d.rate.total}`); // 每 5 小时滚动窗口
  console.log();
}

function renderDocs(d) {
  console.log(chalk.bold("\n文档内容\n"));
  for (const s of d.sections) {
    console.log(chalk.cyan(`▸ ${s.section}`));
    console.log(chalk.gray(`  ${s.content}`));
    console.log();
  }
}

function renderMembership(d) {
  console.log(chalk.bold("\n会员套餐\n"));
  for (const p of d.plans) {
    console.log(`${chalk.bold(p.name.padEnd(12))} ¥${p.price}/月 · ¥${p.yearPrice}/年`);
    for (const f of p.features) {
      console.log(chalk.gray(`  • ${f}`));
    }
    console.log();
  }
}

export function register({ config, loadSession }) {
  const { backendUrl } = config;

  const commands = {
    "/site": {
      desc: "访问站点信息。/site <page|cli> <dashboard|docs|membership>",
      run: async (_history, args) => {
        const parts = (args ?? "").trim().split(/\s+/);
        const mode = parts[0];
        const page = parts[1];

        if (!VALID_MODES.includes(mode) || !VALID_PAGES.includes(page)) {
          console.log(chalk.yellow(`\n${USAGE}\n`));
          return;
        }

        if (mode === "page") {
          await openBrowser(`${backendUrl}/${page}`);
        } else {
          await fetchCli(page, backendUrl, loadSession);
        }
      },
    },
  };

  return { commands };
}
