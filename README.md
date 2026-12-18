# 油库 24 小时提货时间查询系统（纯前端 · 一客一密 AES-256 加密 · ¥0 免费版）

专为 **宁波海能库、太仓阳鸿库、杭州梁运库** 的 **柴油、92#汽油、95#汽油** 打造的当日/次日 24 小时发货查询与通知系统：
- **彻底无云服务器、¥0 免费运行**：纯静态网页 + GitHub Pages 24 小时云端托管 + GitHub Actions 每天 15:00 自动定时发布（**部署后不需要本机开机**）。
- **100% 适配 Excel 彩色排班表**：支持管理员直接拖入《工作簿2.xlsx》自动识别 `A1` 日期、三库全称、三油品以及 24 小时 4 色状态（🟢 正常发货 / 🟡 可发库存预警 / 🔴 卸船停发 / ⚪ 非作业时间），也可在网页上用画笔随时修改当日或次日任意时段。
- **底部调度通知栏（支持手打 / Word / TXT 导入）**：管理员可在页面最下方直接输入通知，或拖入 Word（`.docx`）/ 文本（`.txt`，自动兼容 UTF-8 与 GBK）一键加密发布，显示在客户查询页最下方。
- **真正的一客一密权限控制（AES-256-GCM 信封加密）**：客户必须输入负责人分配的专属账号和密码才能解密查看；仓库和网页数据包全密文存储，**随时可单独停用/踢出任意客户而不影响其他人**，且客户**绝对只读无法修改数据**。

---

## 🚀 最省心用法：直接交给 AI Agent 一键自动部署（推荐甲方使用）

如果您不熟悉 GitHub 操作，**完全不需要自己一步步配置**！把本压缩包解压后，用任意 AI 编程助手（如 **Antigravity、Cursor、Claude Code、Windsurf、Codex** 等）打开本文件夹，直接把下面这句话发给 AI 即可：

> **复制这句话发给 AI Agent**：
> 「请先完整阅读根目录的 `AI_AGENT_DEPLOY.md`，按里面的自动化步骤帮我把这个油库提货查询项目免费部署到 GitHub Pages，配置好每日 15:00 定时加密发布和我的正式主加密密钥，尽量全自动完成。」

AI Agent 会自动帮你完成初始化加密、创建 GitHub 仓库、推送代码、设置 `SCHEDULE_MASTER_KEY` 加密环境变量、开启 GitHub Pages 并验证上线网址；**甲方人工只需扫码登录一次 GitHub + 花 30 秒生成一个写入密钥填进后台即可终身使用**。

详细自动化操作规范见 👉 **`AI_AGENT_DEPLOY.md`**。

---

## 一、现在就能在本机立刻预览体验（统一登录自动区分管理员 / 客户）

1. **双击项目根目录的 `preview.bat`**（会自动在浏览器打开 `http://localhost:8080/index.html`）。
2. **统一登录页内置 3 个演示账号**（无需 GitHub，直接输账号密码体验角色隔离）：
   - **管理员账号**：`admin` / `Admin@2026`（登录后顶部自动出现「管理后台」入口，进入即可拖入 `工作簿2.xlsx`、改当日时段、发 Word/TXT 通知、增删客户与其他管理员）
   - **只读客户 1**：`kehu1` / `123456`（宁波顺达物流，仅可只读查询，完全看不到任何管理入口）
   - **只读客户 2**：`kehu2` / `123456`（杭州华通油运，可用于测试在管理台单独停用踢出）
3. **测试多管理员免 GitHub 协作**：
   - 用 `admin / Admin@2026` 登录后进入「管理后台」-> 展开「云端连接配置」填入你自己的 GitHub 仓库/Token/主密钥 -> 切到「账号与权限管理」新增同事为「管理员」并点绿色按钮重新加密发布。
   - 此后你同事在任何电脑/手机打开同一个网址，**直接输他的管理员账号密码就能进入管理后台上传 Excel 和发通知，全程不需要 GitHub 账号、也不用填任何 Token！**

> 注：浏览器原生 AES-256 加密 API 需要安全上下文（`http://localhost` 或 `https://`），本地预览请使用 `preview.bat` 打开 `http://localhost:8080/index.html`。

---

## 二、手动部署到 GitHub（若不用 AI Agent，共 4 步 · 永久 ¥0）

