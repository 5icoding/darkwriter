/**
 * system.mjs — 系统插件
 *
 * 提供三组内置命令：
 *   system 组：/help  /clear
 *   auth   组：/login  /logout  /whoami
 *   process组：/exit
 *
 * ctx 注入的依赖：
 *   loadSession  读取本地 session
 *   saveSession  写入本地 session
 *   clearSession 清除本地 session
 *   config       完整配置对象 { model, apiKey, backendUrl, workdir }
 *   db           better-sqlite3 实例（读取 versions 表）
 *
 * execAsync 由本插件自持（ISP）
 */

import chalk from "chalk";
import { exec } from "child_process";
import { promisify } from "util";
import * as cmd from "../../core/cmd.mjs";
import { getMetadata } from "../../core/pluginManager.mjs";

const execAsync = promisify(exec);

export function register({ loadSession, saveSession, clearSession, config, db }) {
  const { backendUrl } = config;
  const commands = {

    // ── system 组 ──────────────────────────────────────────────────────────────
    "/help": {
      desc: "显示所有可用命令",
      run: () => {
        // 构建 命令名 → { type, plugin } 映射
        const cmdInfo = new Map();
        for (const [pluginName, { meta, type }] of getMetadata()) {
          const cmdField = meta.cmd
            ? (Array.isArray(meta.cmd) ? meta.cmd : [meta.cmd])
            : [];
          const names = [
            ...Object.values(meta.groups ?? {}).flat(),
            ...cmdField,
          ];
          for (const c of names) cmdInfo.set(c, { type, plugin: pluginName });
        }

        const systemFirst = []; // system 插件命令（排最前）
        const systemOther = []; // 其他内置插件命令
        const user        = []; // 扩展插件命令

        for (const [name, { desc }] of cmd.all()) {
          const info = cmdInfo.get(name);
          if (info?.type === "extension") {
            user.push([name, desc]);
          } else if (info?.plugin === "system") {
            systemFirst.push([name, desc]);
          } else {
            systemOther.push([name, desc]);
          }
        }

        console.log(chalk.bold("\n系统命令："));
        for (const [name, desc] of [...systemFirst, ...systemOther]) {
          console.log(`  ${chalk.cyan(name.padEnd(18))} ${desc}`);
        }
        if (user.length) {
          console.log(chalk.bold("\n用户命令："));
          for (const [name, desc] of user) {
            console.log(`  ${chalk.cyan(name.padEnd(18))} ${desc}`);
          }
        }
        console.log();
      },
    },

    "/clear": {
      desc: "清除对话历史（任务列表保留）",
      run: () => {
        console.log(chalk.gray("（/chat 对话历史请使用 /chat clear）\n"));
      },
    },

    // ── auth 组 ────────────────────────────────────────────────────────────────
    "/login": {
      desc: "打开浏览器登录，session 保存到本地",
      run: async () => {
        let token;
        try {
          const res = await fetch(`${backendUrl}/auth/init`);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          ({ token } = await res.json());
        } catch (e) {
          console.log(chalk.red(`ERROR: 无法连接后端 ${backendUrl} — ${e.message}`));
          console.log(chalk.gray("请先启动后端：cd backend && npm run dev\n"));
          return;
        }

        const loginUrl = `${backendUrl}/auth/login?token=${token}`;
        const openCmd  =
          process.platform === "win32"  ? `start "" "${loginUrl}"` :
          process.platform === "darwin" ? `open "${loginUrl}"` :
          `xdg-open "${loginUrl}"`;
        try { await execAsync(openCmd); } catch {}
        console.log(chalk.cyan(`\n已打开登录页：${loginUrl}`));
        console.log(chalk.gray("在浏览器中输入用户名和密码...\n"));

        const TIMEOUT = 180;
        for (let i = 0; i < TIMEOUT; i++) {
          await new Promise((r) => setTimeout(r, 1000));
          try {
            const res  = await fetch(`${backendUrl}/auth/poll/${token}`);
            const data = await res.json();
            if (data.status === "pending") {
              if (i > 0 && i % 15 === 0)
                console.log(chalk.gray(`等待登录... (${TIMEOUT - i}s 后超时)`));
              continue;
            }
            if (data.status === "ok") {
              saveSession({ session_id: data.session_id, username: data.username, loginAt: new Date().toISOString() });
              console.log(chalk.green(`✓ 登录成功！欢迎，${data.username}\n`));
            } else {
              console.log(chalk.red("ERROR: 登录失败\n"));
            }
            return;
          } catch {}
        }
        console.log(chalk.red("ERROR: 登录超时，请重新运行 /login\n"));
      },
    },

    "/logout": {
      desc: "退出登录，清除本地 session",
      run: () => {
        clearSession();
        console.log(chalk.gray("已退出登录。\n"));
      },
    },

    "/whoami": {
      desc: "显示当前登录用户",
      run: () => {
        const s = loadSession();
        if (s?.username) {
          console.log(chalk.green(`\n当前用户：${s.username}`));
          console.log(chalk.gray(`登录时间：${s.loginAt}\n`));
        } else {
          console.log(chalk.gray("\n未登录。输入 /login 进行登录。\n"));
        }
      },
    },

    // ── process 组 ────────────────────────────────────────────────────────────
    "/exit": {
      desc: "退出程序",
      run: async () => cmd.EXIT_SIGNAL,
    },

    "/quit": {
      desc: "退出程序（同 /exit）",
      run: async () => cmd.EXIT_SIGNAL,
    },

    // ── version 组 ────────────────────────────────────────────────────────────
    "/version": {
      desc: "显示当前版本信息",
      run: () => {
        let rows = [];
        try {
          rows = db.prepare("SELECT version, released_at, notes FROM versions ORDER BY id DESC").all();
        } catch (e) {
          console.log(chalk.red(`\nERROR: 读取版本信息失败：${e.message}\n`));
          return;
        }
        if (rows.length === 0) {
          console.log(chalk.gray("\n暂无版本记录。\n"));
          return;
        }
        const current = rows[0];
        console.log(chalk.bold("\n版本信息"));
        console.log(chalk.gray("─".repeat(44)));
        console.log(`  当前版本  ${chalk.cyan(current.version)}`);
        console.log(`  发布时间  ${chalk.gray(current.released_at)}`);
        if (current.notes) console.log(`  说明      ${chalk.gray(current.notes)}`);
        if (rows.length > 1) {
          console.log(chalk.bold("\n历史版本："));
          for (const r of rows.slice(1)) {
            console.log(`  ${chalk.gray(r.version.padEnd(10))}${chalk.gray(r.released_at.padEnd(14))}${chalk.gray(r.notes ?? "")}`);
          }
        }
        console.log();
      },
    },

    "/update": {
      desc: "检查并更新程序",
      run: () => {
        console.log(chalk.yellow("\n在建设中......\n"));
      },
    },
  };

  return { commands };
}
