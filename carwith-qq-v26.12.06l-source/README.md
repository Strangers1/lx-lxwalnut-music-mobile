# LX-X Music CarWith 适配源码包（QQ 五栏版 v26.12.06l）

本目录是 **LX-X Music 移动版**（`lx-lxwalnut-music-mobile`）构建 `carwith-qq-poc-arm64-v26.12.06l.apk`（QQ 五栏版，包名 `com.tencent.qqmusic`；Kuwo 投影版另套交付 v26.12.06k，从本源码构建 kuwo flavour 的歌词行为与 06k 一致）所需的全部源码改动、RNTP 覆盖、签名与脚本。本套交付 QQ 五栏版（本版 06l，含 06e 投影横屏修复、06f 主题跟随、06g/06h 小爱卡片打开 App、06i 退出通知撤销、06j 车机歌词逐字压平、06k 歌词镜像行去重与作词保留，以及本版把歌词修复同步到 Q音版；Kuwo 投影版保持 v26.12.06k 原样，另套交付）：CarWith 车机端小爱点歌走 QQ 版（CarWith 4.0.14 车载语音硬编码不支持酷我，见手册 7.11），投屏打开 App 自身界面与手机端小爱走酷我版；两包名不同，可同时安装。

## 先读

完整说明见 **`CarWith单文档自包含适配复现手册-qq-v26.12.06l.md`**。包含基线提交、工具链、构建命令、两种 flavour 的组件/协议差异、保活/3 分钟退出修复、验证与排错。

## 版本要点

