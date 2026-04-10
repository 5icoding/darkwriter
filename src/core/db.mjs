/**
 * db.mjs — SQLite 数据库初始化（单一职责）
 *
 * 职责：
 *   - 打开/创建 data/data.db（SEA 模式：exe 同级 data/；开发模式：src/data/）
 *   - 建表（todos / versions）并写入初始版本记录
 *   - 导出单例 db 供注入
 *
 * 打包说明：
 *   · better-sqlite3 的 .node 二进制由 embedNativePlugin 内嵌，无需外部文件
 *   · data.db 首次运行时由本文件自动创建，无需外部 .db 文件
 */

import Database from "better-sqlite3";
import { mkdirSync, writeFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { isSea } from "node:sea";
import { initialDb } from "../generated/initial-db.mjs";

// SEA 模式：数据目录与 exe 同级；开发模式：相对源码目录
const DB_DIR = isSea()
  ? join(dirname(process.execPath), "data")
  : join(dirname(fileURLToPath(import.meta.url)), "..", "data");
const DB_FILE = join(DB_DIR, "data.db");

mkdirSync(DB_DIR, { recursive: true });

// 首次运行时从内嵌模板提取初始数据库（仅当文件不存在时写入）
if (initialDb && !existsSync(DB_FILE)) {
  writeFileSync(DB_FILE, initialDb);
}

const db = new Database(DB_FILE);

db.exec(`
  CREATE TABLE IF NOT EXISTS todos (
    id     INTEGER PRIMARY KEY AUTOINCREMENT,
    text   TEXT    NOT NULL,
    status TEXT    NOT NULL DEFAULT 'pending'
  )
`);

db.exec(`
  CREATE TABLE IF NOT EXISTS versions (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    version     TEXT    NOT NULL,
    released_at TEXT    NOT NULL,
    notes       TEXT
  )
`);

// 首次运行时写入初始版本
const versionCount = db.prepare("SELECT COUNT(*) AS cnt FROM versions").get().cnt;
if (versionCount === 0) {
  db.prepare("INSERT INTO versions (version, released_at, notes) VALUES (?, ?, ?)").run(
    "1.0.0",
    "2026-04-08",
    "初始版本：SQLite 本地存储、扩展插件体系、AI 对话、任务管理、控制台主题"
  );
}

export default db;
