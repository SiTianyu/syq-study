# NAS 部署 & 网络访问指南

目标 NAS：**绿联私有云 DXP3800（3B75 系列）**，CPU Intel N100，系统 UGOS Pro，Docker 20.10.16（不带 compose 插件）。
后端：`services/api`（Node 22 + Fastify + better-sqlite3）打包成 Docker 镜像，跑在 NAS 上。版本与 `mise.toml` 对齐（node 22.13.1，pnpm 9.12.3）。

> 本文档是部署手册，不是设计文档。架构层面的为什么参考 `PLAN.md`。

---

## 1. NAS 端准备

### 1.1 启用 Docker

UGOS Pro 自带 Docker（应用名通常叫「Docker」或「容器管理」）：

1. NAS Web 控制台 → 应用中心 → 安装「Docker」
2. 安装完成后启动一次，确认守护进程在跑：SSH 进 NAS 执行 `docker version`
3. 若 SSH 没开，到「控制面板 → 终端机 / SSH」打开

### 1.2 目录规划

绿联 UGOS 的用户磁盘挂在 `/mnt/dm-0`（不是群晖的 `/volume1`，先 `df -h` 确认；这里假设是 dm-0）。在 NAS 上 SSH 后建好独立目录，**别和应用安装目录混在一起**，方便备份和迁移：

```
/mnt/dm-0/docker/syq-study/
├── compose/         # docker-compose.yml 放这里
├── data/            # SQLite 文件、上传的图片（OCR 阶段）
└── logs/            # 应用日志
```

权限（UGOS 默认 SSH 进去就是 root，不需要也没有 `sudo`）：

```bash
mkdir -p /mnt/dm-0/docker/syq-study/{compose,data,logs}
chown -R 1000:1000 /mnt/dm-0/docker/syq-study
```

容器内进程以 uid 1000（即 `node:22.13.1-alpine` 自带的 `node` 用户）运行，宿主机目录 owner 也对到 1000 才不会写权限报错。

### 1.3 网络

- 给 NAS 在路由器后台**绑定固定 IP**（DHCP 静态租约），假设是 `192.168.31.68`
- 后端容器对外暴露 `3000` 端口，绑到 NAS 的 `192.168.31.68:3000`
- 如果 SSH 走非标准端口（例如 922），后面所有 `ssh` / `rsync` 命令记得加 `-p 922` 或 `-e "ssh -p 922"`

### 1.4 配置 Docker registry mirror（**国内必须**）

国内访问 `docker.io` 大概率 TLS 超时。Mac 和 NAS 两端都得配，**否则 build/pull 都会卡死**。

**坑点**：UGOS 的 dockerd 启动参数是 `--config-file=/tmp/dockerd/daemon.json`，**不是** `/etc/docker/daemon.json`。`/etc/docker/daemon.json` 只是 UGOS 启动时的源模板，真正读的是 `/tmp/` 那份。`/var → /tmp` 是 symlink，重启 NAS 后 `/tmp/dockerd/daemon.json` 会被 UGOS 重新生成，所以这个修改不持久（NAS 重启要重做，或者改 UGOS Web UI 里的镜像加速设置写持久）。

**NAS 上**（用 vi 编辑 `/tmp/dockerd/daemon.json`，把 `registry-mirrors` 数组并进现有 JSON）：

```json
{
  "bip": "...",
  "data-root": "...",
  "log-level": "warn",
  "iptables": true,
  "api-cors-header": "*",
  "hosts": ["unix:///var/run/docker.sock", "tcp://127.0.0.1:9375"],
  "registry-mirrors": [
    "https://docker.1ms.run",
    "https://docker.1panel.live",
    "https://docker.m.daocloud.io",
    "https://dockerproxy.net",
    "https://docker.xuanyuan.me"
  ]
}
```

改完重启 dockerd：

```bash
/etc/init.d/dockerd restart
sleep 3
docker info | grep -A8 "Registry Mirrors"   # 应该列出上面 5 个
```

**Mac 上**（`~/.docker/daemon.json` 加同样的 `registry-mirrors`），保存后**手动重启 Docker Desktop**（菜单栏图标 → Restart）。完了 `docker info | grep -A8 "Registry Mirrors"` 验证。

> Mac 这边只配 `~/.docker/daemon.json` 给主 daemon 用，**buildx container driver 不会继承**！跨平台编译还得另写 `.buildkitd.toml` 给 buildx 用，见 §2.3。

