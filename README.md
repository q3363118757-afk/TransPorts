# 🚀 TransPort - 现代化 SSH 端口转发与终端桌面客户端

<p align="center">
  <strong>基于 Rust + Tauri v2 + React 18 + Vite 6 构建的超轻量 (~13 MB)、高颜值 SSH 多端口复用与交互式终端管理工具</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Platform-Windows%2010%20%7C%2011-0078D6?style=flat-square&logo=windows" alt="Platform" />
  <img src="https://img.shields.io/badge/Core-Rust%201.90+-DEA584?style=flat-square&logo=rust" alt="Rust" />
  <img src="https://img.shields.io/badge/Framework-Tauri%20v2-24C8DB?style=flat-square&logo=tauri" alt="Tauri" />
  <img src="https://img.shields.io/badge/Binary-~13.4%20MB-success?style=flat-square" alt="Size" />
  <img src="https://img.shields.io/badge/Security-AES--256--GCM-10B981?style=flat-square" alt="Security" />
  <img src="https://img.shields.io/badge/License-MIT-blue?style=flat-square" alt="License" />
</p>

---

## 📖 项目简介

**TransPort** 专为开发者、算法工程师与运维人员设计，彻底告别繁琐的 `ssh -L` 命令行、端口冲突排查和凭据分散管理问题。采用 **Rust + Tauri v2** 原生架构，单文件绿色便携，支持**同服务器多端口共享单条 SSH 会话**、**整机一键启停**、**系统托盘静默运行**以及**切页不断线的多标签交互式 SSH 终端**。

---

## ✨ 核心特性

### 1. 🔗 同服务器多端口聚合管理 & SSH 会话复用
* **单连接复用（SSH Multiplexing）**：同一台服务器的多个端口映射自动共享 **1 条 SSH 会话**，仅握手一次；同机新增端口毫秒级生效，最后一条活跃端口停止时自动断开 SSH。
* **按服务器分组视图**：主面板默认按服务器聚合展示所有端口（支持切换为“平铺视图”），卡片顶部实时汇总活跃端口数、总连接数及上下行总流量，支持**一键全启 / 启动剩余 / 一键全停**与单行精细控制。
* **批量配置与端口段展开**：新建弹窗支持同一服务器一次配置多行映射，点击 MySQL / Redis / PostgreSQL / Web / Jupyter / TensorBoard / MongoDB 模板芯片快速追加，并支持输入连续端口段（如 `8000-8003`）一键展开。
* **灵活监听地址**：每条映射可选择仅本机（`127.0.0.1`）或允许局域网访问（`0.0.0.0`）。

### 2. ⚡ 高性能异步转发与协同自动重连
* 基于 **Tokio + Russh** 异步通道转发，支持 TCP half-close、端口占用预检与 1Hz 实时流量/活跃连接监控。
* 内置 SSH Keepalive（15s 探测）与按服务器协同锁定的指数退避断线重连，避免多端口并发重连风暴。

### 3. 🖱️ Windows 桌面一键启动快捷方式 & 系统托盘
* 支持为**单个端口**（`--autostart=<ruleId>`）或**整台服务器的全部端口**（`--autostart-server=<serverId>`）生成 Windows 桌面原生 `.lnk` 快捷方式，双击即自动拉起转发。
* 点击窗口关闭按钮自动隐藏到右下角系统托盘静默维持隧道，托盘右键可随时呼出或安全退出并释放所有连接。

### 4. 🛡️ 多认证方式与本地加密存储
* 支持 **密码认证**、**SSH 私钥认证**（支持文件导入、Passphrase 加密私钥及现代 OpenSSH RSA SHA-2 算法协商）以及 **Tailscale / 零信任免密 (`none`) 模式**。
* 所有密码、私钥和 Passphrase 均使用 **AES-256-GCM** 加密存储于本地 `data/transport_store.json`，主密钥在首次运行时自动随机生成并保存在本地 `data/master.key`（也可通过环境变量 `TRANSPORT_SECRET` 自定义）。

### 5. 💻 内置多标签常驻交互式 SSH 终端
* 基于 `@xterm/xterm` v6 + `FitAddon` + Russh PTY（`xterm-256color`），支持实时窗口尺寸同步（`window_change`）、分包 UTF-8 无乱码解码、自定义字号即时生效。
* 多标签页独立 DOM 容器保活，切换到其他功能页不断线；支持 `Ctrl+C/V` 智能复制粘贴、右键菜单及底部常用运维指令栏。

