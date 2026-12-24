# LX-X Music CarWith 完整源码树（QQ 五栏版 v26.12.06l）

本目录是 **LX-X Music 移动版**（`lx-lxwalnut-music-mobile`）的完整源码树，已包含 v26.12.06l 的全部 CarWith 改动（06c + 06e 投影横屏修复 + 06f 主题跟随 + 06g/06h 小爱卡片打开 App + 06i 退出通知撤销 + 06j 车机歌词逐字压平 + 06k 歌词镜像行去重与作词保留 + 06l 车机歌词修复扩展到 Q音版），可直接构建：

- **Kuwo 投影版**：包名 `cn.kuwo.player`，CarWith 打开后显示 App 自己的界面；屏幕方向保持原项目原生状态，由 CarWith 自动旋转为横屏。手机端小爱“用酷我播放×××”走 06b 实现的私有音乐盒 ProviderService。
- **QQ 五栏版**：包名 `com.tencent.qqmusic`，带五栏车机浏览；**CarWith 车机端小爱点歌用这一版**（“用QQ音乐播放×××”）。无头启动、歌词开关、保活 + 3 分钟退出与 Kuwo 版共用同一套代码。

基线提交：`ce73f5fc860bd7abf7b12ae0af6634b555d25e0b`。

## 与源码包/手册的关系

- 根目录下的 `carwith-qq-v26.12.06l-source/` 是增量源码包，含 59 个改动文件、RNTP 覆盖、签名、脚本和单文档手册。
- 本完整源码树 = 基线提交的全部文件 + 上述 59 个改动文件 + 增量源码包。
- 最完整的说明见 `carwith-qq-v26.12.06l-source/CarWith单文档自包含适配复现手册-qq-v26.12.06l.md`（7.10 为酷我私有音乐盒协议，7.11 为 CarWith 车载语音逆向结论与双版分工，7.12 为投影横屏副屏尺寸修复，7.13 为 CarWith 主题跟随，7.14 / 7.15 为小爱卡片点击打开 App（06g 落地 open_player、06h 补活动级入口），7.16 为退出后前台通知残留修复，7.17 为车机歌词逐字时间戳压平，7.18 为歌词镜像行去重与作词保留，7.19 为 Q音版车机歌词同步）。

## 本版要点（v26.12.06l）

