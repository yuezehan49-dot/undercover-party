<p align="center"><img src="public/icons/logo-mark.svg" width="88" alt="卧底派对侦探标志"></p>
<h1 align="center">卧底派对 · Undercover Party</h1>
<p align="center"><b>简体中文</b> · <a href="README.en.md">English</a></p>
<p align="center">一个人也能开桌的网页版「谁是卧底」。散场前，侦探会翻出你说过的那句话。</p>
<p align="center">Next.js 16 · React 19 · TypeScript · Tailwind CSS 4 · <a href="LICENSE">MIT</a></p>

[快速试玩](#快速试玩) · [怎么玩](#怎么玩) · [项目结构](#项目结构) · [开发与验证](#开发与验证) · [运行边界](#运行边界)

> 2 号说「仔细观察，汤色偏深。」4 号却说「嗯，泡开后颜色很清淡。」你拿到的是红茶。这一票投给谁？

| 一人开桌 | 轮流描述 | 投出一票 | 侦探结案 |
|:---:|:---:|:---:|:---:|
| ![首页](docs/media/home.jpg) | ![红茶局牌桌](docs/media/table.jpg) | ![选择投票对象](docs/media/vote.jpg) | ![本局证词与破绽](docs/media/case.jpg) |

这四张图来自同一次本地试玩。点开图片可以对照原话，看看侦探为什么选了 4 号。

## 快速试玩

准备 Node.js 22.13 或更高版本和 npm。推荐使用支持符号链接的 macOS 或 Linux 环境。下载仓库并进入根目录，首次安装依赖时需要能访问 npm 或已有完整缓存。

```sh
npm ci
bash docs/demo/playtest.sh
```

脚本使用 Bash 和 `lsof` 检查 3000 端口。在同一台电脑上打开 [本机试玩页](http://127.0.0.1:3000)，点击 **立即开玩（和 AI 玩一局）**。看到自己的秘密词和另外五个座位就能开始。按 Ctrl+C 停服。端口被占用时可运行 `npm run dev -- -H 127.0.0.1 -p 3001` 并访问同一主机的 3001 端口。

## 怎么玩

1. **入座**　沿用预填昵称即可单人开局。也可选 **邀请好友**，在同一可访问的服务中通过 **输入房码** 加入。支持 4–8 个座位，开局时由机器人补位。
2. **藏词**　轮到你时用一句话描述手牌，避开原词。旁边有人时点 **遮挡防偷看**。点击 **Aa 大字** 可切换高对比主题。
3. **找不同**　听完所有人的描述，点选可疑座位并确认投票。首次平票会进入重投，直到分出胜负再看结算。
4. **翻卷宗**　核对破绽、证词、票型和身份。报告引用本局真实发言，证据不足时只展示能核实的内容。可用 **保存战绩图** 留下本局金句。

## 项目结构

| 路径 | 职责 |
|---|---|
| [src/game](src/game) · [src/server](src/server) | 规则、倒计时、房间存储、权限和 HTTP 接口 |
| [src/ai](src/ai) · [src/lib](src/lib) | 主持串场、陪玩、报告证据校验和客户端状态同步 |
| [src/app](src/app) · [src/components](src/components) · [src/styles](src/styles) | 页面、牌桌、无障碍主题和分享卡 |
| [supabase/migrations](supabase/migrations) · [tests](tests) | 可选数据库迁移、规则与集成测试 |

## 开发与验证

```sh
npm run typecheck
npm test
npm run build
npm run start -- -H 127.0.0.1 -p 3000
```

开发时使用 `npm run dev -- -H 127.0.0.1 -p 3000`。从仓库根目录运行命令，[启动器](src/server/next.mjs) 会生成 Next.js 所需的镜像和符号链接。修改页面时编辑 `src/app`。要在独立临时构建中验证开局与恢复，可执行 `bash tests/demo-recording.sh --port 3371 --check`。

## 运行边界

- 默认使用内存房间和本地词库、模板陪玩与侦探报告。无需模型密钥。刷新可在会话仍有效时恢复，服务重启会清空内存房间。
- 浏览器需要持续连接游戏服务。本机回环地址只能从同一台电脑访问。语音输入和图片下载取决于浏览器支持与授权。
- 可按[配置示例](src/server/.env.example)和[外部服务检查说明](docs/CLOUD-CHECKLIST.md)接入 Claude 与 Supabase。模型不可用时回退到模板。模型密钥与服务角色密钥仅用于服务端。

按 [MIT 许可证](LICENSE) 分发。
