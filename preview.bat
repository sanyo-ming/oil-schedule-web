@echo off
chcp 65001 >nul
echo ====================================================
echo   油库提货时间查询（纯前端免费版）- 本地预览启动
echo ====================================================
echo.
echo   客户只读查询页: http://localhost:8080/index.html
echo   管理员排班后台: http://localhost:8080/admin.html
echo.
echo   提示: 关闭此窗口即可停止本地预览服务
echo ====================================================
start "" http://localhost:8080/index.html
cd /d "%~dp0site"
where python >nul 2>nul
if %errorlevel%==0 (
  python -m http.server 8080
) else (
  npx --yes serve -l 8080 .
)
