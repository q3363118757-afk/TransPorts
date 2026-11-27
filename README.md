cReact" src="https://img.shields.io/badge/React-18-61DAFB?style=flat-square" />
  <img alt="License" src="https://img.shields.io/badge/License-MIT-10b981?style=flat-square" />
</p>

**TransPort** 是一款基于 **Rust + Tauri v2 + React + xterm.js** 构建的原生桌面工具，专为开发者与运维工程师设计。它采用纯 Rust 异步网络栈（`tokio` + `russh`）实现 SSH 端口转发与终端会话，绿色单文件体积仅约 13 MB，常驻内存极低，告别繁琐的命令行记忆与黑框窗口。

---

## 核心特性

### 1. SSH 本地端口转发（`SSH -L`）与单连接多路复用
- **单连接多路复用**：指向同一台服务器的多个端口映射自动共享 **1 条 SSH 会话**，大幅减少握手次数与服务端开销；当该服务器下所有隧道停止时自动断开共享连接。
- **批量配置与端口段展开**：
  - 支持一次性为单台服务器批量添加多组映射，并自动规避本地端口冲突。
  - 内置常用服务快捷追加（MySQL、Redis、PostgreSQL、Web、Jupyter Notebook、TensorBoard、MongoDB）。
  - 支持连续端口段一键展开（如输入 `8000-8003`，单次最多展开 20 个端口）。
- **灵活的监听策略**：支持绑定 `127.0.0.1`（仅本机）或 `0.0.0.0`（局域网共享），启动前自动校验本地端口占用情况。
- **双视图切换与整机控制**：支持 **按服务器分组视图**（整机一键全启 / 启动剩余 / 一键全停）与 **平铺卡片视图**。
- **实时状态与断线重连**：每秒推送活跃连接数与上下行流量统计；内置 SSH Keepalive（15s × 3）与指数退避自动重连（`2s → 15s`，可在设置中开关），编辑运行中的规则会自动重启使其生效。

### 2. 桌面一键启动快捷方式（Windows）
- 支持为 **单个端口规则** 或 **整台服务器的全部端口规则** 生成 Windows 桌面快捷方式（`.lnk`）。
- 双击桌面图标即可启动 TransPort 并自动拉起对应隧道（底层通过命令行参数驱动）：
  ```bash
  TransPort.exe --autostart=<ruleId>          # 启动单条端口映射规则
  TransPort.exe --autostart-server=<serverId> # 批量启动指定服务器下的全部规则
  ```

### 3. 服务器与密钥安全管理
- **多认证方式支持**：
  - 密码认证（Password）
  - 私钥认证（支持原生文件选择导入、Passphrase 密码短语，RSA 密钥自动协商 SHA-256/512 算法）
  - 免密 / Tailscale SSH 零信任模式（`none` 认证）
- **连通性测试**：保存配置前可一键测试 SSH 握手与认证结果。
- **本地强加密存储**：密码、私钥与 Passphrase 均使用 **AES-256-GCM** 加密落盘，前端不回传任何明文凭据。

### 4. 规则记忆库与预设模板
- 首次启动自带常用规则预设（MySQL `33060→3306`、Redis `16379→6379`、Jupyter `18888→8888`、Web `8080→8080`）。
- 支持按分类（数据库、开发环境、Web、深度学习/AI、通用）筛选、关键词/端口搜索、记录最近使用时间，并可一键部署至任意服务器。

### 5. 内置交互式 SSH 终端
- 基于 `@xterm/xterm` v6 与 `russh` PTY（`xterm-256color`），支持多字节 UTF-8 增量流式解码，中文与 Emoji 不乱码。
- **多标签与状态保持**：切换应用侧边栏页面时终端会话不断开；支持全屏模式、自适应窗口大小与自定义字号（10–28px）。
- **便捷交互**：智能 `Ctrl+C`（有选中内容时复制，无选中时发送中断信号）、`Ctrl+V` 粘贴、右键菜单（复制/粘贴/全选/清屏/重连）以及一键常用运维指令（`htop`、`netstat`、`docker ps`、`free -h`、`df -h`、`journalctl`）。

### 6. 系统托盘驻留与配置备份
- 无边框深色 UI，点击关闭按钮自动最小化至系统托盘，保障后台端口转发持续运行；退出程序时优雅释放全部隧道与终端会话。
- 支持一键导出 / 导入 JSON 配置文件，方便跨设备迁移与备份。

---

## 技术栈

