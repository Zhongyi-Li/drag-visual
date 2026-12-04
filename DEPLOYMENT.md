# 部署架构与流程说明

本文档记录 `drag-visual` 项目的生产部署架构、核心配置文件以及日常发布与运维流程。

---

## 1. 部署架构总览

生产环境采用 **宿主机 Nginx 反向代理 + Docker Compose 容器化编排**，所有业务服务运行在独立的 Docker 容器网络中，与宿主机环境解耦。

```mermaid
flowchart LR
    User["浏览器 (http://103.236.92.40:45271)"] -->|"公网 NAT 45271 → 80"| HostNginx["宿主机 Nginx (:80)"]
    HostNginx -->|"反代 127.0.0.1:8080"| Web["web 容器 (nginx:1.27-alpine, :80)"]
    Web -->|"静态资源 (SPA)"| Dist["apps/web/dist"]
    Web -->|"API / SSE 反代 (api:3000)"| Api["api 容器 (Node 24, :3000)"]
    Api -->|"内网 5432"| Pg["postgres 容器 (postgres:16-alpine)"]
    Pg --- PgVol[("卷: drag_visual_postgres_data")]
    Api --- RtVol[("卷: drag_visual_api_runtime (/app/.runtime)")]
```

### 服务与端口规划

| 层级 | 组件 | 监听 / 映射端口 | 说明 |
| --- | --- | --- | --- |
| 公网入口 | 云主机 NAT | `45271` → `80` (Web) / `45117` → `22` (SSH) | 外部通过 `45271` 访问站点，通过 `45117` 进行 SSH 部署 |
| 宿主机反代 | Host Nginx | `0.0.0.0:80` → `127.0.0.1:8080` | 配置文件 `/etc/nginx/sites-available/drag-visual`，支持 `/agent/` 流式缓冲关闭与 `50m` 上传限制 |
| 前端容器 | `drag-visual-web` | 宿主机 `8080` → 容器 `80` | 托管 `apps/web/dist`，并将 `/api/auth`、`/dashboards`、`/published-dashboards`、`/datasets`、`/health`、`/openapi`、`/agent/` 转发至 `api:3000` |
| 后端容器 | `drag-visual-api` | 仅 Docker 内网 `3000` | 启动时自动执行 `prisma migrate deploy` 后运行 `node apps/api/dist/main.js` |
| 数据库容器 | `drag-visual-postgres` | 仅 Docker 内网 `5432` | 不暴露到宿主机，避免与宿主机现有 Postgres 冲突；数据持久化到 `drag_visual_postgres_data` 卷 |

---

## 2. 仓库内相关文件

- `apps/api/Dockerfile`：多阶段构建 `@drag-visual/contracts`、Prisma Client 与 `@drag-visual/api`，入口 `CMD` 自动执行数据库迁移并启动 API。
- `apps/web/Dockerfile` 与 `apps/web/nginx.conf`：多阶段构建前端静态资源并打包进 `nginx:1.27-alpine`，配置 SPA 路由回退及后端接口/SSE 反代。
- `compose.prod.yaml`：生产环境容器编排文件（`postgres`、`api`、`web` 及持久化卷）。*注：根目录 `compose.yaml` 保留用于本地开发启动 Postgres。*
- `.dockerignore`：排除 `node_modules`、`dist`、`.env`、测试报告与文档等非构建上下文文件。
- `scripts/deploy.sh`：本地一键交叉编译与 SSH 部署脚本（当前主力发布方式）。
- `.github/workflows/deploy.yml` 与 `docs/deploy/docker-github-actions.md`：GitHub Actions + GHCR 自动构建部署配置（当服务器可直接连通 `ghcr.io` 与 GitHub Runner 时可启用）。

---

## 3. 日常发布流程（本地一键部署）

由于生产服务器当前网络无法直连 GitHub / `ghcr.io`，日常采用 `scripts/deploy.sh` 在本机完成 `linux/amd64` 镜像构建并加密传输到服务器上线。

### 前置条件
1. 本机已启动 **Docker Desktop**（支持 `docker buildx`）。
2. 本机存在部署私钥 `~/.ssh/drag_visual_deploy`（对应公钥已写入服务器 `/root/.ssh/authorized_keys`，且服务器 `sshd` 已启用 `PubkeyAuthentication yes`）。
3. 服务器 `/opt/drag-visual/.env` 已配置好生产环境变量（`POSTGRES_USER`、`POSTGRES_PASSWORD`、`POSTGRES_DB`、`DATABASE_URL`、`WEB_ORIGIN`、`COOKIE_SECURE`、`WEB_PORT=8080`）。

### 执行部署
在项目根目录运行：

```bash
./scripts/deploy.sh
```

脚本会自动完成以下 4 个阶段：
1. **构建镜像**：以当前 Git commit 短哈希为 tag，构建 `drag-visual-api:<tag>` 与 `drag-visual-web:<tag>`（`linux/amd64`）。
2. **同步编排文件**：通过 `scp` 将 `compose.prod.yaml` 上传至服务器 `/opt/drag-visual/compose.prod.yaml`。
3. **传输镜像**：通过 `docker save | gzip | ssh ... "gunzip | docker load"` 将镜像压缩直传服务器 Docker，不依赖外部镜像仓库。
4. **滚动更新**：在服务器执行 `docker compose -f compose.prod.yaml up -d --remove-orphans`，等待数据库健康检查与 Prisma 迁移完成后启动服务，并清理旧的悬空镜像。

### 可选参数覆盖
可通过环境变量临时覆盖默认目标（例如切换服务器或指定 tag）：

```bash
TAG=v1.0.0 SERVER_PORT=45117 ./scripts/deploy.sh
```

---

## 4. 服务器常用运维命令

SSH 登录服务器后进入 `/opt/drag-visual`：

```bash
cd /opt/drag-visual

# 查看容器运行状态
docker compose -f compose.prod.yaml ps

# 查看后端 / 前端 / 数据库日志
docker compose -f compose.prod.yaml logs -f api
docker compose -f compose.prod.yaml logs -f web
docker compose -f compose.prod.yaml logs -f postgres

# 重启单个服务
docker compose -f compose.prod.yaml restart api

# 回滚到指定历史镜像 tag（先用 docker images 查看本地已有 tag）
API_IMAGE=drag-visual-api:<旧tag> WEB_IMAGE=drag-visual-web:<旧tag> docker compose -f compose.prod.yaml up -d
```
