# zentao-legacy-mcp

通过 MCP 在 AI 客户端里查看禅道任务、分析 Bug 截图、登记工时和提交解决结果。面向 **禅道 11.7**，使用旧版 PATH_INFO JSON 接口，通过 stdio 在本机运行。无需在禅道服务器上安装插件。

> **写入提示**：七个工具中有两个会修改禅道。调用 `finish_task` 或 `resolve_bug` 时，只传 ID 就会提交。首次使用建议在客户端开启写入确认，或先传 `"dryRun": true` 查看将要提交的字段。

## 快速接入 · npx 一键启动

准备 Node.js 20.19+（含 npm 和 npx）。在 CC Switch 或其他支持 stdio 的 MCP 客户端中添加以下配置，替换禅道地址、账号和密码，保存后启用。无需克隆仓库、全局安装或运行 Python。

```json
{
  "mcpServers": {
    "zentao-legacy-mcp": {
      "command": "npx",
      "args": [
        "-y",
        "https://codeload.github.com/gofunbox/zentao-legacy-mcp/tar.gz/v1.0.1"
      ],
      "env": {
        "ZENTAO_URL": "https://example.org/zentao/",
        "ZENTAO_ACCOUNT": "your-account",
        "ZENTAO_PASSWORD": "your-password"
      }
    }
  }
}
```

