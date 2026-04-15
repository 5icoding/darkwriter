# darkwriter
A dark expression tool for developing intelligence

2026-04-04 AM 10:00:00
Slash 命令系统
   - /help       列出所有命令
   - /todo       查看任务列表
   - /add-task   添加任务（自动编号）
   - /finish-task 交互选择 → 标记完成
   - /remove-task 交互选择 → 删除并重新编号
   - /clear      清除对话历史
   - /model      显示模型和工作目录
   - /history    显示对话轮数
   - /login      打开浏览器登录，轮询获取 session_id
   - /logout     清除本地 session
   - /whoami     显示当前登录用户
   - /exit       退出程序
开始darkwriter的开发

2026-04-05 PM 13:50:00
建立 plugins 插件目录结构：最终目录结构
```text
src/
├── index.mjs              # 应用入口
└── plugins/               # 插件集合
    ├── trainKey/
    ├── trainWord/
    └── trainSentence/
```

2026-04-06 PM 13:30
建立 core 模块，重构 index.mjs 最终目录结构
```text
src/
├── index.mjs              # 应用入口
├── core/                  # 核心框架
│   ├── cmd.mjs            # 命令解析
│   └── pluginManager.mjs  # 插件管理器
└── plugins/               # 插件集合
    ├── trainKey/
    ├── trainWord/
    └── trainSentence/
```

2026-04-08 AM 10:00:00
提交第一个版本，控制台命令行操作，/help 能看到帮助信息。有许多插件可以提供选择。

2026-04-12 PM 10:00:00
致敬 HackingTool 的启动界面，首页显示系统信息、版本号、状态、提示符，二级页面支持数字快捷键导航。选中具体功能后，显示功能说明、使用示例、快捷键。

2026-04-13 PM 10:00:00
增加了/plugin 命令，可以查看当前加载的插件列表。
增加了 插件管理器，插件加载、卸载、启用、禁用、列表。

2026-04-14 PM 10:00:00
增加了 扩展插件编写规范和最小插件测试运行框架，插件hello。

2026-04-15 PM 10:00:00
编写插件市场，支持插件搜索、安装、卸载、启用、禁用、列表。