镜像源会失效/抽风，`https://github.com/dongyubin/DockerHub` 维护着可用列表，build/pull 长时间卡住时去那里换两个 mirror。

---

## 2. 镜像与 compose

### 2.1 Dockerfile（在 `services/api/Dockerfile`）

要点：

- 基础镜像 `node:22.13.1-alpine`（**版本钉死，跟 mise.toml 对齐**；alpine 自带 `node` 用户 uid 1000）
- 多阶段构建：`builder` 跑 pnpm install + tsc → `runner` 只带 prod 依赖
- 运行时用 `USER node`（**不要再 addgroup/adduser uid 1000，会与内置 node 用户冲突**）
- `EXPOSE 3000`，`CMD ["node", "dist/index.js"]`
- 健康检查：`HEALTHCHECK CMD wget -qO- http://localhost:3000/health || exit 1`
- builder 阶段 `apk add python3 make g++` —— **better-sqlite3 是 native 模块，没这三个 node-gyp 编译失败**
- **不用 corepack** —— corepack 给 pnpm 做签名校验时调 `https://registry.npmjs.org/-/npm/v1/keys`（hardcoded，忽略 `COREPACK_NPM_REGISTRY`），国内必超时。改用 `npm install -g pnpm@9.12.3` 直装
- 支持 `--build-arg NPM_REGISTRY=...` 切 npm 镜像（默认 `https://registry.npmmirror.com`，但实测它也会抽风 502；不通时换 `https://mirrors.cloud.tencent.com/npm/`）
- pnpm install 配了 5 次 retry + 长 timeout（`fetch-retries`、`fetch-retry-mintimeout`、`fetch-retry-maxtimeout`），扛镜像源短暂抖动
- pnpm store 用 `RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store` 跨 build 持久缓存，build 失败重试不重新下整个依赖
- shared 包 build 用 `tsc --build --force`（不是 `tsc -p`）—— 强制忽略 `.tsbuildinfo`，确保每次都输出完整 `.d.ts`，否则 api 的 tsc 会找不到 shared 类型
- shared 和 api 的 build 合并到**一个 RUN 里**，避开 layer cache 偶发只缓存了 shared 部分输出的坑

### 2.2 docker-compose.yml（仓库根目录）

仓库根的 `docker-compose.yml` 是一份模板，volume 用 `${DATA_DIR:-./data}` — 部署时通过 `.env` 指向 NAS 实际路径，不用改 yml：

```yaml
services:
  api:
    image: syq-study-api:latest
    container_name: syq-study-api
    restart: unless-stopped
    ports:
      - "3000:3000"
    environment:
      NODE_ENV: production
      DATABASE_PATH: /data/syq.db
      LOG_LEVEL: ${LOG_LEVEL:-info}
    volumes:
      - ${DATA_DIR:-./data}:/data
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://localhost:3000/health"]
      interval: 30s
      timeout: 5s
      retries: 3
```

第三期 AI 接入后再扩字段（API key 等）到 `.env`，**绝不要 commit**。仓库根放 `.env.example` 列出需要哪些变量。

### 2.3 部署流程：本地交叉编译 → 推 tar 到 NAS

M 系列 Mac 是 arm64，N100 NAS 是 amd64，必须交叉编译。Docker 默认 driver 不支持把镜像导出成 tar，要建 container driver 的 buildx builder。**而且** Mac 主 daemon 的 `registry-mirrors`（在 §1.4 配的）**不会被 buildkit 容器继承** —— buildkit 跑在自己容器里，有独立 config，必须额外用 `.buildkitd.toml`。

仓库根的 `.buildkitd.toml`（已 committed）：

```toml
[registry."docker.io"]
  mirrors = [
    "docker.1ms.run",
    "docker.1panel.live",
    "docker.m.daocloud.io",
    "dockerproxy.net",
    "docker.xuanyuan.me",
  ]
```

一次性建 builder（绑定上面的 config）：

```bash
docker buildx create --name syq-builder \
  --driver docker-container \
  --config ./.buildkitd.toml \
  --use
docker buildx inspect --bootstrap syq-builder

# 已经建过会报 "existing instance for 'syq-builder'"。两条路：
# 1) 复用：docker buildx use syq-builder
# 2) 换 mirror 列表后必须重建：
#    docker buildx rm syq-builder
#    docker buildx create --name syq-builder --driver docker-container --config ./.buildkitd.toml --use
```

