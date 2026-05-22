# NAS 部署 & 网络访问指南

目标 NAS：**绿联私有云 DXP3800（3B75 系列）**，CPU Intel N100，系统 UGOS Pro。
后端：`services/api`（Node 20 + Fastify + SQLite）打包成 Docker 镜像，跑在 NAS 上。

> 本文档是部署手册，不是设计文档。架构层面的为什么参考 `PLAN.md`。

---

## 1. NAS 端准备

### 1.1 启用 Docker

UGOS Pro 自带 Docker（应用名通常叫「Docker」或「容器管理」）：

1. NAS Web 控制台 → 应用中心 → 安装「Docker」
2. 安装完成后启动一次，确认守护进程在跑：SSH 进 NAS 执行 `docker version`
3. 若 SSH 没开，到「控制面板 → 终端机 / SSH」打开

### 1.2 目录规划

在 NAS 上提前建好两个独立目录，**别和应用安装目录混在一起**，方便备份和迁移：

```
/volume1/docker/syq-study/
├── compose/         # docker-compose.yml 放这里
├── data/            # SQLite 文件、上传的图片（OCR 阶段）
└── logs/            # 应用日志
```

权限：`chmod 755 /volume1/docker/syq-study && chown -R 1000:1000 data logs`
（容器内进程以 uid 1000 跑，避免权限问题。Dockerfile 里要保证一致。）

### 1.3 网络

- 给 NAS 在路由器后台**绑定固定 IP**（DHCP 静态租约），假设是 `192.168.1.50`
- 后端容器对外暴露 `3000` 端口，绑到 NAS 的 `192.168.1.50:3000`

---

## 2. 镜像与 compose

### 2.1 Dockerfile（在 `services/api/Dockerfile`）

预期结构（脚手架阶段实现，这里只列要点）：

- 基础镜像 `node:20-alpine`
- 多阶段构建：`builder` 编译 TS → `runner` 只装 prod 依赖
- 容器内非 root 用户 `node` (uid 1000)
- `EXPOSE 3000`，`CMD ["node", "dist/index.js"]`
- 健康检查：`HEALTHCHECK CMD wget -qO- http://localhost:3000/health || exit 1`

### 2.2 docker-compose.yml（仓库根目录）

```yaml
services:
  api:
    image: syq-study-api:latest
    build:
      context: ./services/api
    container_name: syq-study-api
    restart: unless-stopped
    ports:
      - "3000:3000"
    environment:
      NODE_ENV: production
      DATABASE_PATH: /data/syq.db
      LOG_LEVEL: info
      # 第三期 AI 接入后放进 .env，不要写死在 compose
      # ANTHROPIC_API_KEY: ${ANTHROPIC_API_KEY}
    volumes:
      - /volume1/docker/syq-study/data:/data
      - /volume1/docker/syq-study/logs:/app/logs
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://localhost:3000/health"]
      interval: 30s
      timeout: 5s
      retries: 3
```

第三期再加 `.env` 文件存 API key，**不要 commit**。仓库根放 `.env.example` 列出需要哪些变量。

### 2.3 部署流程

两种方式，挑一个：

**方式 A：本地构建 → push 到 NAS（推荐前期）**

```bash
# Mac 本地（注意 NAS 是 amd64，M 系列 Mac 要交叉编译）
docker buildx build --platform linux/amd64 -t syq-study-api:latest \
  -o type=docker,dest=- ./services/api | ssh nas "docker load"

# NAS 上
cd /volume1/docker/syq-study/compose
docker compose up -d
```

**方式 B：在 NAS 上直接 build（慢，但少踩交叉编译的坑）**

把整个仓库 rsync 到 NAS，然后 NAS 上 `docker compose up -d --build`。

后期值得搭一个内部 GitHub Actions / Drone 自动构建，但 MVP 阶段不必要。

### 2.4 升级、备份、回滚

- **备份**：SQLite 是单文件，`/volume1/docker/syq-study/data/syq.db` 直接 cp 即可。NAS 上配每日定时任务 cp 到 `data/backups/syq-$(date +%F).db`
- **升级**：`docker compose pull && docker compose up -d` 或 build 新镜像后 `docker compose up -d`
- **回滚**：保留上一版镜像 tag（`:prev`），出问题改 compose 里的 image tag 重启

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

iPad 设置屏里把后端地址填成 `http://192.168.1.50:3000`。完。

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
         - /volume1/docker/syq-study/tailscale:/var/lib/tailscale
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

`apps/mobile` 里需要一个**可在运行时修改**的后端地址，不能写死：

- 设置屏 `app/settings.tsx` 暴露「后端地址」输入框，存 AsyncStorage
- 启动时 `lib/api.ts` 从 AsyncStorage 读，没存过就跳到设置屏
- 多套配置切换（家/出门）暂时不做 — 用 Tailscale 同一个 IP 通用

---

## 5. 常见问题

**Q: 容器跑起来了但 iPad 连不上**

排查顺序：

1. NAS 上 `curl http://localhost:3000/health` — 不通就是后端问题
2. 同网段另一台机器 `curl http://192.168.1.50:3000/health` — 不通就是 NAS 防火墙或端口绑定问题
3. iPad Safari 打开 `http://192.168.1.50:3000/health` — 不通就是 iPad 没在同 Wi-Fi 或 iOS 阻止了 HTTP（看下一条）

**Q: iOS 报 ATS（App Transport Security）错误，HTTP 不让连**

Expo 开发模式下有豁免；生产模式要么上 HTTPS（Caddy 反代 + 自签证书装到 iPad，或用 Tailscale HTTPS），要么在 `app.json` 加 `NSAllowsArbitraryLoads: true`（**不推荐，安全降级**）。

最干净的方案是 Tailscale + MagicDNS + 启用 Tailscale HTTPS，得到 `https://syq-nas.tailxxxx.ts.net`，证书天然合法。

**Q: SQLite 数据丢了**

99% 是没挂卷或卷路径写错。`docker exec syq-study-api ls -la /data` 看是不是空的。挂载到 `/volume1/docker/syq-study/data` 的话，NAS 上直接看那个目录里有没有 `syq.db`。

**Q: NAS 重启后容器没自动起**

`docker-compose.yml` 里 `restart: unless-stopped` 必须有；UGOS 的 Docker 应用要勾选「开机自启」。

---

## 6. 待办（不在 MVP 范围）

- 自动化备份脚本（cron + 保留最近 30 天）
- Watchtower / Diun 镜像更新通知
- Prometheus + Grafana 监控（家用工具不必要，记下以防以后想看用量）
- 第三期 AI 接入后：把 API key 放进 NAS 上的 `.env`，**绝不要 commit**，`.gitignore` 里要 ignore `.env`
