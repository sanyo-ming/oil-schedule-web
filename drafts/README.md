# 草稿目录（drafts）

此目录存放管理员通过 `admin.html` 提前录入的次日排班草稿（文件名格式：`YYYY-MM-DD.json`）。

- GitHub Pages 仅发布 `site/` 目录，**此目录中的草稿不会出现在客户网页上**。
- 每天北京时间 **15:00**，GitHub Actions（`.github/workflows/publish-1500.yml`）会自动将当日/次日草稿合并进 `site/data/published.json` 并重新部署公开网页。
