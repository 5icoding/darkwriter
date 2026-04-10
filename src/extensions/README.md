# 扩展插件目录 (Extensions)

此目录用于存放**第三方开发者**编写的扩展插件。
程序自带的内置插件位于 `src/plugins/`。

---

## 加载规则

- 内置插件（`src/plugins/`）优先加载
- 扩展插件（`src/extensions/`）在内置之后加载
- 同名命令以后加载者覆盖（扩展可覆盖内置命令）
- 扩展插件加载失败只输出警告，不影响主程序运行

---

## 创建一个扩展插件

### 目录结构

```
src/extensions/
└── my-plugin/
    ├── plugin.json     ← 插件描述文件（必须）
    └── my-plugin.mjs   ← 插件入口（必须）
```

### plugin.json 格式

```json
{
  "name": "my-plugin",
  "displayName": "我的插件",
  "description": "插件功能描述",
  "version": "1.0.0",
  "author": "开发者名称",
  "entry": "my-plugin.mjs",
  "dataMode": "local",
  "dataSource": "无",
  "usage": "/my-cmd <参数>",
  "pointcuts": {
    "/my-cmd": { "category": "custom", "action": "my-cmd" }
  }
}
```

### 插件入口格式

```js
// my-plugin.mjs
export function register(ctx) {
  // ctx 包含：config / loadSession / saveSession / clearSession / rl / getAgentTools

  const commands = {
    "/my-cmd": {
      desc: "命令描述，显示在 /help 中",
      run: async (_, args) => {
        console.log(`执行：${args}`);
      },
    },
  };

  // 可选：启动钩子（程序启动时自动执行）
  async function onStart() {
    // 初始化逻辑
  }

  // 可选：注册 AI agent 工具（/chat 中 AI 可调用）
  const agentTools = {
    tools: [
      {
        name: "my_tool",
        description: "工具描述",
        input_schema: {
          type: "object",
          properties: { param: { type: "string" } },
          required: ["param"],
        },
      },
    ],
    handlers: {
      my_tool: async (input) => `结果：${input.param}`,
    },
  };

  return { commands, onStart, agentTools };
}
```

### ctx 可用字段

| 字段 | 类型 | 说明 |
|------|------|------|
| `config` | object | 运行时配置 `{ model, apiKey, backendUrl, workdir }` |
| `loadSession` | function | 读取本地 session |
| `saveSession` | function | 写入本地 session |
| `clearSession` | function | 清除本地 session |
| `rl` | readline.Interface | 共享输入流，用于交互式命令 |
| `getAgentTools` | function | `() => { tools, handlers }` 获取已注册的 agent 工具 |
