@echo off
chcp 65001 >nul
title 佳能照片风格目录
cd /d "%~dp0"

where python >nul 2>nul
if errorlevel 1 (
    echo 未找到 Python，请先安装 Python，或使用 GitHub Pages 在线版。
    pause
    exit /b 1
)

echo 打开浏览器，访问 http://localhost:8080/
echo 在此窗口按 Ctrl+C 停止本地服务。
start "" "http://localhost:8080/"
python -m http.server 8080
if errorlevel 1 pause
