# Docker + GitHub Actions 自动部署指南

本方案通过 GitHub Actions 自动构建 `api` 和 `web` 的 Docker 镜像并推送到 GitHub Container Registry (`ghcr.io`)，随后通过 SSH 在服务器上使用 `compose.prod.yaml` 拉取镜像并启动服务。

## 1. GitHub 仓库 Secrets 配置

在 GitHub 仓库的 **Settings → Secrets and variables → Actions** 中添加以下 Repository secrets：

| Secret 名称 | 必填 | 说明 |
| --- | --- | --- |
| `SERVER_HOST` | 是 | 服务器 IP 或域名 |
| `SERVER_USER` | 是 | SSH 登录用户名（需具备 `docker` 执行权限） |
| `SERVER_SSH_KEY` | 是 | 用于登录服务器的 SSH 私钥（OpenSSH 格式） |
| `SERVER_PORT` | 否 | SSH 端口，默认 `22` |
| `SERVER_DEPLOY_DIR` | 否 | 服务器部署目录，默认 `/opt/drag-visual` |

## 2. 服务器一次性准备

1. 在服务器安装 Docker 与 Docker Compose 插件（`docker compose version` 可用）。
2. 在部署目录（默认 `/opt/drag-visual`）创建生产环境变量文件 `.env`：

```dotenv
POSTGRES_USER=postgres
POSTGRES_PASSWORD=请替换为强密码
POSTGRES_DB=drag_visual
DATABASE_URL=postgresql://postgres:请替换为强密码@postgres:5432/drag_visual

# 浏览器访问的地址（用于 CORS 校验）
WEB_ORIGIN=http://你的服务器域名或IP
# 使用 HTTPS 时设为 true；仅内网 HTTP 访问时设为 false
COOKIE_SECURE=false
# 对外暴露的 HTTP 端口
WEB_PORT=80

# 可选：用于加密保存的数据库连接配置（32 字节 base64）；留空则持久化到 /app/.runtime
# DATABASE_CONNECTION_KEY=
```

## 3. 触发部署

- 每次代码推送到 `main` 分支，或在 GitHub Actions 页面手动触发 `deploy` 工作流，都会自动：
  1. 并行构建并推送 `ghcr.io/zhongyi-li/drag-visual-api` 与 `ghcr.io/zhongyi-li/drag-visual-web` 镜像。
  2. 将 `compose.prod.yaml` 同步到服务器并执行 `docker compose -f compose.prod.yaml pull && docker compose -f compose.prod.yaml up -d`。
  3. `api` 容器启动时会自动执行 `prisma migrate deploy` 完成数据库迁移，随后启动服务。