然后每次发版：

```bash
# 1. Mac 上 build 出 tar（仓库根目录跑，加 --progress=plain 看完整日志）
cd /path/to/syq-study
docker buildx build \
  --builder syq-builder \
  --platform linux/amd64 \
  --build-arg NPM_REGISTRY=https://mirrors.cloud.tencent.com/npm/ \
  --progress=plain \
  -t syq-study-api:latest \
  -f services/api/Dockerfile \
  -o type=docker,dest=./syq-api.tar \
  . 2>&1 | tee build.log

# 2. rsync 到 NAS（带进度条 + 可断点续传）
rsync -avP -e "ssh -p 922" ./syq-api.tar root@192.168.31.68:/tmp/

# 3. NAS 上 load + 清理
ssh -p 922 root@192.168.31.68 \
  "docker load -i /tmp/syq-api.tar && rm /tmp/syq-api.tar && docker images | grep syq-study-api"
```

> **不能直接** `docker buildx build ... | ssh "docker load"`：默认的 `docker` driver 不支持 `-o type=docker,dest=-`，必须先建 container driver builder（也就是上面那条 `docker buildx create`），再 build 到本地 tar。`type=docker,dest=-` 走 stdout 配 SSH 管道理论可以，但前置条件一样是 container builder。

后期值得搭一个内部 GitHub Actions / Drone 自动构建，但 MVP 阶段不必要。

### 2.4 启动容器

UGOS 自带的 Docker 是 20.10.16，**不带 compose 插件**。两条路：

**A. 直接 `docker run`（推荐，不依赖 compose）**：

```bash
docker run -d \
  --name syq-study-api \
  --restart unless-stopped \
  -p 3000:3000 \
  -e NODE_ENV=production \
  -e DATABASE_PATH=/data/syq.db \
  -e LOG_LEVEL=info \
  -v /mnt/dm-0/docker/syq-study/data:/data \
  --health-cmd="wget -qO- http://localhost:3000/health" \
  --health-interval=30s \
  --health-timeout=5s \
  --health-retries=3 \
  syq-study-api:latest
```

> **二期+ LLM**：图片导入 / 作业批改要调 LLM，须把 provider 的 key 一起 `-e` 进容器（key 不进 App，只在 NAS）。二选一：
> - 默认豆包：`-e LLM_PROVIDER=doubao -e ARK_API_KEY=xxx -e ARK_MODEL=doubao-seed-2-0-pro`
> - 备用 Qwen（公司网络拦截火山方舟时）：`-e LLM_PROVIDER=qwen -e DASHSCOPE_API_KEY=xxx -e QWEN_MODEL=qwen3-vl-plus`
>
> base URL 有内置默认值，通常不必传。

等价对照表：

| compose | 等价 docker 命令 |
|---|---|
| `docker compose up -d` | 上面那条 `docker run -d ...` |
| `docker compose logs -f api` | `docker logs -f syq-study-api` |
| `docker compose down` | `docker rm -f syq-study-api` |
| `docker compose restart api` | `docker restart syq-study-api` |
| `docker compose ps` | `docker ps -f name=syq-study-api` |
| `docker compose exec api sh` | `docker exec -it syq-study-api sh` |

**B. 装 compose v2 插件**（要用 yml 的话）：

GitHub releases 直接 wget 多半被拦。最稳是从 `docker:24` 镜像里抽（走 mirror，所以 §1.4 配好后才行）：

```bash
docker pull docker:24
docker create --name compose-extract docker:24
docker cp compose-extract:/usr/local/libexec/docker/cli-plugins/docker-compose \
  ~/.docker/cli-plugins/docker-compose
docker rm compose-extract
chmod +x ~/.docker/cli-plugins/docker-compose
docker compose version

# 然后照常
cd /mnt/dm-0/docker/syq-study/compose
echo 'DATA_DIR=/mnt/dm-0/docker/syq-study/data' > .env
docker compose up -d
docker compose logs -f api
```

### 2.5 首次 seed

容器空库需要灌一年级字词（`grade1-first.json` + `grade1-second.json`）：

```bash
ssh -p 922 root@192.168.31.68
docker exec -it syq-study-api node dist/db/seed.js
# 期望: seeded 121 chars, 252 words
```

