/**
 * env.mjs — 环境配置加载与校验（单一职责）
 *
 * 将 .env 文件读取、默认值填充、必填校验统一封装，
 * 供 index.mjs 在启动时调用，以及 /model reload 在运行时重新加载。
 *
 * 导出：
 *   loadConfig()     — 读取 .env（每次调用都会重新解析），返回配置对象
 *   validateConfig() — 校验必填项，不满足则打印错误并退出进程
 *
 * 配置结构：
 *   {
 *     model:      string   — Anthropic 模型 ID（可运行时覆盖）
 *     apiKey:     string   — Anthropic API 密钥
 *     backendUrl: string   — 后端服务地址
 *     workdir:    string   — 工作目录（process.cwd()，启动后不变）
 *   }
 */

import dotenv from "dotenv";
import { join, dirname } from "path";
import { readSync } from "fs";

/**
 * 解析 .env 文件路径。
 * SEA 打包后 process.execPath 指向 exe 本身，优先从 exe 所在目录读取，
 * 开发模式下回退到 process.cwd()（两者通常相同）。
 */
function resolveEnvPath() {
  try {
    return join(dirname(process.execPath), ".env");
  } catch {
    return ".env";
  }
}

/**
 * 读取 .env 并返回配置对象。
 * override: true 确保每次调用都以文件内容覆盖已有的 process.env，
 * 支持运行时 /model reload 重新读取修改后的 .env。
 */
export function loadConfig() {
  const envPath = resolveEnvPath();
  // 先尝试 exe 目录，再回退到 cwd（开发模式兼容）
  const result = dotenv.config({ path: envPath, override: true });
  if (result.error) {
    dotenv.config({ override: true });
  }
  return {
    model:      process.env.ANTHROPIC_MODEL_ID || "claude-opus-4-6",
    apiKey:     process.env.ANTHROPIC_API_KEY  ?? "",
    backendUrl: process.env.BACKEND_URL        || "",
    workdir:    process.cwd(),
  };
}

/**
 * 校验配置必填项。
 * 不满足时向 stderr 输出提示，暂停等待按键后退出（避免双击窗口瞬间关闭）。
 * @param {ReturnType<loadConfig>} cfg
 */
export function validateConfig(cfg) {
  const errors = [];
  if (!cfg.apiKey) {
    errors.push("  ANTHROPIC_API_KEY=sk-ant-...   # Anthropic API 密钥");
  }
  if (!cfg.backendUrl) {
    errors.push("  BACKEND_URL=http://localhost:3000   # 后端服务地址");
  }
  if (errors.length > 0) {
    console.error("\n[错误] .env 配置缺失，请在 light-writer.exe 同目录下创建 .env 文件并填写：\n");
    errors.forEach(e => console.error(e));
    console.error("\n按 Enter 键退出...");
    // 等待用户按键，避免控制台窗口瞬间关闭
    try {
      readSync(0, Buffer.alloc(1), 0, 1);
    } catch { /* 非 tty 环境跳过 */ }
    process.exit(1);
  }
}
