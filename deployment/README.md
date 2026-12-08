# 部署与运维：M0

## 日常开发

统一使用 `pnpm dev`、`pnpm dev:status`、`pnpm dev:restart`、`pnpm dev:stop`，详细端口与启动项见 [本地环境说明](../docs/development/local-environment.md)。开发入口为 `http://127.0.0.1:5777`；8080 容器演示与测试数据库按需启动。

## 开发数据库

仓库根目录运行 `pnpm env:init`，再执行 `docker compose --env-file .env -f deployment/compose.dev.yaml up -d --wait`。MySQL 仅暴露回环端口 13306，命名卷独立保存数据。测试使用 `.env.test` 和 `compose.test.yaml`（13307），不得共享开发数据库与凭据。已有卷的密码不会因修改环境文件自动更新，需走明确的数据库改密流程。

## 生产站点

以下为部署配置和操作流程，当前工程仍有未完成的依赖安全与恢复验收，正式生产发布前先完成验证报告中的剩余项。

1. 准备真实域名、证书和宿主 HTTPS 代理；外部入口的 Origin 必须与 APP_ORIGIN 一致。
2. 根目录执行 `APP_ORIGIN=https://实际域名 pnpm env:init --deployment`；生成 `deployment/.env`（600 权限、随机秘密），实例名等配置在此维护，禁止提交。
3. 执行 `docker compose --env-file deployment/.env -f deployment/compose.yaml config --quiet`。不要把展开后的完整 Compose 输出复制到工单，展开内容包含秘密。
4. 执行 `docker compose --env-file deployment/.env -f deployment/compose.yaml up -d --build --wait`。迁移容器在 MySQL 健康后执行，Server 等待其成功。迁移失败时停止发布、检查实际 DDL 状态，以新增迁移前滚或从备份恢复；不重写已执行迁移。
5. 宿主 HTTPS 代理将请求转到 `http://127.0.0.1:8080`，保留浏览器 Origin 和 Host，必须用真实连接地址覆盖 `X-Forwarded-For`（Nginx 使用 `proxy_set_header X-Forwarded-For $remote_addr;`，不可追加用户传入值），设置合理超时和请求体限制。容器 Nginx 转发 /api/v1，静态页面同源访问 API。生产 Secure Cookie 不支持通过 HTTP 直接登录。
6. 用隐藏输入设置单次 `INIT_ADMIN_USERNAME` 和 `INIT_ADMIN_PASSWORD`，执行：

```bash
docker compose --env-file deployment/.env -f deployment/compose.yaml run --rm \
  -e INIT_ADMIN_USERNAME -e INIT_ADMIN_PASSWORD server \
  node dist/packages/database/src/cli.js admin
unset INIT_ADMIN_USERNAME INIT_ADMIN_PASSWORD
```

管理员不能重复初始化，首次登录强制改密。`seed` 显式同步代码注册的操作权限并补齐系统超级管理员权限，不覆盖客户角色和导航。升级后执行一次 `pnpm db:seed`（容器使用同镜像的 CLI seed），不得重复初始化管理员。

## 健康与重启

`docker compose --env-file deployment/.env -f deployment/compose.yaml ps` 查看健康状态。`GET /api/v1/health/live` 为进程探针，`GET /api/v1/health/ready` 检查 MySQL。除健康、登录与刷新外默认认证，所有业务接口只用 GET / POST。Server 优雅关闭时销毁连接池。

开发停机使用对应文件的 `down`，不添加 `-v`；命名卷保留数据。禁止无范围 prune。生产单实例升级先停写、备份并验证，再运行唯一迁移、更新应用、冒烟后开放访问。

## 备份与恢复边界

本阶段只保存 MySQL 持久卷，未启用文件能力。上线前需要在目标环境完成数据库备份、异地保存和恢复演练。不要仅复制运行中的 MySQL 数据目录作为一致性备份，也不要仅回退镜像假定数据库结构已回退。当前不承诺 RPO / RTO，不声称已完成正式版备份恢复验收。

镜像固定版本标签；首次交付前在目标架构记录镜像 digest、锁文件摘要和迁移清单。当前 Server 镜像保留完整 pnpm 工作区以保持依赖链接，镜像裁剪在后续有体积与维护指标时实施。

## 构建缓存

两个 Dockerfile 默认从固定 Node 镜像构建，先按各工作区 manifest 冻结安装，再复制源码并执行依赖重建／stub 和应用构建。新增工作区时同步 manifest COPY 清单。

`BUILD_BASE_IMAGE` 可指定受控的、相同 Node 版本的预备依赖缓存镜像；本次网络下载停滞时使用本机 pnpm 的原始内容缓存完成容器内 `--offline --frozen-lockfile` 校验，保存为 `dev-platform-dependency-cache:verified`，再用于容器构建。缓存不发布，默认干净构建仍使用 Dockerfile 的 Node 基底和冻结锁文件。

## 真实来源与认证限流

Server 默认不信任任何转发头；独立部署时通过 `TRUSTED_PROXY_IPS` 指定直连代理的明确 IP 列表（逗号分隔），不接受全信任、固定跳数或网段。直连客户端更换 `X-Forwarded-For` 不能改变限流来源。

Compose 使用独立 proxy 网络：Nginx 固定地址 `PROXY_WEB_IP`（默认 `172.30.42.2`），Server 只信任该地址。Nginx 只信任 `PROXY_GATEWAY_IP`（默认 `172.30.42.1`）提供的来源，再覆盖转发给 Server 的地址；该网关对应宿主 HTTPS 代理。Web 端口必须继续仅绑定回环地址，宿主代理必须覆盖来源头。多层代理或 Docker 运行时的实际来源不同，应先明确实际直连地址并验证，不得改成全信任。

网络与已有网络冲突时，成套调整 `PROXY_NETWORK_SUBNET`、`PROXY_WEB_IP`、`PROXY_GATEWAY_IP`，地址必须在该网段内且互不冲突。`deployment/nginx/default.conf` 是入口脚本渲染的模板，不能直接作为未渲染配置挂载；Web 镜像只替换 `PROXY_GATEWAY_IP`，保留 Nginx 自身变量。

本地回归：先 `pnpm build:server`，再 `pnpm exec tsx --test tests/proxy.test.ts`；有 Docker 和本地 Node／Nginx 镜像时执行 `pnpm exec tsx tests/proxy-deployment.ts`，使用独立临时网络（`172.30.43.0/24`）及容器，结束后清理本次资源，不连接数据库。
