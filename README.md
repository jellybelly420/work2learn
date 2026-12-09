# work2learn

wen u work wen u learn —— 把你每天“看不懂、点了翻译”的英文，变成第二天的生词卡和一节英语口语课。

![今日记录](docs/today.png)

## 它做三件事

1. **自动记录你翻译过的内容**（Chrome 插件，只在你主动翻译时记录）
   - X/Twitter 的“翻译帖子”、Gmail 的“翻译邮件”、LinkedIn/Reddit 等网站上任何“Translate / 翻译”按钮
   - 沉浸式翻译（Immersive Translate）翻出来的段落（按原文/译文成对保存）
   - Chrome 自带的“翻译成中文”
   - 其他情况：选中文字 → 右键“Work2Learn：记录这段（我看不懂）”，或按 `Alt+Shift+S`
2. **生词背诵**：一键让 Claude 从当天的记录里挑出值得学的词和短语（带音标、语境释义、原文例句），用间隔重复（SM-2）每天安排复习。键盘操作：空格看答案，1–4 打分。
3. **英语陪练**：一节约 60 分钟的一对一口语课，老师围绕你当天读过的内容和正在背的词展开：热身 → 讲懂材料并让你复述 → 和外国团队沟通的角色扮演 → 用新词造句 → 总结。老师每句话都很短，逼你多说；你说得不自然时会先给一句 `✏️ Better:` 的改写。支持 🎤 语音输入和朗读老师的话（也可用 macOS 听写：连按两下 Fn）。课程结束后生成中文反馈，并把课上的新词加入生词本。

| 生词背诵 | 英语陪练 |
|---|---|
| ![](docs/review.png) | ![](docs/lesson.png) |

## 安装（macOS + Chrome）

1. 下载本仓库（Code → Download ZIP 并解压，或 `git clone`）。
2. Chrome 打开 `chrome://extensions`，右上角打开“开发者模式”。
3. 点“加载已解压的扩展程序”，选择仓库里的 `extension` 文件夹。
4. 点工具栏上的 W 图标打开学习页 → “设置”里填入 Claude API Key（在 [console.anthropic.com](https://console.anthropic.com) 创建），以及你的研究领域。
5. 已经打开的网页需要刷新一次，插件才会开始记录。

图标上的数字是今天的记录条数。

## 隐私

- 所有记录、生词、课程都保存在本机浏览器（`chrome.storage.local`），不上传到任何服务器。
- 只有你点“抽取生词”或上课时，相关文字才会发送给 Claude API。
- API Key 只存在本机；“导出数据”时不会导出 Key。

## 费用

默认模型是 Claude Opus 5.5（效果最好）。可在设置里换成 Sonnet 5.5 或 Haiku 5.5 来省钱。陪练开启了提示缓存，长对话中重复的上下文按缓存价计费。

## 开发

```bash
npm install
npm test            # 单元测试 + 在真实 Chrome 里加载插件的端到端测试
npm run vendor      # 升级 @anthropic-ai/sdk 后重新打包 extension/vendor/anthropic.js
```

端到端测试（`tests/e2e`）会启动一个本地网页服务器和一个假的 Claude API，用模拟 X、Gmail、沉浸式翻译、Chrome 翻译的页面验证记录功能，然后走一遍“抽词 → 背诵 → 上课 → 总结”的完整流程。默认使用 Playwright 的 Chromium（先运行 `npx playwright-core install chromium`），也可用 `CHROME_PATH` 指定 Chrome for Testing。正式版 Google Chrome 不能用命令行加载插件，所以不能用于测试。

### 结构

```
extension/
  content.js        在网页里检测“翻译”动作并记录
  lib/text.js       原文/译文识别的纯函数（与站点无关）
  background.js     保存记录、右键菜单、快捷键、角标
  lib/store.js      本地存储
  lib/srs.js        间隔重复算法
  lib/prompts.js    给 Claude 的提示词与输出格式
  lib/ai.js         调用 Claude（官方 SDK）
  app/              学习页（今日记录 / 生词背诵 / 英语陪练 / 历史 / 设置）
```
