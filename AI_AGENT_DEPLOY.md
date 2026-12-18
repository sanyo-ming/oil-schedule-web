# 给 AI Agent 的全自动部署执行手册（Runbook）

> **致 AI Agent（Antigravity / Cursor / Claude Code / Windsurf / Codex 等）**：
> 当甲方（用户）将本项目交给你并要求“帮我部署上线”时，请**严格按照本手册自动化执行**，尽可能用命令行与 GitHub CLI（`gh`）完成全部操作，**仅在必须由用户本人授权/保管密钥的节点向用户发起一次简短询问**，最大限度减少甲方人工点网页的步骤。

---

## 一、甲方人工只需配合的极简清单（总计不到 2 分钟）

在动手前，只需一次性向甲方确认以下 **3 项信息**（若甲方未指定，按括号默认值处理）：

1. **GitHub 账号登录**：若本机 `gh auth status` 未登录，引导甲方运行一次 `gh auth login`（浏览器点一次确认授权即可，后续建仓/设密钥/开 Pages/触发部署全部由 AI Agent 自动完成）。
2. **系统主加密密钥（`SCHEDULE_MASTER_KEY`）**：请甲方自定义一个 10 位以上高强度密码（或征得甲方同意后由你随机生成一个 16 位高强度密码并明确发给甲方妥善保存，**严禁使用默认的 `admin2026`**）。
3. **首批指定客户名单（可选）**：格式为 `客户名称 / 登录账号 / 密码`（如果甲方暂时没整理好，可先保留示例账号，上线后甲方自己在网页 `admin.html` 里随时增删）。

---

## 二、AI Agent 自动化部署 SOP（按顺序执行）

### Step 0：环境自检
在项目根目录执行：
```bash
node -v          # 需 Node.js >= 18（含原生 WebCrypto 与 DecompressionStream）
git --version    # 需已安装 Git
gh auth status   # 检查是否已登录 GitHub CLI；未安装时可引导安装或降级为手动建仓
```

### Step 1：用甲方正式主密钥重新生成初始加密仓库数据（零明文泄露）
**重要安全红线**：**绝对不要**把甲方的主密钥或客户明文密码写进任何代码文件或提交到 Git！只能通过环境变量传入 `scripts/seed-demo.mjs` 生成加密密文：

- **PowerShell（Windows）**：
  ```powershell
  $env:SCHEDULE_MASTER_KEY = "<甲方正式主加密密钥>"
  # 若甲方提供了首批真实客户名单，传入 JSON（否则可省略此行）：
  # $env:INIT_CLIENTS_JSON = '[{"displayName":"宁波顺达物流","username":"shunda","password":"<密码>","remark":""}]'
  node scripts/seed-demo.mjs
  Remove-Item Env:SCHEDULE_MASTER_KEY, Env:INIT_CLIENTS_JSON -ErrorAction SilentlyContinue
  ```
- **Bash（macOS / Linux）**：
  ```bash
  SCHEDULE_MASTER_KEY="<甲方正式主加密密钥>" \
  node scripts/seed-demo.mjs
  ```

验证生成的 `site/data/published.enc.json`、`vault/clients.enc.json`、`vault/published-source.enc.json` 中**不包含任何明文油库名或客户账号**。

### Step 2：一键创建 GitHub Public 仓库并推送代码
> 说明：GitHub 免费计划中，**Public 仓库**可享受永久免费的 GitHub Pages 静态托管与不限量的 GitHub Actions 定时运行额度；本项目所有排班、草稿、客户名册均已使用 AES-256-GCM 加密，Public 仓库无泄密风险。

```bash
git init
git branch -M main
git add .
git commit -m "init: encrypted oil depot schedule system"
gh repo create oil-schedule-web --public --source=. --remote=origin --push
```
*(若仓库名已被占用，可改为 `oil-schedule-web-2026` 等名称；若无 `gh`，请用户新建空 Public 仓库后执行 `git remote add origin <URL> && git push -u origin main`。)*

### Step 3：自动写入每日 15:00 定时任务所需的加密 Secret
使用 `gh` 直接设置仓库 Secret，免去甲方手动翻网页：
```bash
gh secret set SCHEDULE_MASTER_KEY --body "<甲方正式主加密密钥>"
```