- v26.12.01l：修复“车机断开 → 3 分钟空闲退出 → 重连车机后点歌/播放/媒体键失效”。
- v26.12.01m：修复“纯手机端小爱点歌 → 通知栏手动暂停 → 3 分钟空闲退出后全部失效”，根因是 RNTP `MusicModule` 死绑与 `isIniting` 卡死。
- v26.12.01n：移除酷狗实验，收敛回单一 QQ 伪装基线。
- v26.12.03a：新增 **Kuwo 投影版**。`-Pkuwo=true` 设置包名 `cn.kuwo.player`，启用 Kuwo 入口 alias（`cn.kuwo.player.activities.MainActivity`）与 `cn.kuwo.mod.car.HapBindReceiver`（`HAP_BIND`）、保留 `cn.kuwo.player.imcs.action.MUSIC_CONTROL` 广播；QQ 私有 Service/alias 全部禁用；JS 跳过五栏快照构建。该版曾用 `carwithOrientation=sensorLandscape` 强制横屏。
- v26.12.04a：取消强制横屏——删除 `carwithOrientation` 占位符和 `MainActivity` 的 `screenOrientation` 属性，恢复原项目原生状态，由 CarWith 自动旋转画面；补全小爱语音入口——新增真实酷我入口类 `cn.kuwo.player.activities.EntryActivity` 的 activity-alias，`CarWithEntryActivity` 接受 `ACTION_SEARCH`，`VoiceCommandReceiver` 接受 `MEDIA_PLAY_FROM_SEARCH`/`MEDIA_SEARCH`，`CarWithVoice` 重写为强 key + extras 扫描 + data URI 解析，并把每个 Intent/广播写入 `voice`/`intent`/`broadcast` 日志。
- v26.12.05a：启动即 `ensurePlayerReady()`，无 keyword 的 `ACTION_MAIN` 派发 `warmPlayer`，让 RNTP MediaSession 在小爱点歌前就存在并激活。
- **v26.12.06a**：发布 `STATE_PAUSED` + 占位元数据 + MediaStyle 通知，并新增标准 `CarWithMediaBrowserService.onSearch` 通道。复测证明小爱点酷我歌曲并不走 MediaSession。
- **v26.12.06b**：全局日志（12-05 10:06–10:07）显示小爱插件只绑定酷我私有音乐盒 `cn.kuwo.player/cn.kuwo.service.remote.ProviderService`（action `cn.kuwo.kwmusicauto.action.STARTAPP`），组件缺失时 `KWCommonAPI` 记录“绑定音乐盒后台服务失败”，`AutoPlayOperation` 12–17 秒后超时。本版实现同名 Service：`onBind` 提供 `IAutoSdkAidlInterface`（transaction 1–13），`onStartCommand` 处理 `PLAY_MUSIC`/`SEARCH_MUSIC` 等 Intent，并统一翻译成 `playKeyword`；所有事务写入 `carwith.log`（`kwService ...`）。其余功能（无头启动、歌词开关、保活 + 3 分钟退出）不变。
- **v26.12.06c**：代码与 06b 完全相同，改为**双版交付**。反编译 CarWith 4.0.14 本体确认：车载小爱的音乐白名单（`MusicInstalledUtil`/`ThirdPlayerManagerV2`）硬编码只有 QQ/酷狗/网易云/小米音乐，酷我包名永远回退小米音乐，回退 Intent 显式指向 `com.miui.player` 无法拦截。因此车机语音点歌用 QQ 五栏版（“用QQ音乐播放×××”，CarWith 绑定 `com.tencent.qqmusic.third.api.QQMusicApiService`，与本项目 `QQApiService` 一致），投屏/手机小爱用酷我投影版。详见手册 7.11。
- **v26.12.06e**：修复 CarWith 投影横屏没有左侧导航栏——投影期间改用原生上报的真实副屏窗口尺寸（`ActiveWindowChanged`），断开自动还原；仅酷我投影版启用。详见手册 7.12。
- **v26.12.06f**：新增 CarWith 主题跟随（仅酷我投影版）——「跟随CarWith亮、暗模式切换主题」默认开、「CarWith连接时跟随日出日落切换主题」默认关；只在连接时生效，断开立即还原用户主题；日出日落用 IP 定位（三家 HTTPS 投票 + 缓存/限流/退避）+ 太阳位置算法，极圈按白天处理。详见手册 7.13。
- **v26.12.06g**：`ProviderService` 把小爱卡片点击的 `open_player` 标记落地成拉起主界面，`bool` 读取兼容字符串/数字标记，含 `open`/`show` 的未识别 action 兜底；入口 Activity 另接受空 action 显式启动。详见手册 7.14。
- **v26.12.06h**：修好 06g 没能修的小爱手机卡片点击——按真实酷我音乐（`cn.kuwo.player` 12.2.2.4）清单，把音乐盒协议 `cn.kuwo.kwmusicauto.action.*` 与酷我自有 scheme（`kuwomusic`/`kwapp`/`kwurl` 等）补声明到**入口 Activity** 上（此前只有 Service 声明，隐式 Activity intent 匹配不到组件，点击静默丢失），入口 Activity 新增这两类「打开 App」分支并保留 1 秒 + 2 秒宽限（语音点歌仍无头）。仅酷我投影版启用。详见手册 7.15。
- **v26.12.06i**：修「保活 3 分钟退出后通知栏仍残留「LX-X Music / 车载语音点歌」」——那条是 06b 起酷我音乐盒 `ProviderService` 自己的前台 Service 通知，`ensureForeground()` 每次语音请求都挂、却从不撤销，而空闲退出逻辑此前只在 `KeepAliveService` 里。本版给 `ProviderService` 加上与保活逐字相同的空闲判定，空闲满 3 分钟即 `stopForeground(STOP_FOREGROUND_REMOVE)` + 取消通知 + `stopSelf()`，两条通知在同一分钟一起消失。只改 `ProviderService.kt` 一个文件。详见手册 7.16。
- **v26.12.06j**：修「显示Carwith车机歌词」时部分歌曲在车机上显示逐字时间戳——酷我在线源的 `mInfo.lrc` 是逐字（QRC/AMLYRC）原文，手机逐字歌词引擎认得，CarWith 只认标准 `[mm:ss.SSS]文本`，于是 `[12250,2820](12250,1290,0)Start…`、`[00:-1.0]作词: …`、`[00:00.-750]作曲: …` 被原样印在车机上。本版纯 JS：`src/plugins/lyricWord.ts` 新增 `toPlainTimedLyric()` 把逐字行压成普通定时行（无逐字行返回 `null`，普通 LRC 一字节不动），`src/plugins/player/utils.ts` 新增 `normalizeCarWithLyric()` 并在 `isCarWithKuwo()` 为真时接上负数秒小数钳制；手机端歌词 UI、RNTP、Manifest、原生代码零改动，QQ 版仍走 06c 那一行。详见手册 7.17。
- **v26.12.06k**：修 06j 引入的两个车机歌词问题——①「上一句与当前句重复」：酷我在线源的 `mInfo.lrc` 里同一句唱词出现两次，一次是手机歌词引擎真正显示的普通定时行，一次是逐字镜像行，06j 把镜像行也压成普通行，车机三行窗口里就成了「上一句＝当前句」；本版按手机 `lrc-file-parser` 的口径丢弃镜像行（同文本且时间差 ≤5 秒；纯逐字文件没有普通定时行，仍照常压平，06j 的能力不丢）。②「作词/作曲/编曲/制作人消失」：06j 把读不懂的负数秒小数戳钳成 `[00:00.000]`，落到车机歌词窗口之外；本版改为去掉时间戳、只留正文（CarWith 对解析不了的行是原样打印，无戳纯文本仍会显示）。仍是纯 JS 两个文件、`isCarWithKuwo()` 门控；手机端歌词 UI、逐字动画、RNTP、Manifest、原生代码零改动，QQ 版仍走 06c 那一行。日志新增行数：`word_lyric_flattened true lines=A/B len=N`。详见手册 7.18。
- **v26.12.06l（本版）**：把 06j/06k 的车机歌词修复同步到 **QQ 五栏版**。两个 flavour 只是伪装给 CarWith 的包名与入口不同，歌词数据同源（同一份 `mInfo.lrc`），而 06k 的压平函数此前被 `isCarWithKuwo()` 挡住，Q音版因此照旧把 `[12250,2820](12250,1290,0)…`、`[00:-1.0]作词: …` 这类原始标记交给车机。本版把 `src/plugins/player/utils.ts` 的这道门改为 `isCarWithBuild()`（非 CarWith 构建仍只走 06a 补零），日志行加 `flavour=kuwo|qq` 便于回捞。纯 JS 一个文件、一处条件；原生零改动，QQ 版 dex 与 v26.12.06c 逐字节相同，五栏浏览、车机小爱语音、QQ 私有 Binder 行为不变（仍需实测确认）；酷我投影版走的是同一分支，行为与 v26.12.06k 完全一致。详见手册 7.19。

