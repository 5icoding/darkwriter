/**
 * cmd.mjs — Slash 命令系统
 *
 * 提供命令注册、调度和 AOP（面向切面）织入。
 * 命令的具体实现（run 函数）在 index.mjs 中通过闭包注入应用状态，
 * cmd 本身保持无状态，不依赖任何业务逻辑。
 *
 * AOP 术语映射：
 *   切点 (Pointcut)  — addPointcut() 声明哪些命令需要增强
 *   通知 (Advice)    — weave() 传入的 afterFn，命令执行后触发
 *   织入 (Weaving)   — weave()，运行时将通知包裹到切点命令上
 */

/** 退出信号：/exit 命令通过返回此 Symbol 通知主循环退出 */
export const EXIT_SIGNAL = Symbol("exit");

/** 未找到命令信号：与命令返回 undefined 区分 */
export const NOT_FOUND = Symbol("not_found");

const _commands  = new Map(); // name → { desc, run }
const _pointcuts = new Map(); // name → meta

// ── 命令注册 ──────────────────────────────────────────────────────────────────

/**
 * 注册命令
 * @param {string}   name  命令名（如 "/help"）
 * @param {string}   desc  描述文字，显示在 /help 中
 * @param {Function} run   执行函数 (history, args) => any
 */
export function register(name, desc, run) {
  _commands.set(name, { desc, run });
}

/** 获取单个命令 */
export function get(name) {
  return _commands.get(name);
}

/** 返回所有命令（Map，保持注册顺序） */
export function all() {
  return _commands;
}

// ── 调度 ──────────────────────────────────────────────────────────────────────

/**
 * 调度命令
 * @param {string}   input    用户输入（含 "/" 前缀）
 * @param {Array}    history  对话历史，透传给 run 函数
 * @returns {*} 命令返回值；未知命令返回 NOT_FOUND
 */
export async function dispatch(input, history) {
  const spaceIdx = input.indexOf(" ");
  const name = (spaceIdx === -1 ? input : input.slice(0, spaceIdx)).toLowerCase();
  const args = spaceIdx === -1 ? "" : input.slice(spaceIdx + 1);
  const cmd  = _commands.get(name);
  if (!cmd) return NOT_FOUND;
  return cmd.run(history, args);
}

// ── AOP ──────────────────────────────────────────────────────────────────────

/**
 * 声明切点
 * @param {string} cmdName  命令名
 * @param {object} meta     切点元数据（category / action 等）
 */
export function addPointcut(cmdName, meta) {
  _pointcuts.set(cmdName, meta);
}

/** 获取切点元数据 */
export function getPointcut(name) {
  return _pointcuts.get(name);
}

/**
 * 织入后置通知（必须在所有命令注册完成后调用）
 * @param {Function} afterFn  (cmdName) => Promise<void>
 */
export function weave(afterFn) {
  for (const [name, cmd] of _commands) {
    if (!_pointcuts.has(name)) continue;
    const original = cmd.run;
    cmd.run = async (...args) => {
      const result = await original(...args);
      await afterFn(name); // 后置通知
      return result;        // 透传返回值（如 EXIT_SIGNAL）
    };
  }
}