---

## 📦 快速开始

### 方式一：直接下载预编译单文件版（推荐）
前往本仓库 **Releases** 页面下载 `TransPort.exe`，绿色便携免安装，双击即可运行。

### 方式二：从源码开发与编译

#### 环境要求
* [Node.js](https://nodejs.org/) 18+
* [Rust](https://rustup.rs/) 1.90+（Windows 需 MSVC Build Tools 与 WebView2 Runtime）

#### 常用命令
```bash
# 1. 安装前端依赖
npm install

# 2. 启动 Tauri 桌面热重载开发模式
npm run tauri:dev

# 3. 仅启动前端 Vite 浏览器演示模式（自动启用 Mock 数据）
npm run dev

# 4. 运行 Rust 后端单元测试
cargo test --manifest-path src-tauri/Cargo.toml

# 5. 一键构建生产版单文件 release/TransPort.exe（Windows）
.\build_exe.bat
```

手动编译等效命令：
```bash
npm run build
cargo build --manifest-path src-tauri/Cargo.toml --release --features custom-protocol
```
编译产物位于 `src-tauri/target/release/app.exe`（`build_exe.bat` 会自动复制到 `release/TransPort.exe`）。

---

## 🗂️ 项目结构

```text
TransPort/
├── README.md                  # 项目说明文档
├── LICENSE                    # MIT 开源许可证
├── start.bat                  # Windows 一键启动脚本
├── build_exe.bat              # Windows 一键打包单文件 .exe 脚本
├── package.json               # 前端依赖与脚本配置
├── vite.config.js             # Vite 构建配置
├── index.html                 # 前端 HTML 入口
├── src/                       # React 18 前端界面
│   ├── main.jsx               # 应用入口与浏览器 Mock 降级桥接
│   ├── tauriBridge.js         # Tauri v2 invoke / event 桥接层
│   ├── App.jsx                # 主布局、全局状态与 --autostart 处理
│   ├── index.css              # Cyber Glassmorphism 样式设计系统
│   ├── components/            # 标题栏、侧边栏、弹窗、Toast 通知
│   └── views/                 # 端口转发、服务器管理、规则库、终端、设置视图
└── src-tauri/                 # Rust + Tauri v2 原生后端
    ├── Cargo.toml             # Rust 依赖与 custom-protocol 特性配置
    ├── tauri.conf.json        # Tauri 窗口与打包配置
    ├── capabilities/          # Tauri v2 窗口与权限声明
    ├── src/
    │   ├── lib.rs             # 应用装配、CLI 参数解析与命令注册
    │   ├── commands.rs        # Tauri IPC 命令与桌面快捷方式生成
    │   ├── models.rs          # 前后端数据结构定义
    │   ├── crypto.rs          # AES-256-GCM 加解密与本地随机主密钥管理
    │   ├── storage.rs         # 本地 JSON 持久化与批量规则存储
    │   ├── ssh.rs             # Russh 客户端握手、Keepalive 与多认证模式
    │   ├── tunnel.rs          # 同服务器 SSH 会话复用池与异步端口转发引擎
    │   ├── terminal.rs        # SSH PTY 伪终端通道、尺寸同步与流式 UTF-8 解码
    │   └── tray.rs            # Windows 系统托盘与安全退出逻辑
    └── tests/
        └── test_backend.rs    # Rust 后端自动化单元测试
```

---

## 🔒 数据存储与安全说明

* **本地自治**：应用完全运行在本地，不会向任何外部服务器上传凭据或配置。
* **配置目录**：运行时会在程序同级 `data/` 目录（开发仓库中为根目录 `data/`）自动生成：
  * `data/transport_store.json`：服务器列表、规则与设置（凭据均为密文）。
  * `data/master.key`：本机自动生成的 256-bit 随机主密钥。
* **安全提醒**：`data/` 目录已在 `.gitignore` 中排除，切勿手动将 `data/` 或 `*.key` 提交至公开仓库。如需便携迁移到新电脑，请将 `TransPort.exe` 与 `data/` 目录一并备份。

---

## 📄 开源许可证

本项目基于 [MIT License](./LICENSE) 开源。