之后宿主机的 `/mnt/dm-0/docker/syq-study/data/` 里就有 `syq.db` `syq.db-shm` `syq.db-wal` 三件套。

### 2.6 前端 Web 部署到 NAS（同容器静态托管）

**何时做**：MVP 阶段不必要，Mac 上 `pnpm --filter @syq/mobile start` + iPad 用 Expo Go 扫码就够了。等需要"Mac 关机也能玩"或者"iPad 加到桌面像 PWA 用"再做。

**为什么放在同一个 Fastify 容器**（不另起 nginx/Caddy）：
- 一个容器、一份 healthcheck、一份日志，运维最省
- 前后端版本绑定（小项目通常一起改）
- 就一个孩子用，nginx 那点性能优势用不上

值得切到独立反代容器（nginx/Caddy）的信号：想要 Caddy 自动 HTTPS、前端迭代频率远高于后端、要挂多个前端、要公网暴露。MVP 都不触发。

#### 已落地的代码（开箱即用）

- `services/api` 装了 `@fastify/static`
- `services/api/src/server.ts` 在所有 `/api/*` 路由 + `/health` 之后注册静态托管，**仅当** `WEB_DIR` 环境变量指向的目录里有 `index.html` 时才生效（本地不开启就一切如旧，跑 split dev 不受影响）
- 注册了 SPA fallback：所有非 `/api/*` 非 `/health` 的 GET 请求若没匹配到静态文件，统一回落到 `index.html`，让 expo-router 的客户端路由（`/practice`、`/wrong-book`…）也能直接拿到链接刷新进入
- `services/api/Dockerfile` 在 runner stage 设 `ENV WEB_DIR=/app/web`、`mkdir /app/web`、`VOLUME ["/data", "/app/web"]`
- `apps/mobile/lib/storage.ts` 的 `getApiUrl()` 在浏览器环境下若没存过 apiUrl，**自动用 `window.location.origin`**。意思是：iPad 打 `http://<NAS_IP>:3000/`，加载到的 mobile app 会把 API 也指向同一 origin，**用户不用进设置页配后端地址**

**两种使用形态共存**：
| 场景 | API base URL 来源 | 说明 |
|---|---|---|
| Local dev（Expo 8081 + API 3000） | 用户在设置页填 `http://localhost:3000` | 老路子，一切照旧 |
| iOS Simulator / Expo Go 远端 | 用户填 `http://<NAS_IP>:3000` | 老路子 |
| NAS 同容器 web | 自动用 `location.origin` | 用户什么都不用配 |

#### 部署步骤（首次 / 每次更新前端）

1. **Mac 上 build web 包**：
   ```bash
   cd apps/mobile
   pnpm exec expo export -p web   # 输出 apps/mobile/dist/
   ```

2. **rsync 到 NAS volume**：
   ```bash
   rsync -avP -e "ssh -p 922" \
     apps/mobile/dist/ \
     root@<NAS_IP>:/mnt/dm-0/docker/syq-study/web/
   ```

3. **NAS 上 docker run 多挂一个 volume**（替换 §2.4 A 那条命令）：

   ```bash
   docker run -d \
     --name syq-study-api \
     --restart unless-stopped \
     -p 3000:3000 \
     -e NODE_ENV=production \
     -e DATABASE_PATH=/data/syq.db \
     -e LOG_LEVEL=info \
     -v /mnt/dm-0/docker/syq-study/data:/data \
     -v /mnt/dm-0/docker/syq-study/web:/app/web:ro \
     --health-cmd="wget -qO- http://localhost:3000/health" \
     --health-interval=30s \
     --health-timeout=5s \
     --health-retries=3 \
     syq-study-api:latest
   ```

   首次部署完了 `docker logs syq-study-api | grep "serving static"` 确认看到 `serving static web bundle`。

4. **更新 web 时**：rsync 新 `dist/` → `docker restart syq-study-api`（Fastify 启动时读静态目录，不需要重 build 镜像）

5. **iPad 访问**：浏览器打开 `http://<NAS_IP>:3000/`，长按"添加到主屏幕"。app 自动用同源 API，零配置。

#### 不部署 web 的情况下也能正常跑