| 层级 | 技术选型 |
| :--- | :--- |
| 桌面框架 | [Tauri v2](https://v2.tauri.app/)（系统托盘、无边框窗口、原生 IPC） |
| 后端引擎 | Rust (Edition 2024)、[Tokio](https://tokio.rs/)、[Russh](https://github.com/Eugeny/russh)（`ring` + `flate2`） |
| 安全加密 | `aes-gcm`（AES-256-GCM）、`sha2`、`rand` |
| 前端界面 | React 18、Vite 6、[Lucide React](https://lucide.dev/) |
| 终端组件 | `@xterm/xterm` v6、`@xterm/addon-fit` |

---

## 快速开始

### 环境要求
- **Node.js** 18+
- **Rust** 1.90+（需包含 `cargo`）
- **Windows**：已安装 Microsoft Visual Studio C++ Build Tools 与 WebView2（Windows 10/11 通常已自带）

### 安装依赖
```bash
npm install
```

### 开发模式运行
```bash
# 启动完整桌面应用（Vite 热重载 + Tauri Rust 后端）
npm run tauri:dev

# 仅启动前端浏览器预览模式（自动启用 localStorage 模拟数据，用于纯 UI 调试）
npm run dev
```

### 打包构建

#### 方式一：Windows 绿色单文件打包（推荐）
直接运行根目录下的批处理脚本：
```bat
build_exe.bat
```
脚本将依次构建前端静态资源与开启 `custom-protocol` 特性的 Rust Release 二进制，最终输出便携式可执行文件：
```text
release\TransPort.exe
```
之后可直接双击 `release\TransPort.exe` 或运行 `start.bat` 一键启动。

#### 方式二：标准 Tauri 安装包构建
```bash
npm run tauri:build
```

---

## 运行测试

后端核心模块（加密加解密、配置持久化、批量规则、绑定地址解析、UTF-8 流式解码等）均包含自动化测试：

```bash
cargo test --manifest-path src-tauri/Cargo.toml
```

如需针对真实 SSH 主机运行连通性握手测试（默认忽略）：

```bash
# PowerShell
$env:TRANSPORT_TEST_HOST="192.168.1.100"
cargo test --manifest-path src-tauri/Cargo.toml -- --ignored
```

---

## 数据存储与安全说明

1. **存储路径（绿色便携优先）**：程序按以下优先级定位配置目录：
   - 当前工作目录下的 `data/transport_store.json`
   - 可执行文件同级目录下的 `data/transport_store.json`
   - 若直接运行 `release/TransPort.exe`，会自动识别上级仓库目录的 `data/transport_store.json`
2. **主密钥管理**：
   - 默认在配置目录生成每安装实例独立的 32 字节随机密钥文件 `master.key`。
   - 也可通过设置环境变量 `TRANSPORT_SECRET` 来自定义派生密钥（SHA-256），适合多设备同步加密备份的场景。
3. **安全提示**：
   - `.gitignore` 已默认排除 `data/`、`src-tauri/data/`、`transport_store.json` 与 `*.key`，**切勿将个人数据或主密钥提交至公共仓库**。
   - 导出的 JSON 备份中敏感字段仍为 `enc:...` 密文形式，跨机器恢复时需配合相同的 `master.key` 或 `TRANSPORT_SECRET` 才能正确解密凭据。

---

## 项目结构

```text
TransPort/
├── src/                        # React 前端源码
│   ├── components/             # 公共组件（Header、Sidebar、Modal、Toast）
│   ├── views/                  # 核心视图
│   │   ├── TunnelsView.jsx     # 本地端口转发（分组/平铺视图、批量映射、快捷方式）
│   │   ├── ServersView.jsx     # 服务器与密钥管理、连通性测试
│   │   ├── RulesView.jsx       # 规则记忆库与模板部署
│   │   ├── TerminalView.jsx    # 多标签 xterm.js 交互式终端
│   │   └── SettingsView.jsx    # 应用偏好设置与 JSON 导入/导出
│   ├── tauriBridge.js          # Tauri invoke / event 桥接层
│   ├── App.jsx                 # 主应用布局与全局状态
│   └── main.jsx                # 入口与浏览器 Mock 回退层
├── src-tauri/                  # Rust + Tauri v2 后端源码
│   ├── src/
│   │   ├── lib.rs              # Tauri 应用初始化与启动参数解析
│   │   ├── commands.rs         # 前端 IPC 命令与 Windows 快捷方式生成
│   │   ├── tunnel.rs           # SSH 会话复用、本地端口转发、流量统计与自动重连
│   │   ├── terminal.rs         # SSH PTY 终端会话管理与 UTF-8 流式解码
│   │   ├── ssh.rs              # Russh 连接建立与多认证方式实现
│   │   ├── storage.rs          # JSON 配置持久化与凭据脱敏
│   │   ├── crypto.rs           # AES-256-GCM 加密与主密钥加载
│   │   ├── tray.rs             # 系统托盘图标与菜单管理
│   │   └── models.rs           # 数据模型定义
│   ├── tests/test_backend.rs   # 后端集成与单元测试
│   ├── Cargo.toml
│   └── tauri.conf.json
├── build_exe.bat               # Windows 便携版一键编译脚本
├── start.bat                   # 一键启动脚本
├── package.json
└── LICENSE
```

---

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源。