### 第 1 步：创建 Public 仓库并上传代码
1. 登录 [GitHub](https://github.com/) 新建一个 Public 仓库（例如 `oil-schedule-web`）。
2. 在本目录上传代码到 `main` 分支：
   ```powershell
   git init
   git branch -M main
   git add .
   git commit -m "init: encrypted oil schedule system"
   git remote add origin https://github.com/你的用户名/oil-schedule-web.git
   git push -u origin main
   ```

### 第 2 步：设置主加密密钥 Secret（供每日 15:00 自动定时发布使用）
1. 进入仓库 **Settings -> Secrets and variables -> Actions -> New repository secret**。
2. Name 填写：`SCHEDULE_MASTER_KEY`
3. Secret 填写：**你自己设定的高强度主密钥**（切勿使用演示默认值 `admin2026`，请妥善保管）。

### 第 3 步：开启 GitHub Pages
1. 进入仓库 **Settings -> Pages** -> Build and deployment 的 **Source** 选择 **GitHub Actions**。
2. 切到顶部 **Actions -> 网页内容更新自动部署 -> Run workflow** 运行一次，约 30 秒生成永久免费网址：
   - **发给客户的查询页**：`https://你的用户名.github.io/oil-schedule-web/`
   - **管理员专用后台**：`https://你的用户名.github.io/oil-schedule-web/admin.html`

### 第 4 步：生成管理员写入密钥并替换演示账号
1. 访问 https://github.com/settings/personal-access-tokens/new ：
   - Repository access：仅勾选 `oil-schedule-web`
   - Permissions -> Repository permissions -> **Contents** 设为 **Read and write**
   - 生成并复制密钥（`github_pat_...`）。
2. 打开 `admin.html`，填入你的 `用户名/仓库名`、Token 和第 2 步设定的 **主加密密钥** -> 点「保存配置到本机」。
3. 切到 **「客户白名单」** Tab，删除 2 个演示账号，添加真实客户，点 **「保存名册并立即重新加密生效」** 即可正式投产！

---

## 三、日常使用（部署后无需本机开机，每天 15 秒）

- **15:00 前录次日排班**：在 Excel 填好 4 种底色保存 `.xlsx` -> 打开 `admin.html` 拖入上传区 -> 点 **「加密保存草稿（等 15:00 自动发布）」** 即可关机离开；北京时间 15:00 云端自动解密草稿并加密上线。
- **当日突发变动（随时更新当天时段）**：点 **「修改当日（可随时更新）」** -> 拖入新 Excel 或用画笔直接涂改几个小时 -> 点 **「立即加密发布到客户页」**，约 20 秒全员生效。
- **发布调度通知 / 公告**：在 `admin.html` 最下方手打输入或拖入 **Word（`.docx`）/ TXT** 文件，点 **「立即加密发布此通知」**，即刻显示在客户页最下方。
- **客户权限管理**：在「客户白名单」随时新增、一键复制账号密码发给客户、改密或单独停用踢出，点绿色按钮重新加密即刻生效。

---

## 四、项目目录结构说明

```text
oil-schedule-web/
├── AI_AGENT_DEPLOY.md             # 给 AI Agent 的全自动一键部署执行手册
├── README.md                      # 完整使用与手动部署说明
├── preview.bat                    # Windows 双击一键本地预览脚本
├── .github/workflows/
│   ├── publish-1500.yml           # 每日北京时间 15:00 云端自动解密草稿并加密发布
│   └── deploy-pages.yml           # site/ 变更后自动部署到 GitHub Pages
├── scripts/
│   ├── crypto-node.mjs            # Node.js 端 AES-256-GCM 信封加密库
│   ├── publish.mjs                # 15:00 定时合并加密草稿脚本
│   └── seed-demo.mjs              # 初始加密库生成脚本（支持环境变量传主密钥与客户清单）
├── drafts/                        # 存放加密后的次日待发布草稿（不对外暴露）
├── vault/                         # 存放主密钥加密的客户名册与源排班库（不对外暴露）
└── site/                          # 唯一对外发布的纯静态网页目录
    ├── index.html                 # 客户只读查询页（加密登录 + 24小时排班 + 底部公告）
    ├── admin.html                 # 管理员发布台（Excel导入 + 24小时画笔 + 通知发布 + 白名单）
    ├── assets/                    # 样式、加密引擎、Excel解析器、Word/TXT解析器、页面脚本
    └── data/
        ├── published.enc.json     # 公开密文数据包（绝无明文数据或明文账号）
        └── published-enc-fallback.js
```