- **分套交付**：本套为 QQ 五栏版（本版 06l，含 06e 投影横屏修复、06f 主题跟随、06g/06h 小爱卡片打开 App、06i 退出通知撤销、06j 车机歌词逐字压平、06k 歌词镜像行去重与作词保留，以及本版把歌词修复同步到 Q音版）；Kuwo 投影版保持 v26.12.06k 原样，另套交付。两包名不同，可同时安装。
- **CarWith 车载语音根因（逆向 CarWith 4.0.14 本体）**：车载小爱的音乐白名单硬编码只有 QQ/酷狗/网易云/小米音乐——`MusicInstalledUtil` 上报云端、`ThirdPlayerManagerV2` 本地播放器表都没有 `cn.kuwo.player`；回退小米音乐的 Intent 显式 `setPackage("com.miui.player")`，无法拦截。因此酷我版永远无法被这版 CarWith 的车载语音驱动，车机语音点歌必须走 QQ 版（CarWith 绑定 `com.tencent.qqmusic.third.api.QQMusicApiService`，与本项目 `QQApiService` 完全一致）。
- **分工**：车机语音“用QQ音乐播放×××”→ QQ 版；车机投屏打开 App 自身界面、手机端小爱“用酷我播放×××”→ 酷我版。
- **投影横屏修复（06e）**：投影期间改用原生上报的真实副屏窗口尺寸（`ActiveWindowChanged`），横屏布局/左侧 Aside 恢复正常，断开自动还原；仅酷我投影版启用。见手册 7.12。
- **CarWith 主题跟随（06f，仅酷我投影版）**：「跟随CarWith亮、暗模式切换主题」默认开、「CarWith连接时跟随日出日落切换主题」默认关；连接时生效、断开立即还原用户主题；深色来源为或关系，系统深色不会被覆盖成浅色；IP 定位三家投票 + 缓存/限流/退避，极圈按白天处理。见手册 7.13。
- **小爱卡片打开 App（06g，仅酷我投影版）**：`STARTAPP` 的 `open_player` 落地为拉起主界面、`bool` 兼容字符串/数字标记、`open`/`show` 类未识别 action 兜底；空 action 显式启动走 1 秒宽限。见手册 7.14。
- **活动级入口（06h，仅酷我投影版）**：按真实酷我音乐清单把音乐盒 action（`cn.kuwo.kwmusicauto.action.STARTAPP` 等 6 条）与酷我自有 scheme（`kuwomusic`/`kwapp`/`kwflow`/`kwurl`/`kwsdk`/`kwnavi`/`kwpaymusic`/`kwunionlogin`/`jxmboxapp`）补声明到入口 Activity 的 alias 上，入口 Activity 新增对应「打开 App」分支；不声明 LAUNCHER，scheme 与 `CarWithEntryActivity` 互不重叠，因此不会多桌面图标、不会弹「打开方式」。见手册 7.15。
- **退出通知撤销（06i，仅酷我投影版）**：`ProviderService` 增加与 `KeepAliveService` 逐字相同的空闲看护，空闲满 3 分钟时 `stopForeground(STOP_FOREGROUND_REMOVE)` + `NotificationManager.cancel(0x4B57)` + `stopSelf()`，「LX-X Music / 车载语音点歌」不再残留；下一次语音点歌重新挂上。只改一个文件，Manifest 零改动。见手册 7.16。
- **车机歌词逐字压平（06j，仅酷我投影版）**：酷我在线源的 `mInfo.lrc` 是逐字（QRC/AMLYRC）原文，CarWith 只认 `[mm:ss.SSS]文本`，所以 `[12250,2820](12250,1290,0)Start…` 与 `[00:-1.0]作词: …` 会被原样印在车机上。本版发往车机前先压成普通定时行（`toPlainTimedLyric`）、再把负数秒小数钳到 `[00:00.000]`；无逐字行时原样发出，手机端歌词 UI 与逐字动画完全不变。纯 JS 两个文件，用 `isCarWithKuwo()` 门控，QQ 版仍走 06c 那一行。见手册 7.17。
- **歌词镜像行去重与作词保留（06k，仅酷我投影版）**：酷我在线源同一句唱词在 `mInfo.lrc` 里出现两次——手机显示的普通定时行 + 逐字镜像行；06j 压平后两行同文本，车机「上一句＝当前句」。本版按手机 `lrc-file-parser` 的口径丢弃镜像行（同文本且时间差 ≤5 秒），纯逐字文件仍照常压平成 `[mm:ss.SSS]文本`；同时把 06j 钳成 `[00:00.000]` 的负数秒小数戳改为去戳留文，作词/作曲/编曲/制作人重新显示。日志新增行数 `word_lyric_flattened true lines=A/B len=N`。见手册 7.18。
- **Q音版车机歌词同步（06l，本版）**：歌词数据与 flavour 无关——两版读的是同一份 `mInfo.lrc`，所以 Q音版车机上出现的是与酷我版一模一样的逐字标记。本版把 `normalizeCarWithLyric()` 的门由 `isCarWithKuwo()` 改为 `isCarWithBuild()`，日志行加 `flavour=kuwo|qq`。纯 JS 一个文件、一处条件；原生零改动，QQ 版 dex 与 v26.12.06c 逐字节相同、组件清单一致，酷我投影版行为与 v26.12.06k 完全一致。详见手册 7.19。
- 其余功能（无头启动、CarWith 歌词开关、保活 + 3 分钟退出）与 06c 相同；Kuwo 投影版走同一歌词分支，行为与 v26.12.06k 一致（06l 只改门控条件与日志字段）。

## 快速构建

本树**不含** `node_modules` 和构建缓存；先安装依赖：

```bash
npm ci
```

然后：

```bash
# QQ 五栏版（本套交付，v26.12.06l）
CARWITH_FLAVOUR=qq SKIP_INSTALL=1 bash carwith-qq-v26.12.06l-source/scripts/build-carwith.sh .

# Kuwo 投影版（脚本默认值；参考构建 v26.12.06k，另套交付）
SKIP_INSTALL=1 bash carwith-qq-v26.12.06l-source/scripts/build-carwith.sh .
```

产物：

```text
android/app/build/outputs/apk/release/lx-lxwalnut-music-mobile-v26.11.28-arm64-v8a.apk
```

校验：

```bash
bash carwith-qq-v26.12.06l-source/scripts/verify-apk.sh \
  android/app/build/outputs/apk/release/lx-lxwalnut-music-mobile-v26.11.28-arm64-v8a.apk
# QQ 版加第二个参数 qq
```

## 注意

- 构建使用仓库自带的 Gradle 8.8 wrapper；系统 Gradle 8.10 可能因 `-Werror` 编译 Kotlin 警告失败。
- 必须先 `npm ci`，再运行 `apply.sh`/`build-carwith.sh`；顺序反了 RNTP 覆盖会被 postinstall 改回。
- `keystore` 是 POC 测试密钥（alias `carwith`，密码 `carwith2026`），正式分发请更换。
- Kuwo 版与官方酷我音乐同包名、QQ 版与官方 QQ 音乐同包名，各自不能共存；**本版 QQ 五栏版（06l）与已交付的 Kuwo 投影版（06k）可同时安装**。
- APK 无法字节级复现（时间戳/签名时间），但包名、版本、ABI、签名、功能一致。
