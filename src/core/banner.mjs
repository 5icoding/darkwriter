/**
 * banner.mjs — 启动横幅渲染（纯展示，无业务逻辑）
 *
 * 导出：
 *   showMainBanner({ config, session, version, categories })
 *   showSubMenu({ category })
 *
 * category 结构：
 *   { num, icon, name, direct, items: [{ num, label, desc, command }] }
 */

import chalk from 'chalk';
import os    from 'os';

// ── ASCII art（硬编码，无需 figlet 依赖）──────────────────────────────────
const ART_RAW = [
  '██╗     ██╗ ██████╗ ██╗  ██╗████████╗',
  '██║     ██║██╔════╝ ██║  ██║╚══██╔══╝',
  '██║     ██║██║  ███╗███████║   ██║   ',
  '██║     ██║██║   ██║██╔══██║   ██║   ',
  '███████╗██║╚██████╔╝██║  ██║   ██║   ',
  '╚══════╝╚═╝ ╚═════╝ ╚═╝  ╚═╝   ╚═╝   ',
  '██╗    ██╗██████╗ ██╗████████╗███████╗██████╗ ',
  '██║    ██║██╔══██╗██║╚══██╔══╝██╔════╝██╔══██╗',
  '██║ █╗ ██║██████╔╝██║   ██║   █████╗  ██████╔╝',
  '██║███╗██║██╔══██╗██║   ██║   ██╔══╝  ██╔══██╗',
  '╚███╔███╔╝██║  ██║██║   ██║   ███████╗██║  ██║',
  ' ╚══╝╚══╝ ╚═╝  ╚═╝╚═╝   ╚═╝   ╚══════╝╚═╝  ╚═╝',
];
const ART_WIDTH = Math.max(...ART_RAW.map(l => l.length));

// ── 工具函数 ───────────────────────────────────────────────────────────────

/** 去掉 ANSI 码后的视觉列宽（CJK 字符占 2 列）*/
function visLen(s) {
  const bare = s.replace(/\x1b\[[0-9;]*m/g, '');
  const cjk  = (bare.match(/[\u1100-\u115F\u2E80-\u303E\u3040-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60]/g) || []).length;
  return bare.length + cjk; // CJK chars: .length counts 1, display is 2 → add 1 each
}

/** 按视觉长度右填充空格 */
function padEndVis(s, len) {
  return s + ' '.repeat(Math.max(0, len - visLen(s)));
}

function nowString() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}  ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function platformName() {
  if (process.platform === 'win32')  return 'Windows';
  if (process.platform === 'darwin') return 'macOS';
  return 'Linux';
}

function infoRow(key, value) {
  // 目标视觉宽度 6：CJK 2字符自然达到（2×2=4 视觉 + padEnd(4) 补2空格）
  // ASCII key（如 Node）需额外补空格以对齐 ›
  const padding = ' '.repeat(Math.max(0, 6 - visLen(key)));
  return `${chalk.gray(key + padding)}  ${chalk.gray('›')}  ${value}`;
}

// ── 主横幅 ─────────────────────────────────────────────────────────────────

export function showMainBanner({ config, session, version, categories }) {
  const username = session?.username ?? '游客';

  const infoLines = [
    infoRow('模型', chalk.white(config.model)),
    infoRow('用户', chalk.white(username)),
    infoRow('后端', chalk.white(config.backendUrl)),
    infoRow('会话', chalk.white(nowString())),
    '',
    infoRow('平台', chalk.white(platformName())),
    infoRow('架构', chalk.white(os.arch())),
    infoRow('Node', chalk.white(process.version)),
    infoRow('状态', chalk.greenBright('✓ 就绪')),
    '',
    chalk.gray('"每一行代码都是进步。"'),
  ];

  console.log('\n' + chalk.magentaBright(`[ Light Writer ${version} ]`));

  const rows = Math.max(ART_RAW.length, infoLines.length);
  for (let i = 0; i < rows; i++) {
    const art  = chalk.greenBright((ART_RAW[i] ?? '').padEnd(ART_WIDTH));
    const info = infoLines[i] ?? '';
    console.log(art + '   ' + info);
  }

  console.log('\n' + chalk.gray('─'.repeat(72)));

  _showCategoryMenu(categories);

  console.log(chalk.gray('/help 帮助   /login 登录   /exit 或 /quit 退出'));
}

// ── 分类菜单（内部） ───────────────────────────────────────────────────────

function _formatCatItem(cat) {
  const num   = chalk.gray(String(cat.num).padStart(2));
  const name  = chalk.cyanBright(cat.name);
  const empty = cat.items.length === 0 ? chalk.gray('（暂无）') : '';
  return `${num}  ${cat.icon}  ${name}${empty}`;
}

function _showCategoryMenu(categories) {
  const mg    = s => chalk.magentaBright(s);
  const title = '─────────────── 选择分类 ───────────────';
  console.log(mg(title));

  // 2 列：左列 index 0..half-1，右列 index half..end
  const half = Math.ceil(categories.length / 2);
  for (let i = 0; i < half; i++) {
    const left  = categories[i];
    const right = categories[i + half];
    const ls    = left  ? padEndVis('  ' + _formatCatItem(left),  36) : ' '.repeat(36);
    const rs    = right ? '  ' + _formatCatItem(right) : '';
    console.log(ls + rs);
  }
  console.log();
}

// ── 子菜单 ─────────────────────────────────────────────────────────────────

export function showSubMenu({ category }) {
  const { name, items } = category;
  const LINE = 66;

  console.log('\n' + chalk.magentaBright(
    `──── ${name} ` + '─'.repeat(Math.max(0, LINE - visLen(name) - 5))
  ));
  console.log(chalk.gray('             Available Tools') + '\n');

  if (items.length === 0) {
    console.log(chalk.gray('  （该分类暂无已安装的工具模块）\n'));
  } else {
    // 表头：No. | 工具名称 | 命令 | 说明
    console.log(chalk.gray(
      '  ' + 'No.'.padEnd(6) + padEndVis('工具名称', 16) + padEndVis('命令', 20) + '说明'
    ));
    console.log(chalk.gray('  ' + '─'.repeat(LINE)));
    for (const item of items) {
      const num  = chalk.white(String(item.num).padStart(4));
      const lbl  = chalk.cyanBright(padEndVis(item.label, 16));
      const cmd  = chalk.magentaBright(padEndVis(item.command, 20));
      const desc = chalk.gray(item.desc ?? '');
      console.log(`  ${num}   ${lbl} ${cmd} ${desc}`);
    }
    console.log();
  }

  console.log('  ' + chalk.magentaBright('/99') + '  ' + chalk.gray('返回主菜单') + '\n');
  console.log(chalk.gray('/help  /q 退出  /99 返回'));
}
