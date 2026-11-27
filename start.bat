@echo off
title TransPort - 轻量级 SSH 端口转发客户端
echo ===================================================
echo   TransPort (Rust + Tauri 轻量版) - 一键启动
echo ===================================================
echo.
if exist "%~dp0release\TransPort.exe" (
    echo [*] 正在启动 Rust 轻量原生客户端 (仅约 12.8MB / 超低常驻内存)...
    start "" "%~dp0release\TransPort.exe"
    exit /b
) else (
    echo [*] 正在通过 Tauri 开发环境拉起应用...
    npm run tauri:dev
)
pause
