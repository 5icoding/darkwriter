#!/usr/bin/env node
/**
 * build-zip.mjs — 打包发布 zip
 *
 * 将 dist/ 中的发布文件打包为 light-writer.zip，供服务器分发。
 * 包含：light-writer.exe + extensions/
 * 不含：.env（由用户安装时填写）、bundle.cjs、sea-prep.blob 等构建产物
 *
 * 用法：npm run build:zip
 * 前提：先执行 npm run build:exe 生成 dist/light-writer.exe
 */

import { existsSync } from "fs";
import { execSync }   from "child_process";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIST      = join(__dirname, "dist");
const EXE       = join(DIST, "light-writer.exe");
const EXT       = join(DIST, "extensions");
const ZIP       = join(DIST, "light-writer.zip");

if (!existsSync(EXE)) {
  console.error("错误：dist/light-writer.exe 不存在，请先执行 npm run build:exe");
  process.exit(1);
}

// 删除旧 zip
const rmOld = existsSync(ZIP)
  ? `if (Test-Path '${ZIP}') { Remove-Item '${ZIP}' }; `
  : "";

// 构建压缩项列表
const items = [EXE, ...(existsSync(EXT) ? [EXT] : [])];
const itemsPs = items.map(p => `'${p}'`).join(",");

const psCmd = `${rmOld}Compress-Archive -Path @(${itemsPs}) -DestinationPath '${ZIP}'`;

console.log("正在打包 dist/light-writer.zip ...");
console.log(`  包含：light-writer.exe${existsSync(EXT) ? " + extensions/" : ""}`);

execSync(`powershell -NoProfile -Command "${psCmd}"`, { stdio: "inherit" });

console.log(`\n✓ 发布包已生成 → dist/light-writer.zip`);
console.log("  上传此文件到服务器供 install.ps1 下载\n");
