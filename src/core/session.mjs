/**
 * session.mjs — Session 管理（单一职责）
 *
 * 封装本地 session 文件的读写操作。
 * 高层模块（index.mjs、插件）通过此模块的接口访问 session，
 * 不直接依赖 fs/path/os（依赖倒置原则）。
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { isSea } from "node:sea";

const SESSION_DIR = isSea()
  ? join(dirname(process.execPath), "data")
  : join(dirname(fileURLToPath(import.meta.url)), "..", "data");
const SESSION_FILE = join(SESSION_DIR, "session.json");

export function loadSession() {
  try {
    if (existsSync(SESSION_FILE)) return JSON.parse(readFileSync(SESSION_FILE, "utf-8"));
  } catch {}
  return null;
}

export function saveSession(data) {
  mkdirSync(SESSION_DIR, { recursive: true });
  writeFileSync(SESSION_FILE, JSON.stringify(data, null, 2), "utf-8");
}

export function clearSession() {
  try { writeFileSync(SESSION_FILE, "{}", "utf-8"); } catch {}
}