- 不挂 `/app/web` volume → 容器里的 `/app/web` 是空 → server.ts 检测 `index.html` 不存在 → 不注册静态托管 → 服务跟之前一模一样
- 本地 `pnpm --filter @syq/api dev` 不设 `WEB_DIR` → 同上
- 想本地 dev 也跑同源测试：`WEB_DIR=$(pwd)/apps/mobile/dist pnpm --filter @syq/api dev`，前提是先 `pnpm --filter @syq/mobile exec expo export -p web`

#### iOS PWA 的 HTTPS 限制

iOS Safari **不允许 HTTP 站点 Add-to-Home-Screen 当 PWA**。要解决得上 HTTPS。最干净是 Tailscale + MagicDNS + 启用 Tailscale HTTPS（自动给 `https://syq-nas.tailxxxx.ts.net` 合法证书），见 §3.2。

### 2.7 升级、备份、回滚

- **备份**：SQLite 是单文件，`/mnt/dm-0/docker/syq-study/data/syq.db` 直接 cp 即可。NAS 上配每日定时任务 cp 到 `data/backups/syq-$(date +%F).db`（连 `-shm`/`-wal` 也一起带上更稳）
- **升级**：重跑 §2.3 的 1-3 步，然后 NAS 上 `docker rm -f syq-study-api` + 重跑 §2.4 A 那条 `docker run`（数据 volume 挂的是宿主机目录，不会丢）
- **回滚**：保留上一版镜像 tag（`:prev`），出问题改 `docker run` 里的 image tag 重启

---

## 3. 网络访问方案

孩子用 iPad，会有这几个场景：

| 场景 | 网络 | 推荐方案 |
|---|---|---|
| 在家 | 同 Wi-Fi | 直连 LAN IP |
| 在外婆家 / 朋友家 / 学校 | 别人家 Wi-Fi | Tailscale |
| 路上 / 出差 | 蜂窝 4G/5G | Tailscale |
| 完全离线（飞机、地下室） | 无 | 仅本地缓存（见 §3.5） |

### 3.1 在家：直连局域网（最简单）

iPad 设置屏里把后端地址填成 `http://192.168.31.68:3000`。完。

注意事项：

- NAS 路由器后台**必须给 NAS 绑定固定 IP**，否则重启 NAS 后 IP 变了 App 就连不上
- 不要用 `http://绿联.local`/mDNS — iOS 上不稳，能跑通也偶尔抽风
- HTTP 是裸的，**仅限内网**。下面任何远程方案都强烈建议加 TLS（Tailscale 自带）

### 3.2 出门：Tailscale（强烈推荐）

Tailscale 是基于 WireGuard 的零配置 VPN，把你的设备组成一个虚拟局域网。免费档对个人完全够用（最多 100 台设备 / 3 个用户）。

**配置步骤：**

1. 注册 Tailscale 账号（GitHub/Google 登录）
2. **NAS 上安装 Tailscale**：
   - 绿联应用中心搜「Tailscale」，有的话直接装
   - 没有的话用 Docker 跑：
     ```yaml
     # 加到 docker-compose.yml 的 services 下
     tailscale:
       image: tailscale/tailscale:latest
       container_name: syq-study-tailscale
       hostname: syq-nas
       environment:
         TS_AUTHKEY: ${TS_AUTHKEY}     # tailscale 后台生成的 auth key
         TS_STATE_DIR: /var/lib/tailscale
         TS_USERSPACE: "false"
       volumes:
         - /mnt/dm-0/docker/syq-study/tailscale:/var/lib/tailscale
         - /dev/net/tun:/dev/net/tun
       cap_add:
         - net_admin
         - sys_module
       restart: unless-stopped
     ```
3. **iPad 上装 Tailscale App**，登录同一账号
4. iPad 在 Tailscale 后台会看到 NAS 的 100.x.x.x IP（举例 `100.64.0.5`）
5. App 设置屏后端地址改为 `http://100.64.0.5:3000` —— **这个地址在家和在外都通用**，不用切

**为什么推荐 Tailscale 而不是别的：**

- 零端口转发（路由器可以不开 NAT），运营商封大公网 IP 也无所谓
- 端到端加密
- iPad 上 App 一直挂着不耗电（按需唤醒）
- 「在家走 LAN，出门走中转」自动切换

**MagicDNS（可选，更顺手）：**
Tailscale 后台开启 MagicDNS 后，地址直接写成 `http://syq-nas:3000`，不用记 IP。