- 地址填写禅道根目录。使用单点登录时，删除账号和密码两项，改填 `"ZENTAO_SID": "你的会话值"`，保留 `ZENTAO_URL`。优先使用客户端的密钥管理功能，避免共享含凭据的配置。
- 如果已经运行过下方的 `npm run setup`，可以删除整个 `env` 字段，直接复用本机配置。
- 首次启动时 npx 会从 GitHub 下载指定版本的源码包，并从 npm 安装依赖，可能需要一些时间。连接后应能看到 7 个工具。可以先让 AI「查询指派给我的前 5 条任务」验证连接。
- 示例固定到 [v1.0.1](https://github.com/gofunbox/zentao-legacy-mcp/tree/v1.0.1)。升级时将地址末尾的版本号替换为目标标签，然后重启 MCP。

已配置环境变量或本机凭据时，也可在终端一键启动：

```sh
npx -y https://codeload.github.com/gofunbox/zentao-legacy-mcp/tar.gz/v1.0.1
```

服务使用标准输入输出，启动后会等待 MCP 消息。使用客户端配置时无需另外运行这条命令。

## 从源码安装

需要 Node.js 20.19+ 和 npm。交互式配置还需要 Python 3 和可用的 `python3` 命令。也可以直接使用环境变量。

```sh
git clone https://github.com/gofunbox/zentao-legacy-mcp.git
cd zentao-legacy-mcp
npm ci
npm run setup
npm run verify
```

1. 输入禅道根地址。若登录页为 `https://example.org/zentao/user-login.html`，填写 `https://example.org/zentao/`。部署在域名根目录时填写 `https://example.org/`。
2. 输入本地账号和密码，密码不会回显。若使用单点登录，在账号处直接回车，粘贴浏览器中 `zentaosid` 的值。
3. `npm run verify` 通过 MCP 读取当前账号的任务和 Bug 各一条，并验证详情。列表为空会跳过对应详情。此命令不会修改业务记录。

配置保存在 `~/.config/zentao-legacy-mcp/config.json`。凭据为明文，文件权限为 0600。再次运行 setup 会替换配置。修改后重启 MCP 进程。

### 连接 MCP 客户端

在 CC Switch 或支持 stdio 的客户端中添加以下配置。将路径替换为实际绝对路径。若客户端找不到 Node，可用 `node -p "process.execPath"` 查看其完整路径并替换 command。

```json
{
  "mcpServers": {
    "zentao-legacy-mcp": {
      "command": "node",
      "args": ["/absolute/path/to/zentao-legacy-mcp/server.js"]
    }
  }
}
```

可复制 [cc-switch.example.json](cc-switch.example.json)。客户端会自行启动服务，直接运行 `npm start` 时进程会等待标准输入。

### 可选的环境变量配置

在客户端的 MCP 进程环境中设置以下变量。提供密码或会话值后会跳过整个本地配置文件，因此必须同时设置地址。

| 变量 | 用途 |
| --- | --- |
| `ZENTAO_URL` | 禅道 HTTPS 根地址。仅 localhost 和 127.0.0.1 可使用 HTTP |
| `ZENTAO_ACCOUNT`、`ZENTAO_PASSWORD` | 账号密码模式，首次调用时登录，读取时会话失效可自动重登一次 |
| `ZENTAO_SID` | 会话模式，只填写 zentaosid 的值。优先于密码，过期后需手动更新 |

不要把凭据、业务截图或真实接口响应提交到仓库。启用详情工具后，正文和图片会发送给 MCP 客户端。请确认客户端和模型可以处理这些数据。

## 工具

| 名称 | 输入示例 | 结果 |
| --- | --- | --- |
| `get_my_tasks` | `{"page":1,"pageSize":20}` | 指派给我的任务，含项目、模块和工时 |
| `get_task` | `{"id":101}` | 任务详情、关联需求、验收标准和正文图片 |
| `get_story` | `{"id":303}` | 产品、分支、计划、需求描述、验收标准、关联任务与截图 |
| `get_my_bugs` | `{}` | 指派给我的 Bug，含分支和模块 |
| `get_bug` | `{"id":202}` | Bug 详情、复现步骤和截图 |
| `finish_task` | `{"id":101,"dryRun":true}` | 预览完成任务及本次工时 |
| `resolve_bug` | `{"id":202,"dryRun":true}` | 预览解决方案和解决版本 |

任务详情默认读取最新关联需求到 `storyDetail`，可对照任务的 `storyVersion` 和需求的 `version`。读取失败时仍返回任务和 `storyError`。设置 `includeStory: false` 可跳过额外查询和需求图片，任务原始字段保留。

列表按 ID 倒序，page 从 1 开始，pageSize 默认 20，最多 100。返回 `page`、`pageSize`、`total` 和 `items`。名称通过详情补齐，同页复用查询结果。保留禅道原始 ID 和字段类型，调用工具时请传正整数 ID。

### 任务与 Bug 的写入规则

- **完成任务**：本次消耗 `currentConsumed` 默认等于最初预计工时，预计为 0 时填 1 小时。若已消耗 2 小时、最初预计 3 小时，完成后累计 5 小时。可手动指定正数，最多三位小数。
- **解决 Bug**：仅处理激活状态，解决方案为 `fixed`，提交后状态为 `resolved`。默认使用唯一的影响版本。多个或没有影响版本时，指定可选的 `resolvedBuild` 版本 ID 或 `trunk`。
- 两个工具都支持 `comment`。日期按 UTC+8 生成，下一位指派人沿用表单默认值。提交后回读状态及工时或版本，不自动重试写请求。若未确认成功，请先查看禅道历史记录，尤其是多人任务流转时，避免重复登记工时。

在客户端中可以这样提问：

> 列出指派给我的任务，按项目和模块分组。
>
> 读取 Bug 202，结合截图整理复现步骤。
>
> 预览完成任务 101，本次消耗 1.5 小时，只预览，不提交。

### 图片返回格式

详情的 `content[0].text` 是 JSON 字符串。下例为解析后的部分字段，`contentIndex: 1` 表示原始图片在 MCP 响应的 `content[1]`，类型为 `image`。

```json
{
  "id": "202",
  "modulePath": ["示例模块", "子模块"],
  "images": [
    {"field": "steps", "src": "/file-read-123.png", "contentIndex": 1, "mimeType": "image/png"}
  ],
  "skippedImages": 0
}
```

需求扫描 spec 和 verify，任务扫描 desc、storySpec、storyVerify 和关联需求正文，Bug 扫描 steps。只读取当前禅道安装下的 file-read 和 data/upload 图片，支持 PNG、JPEG、GIF、WebP。按出现顺序去重，不跟随跳转，不请求外站。每次最多尝试 10 张，原始图片合计上限 8 MiB，共用 15 秒下载时间。单张失败会记录 error，正文仍可读取。

## 排查与测试

| 现象 | 检查方式 |
| --- | --- |
| 登录页缺少 rand 或没有返回 JSON | 检查根地址、PATH_INFO 路由及是否被重定向到统一登录页 |
| 会话过期 | 重新运行 setup 或更换 ZENTAO_SID，然后重启 MCP |
| 图片未显示 | 查看 images 中的 error、skippedImages 和客户端对 MCP image 块的支持 |
| 客户端只显示旧工具 | 重启 MCP 进程并刷新工具列表 |

运行 `npm test` 会启动本地模拟禅道和真实 stdio MCP 进程，不使用生产凭据。测试覆盖登录、会话续期、分页、截图、写入预览、模拟提交和回读。其他禅道版本或定制部署请先运行只读验证，再在测试项目核对写入流程。
