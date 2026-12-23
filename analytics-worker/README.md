# 免费云端访问量统计服务部署指南（Cloudflare Workers + KV · ¥0 永久免费）

由于 GitHub Pages 是纯静态托管，无法在服务端记录跨设备访客的真实 IP。本目录提供了一个 **零费用、免服务器** 的 Cloudflare Worker 脚本（`worker.js`），免费额度为 **10 万次请求/天**，支持：
- 自动提取真实访客 IP（`CF-Connecting-IP`）与归属地；
- **同 IP 10 分钟会话去重**（短期内多次刷新只算 1 次，间隔满 10 分钟记为新一次访问）；
- 管理员密钥鉴权（普通客户绝无法读取 IP 访问明细）。

## 2 分钟网页端部署步骤（不用装任何工具）
1. 注册/登录免费 [Cloudflare 控制台](https://dash.cloudflare.com/)。
2. 左侧 **Storage & Databases -> KV** -> 点 **Create a namespace**，名称填 `oil_analytics_kv`。
3. 左侧 **Compute (Workers) -> Workers & Pages -> Create -> Create Worker**，名称填 `oil-analytics`，点部署后点 **Edit code**，把本目录 `worker.js` 的全部代码粘贴进去点 **Deploy**。
4. 进入该 Worker 的 **Settings**：
   - **Bindings -> Add -> KV Namespace**：Variable name 严格填 `ANALYTICS_KV`，选择刚才建的 `oil_analytics_kv`。
   - **Variables and Secrets -> Add**：Type 选 `Secret`，Variable name 严格填 `ADMIN_STATS_KEY`，Value 填一个你自定义的统计密码（例如 `Stats@2026`）。
5. 复制该 Worker 的访问网址（形如 `https://oil-analytics.你的子域.workers.dev`）。
6. 打开你的管理员后台 `admin.html` -> 展开 **「云端连接配置」** -> 填入 **「访问统计接口地址」** 和 **「访问统计管理密钥」** -> 点一次「保存名册并立即重新加密生效」，全网跨设备真实 IP 统计立刻开启！
