# syq-study

孩子的语文学习工具。一年级人教版生字 → 组词 / 造句 / 拼音 / 同音字 练习 → 错题本与重做 → （后续）AI 举一反三。

私人家用项目。详细设计见 [docs/PLAN.md](docs/PLAN.md)，NAS 部署见 [docs/nas-deployment.md](docs/nas-deployment.md)。

## 三端

一套 Expo 代码，目标 **iPhone / iPad / Web 浏览器**：

- iOS（iPhone + iPad）：Expo + React Native
- Web：React Native Web，开发期浏览器直接打开
- 后端：Node 22 + Fastify + SQLite，自部署在绿联 NAS（Docker）

## 仓库结构

```
syq-study/
├── apps/mobile/      # Expo (iOS + Web)
├── services/api/     # Fastify + better-sqlite3
├── packages/shared/  # 前后端共享 TS 类型
├── docker-compose.yml
└── mise.toml         # node / pnpm 版本
```

## 准备工作（一次）

```bash
mise install     # 装 node 22.13.1 + pnpm 9.12.3
pnpm install     # 装所有 workspace 依赖
```

工具版本由 [mise](https://mise.jdx.dev/) 管控，`cd` 进仓库自动切。如果你看到 `mise WARN missing: node@22.13.1`，跑一次 `mise install` 即可。

> **一定要先 `mise install` 再 `pnpm install`**。否则 `better-sqlite3` 会用当前 shell 里的 node 编译原生模块，等你切到 mise 钉的 node 22 启服时就会 ABI 版本不匹配 —— 切换 Node 大版本后请删掉 `node_modules` 重装。
>
> 仓库根有一个 `.npmrc` 设了 `node-linker=hoisted`，让 pnpm 把依赖平铺到顶层 `node_modules`，否则 Expo / Metro 解析不到 `@babel/runtime` 之类的 transitive deps（这是 Expo 官方对 pnpm monorepo 的推荐配置）。不要删它。

## 调试

后端和前端各一个终端，分别启动。

### 1. 后端（Fastify + SQLite）

```bash
pnpm --filter @syq/shared build      # 第一次或改了 packages/shared 后跑
pnpm --filter @syq/api seed          # 把一年级生字种子写入 SQLite
pnpm --filter @syq/api dev           # http://localhost:3000，watch 模式
```

冒烟测试：

```bash
curl http://localhost:3000/health
curl 'http://localhost:3000/api/words?grade=1'
```

环境变量（按需覆盖）：`HOST=0.0.0.0 PORT=3000 DATABASE_PATH=./data/syq.db`。

> **切换 Node 大版本后必做一步**：`better-sqlite3` 是原生模块，按 ABI 版本绑定 Node。如果起服报
> `Error: ... was compiled against a different Node.js version using NODE_MODULE_VERSION ...`，
> 强制从源码重编一次：
>
> ```bash
> rm -rf node_modules/better-sqlite3/build
> mise exec -- npm --prefix node_modules/better-sqlite3 run build-release
> ```
>
> 不要只跑 `pnpm rebuild better-sqlite3` —— 它会拉旧版本的 prebuild 二进制，问题依旧。

### 2. 前端（Expo）

```bash
pnpm --filter @syq/mobile start
```

启动后菜单按键：

| 按键 | 平台 | 说明 |
| --- | --- | --- |
| `i` | iOS Simulator | iPhone / iPad 模拟器，先在 Xcode 里挑设备 |
| `w` | Web | 浏览器打开 `http://localhost:8081` |
| 扫二维码 | 真机 | iPhone / iPad 装 [Expo Go](https://expo.dev/go) 扫码 |

也可以直接：

```bash
pnpm --filter @syq/mobile ios   # 直接进 iOS Simulator
pnpm --filter @syq/mobile web   # 直接进浏览器
```

清缓存重启（依赖改了或 metro 抽风时）：

```bash
pnpm --filter @syq/mobile start --clear
```

`start` / `ios` / `web` 脚本默认带 `EXPO_OFFLINE=1`，跳过 Expo CLI 启动时对 `api.expo.dev` 的远程版本校验 —— 在境内网络下这一步常会 `TypeError: fetch failed`。要装新 Expo 模块或想看版本提示时改用 `pnpm --filter @syq/mobile start:online`，或临时开 VPN。

### 3. 设置后端地址

App 第一次启动会进入引导页（姓名 / 年龄 / 年级 / 学期），但在 **填表前先去「设置」屏改后端地址**：

- iOS Simulator + 同机器跑后端：`http://localhost:3000`
- iPad/iPhone 真机：`http://<Mac 的局域网 IP>:3000`（同 Wi-Fi）
- Web 浏览器：`http://localhost:3000`
- NAS 部署：`http://<NAS-IP>:3000`，跨网络见 [nas-deployment.md](docs/nas-deployment.md)

iOS 真机访问 HTTP（非 HTTPS）会被 ATS 拦截，本项目 `app.json` 已对局域网放行；细节同样在 nas-deployment 文档里。

### 4. 联调 NAS 上的服务

部署到 NAS 之后，本地开发还有两种额外姿势：

**a. 本地前端 + NAS 后端**（验证生产数据 / 联调改动）

```bash
pnpm --filter @syq/mobile start
# 设置屏后端地址改成 http://<NAS_IP>:3000
```

适合想看真实题库（NAS 已 seed），或者验证改动到 NAS 之后还工不工作。

**b. chrome-devtools MCP 直接调试 NAS 上托管的 web**（生产形态验证）

```
mcp__chrome-devtools__new_page url=http://<NAS_IP>:3000/
```

这是用户真正会看到的样子（**同源、自动用 NAS 后端、零配置**，因为 `lib/storage.ts` 在浏览器环境没存过 apiUrl 时会自动用 `window.location.origin`）。可用 MCP 的：

- `take_snapshot` 抓 a11y 树看页面结构
- `list_console_messages` 看运行时 error/warn
- `list_network_requests` 看 `/api/*` 调用
- `evaluate_script` 跑任意 JS（测 `fetch('/api/students')`）
- `take_screenshot` 截图存 `.tmp-*.png`

**注意**：NAS web 包是上次推上去的快照。改完前端要重推：

```bash
cd apps/mobile
pnpm exec expo export -p web
rsync -avP -e "ssh -p 922" dist/ root@<NAS_IP>:/mnt/dm-0/docker/syq-study/web/
ssh -p 922 root@<NAS_IP> 'docker restart syq-study-api'
```

3 条命令、约 30 秒。比改 API 麻烦点（API 改完要重 build 镜像 → load → 重起容器），所以**日常迭代仍推荐 §1+§2 的 split dev**，联调和验证才用 (a)/(b)。

**看 NAS 容器实时日志**（Mac 上）：

```bash
ssh -p 922 root@<NAS_IP> 'docker logs -f syq-study-api'
```

按 Ctrl+C 退出 follow，容器照跑。

### 5. 常见报错速查

| 报错 | 原因 | 解决 |
| --- | --- | --- |
| `NODE_MODULE_VERSION 108 ... requires 115` | Node 版本切了，`better-sqlite3` 还是旧 ABI | 跑上文「切换 Node 大版本后必做一步」 |
| `TypeError: fetch failed` 卡在 expo start | 访问不到 `api.expo.dev` | 默认 `EXPO_OFFLINE=1` 已规避；如果你改了脚本，开 VPN 或加回 env |
| `Unable to resolve "@babel/runtime/..."` 或类似 | pnpm 没把 transitive dep 提到顶层 | 检查 `.npmrc` 是否还有 `node-linker=hoisted`；删过的话恢复并重装 |
| `Unable to resolve "@expo/metro-runtime"` | Web 入口缺这颗依赖 | `apps/mobile/package.json` 必须显式声明它和 `react-dom` |
| iOS Simulator 进不去 | 没装 Xcode 或没选过设备 | 打开一次 Xcode → Settings → Platforms 装 iOS |

## 常用命令

```bash
pnpm -r typecheck                 # 全仓库 TS 检查
pnpm --filter @syq/api typecheck  # 单包
pnpm --filter @syq/api test       # vitest（MVP 阶段几乎为空）
pnpm --filter @syq/shared build   # 改了共享类型后必须 build
```

## 三期路线

1. **MVP**：内置一年级人教版生字、模板生成的练习、错题本 + 间隔复习。**已完成脚手架**。
2. **导入**：Markdown / 文本导入 + 拍照 OCR。
3. **AI 举一反三**：错题驱动 LLM 生成同类题，provider 走后端，API key 不进 App。

每期完成判定见 PLAN 的「验证」一节。

## 部署

NAS 上一次 `docker compose up -d` 即可。完整步骤、卷映射、外网访问（Tailscale / Cloudflare Tunnel）见 [docs/nas-deployment.md](docs/nas-deployment.md)。

## 约定

- 后端地址前端可配置，**不要硬编码** NAS IP。
- 不在 App 里塞 LLM / OCR 的 API key — 都通过后端调。
- MVP 不做手写输入；拼音键盘 + 选择题。
- MVP 不写自动化测试，靠手测 + curl 烟雾验证；二期再为纯函数补 vitest。