## 快速开始

```bash
git clone https://github.com/WalnutBai/lx-lxwalnut-music-mobile.git
cd lx-lxwalnut-music-mobile
git checkout ce73f5fc860bd7abf7b12ae0af6634b555d25e0b

unzip carwith-qq-v26.12.06l-source.zip -d ..
npm ci

# QQ 五栏版（本套交付，v26.12.06l）
CARWITH_FLAVOUR=qq SKIP_INSTALL=1 bash ../carwith-qq-v26.12.06l-source/scripts/build-carwith.sh .

# Kuwo 投影版（脚本默认值；参考构建 v26.12.06k，另套交付）
SKIP_INSTALL=1 bash ../carwith-qq-v26.12.06l-source/scripts/build-carwith.sh .
```

产物：

```text
android/app/build/outputs/apk/release/lx-lxwalnut-music-mobile-v26.11.28-arm64-v8a.apk
```

校验：

```bash
bash ../carwith-qq-v26.12.06l-source/scripts/verify-apk.sh \
  android/app/build/outputs/apk/release/lx-lxwalnut-music-mobile-v26.11.28-arm64-v8a.apk
# QQ 版加第二个参数 qq
```

## 目录

| 路径 | 内容 |
| --- | --- |
| `files/` | 59 个修改/新增仓库文件（权威版本，按仓库路径镜像） |
| `patches/carwith-v26.12.06l.patch` | 相对 `ce73f5f` 的完整 git patch（59 文件，8716+/66-） |
| `patches/rntp-v26.12.06l.patch` | 相对 RNTP fork `d4a062f` 的完整 patch（可选，`node_modules` 覆盖已包含结果） |
| `node_modules/react-native-track-player/` | RNTP fork 的 Android + lib 覆盖（必须在 `npm ci` 之后应用） |
| `keystore/carwith-test2.keystore` | 参考签名（alias `carwith`，密码 `carwith2026`） |
| `scripts/apply.sh` | 覆盖源码与 RNTP |
| `scripts/build-carwith.sh` | 安装依赖 + 覆盖 + 构建（`CARWITH_FLAVOUR=kuwo/qq`） |
| `scripts/verify-apk.sh` | 校验包名、版本、ABI、签名、Manifest 组件与关键代码标记；默认 Kuwo，传 `qq` 校验 QQ 版 |
| `BASE_COMMIT.txt` | 基线提交 |
| `SHA256SUMS.txt` | 包内文件校验值 |

## 注意

- 必须检出 `ce73f5f`，不要用远程 master 最新提交。
- 必须先 `npm ci`，再运行 `apply.sh`；顺序反了 RNTP 覆盖会被 postinstall 改回。
- 构建使用仓库自带的 Gradle 8.8 wrapper；系统 Gradle 8.10 可能因 `-Werror` 编译 Kotlin 警告失败。
- Kuwo 版与官方酷我音乐同包名、QQ 版与官方 QQ 音乐同包名，各自不能共存；**本版 QQ 五栏版（06l）与已交付的 Kuwo 投影版（06k）可同时安装**（车机语音走 QQ 版，投屏/手机小爱走酷我版）。
- APK 无法字节级复现（时间戳/签名时间），但包名、版本、ABI、签名、功能一致。
- keystore 是 POC 测试密钥，正式分发请更换。