### 3.3 备选：Cloudflare Tunnel

如果不想给 iPad 装 Tailscale（比如 iPad 是孩子的、希望全开放访问），用 Cloudflare Tunnel 把后端暴露成一个公网 HTTPS 域名：

- 优点：iPad 不用装任何东西，浏览器/App 直接访问 `https://syq.你的域名.com`
- 缺点：需要一个域名（约 ¥60/年），流量过 Cloudflare（隐私权衡），孩子题库内容上公网（无大碍但要意识到）

部署：NAS 上跑 `cloudflare/cloudflared` 容器，跟着 Cloudflare 后台向导走，10 分钟搞定。**强烈建议加一层 Cloudflare Access**（邮件 OTP 登录）防止公网随便访问。

### 3.4 不推荐：路由器端口转发到公网

把 3000 端口直接转到外网。**不要这样做**：

- 后端没做认证，公网谁都能写孩子的错题数据
- 家里 IP 暴露
- 运营商封 80/443/常用端口
- 没 TLS

如果坚持要这样，**至少**：上 Caddy/Traefik 反代 + Let's Encrypt + 加 API token 鉴权。

### 3.5 离线兜底

App 启动时把当前 `student` 的题库快照存到 AsyncStorage（最近 100 道题 + 错题本前 50 条）。离线时：

- 能继续做缓存里的题
- 答题结果暂存本地，恢复网络后批量同步到后端
- 同步冲突策略：客户端时间戳为准（家用工具，简单粗暴够了）

这部分不是网络配置，而是 App 内逻辑，归在 Phase 1 MVP 里实现。

---

## 4. App 端：后端地址配置

`apps/mobile` 里**可在运行时修改**的后端地址，不写死：

- 设置屏 `app/settings.tsx` 暴露「后端地址」输入框，存 AsyncStorage
- 启动时 `lib/api.ts` 从 AsyncStorage 读
- **Web 同源场景**（NAS 把 web 包托管在 Fastify 同端口）下，没存过就**自动用 `window.location.origin`** —— 用户什么都不用配
- 多套配置切换（家/出门）暂时不做 — 用 Tailscale 同一个 IP 通用

