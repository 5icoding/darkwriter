/**
 * config.mjs — 运行时配置管理（单一职责）
 *
 * 职责：
 *   - 以 env.mjs 加载的结果为初始值，维护运行时可变配置
 *   - 提供 init / get / setModel / reload 接口
 *   - model 字段可在运行时通过 /model 命令覆盖
 *   - reload() 重新读取 .env，更新 model（仅限未被手动覆盖时）
 *
 * 与 env.mjs 的分工：
 *   env.mjs     — 纯 I/O：读取文件、返回数据（无状态）
 *   config.mjs  — 状态管理：持有并暴露运行时配置（有状态）
 */

import { loadConfig, validateConfig } from "./env.mjs";

let _cfg = null;

/**
 * 初始化配置（程序启动时调用一次）。
 * 从 .env 加载后校验必填项，校验失败则退出进程。
 * @returns {{ model, apiKey, backendUrl, workdir }}
 */
export function initConfig() {
  _cfg = loadConfig();
  validateConfig(_cfg);
  return _cfg;
}

/**
 * 获取当前配置对象（引用，外部可直接修改 model 字段）。
 */
export function getConfig() {
  if (!_cfg) throw new Error("config not initialized. Call initConfig() first.");
  return _cfg;
}

/**
 * 运行时覆盖模型（/model <id> 命令使用）。
 * @param {string} model
 */
export function setModel(model) {
  getConfig().model = model;
}

/**
 * 从 .env 重新加载配置并更新 model（/model reload 命令使用）。
 * apiKey / backendUrl / workdir 不会被覆盖（运行时不变）。
 * @returns {string} 重载后的 model 值
 */
export function reloadModel() {
  const fresh = loadConfig();
  getConfig().model = fresh.model;
  return fresh.model;
}