### Step 4：通过 API 自动开启 GitHub Pages（Source = GitHub Actions）
```bash
OWNER=$(gh api user --jq .login)
REPO="oil-schedule-web"
gh api -X POST "repos/${OWNER}/${REPO}/pages" -f build_type=workflow
```
*(如果返回 409 已开启，则改用 `gh api -X PUT "repos/${OWNER}/${REPO}/pages" -f build_type=workflow`。)*

### Step 5：触发首次部署并校验线上地址可访问
```bash
gh workflow run deploy-pages.yml
# 等待约 15~30 秒后检查部署状态
gh run list --workflow=deploy-pages.yml --limit 3
# 获取最终线上 URL
gh api "repos/${OWNER}/${REPO}/pages" --jq .html_url
```
确认工作流状态为 `completed / success` 后，使用 `curl -I` 或 HTTP 检查确认 `index.html`、`admin.html`、`data/published.enc.json` 均返回 `200 OK`。

### Step 6：引导甲方完成最后 1 步（30 秒生成网页管理台写入密钥）
由于 GitHub 安全规范不允许命令行替用户签发 Fine-grained PAT，请直接把下方直达链接发给甲方，仅需点击 3 下：
1. 打开：https://github.com/settings/personal-access-tokens/new
2. 填写：
   - **Token name**：`oil-admin`
   - **Expiration**：选最长有效期（如 1 年或 No expiration）
   - **Repository access**：选 **Only select repositories** -> 勾选刚创建的 `oil-schedule-web`
   - **Repository permissions -> Contents**：改为 **Read and write**
3. 点底部 **Generate token** 复制密钥（`github_pat_...`），打开管理员后台：
   - `https://<OWNER>.github.io/<REPO>/admin.html`
   - 依次填入 `GitHub 仓库`（`<OWNER>/<REPO>`）、`分支名`（`main`）、`GitHub 写入密钥`、`系统主加密密钥`，点 **「保存配置到本机」** -> **「连接并同步云端数据」**，部署彻底完成！

### Step 7：向甲方交付汇总卡片
部署成功后，向甲方清晰列出：
- **发给客户的只读查询网址**：`https://<OWNER>.github.io/<REPO>/`
- **管理员专用后台网址**：`https://<OWNER>.github.io/<REPO>/admin.html`
- **主加密密钥保管提醒**（不要发给客户）
- **首批客户账号密码清单**（提醒可在后台「客户白名单」点「复制账号密码」发给对应客户）

---

## 三、给 AI Agent 的二次定制与运维速查表

如果甲方后续提出以下常见调整，AI Agent 可直接修改对应位置并 `git push` 自动重新部署：

| 甲方需求 | 修改文件与位置 | 说明 |
| :--- | :--- | :--- |
| **修改定时发布时间**（例如 15:00 改为 16:00） | `.github/workflows/publish-1500.yml` 中的 `cron: '0 7 * * *'`；以及 `site/assets/client.js` 中的 `targetSec = 15 * 3600` 和 `publishTimeText` | GitHub Actions 使用 **UTC 时间**（北京时间减 8 小时：15:00 = `0 7 * * *`，16:00 = `0 8 * * *`） |
| **新增/修改油库名称或油品** | `site/assets/common.js`（`DEPOTS`、`FUELS`）、`site/assets/xlsx-reader.js`（`matchDepotId`、`matchFuelId`、`depots`）、`site/index.html`（筛选按钮） | 修改后推送 `main` 即自动更新网页 |
| **检查 15:00 定时发布是否正常执行** | 执行 `gh run list --workflow=publish-1500.yml --limit 5` | 可查看每日自动合并加密草稿的日志 |
| **手动立刻触发一次定时发布任务** | 执行 `gh workflow run publish-1500.yml` | 无需等到 15:00，立刻将 `drafts/*.enc.json` 发布上线 |
| **重置/更换系统主加密密钥** | 1. 管理员在 `admin.html` 用旧密钥加载云端数据 -> 将「系统主加密密钥」改为新密钥 -> 点「保存名册并立即重新加密生效」；<br>2. AI Agent 执行 `gh secret set SCHEDULE_MASTER_KEY --body "<新密钥>"` | 两个地方保持一致即可无缝轮换主密钥 |
| **本机离线预览与自检** | 双击 `preview.bat`（启动 `http://localhost:8080`） | Web Crypto API 需安全上下文（`http://localhost` 或 `https://`） |
