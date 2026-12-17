# Mossfolio 图库管理

管理端基于 [Vben Admin 5.8.0 的 web-naive](https://github.com/vbenjs/vue-vben-admin/tree/d3651295f788ea189566106f4b951ddfcf5e3be1/apps/web-naive) 构建，保留官方布局、多标签、主题设置和 Naive UI 适配器。[MIT 授权声明](VBEN-LICENSE.txt) 随构建产物发布。Hono 服务用 SQLite 保存草稿，用 Sharp 解析上传图片并生成缩略图。公开图库继续由 Cloudflare Pages 从 GitHub 的 main 分支构建。无需运行 Perch。

## 打开

在已有 SSH 配置的 Windows 电脑上，从本目录执行 `powershell.exe -NoProfile -File .\open.ps1`。它会打开后台，保留终端即可使用。按 Ctrl+C 断开隧道。也可以手动连接。

```sh
ssh -NT -o ExitOnForwardFailure=yes -L 127.0.0.1:18740:/opt/mossfolio-admin/run/admin/web.sock -L 127.0.0.1:18741:/opt/mossfolio-admin/run/preview/web.sock greencloud
```

后台为 http://127.0.0.1:18740/ ，预览为 http://127.0.0.1:18741/ 。请使用这两个完整地址。仅在可信的个人电脑上建立隧道，连接期间本机其他程序也能访问。默认没有公网端口。请不要在默认配置下把套接字代理到公网。

## 导航和偏好

默认打开作品库。使用侧栏进入不同功能区，在顶部标签页之间切换。偏好设置可以调整主题、布局、标签页和切换动画。保留标签页缓存时，切回作品页可继续使用原来的筛选条件。关闭浏览器前仍需保存草稿。页面使用哈希路由，例如 `/#/publish`，现有反向代理无需新增路由规则。

管理端沿用 SSH 私有访问，不使用 Vben 演示账号和模拟接口。切换主题或清除偏好只影响本机浏览器中的后台界面。修改公开图库请进入「站点设置」并走草稿发布流程。

## 从空图库开始

1. 在模型页新建基础模型。模型名或编号尽量与文件名一致。新建 LoRA 时选择对应模型。画师需要填写触发词。编号只能用小写字母、数字、短横线和下划线，首位需是字母或数字。
2. 在作品页拖入图片。单张最多 25 MiB、4800 万像素。文件按内容去重，原图保留元数据。支持单帧 PNG、JPEG、WebP、AVIF。自动匹配使用 PNG 的 colab_grabber 记录，缺失时请手选。参数采用图库支持的字段，未收录的键不会写入展示清单。
3. 点图片修改标题、模型、LoRA 权重、画师、标签、对比组和展示参数。标签输入后按回车。勾选多图可以批量设置。相同对比组至少两张图片才会生成对比页。精选顺序越小越靠前。
4. 点击保存草稿。导入会直接保存到服务器草稿，其他编辑须先点保存。发布中心列出变更，构建预览后检查效果。确认原图及其附带信息都可公开，再点确认发布。一次发布对应一次普通 Git 推送。Pages 会独立部署，刷新状态可对照线上版本。
5. 在内容历史中可将最近 30 个内容提交内包含站点配置的版本恢复到草稿。重新预览并发布会创建新提交。恢复不会回退前端代码。放弃草稿将载入远端最新版。导出草稿只包含清单，不包含图片。

## 数据和权限

- 前端仓库副本位于 `data/repository`，只由服务管理。服务器启动时首次克隆，日常使用同步按钮获取 main。后端仅暂存 content 下的站点设置、模型、LoRA、画师、作品清单及图片和对应的参数文件。新图写入 `content/works/uploads/`。模型、LoRA、画师的修改保存在各自的 JSON 文件中。
- 服务器用独立的 GitHub 可写部署密钥。密钥权限覆盖整个前端仓库，文件范围由后台代码限制。保管好 data 目录，停用时从前端仓库撤销部署密钥。不要将私钥复制到镜像、仓库或构建服务。
- 提交前重新获取远端，校验预览的文件树。拉取遇到内容冲突时保留草稿并停止，先导出清单并备份 data，确认如何合并再放弃或重做草稿。不会强推。多个浏览器修改同一版草稿时，过期保存会被拒绝。
- `data/admin.db` 保存版本和草稿，`data/blobs` 保存原图和缩略图。删除作品只从当前版本移除，图片仍可能在草稿缓存、仓库历史、旧部署或浏览器缓存中。定期检查磁盘用量。备份时先停本项目的容器，然后加密备份整个 data 和 .env。
- 两个容器共用一份镜像。admin 负责管理、存储和 Git 操作。preview 只接收预览源码包，不挂载私钥或 SQLite。预览会安装前端锁文件指定的依赖并执行构建，只连接受信任的仓库。预览是单用户共享的最新一次构建。
- 需要公网后台时，在 Cloudflare Access 建立仅指定邮箱可访问的应用。配置 HTTPS 的 ADMIN_ORIGIN、ACCESS_TEAM（团队名前缀）、ACCESS_AUD 和 ACCESS_EMAIL，代理须保留 Host 和 Access JWT 请求头。服务会验证 Access 的签名、颁发方、受众、有效期和邮箱。预览仍通过 SSH 访问。

## 部署和检查

在专用目录放置 compose.yml 和权限为 600 的 .env，填写 REMOTE（SSH Git 地址）、SITE_URL（前端 HTTPS 地址）和 ADMIN_IMAGE。创建 data、jobs、results、workspace、run/admin、run/preview 子目录，归属 UID 和 GID 1000，权限 700，父目录仅允许运维账号访问。将专用私钥和已核实的主机公钥列表分别置于 data/publish 和 data/known_hosts。私钥权限 600。

```sh
docker compose config --quiet
docker compose up -d
docker compose ps
```

建议使用 Node.js 24.12 以上的 24.x 版本，并安装 Git 和 tar。首次构建时，`scripts/vben.mjs` 会从官方仓库获取固定提交，在忽略的 `.cache/` 下准备独立工作区，使用锁定的 pnpm 和上游锁文件安装依赖。项目中的 `src/` 提供业务路由、布局插槽和图库页面，覆盖演示业务。官方入口、主题、组件适配器和语言包保留在构建工作区。不要直接修改缓存。

在项目根目录执行 `npm ci`、`npm run build` 和 `npm test`。测试创建独立临时仓库。GitHub Actions 还会执行 Chromium 交互测试，通过后将 main 镜像和提交号标签推送到 GHCR。服务器有私有包读取权限时，可将 ADMIN_IMAGE 指向对应版本再执行 `docker compose pull && docker compose up -d`。也可从指定提交构建本地镜像，并在 .env 指向本地标签。更新容器不会清理 data。
