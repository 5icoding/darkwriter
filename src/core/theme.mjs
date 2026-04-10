/**
 * theme.mjs — 全局控制台主题单例
 *
 * 导出 t（语义色彩函数对象），各插件用 t.primary() 代替 chalk.cyan()。
 * apply(colors) 在运行时切换调色板，所有后续 t.* 调用立即生效。
 *
 * 语义角色：
 *   primary   — 主色调（命令名、交互提示）
 *   secondary — 次色调（标签、修饰）
 *   success   — 成功 / 已完成
 *   warning   — 警告 / 注意
 *   error     — 错误 / 失败
 *   info      — 普通信息
 *   muted     — 弱化 / 说明文字
 */

import chalk from "chalk";

// 默认调色板（One Dark Pro）
let _palette = {
  primary:   "#61AFEF",
  secondary: "#C678DD",
  success:   "#98C379",
  warning:   "#E5C07B",
  error:     "#E06C75",
  info:      "#ABB2BF",
  muted:     "#5C6370",
};

let _name = "one-dark";

/** 切换调色板 */
export function apply(name, colors) {
  _name    = name;
  _palette = { ..._palette, ...colors };
}

/** 当前主题名 */
export function currentName() { return _name; }

/** 语义色彩函数，读取 _palette 的最新值（运行时即时生效） */
export const t = {
  primary:      (s) => chalk.hex(_palette.primary)(s),
  secondary:    (s) => chalk.hex(_palette.secondary)(s),
  success:      (s) => chalk.hex(_palette.success)(s),
  warning:      (s) => chalk.hex(_palette.warning)(s),
  error:        (s) => chalk.hex(_palette.error)(s),
  info:         (s) => chalk.hex(_palette.info)(s),
  muted:        (s) => chalk.hex(_palette.muted)(s),

  primaryBold:  (s) => chalk.bold.hex(_palette.primary)(s),
  successBold:  (s) => chalk.bold.hex(_palette.success)(s),
  warningBold:  (s) => chalk.bold.hex(_palette.warning)(s),
  errorBold:    (s) => chalk.bold.hex(_palette.error)(s),
  bold:         (s) => chalk.bold(s),

  /** 色块预览（用于主题展示） */
  swatch:       (hex) => chalk.bgHex(hex)("   ") + " " + chalk.hex(hex)(hex),
};
