/**
 * utils.mjs — 文件操作工具集
 *
 * 提供 Agent 工具中 read_file / write_file / edit_file 的底层实现。
 * 所有函数接受 workdir 参数，无模块级状态，可在任意上下文复用。
 */

import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { resolve, relative, dirname } from "path";

// ── 路径安全检查 ──────────────────────────────────────────────────────────────
export function safePath(p, workdir) {
  const fullPath = resolve(workdir, p);
  const relPath  = relative(workdir, fullPath);
  if (relPath.startsWith("..") || relPath.startsWith("/") || relPath.startsWith("\\"))
    throw new Error(`Path escapes workspace: ${p}`);
  return fullPath;
}

// ── 文件读取 ──────────────────────────────────────────────────────────────────
export function readFile(path, limit, workdir) {
  try {
    const lines  = readFileSync(safePath(path, workdir), "utf-8").split("\n");
    const sliced = limit && limit < lines.length
      ? [...lines.slice(0, limit), `... (${lines.length - limit} more lines)`]
      : lines;
    return sliced.join("\n").slice(0, 50_000);
  } catch (e) { return `Error: ${e.message}`; }
}

// ── 文件写入 ──────────────────────────────────────────────────────────────────
export function writeFile(path, content, workdir) {
  try {
    const fullPath = safePath(path, workdir);
    mkdirSync(dirname(fullPath), { recursive: true });
    writeFileSync(fullPath, content, "utf-8");
    return `Wrote ${content.length} bytes to ${path}`;
  } catch (e) { return `Error: ${e.message}`; }
}

// ── 文件编辑 ──────────────────────────────────────────────────────────────────
export function editFile(path, oldText, newText, workdir) {
  try {
    const fullPath = safePath(path, workdir);
    const content  = readFileSync(fullPath, "utf-8");
    if (!content.includes(oldText)) return `Error: Text not found in ${path}`;
    writeFileSync(fullPath, content.replace(oldText, newText), "utf-8");
    return `Edited ${path}`;
  } catch (e) { return `Error: ${e.message}`; }
}