> **本地开发与 MCP 调试**（split dev、本地前端打 NAS 后端、chrome-devtools MCP 直连 NAS web 等姿势）见仓库根 [README.md §4 联调 NAS](../README.md#4-联调-nas-上的服务)。

---

## 5. 常见问题

**Q: 容器跑起来了但 iPad 连不上**

排查顺序：

1. NAS 上 `curl http://localhost:3000/health` — 不通就是后端问题
2. 同网段另一台机器 `curl http://192.168.31.68:3000/health` — 不通就是 NAS 防火墙或端口绑定问题
3. iPad Safari 打开 `http://192.168.31.68:3000/health` — 不通就是 iPad 没在同 Wi-Fi 或 iOS 阻止了 HTTP（看下一条）

**Q: iOS 报 ATS（App Transport Security）错误，HTTP 不让连**

Expo 开发模式下有豁免；生产模式要么上 HTTPS（Caddy 反代 + 自签证书装到 iPad，或用 Tailscale HTTPS），要么在 `app.json` 加 `NSAllowsArbitraryLoads: true`（**不推荐，安全降级**）。

最干净的方案是 Tailscale + MagicDNS + 启用 Tailscale HTTPS，得到 `https://syq-nas.tailxxxx.ts.net`，证书天然合法。

**Q: SQLite 数据丢了**

99% 是没挂卷或卷路径写错。`docker exec syq-study-api ls -la /data` 看是不是空的。挂载到 `/mnt/dm-0/docker/syq-study/data` 的话，NAS 上直接看那个目录里有没有 `syq.db`。

**Q: NAS 重启后容器没自动起**

`docker-compose.yml` 里 `restart: unless-stopped` 必须有；UGOS 的 Docker 应用要勾选「开机自启」。

**Q: build 时 pnpm install 报 connect ECONNREFUSED 2606:4700::xxx 或 fetch timeout**

国内网络到 npmjs.org 的 Cloudflare IPv6 经常不通。Dockerfile 已经支持 `--build-arg NPM_REGISTRY=https://registry.npmmirror.com`（默认值就是它），如果改了项目 Dockerfile 把这个 ARG 删了，build 时显式加回去：

```bash
docker buildx build --build-arg NPM_REGISTRY=https://registry.npmmirror.com ...
```

**Q: build 报 `Docker exporter is not supported for the docker driver`**

Docker Desktop 的默认 builder 不支持 `-o type=docker,dest=...`。先建一个 container driver 的 builder（一次性）：

```bash
docker buildx create --name syq-builder --driver docker-container --use
```

后续 `docker buildx build --builder syq-builder ...`。

**Q: build 到 runner 阶段报 `addgroup: gid '1000' in use`**

`node:22.13.1-alpine` 自带 `node` 用户（uid 1000）。Dockerfile 里**不要**再 `addgroup -g 1000` / `adduser -u 1000`，直接 `USER node` 即可。COPY 要带 `--chown=node:node`。

**Q: build 报 `node-gyp ... not ok` / `gyp ERR! ... Failed`（typically better-sqlite3）**

native 模块需要 Python 3 + GCC。builder stage 加 `apk add --no-cache python3 make g++`。

**Q: build 报 `corepack ... UND_ERR_SOCKET` 或挂在 corepack prepare 那步**

corepack 跑 pnpm 前要校验签名，会请求 `https://registry.npmjs.org/-/npm/v1/keys`（hardcoded URL，**不走** `COREPACK_NPM_REGISTRY`）。国内必超时。绕开 corepack：直接 `npm install -g pnpm@9.12.3`。

**Q: api 编译报 `Could not find a declaration file for module '@syq/shared'`**

`@syq/shared` 编译时只输出了 `.js` 没出 `.d.ts`。原因：用了 `tsc -p`（普通编译模式）跑 composite 项目，遇到上次 build 残留的 `.tsbuildinfo` 会跳过 declaration emit。改成 `tsc --build --force` 强制重出全量。Dockerfile 里也把 shared/api 的 build 合到同一个 RUN 避免 layer 缓存问题。

**Q: 改了 `/etc/docker/daemon.json` 后 `docker info` 看不到 mirror**

UGOS 的 dockerd 启动参数实际指向 `--config-file=/tmp/dockerd/daemon.json`，**不读** `/etc/docker/daemon.json`。`ps -ef | grep dockerd` 看实际 `--config-file` 路径，改对的那份。**注意 `/var → /tmp`，重启 NAS 后 `/tmp/dockerd/daemon.json` 会被 UGOS 模板重新生成，要持久化建议从 UGOS Web UI 配镜像加速。**

**Q: Mac 主 daemon 配了 mirror，buildx 还是报 `failed to resolve source metadata for docker.io/library/node: TLS handshake timeout`**

buildx 用 `docker-container` driver 时，buildkit 跑在自己的容器里，**不继承主 daemon 的 `registry-mirrors`**。要在仓库根写 `.buildkitd.toml`：

```toml
[registry."docker.io"]
  mirrors = [
    "docker.1ms.run",
    "docker.1panel.live",
    "docker.m.daocloud.io",
  ]
```

然后 `docker buildx create --config ./.buildkitd.toml ...`。改 mirror 列表后要 `docker buildx rm syq-builder` + 重建，老 builder 不会热加载。

**Q: NAS 上 `docker compose up -d` 报 `'compose' is not a docker command`**

UGOS 自带 docker 20.10.16 不带 compose 插件。要么 §2.4 的 docker run 路线，要么从 `docker:24` 镜像里抽 plugin 装到 `~/.docker/cli-plugins/`（GitHub releases 国内多半 wget 不下来，绕开）。

**Q: pnpm install 卡在 `ERR_PNPM_FETCH_502` / `ERR_SOCKET_TIMEOUT`**

镜像源（npmmirror、tencent 等）有时候抽风。Dockerfile 已经配了 5 次 retry + 长 timeout，并把 pnpm store 挂成 buildkit cache 跨 build 持久。重跑 build 通常能补上漏的包。换镜像源：`--build-arg NPM_REGISTRY=https://mirrors.cloud.tencent.com/npm/`。

---

## 6. 待办（不在 MVP 范围）

- 自动化备份脚本（cron + 保留最近 30 天）
- Watchtower / Diun 镜像更新通知
- Prometheus + Grafana 监控（家用工具不必要，记下以防以后想看用量）
- 第三期 AI 接入后：把 API key 放进 NAS 上的 `.env`，**绝不要 commit**，`.gitignore` 里要 ignore `.env`
