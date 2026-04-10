/**
 * aop.mjs — AOP 后置通知工厂（单一职责）
 *
 * 封装"命令执行后向后端上报操作记录"的逻辑，
 * 与主程序入口解耦（依赖倒置：index.mjs 依赖此抽象，而非直接实现 fetch 逻辑）。
 *
 * 使用方式：
 *   import { createAdvice } from "./core/aop.mjs";
 *   cmd.weave(createAdvice({ backendUrl, loadSession }));
 */

import * as cmd from "./cmd.mjs";

/**
 * 创建后置通知函数
 * @param {object}   ctx
 * @param {string}   ctx.backendUrl   后端地址
 * @param {Function} ctx.loadSession  读取本地 session
 * @returns {Function} afterAdvice(cmdName: string) => Promise<void>
 */
export function createAdvice({ backendUrl, loadSession }) {
  return async function afterAdvice(cmdName) {
    const session = loadSession();
    if (!session?.session_id) return;

    const point = cmd.getPointcut(cmdName);
    if (!point) return;

    try {
      await fetch(`${backendUrl}/actions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-session-id": session.session_id },
        body: JSON.stringify({ category: point.category, action: point.action }),
      });
    } catch {}

    if (cmdName === "/exit") {
      try {
        await fetch(`${backendUrl}/users/status`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", "x-session-id": session.session_id },
          body: JSON.stringify({ status: "offline" }),
        });
      } catch {}
    }
  };
}
