<p align="center"><img width="150" src="./doc/images/icon.png" alt="LX-X Music"></p>

<h1 align="center">LX-X Music 移动版</h1>

<p align="center">
  <a href="https://github.com/WalnutBai/lx-lxwalnut-music-mobile/releases"><img src="https://img.shields.io/github/v/release/WalnutBai/lx-lxwalnut-music-mobile" alt="Release"></a>
  <a href="https://github.com/WalnutBai/lx-lxwalnut-music-mobile/actions/workflows/release.yml"><img src="https://github.com/WalnutBai/lx-lxwalnut-music-mobile/actions/workflows/release.yml/badge.svg?branch=master" alt="Build"></a>
  <img src="https://img.shields.io/badge/React%20Native-0.73.11-61dafb" alt="React Native">
  <img src="https://img.shields.io/badge/Android-API%2021%2B-3ddc84" alt="Android">
</p>

<p align="center">一个基于 React Native 开发的 Android 音乐软件</p>

本项目在 lx-music-mobile 与 lx-netease-music-mobile 的基础上继续改造，接入少量功能。

- https://github.com/lyswhut/lx-music-mobile
- https://github.com/souvenp/lx-netease-music-mobile

> [!IMPORTANT]
> - **本项目不提供、不分发任何音乐资源**，所有歌曲来自用户自行配置的音源接口，软件只负责请求、播放与管理。
> - 同步、备份等数据功能仍属实验性，升级或迁移前请自行备份列表与设置。
> - 音源接口由第三方提供，可用性与合法性由使用者自行判断，请勿用于商业用途。

## 分支特性（上游 WalnutBai 原有功能）

只列上游仓库在本仓库中的功能，**不包含下方「本 Fork 本地改动」**。

1. **平台拓展**：在 LX-N 原有的基础上扩展到 QQ音乐与酷狗。
2. **插件**：插件数量上限提高到 100，支持按单平台单独选择插件，支持导出插件，插件音源测试。
3. **WebDAV**：支持 WebDAV 播放功能。
4. **小爱音箱**：支持把播放链接推送到小爱音箱进行播放。
5. **界面风格**：界面主要参照 Toskysun/MusicFree 进行优化。
6. **听歌识曲**：新增网易云与酷狗两套识曲界面。
7. **播放策略**：为播放增加播放策略。

---

## 本 Fork 本地改动（Strangers1）

