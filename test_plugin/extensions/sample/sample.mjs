/**
 * sample.mjs — 最小扩展插件示例
 *
 * 提供命令：
 *   /sample [消息]   — 回显输入内容，演示最基本的命令注册
 */

export function register(ctx) {
  return {
    commands: {
      "/sample": {
        desc: "示例命令：回显输入内容",
        run: async (_, args) => {
          const msg = args.trim() || "你好，这是 sample 插件的默认回复！";
          console.log(`[sample] ${msg}`);
        }
      }
    },

    onStart: async () => {
      // 启动钩子：程序加载本插件后自动执行
      // 此处留空，作为示例占位
    }
  };
}