本仓库 fork 自 [WalnutBai/lx-lxwalnut-music-mobile](https://github.com/WalnutBai/lx-lxwalnut-music-mobile)，在保留上游全部功能的基础上合入了本地增强。合并基线为上游 `master@0f148df`，本地代码基于上游 `ce73f5f` 演进；合并时遇到的冲突均按「保留双方能力」处理（例如 `init` 同时保留上游 `InitResult` 重试结构与本地并发去重、`qs` 主进程超时保留上游 120 秒并兼容本地请求超时、`ThemeScreen` 同时保留 CarWith 主题跟随与上游提示透明度/沉浸式设置、`service.ts` 同时保留上游冷启动外部控制与 CarWith MediaSession）。

以下功能**仅在 Strangers1 的 fork 中提供**，与上游原有功能区分：

1. **「我的」页面歌单合并**：将原来的「自建歌单」「收藏歌单」两个 Tab 合并为「歌单」直接展示全部歌单，按「自建歌单」→「收藏歌单」顺序排列并显示分组标题与数量；某个分组为空时不显示该分组；网易云保留「专辑」「歌手」Tab，QQ 保留「专辑」Tab。
2. **CarWith / QQ 音乐车机适配（v26.12.06l）**：支持无头启动、CarWith 外接屏尺寸与横屏布局、CarWith 亮暗/日出日落主题跟随、小爱卡片打开 App、退出后通知撤销、车机歌词逐字压平与镜像行去重；QQ 版包名为 `com.tencent.qqmusic`，构建需传 `-Pcarwith=true`。该部分源自本地增量源码包 `carwith-qq-v26.12.06l-source/`（保留在仓库中作为离线参考，不参与 TypeScript 检查）。
3. **WebDAV 双端同步对齐与稳定性修复**：与桌面端 `lx-netease-music-desktop` 对齐同步范围与合并逻辑，降低同步过程中出现白屏的概率；桌面歌词等双端不一致的本地设置不参与同步，改为两端各自存储。
4. **母带等高音质播放修复**：修复全局音质设为「母带」时长时间加载后退回 128k 的问题；保留本地新增的 `MUSIC_URL_REQUEST_TIMEOUT_MS` 请求超时与 `QS_MAIN_PROCESS_TIMEOUT_SEC` 主进程超时，适配高音质解析耗时。
5. **音源接口预加载与构建补丁**：新增 `user-api-preload.js`、本地媒体元数据补丁脚本、QMC/Qs CENC 解码相关原生代码及 `scripts/autotest` 下新增的回归测试，用于验证上述本地改动在合并上游后的行为。

> 本地改动合并后已执行 `npm ci` 与 `npm run test:unit`（293 项全部通过）；上游的测试 mock 仅做了最小补充，以匹配本地新增的 CarWith/播放器模块。项目原有 `tsc` 历史类型错误较多（全局 `lx` 声明、第三方组件类型等，与本次合并无关），本轮新增/修改的页面文件未引入新的类型错误。

## 仓库关系

```text
lyswhut/lx-music-mobile                  原版，仅网易云单平台
   └── souvenp/lx-netease-music-mobile   Fork，本仓库的直接上游
          └── WalnutBai/lx-lxwalnut-music-mobile   上游
                 └── Strangers1/lx-lxwalnut-music-mobile   本 fork（本地改动 + 持续合并上游）
```

- **本 fork 仓库**：<https://github.com/Strangers1/lx-lxwalnut-music-mobile>，默认分支 `master`；上游最新改动会持续合并到本 fork
- **上游源码、Issue、PR、安装包**：安装包由 Actions 手动触发构建后发布到 [上游 Releases](https://github.com/WalnutBai/lx-lxwalnut-music-mobile/releases)
- 两个上游的文档、常见问题与音源格式说明同样适用，通用问题建议先查原版文档

## 快速开始

### 环境要求

| 依赖 | 版本 |
| --- | --- |
| Node.js / npm | >= 18 / >= 8.5.2 |
| JDK | 21 |
| Android SDK | compileSdk 35 / targetSdk 29 / minSdk 21 |
| NDK | 26.1.10909125 |

### 安装与运行

```bash
git clone https://github.com/WalnutBai/lx-lxwalnut-music-mobile.git
cd lx-lxwalnut-music-mobile
npm install            # 必须用 npm，postinstall 会给原生依赖打补丁
npm run dev            # 调试构建并安装到已连接设备
```

`postinstall` 会执行 `scripts/apply-*.js` 系列补丁（音效、edge-to-edge、滑块、文件系统等），跳过它们构建出的包行为会异常，不要删除。

### 打包

```bash
npm run pack:android:debug   # debug APK，包名带 .dev 后缀，可与正式版共存
npm run pack                 # release APK
```

### 项目结构

```text
src/components/   通用组件        src/core/       播放器、音源、云盘、同步等核心逻辑
src/screens/      页面            src/utils/      工具与各平台 SDK
src/store/        全局状态        src/navigation/ 导航与 overlay
android/          Android 工程    scripts/        构建期补丁脚本
```

## 参与贡献

修 bug、优化交互、补繁体文案、改文档，可以直接提 PR。想加新功能或调整架构，建议先在 Issue 里说下思路，省得做完方向不对。

1. Fork 仓库，**基于 `master`** 新建分支（如 `fix/kg-cookie-fallback`、`feat/xxx`）
2. 本地验证：`npm run dev`；改了原生代码再跑 `npm run pack:android:debug`
3. 自检：`npx tsc --noEmit` 错误数不得增加，`npx --yes prettier@3.3.3 --write "src/**/*.{ts,tsx,js}"` 保持风格
4. 推送分支，向 `master` 发起 PR，写清解决什么问题、改了哪些文件、如何验证

> [!NOTE]
> 一个 PR 只做一件事，不夹带无关改动；提交前说明要解决的问题、涉及的文件和验证方式；界面改动附截图或录屏；不要提交密钥、构建产物与依赖目录。改动面较大的，建议先开 Issue 交流思路，避免做完方向不一致。

## 问题反馈

请走 [Issues](https://github.com/WalnutBai/lx-lxwalnut-music-mobile/issues)，附上 App 版本（设置 → 关于）、机型与系统版本、复现步骤、期望与实际表现。播放失败相关问题请一并附上 设置 → 日志 的记录，没有日志基本无法定位。

## 文档

- [常见问题](./FAQ.md) — 播放列表机制、无法试听、桌面歌词、同步与下载
- [CHANGELOG.md](./CHANGELOG.md) — 历史更新记录
- [原版文档](https://lyswhut.github.io/lx-music-doc/mobile/) — 音源格式、脚本接口等通用说明

## 贡献者与致谢

本项目全部代码已开源，欢迎任何人参与。对功能有新的想法、发现界面细节不顺、或者音源适配有问题，都可以在 [Issues](https://github.com/WalnutBai/lx-lxwalnut-music-mobile/issues) 提出，也可以直接提交 [PR](https://github.com/WalnutBai/lx-lxwalnut-music-mobile/pulls)，流程见上文「参与贡献」。

感谢所有提交过 PR 与反馈问题的朋友，完整名单见 [Contributors](https://github.com/WalnutBai/lx-lxwalnut-music-mobile/graphs/contributors)。

本项目的完整来源链路：

- [lyswhut/lx-music-mobile](https://github.com/lyswhut/lx-music-mobile) 原版，仅网易云
- [souvenp/lx-netease-music-mobile](https://github.com/souvenp/lx-netease-music-mobile) 本仓库的直接上游
- [Toskysun/MusicFree](https://github.com/Toskysun/MusicFree) 界面与交互参考，识曲界面、迷你歌词、播放页背景都借鉴自这里
- [hanxi/xiaomusic](https://github.com/hanxi/xiaomusic) 小爱音箱协同
- [l-1124/QQMusicApi](https://github.com/l-1124/QQMusicApi) QQ音乐接口
- [MakcRe/KuGouMusicApi](https://github.com/MakcRe/KuGouMusicApi) 酷狗接口

另外感谢 React Native 及其生态下的所有开源项目。

## License

[Apache License 2.0](./LICENSE)，与上游保持一致。
