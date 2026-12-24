# LX-X Music CarWith 车机适配、源码说明与 APK 复现文档（单文档自包含版）

版本：**v26.12.06l**（本套交付 QQ 五栏版 `com.tencent.qqmusic`；Kuwo 投影版保持 v26.12.06k 原样，另套交付；本版只把 06j/06k 的车机歌词修复同步到 Q音版——两个 flavour 的歌词数据同源，此前压平逻辑被 `isCarWithKuwo()` 挡住，Q音版车机照旧显示 `[12250,2820](12250,1290,0)…`、`[00:-1.0]作词: …` 这类逐字标记；改动只有 `src/plugins/player/utils.ts` 里的一处门控与一行日志字段，原生、RNTP、Manifest、酷我版行为零变化，详见 7.19；对应 versionName `26.11.28` / versionCode `261128`）  

> **名称说明**：本项目是 **LX-X Music 移动版**（仓库 `lx-lxwalnut-music-mobile`，作者 WalnutBai，原始包名 `com.lxwalnut.music.mobile`）。它基于上游 **LX Music / 洛雪音乐助手移动版**（`lx-music-mobile`）和 **LX-N**（`lx-netease-music-mobile`）改造，但本项目名是 **LX-X Music**，不是 LX Music。CarWith 构建按 flavour 伪装包名：本次交付的 Kuwo 投影版为 `cn.kuwo.player`，QQ 五栏版为 `com.tencent.qqmusic`；项目本身仍是 LX-X Music。

适用对象：接手本项目的开发者，或需要按文档复现 APK 的其他 AI。  
目标：只根据本文件 + 基线仓库（不需要任何额外源码包、patch 或 keystore 文件），能够重新构建出与本次交付的两个 APK（`carwith-qq-poc-arm64-v26.12.06l.apk` 与 `carwith-kuwo-poc-arm64-v26.12.06k.apk`）功能、包名、版本、签名一致的 APK。全部代码改动、RNTP 修改和签名证书都内嵌在本文件末尾的附录 A/B/C 中。

---

## 0. 交付物与基准信息

| 项目 | 值 |
| --- | --- |
| APK 文件（Kuwo 投影版） | `carwith-kuwo-poc-arm64-v26.12.06k.apk`（另套交付） |
| APK 文件（QQ 五栏版） | `carwith-qq-poc-arm64-v26.12.06l.apk`（本套交付） |
| APK SHA-256（Kuwo） | `4f604baf00242bcab96d103158f59b76e833c5702c7afbcf52fc1e2a09e3ed62` |
| APK SHA-256（QQ） | `d9a06da59ab78002bc16331faba0f9e6ac2c69c2247417b34c9a94f8e72620ba` |
| APK 大小（Kuwo） | 23,986,695 字节 |
| APK 大小（QQ） | 23,985,752 字节 |
| 包名（伪装） | `cn.kuwo.player`（Kuwo 投影版）/ `com.tencent.qqmusic`（QQ 五栏版） |
| 构建 flavour | 本套交付 QQ 五栏版（`-Pcarwith=true`）；Kuwo 投影版保持 v26.12.06k 原样（另套交付）。06e–06i 仍按 flavour 门控、QQ 构建不启用；06j/06k 的门控本版由 `isCarWithKuwo()` 改为 `isCarWithBuild()`，因此 QQ 版首次执行歌词压平，酷我版行为不变。 |
| 屏幕方向 | 保持原项目原生状态（`MainActivity` 无 `screenOrientation`；车机横屏由 CarWith 自动旋转） |
| 语音入口 | 显式 Activity（含 `cn.kuwo.player.activities.EntryActivity`）、`ACTION_SEARCH`/`MEDIA_PLAY_FROM_SEARCH`、`HAP_BIND`/`MUSIC_CONTROL`、深链、MediaSession `playFromSearch`、标准 MediaBrowserService `onSearch`、酷我私有音乐盒 `cn.kuwo.service.remote.ProviderService`（`STARTAPP`/`PLAY_MUSIC` 等 Intent + `IAutoSdkAidlInterface` AIDL）；启动即预热，并发布 PlaybackState + MediaStyle 通知（v26.12.06a），v26.12.06b 补齐小爱实际使用的私有通道 |
| 双版分工（v26.12.06c 起） | CarWith 4.0.14 的车载小爱硬编码只支持 QQ/酷狗/网易云/小米音乐，**不支持酷我**（逆向证据见 7.11）。车机语音点歌说“用QQ音乐播放×××”→ QQ 五栏版；投屏打开 App 自身界面、手机端小爱“用酷我播放×××”→ Kuwo 投影版。两包名不同，可同时安装 |
| 投影横屏（v26.12.06e） | 修复：CarWith 投影时 Activity 运行在虚拟副屏，但 RN `Dimensions` 只读手机主屏，导致横屏判定失败、渲染竖屏布局（汉堡菜单）。06e 让原生上报真实窗口尺寸（`ActiveWindowChanged`），投影期间横屏布局（左侧导航栏）恢复正常；断开后自动还原手机布局。仅酷我投影版启用，QQ 版保持 06c 原样。见 7.12 |
| 主题跟随（v26.12.06f） | 新增两个设置开关（设置 → 主题，仅酷我版显示）：「跟随CarWith亮、暗模式切换主题」（`common.followCarWithTheme`，默认**开**）连接时按车机 `ucar_night_mode` 切深浅；「CarWith连接时跟随日出日落切换主题」（`common.followSunTheme`，默认**关**）连接时按 IP 定位城市的日出日落切深浅。只在连接时生效，断开立即还原用户主题；深色来源为「或」关系，系统深色不会被覆盖成浅色。见 7.13 |
| 小爱卡片打开 App（v26.12.06g / v26.12.06h） | 修复纯手机端小爱语音点歌后，点小爱音乐卡片上的「LX-X Music >」一行打不开 App。06g 先让酷我私有音乐盒的 `open_player` 标记真正拉起界面；06h 找到结构性原因：真实酷我把音乐盒协议 `cn.kuwo.kwmusicauto.action.STARTAPP/SEARCH_MUSIC/PLAY_MUSIC/PREFETCH_MUSIC/PLAY_INSERT_MUSIC/PLAY_ALL_MUSIC` 和 `kwmusic`/`kwapp`/`kwurl` 等 scheme **同时声明在入口 Activity 上**，我们只挂在 Service 上，隐式 Activity intent 匹配不到组件、点击被静默丢弃。现在 kuwo 专属 alias 按 Activity 补齐同样的声明，入口 Activity 新增音乐盒 action 分支与酷我 scheme 家族链接分支，统一走 1 秒 + 2 秒宽限（不打断无头播放）。仅酷我投影版启用，QQ 版保持 06c 原样。见 7.15 / 7.14 |
| 退出后通知残留（v26.12.06i） | 纯手机端小爱语音点歌播放成功、通知栏手动暂停、保活 3 分钟退出之后，通知栏仍有「LX-X Music / 车载语音点歌」。这条不是保活通知，而是 06b 起酷我私有音乐盒 `ProviderService` 每次收到 Intent 都 `startForeground()` 挂上的常驻前台通知，此前只有 `KeepAliveService` 会按空闲退出，所以它一直留着（进程也被前台态钉住）。本版给 `ProviderService` 补上**同一条**空闲判定，同一分钟 `stopForeground(STOP_FOREGROUND_REMOVE)` + 取消通知 + `stopSelf()`；只改 `ProviderService.kt` 一个文件，Manifest 与共享代码零改动，QQ 版该组件 `android:enabled=false` 永不触发。见 7.16 |
| 车机歌词乱码（v26.12.06j） | 开了「显示Carwith车机歌词」后，部分歌曲在车机上显示的是时间戳本身而不是歌词：`[12250,2820](12250,1290,0)Startr…`、`[13010,4780]`、`[26640,1320]`、`[35540,5010]`、`[17100,3470]`，以及作词/作曲/编曲行的负数秒小数 `[00:-1.0]作词: 林达浪/h3R3`、`[00:00.-750]作曲: …`、`[00:00.-500]编曲: DiESi`；另一些歌（《甲乙丙丁》《于是》）完全正常。原因是酷我在线源返回的 `mInfo.lrc` 就是逐字（QRC/AMLYRC）原文，手机端由逐字歌词引擎解析，车机端 CarWith 只认 `[mm:ss.SSS]文本`，而 06a 的 `canonicalizeCarWithLyric` 那两条正则（`\[(\d{1,3})(?::…)?…` 要求冒号分隔、没有逗号分支）对 `[12250,2820]` / `[00:-1.0]` 都不匹配，于是原样发出。本版只改 JS 两个文件：`src/plugins/lyricWord.ts` 新增 `toPlainTimedLyric()` 把逐字行压成普通定时行（没有逐字行时返回 `null`，普通 LRC 一字节不动），`src/plugins/player/utils.ts` 新增 `normalizeCarWithLyric()` 并在 `isCarWithKuwo()` 为真时接上负数戳钳制；手机端 UI、RNTP、Manifest、原生代码零改动，QQ 版该分支运行时永不进入。见 7.17 |
| 车机歌词重复/作词消失（v26.12.06k） | 06j 之后问题歌曲的奇怪符号确实没了，但作词／作曲／编曲／制作人整行也不见了；同时车机三行歌词里「上一句」和「当前句」变成同一句（海屿你 00:18「我们的过去」、time machine 00:13「Staring at stars」各出现两次），图1、图2 的正常歌曲不受影响。根因两条都来自 06j：酷我 `mInfo.lrc` 同时含手机真正显示的普通定时行与逐字镜像行，手机侧 `lrc-file-parser` 的 `timeFieldExp = /^(?:\[[\d:.]+\])+/` 跳过含逗号的镜像行，06j 压平后两条同文本行一起进了 `LYRICS_WHOLE`；06j 又把读不懂的负数秒小数戳 `[00:-1.0]作词: …` 钳成 `[00:00.000]`，落到车机取词窗口之外（此前解析失败的行 CarWith 原样打印，反而看得见）。本版只改 JS 两个文件：`toPlainTimedLyric()` 按 `PLAIN_STAMP_RE` 收集普通定时行、丢弃 `MIRROR_WINDOW_MS = 5000` 内的同文本镜像行、负数戳只留正文；`normalizeCarWithLyric()` 去掉 `NEGATIVE_STAMP_RE` 钳制并把日志改成 `word_lyric_flattened … lines=入/出 len=…`。手机端 UI、RNTP、Manifest、原生代码零改动，QQ 版该分支运行时永不进入。见 7.18 |
| versionName | `26.11.28`（不能改，车机/服务识别依赖） |
| versionCode | `261128` |
| minSdk / targetSdk / compileSdk | 21 / 29 / 35 |
| ABI | 仅 `arm64-v8a` |
| 签名证书 SHA-256 | `80653a4040c7e3e87004c3524938b86534e5b61f0a90742e93573871542ccb13` |
| 签名证书主体 | `CN=CarWith POC, O=LX, C=CN` |
| 基线仓库 | `https://github.com/WalnutBai/lx-lxwalnut-music-mobile.git` |
| 基线提交 | `ce73f5fc860bd7abf7b12ae0af6634b555d25e0b`（本地 `Initial commit`） |
| 构建日期 | 2026-12-05 |
| 车机歌词标记（v26.12.06l，本版） | 06k 的压平/去重此前只在酷我构建里执行；本版让两个 CarWith flavour 都执行，Q音版车机歌词与酷我版 06k 输出一致。见 7.19。 |

注意：

1. **不要使用远程 master 的最新提交直接打补丁**。远程 master 已比基线多 3 个“汽水音乐”相关提交（HEAD 为 `e819267`），补丁可能冲突。必须 `git checkout ce73f5f`。
2. APK 重新构建后**不会字节级完全相同**（APK 内条目时间戳、zip 顺序、签名时间等都会变化）。本文件保证的是：同包名、同 versionCode/versionName、同 ABI、同证书、同功能。校验时请使用附录 D 的 `verify-apk.sh`，不要用整包 SHA-256 对比。
3. 本文档是**单文档自包含**版本：附录 A 是主仓库完整 patch，附录 B 是 RNTP 完整 patch，附录 C 是签名 keystore（Base64），附录 D 是校验脚本。照第 3 节执行即可，不需要源码包。第 2 节列出的源码包只是另一种快捷方式，可选。

---

## 1. 基线环境

### 1.1 仓库与提交

```bash
git clone https://github.com/WalnutBai/lx-lxwalnut-music-mobile.git
cd lx-lxwalnut-music-mobile
git checkout ce73f5fc860bd7abf7b12ae0af6634b555d25e0b
```

基线仓库已经包含此前的普通版功能、`patchMediaLayout.js`、`scripts/apply-*.js` 等 postinstall 补丁脚本。不要删除这些脚本。

### 1.2 参考工具链

| 工具 | 参考版本 |
| --- | --- |
| Node.js | 22.23.2 |
| npm | 10.9.8 |
| JDK | 17（`JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64`） |
| Gradle | 8.8（仓库 wrapper，单文档复现用它）；参考 APK 用系统 Gradle 8.10，功能一致 |
| Android SDK Platform | 35 |
| Android Build Tools | 35.0.0 |
| NDK | 26.1.10909125 |
| CMake | 3.22.1 |
| React Native | 0.73.11（Hermes） |
| react-native-navigation | 7.39.2 |
| react-native-track-player | fork：`lyswhut/react-native-track-player` 提交 `d4a062f76ba3d0c408e0f0827b721cc4bf46dffd`（package.json 中声明为 2.1.2） |

`android/local.properties` 需要指向 SDK，例如：

```properties
sdk.dir=/opt/android-sdk
```

### 1.3 签名材料

测试签名（本文档附录 C 也以 Base64 提供，可完全不用源码包）：

- 文件：`carwith-qq-v26.12.06l-source/keystore/carwith-test2.keystore`
- alias：`carwith`
- store password：`carwith2026`
- key password：`carwith2026`
- 证书 SHA-256：`80653a4040c7e3e87004c3524938b86534e5b61f0a90742e93573871542ccb13`

这是 POC 测试密钥，不是正式发布密钥。只有使用它才能得到与参考 APK 相同的签名、覆盖安装已有版本。正式分发请换成自己的密钥并重新评估升级路径。

---

## 2. 源码包结构（可选）

```text
carwith-qq-v26.12.06l-source/
├── CarWith单文档自包含适配复现手册-qq-v26.12.06l.md   本文件
├── patches/
│   └── carwith-v26.12.06l.patch         相对 ce73f5f 的完整 git patch（59 个文件）
├── files/                               完整修改后文件（按仓库路径镜像，权威版本）
│   ├── android/...
│   └── src/...
├── node_modules/
│   └── react-native-track-player/       RNTP fork 的 Android 源码 + lib 覆盖
│       ├── android/src/main/...
│       ├── android/build.gradle
│       ├── android/proguard-rules.txt
│       └── lib/...
├── keystore/carwith-test2.keystore
├── scripts/
│   ├── apply.sh                         覆盖源码 + RNTP
│   ├── build-carwith.sh                 安装依赖、覆盖、构建
│   └── verify-apk.sh                    校验包名/版本/ABI/签名/关键代码
└── SHA256SUMS.txt                       源码包内文件校验
```

源码包是第 3 节的快捷方式，不是复现所必需。`files/` 中有 59 个文件：28 个“修改”，31 个“新增”。`node_modules` 覆盖包含 RNTP 的完整 `android/src/main`、`lib`、`build.gradle`、`proguard-rules.txt`，不是只覆盖 CarWith 直接改动的几个文件；这样可避免 fork 与 postinstall 补丁版本差异导致构建结果不一致。

---

## 3. 从零复现 APK（仅使用本文件）

本节不需要额外的源码包、patch 文件或 keystore 文件。附录 A 是主仓库完整 patch，附录 B 是 RNTP 完整 patch，附录 C 是签名 keystore 的 Base64，附录 D 是校验脚本；3.2 的脚本会把它们从本文件中还原成文件。所有路径都相对于仓库根目录。

### 3.1 准备基线与依赖

```bash
git clone https://github.com/WalnutBai/lx-lxwalnut-music-mobile.git
cd lx-lxwalnut-music-mobile
git checkout ce73f5fc860bd7abf7b12ae0af6634b555d25e0b
git rev-parse HEAD
# 必须输出 ce73f5fc860bd7abf7b12ae0af6634b555d25e0b
```

工具链版本见 1.2。安装 Node 依赖：

```bash
git config --global url."https://github.com/".insteadOf "ssh://git@github.com/"
git config --global url."https://github.com/".insteadOf "git@github.com:"
npm ci
node -p "require('./node_modules/react-native-track-player/package.json').version"
# 输出 2.1.2
```

`npm ci` 必须执行 postinstall（不能加 `--ignore-scripts`），否则 RNTP 的 Android 工程不完整。如果 `node_modules/electron` 的 `install.js` 因网络报 `socket hang up`，改用：

```bash
ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci
```

electron 只用于 react-devtools，不影响本 APK 的构建和运行。

创建 `android/local.properties`：

```properties
sdk.dir=/opt/android-sdk
```

### 3.2 从本文档提取补丁、脚本和签名

把本文件复制到仓库根目录，并在仓库根目录执行：

```bash
python3 - <<'PY'
import base64, hashlib, pathlib, re, sys

DOC = pathlib.Path("CarWith单文档自包含适配复现手册-qq-v26.12.06l.md")
text = DOC.read_text(encoding="utf-8")

def block(tag):
    pattern = r"<!-- BEGIN " + tag + r" -->\s*```[^\n]*\n(.*?)\n```\s*<!-- END " + tag + r" -->"
    m = re.search(pattern, text, re.S)
    if not m:
        sys.exit("missing block: " + tag)
    return m.group(1) + "\n"

def write(name, data, expected):
    raw = data if isinstance(data, bytes) else data.encode("utf-8")
    got = hashlib.sha256(raw).hexdigest()
    if got != expected:
        sys.exit("%s: sha256 mismatch\ngot:    %s\nexpected: %s" % (name, got, expected))
    pathlib.Path(name).write_bytes(raw)
    print("%s: %d bytes, sha256=%s" % (name, len(raw), got))

write("repo.patch", block("REPO-PATCH"), "fbdbcdba78cd2baab6121353b3faa4f69fccfd92add6f907fbcdec6b1d62b499")
write("rntp.patch", block("RNTP-PATCH"), "afc7b04eb61b5dc3dda440b4a2902e57828e96159fce7bd61ec4e0ddd0995157")
write("carwith-test2.keystore", base64.b64decode(block("KEYSTORE-B64")), "b82ed8dbff2ba5e07e394042eb41cb643ea4c017be8df5d64f3315c827d45603")
write("verify-apk.sh", block("VERIFY-SCRIPT"), "eb3dcc2cd2170561263b4798c5f21c8c7f5ade4ee54639addda8a241214aeaf8")
print("OK")
PY
```

预期输出（哈希必须完全一致，否则说明文档被改动过或复制不完整）：

```text
repo.patch: 362924 bytes, sha256=fbdbcdba78cd2baab6121353b3faa4f69fccfd92add6f907fbcdec6b1d62b499
rntp.patch: 114504 bytes, sha256=afc7b04eb61b5dc3dda440b4a2902e57828e96159fce7bd61ec4e0ddd0995157
carwith-test2.keystore: 2618 bytes, sha256=b82ed8dbff2ba5e07e394042eb41cb643ea4c017be8df5d64f3315c827d45603
verify-apk.sh: 15667 bytes, sha256=eb3dcc2cd2170561263b4798c5f21c8c7f5ade4ee54639addda8a241214aeaf8
OK
```

如果文档文件名被改过，把脚本里的 `DOC = pathlib.Path(...)` 改成实际文件名。也可以手工把附录 A/B/C/D 中 `BEGIN`/`END` 标记之间的内容分别另存为对应文件。

### 3.3 应用主仓库补丁

在仓库根目录：

```bash
git apply --check repo.patch
git apply repo.patch

git apply --stat repo.patch | tail -1
# 59 files changed, 8716 insertions(+), 66 deletions(-)（28 个修改 + 31 个新增）
```

应存在以下新增文件（任选检查）：

```text
android/app/src/main/java/com/lxwalnut/music/mobile/carwith/QQApiService.kt
android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithVoice.kt
android/app/src/main/java/com/lxwalnut/music/mobile/carwith/KuwoCar.kt
android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithMediaBrowserService.kt
android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithLogReceiver.kt
android/app/src/main/java/cn/kuwo/mod/car/HapBindReceiver.kt
android/app/src/main/java/cn/kuwo/service/remote/ProviderService.kt
src/core/carwith/index.ts
src/headlessBoot.ts
src/core/init/sunTheme.ts
src/utils/sunState.ts
src/utils/sunrise.ts
src/utils/sunLocation.ts
```

### 3.4 准备 RNTP 修改版

不要在 `node_modules` 里直接打 `rntp.patch`：`npm ci` 的 postinstall 已经改过 RNTP，直接 patch 会上下文冲突。先在独立目录克隆上游，再打补丁得到最终 RNTP：

```bash
REPO="$(pwd)"
git clone https://github.com/lyswhut/react-native-track-player.git /tmp/rntp-v2.1.2
cd /tmp/rntp-v2.1.2
git checkout d4a062f76ba3d0c408e0f0827b721cc4bf46dffd
git rev-parse HEAD
# 必须输出 d4a062f76ba3d0c408e0f0827b721cc4bf46dffd
git apply --check "$REPO/rntp.patch"
git apply "$REPO/rntp.patch"
cd "$REPO"
```

### 3.5 用最终 RNTP 覆盖 node_modules

```bash
RNTP=node_modules/react-native-track-player
rm -rf "$RNTP/android/src/main" "$RNTP/lib"
cp -a /tmp/rntp-v2.1.2/android/src/main "$RNTP/android/src/main"
cp -f /tmp/rntp-v2.1.2/android/build.gradle "$RNTP/android/build.gradle"
cp -f /tmp/rntp-v2.1.2/android/proguard-rules.txt "$RNTP/android/proguard-rules.txt"
cp -a /tmp/rntp-v2.1.2/lib "$RNTP/lib"
```

检查覆盖结果：

```bash
diff -rq /tmp/rntp-v2.1.2/android/src/main "$RNTP/android/src/main" && \
diff -rq /tmp/rntp-v2.1.2/lib "$RNTP/lib" && echo RNTP_OK
```

### 3.6 构建

```bash
export JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64
export ANDROID_HOME=/opt/android-sdk
export PATH="$ANDROID_HOME/build-tools/35.0.0:$PATH"
KEYSTORE="$(pwd)/carwith-test2.keystore"

cd android

# QQ 五栏版（本套交付）
bash gradlew assembleRelease \
  -Pcarwith=true \
  -PreactNativeArchitectures=arm64-v8a \
  -PMYAPP_UPLOAD_STORE_FILE="$KEYSTORE" \
  -PMYAPP_UPLOAD_STORE_PASSWORD=carwith2026 \
  -PMYAPP_UPLOAD_KEY_ALIAS=carwith \
  -PMYAPP_UPLOAD_KEY_PASSWORD=carwith2026 \
  --max-workers=2 \
  --console=plain
```

Kuwo 投影版保持 v26.12.06k 原样（另套交付）。如需从本源码构建 Kuwo flavour，把 `-Pcarwith=true` 换成 `-Pkuwo=true`，其余参数完全相同；06e–06i 的修复按 flavour 门控，酷我构建行为与 06k 一致。两个 flavour 共用同一份共享代码，由 `android/app/build.gradle` 的 manifest 占位符决定 applicationId 和组件开关；屏幕方向保持原项目原生状态，App 不做任何强制，CarWith 会自行旋转画面。

说明：参考 APK 用系统 Gradle 8.10 构建；在干净机器上 8.10 可能因为 `@react-native/gradle-plugin` 的 `allWarningsAsErrors = true` 把一个 Kotlin 警告当成错误（`Unnecessary safe call ... -Werror`）。仓库自带的 8.8 wrapper 没有这个问题，已用单文档流程完整构建并通过 `verify-apk.sh`，所以这里用 `bash gradlew`。两者产物功能一致，只是构建工具不同。

内存较小的机器（8 GB 以下）如果遇到 `Gradle build daemon disappeared unexpectedly`，可重跑一次（大部分任务已缓存，通常 1-2 分钟完成），或追加：

```bash
-Dorg.gradle.jvmargs="-Xmx3072m -XX:MaxMetaspaceSize=1024m"
```

这是构建资源问题，不是源码问题。

### 3.7 校验产物

```bash
cd ..
APK=android/app/build/outputs/apk/release/lx-lxwalnut-music-mobile-v26.11.28-arm64-v8a.apk
bash verify-apk.sh "$APK"        # 默认 kuwo：另套交付的 Kuwo 参考构建
bash verify-apk.sh "$APK" qq     # 本套交付：QQ 五栏版
```

最后一行必须是（QQ 五栏版）：

```text
PASS: QQ package, version, ABI, permissions, signature, manifest components and v26.12.06l code markers are correct.
```

如改用默认参数校验 Kuwo 投影版参考构建（另套交付），末行为 `PASS: Kuwo projection package, … and v26.12.06k code markers are correct.`。

`verify-apk.sh` 检查包名、版本、targetSdk、ABI、FGS 权限、证书 SHA-256、Manifest 组件开关（QQ alias/QQApiService 启用，Kuwo alias/HAP 接收器/ProviderService 禁用，`MainActivity` 不得带 `screenOrientation`），以及 Hermes bundle/dex 中的 v26.12.06l 关键代码标记（含 lyric 压平在 QQ flavour 也生效的 `flavour=` 标记；另含 `warm state=PAUSED`、`onSearch query=`、`CarWithMediaBrowserService`、`CarWithLogReceiver`、`ActiveWindowChanged`，以及 `cn.kuwo.service.remote.ProviderService`、`IAutoSdkAidlInterface`、`kwService`；06f 另查主题跟随标记 `CarWithConnected`、`followCarWithTheme`、`followSunTheme`、`@lx_sun_location`、`getCarWithState`、`CarWith display up night=`；06g 另查卡片点击标记 `intent STARTAPP open player UI`、`warm session for explicit entry`；06h 另查活动级标记 `kuwo box action`、`kuwo family link`，并断言 kuwo 入口 alias 在 **Activity** 上声明音乐盒 action 与酷我 scheme；06i 另查退出撤销标记 `idle exit: remove foreground notification`、`remove foreground notification`；06j 另查歌词扁平化标记 `word_lyric_flattened`、`toPlainTimedLyric`（在 Hermes bundle 里——`console.log` 会被 release 的 `transform-remove-console` 摘掉，所以字段标记用的是 `carWithLog()` 的字符串实参，它会同时出现在 `carwith.log` 里）；06k 另查歌词去重标记两个：`PLAIN_STAMP_RE` 的正则源文本 `\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]` 与日志行数字面量 `" lines="`（`word_lyric_flattened … lines=入/出`，同样走 `carWithLog()`，会进 `carwith.log`；QQ 模式 PASS 末行为 `v26.12.06l code markers are correct.`，kuwo 模式仍为 `v26.12.06k code markers are correct.`））。QQ 五栏版构建后运行 `bash verify-apk.sh "$APK" qq` 校验。重新构建不可能字节级一致，不要用整包 SHA-256 对比。

参考构建（v26.12.06l，QQ 五栏版）中 `assets/index.android.bundle` 为 7,055,120 字节、SHA-256 `41051706793f1fa26df515fb412e02794b9b25c69d0abe257a73ac399c2c5b9d`（本版**只改 JS**，与 06k 酷我参考包的 bundle `bdfdf4ac…` 差 164 字节，正是门控条件与日志字段这一处文本）；`classes.dex` + `classes2.dex`（合并）为 8,970,484 字节、SHA-256 `1a866d9bc5f7700fba0a91fa3655e9a0738b7a0cda7e63679dfae27dea2a1f22`，与用 06k 源码构建的 QQ flavour 逐字节相同 ⇒ 06l 原生零改动；它与已交付的 06c QQ 包 dex（8,967,648 / `08f89622b94c00090d8a9c42520b42863b152ad8dce7f656851e14af78ad52d9`）不同，因为 06d–06i 的酷我侧原生文件同样编进 dex、只是 Manifest/运行时门控为关闭。

### 3.8 安装与功能测试

```bash
adb install -r carwith-qq-poc-arm64-v26.12.06l.apk
```

不要与官方酷我音乐同时安装（包名同为 `cn.kuwo.player`，会签名冲突）。QQ 五栏版包名是 `com.tencent.qqmusic`，两个 flavour 可以共存，但建议一次只装一个，避免车机/语音助手识别混乱。重点测试第 9.3.1 / 9.3.2 节：06l 只升级 QQ 五栏版——把 06k 的车机歌词修复（逐字标记压平、镜像行去重、读不懂的作词／作曲／编曲戳只留正文）同步到 Q音版；此前这条分支被 `isCarWithKuwo()` 挡住，Q音版车机歌词与 06j 之前的酷我版一样带逐字标记，见 7.19。酷我投影版保持 v26.12.06k 原样（另套交付），06j 的逐字压平（见 7.17）、06i 的退出通知撤销（见 7.16）、06h 的小爱手机卡片活动级入口（见 7.15）、06g 的 `open_player` 落地（见 7.14）、06f 主题跟随与 06e 投影横屏修复（见 7.13 / 7.12）均保留。双版分工不变：CarWith 车机端小爱点歌请用 QQ 版并说“用QQ音乐播放×××”（原因见 7.11）；手机端小爱酷我通道沿用 06b 的 `ProviderService`。请复测后把新的 `carwith.log` 发回。

### 3.9 源码包快捷方式（可选）

如果同时拿到了 `carwith-qq-v26.12.06l-full-source.zip`，包内 `scripts/apply.sh` 已等价完成 3.3 和 3.5，可先：

```bash
npm ci
bash ../carwith-qq-v26.12.06l-source/scripts/apply.sh .
```

然后按 3.6 用仓库的 `bash gradlew` 构建。源码包里的 `build-carwith.sh` 默认调用系统 Gradle 8.10，干净环境可能触发上文提到的 Kotlin `-Werror`，所以单文档流程统一以 3.6 为准。

源码包不是必需；仅用本文件也能完成全部修改。

---

## 4. 代码改动清单

### 4.1 Android 工程与入口

| 文件 | 类型 | 作用 |
| --- | --- | --- |
| `android/app/build.gradle` | 改 | `-Pcarwith=true` 切换为 QQ 五栏版（`com.tencent.qqmusic`）；`-Pkuwo=true` 切换为 Kuwo 投影版（`cn.kuwo.player`，QQ 组件关闭）；注入 `carwithEnabled`/`carwithQQEnabled`/`carwithKuwoEnabled` 占位符和 `BuildConfig.CARWITH_*`；不设置任何屏幕方向；carwith 调试包不加 `.dev` 后缀 |
| `android/app/src/main/AndroidManifest.xml` | 改 | 声明 CarWith 入口 Activity、语音入口、QQ API Service、Kuwo 入口 alias（含 `cn.kuwo.player.activities.EntryActivity`）/HAP 接收器、Kuwo 私有音乐盒 `cn.kuwo.service.remote.ProviderService`、保活/无头 Service、广播接收器、FGS 权限；`MainActivity` 不带 `screenOrientation`；组件由 flavour 占位符控制，普通包不启用；06h：`cn.kuwo.player.activities.EntryActivity` alias 由空声明改为带两个 intent-filter——音乐盒 6 个 action + `android.intent.action.MAIN`（category DEFAULT，**故意不加 LAUNCHER**，避免多一个桌面图标）与酷我自有 scheme 的 VIEW filter；scheme 与 `CarWithEntryActivity` 上已有的 `kuwo`/`kwmusic`/`com.kuwo.kwmusic.kwmusicForKwsing` 互不重叠，保证每个 scheme 只有一个候选组件 |
| `MainActivity.java` | 改 | `onResume/onPause` 同步前后台状态用于 3 分钟空闲判定；Kuwo 模式在 `onCreate` 启动显示监听/保活并解析语音 Intent，`onNewIntent` 同样处理；06e 新增 decorView 布局监听，窗口尺寸/所在显示变化时经 `CarWithBridge.emitActiveWindow` 上报 `ActiveWindowChanged`（宽高 px + density + displayId；仅 Kuwo flavour 启用） |
| `MainApplication.java` | 改 | 注册 `CarWithPackage` |
| `carwith/CarWithPackage.kt` | 新 | 注册 `CarWithModule` |
| `carwith/CarWithModule.kt` | 新 | JS ↔ 原生桥：写快照/队列/当前歌曲/refs/播放模式/收藏，读文件，激活 JS，取待处理命令，发事件，日志；06e 新增 `getActiveWindowInfo`（当前 Activity 窗口宽高/density/displayId，供 JS 启动时查询）；06f 新增 `getCarWithState`（当前 CarWith 连接状态 + `ucar_night_mode`，供主题跟随冷启动查询） |
| `carwith/CarWithBridge.kt` | 新 | 核心状态机：快照文件、待处理命令、JS readiness、无头启动、唤醒节流、事件、收藏缓存、日志、断连/夜间模式；06e 新增 `emitActiveWindow`（向 JS 发 `ActiveWindowChanged` 真实窗口几何）；06f 新增 `onCarWithConnected`（向 JS 发 `CarWithConnected` 连接沿事件，携带当前夜间模式） |
| `carwith/CarWithSnapshot.kt` | 新 | 读取 JS 快照并分页；按 folderId/folderType 做兼容解析；判断 lazy、容器、空列表重试 |
| `carwith/QQApiService.kt` | 新 | CarWith 绑定的 Service（action `com.tencent.qqmusic.third.api.QQMusicApiService`）；创建时初始化、启动保活、触发 `onCarConnected` |
| `carwith/QQApiBinder.kt` | 新 | 手写 QQ 三代 API Binder：transaction 1/2/3/4、命令分发、异步挂起回复、收藏/播放模式即时缓存 |
| `carwith/CarWithEntryActivity.kt` | 新 | 不可见入口：CarWith 探测、QQ/Kuwo 深链、标准语音/搜索 Intent（含 `android.intent.action.SEARCH`）；解析出 keyword 时无头起播，普通“打开 App”延迟 1 秒且无播放命令才显示 UI；无 keyword 的 `ACTION_MAIN` 先派发 `warmPlayer` 预热 MediaSession；06g（`BuildConfig.CARWITH_KUWO` 门控）：空 action 的显式 alias 启动同样按“打开 App”走 `scheduleOpenUi`；06h（同样 `CARWITH_KUWO` 门控）：`cn.kuwo.kwmusicauto.action.*` 音乐盒 action 落到 Activity 时 `warmPlayer` + 宽限打开，酷我 scheme 家族（`kuwo`/`kwmusic`/`kuwomusic`/`kwapp`/`kwflow`/`kwurl`/`kwsdk`/`kwnavi`/`kwpaymusic`/`kwunionlogin`/`jxmboxapp`）的 VIEW 链接一律按“打开 App”（带 keyword 的链接已被前一个分支无头消费） |
| `carwith/VoiceCommandReceiver.kt` | 新 | 兼容 `com.android.music.musicservicecommand` 系列、`MEDIA_PLAY_FROM_SEARCH`/`MEDIA_SEARCH` 与 Kuwo `MUSIC_CONTROL` 广播（play/pause/next/prev/search），并记录 `broadcast action=... extras=...` |
| `carwith/CarWithMediaButtonReceiver.kt` | 新 | 冷媒体键入口：服务被媒体键冷启动且没有 MediaSession 时，RNTP 把 `KeyEvent` 通过 `MEDIA_BUTTON_COLD` 广播转给 App，走 CarWith 命令队列 + 无头启动 |
| `carwith/CarWithMediaBrowserService.kt` | 新 | 标准 `android.media.browse.MediaBrowserService`（androidx `MediaBrowserServiceCompat`）：`onGetRoot` 返回根并在会话缺失时派发 `warmPlayer`；`onLoadChildren` 返回空；`onSearch` 记录 `mediaBrowser onSearch query=...` 并派发 `playKeyword`；同时把 RNTP MediaSession token 暴露给浏览方 |
| `carwith/CarWithLogReceiver.kt` | 新 | 同进程显式广播 `com.lxwalnut.music.mobile.carwith.LOG` 的接收器，把 RNTP 原生会话日志（`warm state=PAUSED ...`、`playback state=...`）写入 `carwith.log` |
| `carwith/KeepAliveService.kt` | 新 | 前台保活；车机显示、App 前台、播放、无头启动或近期车机请求时续期；全部消失 3 分钟后退出 |
| `carwith/CarWithHeadlessService.kt` | 新 | `HeadlessJsTaskService`，任务 `CarWithHeadlessBoot`；以前台服务方式启动 RN 运行时；可预热 RNTP `MusicService` |
| `carwith/CarWithDisplayMonitor.kt` | 新 | 监听 CarWith 虚拟显示（名称含 `carlink`/`ucar`）与 `ucar_night_mode`；断连时暂停并派发媒体暂停键；06f 新增连接沿上报（`CarWithConnected`，仅 Kuwo flavour 编译启用）与 `nightMode()` 查询 |
| `carwith/CarWithVoice.kt` | 新 | Kuwo 投影版语音入口：强 key（query/keyword/search_key/searchKey/searchWord/words/key）→ extras 扫描 → data URI/fragment 解析 → MediaStore title+artist；每次 Intent 都写 `voice activity intent ...`、`voice activity search ...` 日志，解析结果分发 `playKeyword`；无 keyword 的 `ACTION_MAIN` 派发 `warmPlayer`（日志 `voice warm session for launch`） |
| `carwith/KuwoCar.kt` | 新 | 处理 Kuwo 手机版 `HAP_BIND` 广播：初始化 Bridge、显示监听、保活，并转发 keyword/command |
| `cn/kuwo/mod/car/HapBindReceiver.kt` | 新 | Kuwo 手机版同名车载广播接收器（包名/类名与官方一致），指向 `KuwoCar` |
| `cn/kuwo/service/remote/ProviderService.kt` | 新 | 酷我私有音乐盒服务（类名/包名与官方一致）：`onBind` 返回 `IAutoSdkAidlInterface` Binder（transaction 1–13），`onStartCommand` 处理 `STARTAPP`/`SEARCH_MUSIC`/`PLAY_MUSIC`/`PLAY_INSERT_MUSIC`/`PLAY_ALL_MUSIC`/`PREFETCH_MUSIC`/`MEDIA_BUTTON` 等 Intent；把歌曲翻译成 `playKeyword`，并回答播放状态/当前歌曲/播放模式、推送 Kuwo 事件；所有事务写入 `carwith.log`（`kwService ...`）；06g：`STARTAPP` 的 `open_player=true`（小爱卡片点击）立即 `launchMainActivity()`，`bool()` 兼容 Boolean/字符串/数字标记，含 `open`/`show` 的未识别 action（Intent 与 AIDL）兜底打开 UI；06h：本 Service 仍只负责播放通道，“打开界面”改由 Manifest 里新增的活动级 filter 承接（真实酷我两边都声明）；06i：新增与 `KeepAliveService` 一致的空闲看护（`scheduleIdleCheck` / `isIdleForExit` / `stopForegroundCompat`），车机屏、App 前台、播放中、无头启动中四者全无且空闲满 3 分钟时，撤销「LX-X Music / 车载语音点歌」前台通知并 `stopSelf()`，`onDestroy()` 同样兜底撤销；下一次语音请求 `onStartCommand` 再 `ensureForeground()` 挂回 |

### 4.2 JS 核心

| 文件 | 类型 | 作用 |
| --- | --- | --- |
| `index.js` | 改 | 注册 `CarWithHeadlessBoot` Headless JS task |
| `src/headlessBoot.ts` | 新 | 无 Activity 启动：跑核心 init、等待 CarWith 初始化、消费待处理命令；设置 `global.lx.carwithHeadless` |
| `src/core/carwith/index.ts` | 新 | 车机命令处理、语音搜索、深链、收藏、播放模式、播放状态/队列/歌词发布、初始化与恢复；`isCarWithKuwo()` 时跳过五栏快照构建，启动即 `ensurePlayerReady()` 预热 MediaSession，并处理 `warmPlayer` 命令；06f：Kuwo 的 `CarWithNightMode`/`CarWithConnected`/`CarWithDisconnected` 改接主题跟随（瞬态，不写用户设置），QQ 路径保持 06c 行为 |
| `src/core/carwith/snapshot.ts` | 新 | 构建车机快照：本地歌曲、我的歌单/收藏/最近、推荐歌单、排行榜、电台；懒加载；封面；缓存 |
| `src/core/carwith/ref.ts` | 新 | 歌曲引用编解码 `cw1|source|id`；CarSong 结构；封面 URL HTTPS 化 |
| `src/core/carwith/types.ts` | 新 | `CarSnapshot`、`CarFolder`、`CarPlaybackState` 类型 |
| `src/utils/nativeModules/carWith.ts` | 新 | `CarWithModule` 的 JS 包装与事件订阅；导出 `isCarWithKuwo()`（`carwithKuwo`）；06e 新增 `getActiveWindowInfo()` 包装与 `ActiveWindowInfo` 类型；06f 新增 `getCarWithState()` 包装与 `CarWithState` 类型 |
| `src/utils/windowSizeTools.ts` | 改 | 06e（仅酷我版启用，`isCarWithKuwo()` 门控）：投影期间（Activity 窗口在非默认显示屏）改用原生上报的真实窗口尺寸（`ActiveWindowChanged` / `getActiveWindowInfo`），忽略手机 `Dimensions` 更新；断开（`CarWithDisconnected` 或窗口回主屏）自动还原手机尺寸；导出 `hasExternalWindow()` |
| `src/components/SizeView.tsx` | 改 | 06e：自身的 `Dimensions` change 监听在 `hasExternalWindow()` 时跳过，避免手机屏幕尺寸覆盖车机窗口尺寸 |
| `src/core/init/index.ts` | 改 | 核心初始化完成后启动 `initCarWith`；初始化 Promise 单例，避免 UI 与无头启动重复初始化 |
| `src/config/constant.ts` | 改 | `APP_PROVIDER_NAME` 根据伪装包名动态生成，修复 FileProvider authority |
| `src/utils/tools.ts` | 改 | 无头运行时跳过通知权限/电池优化弹窗，避免无 Activity 时 Promise 卡死 |
| `src/utils/sunState.ts` | 新 | 06f：无依赖叶子状态（`sunState.enabled/night` + 设置页状态行 `sunStatus`），避免主题解析与定位/轮询互相引用 |
| `src/utils/sunrise.ts` | 新 | 06f：太阳位置算法（NOAA/suncalc 公式）算日出/日落/最近切换点/是否夜间；极圈算不出升落时按白天处理 |
| `src/utils/sunLocation.ts` | 新 | 06f：IP 定位（ipinfo.io / ipwho.is / geojs.io 三家 HTTPS 并发 + 2° 内投票取平均，否则取最居中一家）；缓存 `@lx_sun_location`、预算 `@lx_sun_budget`；常规 2 小时刷新、日出日落前后 90 分钟内加密到 30 分钟、单轮 8 秒超时、失败 15 分钟退避、一天最多 24 轮，`force`（刚连接/刚开开关）不受轮数限制；失败回退上次定位或默认定位（北京） |
| `src/core/init/sunTheme.ts` | 新 | 06f：主题跟随状态机（仅 Kuwo）——连接/断开/夜间模式由原生事件驱动，连接期间 2 秒 BackgroundTimer 轮询日出日落 crossing；`night = 连接 && ((跟随车机 && carMode==1) \|\| (跟随日落 && isNightNow))`；断开立即还原用户主题且零网络；开关变化即时重算，刚开启日落跟随强制重新定位 |
| `src/theme/themes/index.ts` | 改 | 06f：`getTheme()` 的深色判定追加 `\|\| (sunState.enabled && sunState.night)`——车机/日落是额外深色来源（或关系），不会把系统深色覆盖成浅色；非 CarWith 构建 `sunState` 恒为 false，行为不变 |
| `src/config/defaultSetting.ts` / `src/types/app_setting.d.ts` | 改 | 06f：新增 `common.followCarWithTheme: true`、`common.followSunTheme: false`（旧设置无此二键时按默认值合并，无需迁移） |
| `src/screens/Home/Views/Setting/settings/ThemeScreen.tsx` + `Theme/FollowCarWithTheme.tsx` + `Theme/FollowSunTheme.tsx` | 改/新 | 06f：主题页两个开关（`isCarWithKuwo()` 门控，仅酷我版显示）；日落开关下方显示状态行（IP 城市 · 最近日出/日落时间 · 定位来源） |
| `src/lang/zh-cn.json` / `src/lang/zh-tw.json` | 改 | 06f：两个开关的标签/说明与状态行文案（`{place}` `{time}` `{event}` `{source}` 占位符，含「极圈地区」「定位成功/上次定位/默认定位」） |

### 4.3 播放器、媒体会话与歌词

| 文件 | 类型 | 作用 |
| --- | --- | --- |
| `src/core/player/player.ts` | 改 | 新增 `ensurePlayerReady`：原生健康检查 + 失效重建；`handlePlay` 改走该入口；清理 JS 队列镜像；初始化 20 秒未完成则放弃旧 Promise 并强制重来 |
| `src/plugins/player/index.ts` | 改 | 初始化 try/catch，失败时复位 `isIniting`；`setupPlayer` 15 秒超时；导出 `resetTrackList` |
| `src/plugins/player/playList.ts` | 改 | `resetTrackList`；车机歌词开启时保留真实歌名，歌词走 ucar 元数据 |
| `src/plugins/player/service.ts` | 改 | RemotePlay、RemoteNext/RemotePrevious 先确保播放器；处理 `RemotePlaySearch`/`RemotePlayId`/`RemoteCustomAction`；RemotePlay/Pause/Next/Previous/Stop 都写 `media ...` 日志（v26.12.06a）；发布车机播放模式/收藏键 |
| `src/plugins/player/utils.ts` | 改 | `updateCarWithLyrics`、`updateCarWithPlayMode`、`updateCarWithCollectState`；调用 RNTP 原生方法；06a 起 `canonicalizeCarWithLyric` 统一时间戳；06j（仅酷我版，`isCarWithKuwo()` 门控）新增 `normalizeCarWithLyric()`，先发往车机前做逐字压平 + 负数秒小数钳制，并打一条 `carWithLog('lyric', …)`；06k（仅酷我版）去掉 06j 的 `NEGATIVE_STAMP_RE` 负数戳钳制（交给压平逻辑只留正文），日志加行数 `word_lyric_flattened … lines=入/出 len=…` |
| `src/plugins/lyricWord.ts` | 改（基线文件） | 06j（仅酷我版）新增导出 `toPlainTimedLyric()`：把 `[12250,2820](12250,1290,0)Start…`、独立成行的 `[13010,4780]` 头、`词(start,dur,0)` 后缀式、`<mm:ss.xx>词` 标签式统一压成 `[mm:ss.SSS]文本`；整段没有逐字行时返回 `null`，普通 LRC 原样不动。既有逐字引擎（`parseWordLyric` / `convertAbsoluteWordLyric`）未改，手机 UI 不受影响；06k（仅酷我版）重写 `toPlainTimedLyric()`：按 `PLAIN_STAMP_RE` 收集普通定时行、丢弃 `MIRROR_WINDOW_MS = 5000` 内的同文本镜像行，读不懂的戳（`BAD_STAMP_LINE_RE`）只留正文。见 7.18 |
| `src/core/init/player/lyric.ts` | 改 | 复用蓝牙歌词逐行事件源，向车机推送逐行/整首歌词；切歌时清空旧歌词 |
| `src/core/player/playInfo.ts` | 改 | 对缺失 `meta` 的本地/下载歌曲做空值保护，避免无头启动崩溃 |
| `src/screens/.../IsShowBluetoothLyric.tsx` | 改 | 与车机歌词开关联动（共享 `showRemoteLyric`） |
| `src/screens/.../IsShowCarWithLyric.tsx` | 新 | “显示 CarWith 车机歌词”开关 |
| `src/screens/.../Player/index.tsx` | 改 | 注册车机歌词设置项 |
| `src/config/defaultSetting.ts` | 改 | 设置版本 2.16；`player.isShowCarWithLyric` 默认 true |
| `src/config/setting.ts` | 改 | 2.16 升级时一次性打开车机歌词；之后尊重用户选择 |
| `src/types/app_setting.d.ts` | 改 | 新增设置键类型 |
| `src/lang/zh-cn.json` / `zh-tw.json` | 改 | 新增设置项文案 |
| `src/core/settingSearchIndex.ts` | 改 | 设置搜索索引加入车机歌词 |

### 4.4 RNTP fork（node_modules）

源码包覆盖整个 `react-native-track-player/android/src/main` 与 `lib`。关键修改：

| 文件 | 作用 |
| --- | --- |
| `service/PlaybackStatus.java` | 新增 `serviceAlive`、`carVisible`、`playing` 等跨模块静态状态 |
| `service/MusicService.java` | 3 分钟空闲退出；`onCreate/onDestroy` 维护 `serviceAlive`；`CONNECT_INTENT` 预热启动不跑 Headless task；前台类型 mediaPlayback；没有 MediaSession 时把冷媒体键转发为 `MEDIA_BUTTON_COLD` 广播 |
| `service/MusicBinder.java` | `isPlaybackReady()` 要求 `handler`、`manager`、`playback` 均存在（`onTaskRemoved` 之后的空壳服务不再被当成可用） |
| `module/MusicModule.java` | 新增 `isPlayerReady` 探针；`waitForConnection` 丢弃死亡 Binder 并重绑；绑定改用 `BIND_AUTO_CREATE`；4 秒连接看门狗（最多 6 次）；`binder.post` 抛异常时清空 Binder 后重绑 |
| `service/metadata/MetadataManager.java` | 发布 `ucar.media.metadata.LYRICS_LINE`、`LYRICS_WHOLE`、`PLAY_MODE`、`COLLECT_STATE`；v26.12.06a 在没有真实播放状态时发布 `STATE_PAUSED` + 实际 action mask + 占位卡片与 MediaStyle 通知，暴露 session token，并把 `warm state` / `playback state` 写入 `carwith.log` |
| `service/metadata/ButtonEvents.java` | 媒体按键/自定义动作转发 |
| `module/MusicEvents.java` | 新增 `RemoteCustomAction` 等事件 |
| `service/MusicManager.java`、`player/ExoPlayback.java`、`player/LocalPlayback.java` 等 | 支持音频焦点、播放状态、媒体会话、前台服务与 CarWith 元数据 |
| `lib/interfaces.js` / `.d.ts` | 新增 `Event.RemoteCustomAction` 等常量 |
| `android/src/main/AndroidManifest.xml` | `MusicService` 的 `foregroundServiceType=mediaPlayback`、导出媒体按钮接收器 |

`node_modules` 里还有基线的 EQ、前台服务等 postinstall 补丁。覆盖的是“执行完 postinstall 后”的最终文件，因此顺序必须是：

```text
npm ci → apply.sh（覆盖 node_modules）
```

反了会被 postinstall 覆盖回去。

---

## 5. QQ 五栏版 CarWith 协议与数据流

> 本节描述 QQ 五栏版（`-Pcarwith=true`）的私有 Binder 协议和快照浏览；Kuwo 投影版不走这套协议，见 5.8。

### 5.1 总体链路

```text
CarWith 车机 App
  │ bind Intent(action=com.tencent.qqmusic.third.api.QQMusicApiService,
  │            package=com.tencent.qqmusic)
  ▼
QQApiService (exported, enabled only in carwith build)
  │ onBind -> QQApiBinder
  ▼
QQApiBinder
  ├─ 浏览类命令 -> CarWithSnapshot（只读 filesDir/carwith/*.json）
  ├─ 播放类命令 -> CarWithBridge.dispatchCommand
  │                   ├─ JS ready -> DeviceEventEmitter "CarWithCommand"
  │                   └─ JS 不在 -> pending_commands.json + 无头启动
  └─ 收藏/播放模式 -> 原生缓存 + 事件
  ▼
React Native JS (CarWithHeadlessBoot 或正常 UI)
  │ src/core/carwith
  ├─ 构建/增量写 snapshot.json、queue.json、current.json、refs.json
  ├─ 播放：ensurePlayerReady -> play
  └─ CarWithModule -> 原生事件/日志
```

### 5.2 Binder 协议

- Service action：`com.tencent.qqmusic.third.api.QQMusicApiService`
- 包名必须为 `com.tencent.qqmusic`（Intent 同时按 action + package 匹配）
- AIDL descriptor：`com.tencent.qqmusic.third.api.contract.IQQMusicApi`
- transaction：
  - `1 execute(String cmd, Bundle args) -> Bundle`
  - `2 executeAsync(String cmd, Bundle args, IQQMusicApiCallback callback)`
  - `3 registerEventListener(List<String>, IQQMusicApiEventListener)`
  - `4 unregisterEventListener(List<String>, IQQMusicApiEventListener)`
- 回调 descriptor：`com.tencent.qqmusic.third.api.contract.IQQMusicApiCallback`，`transact(1, ...)` 返回 Bundle。
- 事件 descriptor：`com.tencent.qqmusic.third.api.contract.IQQMusicApiEventListener`，`transact(1, ...)`，参数为 `name` + 可选 Bundle。
- Bundle 回复键：
  - `code`：0 成功；非 0 错误
  - `data`：JSON 字符串、整数或 boolean[]
  - `hasMore`：分页是否还有下一页
  - `error`：错误描述（本项目固定 `lxwalnut`）

浏览分页固定 100 条/页；歌曲最多保留 2000 条，播放队列最多 1000 条。

### 5.3 主要命令

| 命令 | 参数（兼容多种别名） | 行为 |
| --- | --- | --- |
| `getFolderList` / `getUserFolderList` | `folderId`/`parentId`/`id`、`folderType`、`page` | 返回文件夹 JSON + hasMore |
| `getSongList` / `getUserSongList` | 同上 | 返回歌曲 JSON + hasMore |
| `getPlayList` | `page` | 返回当前播放队列 |
| `getCurrentSong` | 无 | 当前歌曲 JSON |
| `playSongId` / `playSongMid` / `playSongLocalPath` | `songId`/`songMid`/`path` 或 `songIdList` 等 | 解析 ref 并播放 |
| `playSongIdAtIndex` / `playSongMidAtIndex` | 列表 + `index` | 播放列表中指定位置 |
| `playFolderType` / `playFolder` | `folderId`、`folderType` | 播放整个文件夹 |
| `getPlayMode` | 无 | 0 列表循环 / 1 单曲 / 2 随机 |
| `setPlayMode` / `setPlayModeWithRet` | `playMode`/`mode` | 写原生缓存并通知 JS |
| `addToFavourite` / `removeFromFavourite`、`addLocalPathToFavourite`、`isFavouriteMid`、`isFavouriteLocalPath` 及美式拼写别名 | mid/id/path 列表 | 收藏增删查；原生先乐观更新缓存，JS 随后同步 |
| `playMusic` / `resumeMusic` / `pauseMusic` / `stopMusic` | 无 | 播放控制 |
| `skipToNext` / `skipToPrevious` | 无 | 切歌 |
| `requestAuth` | `encryptString` | 原样回显，保持车机登录探测通过 |
| `hi` | 无 | 握手 ACK |

未知命令：如果名称含 `search`/`keyword`，会转成 `playKeyword`；如果含 `play`/`playsong`/`playmusic`，会尝试从参数里取歌名/歌手或 mid/id 转成播放命令；其余记录日志并返回空成功，避免车机卡死。

### 5.4 快照文件

目录：`/data/data/com.tencent.qqmusic/files/carwith/`

| 文件 | 内容 |
| --- | --- |
| `snapshot.json` | 根目录、电台、子文件夹、歌曲、lazy 键 |
| `queue.json` | 当前播放队列（CarSong[]） |
| `current.json` | 当前歌曲（CarSong） |
| `refs.json` | `ref -> LX MusicInfo` 映射，播放命令解析用 |
| `playmode.json` | `{mode:0|1|2}`，JS 睡眠时原生直接回答 |
| `favorites.json` | `{tokens:[],paths:[],updatedAt}`，收藏缓存 |
| `pending_commands.json` | 原生排队的车机命令，最多 32 条 |
| `carwith.log` | 日志（同时尝试写外部 files 目录） |

`snapshot.json` 结构：

```json
{
  "version": 1,
  "updatedAt": 1760000000000,
  "root": [
    {"id":"cw_local","mainTitle":"本地歌曲","subTitle":"123 首","picUrl":"","type":100,"isSongFolder":false}
  ],
  "radio": [
    {"id":"cw_radio_personal","mainTitle":"个性电台","subTitle":"按口味推荐","picUrl":"","type":104,"isSongFolder":true}
  ],
  "children": {
    "cw_playlists|5": [ /* 我的收藏、最近播放、用户歌单 */ ],
    "cw_recommend|3": [ /* 推荐歌单 */ ],
    "cw_ranks|2": [ /* 排行榜 */ ]
  },
  "songs": {
    "cw_love|201": [ /* CarSong */ ],
    "cw_rank_tx_26|102": [ /* CarSong */ ]
  },
  "lazy": ["cw_rpl_xxx|103", "cw_rank_tx_26|102"]
}
```

`CarFolder`：`id`、`mainTitle`、`subTitle`、`picUrl`、`type`、`isSongFolder`。  
`CarSong`：`id` 与 `mid` 都放同一个引用字符串，另有 `title`、`duration`（毫秒）、`singer.title`、`album.title`、`album.coverUri` 等。

歌曲引用格式：

```text
cw1|<source>|<encodeURIComponent(music.id)>
```

例如 `cw1|tx|123456`。车机原样回传 `id`/`mid`，JS 用 `parseRef` 还原 source + id，不需要数字 id 表。

### 5.5 FolderType 与固定 ID

| 常量 | 值 | 含义 |
| --- | --- | --- |
| `FOLDER_LOCAL` | 100 | 本地歌曲 |
| `FOLDER_MY_LIST` | 5 | 我的歌单 |
| `FOLDER_RANK` | 2 | 排行榜 |
| `FOLDER_RECOMMEND` | 3 | 推荐歌单 |
| `SONGS_PLAYLIST` | 105 | 普通歌单歌曲 |
| `SONGS_RANK` | 102 | 榜单歌曲 |
| `SONGS_RECOMMEND` | 103 | 推荐歌单歌曲 |
| `SONGS_RADIO` | 107 | 电台歌曲 |
| `SONGS_PERSONAL_RADIO` | 104 | 个性电台 |
| `SONGS_LIKED` | 201 | 我的收藏 |

根 ID：`cw_local`、`cw_playlists`、`cw_recommend`、`cw_ranks`。  
固定 ID：`cw_local_all`、`cw_love`、`cw_recent`、`cw_radio_fm`、`cw_radio_personal`、`cw_radio_hot`、`cw_radio_kg`。

原生解析不要求车机回传完全相同的 `folderId|folderType`，会按 folderType、容器/子列表、单子节点等方式回退，兼容不同车机固件。

### 5.6 事件

原生 → JS（DeviceEventEmitter，payload 是 JSON 字符串）：

- `CarWithCommand`：`{cmd,args}`
- `CarWithNeedFolder`：`{folderId,folderType,kind}`
- `CarWithDeepLink`：`{url}`
- `CarWithNightMode`：`{mode}`
- `CarWithDisconnected`
- `CarWithReconnect`（v26.12.01l 新增，用于重连后修复播放器）

JS → 车机（QQ 事件监听器）：

- `API_EVENT_PLAY_LIST_CHANGED`
- `API_EVENT_PLAY_SONG_CHANGED`
- `API_EVENT_PLAY_MODE_CHANGED`
- `API_EVENT_SONG_FAVORITE_STATE_CHANGED`
- `API_EVENT_LOGIN_STATE_CHANGED`

### 5.7 冷启动/无头播放时序

1. 车机绑定 `QQApiService`，`onCreate` 初始化 Bridge、显示监听、保活，并调用 `onCarConnected()`。
2. 浏览请求如果在快照里找不到：`executeAsync` 的回调被挂起（最多 25 秒），触发 `wakeForBrowsing()`，启动 `CarWithHeadlessService`（前台服务，避免 Android 8+ 后台启动限制）。
3. `CarWithHeadlessService` 启动 RN，执行 `CarWithHeadlessBoot`；JS 核心 init 后调用 `initCarWith`。
4. `initCarWith`：读取 refs → 订阅事件 → `activateJs()`（原子标记 ready 并取回排队命令）→ 处理待处理命令 → 写播放模式 → 构建快照 → 处理挂起文件夹请求 → 发布播放状态/登录状态。
5. 播放命令到达时如果 JS 不在：命令写入 `pending_commands.json`，同时 `wakeForPlayback()`（8 秒节流）启动无头运行时；如待播放/60 秒内播放过，`CarWithHeadlessService` 会预热 RNTP `MusicService`。
6. 命令处理完成后，原生回复挂起的浏览回调；播放由 JS `ensurePlayerReady()` + `play()` 完成。
7. 普通“打开 App”类 Intent 才会在 1 秒等待、确认没有播放命令后打开 `MainActivity`；浏览和播放默认都不弹 UI。

超时/重试：

- 无头启动 watchdog：18 秒无 ready 则重试，最多 2 次；仍失败且有播放命令才打开 UI。
- 播放命令的 UI fallback：30 秒。
- 浏览挂起回复：25 秒。
- 播放/浏览唤醒节流：8 秒 / 10 秒；车机重连节流 3 秒。

---

### 5.8 Kuwo 投影版（`-Pkuwo=true`）

Kuwo 版不使用 QQ 私有 Binder，也不构建五栏快照。它把 applicationId 设为 `cn.kuwo.player`，CarWith 按普通“我的应用/应用投射”打开 App 自己的 Activity；车机端由 CarWith 自动旋转为横屏，App 自身保持项目原生的屏幕方向（`MainActivity` 没有 `screenOrientation` 属性，也不使用 `sensorLandscape`）。

链路：

1. CarWith 启动 `cn.kuwo.player` 的 launcher（`com.lxwalnut.music.mobile.MainActivity`）。真实酷我手机版的入口类是 `cn.kuwo.player.activities.EntryActivity`，语音助手/车机可能按组件名显式启动它，因此 Manifest 用同名 activity-alias 指向不可见的 `CarWithEntryActivity`：带点歌参数时无头起播，普通启动则延迟 1 秒、确认没有播放命令后再打开 UI；`cn.kuwo.player.activities.MainActivity` 也有同名 alias 指向 UI。
2. 语音/搜索入口分四层，全部先写 `carwith.log`：
   - 显式 Activity Intent：`MainActivity`、`CarWithEntryActivity`、`EntryActivity` alias 都调用 `CarWithVoice.extractKeyword()`。解析顺序：强 key（`query`、`keyword`、`search_key`、`searchKey`、`searchWord`、`words`、`key`、`songName` 等）→ 扫描 extras 中名字含 keyword/query/search/song/word 的字段 → data URI 的 query/fragment 参数与 `/search/` 路径 → `MediaStore.EXTRA_MEDIA_TITLE` + `EXTRA_MEDIA_ARTIST`（拼成“歌名 歌手”）。
   - 广播：`HAP_BIND`/`cn.kuwo.mod.car.HAP_BIND`（`HapBindReceiver`）、`cn.kuwo.player.imcs.action.MUSIC_CONTROL`、`com.android.music.musicservicecommand*`、`android.media.action.MEDIA_PLAY_FROM_SEARCH`、`android.intent.action.MEDIA_SEARCH`。
   - 深链：`kuwo` / `kwmusic` / `com.kuwo.kwmusic.kwmusicForKwsing` scheme。
   - MediaSession `playFromSearch`（RNTP `ButtonEvents` → `remote-play-search`）。
   解析出的 keyword 统一走 `dispatchCommand("playKeyword")`，复用 5.7 的待处理命令队列和无头启动，后台起播。
3. `HapBindReceiver` 绑定广播：初始化 Bridge、显示监听、保活；带 keyword/command 时同样分发。
4. 标准播放控制仍走 MediaSession / 媒体键（RNTP）；歌词仍通过 `ucar.media.metadata.LYRICS_*` 发布；保活和 3 分钟空闲退出逻辑与 QQ 版完全共用。
5. JS `initCarWith` 在 `isCarWithKuwo()` 为 true 时跳过 `buildSnapshot()`、`processPendingFolderRequests()`、`prefetchCovers()`，只保留 refs、待处理命令、播放模式、播放状态/队列/当前歌曲、收藏、登录态和歌词；不会生成快照目录。
6. 冷启动预热（v26.12.05a）：小爱先以 `ACTION_MAIN` 拉起 App，再向当前 MediaSession 发 `playFromSearch`。RNTP 播放器此前只在播放路径上懒初始化，冷启动时没有会话可驱动，小爱转圈超时后只能显示不可播放的列表。现在 `initCarWith` 在 Kuwo 模式启动时就调用 `ensurePlayerReady()`，所有无 keyword 的 `ACTION_MAIN`（`MainActivity`/`CarWithEntryActivity`）也派发 `warmPlayer`；播放器与 MediaSession 在 1-2 秒内就绪并 `setActive(true)`。
7. 会话可见性与搜索通道（v26.12.06a）：仅 `setActive(true)` 还不够——RNTP 在没有播放过歌曲时不会设置 PlaybackState，MIUI 媒体面板/小爱会把这种会话当成不可选目标，搜索请求根本不会到达。本版在 `updateOptions` 拿到真实 action mask 后发布 `STATE_PAUSED` + 占位元数据 + MediaStyle 通知，并暴露 session token；同时新增 `CarWithMediaBrowserService`，提供标准 `onSearch` 通道，收到 query 后直接 `dispatchCommand("playKeyword")`。
8. 酷我私有音乐盒（v26.12.06b）：全局日志证明小爱点酷我歌曲时**不使用** MediaSession/MediaBrowser。`VA_KwMusicPlayerV2` 只做一件事：以 `cn.kuwo.kwmusicauto.action.STARTAPP` 启动/绑定 `cn.kuwo.player/cn.kuwo.service.remote.ProviderService`，然后通过酷我车机 SDK（`cn.kuwo.player.sdk.IAutoSdkAidlInterface`）搜索并播放。官方酷我只在特定合作条件下动态启用该 Service；普通安装或 06a 伪装包里它不存在，所以系统直接返回 `not found`，插件记录 `绑定音乐盒后台服务失败`，`AutoPlayOperation` 等 12–17 秒后超时并标记 `STATE_SUCCESS`。06b 在 App 主进程实现同名 Service，同时接受 Binder 与 service intent 两条路径，详见 7.10。

Manifest 差异（同一份源码，由占位符切换）：

- `carwithKuwoEnabled=true`：启用 `cn.kuwo.player.activities.MainActivity`、`cn.kuwo.player.activities.EntryActivity` 两个 alias，`cn.kuwo.mod.car.HapBindReceiver`，以及 `cn.kuwo.service.remote.ProviderService`（`exported=true`，无独立进程）。
- `carwithQQEnabled=false`：`QQApiService` 和三个 QQ alias 全部 `android:enabled="false"`，CarWith 不会误把它当 QQ 协议客户端。
- 屏幕方向不改：`MainActivity` 没有 `android:screenOrientation`，与原项目一致。
- `CarWithEntryActivity` 仍导出，接受 `kuwo` / `kwmusic` / `com.kuwo.kwmusic.kwmusicForKwsing` scheme 和 `android.intent.action.SEARCH`，作为语音/深链兜底。

## 6. QQ 五栏版车机内容适配

> 本节只适用于 QQ 五栏版。Kuwo 投影版直接显示 App 自己的界面（车机端由 CarWith 旋转为横屏），不构建这些车机栏目。

### 6.1 首页四栏

快照根目录固定为：

1. **本地歌曲**：读取已持久化的本地扫描结果，不主动申请权限；首屏只显示“本地音乐”子项，歌曲列表扁平化。
2. **我的歌单**：我的收藏、最近播放、用户自建歌单。
3. **推荐歌单**：QQ 歌单广场 + 旅行/背景音乐/DJ 分类，车载关键词优先，过滤外语。
4. **排行榜**：QQ/酷狗/网易榜单，过滤外语榜。

电台由车机自己追加，原生回答 `radio` 列表：个性电台、热歌电台（QQ 登录时）、酷狗电台、私人 FM（网易登录时）。

### 6.2 推荐歌单规则

- 数据源：`musicSdk.tx.songList.getList`，广场 `sortId=5`，分类 tag `36/107/3357`（旅行/背景音乐/DJ神曲）。
- 优先展示名称命中车载关键词的歌单：`车载、开车、驾车、驾驶、自驾、通勤、兜风、夜驾、高速、公路、路上、骑行、摩旅、飙车、飞驰、油门、引擎、马力、车厢、困意、长途、出行、旅途`。
- 排序：车载类最多 8 个 → 旅行 3 → 背景音乐 3 → DJ 2 → 普通广场补足；总数 18。
- 过滤外语：名称含 `欧美/韩国/韩语/日本/日语/日系/日韩/美国/英国/法国/德国/德语/俄语/越南/泰语/外语/英文/英语/Billboard/Oricon/Melon/JOOX/Beatport/KPOP/JPOP/ACG/动漫`，含韩文/日文假名，或纯英文名比例过高，全部排除。
- 车载类副标题固定“车载推荐”，其余“QQ 歌单”。
- 缓存键 `carwith.recommendPlaylists.v2`，TTL 6 小时；缓存内容也会再次做外语过滤。

### 6.3 排行榜规则

- 来源：QQ/酷狗/网易各自 `leaderboard.list`，每源最多取 12 个。
- 过滤：`欧美、韩国、韩语、日本、日语、日系、日韩、美国、英国、法国、德国、俄语、越南、泰语、外语、英文、英语、Billboard、Oricon、Melon、JOOX、Beatport、KPOP/JPOP、ACG、动漫、UK榜`。
- 榜单歌曲按需加载（lazy），点开才请求，避免首页一次性拉取过多。

### 6.4 封面与本地歌曲

- 车机用自己进程的图片加载器，不接受 `http://` 明文和字符串 `"null"`；`normalizeCarCoverUrl` 会把 `//` 补成 `https://`，`http://` 升级为 `https://`。
- 本地歌曲封面由 JS 批量查找并缓存（`carwith.localCovers.v1`，7 天成功/6 小时失败），首屏先发可用封面，构建后再回填。
- 本地歌曲 ID 使用 `cw1|local|<path>` 引用；播放时按路径解析回本地文件。

### 6.5 收藏与播放模式

- 收藏缓存 `favorites.json` 由 JS 全量刷新，原生在增删时先乐观更新，避免车机心形图标回跳。
- 车机卡片播放模式顺序：`0 随机 / 1 单曲 / 2 列表`。
- QQ AIDL 播放模式顺序：`0 列表 / 1 单曲 / 2 随机`。
- 两套顺序在 `QQApiBinder` 与 `service.ts` 中分别转换，不要混用。

### 6.6 歌词

- 设置项：`player.isShowCarWithLyric`，默认开启；设置版本 2.16 时对老用户强制打开一次。
- 复用蓝牙歌词的逐行事件源 `showRemoteLyric`；开启后：
  - 逐行歌词写到 MediaSession metadata `ucar.media.metadata.LYRICS_LINE`
  - 整首 LRC 写到 `ucar.media.metadata.LYRICS_WHOLE`
  - 标题/歌手仍使用真实歌曲信息，不再把歌词拼进标题
- 切歌时清空旧歌词；关闭开关时同时清空两个 key。
- 车机端歌词页由 CarWith 自己解析 `LYRICS_WHOLE`，只认标准 `[mm:ss.SSS]文本`；因此发出的字符串必须先归一（06a `canonicalizeCarWithLyric`、06j 逐字压平 + 负数戳钳制），见 7.17。
- 06k 起，逐字镜像行与普通定时行同文本时只发普通行（`MIRROR_WINDOW_MS = 5000` 内），读不懂的负数戳只留正文、不再钳到 `[00:00.000]`，见 7.18。

### 6.7 车机卡片按钮

- MediaSession metadata：
  - `ucar.media.metadata.PLAY_MODE`：long，0/1/2
  - `ucar.media.metadata.COLLECT_STATE`：字符串 `"1"`/`"0"`
- 自定义动作：
  - `ucar.media.action.PLAY_MODE`：读取当前值，循环到下一个模式
  - `ucar.media.action.COLLECT`：切换当前歌曲收藏
- 没有这两个 metadata key 时，CarWith 会把卡片上的模式/收藏按钮置灰。

---

## 7. 保活、3 分钟退出与 v26.12.01l / v26.12.01m / v26.12.01n / v26.12.03a / v26.12.04a / v26.12.05a / v26.12.06a / v26.12.06b / v26.12.06c / v26.12.06e / v26.12.06f / v26.12.06g / v26.12.06h / v26.12.06i / v26.12.06j / v26.12.06k / v26.12.06l 修复

### 7.1 保活与退出条件

`KeepAliveService`：

- 通知渠道 `carwith_keepalive`，ID `0xCA7`，前台类型 `specialUse`（Android 14+）。
- 每 60 秒检查一次；以下任一成立就刷新活动时间：
  - CarWith 虚拟显示存在（`CarWithDisplayMonitor.isCarDisplayPresent()`）
  - App 在前台
  - 正在播放（`PlaybackStatus.playing`）
  - 无头启动中（`CarWithBridge.isHeadlessBooting()`）
- 连续 3 分钟不满足以上条件：`stopForeground(true)` + `stopSelf()`，进程降为普通缓存进程。
- 车机再次绑定 `QQApiService` 时重新启动保活，快照仍在磁盘，因此浏览可冷启动恢复。

`MusicService`（RNTP fork）也有独立的 3 分钟空闲逻辑：无播放/无活动 3 分钟后 `stopForeground(true)` + `stopSelf()`。

### 7.2 旧版故障链

3 分钟空闲退出后可能出现：

1. `MusicService` 被销毁，但 React JS 运行时仍作为缓存进程存活。
2. JS 中 `global.lx.playerStatus.isInitialized` 仍为 `true`。
3. 车机点歌只调用 `play()`，旧代码不会重新 `setupPlayer`；`MusicModule` 里还握着已死服务的 `Binder`，Promise 可能永远不返回。
4. 车机重连时 `wakeForBrowsing()` 看到 `jsReady=true` 直接返回，没有强制刷新运行时。
5. 如果之前 `setupPlayer` 失败，`isIniting` 可能停留在 `true`，之后永远无法重新初始化。

表现就是：必须把手机 App 打开到前台、点一首歌，触发一次完整初始化后才恢复。

### 7.3 v26.12.01l 的修复链

| 修复 | 位置 | 说明 |
| --- | --- | --- |
| 服务存活标志 | `PlaybackStatus.serviceAlive` | `MusicService.onCreate=true`，`onDestroy=false` |
| 原生健康探针 | `MusicModule.isPlayerReady` | 检查 binder、`serviceAlive`、`MusicManager.getPlayback()` |
| 失效 Binder 丢弃 | `MusicModule.waitForConnection` | `serviceAlive=false` 时解绑旧连接、清空 binder、重新 bind |
| 初始化失败复位 | `src/plugins/player/index.ts` | `try/catch` 中复位 `isIniting`，不因一次失败永久卡死 |
| 统一恢复入口 | `ensurePlayerReady` | 先 `isInitialized && nativePlayerReady()`；否则清空 JS 队列镜像并重新 `playerInitial`；并发共用同一 Promise，失败 700ms 后重试一次 |
| 播放路径接入 | 车机 `playMusic/resume/toggle`、RemotePlay、深链 resume、5 秒兜底 | 全部先 `ensurePlayerReady()` 再播放 |
| 重连强制唤醒 | `QQApiService.onCreate → CarWithBridge.onCarConnected()` | 每次车机绑定都启动保活，3 秒节流后强制一次 headless boot；JS 活着时发 `CarWithReconnect` |
| 播放服务预热 | `CarWithHeadlessService.warmPlayer()` | 有待播放命令或 60 秒内播放过时，在 FGS 存在期间用 `CONNECT_INTENT` 启动 `MusicService`，避免后台提升被拒 |
| 静默启动兜底 | `safeHandleCommand` | 点歌 5 秒后仍未播放、无错误、无 URL 请求，则再次 `ensurePlayerReady` + `play` |

关键时序：

```text
3 分钟空闲退出
  -> 车机重新绑定 QQApiService
  -> onCarConnected(): KeepAlive.start + force headless boot (+ warm player if pending)
  -> CarWithHeadlessBoot 运行核心 init / resumeCarWith
  -> 若有 pending play: 激活 JS、消费命令、ensurePlayerReady
  -> isPlayerReady=false（serviceAlive=false 或 playback=null）
  -> playerInitial 重新 setupPlayer（新 Binder）
  -> play()
```

这条链不影响原来的 3 分钟退出：退出仍由 `KeepAliveService` 和 `MusicService` 的计时器执行；修复只是在“下一次车机连接/播放”时把已经死掉的原生播放器重新建立起来。

### 7.4 v26.12.01m：手机端点歌 → 通知栏暂停 → 空闲退出后的同类故障

现象（与 7.2 不同，不经过车机）：

1. 纯手机端小爱点歌正常，通知栏出现 LX-X Music 播放卡片。
2. 在通知栏手动暂停，退到后台。
3. 等 3 分钟空闲退出（保活通知消失）。
4. 之后全部失效：手机端小爱再点歌、连接车机后小爱点歌、播放/暂停、手动点歌、媒体键都无反应；必须手动打开 App 点一首歌才恢复。

故障链：

1. 暂停后 `MusicService` 的 3 分钟计时器执行 `stopForeground(true)` + `stopSelf()`；进程随后被系统回收时走 `onTaskRemoved`，`MusicService.destroy()` 把 `handler`、`manager` 置空，但绑定关系还在，`MusicBinder` 仍然连得上。
2. JS 运行时作为缓存进程存活，`global.lx.playerStatus.isInitialized` 仍为 `true`。
3. 下一次播放（手机小爱走 MediaSession/显式组件 → `RemotePlaySearch`，或车机命令）调用 `ensurePlayerReady()`；`nativePlayerReady()` 走 `MusicBinder.isPlaybackReady()`，旧实现只检查 `manager.getPlayback() != null`，而 `MusicManager.destroy()` 并不清空 playback，于是误判“播放器可用”，不重新初始化，直接 `play()`。
4. `play()` → `waitForConnection` 用 `bindService(intent, this, 0)`（没有 `BIND_AUTO_CREATE`）。进程在后台时 `startForegroundService` 又被系统拒绝，绑定永不回调，Promise 永不 settle。
5. 即使走到重建入口，`binder.post(r)` 在已销毁服务的 Binder 上抛 NPE（Handler 为 null），异常被吞掉，Promise 同样永不返回。
6. `isIniting` / `ensurePlayerPromise` 永久挂起，之后所有播放路径都静默失败，只有“打开 App 手动点歌”这种会重建完整运行时的操作才能恢复。

修复链：

| 修复 | 位置 | 说明 |
| --- | --- | --- |
| 绑定带创建 | `MusicModule.bindServiceWithWatchdog()` | `bindService(..., BIND_AUTO_CREATE)`，服务被回收后能重新创建，不再依赖被系统拒绝的后台 `startForegroundService` |
| 连接看门狗 | `MusicModule` | 绑定后 4 秒未连上就解绑重试，最多 6 次；`onServiceConnected/onServiceDisconnected` 用 generation 号丢弃过期回调 |
| 失效 Binder 丢弃 | `MusicModule.waitForConnection` | `binder.post` 抛异常时清空 Binder、解绑并重绑，不再静默吞掉 |
| 就绪判定加严 | `MusicBinder.isPlaybackReady()` | 要求 `service.handler != null && manager != null && playback != null`，空壳服务不再被误判为可用 |
| setup 超时 | `src/plugins/player/index.ts` | `setupPlayer` 15 秒超时并 reject，`isIniting` 复位，不会永久停在初始化中 |
| 初始化放弃重试 | `src/core/player/player.ts` | `ensurePlayerReady` 记录开始时间，20 秒未完成则丢弃旧 Promise、复位 JS 初始化状态并重新 setup |
| 恢复路径全覆盖 | `player.ts` / `service.ts` | `play()` 恢复、RemoteNext/RemotePrevious、车机播放命令、5 秒静默重试都先 `ensurePlayerReady`；静默重试用 `force: true` |
| 冷媒体键兜底 | `MusicService` + `CarWithMediaButtonReceiver` | 服务因媒体键被冷启动、`manager == null` 时把 `KeyEvent` 通过 `MEDIA_BUTTON_COLD` 广播转给 App，走 CarWith 命令队列 + 无头启动 |
| 陈旧 jsReady | `CarWithBridge.startHeadlessBoot` | `jsReady=true` 但没有 ReactContext 时判定为陈旧，强制重启无头运行时 |
| 入口 onNewIntent | `CarWithEntryActivity` | 复用已存在实例时重新处理 Intent，第二次语音/深链不会被丢弃 |

关键时序（手机端，无车机）：

```text
通知栏暂停 -> 3 分钟 -> MusicService stopSelf，进程可能被回收
  -> 手机小爱点歌 -> QQMusic 显式组件/别名 -> CarWithEntryActivity / VoiceCommandReceiver
  -> 无头启动 -> 消费 pending play -> ensurePlayerReady
  -> isPlayerReady=false（handler=null 或 serviceAlive=false）
  -> setupPlayer -> bindService(BIND_AUTO_CREATE) -> 服务重建
  -> 连接看门狗保证 4 秒内重试，不再永久挂起
  -> play()
```

这条修复不改变 3 分钟退出本身，也不影响 7.3 的车机重连修复；两套恢复入口共用同一个 `ensurePlayerReady`。

---

### 7.5 v26.12.01n：无功能改动，收敛回 QQ 单伪装基线

本版不修改任何运行逻辑，仓库改动与 v26.12.01m 完全一致（`git diff ce73f5f` 为 42 个文件，6233 insertions / 62 deletions），只重新构建与复核。目的：把工程收敛回单一 QQ 音乐伪装（`com.tencent.qqmusic`）的已验证状态，后续只在此基线上迭代。

---

### 7.6 v26.12.03a：Kuwo 投影版

投影版与 QQ 版共用 `KeepAliveService`、`CarWithHeadlessService` 和 3 分钟空闲判定。区别是：无头启动不再构建五栏快照，只消费命令、发布播放状态/歌词，因此 `carwith.log` 中出现 `init ready (kuwo projection)` 是正常标志，不应再等待 `snapshot root=`。

投影版额外保留 Kuwo 手机版的 `HAP_BIND` 与 `MUSIC_CONTROL` 广播入口；它们只负责唤醒进程/保活/分发命令，不实现任何酷我私有投屏协议。语音点歌、播放/暂停、媒体键、3 分钟退出后恢复的验证方法与 7.1-7.5 相同。

### 7.7 v26.12.04a：取消强制横屏 + 小爱语音入口补全

- **方向**：撤销 v26.12.03a 的 `carwithOrientation=sensorLandscape` 占位符和 `android:screenOrientation` 属性，恢复原项目原生状态；CarWith 自己会旋转画面，不再由 App 强制。
- **语音**：03a 的日志显示小爱点歌时 App 没有收到任何 voice/intent/broadcast 事件。04a 补全入口：新增真实酷我入口类 `cn.kuwo.player.activities.EntryActivity` 的 activity-alias（指向无头 `CarWithEntryActivity`）；`CarWithEntryActivity` 接受 `android.intent.action.SEARCH`；`VoiceCommandReceiver` 接受 `MEDIA_PLAY_FROM_SEARCH`/`MEDIA_SEARCH`；`CarWithVoice` 重写为强/弱 key + extras 扫描 + data URI 解析，所有 Intent/广播都写日志（`voice`/`intent`/`broadcast` 事件），便于定位小爱到底发了什么。
- **诊断**：复测时看 `carwith.log` 是否出现 `voice activity intent`、`voice activity search`、`intent action=`、`broadcast action=`；如果仍然一条都没有，说明 MIUI 小爱根本没有把请求发给 `cn.kuwo.player`（需在手机小爱设置里把音乐默认源设为酷我，或车机语音走的是 CarWith 自己的媒体搜索）。

### 7.8 v26.12.05a：启动预热 MediaSession（小爱点歌转圈不播放修复）

- **日志证据**：05a 的复测日志（12-05 07:17）只有 `voice activity intent action=android.intent.action.MAIN comp=cn.kuwo.player/com.lxwalnut.music.mobile.MainActivity`、`js ready pending=0`、`init ready (kuwo projection)`，没有任何 keyword、broadcast 或 `playFromSearch`。即小爱只做了普通启动，然后等待“当前可控制的 MediaSession”；而 RNTP 播放器只在播放路径上懒初始化，冷启动时根本没有会话可以驱动。
- **修复**：`initCarWith` 在 Kuwo 投影模式下启动即 `ensurePlayerReady()`（JS 日志 `player session warm ready`）；`CarWithVoice` 与 `CarWithEntryActivity` 对无 keyword 的 `ACTION_MAIN` 派发 `warmPlayer` 命令（日志 `voice warm session for launch` / `command warmPlayer` / `player session warm`）。RNTP `MetadataManager.updateOptions` 对未激活的 session 调用 `setActive(true)`，保证小爱的 `playFromSearch` 有对象可发。
- **复测标志**：小爱点歌后 `carwith.log` 依次出现 `voice warm session for launch`、`command warmPlayer`、`player session warm ready`，随后出现 `media playFromSearch query="..."`；之后应直接播放。

### 7.9 v26.12.06a：PlaybackState + MediaStyle 通知 + MediaBrowserService（小爱搜索通道）

- **日志证据**：05a 复测日志（12-05 07:42 与 07:57 两次）显示 `voice activity intent action=android.intent.action.MAIN` → `voice warm session for launch` → `command warmPlayer` → `js warmPlayer {}` → `player session warm` → `player session warm ready` → `init ready (kuwo projection)`，之后只有收藏状态，没有 `media playFromSearch`、`playFromId` 或任何搜索广播。说明会话已经激活，但 MIUI 小爱/媒体面板仍不把它当作可搜索的媒体应用。
- **根因**：RNTP 只在真正播放后调用 `setPlaybackState()`；冷启动预热阶段 session 的 PlaybackState 是 null。MIUI 的媒体搜索候选（以及 `MediaBrowser` 枚举）只看有 PlaybackState 的活跃会话，因此 05a 的 `setActive(true)` 不够。
- **修复（RNTP）**：`MetadataManager.updateOptions` 在拿到 JS 传来的真实 action mask 后，若还没有播放过，就发布 `STATE_PAUSED` + action mask，补一张占位元数据（标题 LX-X Music、副标题 小爱语音点歌）并更新 MediaStyle 通知；首次真实播放后 `playbackStateFromPlayback=true`，后续完全交给播放器。`getSessionTokenStatic()` 暴露 session token。
- **修复（App）**：新增 `CarWithMediaBrowserService`（`androidx.media.MediaBrowserServiceCompat`）：`onGetRoot` 在会话尚未创建时派发 `warmPlayer`，`onSearch(query)` 记录 `mediaBrowser onSearch query=...` 并派发 `playKeyword`；Manifest 注册 `android.media.browse.MediaBrowserService` filter。新增 `CarWithLogReceiver` 与 `carwith.LOG` 广播，把 RNTP 原生 `warm state=PAUSED actions=0x...`、`playback state=...` 写进 `carwith.log`，便于区分“搜索没到达”与“到达但播放失败”。
- **复测标志**：`player session warm ready` 之后应出现 `session warm state=PAUSED actions=0x...`；对小爱点歌时应出现 `mediaBrowser onSearch query="..."`（或 `media playFromSearch query="..."`），随后 `media play`、`voice session search "..."` 并开始播放。
- **后续结论（06b）**：上述判断被 06b 的全局日志证实——小爱确实选择合作方私有 SDK（酷我音乐盒 ProviderService），而不是标准媒体搜索；该路径已在 06b 补齐，见 7.10。

### 7.10 v26.12.06b：酷我私有音乐盒 ProviderService（小爱点歌的真正通道）

- **决定性日志**：2026-12-05 10:06–10:07 的全局 logcat（`logcat_2026-12-05_10-07-49.txt`）三次出现完全相同的失败链：

```text
I/VA_KwMusicPlayerV2: resetBind enter
W/ActivityManager: Unable to start service Intent { act=cn.kuwo.kwmusicauto.action.STARTAPP cmp=cn.kuwo.player/cn.kuwo.service.remote.ProviderService } U=0: not found
E/KWCommonAPI: 绑定音乐盒后台服务失败
I/VA_AutoPlayOperation: onCreateOp dialogId:...
...
AutoPlayOperation call success() operation time out
AutoPlayOperation notifyObserversFinish STATE_SUCCESS
```

  同一份日志里没有任何 `media playFromSearch` / `MediaBrowser` 搜索行。结论：小爱点酷我歌曲时根本不走 MediaSession/MediaBrowser，06a 发布的 PlaybackState、MediaStyle 通知和 `CarWithMediaBrowserService` 都不会被使用；它绑定的是酷我手机版的私有“音乐盒”服务。

- **为什么以前“不存在”**：官方酷我 `cn.kuwo.player` 12.2.2.4 的 Manifest 中，`cn.kuwo.service.remote.ProviderService` 声明为 `android:enabled="false"`、`exported="true"`、`process=":providerService"`，由 App 在满足酷我自己的合作/隐私条件后动态启用。普通安装（或我们的伪装包）里它默认不可用，系统解析组件失败，小爱插件只能等超时。

- **官方协议（从 `cn.kuwo.player` 12.2.2.4 `classes9.dex` 反编译）**：

  - Binder descriptor：`cn.kuwo.player.sdk.IAutoSdkAidlInterface`；返回的 Binder 是 `cn.kuwo.player.sdk.a extends cn.kuwo.player.sdk.d.a`。
  - 回调 descriptor：`cn.kuwo.player.sdk.IAutoAidlCallback`（方法 `y3(Bundle)`，transaction 1）。
  - 事件监听 descriptor：`cn.kuwo.player.sdk.IAutoAidlEventListener`（方法 `onEvent(String, Bundle)`，transaction 1）。

| transaction | 方法 | 含义 |
| --- | --- | --- |
| 1 | `int getPlayState()` | 播放状态（`PlayProxy.Status` 序号） |
| 2 | `int e2(Music)` | 是否已收藏 |
| 3 | `void i3(Music)` | 收藏/取消收藏 |
| 4 | `String Z0()` | 当前播放列表 JSON（无列表返回 null） |
| 5 | `Music X()` | 当前歌曲（Parcelable，可为 null） |
| 6 | `int n()` | 播放模式（酷我原始值） |
| 7 | `int q2()` | 当前歌曲时长 |
| 8 | `int X2()` | 仅 WiFi 试听开关 |
| 9 | `int O1()` | UI/合作状态位 |
| 10 | `void f1(List<String>, IAutoAidlEventListener)` | 注销事件 |
| 11 | `void F1(List<String>, IAutoAidlEventListener)` | 注册事件 |
| 12 | `Bundle k3(String action, Bundle)` | 同步执行 action |
| 13 | `void v3(String action, Bundle, IAutoAidlCallback)` | 异步执行 action，结果回调 |

  - Bundle action：`ACTION_INIT`、`ACTION_SEARCH`（`searchType` 0=综合，`searchKeyword`）、`ACTION_PLAY_BY_LIST_TYPE`（`listType` 5=搜索结果，`position`）、`ACTION_FETCH_SONG_LIST`（`listType` 0 当前/1 收藏/2 下载/3 每日/4 最近）、`ACTION_PLAY`、`ACTION_PAUSE`、`ACTION_SKIP_TO_NEXT`、`ACTION_SKIP_TO_PREVIOUS`、`ACTION_SET_PLAY_MODE`（0/1/2）、`ACTION_GET_PLAY_MODE`、`ACTION_GET_PLAY_STATUS`、`ACTION_GET_CURRENT_MUSIC`、`ACTION_GET_CURRENT_PROGRESS`、`ACTION_GET_WHOLE_LYRIC`、`ACTION_FAVORITE_STATUS`、`ACTION_FAVORITE_MUSIC`。
  - 响应 `code`：200 成功、101 无数据、102 未登录、103 歌词失败、104 未知 action、105 异常、106 参数错误、107 隐私未同意。搜索响应：`total`、`hasMore`、`data`（`{"musicList":[{rid,name,singer,album,artistid,duration,image,vip}]}`）。
  - `playStatus` 序号：0 INIT、1 PLAYING、2 BUFFERING、3 PAUSE、4 STOP。事件名：`EVENT_PLAY_MUSIC_CHANGED`、`EVENT_PLAY_STATUS_CHANGED`、`EVENT_PLAY_MODE_CHANGED`、`EVENT_FETCH_LYRIC`、`EVENT_FAVORITE_MUSIC`。
  - Service Intent 另有一整套 `cn.kuwo.kwmusicauto.action.*`：`STARTAPP`（`auto_play`/`open_player`/`open_page_type`）、`SEARCH_MUSIC`（`name`/`singer`/`album`/`source`）、`PLAY_MUSIC`/`PREFETCH_MUSIC`（`rid`/`name`/`singer`/`album`/`artistid`）、`PLAY_INSERT_MUSIC`/`PLAY_ALL_MUSIC`（`music_all_list_key`/`music_index_key`）、`PLAY_COMMON_MUSIC_LIST`、`PLAY_RADIO`、`MEDIA_BUTTON`、`SETTING` 等。小爱可能只走其中一条，也可能两条混用，所以 06b 两条都实现。

- **06b 实现（`cn/kuwo/service/remote/ProviderService.kt`）**：
  - Manifest 以官方同名组件声明：`android:name="cn.kuwo.service.remote.ProviderService"`、`android:enabled="${carwithKuwoEnabled}"`、`android:exported="true"`、`android:stopWithTask="false"`，并带 `STARTAPP`/`SEARCH_MUSIC`/`PLAY_MUSIC`/`PLAY_INSERT_MUSIC`/`PLAY_ALL_MUSIC`/`PLAY_PREFETCH_MUSIC`/`PLAY_COMMON_MUSIC_LIST`/`PLAY_RADIO`/`MEDIA_BUTTON`/`SETTING` 的 intent-filter（priority 1000）。
  - **故意不写 `android:process`**：服务必须跑在 App 主进程，`playKeyword` 才能到达同一个 `CarWithBridge` / JS 运行时；官方用 `:providerService`，但它自己的播放器在那边，我们不是。
  - `onBind` 返回手写 Binder，按上表处理 transaction 1–13；`TX_INTERFACE` 返回 descriptor；12 用 `writeNoException + writeInt(1) + Bundle` 回复，13 无回复并回调 `IAutoAidlCallback`；10/11 注册/注销事件并按 `writeInterfaceToken + writeString(event) + writeInt(1) + Bundle` 推送事件。
  - `ACTION_INIT` / `STARTAPP` 只预热播放器（`warmPlayer`）；`ACTION_SEARCH` 返回一条以关键词为标题的伪搜索结果并记住关键词；`ACTION_PLAY_BY_LIST_TYPE`（listType 5）和 `PLAY_MUSIC`/`SEARCH_MUSIC`/`PLAY_INSERT_MUSIC`/`PLAY_ALL_MUSIC` 都翻译成 `CarWithBridge.dispatchCommand("playKeyword")`（带 singer 时用“歌手 歌名”提高命中率）；`ACTION_PLAY/PAUSE/SKIP`、`GET_PLAY_STATUS/CURRENT_MUSIC/PLAY_MODE` 等分别转发 JS 或直接回答；`markPlaying()` 立即把状态置为 1，并在 900ms 后推送 `EVENT_PLAY_STATUS_CHANGED` + `EVENT_PLAY_MUSIC_CHANGED`，让小爱看到“已播放”。
  - 诊断：每次事务都会写 `carwith.log`：`kwService transact code=... size=... flags=...`、`kwService token=...`、`kwService action=... extras=...`，前 80 次事务还会写最多 1024 字节的 hex payload。这样即使小爱实际调用序列与反编译不完全一致，下一次日志也能直接暴露差异。

- **复测预期日志**（`carwith.log`，成功时应出现其中一组）：

```text
kwService service onCreate
kwService service onBind action=cn.kuwo.kwmusicauto.action.STARTAPP comp=cn.kuwo.player/cn.kuwo.service.remote.ProviderService keys=...
kwService transact code=1598968902 size=... flags=0
kwService token=cn.kuwo.player.sdk.IAutoSdkAidlInterface
kwService transact code=12 size=... flags=0
kwService action=ACTION_INIT extras=
kwService transact code=13 size=... flags=0
kwService async action=ACTION_SEARCH extras=searchType=0,searchKeyword=青花瓷 callback=true
kwService play "青花瓷" singer="" from=aidl-search keyword="青花瓷"
command playKeyword queued (no-js) args={"keyword":"青花瓷"}
```

或 Intent 路径：

```text
kwService service onStartCommand action=cn.kuwo.kwmusicauto.action.PLAY_MUSIC comp=... keys=rid,name,singer,album,artistid
kwService intent PLAY_MUSIC name=青花瓷 singer=周杰伦 rid=4180111
kwService play "青花瓷" singer="周杰伦" from=intent-play keyword="周杰伦 青花瓷"
```

- **复测仍失败时需要的日志**：优先发 `carwith.log`（现在含 `kwService` 行）；如果 `carwith.log` 里连 `service onCreate` 都没有，再抓一份 logcat，过滤 `KWCommonAPI|VA_KwMusicPlayerV2|ProviderService|kwService|CarWith`。`onBind` 有但没有任何 transaction 日志，说明小爱客户端的 AIDL 与酷我 12.2.2.4 不同，hex payload 会用于比对。

### 7.11 v26.12.06c：CarWith 车载语音为什么点不了酷我（逆向结论与双版分工）

06b 交付后实测：**手机端小爱“用酷我播放×××”已经可用**（走 7.10 的 ProviderService），但 **CarWith 车机端小爱不行**——说“用酷我播放青花瓷”时小爱回答“酷我音乐未安装”，或直接回退小米音乐播放。对 CarWith 本体 APK（`CarWith_v4.0.14-20260801(104000014).apk`，55,952,823 字节）完整反编译后，确认这是 **CarWith 客户端硬编码限制，不是本 App 的问题**：

- **证据 1：上报云端的音乐 App 名单没有酷我。** CarWith 内置语音引擎的 `MusicInstalledUtil`（混淆名 `fi.e`）构造 `Application.AvailableApps` 上下文时，只检查四个包名：`com.kugou.android`（酷狗）、`com.netease.cloudmusic`（网易云）、`com.miui.player`（小米音乐）、`com.tencent.qqmusic`（QQ），按安装情况上报为 MUSIC 类应用。`cn.kuwo.player` 永远不会出现在这份名单里，云端因此认为车机场景下酷我不可用：要么 TTS“酷我音乐未安装”，要么下发的 `AudioPlayer.PlayApp` 不带 `app.pkgName`。
- **证据 2：本地播放器映射表也没有酷我。** `ThirdPlayerManagerV2`（`ii.e`）的 HashMap 只注册上述四家播放器实现（`KgMusicPlayerV2`/`WyyMusicPlayerV2`/`MiMusicPlayerV2`/`QqMusicPlayerV2`）。`AutoPlayOperationV2`（`hi.b`）拿到 `pkgName` 后做 `containsKey` 判断，`cn.kuwo.player` 必然失败并回退 `MiMusicPlayerV2`。
- **证据 3：回退路径无法拦截。** `MiMusicPlayerV2`（`ki.b`）的播放 Intent 显式 `setPackage("com.miui.player")`（action `com.miui.player.play_music`，data `miui-music://play_music/music?songIds=...&cp=miui&...`），启动服务更是显式组件 `com.miui.player/.service.MediaPlaybackService`。本 App 无论注册什么 intent-filter 都接不到。
- **证据 4：整个 CarWith APK 没有任何酷我语音协议代码。** 搜不到 `KWCommonAPI`/`kwmusicauto`/Kuwo 播放器实现；唯一的 `KuWoAppMediaController`（`oa.r`）只是媒体浏览适配器，不参与语音。

日志完全吻合：

```text
# logcat_2026-12-05_17-13-10.txt（CarWith 端说“用酷我播放青花瓷”）
17:11:31.250 ThirdPlayerManagerV2 currentPkg [null]        # 云端没指定播放器
... MiMusicPlayer [musicItems] ...                        # 回退小米音乐
... handleServiceIntent action=com.miui.player.play_music,
    uri=miui-music://play_music/music?songIds=[...]&cp=miui&domain=music&miref=com.miui.carlink
... responseplaymusic code=0 playResult=true              # 小米音乐起播

# logcat_2026-12-05_13-11-05.txt（本 App 正在播放时点歌）
ThirdPlayerManagerV2 currentPkg [cn.kuwo.player]          # 活跃 MediaSession 是我们
... MiMusicPlayer [musicItems] ...                        # containsKey 失败，仍回退小米音乐
```

对比：手机小爱（`com.miui.voiceassist`）内置 `VA_KwMusicPlayerV2`，所以 06b 的酷我私有通道在手机端一点就通；而 CarWith 的 QQ 语音绑定的是 `Intent("com.tencent.qqmusic.third.api.QQMusicApiService").setPackage("com.tencent.qqmusic")`——与本项目 QQ 五栏版的 `QQApiService` 完全一致。

**结论：只要包名是 `cn.kuwo.player`，任何 App 侧改动都无法让 CarWith 4.0.14 的车载小爱驱动酷我。** 因此 06c 采用双版分工（代码与 06b 完全相同，只是同时交付两个 flavour）：

| 场景 | 用哪个包 | 话术/操作 |
| --- | --- | --- |
| CarWith 车机端小爱点歌 | QQ 五栏版 `com.tencent.qqmusic` | “用QQ音乐播放青花瓷”（或不带 app 名，默认源设为 QQ） |
| 车机投屏打开 App 自身界面 | Kuwo 投影版 `cn.kuwo.player` | 车机“我的应用”手动点 LX-X Music（酷我版图标） |
| 手机端小爱点歌 | Kuwo 投影版 | “用酷我播放青花瓷”（06b 通道，已验证） |
| 车机五栏浏览/点歌 | QQ 五栏版 | 车机媒体页五栏列表 |

- 两个 APK 包名不同，**可以同时安装**；桌面/车机会出现两个“LX-X Music”图标，属预期。车机手动打开哪个就投影哪个。
- 不要与官方 QQ 音乐或官方酷我音乐同装（各自同包名冲突）。
- 若未来 CarWith 版本在 `MusicInstalledUtil`/`ThirdPlayerManagerV2` 中加入 `cn.kuwo.player`，酷我版的车机语音可直接复用 06b 的 ProviderService，无需再改 App。

### 7.12 v26.12.06e：CarWith 投影横屏没有左侧导航栏（副屏尺寸误读修复）

06c 实测：Kuwo 投影版在 CarWith 上自动横屏后，显示的是**竖屏布局被拉宽**（左上角汉堡菜单 ≡），而不是手机横屏时的横屏布局（左侧固定导航栏 Aside）。手机自身横屏则正常。

**根因：横竖屏判定读的是手机主屏，不是 CarWith 虚拟副屏。**

- 布局切换链：`src/screens/Home/index.tsx` → `useHorizontalMode()` → `src/utils/tools.ts` 的 `isHorizontalMode(width, height)`（`width / height > 1.2` 判横屏），宽高来自 `src/utils/windowSizeTools.ts`。
- `windowSizeTools` 的初值与后续更新全部取自 RN `Dimensions.get('screen')`。而 RN 0.73 的 `DisplayMetricsHolder.initDisplayMetrics()` 用 `getApplicationContext()` + `wm.getDefaultDisplay()`——**永远是默认显示屏（手机屏）**；`ReactRootView` 的全局布局监听刷新尺寸时同样传 application context。
- CarWith 把 Activity 投到虚拟副屏运行：真实窗口是车机横屏尺寸，但 JS 读到的 `Dimensions` 仍是手机竖屏尺寸 → 判定竖屏 → 渲染 Vertical（汉堡菜单 + 抽屉），再被原生窗口拉伸铺满车机宽屏。
- 手机横屏正常是因为旋转的就是默认屏本身，`Dimensions` 会收到 change 事件。

**修复（06e）：投影期间让真实窗口尺寸接管 `windowSizeTools`。**

1. **原生上报**：`MainActivity` 给 decorView 加 `OnLayoutChangeListener`，窗口宽高或所在 display 变化时经 `CarWithBridge.emitActiveWindow` 发 `ActiveWindowChanged` 事件（`width`/`height` px、`scale`（Activity 自身 density）、`displayId`）。`CarWithModule.getActiveWindowInfo` 供 JS 启动时查询当前窗口（覆盖冷启动直接投屏、事件早于 JS 就绪的情况）。
2. **JS 接管**：`windowSizeTools.init()` 订阅 `ActiveWindowChanged`：`displayId != 0`（非默认屏）时用 `width/scale × height/scale` 调 `setWindowSize`，横屏判定随之翻转，全部订阅者（Home/PlayDetail/Setting 等）切到横屏布局；同时忽略手机 `Dimensions` change，`SizeView` 的同名监听也用 `hasExternalWindow()` 跳过，防止手机尺寸把车机尺寸写回去。
3. **自动还原**：窗口回主屏（`displayId == 0` 的布局事件）或收到 `CarWithDisconnected` 时，清除接管状态并按手机 `Dimensions.get('screen')` 还原，手机行为与 06c 完全一致。

不改 Manifest、不强制旋转、不改任何设置项。**修复按 flavour 门控，仅酷我投影版启用**（原生 `BuildConfig.CARWITH_KUWO`、JS `isCarWithKuwo()`）；QQ 五栏版在 06e–06k 保持 v26.12.06c 原样交付，行为与代码路径均不变（v26.12.06l 起 QQ 版只放开歌词压平的门控，见 7.19）。

验证要点：连接 CarWith 打开 Kuwo 投影版 → 应直接出现左侧导航栏横屏布局；断开回手机 → 恢复手机竖屏布局；手机横屏 → 与 06c 相同。`carwith.log`/logcat 中可见 `ActiveWindowChanged` 相关窗口上报（原生侧无独立日志行，可用 `adb shell dumpsys window` 对照窗口尺寸）。

### 7.13 v26.12.06f：CarWith 主题跟随（车机深浅 + 日出日落，仅酷我版）

按《CarWith适配修改说明》移植两个主题跟随功能到酷我投影版（歌词部分本项目已有，未移植；QQ 五栏版保持 06c，不做任何改动）：

- **跟随CarWith亮、暗模式切换主题**（`common.followCarWithTheme`，默认**开启**）：连接 CarWith 时读车机 `Settings.Global.ucar_night_mode`（1=深色，0=浅色，-1=未知）。车机深色 → 暗色主题；车机浅色/未知 → 回到用户选择的主题。不产生任何网络请求。
- **CarWith连接时跟随日出日落切换主题**（`common.followSunTheme`，默认**关闭**）：连接时通过 HTTPS 做 IP 定位，用太阳位置算法算当地日出/日落，日落后切暗、日出后切亮。断开立即停用。

**与说明文档的实现差异（复用本项目已有原生监听，不引入 CarLinkBridge 文件轮询）：**

1. 连接/断开/夜间模式全部事件驱动：`CarWithDisplayMonitor` 原本就监听 carlink/ucar 虚拟显示与 `ucar_night_mode` ContentObserver；06f 补上**连接沿**事件 `CarWithConnected`（携带当前夜间模式，`BuildConfig.CARWITH_KUWO` 编译期门控，QQ 构建不启用）和 `CarWithModule.getCarWithState` 冷启动查询。JS 侧不再需要 2 秒读状态文件。
2. 连接期间保留 2 秒 `BackgroundTimer` 轮询，仅用于日出/日落 crossing 与定位缓存到期检查（原生定时器，后台可用）；断开即停表。

**状态合并与主题解析（或关系）：**

```ts
sunState.enabled = connected && (followCar || followSun)
sunState.night   = connected && ((followCar && carMode == 1) || (followSun && isNightNow(now, loc)))
// getTheme():
isDarkTheme = (isAutoTheme ? 系统深色 : 手动暗色) || (sunState.enabled && sunState.night)
```

- 两个开关都关：不读车机状态、不定位、不联网。
- 只开跟随车机：只看 `carMode`，不定位。
- 车机报深色直接深色；车机浅色/未知时再看日出日落。
- 系统深色/手动暗色不会被跟随功能覆盖成浅色；跟随只在连接时叠加深色。
- 断开：`sunState` 立即清零并重算主题，回到用户在主题列表的选择；断开期间零网络。
- 06e 之前 Kuwo 的 `CarWithNightMode` 会**永久改写** `common.isDarkTheme`；06f 起 Kuwo 改为瞬态跟随（不写用户设置），QQ 路径保持 06c 的旧行为。

**定位策略（`src/utils/sunLocation.ts`，仅连接 + 开启日落跟随才会联网）：**

- 三家免费 IP 定位 HTTPS 并发：`ipinfo.io/json`、`ipwho.is/`、`get.geojs.io/v1/ip/geo.json`。
- 投票：两家经纬度都在 2° 内取平均；否则取离另外两家距离总和最近的一家；只有一家成功就用那家。
- 缓存键 `@lx_sun_location`，预算键 `@lx_sun_budget`（AsyncStorage）。
- 刷新节奏：常规 2 小时；距最近日出/日落 90 分钟内加密到 30 分钟；单轮 8 秒超时（BackgroundTimer，后台可用）；失败 15 分钟退避；常规一天最多 24 轮；`force`（刚连上/刚勾开关）不受轮数与退避限制——车可能已开到别的城市。
- 全部失败：用上次定位缓存；无缓存用默认定位（北京 39.9042, 116.4074）。
- 极圈地区太阳算法算不出升落时按**白天**处理，不会误判为夜间。

**设置页状态行（日落开关下方，连接且定位后显示）：**

```text
IP 北京 · 7:12 日出 · 定位成功
IP 北京 · 17:03 日落 · 上次定位
IP 北京 · 6:40 日出 · 默认定位
IP 北京 · 极圈地区 · 定位成功
```

i18n 占位符 `{place}` `{time}` `{event}` `{source}`，zh-cn / zh-tw 已补齐（本项目只维护简繁两套语言）。

验证要点见 9.3.1 第 10 项。`carwith.log` 关键字：`connect CarWith display up night=`、`theme sun enabled=... night=... car=...`。

### 7.14 v26.12.06g：小爱手机卡片点「LX-X Music >」打开 App（仅酷我版）

**现象**：纯手机端（没连车机）用小爱语音点歌，卡片正常、歌也在播，但手动点卡片上「LX-X Music >」这一行没反应，跳不到 App。
QQ 五栏版这条早就通了：小爱对 QQ 音乐发的是 `qqmusic://qq.com/other/showPlayView`，`CarWithEntryActivity.isShowPlayView()` 认得它并**立刻** `openMainActivity()`。
酷我版的小爱走的是 7.10 那套酷我私有音乐盒协议（`cn.kuwo.service.remote.ProviderService`），06f 只把它当播放通道用，点击信号一条都没落地，所以是死的。本版照 Q 音版的思路补齐酷我侧的“打开 App”路径，QQ 五栏版零改动。

**协议里的点击信号**：`cn.kuwo.kwmusicauto.action.STARTAPP` 这条 intent 带两个互相独立的布尔——`auto_play`（顺便起播）与 `open_player`（把播放器界面显示出来）。
真实酷我音乐收到 `open_player=true` 就拉起播放页；06f 之前只把它记进日志（`kwService intent STARTAPP auto=... open=...`），界面不动。

**本版 5 处改动（只影响酷我 flavour）**：

1. `ProviderService` 的 `ACTION_START_APP`：`open_player=true` → `CarWithBridge.launchMainActivity()` **立即打开**（和 Q 音版的 showPlayView 一样，这是卡片点击独有的信号，不需要宽限）。`auto_play` 分支不变，语音点歌照旧无头。
2. `ProviderService.Intent.bool()`：读取放宽，`Boolean`、字符串 `"true"`/`"1"`、非 0 数字都算真。部分小爱版本把标记写成字符串，原来的 `getBooleanExtra` 会读成 `false`，点击同样消失。
3. `ProviderService` 兜底：service intent 的未处理 action、以及 AIDL `TX_EXECUTE` 里未识别的 action，只要名字含 `open`/`show` 一律当作“打开 App”（AIDL 侧回 `200` 而不是 `104`，免得小爱判定通道失败）；其余 action 行为不变。用来覆盖不同小爱版本的私有 action 名。
4. `CarWithEntryActivity`：显式组件启动但 **action 为空**（点卡片命中 `cn.kuwo.player.activities.EntryActivity` alias 的一种形态）以前落到 `when` 之外，直接 `finish()`，什么都不发生；现在在 `BuildConfig.CARWITH_KUWO` 门控下派发 `warmPlayer` + `scheduleOpenUi()`。
5. `CarWithEntryActivity`：`kuwo://` / `kwmusic://` 且路径为空或 `home`/`index`/`main`/`player`/`nowplaying`/`play` 的链接本身就是“打开 App”请求，以前丢给 JS 深链（JS 只认 `qqmusicactive://`/`musictv://`/`qqmusic://`，酷我 scheme 被静默丢掉）；现在同样走 `scheduleOpenUi()`，更深的路径仍按原样交给深链。

**立即打开 vs 宽限打开**：`open_player` 和 QQ 的 showPlayView 一样是卡片点击专属，立刻开；空 action、`ACTION_MAIN`、`kuwo://` 根链接既可能是点击，也可能是小爱起播时顺带发的“把应用打开” intent，所以沿用 06 版就有的 `scheduleOpenUi`：等 1 秒，若这 2 秒窗口内出现过播放命令就保持无头（`open playback command nearby, keep headless`），否则 `open no playback command, open UI` 再开界面。语音点歌不会因为升级而变成弹前台。

**flavour 门控**：1–3 在 `ProviderService` 内部，该服务在 Manifest 里由 `${carwithKuwoEnabled}` 控制，QQ 包里整个组件是 disabled；4–5 用 `BuildConfig.CARWITH_KUWO` 编译期常量门控，QQ 构建里 R8 直接把分支消掉。QQ 五栏版继续锁定 v26.12.06c：不改代码、不再重新构建、不再另套交付。

**日志关键字（本版新增）**：

```text
kwService intent STARTAPP auto=false open=true
kwService intent STARTAPP open player UI
kwService intent open player UI from <action>
kwService aidl open player UI from <action>
voice warm session for explicit entry
open plain launch, wait 1000ms   /  open app link "...", wait 1000ms
open no playback command, open UI
```

入口 Activity 对每条进来的 intent 都会写一行 `intent action=... data=... comp=... flags=... extras=...`。
如果点击之后这些一行都没有（连 `intent action=` 都没有），说明这次点击根本没落到本 App 的任何组件（例如小爱按别的包名/组件名去打开），把那一刻的 `carwith.log` 发回即可继续定位。

验证要点见 9.3.1 第 11 项。

### 7.15 v26.12.06h：按真实酷我清单补齐活动级入口，修小爱手机卡片点击（仅酷我版）

**06g 没修好，日志给出了原因。** 用户实测 06g 后反馈「点击后没有任何反应」，上传的 `carwith.log` 里语音点歌两条通道都正常（`kwService service onBind ... cn.kuwo.kwmusicauto.action.STARTAPP` → `kwService intent STARTAPP auto=false open=false` → `PLAY_INSERT_MUSIC name=青花瓷` → 无头起播），通知栏卡片点击也正常（`voice activity intent action=android.intent.action.VIEW comp=cn.kuwo.player/com.lxwalnut.music.mobile.MainActivity data=trackplayer://notification.click`）。
但在点卡片那一行时刻，**`CarWithEntryActivity` 一条 `intent action=... comp=...` 都没有，`ProviderService` 也没有任何新 intent**。也就是说：点击的 intent 根本没匹配到本 App 的任何组件，系统在解析阶段就丢了——06g 里新写的 `open_player` 分支自然永远等不到触发。

**对照 Q 音版为什么是通的**（本版的入手点）。QQ 五栏版里小爱点「QQ音乐 >」发的是隐式深链 `qqmusic://qq.com/other/showPlayView`，而 `qqmusic` 这个 scheme 声明在 **Activity**（`CarWithEntryActivity`）的 VIEW filter 上，`isShowPlayView()` 认得它并立刻 `openMainActivity()`——点得到，是因为组件解析得到。酷我版的音乐盒协议在 06g 之前只声明在 **Service** 上（`cn.kuwo.service.remote.ProviderService` 的 `cn.kuwo.kwmusicauto.action.*`），Activity 侧一个都没有。

**直接查真实酷我音乐（`cn.kuwo.player` 12.2.2.4，225 MB 官方 APK）的清单**，用 `aapt2 dump xmltree` 得到它的入口声明，这是本版的依据：

```text
activity cn.kuwo.player.activities.EntryActivity            (launcher, exported=true)
  intent-filter actions: cn.kuwo.kwmusicauto.action.STARTAPP / PLAY_MUSIC / PREFETCH_MUSIC
                         / PLAY_INSERT_MUSIC / PLAY_ALL_MUSIC / SEARCH_MUSIC
                         + android.intent.action.MAIN
    categories: android.intent.category.DEFAULT, android.intent.category.LAUNCHER
  intent-filter VIEW + DEFAULT + BROWSABLE, schemes:
    kwmusic, kwflow, kwapp, jxmboxapp, kwsdk, kwnavi, kwpaymusic, kwurl, kwunionlogin

service  cn.kuwo.service.remote.ProviderService
  intent-filter actions: STARTAPP / PLAY_MUSIC / PREFETCH_MUSIC / PLAY_INSERT_MUSIC
                         / PLAY_ALL_MUSIC / PLAY_COMMON_MUSIC_LIST / PLAY_RADIO / SETTING
```

即：真实酷我把音乐盒协议**同时挂在 Activity 与 Service 两端**，Activity 端负责「把界面显示出来」，Service 端负责播放控制；它的自有 scheme 家族也只声明在活动上（22 个组件里除了这一个 activity 与其 21 个换图标 alias，没有别的入口）。我们 06g 之前只有 Service 端，所以任何「隐式 Activity + 酷我 action」或者「酷我 scheme 链接」形式的打开请求都是 `ActivityNotFoundException`，用户看到的就是没反应。

**本版 3 处改动（全部只在酷我 flavour 生效）**：

1. `android/app/src/main/AndroidManifest.xml`：给 kuwo 专属 alias `cn.kuwo.player.activities.EntryActivity`（targetActivity = `.carwith.CarWithEntryActivity`，`${carwithKuwoEnabled}` 控制）加上真实酷我在 Activity 侧的那两份 filter：
   - 音乐盒 6 个 action（`STARTAPP`、`SEARCH_MUSIC`、`PLAY_MUSIC`、`PREFETCH_MUSIC`、`PLAY_INSERT_MUSIC`、`PLAY_ALL_MUSIC`）+ `android.intent.action.MAIN`，category 只给 `DEFAULT`。**故意不给 `LAUNCHER`**：否则桌面多出一个图标（真实酷我把 MAIN 和 LAUNCHER 混在同一个 filter 里，是因为它的 EntryActivity 本来就是 launcher Activity，我们的 launcher 是 `MainActivity`）。
   - `VIEW` + `DEFAULT` + `BROWSABLE` 的酷我 scheme：`kuwomusic`、`kwapp`、`kwflow`、`kwurl`、`kwsdk`、`kwnavi`、`kwpaymusic`、`kwunionlogin`、`jxmboxapp`。
   - scheme 不重复：`kuwo`、`kwmusic`、`com.kuwo.kwmusic.kwmusicForKwsing` 留在 `CarWithEntryActivity` 上，本 alias 不再声明，保证每个 scheme 只有一个候选组件（历史上同一 filter 复制到多个组件会让 MIUI 每次都弹「打开方式」列表）。
2. `CarWithEntryActivity.kt`：新增 `BuildConfig.CARWITH_KUWO && action.startsWith("cn.kuwo.kwmusicauto.action.")` 分支 → `dispatchCommand("warmPlayer")` + `scheduleOpenUi()`。带 keyword 的 intent 仍先命中第一个分支走无头播放，不会被这个分支抢走。
3. `CarWithEntryActivity.kt`：06g 的 `isPlainKuwoLink()`（只认 `kuwo://`、`kwmusic://` 且路径为空或 home/player 一类）换成 `isKuwoFamilyLink()`：scheme 属于酷我家族即视为「打开 App」。带歌曲参数的链接在第一个 keyword 分支就已经被消费，走到这里说明是纯打开；JS 侧的 `DEEP_LINK_SCHEMES` 只认 `qqmusicactive://`/`musictv://`/`qqmusic://`，酷我 scheme 以前丢过去也是静默丢弃，所以改成开界面只赚不亏。

**为什么不会破坏已验证的车机无头播放**：车机插件依旧用**显式组件** bind 我们的 Service（日志 `cn.kuwo.player/cn.kuwo.service.remote.ProviderService`，06b 起就这样），新增的活动级 filter 不参与、也不影响它。若某个版本的小爱在语音起播时同时发一份活动级 `STARTAPP`，`scheduleOpenUi()` 的 1 秒等待 + 2 秒宽限会看到 Service 侧 `PLAY_INSERT_MUSIC` → `dispatchCommand("playKeyword")` 写下的 `lastPlayCommandAt`，于是打 `playback command nearby, keep headless` 继续后台播放，不会把 App 弹到前台。

**flavour 门控（实测）**：Manifest 侧整份 filter 挂在 `${carwithKuwoEnabled}` 的 alias 内——用当前源码重新构建 QQ flavour（`-Pcarwith=true`）并 `aapt2 dump xmltree` 与 06c 参考包逐行对比，**唯一差异**就是这两份嵌在 `cn.kuwo.player.activities.EntryActivity` alias 里的 `intent-filter`，而该 alias 在 QQ 包里是 `android:enabled=false`（`0x0`，disabled），PackageManager 不会解析到它，因此可解析组件集合与 06c 完全一致。代码侧两处分支用编译期常量 `BuildConfig.CARWITH_KUWO` 门控，QQ 包的 dex 里连字符串都找不到（实测 `kuwo box action`、`kuwo family link`、06g 的 `warm session for explicit entry` 三项均不存在，而 `showPlayView, open UI now` 等 QQ 标记仍在），R8 把分支连同日志文本一起消除。QQ 五栏版继续锁定 v26.12.06c：不改代码、不再重新构建、不再另套交付。

**日志关键字（本版新增）**：

```text
voice kuwo box action cn.kuwo.kwmusicauto.action.STARTAPP, open UI after grace
open kuwo family link, open UI after grace
open plain launch, wait 1000ms      /  open app link "...", wait 1000ms
open no playback command, open UI   /  open playback command nearby, keep headless
```

**如果 06h 之后点击还是没有任何日志**：那已经不是组件解析问题了——小爱那次点击没有向 `cn.kuwo.player` 发出 Intent。此时的定位手段是 `adb logcat -s ActivityTaskManager:I`，点一下卡片再看有没有 `START u0 { act=... cmp=cn.kuwo.player/... }` 或 `Unable to find explicit activity class`：有 `START` 记录但 App 没日志，说明被后台弹出（BAL）/应用锁拦下；完全没有 `START` 记录，说明小爱卡片那一行对该包名就是不可点的（走的是它自己的界面跳转），我们这边无解，只能换 QQ 版。

验证要点见 9.3.1 第 11、12 项。

### 7.16 v26.12.06i：修「保活 3 分钟退出后通知栏仍残留 LX-X Music / 车载语音点歌」（仅酷我版）

**现象**（用户截图）。纯手机端（不连车机）对小爱说“用酷我播放×××”，歌曲正常起播；在通知栏手动点暂停；等保活 3 分钟退出之后，通知栏仍然留着一条

```text
LX-X Music
车载语音点歌
```

**这不是保活通知，而是另一条。** 本 App 在手机上一共有三条常驻前台通知，各由一个 Service 挂出，渠道与文案都不同：

| 通知 | 组件 | 渠道 / id | 文案 | 3 分钟空闲退出 |
| --- | --- | --- | --- | --- |
| 车机连接保活 | `KeepAliveService`（双版） | `carwith_keepalive` / `0xCA7` | 「车机音乐连接 / 保持车载媒体页面可用」 | 有，自 v26.12.01l 起 |
| 无头启动中 | `CarWithHeadlessService`（双版） | `carwith_headless` / `0xCA7B` | 「车机音乐启动中」 | 任务结束即自行 `stopSelf()` |
| 酷我语音点歌 | `ProviderService`（仅酷我版，06b 起） | `carwith_kw_provider` / `0x4B57` | 「LX-X Music / 车载语音点歌」 | **没有**——这就是残留的那条 |

**根因。** `ProviderService` 只有进入前台的路径，没有退出的路径：

```kotlin
override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
  ...
  if (intent != null) {
    ensureForeground()          // 每次语音请求都 startForeground(0x4B57, ongoing)
    ...
  }
  return START_STICKY
}

private fun ensureForeground() {
  ...
  val notification = builder
    .setSmallIcon(android.R.drawable.ic_media_play)
    .setContentTitle("LX-X Music")
    .setContentText("车载语音点歌")
    .setOngoing(true)          // 不可滑动删除
    .build()
  startForeground(FOREGROUND_ID, notification)   // FOREGROUND_ID = 0x4B57
}
```

手机端小爱点酷我时，CarWith/小爱的 `KWCommonAPI` 用 **startService + 音乐盒 action** 打到这个 Service（`cn.kuwo.kwmusicauto.action.PLAY_INSERT_MUSIC` 等），于是必然走 `ensureForeground()`。而当时全工程只有 `KeepAliveService` 带空闲看护（`checkIdle()` → `stopForeground(STOP_FOREGROUND_REMOVE)` → `stopSelf()`），`ProviderService` 里没有任何对应逻辑：`onDestroy()` 也只是 `listeners.clear()`。结果就是——保活通知按点消失，`ProviderService` 的前台通知一直留着；而且它把进程钉在前台优先级，`stopWithTask=false`，退出得更不干净。

**修法：把 `KeepAliveService` 已经验证过的那套契约原样搬到 `ProviderService`，而不是新发明一套。** 本版唯一改动的文件是 `android/app/src/main/java/cn/kuwo/service/remote/ProviderService.kt`（+71 行，0 删除；`carwith-v26.12.06i.patch` 与 06h 补丁逐行对比只涉及这一个文件）：

```kotlin
private val idleHandler = Handler(Looper.getMainLooper())
private val idleCheck = object : Runnable {
  override fun run() {
    if (isIdleForExit()) {
      log("idle exit: remove foreground notification")
      stopForegroundCompat()
      listeners.clear()
      stopSelf()
      return
    }
    idleHandler.postDelayed(this, IDLE_CHECK_INTERVAL_MS)
  }
}

/** Exactly the condition KeepAliveService uses to give up, so both services
 *  stop at the same minute instead of leaving this one pinned in foreground. */
private fun isIdleForExit(): Boolean {
  val carDisplay = CarWithDisplayMonitor.isCarDisplayPresent()
  val foreground = CarWithBridge.isAppForeground()
  val playing = PlaybackStatus.playing
  if (carDisplay || foreground || playing || CarWithBridge.isHeadlessBooting()) {
    CarWithBridge.touch()
    return false
  }
  val idle = CarWithBridge.lastActivityElapsedMs()
  if (idle < IDLE_TIMEOUT_MS) return false
  log("idle ${idle / 1000}s car=$carDisplay fg=$foreground playing=$playing")
  return true
}

/** Leaving foreground state is what actually removes the ongoing notification. */
private fun stopForegroundCompat() {
  if (Build.VERSION.SDK_INT >= 24) {
    runCatching { stopForeground(STOP_FOREGROUND_REMOVE) }
  } else {
    @Suppress("DEPRECATION")
    runCatching { stopForeground(true) }
  }
  runCatching { getSystemService(NotificationManager::class.java).cancel(FOREGROUND_ID) }
}
```

接线方式：`onCreate()` / `onBind()` / `onStartCommand()` 都调 `scheduleIdleCheck()`（先 `removeCallbacks` 再 `postDelayed`，60 秒一轮，与保活同频），`onDestroy()` 里 `removeCallbacks` + `stopForegroundCompat()` 兜底。阈值放进 companion：`IDLE_TIMEOUT_MS = 3 * 60_000L`、`IDLE_CHECK_INTERVAL_MS = 60_000L`。

三个刻意的设计点：

1. **判定条件与 `KeepAliveService` 逐字相同**（车机屏在场 / App 在前台 / `PlaybackStatus.playing` / 无头启动中，任一成立就 `CarWithBridge.touch()` 续命），所以两条通知消失在同一分钟，不会出现「保活通知没了、点歌通知还在」这种半退出状态。
2. **`stopForeground(STOP_FOREGROUND_REMOVE)` 之外还显式 `NotificationManager.cancel(0x4B57)`**。前台态退出才是撤销通知的原因，但 MIUI 上服务被强杀/`stopSelf()` 仍被绑定时（车机插件一直 bind 着 `ProviderService`，`stopSelf()` 只结束 started 状态、不会立刻 `onDestroy`）留一次显式取消更稳妥。
3. **空闲判定不看“有没有 binding”**。车机插件 bind 着 Service 时 `isIdleForExit()` 一定同时看到 `CarWithDisplayMonitor.isCarDisplayPresent()` 为真（连着车机），所以不会被误伤；`onBind()` 重排定时器只是保证服务活着时看护也活着。

**行为变化一览**：语音点歌会话期间通知照旧出现（这是前台服务必需的，也方便从通知回到 App）；空闲满 3 分钟后与保活通知一起撤销，Service 停止，进程降级为普通缓存进程；此后再次语音点歌，`onStartCommand` 走 `ensureForeground()` 重新挂上——即"用完消失、用时回来"。播放中的歌曲不受影响：`playing=true` 时每轮都 `touch()` 续命。

**为什么 QQ 版绝对不受影响**（三重）：

1. `ProviderService` 这个组件本身是 kuwo 专属，Manifest 里由占位符门控：`android:enabled="${carwithKuwoEnabled}"`。QQ 包（`-Pcarwith=true`）构建出的清单里它是 **`enabled=false`**（已用 `aapt2 dump xmltree` 复核，见下），PackageManager 既不会解析到它也不会启动它，新增的空闲看护根本不会运行。
2. **本版 Manifest 一个字节都没改**：06h 与 06i 的 kuwo 包清单 `aapt2 dump xmltree` 逐行对比结果为完全相同；改动只在 `ProviderService.kt` 一个文件。
3. 用 06i 源码重建 QQ flavour 后，与 06c 参考包的**组件表**（30 个组件的名称 / `enabled` / `exported`）逐行 diff 为空，四个 kuwo 命名的组件（`cn.kuwo.service.remote.ProviderService`、`cn.kuwo.player.activities.EntryActivity`、`cn.kuwo.player.activities.MainActivity`、`cn.kuwo.mod.car.HapBindReceiver`）在 QQ 包里全是 `enabled=false`。需要说明的是：06i 的改动是"整类新增逻辑"而不是 06h 那样的 `BuildConfig` 分支，因此那两条日志字符串在 QQ 包 dex 里也在（R8 不删类，因为组件名在清单里），但它对应的组件在 QQ 包内不可达、不会被实例化；QQ 交付物仍是原封不动的 06c 那一套，不改代码、不再重新构建、不再另套交付。

**日志关键字（本版新增）**：

```text
kwService idle 181s car=false fg=false playing=false
kwService idle exit: remove foreground notification
kwService service onDestroy
keepalive idle 181s car=false fg=false playing=false, stopping
```

前两行是 06i 新增的（tag 前缀 `kwService` 由 `CarWithBridge.log("kwService", ...)` 加上），最后一行是既有的保活退出日志——正常情况下这两行应该在**同一分钟**出现。

**如果 06i 之后通知还在**，按顺序看：

1. `carwith.log` 里有没有 `kwService idle ...` 行。没有 → 说明四个条件里还有一个成立（车机还连着、App 还在前台、`playing` 仍为 true——暂停没落到 MediaSession 上，或还有别的音频流），把该时间点前后 2 分钟日志发回。
2. 有 `idle exit` 行但通知仍在 → 那是渠道被 MIUI 单独放行后的"通知未撤销"，跑 `adb shell dumpsys notification --noredact` 看 `cn.kuwo.player` 下是否还有 `carwith_kw_provider` 记录，并把输出发回。
3. 验证命令（可复核）：

```bash
adb shell dumpsys notification --noredact | grep -c carwith_kw_provider   # 期望 0
adb shell dumpsys package cn.kuwo.player | grep -A2 'ProviderService'     # QQ 包应为 enabled=false
adb shell ps -A -o PID,RSS,NAME | grep cn.kuwo.player                     # 退出后进程应已降级/消失
```

验证要点见 9.3.1 第 13 项。

### 7.17 v26.12.06j：修「显示Carwith车机歌词」部分歌曲显示时间戳乱码（仅酷我版）

**现象**（用户 10 张车机截图）。设置里「显示Carwith车机歌词」已开启，同一台车机、同一个 App，换歌就不一样：

- 图1《甲乙丙丁》、图2《于是》：歌词正常，作词/作曲/编曲几行是纯文本。
- 图3–图10：歌词正文里混进了原始时间戳，集中在**作词、作曲、编曲、制作人**这几行：

```text
[12250,2820](12250,1290,0)Startr…
[13010,4780]
[26640,1320]
[35540,5010]
[17100,3470]
[00:-1.0]作词: 林达浪/h3R3
[00:00.-750]作曲: …
[00:00.-500]编曲: DiESi
```

**先把链路读清楚（不是猜的）。** 车机歌词是三个 key 里的一条字符串，从 JS 一路传到 MediaSession：

```text
src/plugins/player/playList.ts:354   updateCarWithLyrics(lyric ?? null, mInfo.lrc ?? '')
src/core/init/player/lyric.ts:85/112 逐行 updateCarWithLyrics(text, null) / ('', lrc)
src/plugins/player/utils.ts          canonicalizeCarWithLyric → TrackPlayer.updateNowPlayingLyrics
RNTP MusicBinder → MetadataManager   ucar.media.metadata.LYRICS_LINE / LYRICS_WHOLE
```

关键点：`LYRICS_WHOLE` 是**整首歌词原文**，CarWith 车机端自己解析它，只认标准 `[mm:ss.SSS]文本`。
凡是不符合这个形状的行，车机既不会当成时间轴、也不会丢掉，而是**原样打印**。所以同一份歌词，
手机上显示正常、车机上就露出时间戳。

**根因有两类，都是 06a 那条归一化没覆盖到的形状。**

一、逐字（QRC / AMLYRC）时间戳。酷我在线源返回的 `mInfo.lrc` 本身就是逐字格式：

```text
[12250,2820](12250,1290,0)Start(13540,710,0)ing
[13010,4780]
作词: 林达浪/h3R3
```

手机上能正常显示，是因为逐字解析早就存在——`src/plugins/lyricWord.ts` 里的引擎支持三种形状：
`(start,duration,0)词` 前缀式（AMLYRC/YRC）、`词(start,duration,0)` 后缀式（QRC）、`<mm:ss.xx>词` 绝对时间式。
但这条转换**只作用在下载/本地来源**：`src/core/music/index.ts:167` 仅在
`route === 'download' || route === 'local'` 时调 `convertAbsoluteWordLyric`。
在线酷我歌曲拿到的 `mInfo.lrc` 始终是原始逐字文本，直接进 `LYRICS_WHOLE`。

而 06a 给车机写的归一化函数只管"秒小数位数不全"：

```ts
const CARWITH_LYRIC_TAG_RE = /\[(\d{1,3})(?::(\d{1,2}))?(?::(\d{1,3}))?(?:[.:](\d{1,4}))?\]/g
```

`\[(\d{1,3})` 后面必须紧跟 `:` / `.` / `]`——**没有逗号分支**，所以 `[12250,2820]` 里的 5 位毫秒加逗号
完全不匹配（`\d{1,3}` 最多吃 3 位，剩下的 `50,` 卡在括号里）；`(start,duration,0)` 这种圆括号标记更不在它的处理范围。
不匹配就原样发出，于是车机打印出时间戳。

二、负数秒小数。`[00:-1.0]`、`[00:00.-750]` 是源里前置 offset 把作词/作曲行算到了 0 时刻之前，
小数段带负号。同一条正则的 `(?:[.:](\d{1,4}))?` 要求小数是纯数字，`-` 直接让它失配，同样原样发出。

这也解释了为什么图1、图2 那两首正常：它们的歌词是标准 LRC（`[00:00.00]作词: …` 这种冒号形式），
本来就是 06a 归一化能吃掉的形状。

**修法：两处，纯 JS，不碰原生、不碰 Manifest、不碰手机端 UI。**

1. `src/plugins/lyricWord.ts` 新增导出 `toPlainTimedLyric(text)`（+77 行，只复用本文件既有的
   `QRC_LINE` / `formatTime` / `parseTimestampMs`，既有逐字引擎一字未改）：逐行识别逐字形状并压成普通定时行，
   时间戳取行首时间、文本按原顺序保留：

```ts
const WORD_TOKEN_RE = /\(\d+,\d+(?:,\d+)?\)/g      // (start,duration) / (start,duration,0)
const WORD_TAG_RE = /<\d+(?:[.:]\d+)*(?:,\d+)?>/g    // <0,1290> / <35.54>
const BARE_QRC_HEADER_RE = /^\[(\d+),(\d+)\]\s*$/  // 独立成行的 AMLYRC 头
const TIMED_LINE_RE = /^\[([\d:.]+)\](.*)$/

/* 只删标记、按原顺序留文字，四种逐字形状共用一条规则 */
const stripWordMarkers = (body: string): string =>
  body.replace(WORD_TOKEN_RE, '').replace(WORD_TAG_RE, '')
const toPlainWordLine = (lineStart: number, body: string): string =>
  `[${formatTime(lineStart)}]${stripWordMarkers(body).trim()}`

export const toPlainTimedLyric = (text: string): string | null => {
  // 1) 独立成行的 [start,duration] 头 + 下一行（词或纯文本）→ 合成一行
  // 2) [start,duration]词 → 压平（覆盖前缀式与词尾带标记的行）
  // 3) [mm:ss.SSS]词(start,dur,0) / [mm:ss.SSS]<0,1290>词 → 去标记留词
  // 4) 没有任何逐字行 → 返回 null，调用方保持原文
}
```

   普通 LRC 因为没有 `[数字,数字]` 形状，`toPlainTimedLyric` 返回 `null`，**发出的字节与 06i 完全一致**
   （图1、图2 那类歌曲行为不变）。

2. `src/plugins/player/utils.ts` 新增 `normalizeCarWithLyric(lyric, tag)`，`updateCarWithLyrics` 的两个实参从
   `canonicalizeCarWithLyric(line)` / `canonicalizeCarWithLyric(whole)` 换成它：

```ts
const NEGATIVE_STAMP_RE = /(^|\n)\[[\d:.]*-[\d:.]*\]/g   // [00:-1.0] / [00:00.-750]

const normalizeCarWithLyric = (lyric: string | null, tag: string): string | null => {
  if (lyric == null) return null
  if (!isCarWithKuwo()) return canonicalizeCarWithLyric(lyric)   // QQ 版：06c 原路径
  const flattened = toPlainTimedLyric(lyric)
  const stamped = canonicalizeCarWithLyric(flattened ?? lyric) ?? lyric
  const out = stamped.replace(NEGATIVE_STAMP_RE, (match, prefix: string) => `${prefix}[00:00.000]`)
  // Only the whole-LRC update is worth a log line; per-line updates repeat.
  if (out !== lyric && tag == 'whole') {
    carWithLog('lyric', `word_lyric_flattened ${flattened != null} len=${out.length}`)
  }
  return out
}
```

   三步的顺序是刻意的：**先压逐字 → 再统一时间戳格式 → 最后钳负数戳**。逐字压平必须最先做，
   否则 `[12250,2820]` 这类戳既不被归一化识别、又挡住了后面的判断；负数戳钳制放最后，
   因为归一化对它不动，只需把行首那对括号换成 `[00:00.000]`（车机按 0 时刻显示作词行，与真实酷我一致）。
   `NEGATIVE_STAMP_RE` 用 `(^|\n)` 锁定**行首**，所以 `[01:02.33][offset: -500]` 这种行中间的方括号、
   以及 `[by:xxx]` 之类含字母的元数据行都不会被误伤。

**离线复算（不是纸面推演）。** 用仓库自带的 tsc 把 `src/plugins/lyricWord.ts` 单独编译成 CJS
（该文件不依赖 RN，可直接跑），再照搬 `utils.ts` 的两条正则与三步顺序，对截图里的每一种形状断言：

| 输入 | 输出 |
| --- | --- |
| `[12250,2820](12250,1290,0)Start(13540,710,0)ing` | `[00:12.250]Starting` |
| `[13010,4780]` + 次行 `作词: 林达浪/h3R3` | `[00:13.010]作词: 林达浪/h3R3` |
| `[13010,4780]` + 次行 `(13010,2000,0)作词(15010,2780,0): 林达浪/h3R3` | `[00:13.010]作词: 林达浪/h3R3` |
| `[17100,3470]编曲: DiESi` | `[00:17.100]编曲: DiESi` |
| `[0,0]制作人: xxx` | `[00:00.000]制作人: xxx` |
| `[00:35.540]于是一(35540,1000,0)个(36540,800,0)人(37340,700,0)的流浪` | `[00:35.540]于是一个人的流浪` |
| `[00:35.540]<0,2000>于是<2000,1500>一个人的流浪` | `[00:35.540]于是一个人的流浪` |
| `[00:35.540]<35.54>于是<37.54>流浪` | `[00:35.540]于是流浪` |
| 独立成行、后面什么都没有的 `[12250,2820]` | `[00:12.250]`（空行，车机不再打印标记） |
| `[00:-1.0]作词: 林达浪/h3R3` / `[00:00.-750]作曲: h3R3` | 两行都变 `[00:00.000]作词… / [00:00.000]作曲…` |
| 普通 LRC（`[00:00.00]甲乙丙丁`、`[01:03.4]end`） | 仅 06a 归一化生效，逐字压平返回 `null`，与 06i 逐字节一致 |
| `[01:02.33][offset: -500]`、`正常行 (2018, 2020)` | 不受影响（负号不在行首括号内、逗号后有空格不算标记） |

另有两条不变量也在同一套断言里：`normalizeCarWithLyric(normalizeCarWithLyric(x)) == normalizeCarWithLyric(x)`
（重复调用不会二次改写），以及 `''` 仍是 `''`、`null` 仍是 `null`——
因为 `src/core/init/player/lyric.ts` 与 `IsShowCarWithLyric.tsx` 用 `''` 表示"清空车机歌词"、
用 `null` 表示"这一项不变"，这个契约不能被归一化改掉。全部 21 条断言通过。

**为什么手机端歌词 UI 完全不受影响。** `mInfo.lrc` 本身没有被改写：`toPlainTimedLyric` 只在
`updateCarWithLyrics()` 里对**即将发给车机的那份副本**操作，`player.getLyric()`、桌面歌词、蓝牙歌词
读到的仍是原始逐字文本，逐字动画照旧。

**为什么 QQ 版不受影响**（三重）：

1. **运行时门控**：`normalizeCarWithLyric` 第一件事就是 `if (!isCarWithKuwo()) return canonicalizeCarWithLyric(lyric)`，
   而 `isCarWithKuwo()` 读的是 `CarWithModule.getConstants().carwithKuwo`（QQ 包为 `false`，见 4.2 节），
   所以 QQ flavour 执行的还是 06c 那一行，一个分支都不多走。
2. **零原生改动**：本版 diff 只有 `src/plugins/lyricWord.ts` 与 `src/plugins/player/utils.ts` 两个 JS 文件，
   `classes.dex` + `classes2.dex` 合并 SHA-256 与 06i 相同（`afab1221…`，见 3.7），Manifest 一个字节没改；
   用 06j 源码重建 QQ flavour 后清单组件表（30 项名称/`enabled`/`exported`）与 06c 参考包逐行 diff 为空。
   需要如实说明的是：JS bundle 是两个 flavour 共用的，所以**新代码也在 QQ 包的 bundle 里**，
   只是 `carwithKuwo=false` 让它永不执行——这与 06i 那种"整类改动留在 QQ dex 里但组件不可达"是同一性质。
3. **交付面**：QQ 交付物仍是原封不动的 06c 那一套（APK `84b675cd…`），不改代码、不再重新交付。

**日志关键字（本版新增，写进 `carwith.log`）**：

```text
lyric word_lyric_flattened true len=7931
```

`true` 表示这段歌词确实含逐字行（`toPlainTimedLyric` 返回了非 `null`），`false` 表示只有负数戳被钳过。
注意：release 包里 `console.log` 被 babel 的 `transform-remove-console` 摘掉（只保留 `error`/`warn`），
所以字段定位一律走 `carWithLog()`，不要用 logcat 的 ReactNativeJS 找这条。

**复测要点**（见 9.3.1 第 14 项）：图3–图10 的那几首歌原样重播，作词/作曲/编曲/制作人四行应变成纯文本，
既没有 `[...]` 也没有 `(...)`；图1、图2 那两首不应有任何变化。

**如果还有歌显示异常**，按顺序看：

1. `carwith.log` 里这首歌有没有 `lyric word_lyric_flattened …` 这一行。
   没有 → 说明这条歌词根本没被判成逐字形状，是**第三种戳**（例如 `[0:0:12.25]`、`[12250-2820]`、
   或者整行没有括号），把那一行的原文发回来（手机端长按歌词行复制，或直接从歌词接口抓），
   在 `toPlainTimedLyric` 里补一条规则即可，改动同样只影响发往车机的那份副本。
2. 有这一行但车机仍显示括号 → 抓 `adb logcat -s ReactNativeJS:V` 之外，再用
   `bash verify-apk.sh carwith-qq-poc-arm64-v26.12.06l.apk qq` 确认装的是 06l 包；
   少数车机版本的歌词页会把 `[00:00.000]` 之后的空文本行也显示成一行，这是车机侧行为，
   不影响正文时间轴。
3. 复核命令：

```bash
bash verify-apk.sh carwith-qq-poc-arm64-v26.12.06l.apk qq
unzip -p carwith-qq-poc-arm64-v26.12.06l.apk assets/index.android.bundle | grep -a -c word_lyric_flattened
adb shell run-as cn.kuwo.player cat /data/data/cn.kuwo.player/files/carwith.log | grep -F 'word_lyric_flattened'
```

**回退**：本版只动两个 JS 文件，退回 06i 只需 `git checkout` 这两个文件重打 JS bundle（原生产物无需重建）。

### 7.18 v26.12.06k：修「压平后作词/作曲消失」与「上一句与当前句重复」（仅酷我版）

**复测反馈**：06j 之后问题歌曲的奇怪符号确实没了，但作词／作曲／编曲／制作人整行也不见了；同时车机三行歌词里「上一句」和「当前句」变成同一句（海屿你 00:18「我们的过去」出现两次，time machine 00:13「Staring at stars」出现两次）。图1、图2 的正常歌曲不受影响。`carwith.log` 里 `lyric word_lyric_flattened true len=2951` 说明压平分支确实在跑。

**根因（两条都是 06j 自己引入的）**

1. **上一句重复**：酷我在线源的 `mInfo.lrc` 里同一句唱词出现两次——一次是手机歌词引擎真正显示的普通定时行 `[00:12.250]我们的过去`，一次是带逐字时间的镜像行 `[12250,2820](12250,1290,0)我(13010,4780)们…`。手机侧 `lrc-file-parser` 的行时间字段是 `timeFieldExp = /^(?:\[[\d:.]+\])+/`，镜像行的 `[12250,2820]` 含逗号匹配不上，整行被跳过，所以手机上只显示一次；06j 把逐字行压成普通行后，两条同文本行一起进了 `LYRICS_WHOLE`，车机三行窗口里就成了「上一句＝当前句」。06j 之前那条显示为乱码，看起来像两行不同内容，所以没人发现。
2. **作词／作曲消失**：06j 把读不懂的负数秒小数戳 `[00:-1.0]作词: …` 一律钳成 `[00:00.000]`。车机歌词窗口按时间取句，钳成 00:00.000 后这几行落到窗口之外；而 06j 之前它们是解析失败的行，CarWith 对解析不了的行是原样打印，反而看得见。也就是说 06j 用「显示乱码」换掉了「显示在窗口内」。

**修复（纯 JS，两个文件，仍只在 `isCarWithKuwo()` 为真时生效）**

- `src/plugins/lyricWord.ts` 重写 `toPlainTimedLyric()`：
  - 先扫一遍收集「手机真正显示的普通定时行」（`PLAIN_STAMP_RE`），正文含逐字 token／标签的行不计入，避免逐字行和自己比；
  - 逐字行压平后如果与普通定时行同文本（忽略空白与大小写）且时间差 ≤ `MIRROR_WINDOW_MS = 5000`，整行丢弃；相隔更远的同文本（合法的副歌重复）保留；
  - 纯逐字文件（没有普通定时行）仍压平成 `[mm:ss.SSS]文本`，06j 的能力不丢；
  - 读不懂的戳（`BAD_STAMP_LINE_RE`）改为**去掉时间戳、只留正文**：`[00:-1.0]作词: 林达浪/h3R3` → `作词: 林达浪/h3R3`。CarWith 原样打印解析不了的行，所以无戳纯文本仍然显示，且不带任何符号。
- `src/plugins/player/utils.ts` 的 `normalizeCarWithLyric()` 去掉 06j 的 `NEGATIVE_STAMP_RE` 钳制分支（交给上面的 flatten），日志加进行数：`word_lyric_flattened true lines=57/41 len=2713`（`原行数/发出行数`，一眼看出丢了多少镜像行）。

**离线复算**：`/tmp/lw06k/harness.js` 24 条断言全部 PASS，覆盖镜像行丢弃、忽略空白与大小写、相隔 60 秒的合法重复保留、负数戳只留正文、纯逐字压平、独立逐字头合并、后缀 token 形态、`<offset,dur>` 与 `<mm:ss.xx>` 标签形态、普通 LRC 返回 `null` 一字节不动、`''`／`null` 契约、幂等、QQ 分支不变。

| 输入行 | 06j 发给车机 | 06k 发给车机 |
| --- | --- | --- |
| `[00:12.250]我们的过去` + `[12250,2820](12250,1290,0)我(13010,4780)们…` | 两行同文本（上一句＝当前句） | 只发普通定时行 |
| `[00:-1.0]作词: 林达浪/h3R3` | `[00:00.000]作词: 林达浪/h3R3`（窗口外，看不见） | `作词: 林达浪/h3R3`（原样显示） |
| 纯逐字一行 `[12250,2820](12250,1290,0)Starter(13540,710,0)ing` | `[00:12.250]Startering` | 同（保留 06j 能力） |
| 普通 LRC | 不动 | 不动（`toPlainTimedLyric()` 返回 `null`） |

**QQ 不受影响三连**：QQ 分支仍然只调 `canonicalizeCarWithLyric()`；用 06k 源码重建 QQ flavour，dex 与 06i/06j 逐字节相同（`1a866d9b…`），清单组件表 30 项与 06c 参考包逐行 diff 为空；酷我侧本版 dex 也与 06i/06j 相同（`afab1221…`），只改 JS bundle（`bdfdf4ac…`，7,054,956 字节）。

**复测与排错**：重放海屿你、time machine 两首，作词／作曲／编曲／制作人应为纯文本且无符号，上一句不再等于当前句；图1、图2 歌曲显示不变；手机端逐字动画不变。若仍有残留，`carwith.log` 里 `lyric word_lyric_flattened true lines=A/B len=N` 的 A、B 差值就是被丢掉的镜像行数，把它和车机截图一起给我即可定位。

**回滚**：`git apply -R carwith-v26.12.06k.patch` 回到基线；只想退回 06j 行为，则把 `toPlainTimedLyric()` 恢复为 06j 版本并在 `normalizeCarWithLyric()` 里加回 `NEGATIVE_STAMP_RE` 钳制。

### 7.19 v26.12.06l：把车机歌词修复同步到 Q音版（本版）

**症状**：用 v26.12.06c 的 Q音五栏版播放同一批问题歌曲（海屿你、time machine 等），车机歌词页依旧出现 `[12250,2820](12250,1290,0)我(13010,4780)们…`、`[00:-1.0]作词: …`、`[00:00.-750]作曲: …` 这类「类似时间戳的奇怪符号」，与酷我版 06j 之前一模一样。

**根因**：flavour 只是伪装给 CarWith 的包名与入口（`cn.kuwo.player` / `com.tencent.qqmusic`），**歌词数据与 flavour 无关**——两个版本读的是同一份 `mInfo.lrc`（`src/plugins/player/playList.ts:354`、`src/core/init/player/lyric.ts:112`），共用同一条 `JS → RNTP → MediaSession extras（ucar.media.metadata.LYRICS_LINE` / `LYRICS_WHOLE）` 通道；QQ 私有 Binder（`QQApiBinder.kt` / `CarWithBridge.kt` / `QQApiService.kt`）里没有任何歌词代码。06j/06k 的压平函数在 `src/plugins/player/utils.ts` 里被 `if (!isCarWithKuwo()) return canonicalizeCarWithLyric(lyric)` 挡住，所以 Q音包里这段 JS 虽然存在（bundle 两端共用）却不可达，车机只享受 06a 的「戳补零」。

**修复**：门控改为 `if (!isCarWithBuild()) return canonicalizeCarWithLyric(lyric)`，即「只要是 CarWith 构建（任一 flavour）就压平」，并在日志里加 `flavour=kuwo|qq` 便于回捞是哪个版本在压平。改动只在 `src/plugins/player/utils.ts`：import 多一个 `isCarWithBuild`、条件一行、日志字符串一处、注释若干；`src/plugins/lyricWord.ts` 的 `toPlainTimedLyric()` 一字节未动。普通（非 CarWith）构建仍只走 06a 补零。

**行为等价性**：酷我投影版下 `isCarWithKuwo()` 与 `isCarWithBuild()` 同为真，分支与产出的字节与 v26.12.06k 完全一致（只有这条判断的 JS 源码文本变了，所以 bundle 哈希变了，行为没变）——因此本版只交付 Q音版 APK，酷我版无需重装。Q音五栏版则由「仅 06a 补零」变为「06k 全套：逐字标记压平 + 镜像行去重 + 读不懂的作词戳留文去戳」。

**离线验证**：`node harness`（复刻 `normalizeCarWithLyric` + `toPlainTimedLyric`）25 条断言 ALL PASS；第 18 条由「QQ 路径不受影响」改为「非 CarWith 构建路径不受影响」，新增「QQ flavour 与酷我同样压平」「tx QRC 前缀风格输出无标记」两条。

**原生侧证据**：QQ 包 `classes*.dex` 合并 SHA-256 = `1a866d9bc5f7700fba0a91fa3655e9a0738b7a0cda7e63679dfae27dea2a1f22`，与用 06k 源码构建的 QQ 包逐字节相同；Manifest 30 行组件表与 06c QQ 包完全相同；`bash verify-apk.sh <apk> qq` 通过，并对 06e 的 QQ 包在 `word_lyric_flattened` 标记处正确 FAIL，说明断言有效。

**实测要点**：① 问题歌曲车机歌词不再有符号；② 上一句 ≠ 当前句；③ 作词/作曲/编曲/制作人是否显示，以手机端歌词页为准（手机端 `lrc-file-parser` 本就跳过这些行时，车机也不该凭空出现）；④ 车机小爱「用QQ音乐播放×××」仍能点歌；⑤ 五栏浏览、无头启动、保活 3 分钟退出无回退。

**新日志关键词**：`word_lyric_flattened true flavour=qq lines=A/B len=N`（走 `carWithLog` → `CarWithLogReceiver`；release 里 `console.log` 被 babel `transform-remove-console` 剥掉，所以这条字符串是唯一现场标记）。若 `flavour=qq` 出现而 A=B，说明只补零没压平，那才是本修复没生效。

**回滚**：`git apply -R carwith-v26.12.06l.patch` 回基线；只想让 Q音版退回 06c 的歌词行为，把那一行条件改回 `if (!isCarWithKuwo())` 重新构建 QQ flavour 即可，酷我版不受影响。

## 8. 构建开关与配置

### 8.1 `-Pcarwith=true` 与 `-Pkuwo=true`

`android/app/build.gradle` 中：

```groovy
def kuwoBuild = (project.hasProperty('kuwo')
    ? project.property('kuwo')
    : 'false').toString().toBoolean()
def carWithBuild = ((project.hasProperty('carwith')
    ? project.property('carwith')
    : 'false').toString().toBoolean()) || kuwoBuild
def carWithApplicationId = (project.hasProperty('carwithApplicationId')
    ? project.property('carwithApplicationId')
    : (kuwoBuild ? 'cn.kuwo.player' : 'com.tencent.qqmusic')).toString()
```

效果：

- `-Pkuwo=true`：applicationId = `cn.kuwo.player`；`carwithEnabled=true`、`carwithKuwoEnabled=true`、`carwithQQEnabled=false`；`BuildConfig.CARWITH_KUWO=true`。CarWith 打开 App 自己的界面（方向保持原项目原生状态，由 CarWith 旋转），启用 Kuwo 入口 alias（含 `EntryActivity`）和 HAP 接收器，QQ 私有 Service/alias 全部禁用。
- `-Pcarwith=true`：applicationId = `com.tencent.qqmusic`；只启用 QQ 五栏协议组件，Kuwo 组件禁用；屏幕方向同样保持原样。
- 两者都可用 `-PcarwithApplicationId=...` 覆盖包名（一般不要改）。
- 都不加时，包名仍是 `com.lxwalnut.music.mobile`，CarWith 组件全部禁用，普通版行为不变。
- Debug 构建不加 `.dev` 后缀，否则车机按包名找不到。

### 8.2 版本号

`versionCode` / `versionName` 从根 `package.json` 读取：

```json
"version": "26.11.28",
"versionCode": 261128
```

不要改这两个值。车机侧缓存、服务识别、覆盖安装都按这个版本。

### 8.3 签名解析

`resolveReleaseSigning()` 按优先级读取：

1. `-PMYAPP_UPLOAD_*` 参数（CI/本构建使用）
2. `android/gradle.properties` 或环境变量
3. 缺失时直接报错，不会静默用 debug 签名

参考构建的四个参数见第 3.6 节。

### 8.4 权限与前台服务

Manifest 中与 CarWith 相关的权限：

```xml
<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_SPECIAL_USE" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />
```

- `KeepAliveService`、`CarWithHeadlessService`：`foregroundServiceType="specialUse"`，并声明 `PROPERTY_SPECIAL_USE_FGS_SUBTYPE` 说明用途。
- RNTP `MusicService`：`foregroundServiceType="mediaPlayback"`。
- Android 14 若缺少 `FOREGROUND_SERVICE_MEDIA_PLAYBACK`，播放服务提升会失败，表现为点歌无声音。

---

## 9. 验证与测试

### 9.1 构建产物自动检查

```bash
# Kuwo 投影版
bash verify-apk.sh \
  android/app/build/outputs/apk/release/lx-lxwalnut-music-mobile-v26.11.28-arm64-v8a.apk

# QQ 五栏版（构建后同一产物路径）
bash verify-apk.sh \
  android/app/build/outputs/apk/release/lx-lxwalnut-music-mobile-v26.11.28-arm64-v8a.apk qq
```

预期最后一行：

```text
PASS: QQ package, version, ABI, permissions, signature, manifest components and v26.12.06l code markers are correct.
```

### 9.2 手工检查

```bash
aapt dump badging app.apk | head -5
apksigner verify --print-certs app.apk
unzip -l app.apk | grep 'lib/'
unzip -p app.apk assets/index.android.bundle | strings | grep -E 'ensurePlayerReady|CarWithReconnect'
```

### 9.3 功能测试（重点）

#### 9.3.1 Kuwo 投影版（保持 v26.12.06k 原样，另套交付，`-Pkuwo=true`）

1. **投射打开**：手机 App 未打开，车机“我的应用”打开 LX-X Music → 直接显示 App 自己的界面，不是五栏车机列表；车机上的横屏画面由 CarWith 自动旋转。手机端 App 保持原项目原生方向（没有强制横屏）。
2. **小爱语音点歌**（本次重点复测）：
   - 先在手机“设置 → 小爱同学 → 音乐”里确认默认音乐源允许酷我，或对小爱明确说“用酷我音乐播放某某”。**注意：这条只适用于手机端小爱。CarWith 车机端小爱不支持酷我（硬编码限制，见 7.11），车机语音点歌请装 QQ 五栏版并说“用QQ音乐播放×××”。**
   - 对小爱说“播放周杰伦/播放某首歌” → 应直接后台起播，手机可保持熄屏；车机屏幕显示播放页。
   - 本次（06b）实现了小爱**实际使用**的通道：酷我私有音乐盒 `cn.kuwo.service.remote.ProviderService`。点歌后 `carwith.log` 应先出现 `kwService service onCreate` / `kwService service onBind action=cn.kuwo.kwmusicauto.action.STARTAPP ...`，随后是 `kwService transact ...`、`kwService action=ACTION_SEARCH`（或 `kwService intent PLAY_MUSIC ...`），再出现 `command playKeyword ...` 与 JS/无头启动日志。若只有 `service onCreate` 没有 `onBind`，说明组件/包名不对；若 `onBind` 后没有任何 `transact`，说明小爱客户端的 AIDL 与酷我 12.2.2.4 不同，把 `carwith.log` 发回（hex payload 会记录前 80 次事务）。
   - 无论成功与否，`carwith.log` 必须能看出入口：成功时出现 `voice activity intent ...` / `voice activity search "..."` / `intent action=...` / `broadcast action=...` 中的一种，随后是 `command playKeyword ...` 与 `js ready`。如果一条都没有，说明请求根本没到 `cn.kuwo.player`（小爱默认源或车机语音未走本 App），把日志发回来即可继续定位。
   - 手工验证：`adb shell am start -n cn.kuwo.player/cn.kuwo.player.activities.EntryActivity --es query 周杰伦` 和 `adb shell am start -a android.intent.action.SEARCH -n cn.kuwo.player/cn.kuwo.player.activities.EntryActivity --es query 周杰伦` 都应无头起播。
   - 私有服务手工验证：`adb shell am startservice -n cn.kuwo.player/cn.kuwo.service.remote.ProviderService -a cn.kuwo.kwmusicauto.action.STARTAPP --ez auto_play true` 应出现 `kwService service onStartCommand action=...STARTAPP...`；`adb shell am startservice -n cn.kuwo.player/cn.kuwo.service.remote.ProviderService -a cn.kuwo.kwmusicauto.action.PLAY_MUSIC --es name 青花瓷 --es singer 周杰伦 --el rid 4180111` 应直接起播。`adb shell dumpsys package cn.kuwo.player | grep -A6 ProviderService` 应看到 `enabled=true`、`exported=true`。
3. **Kuwo 广播入口**：`adb shell am broadcast -a HAP_BIND -p cn.kuwo.player` 与 `-a cn.kuwo.player.imcs.action.MUSIC_CONTROL --es command play` 应分别出现 `kuwo/HAP bind` 与 `broadcast` 日志，且能播放/暂停。
4. **播放按钮/媒体键**：车机或蓝牙媒体键播放/暂停/上一首/下一首正常。
5. **歌词开关**：设置中“显示 CarWith 车机歌词”开启后，车机显示逐行歌词；关闭后清空。
6. **3 分钟退出恢复**：播放后暂停、退到后台，等 3 分钟以上确认保活通知消失；不打开手机 App，再次小爱点歌/播放键/手动点歌都应直接起播并可反复恢复。
7. **断连**：退出车机显示/拔线后暂停并释放音频。
8. **投影横屏布局（06e 重点）**：连接 CarWith 并在车机打开 Kuwo 投影版 → 横屏后应出现**左侧固定导航栏**（与手机横屏一致），不再是汉堡菜单拉宽；断开 CarWith 回手机 → 自动恢复手机竖屏布局；纯手机横屏行为不变。见 7.12。
9. **共存（06c 推荐双装）**：不要与官方酷我音乐同装（同包名）；**推荐与 QQ 五栏版同时安装**——车机语音点歌走 QQ 版，投屏/手机小爱走酷我版（见 7.11）。两个“LX-X Music”图标并存时，车机“我的应用”里手动打开哪个就投影哪个。
10. **主题跟随（06f 重点）**：设置 → 主题应出现两个新开关，「跟随CarWith亮、暗模式」默认开、「CarWith连接时跟随日出日落」默认关。连接 CarWith 后切换车机深浅模式（`adb shell settings put global ucar_night_mode 1/0` 亦可模拟）→ App 主题应立即跟随变暗/还原，且**不修改**设置里的手动暗色开关；断开 CarWith → 立即回到用户选择的主题。开启日落跟随 → 开关下方出现「IP 城市 · 时间 日出/日落 · 定位来源」状态行；把手机时间临时调到日落后应切暗（恢复自动时间后还原）；断开期间抓包应无 ipinfo/ipwho/geojs 请求。两个开关都关时连接车机不应产生任何定位请求。见 7.13。
11. **小爱卡片打开 App（06g/06h 重点）**：纯手机端（不连车机）对小爱说“用酷我播放青花瓷”，等卡片出现、歌曲开始播放后，**手动点卡片上「LX-X Music >」那一行** → App 主界面应当被打开（06f 及以前没反应）。同时确认：语音点歌本身不会把 App 弹到前台（依旧后台无头播放）。若仍然打不开，抓 `carwith.log` 看那一刻有没有 `kwService intent STARTAPP auto=... open=...` / `intent action=... comp=...` 行并发回，见 7.14。
12. **活动级入口（06h 重点）**：装完先跑 `bash verify-apk.sh <apk> kuwo`，脚本会确认 kuwo 入口 alias 已经把 6 个 `cn.kuwo.kwmusicauto.action.*` 和 `kuwomusic`/`kwapp`/`kwurl`/`kwunionlogin` scheme 声明在 **Activity** 上。然后重复第 11 项，并把 `adb shell dumpsys package cn.kuwo.player | grep -A4 kwmusicauto` 的输出发回，确认可解析；点击时刻 `carwith.log` 里应出现 `voice kuwo box action ...` 或 `open kuwo family link ...`。一条都没有时按 7.15 末尾用 `logcat -s ActivityTaskManager:I` 抓 `START u0`，区分“没发 Intent”与“被系统拦下”。
13. **退出后通知残留（06i 重点）**：纯手机端小爱语音点歌成功播放后，在通知栏手动点暂停，退到后台，等 3 分钟以上——「LX-X Music / 车载语音点歌」这条通知应与「车机音乐连接」在**同一分钟**一起消失（06h 及以前会一直留着）。复核手段：`adb shell dumpsys notification --noredact` 里不应再有 `carwith_kw_provider` 记录；`carwith.log` 同一分钟内应出现 `kwService idle ...` 与 `kwService idle exit: remove foreground notification`。随后再次语音点歌：通知应重新出现、歌曲正常播放，空闲 3 分钟后再消失一轮（见 7.16）。
14. **车机歌词乱码（06j 重点）**：把图3–图10 那几首歌（作词/作曲/编曲/制作人带 `[12250,2820](12250,1290,0)…` 或 `[00:-1.0]` / `[00:00.-750]` 的）在车机上重播一遍，车机歌词页应只显示纯文本，不再出现方括号时间戳与圆括号逐字标记；同时确认图1《甲乙丙丁》、图2《于是》两首没有任何变化。手机端歌词页的逐字高亮动画应与之前一样（本版不改手机端）。复核手段：`carwith.log` 里该歌曲应出现 `lyric word_lyric_flattened true len=…`；`bash verify-apk.sh carwith-kuwo-poc-arm64-v26.12.06j.apk kuwo` 会断言 bundle 中的 `word_lyric_flattened` 与 `toPlainTimedLyric` 两个标记（见 7.17）。
15. **车机歌词重复/作词消失（06k 重点）**：重放海屿你、time machine 两首——作词／作曲／编曲／制作人应作为纯文本显示（无 `[...]`、无 `(...)`、不再消失），上一句不应等于当前句；图1、图2 两首显示不变；手机端逐字动画不变。复核手段：`carwith.log` 应出现 `lyric word_lyric_flattened true lines=…/… len=…`（`入行数/出行数`）；`bash verify-apk.sh carwith-kuwo-poc-arm64-v26.12.06k.apk kuwo` 会断言 bundle 中的 06k 标记（见 7.18）。

#### 9.3.2 QQ 五栏版（本套交付，`-Pcarwith=true`）

1. **冷启动浏览**：手机 App 未打开，车机打开媒体页 → 本地歌曲/我的歌单/推荐歌单/排行榜能显示；推荐和榜单点开能加载歌曲。
2. **冷启动点歌**：车机点任意歌 → 直接播放，手机不弹 UI。
3. **播放按钮**：车机点播放/暂停 → 正常。
4. **小爱点歌（06c 重点：CarWith 车机端）**：连接 CarWith 后对车机小爱说“用QQ音乐播放青花瓷” → 应直接播放，不弹手机 UI。CarWith 侧 logcat 应出现 `QqMusicPlayerV2 bindQQMusicApiService`，本 App `carwith.log` 应出现 `QQApiService` 绑定与 `command playKeyword ...`。这是 CarWith 4.0.14 唯一可用的伪装语音通道（见 7.11）；说“用酷我播放”会被 CarWith 判为未安装并回退小米音乐，属预期。手机端小爱同样可用（默认源设为 QQ 或明确说“用QQ音乐播放”）。
5. **3 分钟退出恢复**：播放后暂停，退到后台，等 3 分钟以上，确认保活通知消失；重连车机，不打开手机 App，依次测试点歌曲、播放按钮、小爱点歌，三者都应直接播放；重复一轮。
5b. **手机端全链路**：手机小爱点歌（不连车机），通知栏出现 LX-X Music 卡片；通知栏手动暂停，退到后台，等 3 分钟以上确认保活通知消失；不打开 App 再次手机小爱点歌应直接播放；再连接车机测试小爱点歌、播放/暂停、手动点歌、媒体键；重复两轮。
6. **媒体会话**：车机/通知栏播放、暂停、上一首、下一首；车机卡片模式按钮、收藏按钮。
7. **歌词**：开启“显示 CarWith 车机歌词”后，车机显示逐行歌词，标题仍为真实歌名；切歌不残留上一首歌词。
8. **内容过滤**：推荐歌单不应出现欧美/日韩/纯英文名；排行榜不应出现韩国榜/日本榜/欧美榜及外语榜；TOP500、KTV、DJ、粤语、香港、台湾等保留。
9. **回归**：手机端推荐歌单/排行榜/搜索/本地歌曲/我的歌单/收藏/电台/歌词/爱心/播放模式与 12-01k 一致。
10. **断连**：拔掉/退出车机显示，应暂停播放并释放音频。
11. **车机歌词与酷我 06k 同口径（06l 重点）**：重放海屿你、time machine 两首——车机歌词页不应再有 `[...]`／`(...)` 逐字标记，作词／作曲／编曲／制作人按手机端歌词页为准，上一句不应等于当前句。复核手段：`carwith.log` 应出现 `word_lyric_flattened true flavour=qq lines=…/… len=…`；`bash verify-apk.sh carwith-qq-poc-arm64-v26.12.06l.apk qq` 应通过并断言 bundle 中的 `word_lyric_flattened`、`toPlainTimedLyric`、`flavour=` 与压平/去重标记（见 7.19）。

### 9.4 日志检查

日志文件：

```text
Android/data/cn.kuwo.player/files/carwith.log（Kuwo 投影版）
Android/data/com.tencent.qqmusic/files/carwith.log（QQ 五栏版）
/data/data/cn.kuwo.player/files/carwith.log
```

文件里每行是“时间戳 + event + detail”，事件名不带 `CarWith:` 前缀；用 `adb logcat -s CarWith` 可以看到带 `CarWith` tag 的对应输出。`isPlayerReady` 的原生日志 tag 是 RNTP 的 `Utils.LOG`（通常为 `RNTP`），不在 carwith.log 里。

正常恢复应出现类似（文件内容省略时间戳）：

```text
build carwith
service created pkg=cn.kuwo.player        # Kuwo 投影版；QQ 版为 com.tencent.qqmusic
headless car connected js=true, refresh runtime
headless boot requested uiFallback=false force=true warm=true
headless warm player service
js ready pending=0
isPlayerReady=false serviceAlive=false binder=true      # logcat: RNTP
play silent start, retry player
stale binder unusable, rebinding: ...                    # logcat: RNTP
media cold key code=127 -> playMusic
```

语音/广播路径还会出现（04a 起每个入口都会先写日志，再决定是否点歌）：

```text
voice activity intent action=android.intent.action.SEARCH comp=... extras=query=周杰伦
voice activity search "周杰伦" from=android.intent.action.SEARCH
intent action=android.intent.action.MAIN data= comp=cn.kuwo.player.activities.EntryActivity ...
search keyword="周杰伦" from=android.intent.action.SEARCH
broadcast action=cn.kuwo.player.imcs.action.MUSIC_CONTROL extras=command=play
kuwo HAP bind action=HAP_BIND extras=...
command playKeyword queued (boot) args={"keyword":"周杰伦"}
command playKeyword -> js args={"keyword":"周杰伦"}
```

06b 起小爱点歌会先进入酷我私有音乐盒服务，再翻译成 App 内的搜索播放；典型顺序为：

```text
kwService service onCreate
kwService service onBind action=cn.kuwo.kwmusicauto.action.STARTAPP comp=cn.kuwo.player/cn.kuwo.service.remote.ProviderService keys=...
kwService transact code=1598968902 size=... flags=0
kwService token=cn.kuwo.player.sdk.IAutoSdkAidlInterface
kwService transact code=12 size=... flags=0
kwService action=ACTION_INIT extras=
kwService transact code=13 size=... flags=0
kwService async action=ACTION_SEARCH extras=searchType=0,searchKeyword=青花瓷 callback=true
kwService play "青花瓷" singer="" from=aidl-search keyword="青花瓷"
command playKeyword queued (no-js) args={"keyword":"青花瓷"}
headless boot requested uiFallback=true force=false warm=false
js ready pending=1
js playKeyword {"keyword":"青花瓷"}
voice search "青花瓷"
```

如果小爱走 Intent 而不是 AIDL，则会看到：

```text
kwService service onStartCommand action=cn.kuwo.kwmusicauto.action.PLAY_MUSIC comp=... keys=rid,name,singer,album,artistid
kwService intent PLAY_MUSIC name=青花瓷 singer=周杰伦 rid=4180111
kwService play "青花瓷" singer="周杰伦" from=intent-play keyword="周杰伦 青花瓷"
command playKeyword ...
```

如果小爱点歌后这些行一条都没有，说明请求没有发到 `cn.kuwo.player`：先检查手机小爱的默认音乐源，以及车机语音是否走 CarWith 的媒体搜索；再把 `carwith.log` 发回来定位。

如果看到 `isPlayerReady=false` 后没有重新初始化，检查 `ensurePlayerReady` 是否被播放路径调用；如果看到 `boot silent after 18000ms`，检查无头服务是否被系统限制、通知权限是否被关闭。

---

## 10. 故障排查

| 现象 | 可能原因 | 处理 |
| --- | --- | --- |
| 车机应用列表没有本 App | 包名不是 `com.tencent.qqmusic`；组件被 `carwithEnabled=false` 禁用 | 确认用 `-Pcarwith=true` 构建；`aapt dump badging` 看包名；Manifest 组件 `enabled` 占位符 |
| 绑定成功但列表全空 | 快照未生成；JS 未 ready；`CarWithModule` 未注册 | 看 `carwith.log` 是否有 `js ready`、`snapshot root=...`；确认 `MainApplication` 注册 `CarWithPackage` |
| 点歌没声音，手机打开 App 后才恢复 | 旧版问题；检查是否真的装的是 12-01l | `verify-apk.sh`；日志看 `isPlayerReady`、`silent start, retry player`、`serviceAlive` |
| 点歌后弹出手机 UI | 无头启动失败触发 fallback；或 Intent 被识别为“打开 App” | 看 `headless boot ...`、`fallback to UI`；检查通知/FGS 权限、厂商后台限制 |
| 小爱点歌无反应 | 语音入口 Intent 不匹配；MediaSession search 未处理 | 看 `intent action=...`、`media playFromSearch ...`；确认 APK 含 `CarWithEntryActivity` 的 scheme 和 media-search filter |
| 封面空白 | 封面是 http 或本地路径；车机 HTTPS 限制 | 检查 `normalizeCarCoverUrl`；本地封面缓存是否生成；日志 `cover` |
| 推荐/排行榜没有内容 | 接口失败被缓存为空；lazy 未触发 | 日志 `rec refreshed`、`snapshot ... lazy=`；清除 App 数据或等缓存 TTL |
| `npm ci` 失败在 RNTP git 依赖 | 没有 GitHub SSH 权限 | 用第 3.2 节的 `insteadOf` 改 HTTPS，或修改 lock 的 resolved |
| Gradle daemon 消失 | 内存不足 | 降低 `-Xmx`，`--max-workers=2`，关闭其他构建 |
| 安装失败 `INSTALL_FAILED_UPDATE_INCOMPATIBLE` | 签名不同/已安装官方 QQ 音乐 | 卸载冲突包；使用同一 keystore；不要与官方 QQ 音乐共存 |
| Android 14 点歌无声音 | 缺 mediaPlayback FGS 权限/类型 | 检查 Manifest 权限和 RNTP `MusicService` 的 `foregroundServiceType` |
| 车机画面方向不对 | App 不再强制方向，由 CarWith 旋转；检查车机端/显示端的旋转设置 | `aapt dump xmltree` 确认 MainActivity 没有 `screenOrientation` 属性；App 保持手机原生方向是预期行为 |
| 车机仍按 QQ 五栏绑定并失败 | Kuwo 包里 QQ Service/alias 没禁用 | 确认 `carwithQQEnabled=false`；verify 脚本会检查 `QQApiService` enabled=0x0 |
| CarWith 端小爱说“酷我音乐未安装”或回退小米音乐 | CarWith 4.0.14 车载语音硬编码只支持 QQ/酷狗/网易云/小米音乐，酷我投影版无法被车机语音驱动（见 7.11），非 App 故障 | 同时安装 QQ 五栏版，车机语音说“用QQ音乐播放×××”；酷我版继续负责投屏与手机小爱 |
| 投影横屏仍是汉堡菜单、没有左侧导航栏 | 旧版（≤06c）RN `Dimensions` 误读手机主屏尺寸（见 7.12） | 升级到 06e；确认装的是本套 APK（verify 脚本检查 `ActiveWindowChanged` 标记） |
| 连接车机后主题不跟随深浅 | 开关被关；或车机未写 `ucar_night_mode`（值为 -1）；或装的是旧版 | 确认「跟随CarWith亮、暗模式」开启；`adb shell settings get global ucar_night_mode` 看车机是否上报；看 `carwith.log` 的 `theme sun ...` 行（见 7.13） |
| 日落跟随状态行显示「默认定位」 | 三家 IP 定位全部失败（无网/被墙/超时），回退北京 | 检查手机网络；定位失败 15 分钟后自动重试；刚连接/刚开开关会强制重试 |
| 点小爱卡片的「LX-X Music >」打不开 App（酷我版） | ≤06f 酷我音乐盒的 `open_player` 只记日志（见 7.14）；06g 之后仍打不开，是因为酷我把音乐盒协议同时声明在 **Activity** 上而我们只声明在 Service 上，隐式 Activity intent 匹配不到组件（见 7.15） | 升级到 06h（verify 脚本检查活动级 filter 与 `kuwo box action`、`kuwo family link` 标记）；看 `carwith.log` 该时刻是否有 `intent action=cn.kuwo.kwmusicauto.action.*` 或 `open kuwo family link ...`；一条都没有再按 7.15 用 `logcat -s ActivityTaskManager:I` 确认小爱是否真的发出了 Intent |
| 语音点歌后 App 自己弹到前台 | 06g 起 `open_player=true` 会立即开界面（真实酷我同样行为）；06h 的活动级音乐盒 action / 酷我 scheme 链接仍带 1 秒 + 2 秒宽限 | 若该版本小爱在起播时也带 `open_player=true`，把该时刻 `carwith.log` 发回，可把立即打开改成宽限打开 |
| 升级 06h 后桌面多出图标 / `kuwo://` 弹出「打开方式」 | 06h 的 alias filter 故意不含 `LAUNCHER`，scheme 也刻意与 `CarWithEntryActivity` 不重叠 | 跑 `bash verify-apk.sh <apk> kuwo`（会断言 alias 里没有 LAUNCHER）；若自行改过 Manifest，按 7.15 的 scheme 分配表恢复唯一性 |
| 保活 3 分钟退出后通知栏仍有「LX-X Music / 车载语音点歌」（酷我版） | ≤06h 的 `ProviderService` 只有 `ensureForeground()`、没有任何退出前台态的路径，空闲退出逻辑只在 `KeepAliveService` 里（见 7.16） | 升级 06i（`verify-apk.sh` 会断言 `idle exit: remove foreground notification` 标记）；暂停后退后台等 3 分钟，看 `carwith.log` 是否出现 `kwService idle ...` 与 `kwService idle exit: ...`；没有这两行说明车机屏 / App 前台 / 播放中三个条件里还有一个成立，把该时刻日志发回 |
| 车机歌词显示 `[12250,2820](12250,1290,0)…` / `[00:-1.0]作词: …`（酷我版，部分歌曲） | 酷我在线源的 `mInfo.lrc` 是逐字（QRC/AMLYRC）原文，只在下发/本地来源才转换；CarWith 只认 `[mm:ss.SSS]文本`，06a 的 `canonicalizeCarWithLyric` 没有逗号戳与负数小数分支（见 7.17） | 升级 06j（`verify-apk.sh` 会断言 bundle 里的 `word_lyric_flattened`、`toPlainTimedLyric` 标记）；复测看 `carwith.log` 是否出现 `lyric word_lyric_flattened true len=…`；若仍有一行带括号，把那行原文发回——那是第三种戳形状，`toPlainTimedLyric` 再加一条规则即可 |
| 车机歌词重复/作词消失（酷我版） | 06j 把逐字行压平后，与普通定时行同文本的镜像行也进了 `LYRICS_WHOLE`（上一句＝当前句）；负数秒小数戳被钳到 `[00:00.000]`，落到车机取词窗口之外，作词/作曲/编曲/制作人整行消失（见 7.18） | 升级 06k（`verify-apk.sh` 会断言 `PLAIN_STAMP_RE` 正则源文本与 `" lines="` 字面量）；复测看 `carwith.log` 是否出现 `lyric word_lyric_flattened true lines=入/出 len=…`；若仍有同文本重复或整行消失，把该歌歌词原文与日志发回 |
| Kuwo 包安装失败 | 已安装官方酷我音乐（同包名不同签名） | 卸载官方酷我，或换测试机；POC 密钥无法覆盖官方签名 |
| Kuwo 语音点歌无反应 | 小爱默认音乐源不是酷我；车机语音没发到 `cn.kuwo.player`；或 Intent 没带 keyword | 看 `carwith.log` 是否有 `voice/intent/broadcast` 行；用 `am start -n cn.kuwo.player/cn.kuwo.player.activities.EntryActivity --es query 测试`；在手机小爱设置里检查默认音乐源 |
| 小爱转圈很久后只显示歌曲列表、不播放 | 小爱点酷我歌曲绑定的是私有音乐盒 `cn.kuwo.service.remote.ProviderService`，不走 MediaSession；组件缺失或禁用时 `KWCommonAPI` 记录“绑定音乐盒后台服务失败”，`AutoPlayOperation` 超时后仍标记成功 | 06b 已实现同名 Service（AIDL + Intent）。确认 `carwith.log` 有 `kwService service onBind` / `kwService transact` / `kwService action=ACTION_SEARCH`（或 `intent PLAY_MUSIC`）；若仍失败，发回 `carwith.log`，或抓 `KWCommonAPI|VA_KwMusicPlayerV2|ProviderService|kwService|CarWith` 过滤的 logcat |

---

## 11. 安全、合规与发布注意

- 本项目通过伪装 `cn.kuwo.player`（Kuwo 投影版）或 `com.tencent.qqmusic`（QQ 五栏版）接入 CarWith，仅用于个人 POC/自用测试。不要公开分发、商用或冒充官方客户端；Kuwo 投影版不实现任何酷我私有投屏协议。
- 本文档附录 C 和源码包内的 keystore 都是公开测试密钥，任何拿到文档的人都能签出同签名 APK。正式使用请生成自己的密钥，并接受无法覆盖安装测试包的后果。
- 音乐数据来自各音乐平台接口，请遵守平台服务条款和当地版权法规。
- 修改 `applicationId` 或签名前，先确认车机侧是否缓存了旧包信息；必要时清除 CarWith 数据或重装。
- 不要把 `carwith.log` 中的 Cookie、token、账号信息原样发到公开渠道。

---

## 12. 关键常量速查

| 常量 | 值 |
| --- | --- |
| 保活空闲退出 | 3 分钟；检查间隔 60 秒 |
| RNTP 播放服务空闲退出 | 3 分钟；检查间隔 60 秒 |
| 无头任务超时 | 120 秒 |
| 无头启动 watchdog | 18 秒；最多重试 2 次 |
| 播放 UI fallback | 30 秒 |
| 浏览挂起回复超时 | 25 秒 |
| 播放唤醒节流 | 8 秒 |
| 浏览唤醒节流 | 10 秒 |
| 车机重连节流 | 3 秒 |
| pending 命令上限 | 32 条 |
| pending 命令过期 | 10 分钟 |
| 浏览分页 | 100 条/页 |
| 歌曲快照上限 | 2000 条 |
| 队列上限 | 1000 条 |
| 推荐缓存 TTL | 6 小时 |
| 本地封面缓存 | 成功 7 天 / 失败 6 小时 |
| 酷我音乐盒 descriptor | `cn.kuwo.player.sdk.IAutoSdkAidlInterface`（事件 `IAutoAidlEventListener`，回调 `IAutoAidlCallback`） |
| 酷我音乐盒 action | `STARTAPP` / `SEARCH_MUSIC` / `PLAY_MUSIC` / `PREFETCH_MUSIC` / `PLAY_INSERT_MUSIC` / `PLAY_ALL_MUSIC` / `PLAY_COMMON_MUSIC_LIST` / `PLAY_RADIO` / `MEDIA_BUTTON` / `SETTING`（前缀 `cn.kuwo.kwmusicauto.action.`） |
| 酷我播放状态 | 0 INIT / 1 PLAYING / 2 BUFFERING / 3 PAUSE / 4 STOP |

---

## 13. 参考校验值

```text
APK SHA-256（QQ 五栏版 carwith-qq-poc-arm64-v26.12.06l.apk）:
d9a06da59ab78002bc16331faba0f9e6ac2c69c2247417b34c9a94f8e72620ba

APK SHA-256（Kuwo 投影版参考构建 carwith-kuwo-poc-arm64-v26.12.06k.apk）:
4f604baf00242bcab96d103158f59b76e833c5702c7afbcf52fc1e2a09e3ed62

证书 SHA-256:
80653a4040c7e3e87004c3524938b86534e5b61f0a90742e93573871542ccb13

基线提交:
ce73f5fc860bd7abf7b12ae0af6634b555d25e0b

RNTP fork:
https://github.com/lyswhut/react-native-track-player
d4a062f76ba3d0c408e0f0827b721cc4bf46dffd
```

如果重新构建后 `verify-apk.sh` 全部通过，但实际功能异常，请优先抓取 `carwith.log`，并按第 9.4 节的关键字定位；不要只看 APK 是否安装成功。

---

## 附录 A：主仓库完整补丁（repo.patch）

- 基线提交：`ce73f5fc860bd7abf7b12ae0af6634b555d25e0b`
- 文件数：59（28 个修改 + 31 个新增）
- 大小：362924 字节
- SHA-256：`fbdbcdba78cd2baab6121353b3faa4f69fccfd92add6f907fbcdec6b1d62b499`
- 用法：保存为 `repo.patch`，在仓库根目录执行 `git apply repo.patch`

<!-- BEGIN REPO-PATCH -->
```diff
diff --git a/android/app/build.gradle b/android/app/build.gradle
index 6e63d44..1eca628 100644
--- a/android/app/build.gradle
+++ b/android/app/build.gradle
@@ -154,6 +154,21 @@ def resolveReleaseSigning() {
 
 def releaseSigning = resolveReleaseSigning()
 
+// The CarWith POC must be installed as the spoofed package. Build it with
+//   ./gradlew assembleRelease -Pcarwith=true              (QQ Music, car UI)
+//   ./gradlew assembleRelease -Pkuwo=true                 (Kuwo projection UI)
+// and never mix it with the normal package on the same device. The manifest
+// components stay disabled in normal builds through ${carwithEnabled}.
+def kuwoBuild = (project.hasProperty('kuwo')
+    ? project.property('kuwo')
+    : 'false').toString().toBoolean()
+def carWithBuild = ((project.hasProperty('carwith')
+    ? project.property('carwith')
+    : 'false').toString().toBoolean()) || kuwoBuild
+def carWithApplicationId = (project.hasProperty('carwithApplicationId')
+    ? project.property('carwithApplicationId')
+    : (kuwoBuild ? 'cn.kuwo.player' : 'com.tencent.qqmusic')).toString()
+
 // A release variant is requested when the task name mentions release, or when a
 // lifecycle task aggregates it (build / assemble / bundle run every variant).
 def releaseRequested = project.gradle.startParameter.taskNames.any { task ->
@@ -178,11 +193,20 @@ android {
 
     namespace "com.lxwalnut.music.mobile"
     defaultConfig {
-        applicationId "com.lxwalnut.music.mobile"
+        applicationId carWithBuild ? carWithApplicationId : "com.lxwalnut.music.mobile"
         minSdkVersion rootProject.ext.minSdkVersion
         targetSdkVersion rootProject.ext.targetSdkVersion
         versionCode verCode
         versionName verName
+        manifestPlaceholders = [
+            carwithEnabled: carWithBuild ? "true" : "false",
+            // QQ's third-party Binder and its component aliases only make sense
+            // for com.tencent.qqmusic; the Kuwo flavour is projection-only.
+            carwithQQEnabled: (carWithBuild && !kuwoBuild) ? "true" : "false",
+            carwithKuwoEnabled: kuwoBuild ? "true" : "false",
+        ]
+        buildConfigField "boolean", "CARWITH_ENABLED", carWithBuild.toString()
+        buildConfigField "boolean", "CARWITH_KUWO", kuwoBuild.toString()
     }
 
     splits {
@@ -212,7 +236,9 @@ android {
     buildTypes {
         debug {
             signingConfig signingConfigs.debug
-            applicationIdSuffix ".dev"
+            // CarWith resolves the service by package name; a .dev suffix
+            // would make the debug APK invisible to it.
+            if (!carWithBuild) applicationIdSuffix ".dev"
         }
         release {
             // Signing material is resolved before the android block: a release
@@ -242,6 +268,9 @@ android {
 dependencies {
     // The version of react-native is set by the React Native Gradle Plugin
     implementation("com.facebook.react:react-android")
+    // MediaBrowserServiceCompat for the CarWith voice-search shim. Same
+    // version as the RNTP module so the MediaSessionCompat token types match.
+    implementation 'androidx.media:media:1.7.0'
     if (System.getenv("NO_FLIPPER") != "1") {
         implementation("com.facebook.react:flipper-integration")
     }
diff --git a/android/app/src/main/AndroidManifest.xml b/android/app/src/main/AndroidManifest.xml
index a154bc3..7496c12 100644
--- a/android/app/src/main/AndroidManifest.xml
+++ b/android/app/src/main/AndroidManifest.xml
@@ -11,6 +11,8 @@
     <uses-permission android:name="android.permission.RECORD_AUDIO" />
     <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
     <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
+    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_SPECIAL_USE" />
+    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK" />
     <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION" />
     <uses-permission android:name="android.permission.FOREGROUND_SERVICE_DATA_SYNC" />
     <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
@@ -26,9 +28,256 @@
       android:icon="@mipmap/ic_launcher"
       android:roundIcon="@mipmap/ic_launcher_round"
       android:allowBackup="false"
+      android:resizeableActivity="true"
       android:theme="@style/AppTheme"
       tools:targetApi="n">
       <meta-data android:name="android.app.shortcuts" android:resource="@xml/shortcuts" />
+      <!-- CarWith availability probe + qqmusicactive:// voice entry. Invisible,
+           and disabled in normal builds by manifest placeholder. -->
+      <activity
+        android:name=".carwith.CarWithEntryActivity"
+        android:enabled="${carwithEnabled}"
+        android:exported="true"
+        android:excludeFromRecents="true"
+        android:launchMode="singleInstance"
+        android:taskAffinity=""
+        android:theme="@android:style/Theme.Translucent.NoTitleBar">
+        <intent-filter>
+          <action android:name="com.ucar.intent.action.UCAR" />
+          <category android:name="com.ucar.intent.category.UCAR" />
+        </intent-filter>
+        <intent-filter>
+          <action android:name="android.intent.action.VIEW" />
+          <category android:name="android.intent.category.DEFAULT" />
+          <category android:name="android.intent.category.BROWSABLE" />
+          <data android:scheme="qqmusicactive" />
+          <!-- Voice launchers also use QQ's public schemes. -->
+          <data android:scheme="qqmusic" />
+          <data android:scheme="musictv" />
+          <!-- Kuwo projection: accept the phone app's public links so a voice
+               launcher that still targets Kuwo reaches the same handler. -->
+          <data android:scheme="kuwo" />
+          <data android:scheme="kwmusic" />
+          <data android:scheme="com.kuwo.kwmusic.kwmusicForKwsing" />
+        </intent-filter>
+        <intent-filter>
+          <action android:name="android.media.action.MEDIA_PLAY_FROM_SEARCH" />
+          <action android:name="android.intent.action.MEDIA_SEARCH" />
+          <action android:name="android.intent.action.SEARCH" />
+          <action android:name="android.intent.action.MUSIC_PLAYER" />
+          <category android:name="android.intent.category.DEFAULT" />
+        </intent-filter>
+      </activity>
+      <!-- Xiaomi's voice assistant / launchers target QQ entry classes by name.
+           Aliases map those components onto the invisible voice entry. They are
+           reachable only by explicit component (exported), NOT by implicit
+           qqmusic:// VIEW intents: four components with the same filter made
+           MIUI show a four-item "打开方式" chooser every time XiaoAi opened
+           the music app. Only CarWithEntryActivity advertises the scheme. -->
+      <activity-alias
+        android:name="com.tencent.qqmusic.third.DispacherActivityForThird"
+        android:enabled="${carwithQQEnabled}"
+        android:exported="true"
+        android:targetActivity=".carwith.CarWithEntryActivity"
+        android:excludeFromRecents="true"
+        android:taskAffinity=""
+        android:theme="@android:style/Theme.Translucent.NoTitleBar" />
+      <activity-alias
+        android:name="com.tencent.qqmusic.activity.AppStarterActivity"
+        android:enabled="${carwithQQEnabled}"
+        android:exported="true"
+        android:targetActivity=".carwith.CarWithEntryActivity"
+        android:excludeFromRecents="true"
+        android:taskAffinity=""
+        android:theme="@android:style/Theme.Translucent.NoTitleBar" />
+      <activity-alias
+        android:name="com.tencent.qqmusic.activity.SearchActivity"
+        android:enabled="${carwithQQEnabled}"
+        android:exported="true"
+        android:targetActivity=".carwith.CarWithEntryActivity"
+        android:excludeFromRecents="true"
+        android:taskAffinity=""
+        android:theme="@android:style/Theme.Translucent.NoTitleBar" />
+      <!-- Kuwo projection: CarWith launches the phone app's own entry class. The
+           alias maps it onto the real UI with no extra launcher icon (no
+           intent-filter on purpose), so an explicit component launch works. -->
+      <activity-alias
+        android:name="cn.kuwo.player.activities.MainActivity"
+        android:enabled="${carwithKuwoEnabled}"
+        android:exported="true"
+        android:targetActivity=".MainActivity"
+        android:excludeFromRecents="false"
+        android:taskAffinity="" />
+      <!-- The real Kuwo phone app starts through cn.kuwo.player.activities
+           .EntryActivity (its launcher/entry class). Voice assistants and
+           CarWith address that component by name, so map it onto the invisible
+           entry: a keyword is played headlessly, a plain launch opens the UI.
+
+           v26.12.06h: the real cn.kuwo.player 12.2.2.4 manifest answers the
+           phone-side music-box protocol on this *activity* as well (its launcher
+           filter lists cn.kuwo.kwmusicauto.action.STARTAPP / SEARCH_MUSIC /
+           PLAY_MUSIC / PREFETCH_MUSIC / PLAY_INSERT_MUSIC / PLAY_ALL_MUSIC next
+           to android.intent.action.MAIN), and its Kuwo URL schemes (kwmusic,
+           kwapp, kwflow, kwurl, kwsdk, kwnavi, kwpaymusic, kwunionlogin,
+           jxmboxapp) are declared on the same entry activity. Ours had those
+           actions on the Service only, so an implicit activity intent for them
+           matched no component at all and the tap died silently. Declare the
+           same surface here - on a kuwo-only alias, so the qq flavour keeps its
+           v26.12.06c manifest untouched. android.intent.category.LAUNCHER is
+           left out on purpose: the alias must not add a second launcher icon.
+           Every kuwo scheme stays on exactly one component (kuwo / kwmusic /
+           com.kuwo.kwmusic.kwmusicForKwsing belong to CarWithEntryActivity) so
+           MIUI never shows a "打开方式" chooser. -->
+      <activity-alias
+        android:name="cn.kuwo.player.activities.EntryActivity"
+        android:enabled="${carwithKuwoEnabled}"
+        android:exported="true"
+        android:targetActivity=".carwith.CarWithEntryActivity"
+        android:excludeFromRecents="true"
+        android:taskAffinity=""
+        android:theme="@android:style/Theme.Translucent.NoTitleBar">
+        <intent-filter>
+          <action android:name="cn.kuwo.kwmusicauto.action.STARTAPP" />
+          <action android:name="cn.kuwo.kwmusicauto.action.SEARCH_MUSIC" />
+          <action android:name="cn.kuwo.kwmusicauto.action.PLAY_MUSIC" />
+          <action android:name="cn.kuwo.kwmusicauto.action.PREFETCH_MUSIC" />
+          <action android:name="cn.kuwo.kwmusicauto.action.PLAY_INSERT_MUSIC" />
+          <action android:name="cn.kuwo.kwmusicauto.action.PLAY_ALL_MUSIC" />
+          <action android:name="android.intent.action.MAIN" />
+          <category android:name="android.intent.category.DEFAULT" />
+        </intent-filter>
+        <intent-filter>
+          <action android:name="android.intent.action.VIEW" />
+          <category android:name="android.intent.category.DEFAULT" />
+          <category android:name="android.intent.category.BROWSABLE" />
+          <data android:scheme="kuwomusic" />
+          <data android:scheme="kwapp" />
+          <data android:scheme="kwflow" />
+          <data android:scheme="kwurl" />
+          <data android:scheme="kwsdk" />
+          <data android:scheme="kwnavi" />
+          <data android:scheme="kwpaymusic" />
+          <data android:scheme="kwunionlogin" />
+          <data android:scheme="jxmboxapp" />
+        </intent-filter>
+      </activity-alias>
+      <!-- Kuwo's own car hook (HAP_BIND). Present for launchers/firmware that
+           still send the phone app's car bind broadcast; it only warms the
+           process, display monitor and keep-alive. -->
+      <receiver
+        android:name="cn.kuwo.mod.car.HapBindReceiver"
+        android:enabled="${carwithKuwoEnabled}"
+        android:exported="true">
+        <intent-filter>
+          <action android:name="HAP_BIND" />
+          <action android:name="cn.kuwo.mod.car.HAP_BIND" />
+        </intent-filter>
+      </receiver>
+      <!-- Legacy voice/launcher broadcast control channel; works cold because a
+           manifest receiver starts the process. -->
+      <receiver
+        android:name=".carwith.VoiceCommandReceiver"
+        android:enabled="${carwithEnabled}"
+        android:exported="true">
+        <intent-filter>
+          <action android:name="com.android.music.musicservicecommand" />
+          <action android:name="com.tencent.qqmusic.musicservicecommand" />
+          <action android:name="cn.kuwo.player.imcs.action.MUSIC_CONTROL" />
+          <!-- A few assistants broadcast the standard search actions instead
+               of using a MediaSession; catch them cold here too. -->
+          <action android:name="android.media.action.MEDIA_PLAY_FROM_SEARCH" />
+          <action android:name="android.intent.action.MEDIA_SEARCH" />
+          <action android:name="com.android.music.musicservicecommand.play" />
+          <action android:name="com.android.music.musicservicecommand.pause" />
+          <action android:name="com.android.music.musicservicecommand.togglepause" />
+          <action android:name="com.android.music.musicservicecommand.stop" />
+          <action android:name="com.android.music.musicservicecommand.next" />
+          <action android:name="com.android.music.musicservicecommand.previous" />
+        </intent-filter>
+      </receiver>
+      <!-- RNTP's MusicService relays cold media-button presses here; turns a
+           headset/Bluetooth key after the idle exit into a headless play. -->
+      <receiver
+        android:name=".carwith.CarWithMediaButtonReceiver"
+        android:enabled="${carwithEnabled}"
+        android:exported="false">
+        <intent-filter>
+          <action android:name="com.lxwalnut.music.mobile.MEDIA_BUTTON_COLD" />
+        </intent-filter>
+      </receiver>
+      <!-- Same-process log relay for the RNTP fork (session warm state). -->
+      <receiver
+        android:name=".carwith.CarWithLogReceiver"
+        android:enabled="${carwithEnabled}"
+        android:exported="false">
+        <intent-filter>
+          <action android:name="com.lxwalnut.music.mobile.carwith.LOG" />
+        </intent-filter>
+      </receiver>
+      <!-- Standard browse/search entry for car voice stacks. Exposes the RNTP
+           session token and forwards onSearch to the headless voice queue. -->
+      <service
+        android:name=".carwith.CarWithMediaBrowserService"
+        android:enabled="${carwithEnabled}"
+        android:exported="true">
+        <intent-filter>
+          <action android:name="android.media.browse.MediaBrowserService" />
+        </intent-filter>
+      </service>
+      <!-- Kuwo's private "music box" endpoint. XiaoAi's car music plugin
+           (VA_KwMusicPlayerV2 / KWCommonAPI) does not use MediaSession for
+           Kuwo: it starts/binds cn.kuwo.player/cn.kuwo.service.remote
+           .ProviderService with action cn.kuwo.kwmusicauto.action.STARTAPP and
+           drives it through IAutoSdkAidlInterface. Without this component the
+           plugin logs "binding music box failed" and the request times out.
+           Runs in the main process so voice commands reach the same headless
+           JS runtime / player as the rest of the car integration. -->
+      <service
+        android:name="cn.kuwo.service.remote.ProviderService"
+        android:enabled="${carwithKuwoEnabled}"
+        android:exported="true"
+        android:stopWithTask="false">
+        <intent-filter android:priority="1000">
+          <action android:name="cn.kuwo.kwmusicauto.action.STARTAPP" />
+          <action android:name="cn.kuwo.kwmusicauto.action.SEARCH_MUSIC" />
+          <action android:name="cn.kuwo.kwmusicauto.action.PLAY_MUSIC" />
+          <action android:name="cn.kuwo.kwmusicauto.action.PREFETCH_MUSIC" />
+          <action android:name="cn.kuwo.kwmusicauto.action.PLAY_INSERT_MUSIC" />
+          <action android:name="cn.kuwo.kwmusicauto.action.PLAY_ALL_MUSIC" />
+          <action android:name="cn.kuwo.kwmusicauto.action.PLAY_COMMON_MUSIC_LIST" />
+          <action android:name="cn.kuwo.kwmusicauto.action.PLAY_RADIO" />
+          <action android:name="cn.kuwo.kwmusicauto.action.MEDIA_BUTTON" />
+          <action android:name="cn.kuwo.kwmusicauto.action.SETTING" />
+        </intent-filter>
+      </service>
+      <!-- CarWith binds with Intent("com.tencent.qqmusic.third.api.QQMusicApiService")
+           .setPackage("com.tencent.qqmusic"). Package name is part of the match. -->
+      <service
+        android:name=".carwith.QQApiService"
+        android:enabled="${carwithQQEnabled}"
+        android:exported="true">
+        <intent-filter>
+          <action android:name="com.tencent.qqmusic.third.api.QQMusicApiService" />
+        </intent-filter>
+      </service>
+      <service
+        android:name=".carwith.KeepAliveService"
+        android:enabled="${carwithEnabled}"
+        android:exported="false"
+        android:foregroundServiceType="specialUse">
+        <property
+          android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"
+          android:value="Keeps the app process alive so the in-car media page can bind to the car media bridge service." />
+      </service>
+      <service
+        android:name=".carwith.CarWithHeadlessService"
+        android:enabled="${carwithEnabled}"
+        android:exported="false"
+        android:foregroundServiceType="specialUse">
+        <property
+          android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"
+          android:value="Boots the music runtime in the background when the car media page asks for a playlist or a song, so playback can start without opening the phone UI." />
+      </service>
       <activity
         android:name=".MainActivity"
         android:configChanges="keyboard|keyboardHidden|orientation|screenLayout|screenSize|smallestScreenSize|uiMode"
diff --git a/android/app/src/main/java/cn/kuwo/mod/car/HapBindReceiver.kt b/android/app/src/main/java/cn/kuwo/mod/car/HapBindReceiver.kt
new file mode 100644
index 0000000..d7db66b
--- /dev/null
+++ b/android/app/src/main/java/cn/kuwo/mod/car/HapBindReceiver.kt
@@ -0,0 +1,17 @@
+package cn.kuwo.mod.car
+
+import android.content.BroadcastReceiver
+import android.content.Context
+import android.content.Intent
+import com.lxwalnut.music.mobile.carwith.KuwoCar
+
+/**
+ * Keeps the component name the Kuwo phone app uses for its car bind hook, so a
+ * firmware/launcher that targets it explicitly still reaches the projection
+ * build. All work is delegated to the shared CarWith keep-alive/command bridge.
+ */
+class HapBindReceiver : BroadcastReceiver() {
+  override fun onReceive(context: Context, intent: Intent?) {
+    KuwoCar.handle(context, intent)
+  }
+}
diff --git a/android/app/src/main/java/cn/kuwo/service/remote/ProviderService.kt b/android/app/src/main/java/cn/kuwo/service/remote/ProviderService.kt
new file mode 100644
index 0000000..534f8f0
--- /dev/null
+++ b/android/app/src/main/java/cn/kuwo/service/remote/ProviderService.kt
@@ -0,0 +1,815 @@
+package cn.kuwo.service.remote
+
+import android.app.Notification
+import android.app.NotificationChannel
+import android.app.NotificationManager
+import android.app.Service
+import android.content.Intent
+import android.os.Binder
+import android.os.Build
+import android.os.Bundle
+import android.os.Handler
+import android.os.IBinder
+import android.os.Looper
+import android.os.Parcel
+import android.os.SystemClock
+import com.guichaguri.trackplayer.service.PlaybackStatus
+import com.lxwalnut.music.mobile.carwith.CarWithBridge
+import com.lxwalnut.music.mobile.carwith.CarWithDisplayMonitor
+import org.json.JSONArray
+import org.json.JSONObject
+import java.util.concurrent.CopyOnWriteArrayList
+
+/**
+ * Kuwo's exported "music box" endpoint.
+ *
+ * XiaoAi's car music plugin (VA_KwMusicPlayerV2 / KWCommonAPI) does not use
+ * MediaSession for Kuwo: it binds the phone app's
+ * cn.kuwo.player/cn.kuwo.service.remote.ProviderService with
+ * cn.kuwo.kwmusicauto.action.STARTAPP, then drives it through the
+ * cn.kuwo.player.sdk.IAutoSdkAidlInterface Binder (actions are Bundle based)
+ * and/or the cn.kuwo.kwmusicauto.action.* service intents. Kuwo's own
+ * implementation is disabled in the store APK until the app enables it, so a
+ * normal install answers "not found" and the assistant aborts.
+ *
+ * This implementation accepts both paths and translates the incoming song
+ * metadata into the app's existing playKeyword command. It also answers the
+ * state queries the assistant polls, and mirrors Kuwo's event protocol so the
+ * assistant can observe that playback started.
+ *
+ * The service deliberately runs in the main process: playKeyword has to reach
+ * the same CarWithBridge / headless runtime as the rest of the car integration.
+ */
+class ProviderService : Service() {
+
+  /**
+   * Keep-alive contract: when nothing justifies the process any more,
+   * KeepAliveService stops itself after three idle minutes and removes its own
+   * notification. This service used to be left in foreground state forever -
+   * `ensureForeground()` is called for every phone-side voice request and
+   * nothing ever left it - so its ongoing 「车载语音点歌」 notification stayed in the
+   * shade after the app had exited. Watch the same idle condition here and drop
+   * the foreground state (which removes the notification) before stopping.
+   */
+  private val idleHandler = Handler(Looper.getMainLooper())
+  private val idleCheck = object : Runnable {
+    override fun run() {
+      if (isIdleForExit()) {
+        log("idle exit: remove foreground notification")
+        stopForegroundCompat()
+        listeners.clear()
+        stopSelf()
+        return
+      }
+      idleHandler.postDelayed(this, IDLE_CHECK_INTERVAL_MS)
+    }
+  }
+
+  private data class Song(
+    val name: String,
+    val singer: String,
+    val album: String,
+    val rid: Long,
+    val duration: Int,
+  ) {
+    fun toKuwoJson(): JSONObject = JSONObject().apply {
+      put("rid", rid)
+      put("name", name)
+      put("singer", singer)
+      put("album", album)
+      put("artistid", 0)
+      put("duration", duration)
+      put("image", "")
+      put("vip", false)
+    }
+  }
+
+  private data class EventListener(val events: Set<String>, val binder: IBinder)
+
+  private val handler = Handler(Looper.getMainLooper())
+  private val listeners = CopyOnWriteArrayList<EventListener>()
+
+  @Volatile private var lastSong: Song? = null
+  @Volatile private var pendingSearchKeyword: String? = null
+  @Volatile private var playMode = 1 // Kuwo: 0 single, 1 order, 2 circle, 3 random.
+  @Volatile private var status = 4 // PlayProxy.Status: 1 playing, 3 pause, 4 stop.
+  @Volatile private var lastPlayName = ""
+  @Volatile private var lastPlayAt = 0L
+  @Volatile private var transactCount = 0
+
+  private val binder = object : Binder() {
+    override fun onTransact(code: Int, data: Parcel, reply: Parcel?, flags: Int): Boolean {
+      if (code == TX_INTERFACE) {
+        reply?.writeString(DESCRIPTOR)
+        return true
+      }
+      transactCount++
+      log("transact code=$code size=${data.dataSize()} flags=$flags")
+      if (transactCount <= MAX_HEX_TRANSACTS) logPayload(data)
+      val token = runCatching { data.readString() }.getOrNull()
+      data.setDataPosition(0)
+      log("token=${token ?: ""}")
+      return try {
+        handleTransact(code, data, reply, flags)
+      } catch (t: Throwable) {
+        log("transact code=$code failed: ${t.message}")
+        true
+      }
+    }
+  }
+
+  override fun onCreate() {
+    super.onCreate()
+    CarWithBridge.init(applicationContext)
+    log("service onCreate")
+    scheduleIdleCheck()
+  }
+
+  override fun onBind(intent: Intent?): IBinder? {
+    log("service onBind ${describe(intent)}")
+    scheduleIdleCheck()
+    return binder
+  }
+
+  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
+    CarWithBridge.init(applicationContext)
+    log("service onStartCommand ${describe(intent)}")
+    if (intent != null) {
+      ensureForeground()
+      scheduleIdleCheck()
+      runCatching { handleIntent(intent) }
+        .onFailure { log("intent failed: ${it.message}") }
+    }
+    return START_NOT_STICKY
+  }
+
+  override fun onUnbind(intent: Intent?): Boolean {
+    log("service onUnbind ${describe(intent)}")
+    return super.onUnbind(intent)
+  }
+
+  override fun onDestroy() {
+    log("service onDestroy")
+    idleHandler.removeCallbacks(idleCheck)
+    stopForegroundCompat()
+    listeners.clear()
+    super.onDestroy()
+  }
+
+  // ---- AIDL -------------------------------------------------------------
+
+  private fun handleTransact(code: Int, data: Parcel, reply: Parcel?, flags: Int): Boolean {
+    when (code) {
+      TX_GET_PLAY_STATE -> {
+        reply?.writeNoException()
+        reply?.writeInt(status)
+        return true
+      }
+      TX_IS_FAVORITE -> {
+        reply?.writeNoException()
+        reply?.writeInt(0)
+        return true
+      }
+      TX_FAVORITE -> {
+        reply?.writeNoException()
+        return true
+      }
+      TX_PLAYLIST_JSON -> {
+        reply?.writeNoException()
+        reply?.writeString(null)
+        return true
+      }
+      TX_CURRENT_MUSIC -> {
+        reply?.writeNoException()
+        reply?.writeInt(0)
+        return true
+      }
+      TX_PLAY_MODE -> {
+        reply?.writeNoException()
+        reply?.writeInt(playMode)
+        return true
+      }
+      TX_DURATION -> {
+        reply?.writeNoException()
+        reply?.writeInt(currentSong()?.duration ?: 0)
+        return true
+      }
+      TX_WIFI_ONLY -> {
+        reply?.writeNoException()
+        reply?.writeInt(0)
+        return true
+      }
+      TX_LIST_STATE -> {
+        reply?.writeNoException()
+        reply?.writeInt(0)
+        return true
+      }
+      TX_UNREGISTER_EVENTS -> {
+        val events = runCatching { data.createStringArrayList() }.getOrNull()
+        val listener = runCatching { data.readStrongBinder() }.getOrNull()
+        if (events != null && listener != null) unregisterListener(events, listener)
+        reply?.writeNoException()
+        return true
+      }
+      TX_REGISTER_EVENTS -> {
+        val events = runCatching { data.createStringArrayList() }.getOrNull()
+        val listener = runCatching { data.readStrongBinder() }.getOrNull()
+        if (events != null && listener != null) registerListener(events, listener)
+        reply?.writeNoException()
+        return true
+      }
+      TX_EXECUTE -> {
+        val action = runCatching { data.readString() }.getOrNull()
+        val extras = readNullableBundle(data)
+        log("action=${action ?: ""} extras=${describe(extras)}")
+        val result = handleAction(action, extras)
+        if (reply != null) {
+          reply.writeNoException()
+          if (result == null) {
+            reply.writeInt(0)
+          } else {
+            reply.writeInt(1)
+            result.writeToParcel(reply, 1)
+          }
+        }
+        return true
+      }
+      TX_EXECUTE_ASYNC -> {
+        val action = runCatching { data.readString() }.getOrNull()
+        val extras = readNullableBundle(data)
+        val callback = runCatching { data.readStrongBinder() }.getOrNull()
+        log("async action=${action ?: ""} extras=${describe(extras)} callback=${callback != null}")
+        val result = handleAction(action, extras)
+        if (callback != null && result != null) notifyCallback(callback, result)
+        // Kuwo's stub writes no reply for this oneway method; match it.
+        return true
+      }
+      else -> return false
+    }
+  }
+
+  private fun handleAction(action: String?, extras: Bundle?): Bundle {
+    return when (action) {
+      "ACTION_INIT" -> {
+        log("ACTION_INIT")
+        CarWithBridge.dispatchCommand("warmPlayer", Bundle())
+        result(200)
+      }
+      "ACTION_SEARCH" -> {
+        val keyword = extras?.getString("searchKeyword")?.trim().orEmpty()
+        val type = extras?.getInt("searchType", 0) ?: 0
+        log("ACTION_SEARCH type=$type keyword=$keyword")
+        if (keyword.isEmpty()) {
+          result(106, "搜索关键词为空")
+        } else {
+          // Only remember the query: a search must not change the reported
+          // current song until the assistant actually starts playback.
+          pendingSearchKeyword = keyword
+          val song = Song(keyword, "", "", fakeRid(keyword), 0)
+          val data = JSONObject().put("musicList", JSONArray().put(song.toKuwoJson()))
+          result(200).apply {
+            putInt("total", 1)
+            putBoolean("hasMore", false)
+            putString("data", data.toString())
+          }
+        }
+      }
+      "ACTION_FETCH_SONG_LIST" -> {
+        log("ACTION_FETCH_SONG_LIST type=${extras?.getInt("listType", -1)}")
+        result(101)
+      }
+      "ACTION_PLAY_BY_LIST_TYPE" -> {
+        val listType = extras?.getInt("listType", 0) ?: 0
+        val position = extras?.getInt("position", 0) ?: 0
+        log("ACTION_PLAY_BY_LIST_TYPE type=$listType position=$position")
+        val keyword = pendingSearchKeyword
+        if (listType == 5 && !keyword.isNullOrBlank()) {
+          playSong(Song(keyword, "", "", fakeRid(keyword), 0), "aidl-search")
+        } else if (listType in 0..4) {
+          // Queue based lists are owned by the phone UI; resuming is the only
+          // meaningful translation for the projection flavour.
+          command("resumeMusic")
+          markPlaying(lastSong)
+        }
+        result(200)
+      }
+      "ACTION_PLAY" -> {
+        log("ACTION_PLAY")
+        command("resumeMusic")
+        markPlaying(lastSong)
+        result(200)
+      }
+      "ACTION_PAUSE" -> {
+        log("ACTION_PAUSE")
+        command("pauseMusic")
+        setStatus(3)
+        result(200)
+      }
+      "ACTION_SKIP_TO_NEXT" -> {
+        log("ACTION_SKIP_TO_NEXT")
+        command("skipToNext")
+        result(200)
+      }
+      "ACTION_SKIP_TO_PREVIOUS" -> {
+        log("ACTION_SKIP_TO_PREVIOUS")
+        command("skipToPrevious")
+        result(200)
+      }
+      "ACTION_SET_PLAY_MODE" -> {
+        val requested = extras?.getInt("playMode", -1) ?: -1
+        val kuwo = when (requested) {
+          0 -> 1
+          1 -> 3
+          2 -> 0
+          else -> playMode
+        }
+        val js = when (requested) {
+          0 -> 0
+          1 -> 2
+          2 -> 1
+          else -> null
+        }
+        playMode = kuwo
+        log("ACTION_SET_PLAY_MODE requested=$requested kuwo=$kuwo js=$js")
+        if (js != null) command("setPlayMode", Bundle().apply { putInt("playMode", js) })
+        result(200)
+      }
+      "ACTION_GET_PLAY_MODE" -> result(200).apply { putInt("playMode", assistantPlayMode()) }
+      "ACTION_GET_PLAY_STATUS" -> result(200).apply { putInt("playStatus", status) }
+      "ACTION_GET_CURRENT_MUSIC" -> {
+        val song = currentSong()
+        if (song == null) {
+          result(101)
+        } else {
+          result(200).apply {
+            putString("music", song.toKuwoJson().toString())
+            putInt("playMode", assistantPlayMode())
+            putBoolean("currentProgress", false)
+          }
+        }
+      }
+      "ACTION_GET_CURRENT_PROGRESS" -> result(200).apply { putInt("currentProgress", 0) }
+      "ACTION_GET_WHOLE_LYRIC" -> result(200).apply { putString("wholeLyric", "") }
+      "ACTION_FAVORITE_STATUS" -> result(200).apply { putBoolean("currentProgress", false) }
+      "ACTION_FAVORITE_MUSIC" -> result(200)
+      else -> {
+        log("unhandled action=${action ?: ""}")
+        // Same fallback as the service intents: a request that plainly means
+        // "open/show the app" has to surface the UI instead of answering 104
+        // and leaving the card tap dead.
+        if (OPEN_UI_ACTION_RE.containsMatchIn(action.orEmpty())) {
+          log("aidl open player UI from $action")
+          CarWithBridge.launchMainActivity()
+          result(200)
+        } else {
+          result(104, "unknown action")
+        }
+      }
+    }
+  }
+
+  private fun notifyCallback(callback: IBinder, bundle: Bundle) {
+    val out = Parcel.obtain()
+    val reply = Parcel.obtain()
+    try {
+      out.writeInterfaceToken(CALLBACK_DESCRIPTOR)
+      out.writeInt(1)
+      bundle.writeToParcel(out, 0)
+      callback.transact(1, out, reply, 0)
+      reply.readException()
+    } catch (t: Throwable) {
+      log("callback failed: ${t.message}")
+    } finally {
+      out.recycle()
+      reply.recycle()
+    }
+  }
+
+  // ---- service intents --------------------------------------------------
+
+  private fun handleIntent(intent: Intent) {
+    val action = intent.action ?: return
+    when (action) {
+      ACTION_START_APP -> {
+        log("intent STARTAPP auto=${intent.bool("auto_play")} open=${intent.bool("open_player")}")
+        if (intent.bool("auto_play")) CarWithBridge.dispatchCommand("warmPlayer", Bundle())
+        // "open_player" is the app row ("LX-X Music >") inside XiaoAi's phone
+        // music card: real Kuwo answers it by showing the player, so the tap
+        // has to open MainActivity. Playback stays headless because a voice
+        // play request carries auto_play (or a play/prefetch action) instead.
+        if (intent.bool("open_player")) {
+          log("intent STARTAPP open player UI")
+          CarWithBridge.launchMainActivity()
+        }
+      }
+      ACTION_SEARCH_MUSIC -> {
+        val song = songFromIntent(intent)
+        log("intent SEARCH_MUSIC name=${song.name} singer=${song.singer}")
+        if (song.name.isNotBlank()) playSong(song, "intent-search")
+      }
+      ACTION_PLAY_MUSIC -> {
+        val song = songFromIntent(intent)
+        log("intent PLAY_MUSIC name=${song.name} singer=${song.singer} rid=${song.rid}")
+        if (song.name.isNotBlank()) playSong(song, "intent-play")
+      }
+      ACTION_PREFETCH_MUSIC -> {
+        val song = songFromIntent(intent)
+        log("intent PREFETCH_MUSIC name=${song.name} singer=${song.singer} (warm only)")
+        // Prefetch must not start audible playback ahead of the play command.
+        lastSong = song
+        CarWithBridge.dispatchCommand("warmPlayer", Bundle())
+      }
+      ACTION_PLAY_INSERT_MUSIC, ACTION_PLAY_ALL_MUSIC -> {
+        val song = songFromList(intent)
+        log("intent $action name=${song?.name ?: ""} singer=${song?.singer ?: ""}")
+        if (song != null) playSong(song, "intent-list")
+      }
+      ACTION_PLAY_COMMON_MUSIC_LIST -> {
+        val type = intent.intExtra("common_music_type")
+        log("intent PLAY_COMMON_MUSIC_LIST type=$type")
+        // Favourites/local/recent are phone-side lists; play the current queue.
+        command("resumeMusic")
+        markPlaying(lastSong)
+      }
+      ACTION_PLAY_RADIO -> {
+        val name = intent.str("radioName")
+        log("intent PLAY_RADIO name=$name cid=${intent.intExtra("radioCid")}")
+      }
+      ACTION_MEDIA_BUTTON -> handleMediaButton(intent.str("EXTRA"))
+      ACTION_SETTING -> log(
+        "intent SETTING type=${intent.str("settingType")} value=${intent.bool("settingBoolean")}"
+      )
+      ACTION_EXIT_APP -> log("intent EXITAPP")
+      ACTION_FAV_MUSIC -> log("intent FAV_MUSIC")
+      else -> {
+        log("intent unhandled $action")
+        // A few assistant builds ask the music box to reveal itself with an
+        // action outside the documented set. Anything that plainly means
+        // "open/show the app" should still surface the UI instead of dying
+        // silently; everything else stays unhandled.
+        if (OPEN_UI_ACTION_RE.containsMatchIn(action)) {
+          log("intent open player UI from $action")
+          CarWithBridge.launchMainActivity()
+        }
+      }
+    }
+  }
+
+  private fun handleMediaButton(extra: String?) {
+    log("media button extra=$extra")
+    when (extra) {
+      "MEDIA_PLAY" -> {
+        command("resumeMusic")
+        markPlaying(lastSong)
+      }
+      "MEDIA_PAUSE" -> {
+        command("pauseMusic")
+        setStatus(3)
+      }
+      "MEDIA_PLAY_PAUSE" -> {
+        command("togglePlay")
+        setStatus(if (status == 1) 3 else 1)
+      }
+      "MEDIA_NEXT" -> command("skipToNext")
+      "MEDIA_PRE" -> command("skipToPrevious")
+      "MEDIA_ORDER", "MEDIA_CIRCLE" -> {
+        playMode = 1
+        command("setPlayMode", Bundle().apply { putInt("playMode", 0) })
+      }
+      "MEDIA_ONE" -> {
+        playMode = 0
+        command("setPlayMode", Bundle().apply { putInt("playMode", 1) })
+      }
+      "MEDIA_RANDOM" -> {
+        playMode = 3
+        command("setPlayMode", Bundle().apply { putInt("playMode", 2) })
+      }
+    }
+  }
+
+  private fun songFromIntent(intent: Intent): Song {
+    val name = intent.str("name").orEmpty()
+    val singer = intent.str("singer").orEmpty()
+    val album = intent.str("album").orEmpty()
+    val rid = intent.longExtra("rid").takeIf { it > 0 } ?: fakeRid("$name$singer")
+    return Song(name, singer, album, rid, 0)
+  }
+
+  private fun songFromList(intent: Intent): Song? {
+    val raw = intent.str("music_all_list_key") ?: return null
+    val index = intent.intExtra("music_index_key")
+    return runCatching {
+      val array = JSONArray(raw)
+      if (array.length() == 0) return null
+      val at = if (index in 0 until array.length()) index else 0
+      val obj = array.optJSONObject(at) ?: return null
+      val name = obj.optString("name")
+      if (name.isBlank()) return null
+      Song(
+        name = name,
+        singer = obj.optString("singer"),
+        album = obj.optString("album"),
+        rid = obj.optLong("rid").takeIf { it > 0 } ?: fakeRid(name),
+        duration = 0,
+      )
+    }.getOrNull()
+  }
+
+  // ---- playback ---------------------------------------------------------
+
+  private fun playSong(song: Song, source: String) {
+    val name = song.name.trim()
+    if (name.isEmpty()) return
+    val now = SystemClock.elapsedRealtime()
+    if (name == lastPlayName && now - lastPlayAt < DUPLICATE_WINDOW_MS) {
+      log("skip duplicate \"$name\"")
+      return
+    }
+    lastPlayName = name
+    lastPlayAt = now
+    lastSong = song
+    pendingSearchKeyword = song.name
+    // The intent path carries the singer; adding it disambiguates common song
+    // titles without breaking the search (the JS matcher checks title tokens).
+    val keyword = if (song.singer.isNotBlank()) "${song.singer} ${song.name}" else song.name
+    log("play \"$name\" singer=\"${song.singer}\" from=$source keyword=\"$keyword\"")
+    CarWithBridge.dispatchCommand("playKeyword", Bundle().apply { putString("keyword", keyword) })
+    markPlaying(song)
+  }
+
+  private fun markPlaying(song: Song?) {
+    setStatus(1)
+    handler.postDelayed({
+      if (status != 1) return@postDelayed
+      pushEvent("EVENT_PLAY_STATUS_CHANGED", statusBundle(1))
+      val target = song ?: lastSong
+      if (target != null) pushEvent("EVENT_PLAY_MUSIC_CHANGED", musicBundle(target))
+    }, EVENT_DELAY_MS)
+  }
+
+  private fun setStatus(value: Int) {
+    status = value
+    pushEvent("EVENT_PLAY_STATUS_CHANGED", statusBundle(value))
+  }
+
+  private fun statusBundle(value: Int): Bundle = Bundle().apply {
+    putInt("code", 200)
+    putInt("playStatus", value)
+  }
+
+  private fun musicBundle(song: Song): Bundle = Bundle().apply {
+    putInt("code", 200)
+    putString("music", song.toKuwoJson().toString())
+    putInt("playMode", assistantPlayMode())
+    putBoolean("currentProgress", false)
+  }
+
+  /** Native asks JS, but the current song may already be on disk. */
+  private fun currentSong(): Song? {
+    lastSong?.let { return it }
+    val obj = runCatching { CarWithBridge.readCurrent() }.getOrNull() ?: return null
+    val title = obj.optString("title")
+    if (title.isBlank()) return null
+    val singer = obj.optJSONObject("singer")?.optString("title").orEmpty()
+    val album = obj.optJSONObject("album")?.optString("title").orEmpty()
+    return Song(title, singer, album, fakeRid("$title$singer"), obj.optInt("duration", 0))
+  }
+
+  private fun assistantPlayMode(): Int = when (playMode) {
+    0 -> 2
+    1, 2 -> 0
+    3 -> 1
+    else -> -1
+  }
+
+  // ---- Kuwo event listeners --------------------------------------------
+
+  private fun registerListener(events: List<String>, listener: IBinder) {
+    val added = events.filter { it.isNotBlank() }.toSet()
+    // Clients may register event groups in several calls with the same
+    // listener binder; union instead of replacing the earlier groups.
+    val existing = listeners.firstOrNull { it.binder === listener }
+    if (existing != null) listeners.remove(existing)
+    val merged = existing?.events.orEmpty() + added
+    listeners.add(EventListener(merged, listener))
+    log("event register ${added.joinToString(",")} total=${listeners.size}")
+  }
+
+  private fun unregisterListener(events: List<String>, listener: IBinder) {
+    listeners.removeAll { it.binder === listener }
+    log("event unregister ${events.joinToString(",")} total=${listeners.size}")
+  }
+
+  private fun pushEvent(name: String, bundle: Bundle) {
+    listeners.removeAll { !it.binder.isBinderAlive }
+    val targets = listeners.filter { name in it.events }
+    if (targets.isEmpty()) return
+    for (listener in targets) {
+      val out = Parcel.obtain()
+      val reply = Parcel.obtain()
+      try {
+        out.writeInterfaceToken(LISTENER_DESCRIPTOR)
+        out.writeString(name)
+        out.writeInt(1)
+        bundle.writeToParcel(out, 0)
+        listener.binder.transact(1, out, reply, 0)
+        reply.readException()
+      } catch (t: Throwable) {
+        log("event $name failed: ${t.message}")
+      } finally {
+        out.recycle()
+        reply.recycle()
+      }
+    }
+    log("event $name sent=${targets.size}")
+  }
+
+  // ---- helpers ----------------------------------------------------------
+
+  private fun command(name: String, args: Bundle = Bundle()) {
+    CarWithBridge.dispatchCommand(name, args)
+  }
+
+  private fun result(code: Int, message: String? = null): Bundle = Bundle().apply {
+    putInt("code", code)
+    if (message != null) putString("message", message)
+  }
+
+  private fun readNullableBundle(data: Parcel): Bundle? =
+    if (data.readInt() != 0) Bundle.CREATOR.createFromParcel(data) else null
+
+  private fun logPayload(data: Parcel) {
+    val size = data.dataSize()
+    val bytes = runCatching { data.marshall() }.getOrNull()
+    if (bytes == null || bytes.isEmpty()) {
+      log("payload size=$size")
+      return
+    }
+    val limit = minOf(bytes.size, MAX_HEX_BYTES)
+    val hex = buildString(limit * 2) {
+      for (i in 0 until limit) {
+        val value = bytes[i].toInt() and 0xFF
+        append(HEX[value ushr 4])
+        append(HEX[value and 0x0F])
+      }
+    }
+    log("payload size=$size hex=$hex")
+  }
+
+  private fun fakeRid(seed: String): Long {
+    if (seed.isEmpty()) return 0L
+    val hash = seed.hashCode().toLong()
+    return (if (hash < 0) -hash else hash) + 1_000_000L
+  }
+
+  private fun describe(intent: Intent?): String {
+    if (intent == null) return "intent=null"
+    val extras = runCatching { intent.extras }.getOrNull()
+    return "action=${intent.action} comp=${intent.component} keys=${extras?.keySet()?.joinToString(",") ?: ""}"
+  }
+
+  private fun describe(bundle: Bundle?): String {
+    if (bundle == null) return "null"
+    return bundle.keySet().joinToString(",") { key ->
+      val value = runCatching { bundle.get(key) }.getOrNull()
+      if (value is String && value.length > 80) "$key=${value.take(80)}…" else "$key=$value"
+    }
+  }
+
+  private fun Intent.str(key: String): String? =
+    runCatching { getStringExtra(key) }.getOrNull()?.takeIf { it.isNotBlank() }
+
+  private fun Intent.intExtra(key: String): Int =
+    runCatching { getIntExtra(key, 0) }.getOrDefault(0)
+
+  private fun Intent.longExtra(key: String): Long =
+    runCatching { getLongExtra(key, 0L) }.getOrDefault(0L)
+
+  private fun Intent.bool(key: String): Boolean =
+    runCatching {
+      // Some assistant builds put the flag in as a String or Int instead of a
+      // boolean, which would silently drop the app-row tap.
+      when (val value = extras?.get(key)) {
+        is Boolean -> value
+        is String -> value.equals("true", ignoreCase = true) || value == "1"
+        is Number -> value.toInt() != 0
+        else -> getBooleanExtra(key, false)
+      }
+    }.getOrDefault(false)
+
+  private fun ensureForeground() {
+    try {
+      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
+        val manager = getSystemService(NotificationManager::class.java)
+        if (manager.getNotificationChannel(CHANNEL_ID) == null) {
+          manager.createNotificationChannel(
+            NotificationChannel(CHANNEL_ID, "车载语音点歌", NotificationManager.IMPORTANCE_LOW)
+          )
+        }
+      }
+      val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
+        Notification.Builder(this, CHANNEL_ID)
+      } else {
+        @Suppress("DEPRECATION")
+        Notification.Builder(this)
+      }
+      val notification = builder
+        .setSmallIcon(android.R.drawable.ic_media_play)
+        .setContentTitle("LX-X Music")
+        .setContentText("车载语音点歌")
+        .setOngoing(true)
+        .build()
+      startForeground(FOREGROUND_ID, notification)
+    } catch (t: Throwable) {
+      log("foreground failed: ${t.message}")
+    }
+  }
+
+  /** Re-arm the idle watcher; it re-schedules itself while the service lives. */
+  private fun scheduleIdleCheck() {
+    idleHandler.removeCallbacks(idleCheck)
+    idleHandler.postDelayed(idleCheck, IDLE_CHECK_INTERVAL_MS)
+  }
+
+  /**
+   * Exactly the condition KeepAliveService uses to give up, so both services
+   * stop at the same minute instead of leaving this one pinned in foreground.
+   */
+  private fun isIdleForExit(): Boolean {
+    val carDisplay = CarWithDisplayMonitor.isCarDisplayPresent()
+    val foreground = CarWithBridge.isAppForeground()
+    val playing = PlaybackStatus.playing
+    if (carDisplay || foreground || playing || CarWithBridge.isHeadlessBooting()) {
+      CarWithBridge.touch()
+      return false
+    }
+    val idle = CarWithBridge.lastActivityElapsedMs()
+    if (idle < IDLE_TIMEOUT_MS) return false
+    log("idle ${idle / 1000}s car=$carDisplay fg=$foreground playing=$playing")
+    return true
+  }
+
+  /** Leaving foreground state is what actually removes the ongoing notification. */
+  private fun stopForegroundCompat() {
+    if (Build.VERSION.SDK_INT >= 24) {
+      runCatching { stopForeground(STOP_FOREGROUND_REMOVE) }
+    } else {
+      @Suppress("DEPRECATION")
+      runCatching { stopForeground(true) }
+    }
+    runCatching {
+      getSystemService(NotificationManager::class.java).cancel(FOREGROUND_ID)
+    }
+  }
+
+  private fun log(message: String) {
+    CarWithBridge.log("kwService", message)
+  }
+
+  private companion object {
+    const val DESCRIPTOR = "cn.kuwo.player.sdk.IAutoSdkAidlInterface"
+    const val CALLBACK_DESCRIPTOR = "cn.kuwo.player.sdk.IAutoAidlCallback"
+    const val LISTENER_DESCRIPTOR = "cn.kuwo.player.sdk.IAutoAidlEventListener"
+
+    const val TX_INTERFACE = 1598968902
+    const val TX_GET_PLAY_STATE = 1
+    const val TX_IS_FAVORITE = 2
+    const val TX_FAVORITE = 3
+    const val TX_PLAYLIST_JSON = 4
+    const val TX_CURRENT_MUSIC = 5
+    const val TX_PLAY_MODE = 6
+    const val TX_DURATION = 7
+    const val TX_WIFI_ONLY = 8
+    const val TX_LIST_STATE = 9
+    const val TX_UNREGISTER_EVENTS = 10
+    const val TX_REGISTER_EVENTS = 11
+    const val TX_EXECUTE = 12
+    const val TX_EXECUTE_ASYNC = 13
+
+    const val ACTION_START_APP = "cn.kuwo.kwmusicauto.action.STARTAPP"
+    const val ACTION_SEARCH_MUSIC = "cn.kuwo.kwmusicauto.action.SEARCH_MUSIC"
+    const val ACTION_PLAY_MUSIC = "cn.kuwo.kwmusicauto.action.PLAY_MUSIC"
+    const val ACTION_PREFETCH_MUSIC = "cn.kuwo.kwmusicauto.action.PREFETCH_MUSIC"
+    const val ACTION_PLAY_INSERT_MUSIC = "cn.kuwo.kwmusicauto.action.PLAY_INSERT_MUSIC"
+    const val ACTION_PLAY_ALL_MUSIC = "cn.kuwo.kwmusicauto.action.PLAY_ALL_MUSIC"
+    const val ACTION_PLAY_COMMON_MUSIC_LIST = "cn.kuwo.kwmusicauto.action.PLAY_COMMON_MUSIC_LIST"
+    const val ACTION_PLAY_RADIO = "cn.kuwo.kwmusicauto.action.PLAY_RADIO"
+    const val ACTION_MEDIA_BUTTON = "cn.kuwo.kwmusicauto.action.MEDIA_BUTTON"
+    const val ACTION_SETTING = "cn.kuwo.kwmusicauto.action.SETTING"
+    const val ACTION_EXIT_APP = "cn.kuwo.kwmusicauto.action.EXITAPP"
+    const val ACTION_FAV_MUSIC = "cn.kuwo.kwmusicauto.action.FAV_MUSIC"
+
+    /** Undocumented service actions that clearly mean "reveal the app". */
+    val OPEN_UI_ACTION_RE = Regex("open|show", RegexOption.IGNORE_CASE)
+
+    const val DUPLICATE_WINDOW_MS = 10_000L
+    const val EVENT_DELAY_MS = 900L
+    const val IDLE_TIMEOUT_MS = 3 * 60_000L
+    const val IDLE_CHECK_INTERVAL_MS = 60_000L
+    const val MAX_HEX_TRANSACTS = 80
+    const val MAX_HEX_BYTES = 1024
+    const val CHANNEL_ID = "carwith_kw_provider"
+    const val FOREGROUND_ID = 0x4B57
+    const val HEX = "0123456789abcdef"
+  }
+}
diff --git a/android/app/src/main/java/com/lxwalnut/music/mobile/MainActivity.java b/android/app/src/main/java/com/lxwalnut/music/mobile/MainActivity.java
index 1e04449..72570c3 100644
--- a/android/app/src/main/java/com/lxwalnut/music/mobile/MainActivity.java
+++ b/android/app/src/main/java/com/lxwalnut/music/mobile/MainActivity.java
@@ -42,17 +42,64 @@ public class MainActivity extends NavigationActivity {
         Intent intent = normalizeSharedFileIntent(getIntent());
         if (intent != null) setIntent(intent);
         super.onCreate(savedInstanceState);
+        if (BuildConfig.CARWITH_ENABLED && BuildConfig.CARWITH_KUWO) {
+            // Kuwo projection: the visible UI is the car surface. Warm the
+            // display monitor/keep-alive and treat a launch intent that carries
+            // a song keyword as a voice request.
+            com.lxwalnut.music.mobile.carwith.CarWithDisplayMonitor.INSTANCE.start(getApplicationContext());
+            com.lxwalnut.music.mobile.carwith.KeepAliveService.Companion.start(this);
+            com.lxwalnut.music.mobile.carwith.CarWithVoice.INSTANCE.handle(this, getIntent());
+        }
         setupEdgeToEdge();
+        if (BuildConfig.CARWITH_ENABLED && BuildConfig.CARWITH_KUWO) {
+            setupActiveWindowReporting();
+        }
+    }
+
+    private int lastReportedWinW = -1;
+    private int lastReportedWinH = -1;
+    private int lastReportedDisplayId = -1;
+
+    /**
+     * CarWith runs this Activity on a virtual display while RN's Dimensions keep
+     * reporting the phone screen. Report the real window geometry (and which
+     * display it is on) to JS on every layout change so the UI can pick the
+     * landscape layout while projected and restore the phone layout afterwards.
+     */
+    private void setupActiveWindowReporting() {
+        View decor = getWindow().getDecorView();
+        decor.addOnLayoutChangeListener((v, left, top, right, bottom,
+                oldLeft, oldTop, oldRight, oldBottom) -> {
+            int w = right - left;
+            int h = bottom - top;
+            if (w <= 0 || h <= 0) return;
+            android.view.Display display = v.getDisplay();
+            int displayId = display == null
+                ? android.view.Display.DEFAULT_DISPLAY : display.getDisplayId();
+            if (w == lastReportedWinW && h == lastReportedWinH && displayId == lastReportedDisplayId) {
+                return;
+            }
+            lastReportedWinW = w;
+            lastReportedWinH = h;
+            lastReportedDisplayId = displayId;
+            float scale = getResources().getDisplayMetrics().density;
+            com.lxwalnut.music.mobile.carwith.CarWithBridge.INSTANCE.init(this);
+            com.lxwalnut.music.mobile.carwith.CarWithBridge.INSTANCE
+                .emitActiveWindow(w, h, scale, displayId);
+        });
     }
+
     @Override
     protected void onResume() {
         super.onResume();
+        com.lxwalnut.music.mobile.carwith.CarWithBridge.INSTANCE.setAppForeground(true);
         android.util.Log.i("LX_LIFECYCLE", "MainActivity onResume task=" + getTaskId());
     }
 
     @Override
     protected void onPause() {
         android.util.Log.i("LX_LIFECYCLE", "MainActivity onPause task=" + getTaskId());
+        com.lxwalnut.music.mobile.carwith.CarWithBridge.INSTANCE.setAppForeground(false);
         super.onPause();
     }
     @Override
@@ -84,6 +131,9 @@ public class MainActivity extends NavigationActivity {
         intent = normalizeSharedFileIntent(intent);
         super.onNewIntent(intent);
         setIntent(intent);
+        if (BuildConfig.CARWITH_ENABLED && BuildConfig.CARWITH_KUWO) {
+            com.lxwalnut.music.mobile.carwith.CarWithVoice.INSTANCE.handle(this, intent);
+        }
         forwardIntentToReactNative(intent);
     }
 
diff --git a/android/app/src/main/java/com/lxwalnut/music/mobile/MainApplication.java b/android/app/src/main/java/com/lxwalnut/music/mobile/MainApplication.java
index 15ed126..d03bdaa 100644
--- a/android/app/src/main/java/com/lxwalnut/music/mobile/MainApplication.java
+++ b/android/app/src/main/java/com/lxwalnut/music/mobile/MainApplication.java
@@ -10,6 +10,7 @@ import com.reactnativenavigation.react.NavigationReactNativeHost;
 import java.util.List;
 
 import com.lxwalnut.music.mobile.cache.CachePackage;
+import com.lxwalnut.music.mobile.carwith.CarWithPackage;
 import com.lxwalnut.music.mobile.crypto.CryptoPackage;
 import com.lxwalnut.music.mobile.lyric.LyricPackage;
 import com.lxwalnut.music.mobile.mediaStore.MediaStorePackage;
@@ -55,6 +56,7 @@ public class MainApplication extends NavigationApplication {
           packages.add(new FontPackage());
           packages.add(new BlurBackdropPackage());
           packages.add(new LiquidGlassPackage());
+          packages.add(new CarWithPackage());
           return packages;
         }
 
diff --git a/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithBridge.kt b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithBridge.kt
new file mode 100644
index 0000000..ce35a81
--- /dev/null
+++ b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithBridge.kt
@@ -0,0 +1,816 @@
+package com.lxwalnut.music.mobile.carwith
+
+import android.content.Context
+import android.os.Bundle
+import android.os.Handler
+import android.os.IBinder
+import android.os.Looper
+import android.os.Parcel
+import android.os.SystemClock
+import android.util.Log
+import com.facebook.react.ReactApplication
+import com.lxwalnut.music.mobile.BuildConfig
+import com.facebook.react.bridge.Arguments
+import com.facebook.react.bridge.ReactContext
+import com.facebook.react.modules.core.DeviceEventManagerModule
+import org.json.JSONArray
+import org.json.JSONObject
+import java.io.File
+import java.text.SimpleDateFormat
+import java.util.Date
+import java.util.Locale
+import java.util.concurrent.CopyOnWriteArrayList
+
+/**
+ * Shared state for the CarWith bridge.
+ *
+ * The JS side owns the music data model and writes QQ-shaped snapshots to
+ * filesDir/carwith. The native side only speaks the QQ Binder contract, pages
+ * the snapshots and forwards playback commands to JS (or to the UI as a
+ * fallback when JS is not running yet).
+ */
+object CarWithBridge {
+  private const val TAG = "CarWith"
+  private const val LOG_FILE = "carwith.log"
+  private const val MAX_LOG_BYTES = 256 * 1024L
+  private const val SNAPSHOT_DIR = "carwith"
+  private const val PENDING_COMMAND_FILE = "pending_command.json"
+  private const val PENDING_COMMANDS_FILE = "pending_commands.json"
+  private const val MAX_PENDING_COMMANDS = 32
+  private const val WAKE_THROTTLE_MS = 8_000L
+  private const val BROWSE_WAKE_THROTTLE_MS = 10_000L
+  private const val RECONNECT_THROTTLE_MS = 3_000L
+  private const val HEADLESS_FALLBACK_MS = 30_000L
+  private const val FOLDER_PREFETCH_TIMEOUT_MS = 25_000L
+
+  private const val EVENT_DESCRIPTOR =
+    "com.tencent.qqmusic.third.api.contract.IQQMusicApiEventListener"
+  private const val TX_EVENT_ON = 1
+
+  private var appContext: Context? = null
+  private val mainHandler = Handler(Looper.getMainLooper())
+  private val eventListeners = CopyOnWriteArrayList<IBinder>()
+  private val eventNames = CopyOnWriteArrayList<String>()
+  private val writeLock = Any()
+
+  @Volatile private var jsReady = false
+  // Negative seeds: elapsedRealtime() is small right after boot and the first
+  // request must never be swallowed by the throttle.
+  @Volatile private var lastWakeAt = -WAKE_THROTTLE_MS
+  @Volatile private var lastBrowseWakeAt = -BROWSE_WAKE_THROTTLE_MS
+  @Volatile private var lastPlayCommandAt = 0L
+  @Volatile private var headlessBooting = false
+  @Volatile private var headlessBootAt = 0L
+  @Volatile private var headlessRetries = 0
+  @Volatile private var lastCarConnectedAt = 0L
+  // Seeds the keep-alive idle timer at process start; every car request, boot,
+  // visible UI or connected car display refreshes it.
+  @Volatile private var lastActivityAt = SystemClock.elapsedRealtime()
+  @Volatile private var appForeground = false
+
+  private const val BOOT_STALE_MS = 18_000L
+  private const val MAX_HEADLESS_RETRIES = 2
+
+  private val headlessFallback = Runnable {
+    if (jsReady) return@Runnable
+    log("headless", "js not ready after ${HEADLESS_FALLBACK_MS}ms, fallback to UI")
+    headlessBooting = false
+    launchMainActivity()
+  }
+
+  /**
+   * A boot request that never reaches JS (service start rejected, runtime died
+   * during init) used to pin headlessBooting forever, so every later car tap
+   * was queued and nobody ever consumed it. Retry, then fall back to the UI.
+   */
+  private val headlessWatchdog = Runnable {
+    if (jsReady) {
+      headlessBooting = false
+      return@Runnable
+    }
+    log("headless", "boot silent after ${BOOT_STALE_MS}ms retries=$headlessRetries")
+    headlessBooting = false
+    if (headlessRetries < MAX_HEADLESS_RETRIES) {
+      headlessRetries++
+      val pendingPlay = pendingPlaybackQueued()
+      startHeadlessBoot(fallbackToUi = pendingPlay, warmPlayer = pendingPlay)
+      return@Runnable
+    }
+    if (pendingPlaybackQueued()) {
+      log("headless", "giving up headless, opening UI for pending play")
+      launchMainActivity()
+    }
+  }
+
+  private class PendingReply(
+    val kind: String,
+    val folderId: String,
+    val folderType: Int,
+    val page: Int,
+    val callback: IBinder,
+  )
+
+  private val pendingReplies = LinkedHashMap<String, MutableList<PendingReply>>()
+  private val pendingTimeouts = HashMap<String, Runnable>()
+
+  fun init(context: Context) {
+    if (appContext != null) return
+    appContext = context.applicationContext
+    touch()
+    log("build", if (BuildConfig.CARWITH_ENABLED) "carwith" else "normal")
+  }
+
+  fun context(): Context? = appContext
+
+  /** Marks car-side activity for the keep-alive idle timer. */
+  fun touch() {
+    lastActivityAt = SystemClock.elapsedRealtime()
+  }
+
+  fun lastActivityElapsedMs(): Long = SystemClock.elapsedRealtime() - lastActivityAt
+
+  fun isAppForeground(): Boolean = appForeground
+
+  fun setAppForeground(foreground: Boolean) {
+    appForeground = foreground
+    if (foreground) touch()
+  }
+
+  fun isHeadlessBooting(): Boolean = headlessBooting
+
+  // ---- files -------------------------------------------------------------
+
+  private fun dir(context: Context): File =
+    File(context.filesDir, SNAPSHOT_DIR).apply { mkdirs() }
+
+  fun writeJson(name: String, json: String) {
+    val context = appContext ?: return
+    val file = File(dir(context), "$name.json")
+    val tmp = File(dir(context), "$name.json.tmp")
+    val trimmed = json.trim()
+    try {
+      if (trimmed == "null" || trimmed.isEmpty()) {
+        if (file.exists()) file.delete()
+        return
+      }
+      // Validate before replacing the previous good snapshot. An invalid
+      // payload must never leave the car UI with an empty folder.
+      if (trimmed.startsWith("[")) JSONArray(trimmed) else JSONObject(trimmed)
+      tmp.writeText(trimmed)
+      if (!tmp.renameTo(file)) {
+        file.writeText(trimmed)
+        tmp.delete()
+      }
+    } catch (e: Exception) {
+      log("file", "write $name failed: ${e.message}")
+      tmp.delete()
+    }
+  }
+
+  fun readFileText(name: String): String? {
+    val context = appContext ?: return null
+    return runCatching {
+      val file = File(dir(context), "$name.json")
+      if (file.exists()) file.readText() else null
+    }.getOrNull()
+  }
+
+  fun readSnapshot(): JSONObject? =
+    runCatching { readFileText("snapshot")?.let { JSONObject(it) } }.getOrNull()
+
+  fun readQueue(): JSONArray =
+    runCatching { readFileText("queue")?.let { JSONArray(it) } }.getOrNull() ?: JSONArray()
+
+  fun readCurrent(): JSONObject? =
+    runCatching {
+      val text = readFileText("current")?.trim()
+      if (text.isNullOrEmpty() || text == "null") null else JSONObject(text)
+    }.getOrNull()
+
+  fun readRefs(): String? = readFileText("refs")
+
+  // ---- play mode / favourites (answered while JS sleeps) ------------------
+
+  fun readPlayMode(): Int {
+    val text = readFileText("playmode") ?: return 0
+    return runCatching { JSONObject(text).optInt("mode", 0) }.getOrDefault(0).coerceIn(0, 2)
+  }
+
+  fun writePlayMode(mode: Int) {
+    writeJson("playmode", JSONObject().put("mode", mode.coerceIn(0, 2)).toString())
+  }
+
+  fun readFavorites(): JSONObject? =
+    runCatching { readFileText("favorites")?.let { JSONObject(it) } }.getOrNull()
+
+  private fun jsonStringSet(source: JSONObject?, key: String): MutableSet<String> {
+    val out = linkedSetOf<String>()
+    val array = source?.optJSONArray(key) ?: return out
+    for (i in 0 until array.length()) {
+      val value = array.optString(i).trim()
+      if (value.isNotEmpty()) out.add(value)
+    }
+    return out
+  }
+
+  fun favoriteTokens(): Set<String> = jsonStringSet(readFavorites(), "tokens")
+
+  fun favoritePaths(): Set<String> = jsonStringSet(readFavorites(), "paths")
+
+  /**
+   * The car may query isFavourite immediately after add/remove, before JS has
+   * written the updated LOVE list. Apply the same change optimistically so the
+   * heart does not flicker back; JS rewrites the file once it syncs.
+   */
+  fun updateFavoriteCache(add: Boolean, tokens: List<String>, paths: List<String>) {
+    if (tokens.isEmpty() && paths.isEmpty()) return
+    synchronized(writeLock) {
+      val current = readFavorites() ?: JSONObject()
+      val tokenSet = jsonStringSet(current, "tokens")
+      val pathSet = jsonStringSet(current, "paths")
+      for (value in tokens) {
+        val text = value.trim()
+        if (text.isEmpty()) continue
+        if (add) tokenSet.add(text) else tokenSet.remove(text)
+      }
+      for (value in paths) {
+        val text = value.trim()
+        if (text.isEmpty()) continue
+        if (add) {
+          pathSet.add(text)
+          tokenSet.add(text)
+        } else {
+          pathSet.remove(text)
+          tokenSet.remove(text)
+        }
+      }
+      val payload = JSONObject()
+        .put("tokens", JSONArray(tokenSet.toList()))
+        .put("paths", JSONArray(pathSet.toList()))
+        .put("updatedAt", System.currentTimeMillis())
+      writeJson("favorites", payload.toString())
+    }
+  }
+
+  /**
+   * Commands are appended, never overwritten: a voice request can arrive as
+   * several binder calls (choose track, set mode, play) before the JS runtime
+   * is ready. The single-slot file used to lose all but the last one.
+   */
+  fun queuePendingCommand(cmd: String, argsJson: String, source: String) {
+    val context = appContext ?: return
+    val payload = JSONObject().apply {
+      put("cmd", cmd)
+      put("args", runCatching { JSONObject(argsJson) }.getOrDefault(JSONObject()))
+      put("source", source)
+      put("ts", System.currentTimeMillis())
+    }
+    val total = synchronized(writeLock) {
+      val file = File(dir(context), PENDING_COMMANDS_FILE)
+      val list = runCatching {
+        if (file.exists()) JSONArray(file.readText()) else JSONArray()
+      }.getOrDefault(JSONArray())
+      val legacy = File(dir(context), PENDING_COMMAND_FILE)
+      if (legacy.exists()) {
+        runCatching { list.put(JSONObject(legacy.readText())) }
+        legacy.delete()
+      }
+      list.put(payload)
+      while (list.length() > MAX_PENDING_COMMANDS) list.remove(0)
+      runCatching { file.writeText(list.toString()) }
+      list.length()
+    }
+    log("pending", "queued $cmd from=$source total=$total")
+  }
+
+  /**
+   * Called by JS once its listeners are registered: atomically marks the JS
+   * side ready and hands over every command queued while the runtime booted.
+   */
+  fun activateJs(): String {
+    touch()
+    val context = appContext ?: return "[]"
+    val text = synchronized(writeLock) {
+      jsReady = true
+      headlessBooting = false
+      headlessRetries = 0
+      val file = File(dir(context), PENDING_COMMANDS_FILE)
+      val list = runCatching {
+        if (file.exists()) JSONArray(file.readText()) else JSONArray()
+      }.getOrDefault(JSONArray())
+      val legacy = File(dir(context), PENDING_COMMAND_FILE)
+      if (legacy.exists()) {
+        runCatching { list.put(JSONObject(legacy.readText())) }
+        legacy.delete()
+      }
+      file.delete()
+      list.toString()
+    }
+    mainHandler.removeCallbacks(headlessFallback)
+    mainHandler.removeCallbacks(headlessWatchdog)
+    val count = runCatching { JSONArray(text).length() }.getOrDefault(0)
+    log("js", "ready pending=$count")
+    schedulePendingReplay()
+    return text
+  }
+
+  /** True when a queued command still expects audio to start. */
+  private fun pendingPlaybackQueued(): Boolean {
+    val text = readFileText("pending_commands") ?: return false
+    return runCatching {
+      val list = JSONArray(text)
+      (0 until list.length()).any { isPlaybackCommand(list.optJSONObject(it)?.optString("cmd") ?: "") }
+    }.getOrDefault(false)
+  }
+
+  /**
+   * Browsing requests that were parked while JS did not exist. JS registers
+   * its listeners before calling activateJs, but the original CarWithNeedFolder
+   * emit had no runtime to reach. Replay once the runtime is up; JS dedupes
+   * by folder so the two passes are harmless.
+   */
+  private fun schedulePendingReplay() {
+    mainHandler.postDelayed({ replayPendingReplies() }, 300)
+    mainHandler.postDelayed({ replayPendingReplies() }, 2_500)
+  }
+
+  private fun replayPendingReplies() {
+    val pending = ArrayList<PendingReply>()
+    synchronized(pendingReplies) {
+      for (replies in pendingReplies.values) {
+        replies.firstOrNull()?.let { pending.add(it) }
+      }
+    }
+    if (pending.isEmpty()) return
+    for (reply in pending) emitNeedFolder(reply)
+    log("defer", "replay pending=${pending.size}")
+  }
+
+  private fun emitNeedFolder(reply: PendingReply) {
+    emit(
+      "CarWithNeedFolder",
+      JSONObject().apply {
+        put("folderId", reply.folderId)
+        put("folderType", reply.folderType)
+        put("kind", reply.kind)
+      }.toString()
+    )
+  }
+
+  /** JSON list of replies currently parked, consumed by the headless boot. */
+  fun pendingFolderJson(): String {
+    val array = JSONArray()
+    synchronized(pendingReplies) {
+      for (replies in pendingReplies.values) {
+        val first = replies.firstOrNull() ?: continue
+        array.put(
+          JSONObject().apply {
+            put("folderId", first.folderId)
+            put("folderType", first.folderType)
+            put("kind", first.kind)
+          }
+        )
+      }
+    }
+    return array.toString()
+  }
+
+  fun clearPendingCommand() {
+    appContext?.let {
+      runCatching { File(dir(it), PENDING_COMMAND_FILE).delete() }
+      runCatching { File(dir(it), PENDING_COMMANDS_FILE).delete() }
+    }
+  }
+
+  // ---- React Native bridge ----------------------------------------------
+
+  private fun reactContext(): ReactContext? {
+    val context = appContext ?: return null
+    return runCatching {
+      (context as? ReactApplication)?.reactNativeHost?.reactInstanceManager?.currentReactContext
+    }.getOrNull()
+  }
+
+  fun hasReactContext(): Boolean = reactContext() != null
+
+  private fun emit(name: String, payloadJson: String) {
+    val context = reactContext() ?: return
+    val map = Arguments.createMap()
+    map.putString("payload", payloadJson)
+    mainHandler.post {
+      runCatching {
+        context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
+          .emit(name, map)
+      }.onFailure { Log.w(TAG, "emit $name failed: ${it.message}") }
+    }
+  }
+
+  fun dispatchCommand(cmd: String, args: Bundle?) {
+    touch()
+    val argsJson = runCatching { argsToJson(args) }.getOrDefault("{}")
+    if (isPlaybackCommand(cmd)) lastPlayCommandAt = SystemClock.elapsedRealtime()
+    val context = reactContext()
+    if (context == null) jsReady = false
+    if (context == null || !jsReady) {
+      log("command", "$cmd queued (${if (context == null) "no-js" else "boot"}) args=${argsJson.take(300)}")
+      queuePendingCommand(cmd, argsJson, "carwith")
+      // A runtime that exists but never reported ready (failed or stuck boot)
+      // must be woken too, otherwise a car tap sits in the queue forever.
+      if (isPlaybackCommand(cmd)) wakeForPlayback()
+      else if (isFavoriteCommand(cmd)) wakeForBrowsing()
+      return
+    }
+    emit(
+      "CarWithCommand",
+      JSONObject().apply {
+        put("cmd", cmd)
+        put("args", runCatching { JSONObject(argsJson) }.getOrDefault(JSONObject()))
+      }.toString()
+    )
+    log("command", "$cmd -> js args=${argsJson.take(300)}")
+  }
+
+  fun deliverDeepLink(url: String) {
+    touch()
+    log("deeplink", url.take(240))
+    lastPlayCommandAt = SystemClock.elapsedRealtime()
+    val context = reactContext()
+    if (context == null) jsReady = false
+    if (context != null && jsReady) {
+      emit("CarWithDeepLink", JSONObject().put("url", url).toString())
+      return
+    }
+    queuePendingCommand("deepLink", JSONObject().put("url", url).toString(), "entry")
+    wakeForPlayback()
+  }
+
+  /** Coalesces the burst of wake-ups a single voice request produces. */
+  private fun wakeForPlayback() {
+    val now = SystemClock.elapsedRealtime()
+    if (now - lastWakeAt < WAKE_THROTTLE_MS) return
+    lastWakeAt = now
+    // A fresh request deserves a fresh retry budget, even if an earlier boot gave up.
+    headlessRetries = 0
+    startHeadlessBoot(warmPlayer = true)
+  }
+
+  /**
+   * The car page was (re)opened. After the idle exit the runtime may be gone,
+   * or it may still be alive with its player service already stopped. Always
+   * run one headless pass: it thaws a frozen JS thread, refreshes the player
+   * and drains anything that was queued while no runtime existed. Browsing
+   * alone must not start the music service, so the player is only warmed when
+   * a playback command is waiting.
+   */
+  fun onCarConnected() {
+    touch()
+    val context = appContext ?: return
+    KeepAliveService.start(context)
+    val now = SystemClock.elapsedRealtime()
+    if (now - lastCarConnectedAt < RECONNECT_THROTTLE_MS) return
+    lastCarConnectedAt = now
+    log("headless", "car connected js=$jsReady, refresh runtime")
+    if (jsReady) emit("CarWithReconnect", "{}")
+    startHeadlessBoot(
+      fallbackToUi = false,
+      force = true,
+      warmPlayer = pendingPlaybackQueued() || playedRecently(60_000L),
+    )
+  }
+
+  /**
+   * Browsing must never pop the UI: the user is looking at the car screen.
+   * A headless boot builds the snapshot; if it cannot start, the parked reply
+   * falls back to whatever is on disk when its timeout expires.
+   */
+  fun wakeForBrowsing() {
+    val now = SystemClock.elapsedRealtime()
+    if (now - lastBrowseWakeAt < BROWSE_WAKE_THROTTLE_MS) return
+    lastBrowseWakeAt = now
+    log("headless", "browse wake")
+    startHeadlessBoot(false)
+  }
+
+  /**
+   * Boots JS without an Activity. Playback wake-ups arm a MainActivity
+   * fallback so a voice request is never lost; browsing passes
+   * [fallbackToUi] = false and stays headless.
+   */
+  fun startHeadlessBoot(
+    fallbackToUi: Boolean = true,
+    force: Boolean = false,
+    warmPlayer: Boolean = false,
+  ) {
+    touch()
+    val context = appContext ?: return
+    /*
+      jsReady is only cleared by activateJs/dispatch when the React context is
+      missing at that moment. A runtime that died later leaves the flag true,
+      and the early return would then skip every wake-up: the "everything is
+      silent after the idle exit" state. Require a live context as well.
+    */
+    if (jsReady && !hasReactContext()) {
+      jsReady = false
+      log("headless", "js flag stale (no react context), rebooting")
+    }
+    if (jsReady && !force) {
+      headlessBooting = false
+      return
+    }
+    val now = SystemClock.elapsedRealtime()
+    if (headlessBooting && now - headlessBootAt < BOOT_STALE_MS) {
+      log("headless", "boot already running age=${now - headlessBootAt}ms")
+      if (fallbackToUi) armHeadlessFallback()
+      return
+    }
+    if (headlessBooting) log("headless", "previous boot never reported ready, retrying")
+    headlessBooting = true
+    headlessBootAt = now
+    log("headless", "boot requested uiFallback=$fallbackToUi force=$force warm=$warmPlayer")
+    KeepAliveService.start(context)
+    CarWithHeadlessService.start(context, warmPlayer)
+    mainHandler.removeCallbacks(headlessWatchdog)
+    mainHandler.postDelayed(headlessWatchdog, BOOT_STALE_MS)
+    if (fallbackToUi) armHeadlessFallback()
+  }
+
+  private fun armHeadlessFallback() {
+    mainHandler.removeCallbacks(headlessFallback)
+    mainHandler.postDelayed(headlessFallback, HEADLESS_FALLBACK_MS)
+  }
+
+  /** True when a playback command arrived within [windowMs]. */
+  fun playedRecently(windowMs: Long): Boolean {
+    val at = lastPlayCommandAt
+    return at > 0 && SystemClock.elapsedRealtime() - at < windowMs
+  }
+
+  /** True when a playback command arrived at or after [since]. */
+  fun playCommandSince(since: Long): Boolean {
+    val at = lastPlayCommandAt
+    return at > 0 && at >= since
+  }
+
+  fun launchMainActivity() {
+    val context = appContext ?: return
+    runCatching {
+      // No data URI on purpose: the app's Linking handler would parse it and
+      // pop an error dialog. The pending command file is the only payload.
+      val intent = android.content.Intent()
+      intent.setClassName(
+        context.packageName,
+        "com.lxwalnut.music.mobile.MainActivity"
+      )
+      intent.addFlags(
+        android.content.Intent.FLAG_ACTIVITY_NEW_TASK or
+          android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP
+      )
+      context.startActivity(intent)
+      log("wake", "started MainActivity")
+    }.onFailure { log("wake", "startActivity failed: ${it.message}") }
+  }
+
+  /**
+   * Only commands that have to start audio wake the UI. Pause/skip have nothing
+   * to act on once the JS runtime (and with it the player) is gone.
+   */
+  private fun isPlaybackCommand(cmd: String): Boolean =
+    cmd.startsWith("playSong") ||
+      cmd == "playFolderType" ||
+      cmd == "playFolder" ||
+      cmd == "playMusic" ||
+      cmd == "resumeMusic" ||
+      cmd == "playKeyword" ||
+      cmd == "playArtist" ||
+      cmd == "togglePlay"
+
+  /** Heart taps must still reach JS when the runtime is asleep, but headless. */
+  private fun isFavoriteCommand(cmd: String): Boolean {
+    val lower = cmd.lowercase()
+    if (lower.contains("isfav") || lower.contains("isfavourite") || lower.contains("isfavorite")) {
+      return false
+    }
+    return lower.contains("favourite") || lower.contains("favorite")
+  }
+
+  // ---- deferred folder/song replies -------------------------------------
+
+  fun deferReply(
+    kind: String,
+    folderId: String,
+    folderType: Int,
+    page: Int,
+    callback: IBinder?,
+  ): Boolean {
+    if (callback == null || appContext == null) return false
+    // A missing JS runtime is exactly the cold-start case browsing has to
+    // support: park the reply first, then boot headlessly.
+    val context = reactContext()
+    if (context == null) jsReady = false
+    val key = "$folderId|$folderType"
+    val reply = PendingReply(kind, folderId, folderType, page, callback)
+    synchronized(pendingReplies) {
+      pendingReplies.getOrPut(key) { ArrayList() }.add(reply)
+    }
+    if (context == null) {
+      wakeForBrowsing()
+    } else if (jsReady) {
+      emitNeedFolder(reply)
+    }
+    // else: an Activity booted JS and it is still initializing; activateJs
+    // replays every parked request once the listeners are registered.
+    val timeout = Runnable {
+      log("defer", "timeout $key")
+      completeReplies(key)
+    }
+    synchronized(pendingTimeouts) {
+      pendingTimeouts.remove(key)?.let { mainHandler.removeCallbacks(it) }
+      pendingTimeouts[key] = timeout
+    }
+    mainHandler.postDelayed(timeout, FOLDER_PREFETCH_TIMEOUT_MS)
+    log("defer", "wait $kind $key js=${context != null && jsReady}")
+    return true
+  }
+
+  fun folderReady(folderId: String, folderType: Int) {
+    completeReplies("$folderId|$folderType")
+  }
+
+  private fun completeReplies(key: String) {
+    val replies = synchronized(pendingReplies) { pendingReplies.remove(key) } ?: return
+    synchronized(pendingTimeouts) {
+      pendingTimeouts.remove(key)?.let { mainHandler.removeCallbacks(it) }
+    }
+    for (reply in replies) {
+      val data = if (reply.kind == "folder") {
+        CarWithSnapshot.folders(reply.folderId, reply.folderType, reply.page)
+      } else {
+        CarWithSnapshot.songs(reply.folderId, reply.folderType, reply.page)
+      }
+      val bundle = Bundle().apply {
+        putInt("code", 0)
+        putString("data", data.first.toString())
+        putBoolean("hasMore", data.second)
+      }
+      sendReturn(reply.callback, bundle)
+    }
+    log("defer", "answered $key n=${replies.size}")
+  }
+
+  // ---- QQ event listeners ------------------------------------------------
+
+  fun addEventListener(listener: IBinder?, events: List<String>?) {
+    if (listener == null) return
+    if (eventListeners.none { it === listener }) eventListeners.add(listener)
+    events?.forEach { name ->
+      if (name.isNotEmpty() && eventNames.none { it == name }) eventNames.add(name)
+    }
+  }
+
+  fun removeEventListener(listener: IBinder?) {
+    if (listener == null) return
+    eventListeners.removeAll { it === listener }
+  }
+
+  fun pushEvent(name: String, bundle: Bundle? = null): String {
+    eventListeners.removeAll { !it.isBinderAlive }
+    val targets = eventListeners.toList()
+    if (targets.isEmpty()) {
+      log("event", "push $name no listener")
+      return "no-listener"
+    }
+    var sent = 0
+    var failed = 0
+    for (listener in targets) {
+      runCatching {
+        val out = Parcel.obtain()
+        out.writeInterfaceToken(EVENT_DESCRIPTOR)
+        out.writeString(name)
+        if (bundle == null) {
+          out.writeInt(0)
+        } else {
+          out.writeInt(1)
+          bundle.writeToParcel(out, 0)
+        }
+        listener.transact(TX_EVENT_ON, out, null, IBinder.FLAG_ONEWAY)
+        out.recycle()
+      }.onSuccess { sent++ }.onFailure {
+        failed++
+        log("event", "push $name failed: ${it.message}")
+      }
+    }
+    log("event", "push $name sent=$sent failed=$failed")
+    return "sent=$sent failed=$failed"
+  }
+
+  // ---- disconnect / theme ------------------------------------------------
+
+  fun onCarWithDisconnected() {
+    log("disconnect", "CarWith display gone")
+    emit("CarWithDisconnected", "{}")
+    // Best effort: the car teardown may re-send PLAY to the media session.
+    // JS pauses as well; this native key event covers the case where JS is
+    // between isolates (MediaService keeps the session alive).
+    runCatching {
+      val context = appContext ?: return@runCatching
+      val audio = context.getSystemService(Context.AUDIO_SERVICE) as android.media.AudioManager
+      val down = android.view.KeyEvent(
+        android.view.KeyEvent.ACTION_DOWN,
+        android.view.KeyEvent.KEYCODE_MEDIA_PAUSE
+      )
+      audio.dispatchMediaKeyEvent(down)
+    }.onFailure { log("disconnect", "media pause failed: ${it.message}") }
+  }
+
+  /**
+   * Real window geometry of the visible Activity. RN's Dimensions module always
+   * reads the default (phone) display, so when CarWith projects the Activity onto
+   * its virtual display JS has no way to learn the car window size. MainActivity
+   * reports it here on every layout change; JS uses it to pick the landscape UI.
+   */
+  fun emitActiveWindow(widthPx: Int, heightPx: Int, scale: Float, displayId: Int) {
+    if (appContext == null) return
+    emit(
+      "ActiveWindowChanged",
+      JSONObject().apply {
+        put("width", widthPx)
+        put("height", heightPx)
+        put("scale", scale.toDouble())
+        put("displayId", displayId)
+      }.toString()
+    )
+  }
+
+  fun onNightModeChanged(mode: Int) {
+    log("theme", "ucar_night_mode=$mode")
+    emit("CarWithNightMode", JSONObject().put("mode", mode).toString())
+  }
+
+  /** Connect edge of the CarWith virtual display (Kuwo theme-follow). */
+  fun onCarWithConnected(mode: Int) {
+    log("connect", "CarWith display up night=$mode")
+    emit("CarWithConnected", JSONObject().put("mode", mode).toString())
+  }
+
+  // ---- logging -----------------------------------------------------------
+
+  fun log(event: String, detail: String) {
+    val line = "$event $detail"
+    Log.i(TAG, line)
+    val context = appContext ?: return
+    runCatching {
+      val stamped = "${SimpleDateFormat("MM-dd HH:mm:ss.SSS", Locale.US).format(Date())} $line\n"
+      synchronized(writeLock) {
+        val files = listOfNotNull(
+          File(context.filesDir, LOG_FILE),
+          // Reachable over MTP / file managers without root; useful on device.
+          context.getExternalFilesDir(null)?.let { File(it, LOG_FILE) },
+        )
+        for (file in files) {
+          file.appendText(stamped)
+          if (file.length() > MAX_LOG_BYTES) {
+            val lines = file.readLines()
+            file.writeText(lines.takeLast(600).joinToString("\n") + "\n")
+          }
+        }
+      }
+    }
+  }
+
+  // ---- AIDL helpers ------------------------------------------------------
+
+  fun sendReturn(callback: IBinder?, bundle: Bundle) {
+    if (callback == null) return
+    runCatching {
+      val out = Parcel.obtain()
+      out.writeInterfaceToken(
+        "com.tencent.qqmusic.third.api.contract.IQQMusicApiCallback"
+      )
+      out.writeInt(1)
+      bundle.writeToParcel(out, 0)
+      callback.transact(1, out, null, IBinder.FLAG_ONEWAY)
+      out.recycle()
+    }.onFailure { log("callback", "onReturn failed: ${it.message}") }
+  }
+
+  private fun argsToJson(args: Bundle?): String {
+    val obj = JSONObject()
+    if (args == null) return obj.toString()
+    for (key in args.keySet()) {
+      val value = runCatching { args.get(key) }.getOrNull()
+      when (value) {
+        null -> obj.put(key, JSONObject.NULL)
+        is String -> obj.put(key, value)
+        is Int -> obj.put(key, value)
+        is Long -> obj.put(key, value)
+        is Boolean -> obj.put(key, value)
+        is Double -> obj.put(key, value)
+        is Float -> obj.put(key, value)
+        is Collection<*> -> obj.put(key, JSONArray(value))
+        is Array<*> -> obj.put(key, JSONArray(value.toList()))
+        else -> obj.put(key, value.toString())
+      }
+    }
+    return obj.toString()
+  }
+}
diff --git a/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithDisplayMonitor.kt b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithDisplayMonitor.kt
new file mode 100644
index 0000000..0d3f6ff
--- /dev/null
+++ b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithDisplayMonitor.kt
@@ -0,0 +1,96 @@
+package com.lxwalnut.music.mobile.carwith
+
+import android.content.Context
+import android.database.ContentObserver
+import android.hardware.display.DisplayManager
+import android.os.Handler
+import android.os.Looper
+import android.provider.Settings
+import android.view.Display
+import com.guichaguri.trackplayer.service.PlaybackStatus
+import com.lxwalnut.music.mobile.BuildConfig
+
+/**
+ * Detects the CarWith virtual display and the car's day/night setting.
+ *
+ * Disconnect behaviour: the car tears down its virtual display right before it
+ * hands audio back to the phone. We pause (JS) and try a media-key pause
+ * (native) on the connected -> disconnected edge.
+ */
+object CarWithDisplayMonitor {
+  private const val TAG = "CarWithDisplayMonitor"
+  private var started = false
+  private var hadCarDisplay = false
+  private var appContext: Context? = null
+  private val handler = Handler(Looper.getMainLooper())
+
+  /** True while the CarWith virtual display is attached (car page visible). */
+  fun isCarDisplayPresent(): Boolean = hadCarDisplay
+
+  /** Current car day/night value: 1 = dark, 0 = light, -1 = unknown. */
+  fun nightMode(): Int = appContext?.let { readNightMode(it) } ?: -1
+
+  fun start(context: Context) {
+    if (started) return
+    started = true
+    val app = context.applicationContext
+    appContext = app
+    runCatching {
+      val manager = app.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager
+      hadCarDisplay = carDisplayCount(manager) > 0
+      PlaybackStatus.carVisible = hadCarDisplay
+      manager.registerDisplayListener(object : DisplayManager.DisplayListener {
+        override fun onDisplayAdded(displayId: Int) {
+          update(manager)
+        }
+
+        override fun onDisplayRemoved(displayId: Int) {
+          update(manager)
+        }
+
+        override fun onDisplayChanged(displayId: Int) = Unit
+      }, handler)
+      CarWithBridge.log("display", "watcher started car=$hadCarDisplay")
+    }.onFailure { CarWithBridge.log("display", "start failed: ${it.message}") }
+
+    runCatching {
+      val resolver = app.contentResolver
+      val observer = object : ContentObserver(handler) {
+        override fun onChange(selfChange: Boolean) {
+          CarWithBridge.onNightModeChanged(readNightMode(app))
+        }
+      }
+      resolver.registerContentObserver(
+        Settings.Global.getUriFor("ucar_night_mode"),
+        false,
+        observer
+      )
+      CarWithBridge.log("theme", "ucar_night_mode=${readNightMode(app)}")
+    }.onFailure { CarWithBridge.log("theme", "observer failed: ${it.message}") }
+  }
+
+  private fun update(manager: DisplayManager) {
+    val now = carDisplayCount(manager) > 0
+    PlaybackStatus.carVisible = now
+    if (hadCarDisplay && !now) CarWithBridge.onCarWithDisconnected()
+    // Kuwo theme-follow needs the connect edge too; compile-time constant so
+    // the QQ flavour keeps the 06c behaviour (disconnect edge only).
+    if (BuildConfig.CARWITH_ENABLED && BuildConfig.CARWITH_KUWO && !hadCarDisplay && now) {
+      CarWithBridge.onCarWithConnected(nightMode())
+    }
+    hadCarDisplay = now
+    CarWithBridge.log("display", "car=$now")
+  }
+
+  private fun carDisplayCount(manager: DisplayManager): Int =
+    manager.displays.count { display ->
+      if (display.displayId == Display.DEFAULT_DISPLAY) return@count false
+      val name = display.name?.lowercase() ?: return@count false
+      name.contains("carlink") || name.contains("ucar")
+    }
+
+  private fun readNightMode(context: Context): Int =
+    runCatching {
+      Settings.Global.getInt(context.contentResolver, "ucar_night_mode", -1)
+    }.getOrDefault(-1)
+}
diff --git a/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithEntryActivity.kt b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithEntryActivity.kt
new file mode 100644
index 0000000..16fc538
--- /dev/null
+++ b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithEntryActivity.kt
@@ -0,0 +1,249 @@
+package com.lxwalnut.music.mobile.carwith
+
+import android.app.Activity
+import android.content.Intent
+import android.net.Uri
+import android.os.Bundle
+import android.os.Handler
+import android.os.Looper
+import android.os.SystemClock
+import com.lxwalnut.music.mobile.BuildConfig
+import com.lxwalnut.music.mobile.MainActivity
+
+/**
+ * Invisible entry used by CarWith's "is this app available" probe, by
+ * qqmusicactive:// / musictv:// / qqmusic:// deep links and by the standard
+ * media-search / voice intents.
+ *
+ * In the Kuwo projection build it is also the activity side of the phone music
+ * box protocol: the kuwo-only entry alias advertises cn.kuwo.kwmusicauto.action.*
+ * and Kuwo's own URL schemes exactly like the real cn.kuwo.player app does.
+ *
+ * Playback requests are queued for the JS runtime (woken headlessly). A plain
+ * "open the app" intent, such as the app row in XiaoAi's music card, may open
+ * the UI after a short delay, but only when no playback command is in flight.
+ */
+class CarWithEntryActivity : Activity() {
+
+  private val openUiHandler = Handler(Looper.getMainLooper())
+
+  override fun onCreate(savedInstanceState: Bundle?) {
+    super.onCreate(savedInstanceState)
+    CarWithBridge.init(applicationContext)
+    // Keep the process (and later the media session) alive after a cold
+    // voice-triggered start; best effort on newer Android versions.
+    KeepAliveService.start(applicationContext)
+    if (handleIntent(intent)) finish()
+  }
+
+  /**
+   * singleInstance keeps the activity around for the delayed "open the app"
+   * path; a voice intent arriving in that window used to be delivered here and
+   * dropped. Treat it exactly like a fresh launch.
+   */
+  override fun onNewIntent(intent: Intent?) {
+    super.onNewIntent(intent)
+    if (intent == null) return
+    setIntent(intent)
+    openUiHandler.removeCallbacksAndMessages(null)
+    if (handleIntent(intent)) finish()
+  }
+
+  /** Returns false when a delayed "open the UI" decision owns the finish. */
+  private fun handleIntent(intent: Intent?): Boolean {
+    val action = intent?.action.orEmpty()
+    val data = intent?.dataString.orEmpty()
+    CarWithBridge.log(
+      "intent",
+      "action=$action data=${data.take(300)} " +
+        "comp=${intent?.component?.flattenToShortString() ?: "-"} " +
+        "flags=0x${Integer.toHexString(intent?.flags ?: 0)} " +
+        "extras=${describeExtras(intent?.extras)}"
+    )
+
+    val keyword = CarWithVoice.extractKeyword(intent)
+    val command = intent?.getStringExtra("command") ?: intent?.getStringExtra("cmd")
+
+    when {
+      !keyword.isNullOrEmpty() -> {
+        CarWithBridge.log("search", "keyword=\"$keyword\" from=$action")
+        CarWithBridge.dispatchCommand(
+          "playKeyword",
+          Bundle().apply { putString("keyword", keyword) }
+        )
+      }
+      action == Intent.ACTION_MAIN -> {
+        // Launcher-style launch of the aliased entry (CarWith opens the app
+        // through cn.kuwo.player.activities.EntryActivity). Show the UI unless
+        // a playback command arrives around the same moment.
+        CarWithBridge.log("voice", "warm session for entry launch")
+        CarWithBridge.dispatchCommand("warmPlayer", null)
+        scheduleOpenUi(data)
+        return false
+      }
+      // The phone-side music box protocol (cn.kuwo.kwmusicauto.action.*) is
+      // answered on an Activity by the real Kuwo app, so a tap on the app row of
+      // XiaoAi's card reaches this activity with one of those actions instead of
+      // dying in the resolver. Warm the session and reveal the UI once the
+      // play-command grace passes, which keeps a voice request that also fires
+      // STARTAPP headless. Kuwo only: the qq flavour keeps its v26.12.06c path.
+      BuildConfig.CARWITH_KUWO && action.startsWith(KUWO_ACTION_PREFIX) -> {
+        CarWithBridge.log("voice", "kuwo box action $action, open UI after grace")
+        CarWithBridge.dispatchCommand("warmPlayer", null)
+        scheduleOpenUi(data)
+        return false
+      }
+      // An explicit alias launch with no action at all is the assistant opening
+      // the app itself (the app row in its music card). Used to fall through and
+      // finish without showing anything. Kuwo only, so the qq flavour keeps its
+      // v26.12.06c behaviour unchanged.
+      BuildConfig.CARWITH_KUWO && action.isEmpty() && intent?.component != null -> {
+        CarWithBridge.log("voice", "warm session for explicit entry")
+        CarWithBridge.dispatchCommand("warmPlayer", null)
+        scheduleOpenUi(data)
+        return false
+      }
+      action == Intent.ACTION_VIEW && data.isEmpty() -> {
+        // Explicit component launch without data: the assistant/launcher is
+        // opening the app itself.
+        scheduleOpenUi(data)
+        return false
+      }
+      action == Intent.ACTION_VIEW -> {
+        when {
+          // XiaoAi's app row is an explicit "show the player" tap and is the
+          // only source of this URL, so it can open the UI immediately.
+          isShowPlayView(data) -> {
+            CarWithBridge.log("open", "showPlayView, open UI now")
+            openMainActivity()
+          }
+          isPlainAppLink(data) -> {
+            scheduleOpenUi(data)
+            return false
+          }
+          // Kuwo's own scheme family (kuwo://, kwmusic://, kuwomusic://,
+          // kwapp:// …) is how the phone side opens the player app. A song
+          // payload is already taken by the keyword branch above, so anything
+          // still reaching here is "open the app". Kuwo only: the qq flavour is
+          // untouched.
+          BuildConfig.CARWITH_KUWO && isKuwoFamilyLink(data) -> {
+            CarWithBridge.log("open", "kuwo family link, open UI after grace")
+            scheduleOpenUi(data)
+            return false
+          }
+          else -> CarWithBridge.deliverDeepLink(data)
+        }
+      }
+      action == "android.intent.action.MUSIC_PLAYER" ->
+        CarWithBridge.dispatchCommand("playMusic", Bundle())
+      !command.isNullOrEmpty() ->
+        VoiceCommandReceiver.dispatch(applicationContext, command, intent)
+    }
+    return true
+  }
+
+  /**
+   * XiaoAi fires an "open the music app" intent when playback starts as well as
+   * when the user taps the app row in its card. Opening the UI on the former
+   * would defeat headless playback, so wait briefly and only open the UI when
+   * no playback command arrived around this intent.
+   */
+  private fun scheduleOpenUi(data: String) {
+    val arrivedAt = SystemClock.elapsedRealtime()
+    val label = if (data.isEmpty()) "plain launch" else "app link \"${data.take(120)}\""
+    CarWithBridge.log(
+      "open",
+      "$label, wait ${OPEN_UI_WAIT_MS}ms"
+    )
+    openUiHandler.postDelayed({
+      if (CarWithBridge.playCommandSince(arrivedAt - PLAY_COMMAND_GRACE_MS)) {
+        CarWithBridge.log("open", "playback command nearby, keep headless")
+        finish()
+        return@postDelayed
+      }
+      CarWithBridge.log("open", "no playback command, open UI")
+      openMainActivity()
+      finish()
+    }, OPEN_UI_WAIT_MS)
+  }
+
+  private fun openMainActivity() {
+    runCatching {
+      startActivity(
+        Intent(this, MainActivity::class.java).addFlags(
+          Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
+        )
+      )
+    }.onFailure { CarWithBridge.log("open", "startActivity failed: ${it.message}") }
+  }
+
+  /**
+   * qqmusic://qq.com/other/showPlayView is sent by XiaoAi when the user taps
+   * the app row ("LX-X Music >") in its music card.
+   */
+  private fun isShowPlayView(data: String): Boolean {
+    if (!data.startsWith("qqmusic://", ignoreCase = true)) return false
+    val uri = runCatching { Uri.parse(data) }.getOrNull() ?: return false
+    return uri.path.orEmpty().lowercase().contains("showplayview")
+  }
+
+  /**
+   * qqmusic://home style links (no song payload) are "open the app" requests.
+   * Links carrying a keyword/song stay on the headless playback path.
+   */
+  private fun isPlainAppLink(data: String): Boolean {
+    if (!data.startsWith("qqmusic://", ignoreCase = true)) return false
+    if (RESUME_LINK_RE.containsMatchIn(data)) return false
+    val uri = runCatching { Uri.parse(data) }.getOrNull() ?: return false
+    val host = uri.host.orEmpty().lowercase()
+    if (host.isNotEmpty() && host !in HOME_HOSTS) return false
+    val query = uri.query
+    if (query.isNullOrEmpty()) {
+      return uri.path.isNullOrEmpty() || uri.path == "/"
+    }
+    return query.split("&").none { pair ->
+      pair.substringBefore("=").lowercase() in PLAYBACK_KEYS
+    }
+  }
+
+  /**
+   * Any link in the Kuwo app's own scheme family. The real cn.kuwo.player
+   * manifest declares these on its entry activity (kwmusic, kwflow, kwapp,
+   * kwurl, kwsdk, kwnavi, kwpaymusic, kwunionlogin, jxmboxapp); kuwomusic is the
+   * scheme the phone-side assistant uses for the same purpose.
+   */
+  private fun isKuwoFamilyLink(data: String): Boolean {
+    val sep = data.indexOf("://")
+    if (sep <= 0) return false
+    return data.substring(0, sep).lowercase() in KUWO_SCHEMES
+  }
+
+  /** A voice request may carry the song name in any of several extra keys. */
+  private fun extractKeyword(intent: Intent?): String? =
+    CarWithVoice.extractKeyword(intent)
+
+  private fun describeExtras(extras: Bundle?): String =
+    CarWithVoice.describeExtras(extras)
+
+  private companion object {
+    const val OPEN_UI_WAIT_MS = 1_000L
+    const val PLAY_COMMAND_GRACE_MS = 2_000L
+
+    /** Phone-side Kuwo music-box protocol, answered on an Activity by real Kuwo. */
+    const val KUWO_ACTION_PREFIX = "cn.kuwo.kwmusicauto.action."
+
+    /** Scheme family the real cn.kuwo.player entry activity advertises (lowercase). */
+    val KUWO_SCHEMES = setOf(
+      "kuwo", "kwmusic", "kuwomusic", "kwflow", "kwapp", "kwurl", "kwsdk",
+      "kwnavi", "kwpaymusic", "kwunionlogin", "jxmboxapp",
+      "com.kuwo.kwmusic.kwmusicforkwsing",
+    )
+    val RESUME_LINK_RE = Regex("resumeSong|continueplay", RegexOption.IGNORE_CASE)
+    val HOME_HOSTS = setOf("home", "index", "main", "open", "launch", "root")
+    val PLAYBACK_KEYS = setOf(
+      "p", "action", "search_key", "keyword", "query", "q", "songname", "name",
+      "m0", "m1", "mb", "songmid", "songid", "mid", "id", "song", "songs",
+      "songlist", "playlist",
+    )
+  }
+}
diff --git a/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithHeadlessService.kt b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithHeadlessService.kt
new file mode 100644
index 0000000..85d6157
--- /dev/null
+++ b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithHeadlessService.kt
@@ -0,0 +1,138 @@
+package com.lxwalnut.music.mobile.carwith
+
+import android.app.NotificationChannel
+import android.app.NotificationManager
+import android.content.Context
+import android.content.Intent
+import android.content.pm.ServiceInfo
+import android.os.Build
+import android.os.IBinder
+import androidx.core.app.NotificationCompat
+import androidx.core.content.ContextCompat
+import com.facebook.react.HeadlessJsTaskService
+import com.facebook.react.bridge.Arguments
+import com.facebook.react.jstasks.HeadlessJsTaskConfig
+
+/**
+ * Cold-start playback without showing any UI.
+ *
+ * A voice request or a song tap on the car screen can arrive while the app
+ * process only hosts the CarWith binder. Instead of launching MainActivity
+ * (which pops the music UI to the foreground), this service boots the React
+ * runtime headlessly and runs the "CarWithHeadlessBoot" JS task: core init ->
+ * CarWith init -> pending commands -> playback. The JS task ends once playback
+ * has been requested; TrackPlayer's own service keeps the audio alive afterwards.
+ *
+ * It is started as a foreground service on purpose: a plain startService from a
+ * background process is rejected on Android 8+ (and on MIUI even when the app is
+ * bound by the car), which used to leave the car tap queued forever.
+ */
+class CarWithHeadlessService : HeadlessJsTaskService() {
+
+  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig =
+    HeadlessJsTaskConfig(
+      TASK_KEY,
+      Arguments.createMap(),
+      TASK_TIMEOUT_MS,
+      // We may be started while the user is still in the assistant app; the
+      // task itself never renders UI, so allowing it in foreground is fine.
+      true,
+    )
+
+  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
+    promote()
+    if (intent?.getBooleanExtra(EXTRA_WARM_PLAYER, false) == true) warmPlayer()
+    return super.onStartCommand(intent, flags, startId)
+  }
+
+  /**
+   * Promotes the RNTP service while this service is already in the foreground.
+   * Starting it from the car binder process alone can be rejected on newer
+   * Android builds; once JS calls setupPlayer it only binds to this instance,
+   * so playback has a real foreground service from the first command.
+   */
+  private fun warmPlayer() {
+    runCatching {
+      val intent = Intent(this, com.guichaguri.trackplayer.service.MusicService::class.java)
+      intent.action = com.guichaguri.trackplayer.service.Utils.CONNECT_INTENT
+      ContextCompat.startForegroundService(this, intent)
+      CarWithBridge.log("headless", "warm player service")
+    }.onFailure { CarWithBridge.log("headless", "warm player failed: ${it.message}") }
+  }
+
+  override fun onBind(intent: Intent?): IBinder? = null
+
+  override fun onCreate() {
+    super.onCreate()
+    CarWithBridge.log("headless", "service onCreate")
+  }
+
+  override fun onDestroy() {
+    CarWithBridge.log("headless", "service onDestroy")
+    stopForegroundCompat()
+    super.onDestroy()
+  }
+
+  /** The startForeground() half of startForegroundService(), as early as possible. */
+  private fun promote() {
+    createChannel()
+    val notification = NotificationCompat.Builder(this, CHANNEL_ID)
+      .setSmallIcon(android.R.drawable.stat_sys_headset)
+      .setContentTitle("车机音乐启动中")
+      .setContentText("正在加载车机歌单与播放")
+      .setOngoing(true)
+      .setPriority(NotificationCompat.PRIORITY_MIN)
+      .build()
+    var promoted = false
+    if (Build.VERSION.SDK_INT >= 34) {
+      promoted = runCatching {
+        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
+      }.isSuccess
+    }
+    if (!promoted) {
+      runCatching { startForeground(NOTIFICATION_ID, notification) }
+        .onFailure { CarWithBridge.log("headless", "startForeground failed: ${it.message}") }
+    }
+  }
+
+  private fun stopForegroundCompat() {
+    if (Build.VERSION.SDK_INT >= 24) {
+      runCatching { stopForeground(STOP_FOREGROUND_REMOVE) }
+    } else {
+      @Suppress("DEPRECATION")
+      runCatching { stopForeground(true) }
+    }
+  }
+
+  private fun createChannel() {
+    if (Build.VERSION.SDK_INT < 26) return
+    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
+    if (manager.getNotificationChannel(CHANNEL_ID) != null) return
+    val channel = NotificationChannel(
+      CHANNEL_ID,
+      "车机启动",
+      NotificationManager.IMPORTANCE_MIN
+    )
+    channel.description = "CarWith 车机请求后台启动播放器"
+    channel.setShowBadge(false)
+    manager.createNotificationChannel(channel)
+  }
+
+  companion object {
+    private const val CHANNEL_ID = "carwith_headless"
+    private const val NOTIFICATION_ID = 0xCA7B
+    private const val TASK_KEY = "CarWithHeadlessBoot"
+    private const val TASK_TIMEOUT_MS = 120_000L
+    private const val EXTRA_WARM_PLAYER = "warmPlayer"
+
+    fun start(context: Context, warmPlayer: Boolean = false) {
+      runCatching {
+        ContextCompat.startForegroundService(
+          context,
+          Intent(context, CarWithHeadlessService::class.java)
+            .putExtra(EXTRA_WARM_PLAYER, warmPlayer)
+        )
+      }.onFailure { CarWithBridge.log("headless", "start failed: ${it.message}") }
+    }
+  }
+}
diff --git a/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithLogReceiver.kt b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithLogReceiver.kt
new file mode 100644
index 0000000..b2a797e
--- /dev/null
+++ b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithLogReceiver.kt
@@ -0,0 +1,22 @@
+package com.lxwalnut.music.mobile.carwith
+
+import android.content.BroadcastReceiver
+import android.content.Context
+import android.content.Intent
+
+/**
+ * Same-process log relay used by the RNTP fork.
+ *
+ * The native player lives in a library module and cannot call CarWithBridge
+ * directly. Explicit broadcasts let it record session milestones (warm state,
+ * session token) in the same carwith.log the car-side diagnosis uses, instead
+ * of leaving them in logcat only.
+ */
+class CarWithLogReceiver : BroadcastReceiver() {
+
+  override fun onReceive(context: Context, intent: Intent) {
+    val message = intent.getStringExtra("msg") ?: return
+    CarWithBridge.init(context.applicationContext)
+    CarWithBridge.log(intent.getStringExtra("tag") ?: "native", message)
+  }
+}
diff --git a/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithMediaBrowserService.kt b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithMediaBrowserService.kt
new file mode 100644
index 0000000..763b1b0
--- /dev/null
+++ b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithMediaBrowserService.kt
@@ -0,0 +1,74 @@
+package com.lxwalnut.music.mobile.carwith
+
+import android.os.Bundle
+import android.support.v4.media.MediaBrowserCompat
+import androidx.media.MediaBrowserServiceCompat
+import com.guichaguri.trackplayer.service.metadata.MetadataManager
+
+/**
+ * Minimal MediaBrowserService shim for car voice stacks.
+ *
+ * CarWith/XiaoAi and car head units enumerate music apps either through an
+ * active MediaSession or through the standard browse service. RNTP only owns
+ * the session, so this service exposes the same token and accepts the standard
+ * search callback: a voice query is forwarded to the same headless playback
+ * command queue used by every other car entry point.
+ *
+ * The library content itself is not browsable (the app keeps its own UI); the
+ * goal is discovery and search, not a folder tree.
+ */
+class CarWithMediaBrowserService : MediaBrowserServiceCompat() {
+
+  override fun onCreate() {
+    super.onCreate()
+    CarWithBridge.init(applicationContext)
+    publishSessionToken()
+  }
+
+  private fun publishSessionToken(): Boolean {
+    val token = runCatching { MetadataManager.getSessionTokenStatic() }.getOrNull() ?: return false
+    sessionToken = token
+    return true
+  }
+
+  override fun onGetRoot(
+    clientPackageName: String,
+    clientUid: Int,
+    rootHints: Bundle?
+  ): BrowserRoot {
+    CarWithBridge.log("mediaBrowser", "onGetRoot client=$clientPackageName uid=$clientUid")
+    if (sessionToken == null && !publishSessionToken()) {
+      // The browser can connect before the player was ever set up. Warm the
+      // session so a later browse/search finds a live token.
+      CarWithBridge.dispatchCommand("warmPlayer", null)
+    }
+    return BrowserRoot(ROOT_ID, null)
+  }
+
+  override fun onLoadChildren(
+    parentId: String,
+    result: MediaBrowserServiceCompat.Result<MutableList<MediaBrowserCompat.MediaItem>>
+  ) {
+    CarWithBridge.log("mediaBrowser", "onLoadChildren $parentId")
+    result.sendResult(ArrayList())
+  }
+
+  override fun onSearch(
+    query: String,
+    extras: Bundle?,
+    result: MediaBrowserServiceCompat.Result<MutableList<MediaBrowserCompat.MediaItem>>
+  ) {
+    CarWithBridge.log("mediaBrowser", "onSearch query=$query")
+    if (query.isNotBlank()) {
+      CarWithBridge.dispatchCommand(
+        "playKeyword",
+        Bundle().apply { putString("keyword", query) }
+      )
+    }
+    result.sendResult(ArrayList())
+  }
+
+  private companion object {
+    const val ROOT_ID = "lx-x-music"
+  }
+}
diff --git a/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithMediaButtonReceiver.kt b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithMediaButtonReceiver.kt
new file mode 100644
index 0000000..5fce389
--- /dev/null
+++ b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithMediaButtonReceiver.kt
@@ -0,0 +1,50 @@
+package com.lxwalnut.music.mobile.carwith
+
+import android.content.BroadcastReceiver
+import android.content.Context
+import android.content.Intent
+import android.os.Bundle
+import android.view.KeyEvent
+
+/**
+ * Cold media-key entry.
+ *
+ * After the 3-minute idle exit no MediaSession is registered, so a headset /
+ * Bluetooth / car key press cannot reach the player. RNTP's service is started
+ * by the system for the key but has no manager in a fresh process; it relays
+ * the event here. The command goes through the normal CarWith path (queue +
+ * headless boot), so the key resumes the last song exactly like a voice
+ * request instead of silently doing nothing.
+ */
+class CarWithMediaButtonReceiver : BroadcastReceiver() {
+  override fun onReceive(context: Context, intent: Intent?) {
+    if (intent?.action != ACTION_COLD_MEDIA_BUTTON) return
+    CarWithBridge.init(context.applicationContext)
+    val event = runCatching {
+      @Suppress("DEPRECATION")
+      intent.getParcelableExtra<KeyEvent>(Intent.EXTRA_KEY_EVENT)
+    }.getOrNull()
+    val keyCode = if (event == null) -1 else event.keyCode
+    val command = commandForKeyCode(keyCode)
+    if (command == null) {
+      CarWithBridge.log("media", "cold key ignored code=" + keyCode)
+      return
+    }
+    CarWithBridge.log("media", "cold key code=" + keyCode + " -> " + command)
+    CarWithBridge.dispatchCommand(command, Bundle())
+  }
+
+  private fun commandForKeyCode(keyCode: Int): String? = when (keyCode) {
+    KeyEvent.KEYCODE_MEDIA_PLAY -> "playMusic"
+    KeyEvent.KEYCODE_MEDIA_PAUSE -> "pauseMusic"
+    KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_HEADSETHOOK -> "togglePlay"
+    KeyEvent.KEYCODE_MEDIA_NEXT -> "skipToNext"
+    KeyEvent.KEYCODE_MEDIA_PREVIOUS -> "skipToPrevious"
+    KeyEvent.KEYCODE_MEDIA_STOP -> "stopMusic"
+    else -> null
+  }
+
+  private companion object {
+    const val ACTION_COLD_MEDIA_BUTTON = "com.lxwalnut.music.mobile.MEDIA_BUTTON_COLD"
+  }
+}
diff --git a/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithModule.kt b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithModule.kt
new file mode 100644
index 0000000..c0015a7
--- /dev/null
+++ b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithModule.kt
@@ -0,0 +1,208 @@
+package com.lxwalnut.music.mobile.carwith
+
+import android.os.Bundle
+import com.facebook.react.bridge.Promise
+import com.facebook.react.bridge.ReactApplicationContext
+import com.facebook.react.bridge.ReactContextBaseJavaModule
+import com.facebook.react.bridge.ReactMethod
+import com.lxwalnut.music.mobile.BuildConfig
+import org.json.JSONObject
+
+/**
+ * JS-facing half of the CarWith bridge. JS owns the snapshot content and the
+ * playback queue; native owns the QQ Binder and the car-side wake/keep-alive.
+ */
+class CarWithModule(private val reactContext: ReactApplicationContext) :
+  ReactContextBaseJavaModule(reactContext) {
+
+  override fun getName(): String = "CarWithModule"
+
+  override fun getConstants(): MutableMap<String, Any> = mutableMapOf(
+    "applicationId" to reactContext.packageName,
+    "carwithEnabled" to BuildConfig.CARWITH_ENABLED,
+    // True for the Kuwo projection flavour: JS keeps playback/lyrics/keep-alive
+    // but skips the QQ snapshot browsing tree.
+    "carwithKuwo" to BuildConfig.CARWITH_KUWO,
+  )
+
+  @ReactMethod
+  fun writeSnapshot(json: String, promise: Promise) {
+    CarWithBridge.init(reactContext)
+    CarWithBridge.writeJson("snapshot", json)
+    promise.resolve(true)
+  }
+
+  @ReactMethod
+  fun writeQueue(json: String, promise: Promise) {
+    CarWithBridge.init(reactContext)
+    CarWithBridge.writeJson("queue", json)
+    promise.resolve(true)
+  }
+
+  @ReactMethod
+  fun writeCurrent(json: String, promise: Promise) {
+    CarWithBridge.init(reactContext)
+    CarWithBridge.writeJson("current", json)
+    promise.resolve(true)
+  }
+
+  @ReactMethod
+  fun writeRefs(json: String, promise: Promise) {
+    CarWithBridge.init(reactContext)
+    CarWithBridge.writeJson("refs", json)
+    promise.resolve(true)
+  }
+
+  @ReactMethod
+  fun writePlayMode(mode: Double, promise: Promise) {
+    CarWithBridge.init(reactContext)
+    CarWithBridge.writePlayMode(mode.toInt())
+    promise.resolve(true)
+  }
+
+  @ReactMethod
+  fun writeFavorites(json: String, promise: Promise) {
+    CarWithBridge.init(reactContext)
+    CarWithBridge.writeJson("favorites", json)
+    promise.resolve(true)
+  }
+
+  @ReactMethod
+  fun readRefs(promise: Promise) {
+    CarWithBridge.init(reactContext)
+    promise.resolve(CarWithBridge.readRefs())
+  }
+
+  @ReactMethod
+  fun readSnapshot(promise: Promise) {
+    CarWithBridge.init(reactContext)
+    promise.resolve(CarWithBridge.readFileText("snapshot"))
+  }
+
+  @ReactMethod
+  fun folderReady(folderId: String, folderType: Double, promise: Promise) {
+    CarWithBridge.folderReady(folderId, folderType.toInt())
+    promise.resolve(true)
+  }
+
+  /**
+   * Browsing requests parked before the JS runtime existed. The headless boot
+   * consumes this after activateJs so those replies are answered without
+   * waiting for the native timeout.
+   */
+  @ReactMethod
+  fun pendingFolders(promise: Promise) {
+    CarWithBridge.init(reactContext)
+    promise.resolve(CarWithBridge.pendingFolderJson())
+  }
+
+  @ReactMethod
+  fun pushEvent(name: String, promise: Promise) {
+    promise.resolve(CarWithBridge.pushEvent(name))
+  }
+
+  @ReactMethod
+  fun pushEventWithData(name: String, dataJson: String, promise: Promise) {
+    val bundle = runCatching {
+      val obj = JSONObject(dataJson)
+      val out = Bundle()
+      val keys = obj.keys()
+      while (keys.hasNext()) {
+        val key = keys.next()
+        when (val value = obj.opt(key)) {
+          is Int -> out.putInt(key, value)
+          is Long -> out.putLong(key, value)
+          is Boolean -> out.putBoolean(key, value)
+          is Double -> out.putDouble(key, value)
+          is Float -> out.putFloat(key, value)
+          is String -> out.putString(key, value)
+          else -> if (value != null) out.putString(key, value.toString())
+        }
+      }
+      out
+    }.getOrNull()
+    promise.resolve(CarWithBridge.pushEvent(name, bundle))
+  }
+
+  @ReactMethod
+  fun activateJs(promise: Promise) {
+    CarWithBridge.init(reactContext)
+    promise.resolve(CarWithBridge.activateJs())
+  }
+
+  @ReactMethod
+  fun consumePendingCommand(promise: Promise) {
+    // Kept for older bundles; new JS uses activateJs which also flips the
+    // native ready flag atomically.
+    promise.resolve(null)
+  }
+
+  @ReactMethod
+  fun startKeepAlive() {
+    KeepAliveService.start(reactContext)
+  }
+
+  @ReactMethod
+  fun stopKeepAlive() {
+    KeepAliveService.stop(reactContext)
+  }
+
+  @ReactMethod
+  fun notifyUserPlay() {
+    CarWithBridge.log("disconnect", "user initiated play")
+  }
+
+  @ReactMethod
+  fun log(tag: String, message: String) {
+    CarWithBridge.log(tag, message)
+  }
+
+  @ReactMethod
+  fun isEnabled(promise: Promise) {
+    promise.resolve(BuildConfig.CARWITH_ENABLED)
+  }
+
+  /**
+   * Current Activity window geometry (px + density + display id), or null when
+   * no Activity window is laid out yet. Lets JS pick up the car window size at
+   * boot instead of waiting for the next ActiveWindowChanged layout event.
+   */
+  @ReactMethod
+  fun getActiveWindowInfo(promise: Promise) {
+    val activity = currentActivity
+    if (activity == null) {
+      promise.resolve(null)
+      return
+    }
+    activity.runOnUiThread {
+      val decor = activity.window?.decorView
+      val width = decor?.width ?: 0
+      val height = decor?.height ?: 0
+      if (width <= 0 || height <= 0) {
+        promise.resolve(null)
+        return@runOnUiThread
+      }
+      val displayId = decor?.display?.displayId ?: android.view.Display.DEFAULT_DISPLAY
+      val scale = activity.resources.displayMetrics.density
+      promise.resolve(
+        JSONObject().apply {
+          put("width", width)
+          put("height", height)
+          put("scale", scale.toDouble())
+          put("displayId", displayId)
+        }.toString()
+      )
+    }
+  }
+
+  /** Initial CarWith connection/day-night state for the theme-follow logic. */
+  @ReactMethod
+  fun getCarWithState(promise: Promise) {
+    promise.resolve(
+      JSONObject().apply {
+        put("connected", CarWithDisplayMonitor.isCarDisplayPresent())
+        put("nightMode", CarWithDisplayMonitor.nightMode())
+      }.toString()
+    )
+  }
+}
diff --git a/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithPackage.kt b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithPackage.kt
new file mode 100644
index 0000000..a99d2be
--- /dev/null
+++ b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithPackage.kt
@@ -0,0 +1,15 @@
+package com.lxwalnut.music.mobile.carwith
+
+import com.facebook.react.ReactPackage
+import com.facebook.react.bridge.NativeModule
+import com.facebook.react.bridge.ReactApplicationContext
+import com.facebook.react.uimanager.ViewManager
+
+class CarWithPackage : ReactPackage {
+  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
+    listOf(CarWithModule(reactContext))
+
+  override fun createViewManagers(
+    reactContext: ReactApplicationContext
+  ): List<ViewManager<*, *>> = emptyList()
+}
diff --git a/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithSnapshot.kt b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithSnapshot.kt
new file mode 100644
index 0000000..b58416c
--- /dev/null
+++ b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithSnapshot.kt
@@ -0,0 +1,286 @@
+package com.lxwalnut.music.mobile.carwith
+
+import org.json.JSONArray
+import org.json.JSONObject
+import java.net.URLDecoder
+import java.net.URLEncoder
+
+/**
+ * Read-only view over the QQ-shaped snapshot written by JS.
+ *
+ * The car does not always echo the exact `folderId|folderType` pair that was
+ * handed to it: some firmware drops the folderId on container requests, some
+ * sends type 1/101 for "my playlists", some asks for songs on a container.
+ * Resolution therefore goes by folderType and id fallbacks instead of relying
+ * on one exact key.
+ *
+ * Paging still follows the QQ contract: 100 entries per page, `hasMore`
+ * follows the total.
+ */
+object CarWithSnapshot {
+  private const val PAGE_SIZE = 100
+  private const val MAX_SONGS = 2000
+  private const val MAX_QUEUE = 1000
+
+  fun folders(folderId: String, folderType: Int, page: Int): Pair<JSONArray, Boolean> {
+    val snapshot = CarWithBridge.readSnapshot()
+    val all = foldersArray(snapshot, folderId, folderType) ?: JSONArray()
+    return page(all, page, PAGE_SIZE)
+  }
+
+  fun songs(folderId: String, folderType: Int, page: Int): Pair<JSONArray, Boolean> {
+    val snapshot = CarWithBridge.readSnapshot()
+    val all = songsArray(snapshot, folderId, folderType)
+      ?: singleChildSongs(snapshot, folderId)
+      ?: JSONArray()
+    if (all.length() > MAX_SONGS) {
+      val clipped = JSONArray()
+      for (i in 0 until MAX_SONGS) clipped.put(all.opt(i))
+      return page(clipped, page, PAGE_SIZE)
+    }
+    return page(all, page, PAGE_SIZE)
+  }
+
+  fun queue(page: Int): Pair<JSONArray, Boolean> {
+    val all = CarWithBridge.readQueue()
+    if (all.length() > MAX_QUEUE) {
+      val clipped = JSONArray()
+      for (i in 0 until MAX_QUEUE) clipped.put(all.opt(i))
+      return page(clipped, page, PAGE_SIZE)
+    }
+    return page(all, page, PAGE_SIZE)
+  }
+
+  fun current(): JSONObject? = CarWithBridge.readCurrent()
+
+  /** If the key is marked lazy and no data has been written yet, JS should load it. */
+  fun isLazy(folderId: String, folderType: Int): Boolean {
+    val snapshot = CarWithBridge.readSnapshot() ?: return false
+    val lazy = snapshot.optJSONArray("lazy") ?: return false
+    val exact = "$folderId|$folderType"
+    for (i in 0 until lazy.length()) {
+      val key = lazy.optString(i)
+      if (key == exact || key == folderId) return true
+      if (key.startsWith("$folderId|")) return true
+    }
+    return false
+  }
+
+  fun hasSongs(folderId: String, folderType: Int): Boolean {
+    val snapshot = CarWithBridge.readSnapshot() ?: return false
+    val songs = songsArray(snapshot, folderId, folderType)
+      ?: singleChildSongs(snapshot, folderId)
+      ?: return false
+    if (songs.length() > 0) return true
+    // An empty list cached by an older buggy build (or a load that is still
+    // marked lazy) is not an answer: park the request and let JS fetch again.
+    if (isEmptyRetryable(folderId)) return false
+    return !isLazy(folderId, folderType)
+  }
+
+  /** Mirrors the JS-side list of sources that can never legitimately be empty. */
+  private fun isEmptyRetryable(folderId: String): Boolean =
+    folderId.startsWith("cw_rank_") ||
+      folderId.startsWith("cw_rpl_") ||
+      folderId.startsWith("cw_rec_") ||
+      folderId.startsWith("cw_radio_")
+
+  fun hasFolders(folderId: String, folderType: Int): Boolean {
+    val snapshot = CarWithBridge.readSnapshot() ?: return false
+    return foldersArray(snapshot, folderId, folderType) != null
+  }
+
+  /**
+   * True when the id belongs to a top-level container (本地歌曲 / 我的歌单 /
+   * 推荐歌单 / 排行榜 / 电台). Asking for songs on one of these is a client
+   * quirk; JS has no song list to add, so parking the reply would only delay
+   * an empty answer.
+   */
+  fun isContainer(folderId: String): Boolean {
+    if (folderId.isEmpty()) return true
+    // 本地歌曲 is the one container that is normally flattened to its child
+    // song list. When JS has dropped the stale song array for a cover rebuild
+    // the request must be parked like a song folder, not answered empty.
+    if (folderId == "cw_local") return false
+    val snapshot = CarWithBridge.readSnapshot() ?: return false
+    for (item in rootAndRadio(snapshot)) {
+      if (item.optString("id") == folderId) return !item.optBoolean("isSongFolder", true)
+    }
+    return false
+  }
+
+  // ---- resolution ---------------------------------------------------------
+
+  /**
+   * 1 and 101 are the login-gated "my folders" containers. We expose the same
+   * content as type 5; accept the gated numbers too so an older firmware that
+   * ignores our type still finds the list.
+   */
+  private fun normalizeType(type: Int): Int = when (type) {
+    1, 101 -> 5
+    else -> type
+  }
+
+  private fun foldersArray(
+    snapshot: JSONObject?,
+    folderId: String,
+    folderType: Int,
+  ): JSONArray? {
+    if (snapshot == null) return null
+    val root = snapshot.optJSONArray("root") ?: JSONArray()
+    val radio = snapshot.optJSONArray("radio") ?: JSONArray()
+    return when {
+      // The car appends the radio tab itself and asks for it with an empty id.
+      folderType == 4 -> radio
+      folderId.isEmpty() && normalizeType(folderType) == 0 -> root
+      folderId.isEmpty() -> containerByType(snapshot, folderType)
+      else -> resolveFolders(snapshot, folderId, folderType)
+        ?: containerChildrenById(snapshot, folderId)
+    }
+  }
+
+  private fun songsArray(
+    snapshot: JSONObject?,
+    folderId: String,
+    folderType: Int,
+  ): JSONArray? {
+    val songs = snapshot?.optJSONObject("songs") ?: return null
+    return lookupEntry(songs, folderId, folderType)
+  }
+
+  private fun resolveFolders(
+    snapshot: JSONObject?,
+    folderId: String,
+    folderType: Int,
+  ): JSONArray? {
+    val children = snapshot?.optJSONObject("children") ?: return null
+    return lookupEntry(children, folderId, folderType)
+  }
+
+  /**
+   * Resolve a container request that arrived with an empty folderId by looking
+   * at the type stored in the snapshot keys (or in the root item).
+   */
+  private fun containerByType(snapshot: JSONObject?, folderType: Int): JSONArray? {
+    val children = snapshot?.optJSONObject("children") ?: return null
+    val wanted = normalizeType(folderType)
+    if (wanted == 0 || wanted == 4) return null
+    // First: a children key whose type suffix matches.
+    val keys = children.keys()
+    while (keys.hasNext()) {
+      val key = keys.next()
+      val sep = key.lastIndexOf('|')
+      if (sep < 0) continue
+      val type = key.substring(sep + 1).toIntOrNull() ?: continue
+      if (normalizeType(type) == wanted) {
+        children.optJSONArray(key)?.let { return it }
+      }
+    }
+    // Then: a root item with that type, resolved by its id.
+    for (item in rootAndRadio(snapshot)) {
+      if (normalizeType(item.optInt("type", 0)) != wanted) continue
+      val id = item.optString("id")
+      if (id.isEmpty()) continue
+      lookup(children, id, item.optInt("type", 0))?.let { return it }
+      lookupAny(children, id)?.let { return it }
+    }
+    return null
+  }
+
+  private fun containerChildrenById(snapshot: JSONObject?, folderId: String): JSONArray? {
+    if (folderId.isEmpty()) return null
+    val children = snapshot?.optJSONObject("children") ?: return null
+    for (item in rootAndRadio(snapshot)) {
+      if (item.optString("id") != folderId) continue
+      lookup(children, folderId, item.optInt("type", 0))?.let { return it }
+      lookupAny(children, folderId)?.let { return it }
+    }
+    return null
+  }
+
+  /**
+   * 本地歌曲 is a container whose only child is the actual song folder. If the
+   * car skips the child level and asks for songs on the container, answer with
+   * that child's songs instead of an empty page.
+   */
+  private fun singleChildSongs(snapshot: JSONObject?, folderId: String): JSONArray? {
+    if (folderId.isEmpty()) return null
+    val children = snapshot?.optJSONObject("children") ?: return null
+    val list = lookupAny(children, folderId) ?: return null
+    if (list.length() != 1) return null
+    val child = list.optJSONObject(0) ?: return null
+    if (!child.optBoolean("isSongFolder", false)) return null
+    val childId = child.optString("id")
+    if (childId.isEmpty()) return null
+    val songs = snapshot.optJSONObject("songs") ?: return null
+    return lookupEntry(songs, childId, child.optInt("type", 0))
+  }
+
+  private fun lookupEntry(
+    container: JSONObject?,
+    folderId: String,
+    folderType: Int,
+  ): JSONArray? {
+    if (container == null || folderId.isEmpty()) return null
+    lookup(container, folderId, folderType)?.let { return it }
+    for (variant in variants(folderId)) {
+      lookup(container, variant, folderType)?.let { return it }
+      lookupAny(container, variant)?.let { return it }
+    }
+    return lookupAny(container, folderId)
+  }
+
+  private fun variants(id: String): List<String> {
+    val out = ArrayList<String>(2)
+    runCatching { URLDecoder.decode(id, "UTF-8") }.getOrNull()?.let {
+      if (it != id && it.isNotEmpty()) out.add(it)
+    }
+    runCatching { URLEncoder.encode(id, "UTF-8") }.getOrNull()?.let {
+      if (it != id && it.isNotEmpty()) out.add(it)
+    }
+    return out
+  }
+
+  private fun rootAndRadio(snapshot: JSONObject?): List<JSONObject> {
+    val out = ArrayList<JSONObject>()
+    for (array in listOf(snapshot?.optJSONArray("root"), snapshot?.optJSONArray("radio"))) {
+      if (array == null) continue
+      for (i in 0 until array.length()) {
+        array.optJSONObject(i)?.let { out.add(it) }
+      }
+    }
+    return out
+  }
+
+  private fun lookup(container: JSONObject?, folderId: String, folderType: Int): JSONArray? {
+    if (container == null || folderId.isEmpty()) return null
+    val keys = arrayOf("$folderId|$folderType", "$folderId|0", folderId)
+    for (key in keys) {
+      if (container.has(key) && !container.isNull(key)) {
+        container.optJSONArray(key)?.let { return it }
+      }
+    }
+    return null
+  }
+
+  private fun lookupAny(container: JSONObject?, folderId: String): JSONArray? {
+    if (container == null || folderId.isEmpty()) return null
+    val keys = container.keys()
+    while (keys.hasNext()) {
+      val key = keys.next()
+      if (key.startsWith("$folderId|") && !container.isNull(key)) {
+        container.optJSONArray(key)?.let { return it }
+      }
+    }
+    return null
+  }
+
+  private fun page(all: JSONArray, page: Int, size: Int): Pair<JSONArray, Boolean> {
+    val from = page.coerceAtLeast(0) * size
+    if (from >= all.length()) return Pair(JSONArray(), false)
+    val to = minOf(from + size, all.length())
+    val out = JSONArray()
+    for (i in from until to) out.put(all.opt(i))
+    return Pair(out, to < all.length())
+  }
+}
diff --git a/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithVoice.kt b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithVoice.kt
new file mode 100644
index 0000000..ffbd312
--- /dev/null
+++ b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/CarWithVoice.kt
@@ -0,0 +1,226 @@
+package com.lxwalnut.music.mobile.carwith
+
+import android.app.Activity
+import android.app.SearchManager
+import android.content.Intent
+import android.net.Uri
+import android.os.Bundle
+import android.provider.MediaStore
+import android.util.Base64
+import java.net.URLDecoder
+
+/**
+ * Voice/search intents delivered straight to the visible UI.
+ *
+ * In the QQ flavour an invisible entry activity receives these intents. The
+ * Kuwo flavour is projection-only: CarWith/XiaoAi launches the app's own
+ * activity, so the same keyword extraction has to run here and feed the shared
+ * command queue (headless boot included).
+ */
+object CarWithVoice {
+
+  // Keys only sent by search/voice flows; safe to trust on any action.
+  private val STRONG_KEYS = listOf(
+    SearchManager.QUERY,
+    "query",
+    "keyword",
+    "search_key",
+    "searchKey",
+    "searchWord",
+    "search_word",
+    "words",
+    "key",
+  )
+
+  // Keys that also appear on plain launches; only read for search-like actions.
+  private val WEAK_KEYS = listOf(
+    "songName",
+    "songname",
+    "song_name",
+    "name",
+    "title",
+  )
+
+  // Last resort: any string extra whose name looks like a query. Keeps working
+  // when the assistant invents its own key (music_name, voice_words, ...).
+  private val KEY_PATTERN = Regex("(keyword|query|search|song|word|key)", RegexOption.IGNORE_CASE)
+
+  /** Returns true when the intent carried a keyword that was dispatched. */
+  fun handle(activity: Activity, intent: Intent?): Boolean {
+    if (intent == null) return false
+    // MainActivity calls this before any bridge traffic, so make sure the
+    // shared context exists or queued commands are silently dropped.
+    CarWithBridge.init(activity.applicationContext)
+    // Log every launch: an unrecognised payload is otherwise invisible and the
+    // voice path cannot be diagnosed on the car.
+    CarWithBridge.log("voice", "activity intent ${describe(intent)}")
+    val keyword = extractKeyword(intent) ?: keywordFromData(intent.dataString)
+    if (keyword.isNullOrEmpty()) {
+      if (intent.action == Intent.ACTION_MAIN) {
+        /*
+          XiaoAi launches the app first and only then drives the active
+          MediaSession. Nothing plays here yet, so the session must exist
+          before its search arrives; otherwise the assistant waits on its
+          spinner and falls back to a list it cannot play.
+        */
+        CarWithBridge.log("voice", "warm session for launch")
+        CarWithBridge.dispatchCommand("warmPlayer", null)
+      }
+      return false
+    }
+    CarWithBridge.log("voice", "activity search \"$keyword\" from=${intent.action}")
+    CarWithBridge.dispatchCommand(
+      "playKeyword",
+      Bundle().apply { putString("keyword", keyword) }
+    )
+    return true
+  }
+
+  fun extractKeyword(intent: Intent?): String? {
+    if (intent == null) return null
+
+    strongKeyword(intent)?.let { return it }
+    keywordFromExtras(intent)?.let { return it }
+
+    if (!isSearchLike(intent)) return null
+    val weak = firstNonEmpty(*WEAK_KEYS.map { stringExtra(intent, it) }.toTypedArray())
+    if (weak != null) return decodeKeyword(weak)
+
+    val text = runCatching { intent.extras?.get(Intent.EXTRA_TEXT) }.getOrNull()?.toString()
+    return decodeKeyword(text)
+  }
+
+  /**
+   * Query only from keys that never appear on plain launches. Used by legacy
+   * play/pause broadcasts where a stray "name" must not turn into a search.
+   */
+  fun strongKeyword(intent: Intent?): String? {
+    if (intent == null) return null
+    val strong = firstNonEmpty(*STRONG_KEYS.map { stringExtra(intent, it) }.toTypedArray())
+    if (strong != null) return decodeKeyword(strong)
+
+    // MediaSession-style search extras.
+    val mediaTitle = stringExtra(intent, MediaStore.EXTRA_MEDIA_TITLE)
+    if (mediaTitle != null) {
+      val title = decodeKeyword(mediaTitle)
+      val artist = decodeKeyword(stringExtra(intent, MediaStore.EXTRA_MEDIA_ARTIST))
+      if (title != null) return if (artist != null && !title.contains(artist)) "$title $artist" else title
+    }
+    return null
+  }
+
+  private fun stringExtra(intent: Intent, key: String): String? {
+    val value = runCatching { intent.extras?.get(key) }.getOrNull() ?: return null
+    val text = value.toString().trim()
+    return text.ifEmpty { null }
+  }
+
+  /**
+   * Scans the extras for query-shaped keys. The value must look like a song /
+   * artist text, so component names and URIs are skipped.
+   */
+  private fun keywordFromExtras(intent: Intent): String? {
+    val extras = intent.extras ?: return null
+    for (key in extras.keySet()) {
+      if (!KEY_PATTERN.containsMatchIn(key)) continue
+      if (key == "command" || key == "cmd" || key == "action") continue
+      val value = runCatching { extras.get(key) }.getOrNull() ?: continue
+      if (value is Int || value is Long || value is Boolean) continue
+      val text = value.toString().trim()
+      if (text.isEmpty() || text.length > 80) continue
+      if (text.startsWith("com.") || text.startsWith("android.") || text.contains("://")) continue
+      return decodeKeyword(text)
+    }
+    return null
+  }
+
+  private fun isSearchLike(intent: Intent): Boolean {
+    val action = intent.action.orEmpty()
+    return action == Intent.ACTION_SEARCH ||
+      action == MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH ||
+      action == MediaStore.INTENT_ACTION_MEDIA_SEARCH ||
+      action.contains("SEARCH", ignoreCase = true) ||
+      action.contains("MUSIC_CONTROL", ignoreCase = true)
+  }
+
+  /** kuwo://search?keyword=... style links (also kwmusic:// and VIEW data). */
+  fun keywordFromData(data: String?): String? {
+    val text = data?.trim().orEmpty()
+    if (text.isEmpty()) return null
+    val uri = runCatching { Uri.parse(text) }.getOrNull() ?: return null
+    val keys = listOf(
+      "keyword", "query", "q", "search_key", "searchKey", "songName", "songname", "name",
+    )
+    for (key in keys) {
+      val value = uri.getQueryParameter(key) ?: fragmentParameter(uri, key)
+      if (!value.isNullOrBlank()) return decodeKeyword(value)
+    }
+    // com.kuwo.kwmusic.kwmusicForKwsing://search/xxx style path payload.
+    val path = uri.path.orEmpty()
+    if (path.contains("search", ignoreCase = true)) {
+      val tail = path.trim('/').substringAfterLast('/')
+      if (tail.isNotBlank()) return decodeKeyword(tail)
+    }
+    val fragment = uri.fragment.orEmpty()
+    if (fragment.contains("search", ignoreCase = true) || fragment.contains("keyword", ignoreCase = true)) {
+      val tail = fragment.substringAfterLast('/').substringAfterLast(':')
+      if (tail.isNotBlank()) return decodeKeyword(tail)
+    }
+    return null
+  }
+
+  private fun fragmentParameter(uri: Uri, key: String): String? {
+    val fragment = uri.fragment ?: return null
+    if (!fragment.contains('=')) return null
+    val query = fragment.substringAfter('?', fragment)
+    return runCatching { Uri.parse("x://y/?$query").getQueryParameter(key) }.getOrNull()
+  }
+
+  private fun firstNonEmpty(vararg values: String?): String? =
+    values.firstOrNull { !it.isNullOrBlank() }?.trim()
+
+  /**
+   * Some launchers pass the keyword URL-encoded or base64(UTF-8) encoded.
+   * Plain text (the common case) passes through unchanged.
+   */
+  fun decodeKeyword(raw: String?): String? {
+    val text = raw?.trim().orEmpty()
+    if (text.isEmpty()) return null
+    var value = text
+    if (value.contains('%')) {
+      runCatching { value = URLDecoder.decode(value, "UTF-8") }
+    }
+    if (value.length >= 8 && value.length % 4 != 1 && BASE64_RE.matches(value)) {
+      runCatching {
+        val decoded = String(Base64.decode(value, Base64.DEFAULT), Charsets.UTF_8)
+        val printable = decoded.count { char ->
+          char.isLetterOrDigit() || char.isWhitespace() || char.code > 0x2E80
+        }
+        if (decoded.isNotEmpty() && printable * 10 >= decoded.length * 9) value = decoded
+      }
+    }
+    return value.ifEmpty { null }
+  }
+
+  fun describe(intent: Intent?): String {
+    if (intent == null) return "-"
+    return "action=${intent.action} comp=${intent.component?.flattenToShortString() ?: "-"} " +
+      "data=${intent.dataString?.take(300) ?: "-"} flags=0x${Integer.toHexString(intent.flags)} " +
+      "extras=${describeExtras(intent.extras)}"
+  }
+
+  fun describeExtras(extras: Bundle?): String {
+    if (extras == null) return "-"
+    return extras.keySet().sorted().joinToString(" ") { key ->
+      val value = runCatching { extras.get(key) }.getOrNull()
+      val text = when (value) {
+        is ByteArray -> "bytes=${value.size}"
+        is Collection<*> -> "size=${value.size}"
+        else -> value?.toString()?.take(120)
+      }
+      "$key=$text"
+    }
+  }
+
+  private val BASE64_RE = Regex("^[A-Za-z0-9+/=_-]+$")
+}
diff --git a/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/KeepAliveService.kt b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/KeepAliveService.kt
new file mode 100644
index 0000000..d81e4e2
--- /dev/null
+++ b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/KeepAliveService.kt
@@ -0,0 +1,147 @@
+package com.lxwalnut.music.mobile.carwith
+
+import android.app.NotificationChannel
+import android.app.NotificationManager
+import android.app.PendingIntent
+import android.app.Service
+import android.content.Context
+import android.content.Intent
+import android.content.pm.ServiceInfo
+import android.os.Build
+import android.os.Handler
+import android.os.IBinder
+import android.os.Looper
+import androidx.core.app.NotificationCompat
+import androidx.core.content.ContextCompat
+import com.guichaguri.trackplayer.service.PlaybackStatus
+
+/**
+ * Keeps the process alive while the car page or playback needs it.
+ *
+ * It used to stay in the foreground forever: once the car had bound once, the
+ * notification and the whole React runtime stayed resident even weeks later.
+ * Now the foreground state is tied to real activity (car display, playback,
+ * visible app or a recent car request). Three idle minutes after all of those
+ * are gone, the foreground notification is removed and the service stops; the
+ * process becomes a regular cached process that the system can reclaim. The
+ * next car bind starts it again (the service is exported and the snapshot is
+ * already on disk), so the media page still works after a cold start.
+ */
+class KeepAliveService : Service() {
+  private val idleHandler = Handler(Looper.getMainLooper())
+  private val idleCheck = object : Runnable {
+    override fun run() {
+      if (checkIdle()) idleHandler.postDelayed(this, CHECK_INTERVAL_MS)
+    }
+  }
+
+  override fun onCreate() {
+    super.onCreate()
+    createChannel()
+    CarWithBridge.touch()
+  }
+
+  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
+    val notification = NotificationCompat.Builder(this, CHANNEL_ID)
+      .setSmallIcon(android.R.drawable.ic_media_play)
+      .setContentTitle("车机音乐连接")
+      .setContentText("保持车载媒体页面可用")
+      .setOngoing(true)
+      .setPriority(NotificationCompat.PRIORITY_MIN)
+      .setContentIntent(
+        PendingIntent.getActivity(
+          this,
+          0,
+          Intent(this, com.lxwalnut.music.mobile.MainActivity::class.java),
+          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
+        )
+      )
+      .build()
+    if (Build.VERSION.SDK_INT >= 34) {
+      try {
+        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
+      } catch (e: Exception) {
+        CarWithBridge.log("keepalive", "specialUse rejected: ${e.message}")
+        runCatching { startForeground(NOTIFICATION_ID, notification) }
+      }
+    } else {
+      startForeground(NOTIFICATION_ID, notification)
+    }
+    // A sticky restart (null intent) lands here too: the idle timer decides
+    // whether the process is still wanted instead of staying forever.
+    CarWithBridge.touch()
+    idleHandler.removeCallbacks(idleCheck)
+    idleHandler.postDelayed(idleCheck, CHECK_INTERVAL_MS)
+    return START_STICKY
+  }
+
+  override fun onBind(intent: Intent?): IBinder? = null
+
+  override fun onDestroy() {
+    idleHandler.removeCallbacks(idleCheck)
+    stopForegroundCompat()
+    super.onDestroy()
+  }
+
+  /** Returns true when the service is still wanted and the timer should continue. */
+  private fun checkIdle(): Boolean {
+    val carDisplay = CarWithDisplayMonitor.isCarDisplayPresent()
+    val foreground = CarWithBridge.isAppForeground()
+    val playing = PlaybackStatus.playing
+    if (carDisplay || foreground || playing || CarWithBridge.isHeadlessBooting()) {
+      CarWithBridge.touch()
+    }
+    val idle = CarWithBridge.lastActivityElapsedMs()
+    if (idle < IDLE_TIMEOUT_MS) return true
+    CarWithBridge.log(
+      "keepalive",
+      "idle ${idle / 1000}s car=$carDisplay fg=$foreground playing=$playing, stopping"
+    )
+    stopForegroundCompat()
+    stopSelf()
+    return false
+  }
+
+  private fun stopForegroundCompat() {
+    if (Build.VERSION.SDK_INT >= 24) {
+      runCatching { stopForeground(STOP_FOREGROUND_REMOVE) }
+    } else {
+      @Suppress("DEPRECATION")
+      runCatching { stopForeground(true) }
+    }
+  }
+
+  private fun createChannel() {
+    if (Build.VERSION.SDK_INT < 26) return
+    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
+    val channel = NotificationChannel(
+      CHANNEL_ID,
+      "车机媒体",
+      NotificationManager.IMPORTANCE_MIN
+    )
+    channel.description = "CarWith 媒体页连接保活"
+    manager.createNotificationChannel(channel)
+  }
+
+  companion object {
+    private const val CHANNEL_ID = "carwith_keepalive"
+    private const val NOTIFICATION_ID = 0xCA7
+    private const val IDLE_TIMEOUT_MS = 3 * 60_000L
+    private const val CHECK_INTERVAL_MS = 60_000L
+
+    fun start(context: Context) {
+      runCatching {
+        val intent = Intent(context, KeepAliveService::class.java)
+        if (Build.VERSION.SDK_INT >= 26) {
+          ContextCompat.startForegroundService(context, intent)
+        } else {
+          context.startService(intent)
+        }
+      }.onFailure { CarWithBridge.log("keepalive", "start failed: ${it.message}") }
+    }
+
+    fun stop(context: Context) {
+      runCatching { context.stopService(Intent(context, KeepAliveService::class.java)) }
+    }
+  }
+}
diff --git a/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/KuwoCar.kt b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/KuwoCar.kt
new file mode 100644
index 0000000..0af4434
--- /dev/null
+++ b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/KuwoCar.kt
@@ -0,0 +1,51 @@
+package com.lxwalnut.music.mobile.carwith
+
+import android.content.Context
+import android.content.Intent
+import android.os.Bundle
+
+/**
+ * Entry point for Kuwo's own car-bind broadcast (HAP_BIND).
+ *
+ * The projection flavour does not speak any private protocol; a bind is only a
+ * sign that the car side is (re)connecting. Warm the process, the display
+ * monitor and the keep-alive, then forward a keyword/command when the sender
+ * included one.
+ */
+object KuwoCar {
+  fun handle(context: Context, intent: Intent?) {
+    CarWithBridge.init(context.applicationContext)
+    CarWithDisplayMonitor.start(context.applicationContext)
+    KeepAliveService.start(context)
+    CarWithBridge.log(
+      "kuwo",
+      "HAP bind action=${intent?.action} extras=${describe(intent)}"
+    )
+
+    val keyword = CarWithVoice.extractKeyword(intent)
+      ?: CarWithVoice.keywordFromData(intent?.dataString)
+    if (!keyword.isNullOrEmpty()) {
+      CarWithBridge.dispatchCommand(
+        "playKeyword",
+        Bundle().apply { putString("keyword", keyword) }
+      )
+      return
+    }
+
+    val command = intent?.getStringExtra("command") ?: intent?.getStringExtra("cmd")
+    if (!command.isNullOrEmpty()) {
+      VoiceCommandReceiver.dispatch(context, command, intent)
+      return
+    }
+
+    CarWithBridge.touch()
+  }
+
+  private fun describe(intent: Intent?): String {
+    val extras = intent?.extras ?: return "-"
+    return extras.keySet().sorted().joinToString(" ") { key ->
+      val value = runCatching { extras.get(key) }.getOrNull()
+      "$key=${value?.toString()?.take(120) ?: "null"}"
+    }
+  }
+}
diff --git a/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/QQApiBinder.kt b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/QQApiBinder.kt
new file mode 100644
index 0000000..dda70d3
--- /dev/null
+++ b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/QQApiBinder.kt
@@ -0,0 +1,585 @@
+package com.lxwalnut.music.mobile.carwith
+
+import android.content.Context
+import android.os.Binder
+import android.os.Bundle
+import android.os.IBinder
+import android.os.Parcel
+import org.json.JSONArray
+
+/**
+ * Hand-written implementation of the QQ Music third-party API Binder.
+ *
+ * Callers bind with
+ *   Intent("com.tencent.qqmusic.third.api.QQMusicApiService").setPackage("com.tencent.qqmusic")
+ * and expect:
+ *   transaction 1 execute(String cmd, Bundle args) -> Bundle
+ *   transaction 2 executeAsync(String cmd, Bundle args, IQQMusicApiCallback)
+ *   transaction 3 registerEventListener(List<String>, IQQMusicApiEventListener)
+ *   transaction 4 unregisterEventListener(List<String>, IQQMusicApiEventListener)
+ *
+ * Browsing is answered from the JS snapshot. Playback commands are forwarded
+ * to JS; when JS is not running, native leaves a pending command for the UI
+ * to consume after launch.
+ */
+class QQApiBinder(private val context: Context) : Binder() {
+  private fun handleCommand(cmd: String, args: Bundle?): Bundle {
+    CarWithBridge.touch()
+    CarWithBridge.log("cmd", "$cmd ${describe(args)} from=${callerPackage()}")
+    return when (cmd) {
+      CMD_FOLDER_LIST, CMD_USER_FOLDER_LIST -> {
+        val folderId = folderIdOf(args)
+        val folderType = folderTypeOf(args, 0)
+        // execute() cannot park a reply, but waking the runtime here means the
+        // next request is answered from a complete snapshot.
+        if (!CarWithSnapshot.hasFolders(folderId, folderType)) {
+          CarWithBridge.wakeForBrowsing()
+        }
+        val (items, more) = CarWithSnapshot.folders(folderId, folderType, pageOf(args))
+        reply(items, more)
+      }
+      CMD_SONG_LIST, CMD_USER_SONG_LIST -> {
+        val folderId = folderIdOf(args)
+        val folderType = folderTypeOf(args, -1)
+        if (!CarWithSnapshot.hasSongs(folderId, folderType)) {
+          CarWithBridge.wakeForBrowsing()
+        }
+        val (items, more) = CarWithSnapshot.songs(folderId, folderType, pageOf(args))
+        reply(items, more)
+      }
+      CMD_PLAY_LIST -> {
+        val (items, more) = CarWithSnapshot.queue(pageOf(args))
+        reply(items, more)
+      }
+      CMD_CURRENT_SONG -> {
+        val song = CarWithSnapshot.current()
+        if (song == null) errorCode(ERR_UNKNOWN) else ok(song.toString())
+      }
+      CMD_PLAY_SONG_ID, CMD_PLAY_SONG_ID_AT_INDEX,
+      CMD_PLAY_SONG_MID, CMD_PLAY_SONG_MID_AT_INDEX,
+      CMD_PLAY_SONG_LOCAL_PATH -> {
+        CarWithBridge.dispatchCommand(cmd, args)
+        ok(EMPTY_LIST)
+      }
+      CMD_GET_PLAY_MODE -> playModeReply()
+      CMD_SET_PLAY_MODE -> {
+        // Persist immediately: the car usually calls getPlayMode right after
+        // tapping 播放顺序, before the JS setting change round-trips.
+        applyPlayMode(playModeArg(args))
+        CarWithBridge.dispatchCommand(cmd, args)
+        ok(EMPTY_LIST)
+      }
+      CMD_SET_PLAY_MODE_WITH_RET -> {
+        val mode = applyPlayMode(playModeArg(args))
+        CarWithBridge.dispatchCommand(cmd, args)
+        intReply(mode)
+      }
+      CMD_GET_FAVOURITE_FOLDER_ID, CMD_GET_FAVOURITE_FOLDER_ID_US -> ok(FAVOURITE_FOLDER_ID)
+      CMD_ADD_FAVOURITE, CMD_ADD_FAVOURITE_US,
+      CMD_ADD_LOCAL_FAVOURITE, CMD_ADD_LOCAL_FAVOURITE_US -> {
+        updateFavouriteCache(true, args)
+        CarWithBridge.dispatchCommand(cmd, args)
+        ack()
+      }
+      CMD_REMOVE_FAVOURITE, CMD_REMOVE_FAVOURITE_US,
+      CMD_REMOVE_LOCAL_FAVOURITE, CMD_REMOVE_LOCAL_FAVOURITE_US -> {
+        updateFavouriteCache(false, args)
+        CarWithBridge.dispatchCommand(cmd, args)
+        ack()
+      }
+      CMD_IS_FAVOURITE_MID, CMD_IS_FAVOURITE_MID_US -> favouriteMidReply(args)
+      CMD_IS_FAVOURITE_LOCAL, CMD_IS_FAVOURITE_LOCAL_US -> favouritePathReply(args)
+      CMD_PLAY_FOLDER -> {
+        CarWithBridge.dispatchCommand(cmd, args)
+        ok(EMPTY_LIST)
+      }
+      CMD_PLAY_MUSIC, CMD_RESUME_MUSIC,
+      CMD_PAUSE_MUSIC, CMD_STOP_MUSIC,
+      CMD_SKIP_NEXT, CMD_SKIP_PREV -> {
+        CarWithBridge.dispatchCommand(cmd, args)
+        ok(EMPTY_LIST)
+      }
+      CMD_REQUEST_AUTH -> authReply(args)
+      CMD_HI -> ack()
+      else -> {
+        if (!handleUnknown(cmd, args)) {
+          CarWithBridge.log("unhandled", "$cmd ${describe(args)}")
+        }
+        ok(EMPTY_LIST)
+      }
+    }
+  }
+
+  /**
+   * The third-party API is not fully documented and assistants ship newer
+   * command names over time. Recognize the obvious search/play variants so a
+   * voice request is not acknowledged and then silently dropped.
+   */
+  private fun handleUnknown(cmd: String, args: Bundle?): Boolean {
+    val lowered = cmd.lowercase()
+    val isSearch = lowered.contains("search") || lowered.contains("keyword")
+    val isPlay = lowered.startsWith("play") ||
+      lowered.contains("playsong") ||
+      lowered.contains("playmusic")
+    if (!isSearch && !isPlay) return false
+
+    // "播放周杰伦" variants carry a singer name, not a song keyword.
+    if (lowered.contains("singer") || lowered.contains("artist")) {
+      val name = firstString(
+        args,
+        "singer",
+        "singerName",
+        "singer_name",
+        "artist",
+        "artistName",
+        "artist_name",
+        "name",
+        "keyword",
+        "query",
+        "w",
+      )
+      if (name != null) {
+        CarWithBridge.log("fallback", "$cmd -> playArtist \"$name\"")
+        CarWithBridge.dispatchCommand(
+          "playArtist",
+          Bundle().apply { putString("keyword", name) }
+        )
+        return true
+      }
+    }
+
+    val keyword = firstString(
+      args,
+      "keyword",
+      "query",
+      "searchKey",
+      "search_key",
+      "key",
+      "songName",
+      "name",
+      "w",
+      "text",
+    )
+    val ref = firstString(args, "songMid", "songmid", "mid", "songId", "songid", "id")
+    when {
+      keyword != null -> {
+        CarWithBridge.log("fallback", "$cmd -> playKeyword \"$keyword\"")
+        CarWithBridge.dispatchCommand(
+          "playKeyword",
+          Bundle().apply { putString("keyword", keyword) }
+        )
+      }
+      isPlay && ref != null -> {
+        val useMid = lowered.contains("mid")
+        val mapped = if (useMid) "playSongMid" else "playSongId"
+        CarWithBridge.log("fallback", "$cmd -> $mapped $ref")
+        CarWithBridge.dispatchCommand(
+          mapped,
+          Bundle().apply { putString(if (useMid) "songMid" else "songId", ref) }
+        )
+      }
+      else -> return false
+    }
+    return true
+  }
+
+  private fun firstString(args: Bundle?, vararg keys: String): String? {
+    if (args == null) return null
+    for (key in keys) {
+      val value = runCatching { args.get(key) }.getOrNull()
+      if (value is String && value.isNotBlank()) return value.trim()
+      if (value is Number) return value.toString()
+    }
+    return null
+  }
+
+  override fun onTransact(code: Int, data: Parcel, replyTo: Parcel?, flags: Int): Boolean {
+    if (code == TX_EXECUTE) {
+      data.enforceInterface(DESCRIPTOR)
+      val cmd = data.readString().orEmpty()
+      val args = if (data.readInt() != 0) Bundle.CREATOR.createFromParcel(data) else null
+      replyTo?.writeNoException()
+      writeBundle(replyTo, handleCommand(cmd, args))
+      return true
+    }
+    if (code == TX_EXECUTE_ASYNC) {
+      data.enforceInterface(DESCRIPTOR)
+      val cmd = data.readString().orEmpty()
+      val args = if (data.readInt() != 0) Bundle.CREATOR.createFromParcel(data) else null
+      val callback = data.readStrongBinder()
+      if (deferIfNeeded(cmd, args, callback)) {
+        replyTo?.writeNoException()
+        return true
+      }
+      val result = handleCommand(cmd, args)
+      replyTo?.writeNoException()
+      CarWithBridge.sendReturn(callback, result)
+      return true
+    }
+    if (code == TX_REGISTER || code == TX_UNREGISTER) {
+      data.enforceInterface(DESCRIPTOR)
+      val events = data.createStringArrayList()
+      val listener = data.readStrongBinder()
+      if (code == TX_REGISTER) {
+        CarWithBridge.addEventListener(listener, events)
+      } else {
+        CarWithBridge.removeEventListener(listener)
+      }
+      CarWithBridge.log(
+        "event",
+        (if (code == TX_REGISTER) "register" else "unregister") +
+          " events=$events listener=${if (listener == null) "null" else "set"}"
+      )
+      replyTo?.writeNoException()
+      writeBundle(replyTo, Bundle().apply { putInt(KEY_CODE, CODE_OK) })
+      return true
+    }
+    return super.onTransact(code, data, replyTo, flags)
+  }
+
+  /**
+   * Browsing has to work before JS exists. If the snapshot cannot answer a
+   * folder/song request, park the callback (CarWith does not time out
+   * executeAsync), wake the headless runtime and let JS write the missing
+   * part before the reply is sent.
+   */
+  private fun deferIfNeeded(cmd: String, args: Bundle?, callback: IBinder?): Boolean {
+    if (callback == null) return false
+    val isFolder = cmd == CMD_FOLDER_LIST || cmd == CMD_USER_FOLDER_LIST
+    val isSongs = cmd == CMD_SONG_LIST || cmd == CMD_USER_SONG_LIST
+    if (!isFolder && !isSongs) return false
+    val page = pageOf(args)
+    // Paging beyond the first page is answered from the snapshot: if page 0
+    // was available the rest is too, and if it was not the earlier request is
+    // already parked.
+    if (page != 0) return false
+    val folderId = folderIdOf(args)
+    val folderType = folderTypeOf(args, if (isFolder) 0 else -1)
+    val loaded = if (isFolder) {
+      CarWithSnapshot.hasFolders(folderId, folderType)
+    } else {
+      CarWithSnapshot.hasSongs(folderId, folderType)
+    }
+    if (loaded) return false
+    // A container has no song list of its own; parking would only delay an
+    // empty answer.
+    if (isSongs && CarWithSnapshot.isContainer(folderId)) return false
+    return CarWithBridge.deferReply(
+      if (isFolder) "folder" else "songs",
+      folderId,
+      folderType,
+      page,
+      callback
+    )
+  }
+
+  /**
+   * The third-party contract is not documented and different CarWith builds
+   * name the browse arguments differently. Accept the common aliases instead
+   * of treating a request as root/dirless and answering empty.
+   */
+  private fun folderIdOf(args: Bundle?): String {
+    if (args == null) return ""
+    val direct = runCatching { args.get(KEY_FOLDER_ID) }.getOrNull()
+    if (direct is String && direct.isNotEmpty()) return direct
+    return firstString(args, "parentId", "parent_id", "folder_id", "dirId", "dirid", "id")
+      ?: ""
+  }
+
+  private fun folderTypeOf(args: Bundle?, default: Int): Int {
+    if (args == null) return default
+    for (key in arrayOf(KEY_FOLDER_TYPE, "folder_type", "type")) {
+      val value = runCatching { args.get(key) }.getOrNull() ?: continue
+      when (value) {
+        is Int -> return value
+        is Long -> return value.toInt()
+        is Number -> return value.toInt()
+        is String -> value.toIntOrNull()?.let { return it }
+      }
+    }
+    return default
+  }
+
+  private fun pageOf(args: Bundle?): Int {
+    if (args == null) return 0
+    for (key in arrayOf(KEY_PAGE, "pageIndex", "page_index", "pageNum", "page_num")) {
+      val value = runCatching { args.get(key) }.getOrNull() ?: continue
+      when (value) {
+        is Int -> return value.coerceAtLeast(0)
+        is Long -> return value.toInt().coerceAtLeast(0)
+        is Number -> return value.toInt().coerceAtLeast(0)
+        is String -> value.toIntOrNull()?.let { return it.coerceAtLeast(0) }
+      }
+    }
+    return 0
+  }
+
+  // ---- play mode ---------------------------------------------------------
+
+  private fun playModeArg(args: Bundle?): Int? {
+    if (args == null) return null
+    for (key in arrayOf(KEY_PLAY_MODE, "mode", "play_mode")) {
+      val value = runCatching { args.get(key) }.getOrNull() ?: continue
+      val mode = when (value) {
+        is Int -> value
+        is Long -> value.toInt()
+        is Number -> value.toInt()
+        is String -> value.toIntOrNull()
+        else -> null
+      } ?: continue
+      return if (mode in 0..2) mode else null
+    }
+    return null
+  }
+
+  /** Keep native state in sync so getPlayMode answers without waiting for JS. */
+  private fun applyPlayMode(mode: Int?): Int {
+    if (mode != null) {
+      CarWithBridge.writePlayMode(mode)
+      CarWithBridge.pushEvent(
+        PLAY_MODE_EVENT,
+        Bundle().apply { putInt(KEY_PLAY_MODE, mode) }
+      )
+    }
+    return CarWithBridge.readPlayMode()
+  }
+
+  private fun playModeReply(): Bundle = intReply(CarWithBridge.readPlayMode())
+
+  private fun intReply(value: Int): Bundle = Bundle().apply {
+    putInt(KEY_CODE, CODE_OK)
+    putInt(KEY_DATA, value)
+    putInt(KEY_PLAY_MODE, value)
+  }
+
+  // ---- favourites --------------------------------------------------------
+
+  private fun stringList(args: Bundle?, vararg keys: String): List<String> {
+    if (args == null) return emptyList()
+    for (key in keys) {
+      val value = runCatching { args.get(key) }.getOrNull() ?: continue
+      when (value) {
+        is Collection<*> -> return value.mapNotNull {
+          it?.toString()?.trim()?.takeIf { text -> text.isNotEmpty() }
+        }
+        is Array<*> -> return value.mapNotNull {
+          it?.toString()?.trim()?.takeIf { text -> text.isNotEmpty() }
+        }
+        is String -> {
+          val text = value.trim()
+          if (text.isEmpty()) continue
+          if (text.startsWith("[")) {
+            val parsed = runCatching { JSONArray(text) }.getOrNull()
+            if (parsed != null) {
+              return (0 until parsed.length()).mapNotNull {
+                parsed.optString(it).trim().takeIf { item -> item.isNotEmpty() }
+              }
+            }
+          }
+          return listOf(text)
+        }
+      }
+    }
+    return emptyList()
+  }
+
+  private fun updateFavouriteCache(add: Boolean, args: Bundle?) {
+    val refs = stringList(
+      args,
+      "midList",
+      "songMidList",
+      "mids",
+      "songMids",
+      "idList",
+      "songIds",
+      "ids",
+      "songMid",
+      "songId",
+      "mid",
+      "id",
+    )
+    val paths = stringList(
+      args,
+      "localPathList",
+      "localPaths",
+      "pathList",
+      "paths",
+      "localPath",
+      "path",
+      "filePath",
+    )
+    CarWithBridge.updateFavoriteCache(add, refs, paths)
+  }
+
+  private fun favouriteMidReply(args: Bundle?): Bundle {
+    val mids = stringList(args, "midList", "songMidList", "mids", "songMids")
+      .ifEmpty { stringList(args, "songMid", "mid") }
+    val ids = stringList(args, "idList", "songIds", "ids")
+      .ifEmpty { stringList(args, "songId", "id") }
+    val tokens = CarWithBridge.favoriteTokens()
+    val size = maxOf(mids.size, ids.size)
+    val result = BooleanArray(size)
+    for (i in 0 until size) {
+      val mid = mids.getOrNull(i)
+      val id = ids.getOrNull(i)
+      result[i] = listOfNotNull(mid, id).any { it.isNotEmpty() && tokens.contains(it) }
+    }
+    return boolArrayReply(result)
+  }
+
+  private fun favouritePathReply(args: Bundle?): Bundle {
+    val paths = stringList(
+      args,
+      "localPathList",
+      "localPaths",
+      "pathList",
+      "paths",
+      "localPath",
+      "path",
+      "filePath",
+    )
+    val known = CarWithBridge.favoritePaths()
+    val tokens = CarWithBridge.favoriteTokens()
+    val result = BooleanArray(paths.size)
+    for (i in paths.indices) {
+      val path = paths[i]
+      val normalized = normalizePath(path)
+      result[i] = known.contains(path) ||
+        known.contains(normalized) ||
+        tokens.contains(path) ||
+        tokens.contains(normalized)
+    }
+    return boolArrayReply(result)
+  }
+
+  private fun boolArrayReply(values: BooleanArray): Bundle = Bundle().apply {
+    putInt(KEY_CODE, CODE_OK)
+    putBooleanArray(KEY_DATA, values)
+  }
+
+  private fun normalizePath(value: String): String {
+    var text = value.trim()
+    if (text.startsWith("file://", ignoreCase = true)) text = text.substring(7)
+    return runCatching { java.net.URLDecoder.decode(text, "UTF-8") }.getOrDefault(text)
+  }
+
+  private fun reply(data: JSONArray, hasMore: Boolean = false): Bundle = Bundle().apply {
+    putInt(KEY_CODE, CODE_OK)
+    putString(KEY_DATA, data.toString())
+    putBoolean(KEY_HAS_MORE, hasMore)
+  }
+
+  private fun ok(data: String): Bundle = Bundle().apply {
+    putInt(KEY_CODE, CODE_OK)
+    putString(KEY_DATA, data)
+    putBoolean(KEY_HAS_MORE, false)
+  }
+
+  private fun ack(): Bundle = Bundle().apply { putInt(KEY_CODE, CODE_OK) }
+
+  private fun authReply(args: Bundle?): Bundle = Bundle().apply {
+    putInt(KEY_CODE, CODE_OK)
+    val echoed = args?.getString(KEY_ENCRYPT_STRING)
+    if (echoed != null) putString(KEY_ENCRYPT_STRING, echoed)
+    CarWithBridge.log("auth", "requestAuth echo=${echoed?.length ?: 0}B")
+  }
+
+  private fun errorCode(code: Int): Bundle = Bundle().apply {
+    putInt(KEY_CODE, code)
+    putString(KEY_ERROR, "lxwalnut")
+  }
+
+  private fun writeBundle(replyTo: Parcel?, bundle: Bundle?) {
+    if (replyTo == null) return
+    if (bundle == null) {
+      replyTo.writeInt(0)
+      return
+    }
+    replyTo.writeInt(1)
+    bundle.writeToParcel(replyTo, 0)
+  }
+
+  private fun callerPackage(): String = runCatching {
+    val uid = Binder.getCallingUid()
+    context.packageManager.getPackagesForUid(uid)?.joinToString("|")?.takeIf { it.isNotEmpty() }
+      ?: "uid=$uid"
+  }.getOrDefault("uid=?")
+
+  private fun describe(args: Bundle?): String {
+    if (args == null) return "-"
+    return buildString {
+      for (key in args.keySet().sorted()) {
+        val value = runCatching { args.get(key) }.getOrNull()
+        val text = when (value) {
+          is Collection<*> -> "size=${value.size} first=${value.firstOrNull()}"
+          else -> value?.toString()?.take(80)
+        }
+        append(key).append('=').append(text).append(' ')
+      }
+    }.trim()
+  }
+
+  companion object {
+    private const val DESCRIPTOR = "com.tencent.qqmusic.third.api.contract.IQQMusicApi"
+
+    private const val TX_EXECUTE = 1
+    private const val TX_EXECUTE_ASYNC = 2
+    private const val TX_REGISTER = 3
+    private const val TX_UNREGISTER = 4
+
+    private const val KEY_CODE = "code"
+    private const val KEY_DATA = "data"
+    private const val KEY_HAS_MORE = "hasMore"
+    private const val KEY_ERROR = "error"
+    private const val KEY_FOLDER_ID = "folderId"
+    private const val KEY_FOLDER_TYPE = "folderType"
+    private const val KEY_PAGE = "page"
+    private const val KEY_ENCRYPT_STRING = "encryptString"
+    private const val KEY_PLAY_MODE = "playMode"
+    private const val PLAY_MODE_EVENT = "API_EVENT_PLAY_MODE_CHANGED"
+    private const val FAVOURITE_FOLDER_ID = "cw_love"
+
+    private const val CMD_GET_PLAY_MODE = "getPlayMode"
+    private const val CMD_SET_PLAY_MODE_WITH_RET = "setPlayModeWithRet"
+    private const val CMD_GET_FAVOURITE_FOLDER_ID = "getFavouriteFolderId"
+    private const val CMD_GET_FAVOURITE_FOLDER_ID_US = "getFavoriteFolderId"
+    private const val CMD_ADD_FAVOURITE = "addToFavourite"
+    private const val CMD_ADD_FAVOURITE_US = "addToFavorite"
+    private const val CMD_ADD_LOCAL_FAVOURITE = "addLocalPathToFavourite"
+    private const val CMD_ADD_LOCAL_FAVOURITE_US = "addLocalPathToFavorite"
+    private const val CMD_REMOVE_FAVOURITE = "removeFromFavourite"
+    private const val CMD_REMOVE_FAVOURITE_US = "removeFromFavorite"
+    private const val CMD_REMOVE_LOCAL_FAVOURITE = "removeLocalPathFromFavourite"
+    private const val CMD_REMOVE_LOCAL_FAVOURITE_US = "removeLocalPathFromFavorite"
+    private const val CMD_IS_FAVOURITE_MID = "isFavouriteMid"
+    private const val CMD_IS_FAVOURITE_MID_US = "isFavoriteMid"
+    private const val CMD_IS_FAVOURITE_LOCAL = "isFavouriteLocalPath"
+    private const val CMD_IS_FAVOURITE_LOCAL_US = "isFavoriteLocalPath"
+
+    private const val CMD_FOLDER_LIST = "getFolderList"
+    private const val CMD_USER_FOLDER_LIST = "getUserFolderList"
+    private const val CMD_SONG_LIST = "getSongList"
+    private const val CMD_USER_SONG_LIST = "getUserSongList"
+    private const val CMD_PLAY_LIST = "getPlayList"
+    private const val CMD_CURRENT_SONG = "getCurrentSong"
+    private const val CMD_PLAY_SONG_ID = "playSongId"
+    private const val CMD_PLAY_SONG_ID_AT_INDEX = "playSongIdAtIndex"
+    private const val CMD_PLAY_SONG_MID = "playSongMid"
+    private const val CMD_PLAY_SONG_MID_AT_INDEX = "playSongMidAtIndex"
+    private const val CMD_PLAY_SONG_LOCAL_PATH = "playSongLocalPath"
+    private const val CMD_PLAY_FOLDER = "playFolderType"
+    private const val CMD_REQUEST_AUTH = "requestAuth"
+    private const val CMD_SET_PLAY_MODE = "setPlayMode"
+    private const val CMD_PLAY_MUSIC = "playMusic"
+    private const val CMD_PAUSE_MUSIC = "pauseMusic"
+    private const val CMD_RESUME_MUSIC = "resumeMusic"
+    private const val CMD_STOP_MUSIC = "stopMusic"
+    private const val CMD_SKIP_NEXT = "skipToNext"
+    private const val CMD_SKIP_PREV = "skipToPrevious"
+    private const val CMD_HI = "hi"
+
+    private const val EMPTY_LIST = "[]"
+    private const val CODE_OK = 0
+    private const val ERR_UNKNOWN = 1
+  }
+}
diff --git a/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/QQApiService.kt b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/QQApiService.kt
new file mode 100644
index 0000000..9d2875a
--- /dev/null
+++ b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/QQApiService.kt
@@ -0,0 +1,34 @@
+package com.lxwalnut.music.mobile.carwith
+
+import android.app.Service
+import android.content.Intent
+import android.os.IBinder
+
+/** CarWith binds this service by action (and package com.tencent.qqmusic). */
+class QQApiService : Service() {
+  override fun onCreate() {
+    super.onCreate()
+    CarWithBridge.init(applicationContext)
+    CarWithDisplayMonitor.start(applicationContext)
+    KeepAliveService.start(this)
+    CarWithBridge.log("service", "created pkg=$packageName")
+    /*
+      A tap must be able to play immediately, not only after the first browse miss.
+      Wake the runtime as soon as the car binds, headless, so the snapshot, the song
+      refs and the player are already there when the command arrives. This runs even
+      when the old runtime still looks alive: after the idle exit its player service
+      may be gone or the JS thread frozen.
+    */
+    CarWithBridge.onCarConnected()
+  }
+
+  override fun onBind(intent: Intent?): IBinder {
+    CarWithBridge.touch()
+    // The keep-alive may have stopped itself after an idle period; a new bind
+    // (car page reopened) must bring the foreground slot back before the page
+    // starts querying, otherwise the process is unprotected while it is used.
+    KeepAliveService.start(this)
+    CarWithBridge.log("service", "bound action=${intent?.action}")
+    return QQApiBinder(applicationContext)
+  }
+}
diff --git a/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/VoiceCommandReceiver.kt b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/VoiceCommandReceiver.kt
new file mode 100644
index 0000000..db36358
--- /dev/null
+++ b/android/app/src/main/java/com/lxwalnut/music/mobile/carwith/VoiceCommandReceiver.kt
@@ -0,0 +1,78 @@
+package com.lxwalnut.music.mobile.carwith
+
+import android.content.BroadcastReceiver
+import android.content.Context
+import android.content.Intent
+import android.os.Bundle
+import android.provider.MediaStore
+
+/**
+ * Voice assistants and car launchers still send the legacy
+ * "com.android.music.musicservicecommand" broadcast (some with a dotted action
+ * such as ".next"). A manifest receiver also covers the cold case where no
+ * MediaSession exists yet, which an active-session based assistant would miss.
+ */
+class VoiceCommandReceiver : BroadcastReceiver() {
+  override fun onReceive(context: Context, intent: Intent?) {
+    CarWithBridge.init(context.applicationContext)
+    val action = intent?.action.orEmpty()
+    CarWithBridge.log("broadcast", "action=$action extras=${CarWithVoice.describeExtras(intent?.extras)}")
+
+    // Standard search actions can also arrive as a plain broadcast; play the
+    // keyword through the same path as every other voice channel.
+    if (action == MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH ||
+      action == MediaStore.INTENT_ACTION_MEDIA_SEARCH
+    ) {
+      val keyword = CarWithVoice.extractKeyword(intent)
+      if (!keyword.isNullOrEmpty()) {
+        CarWithBridge.log("broadcast", "search \"$keyword\" from=$action")
+        CarWithBridge.dispatchCommand(
+          "playKeyword",
+          Bundle().apply { putString("keyword", keyword) }
+        )
+        return
+      }
+    }
+
+    val command = intent?.getStringExtra("command")
+      ?: intent?.getStringExtra("cmd")
+      ?: action.substringAfterLast('.')
+    dispatch(context, command, intent)
+  }
+
+  companion object {
+    fun dispatch(context: Context, rawCommand: String?, intent: Intent?) {
+      val command = rawCommand?.trim()?.lowercase().orEmpty()
+      if (command.isEmpty()) return
+
+      val keyword = CarWithVoice.strongKeyword(intent)
+      if (!keyword.isNullOrBlank() && (command.contains("play") || command.contains("search"))) {
+        CarWithBridge.log("broadcast", "search \"$keyword\"")
+        CarWithBridge.dispatchCommand(
+          "playKeyword",
+          Bundle().apply { putString("keyword", keyword.trim()) }
+        )
+        return
+      }
+
+      val mapped = when (command) {
+        "play", "resume", "start" -> "playMusic"
+        "pause" -> "pauseMusic"
+        "togglepause", "toggle", "playpause" -> "togglePlay"
+        "stop" -> "stopMusic"
+        "next", "skip", "skipnext", "forward" -> "skipToNext"
+        "previous", "prev", "skipprevious", "rewind" -> "skipToPrevious"
+        "search", "playsearch" -> {
+          CarWithBridge.log("broadcast", "search command without keyword")
+          return
+        }
+        else -> null
+      }
+      if (mapped == null) {
+        CarWithBridge.log("broadcast", "ignored command=$command")
+        return
+      }
+      CarWithBridge.dispatchCommand(mapped, Bundle())
+    }
+  }
+}
diff --git a/index.js b/index.js
index 952395b..3155755 100644
--- a/index.js
+++ b/index.js
@@ -1,7 +1,14 @@
 /**
  * @format
  */
+import { AppRegistry } from 'react-native'
 import './shim'
 import './src/utils/animatedStyleGuard'
 import './src/utils/listRenderFix'
 import './src/app'
+import { carWithHeadlessTask } from './src/headlessBoot'
+
+// Cold-start voice playback without an Activity: the native side starts
+// "CarWithHeadlessBoot" from CarWithHeadlessService; the task runs core init
+// and the queued car commands. No-op when the task never fires.
+AppRegistry.registerHeadlessTask('CarWithHeadlessBoot', () => carWithHeadlessTask)
diff --git a/src/components/SizeView.tsx b/src/components/SizeView.tsx
index 9e43c94..52e8a91 100644
--- a/src/components/SizeView.tsx
+++ b/src/components/SizeView.tsx
@@ -3,7 +3,7 @@ import { type LayoutChangeEvent, StyleSheet, View, StatusBar, Dimensions } from
 import commonState from '@/store/common/state'
 import settingState from '@/store/setting/state'
 import { setStatusbarHeight } from '@/core/common'
-import { windowSizeTools, getWindowSize, HORIZONTAL_RATIO } from '@/utils/windowSizeTools'
+import { windowSizeTools, getWindowSize, HORIZONTAL_RATIO, hasExternalWindow } from '@/utils/windowSizeTools'
 
 const shouldKeepStatusbarHeight = () =>
   settingState.setting['common.alwaysKeepStatusbarHeight'] ||
@@ -62,6 +62,9 @@ export default memo(
     useEffect(() => {
       const subscription = Dimensions.addEventListener('change', () => {
         dimensionsChangedRef.current = true
+        // While projected onto CarWith the phone screen must not overwrite the
+        // car window size owned by windowSizeTools' ActiveWindowChanged feed.
+        if (hasExternalWindow()) return
         const screen = Dimensions.get('screen')
         const current = windowSizeTools.getSize()
         if (!screen.width || !screen.height || !current.width || !current.height) return
diff --git a/src/config/constant.ts b/src/config/constant.ts
index 6934957..500c351 100644
--- a/src/config/constant.ts
+++ b/src/config/constant.ts
@@ -1,3 +1,5 @@
+import { NativeModules } from 'react-native'
+
 export const PLAYER_BAR_SAFE_HEIGHT = 96
 export const HEADER_HEIGHT = 42
 export const LIST_ITEM_HEIGHT = 70
@@ -111,7 +113,14 @@ export const storageDataPrefixOld = {
   notificationTipEnable: '@notification_tip_enable',
 } as const
 
-export const APP_PROVIDER_NAME = 'com.lxwalnut.music.mobile.provider'
+// The CarWith build is installed under a spoofed applicationId, so the
+// FileProvider authority changes with it. Read it from native instead of
+// hardcoding the normal package.
+const nativePackageName = (NativeModules.CarWithModule as { applicationId?: string } | undefined)
+  ?.applicationId
+export const APP_PROVIDER_NAME = nativePackageName
+  ? `${nativePackageName}.provider`
+  : 'com.lxwalnut.music.mobile.provider'
 
 export const RELEASE_OWNER = 'WalnutBai'
 export const RELEASE_REPO = 'lx-lxwalnut-music-mobile'
diff --git a/src/config/defaultSetting.ts b/src/config/defaultSetting.ts
index 1734735..50848cd 100644
--- a/src/config/defaultSetting.ts
+++ b/src/config/defaultSetting.ts
@@ -3,10 +3,13 @@ import { createDefaultPlayDetailProfiles } from '@/core/playDetailProfile'
 import { cloneOriginalTune } from '@/core/bgTune'
 
 const defaultSetting: LX.AppSetting = {
-  version: '2.15',
+  version: '2.16',
   'version.autoCheckUpdate': true,
   'common.isAutoTheme': false,
   'common.isDarkTheme': false,
+  // CarWith theme-follow (Kuwo projection flavour only).
+  'common.followCarWithTheme': true,
+  'common.followSunTheme': false,
   'common.langId': null,
   'common.apiSource': '',
   'common.apiSourceMode': 'global',
@@ -144,6 +147,7 @@ const defaultSetting: LX.AppSetting = {
   'player.isShowNotificationImage': true,
   'player.isS2t': false,
   'player.isShowBluetoothLyric': false,
+  'player.isShowCarWithLyric': true,
   'player.isEnableWordByWordLyric': false,
   'player.isOldPlayerStyle': true,
   'player.isFixedBottomPlayer': false,
diff --git a/src/config/setting.ts b/src/config/setting.ts
index 3462066..005c90b 100644
--- a/src/config/setting.ts
+++ b/src/config/setting.ts
@@ -361,6 +361,15 @@ export const initSetting = async () => {
     setting['debug.showLiquidGlass'] = false
   }
 
+  /*
+    2.16: the first CarWith lyric build shipped `player.isShowCarWithLyric: false`
+    by default, so every device that launched it already stored `false`. Turn it
+    on once; after this version the user's own choice is kept.
+  */
+  if (setting && compareVer((setting.version as string) ?? '', '2.16') < 0) {
+    setting['player.isShowCarWithLyric'] = true
+  }
+
   /*
     The effect itself can only be on while the master gate is on. This runs on every
     launch (not just once) because backup import and cloud sync write a whole
diff --git a/src/core/carwith/index.ts b/src/core/carwith/index.ts
new file mode 100644
index 0000000..e110f5e
--- /dev/null
+++ b/src/core/carwith/index.ts
@@ -0,0 +1,1262 @@
+import { LIST_IDS, MUSIC_TOGGLE_MODE } from '@/config/constant'
+import BackgroundTimer from 'react-native-background-timer'
+import {
+  playList,
+  play,
+  pause,
+  playNext,
+  playPrev,
+  ensurePlayerReady,
+} from '@/core/player/player'
+import { isInitialized } from '@/plugins/player'
+import { setTempList } from '@/core/list'
+import playerState from '@/store/player/state'
+import settingState from '@/store/setting/state'
+import { updateSetting } from '@/core/common'
+import { getListMusicSync } from '@/utils/listManage'
+import { toNewMusicInfo } from '@/utils'
+import { getTheme } from '@/theme/themes'
+import { applyTheme, setShouldUseDarkColors } from '@/core/theme'
+import { searchMusic } from '@/utils/musicSdk'
+import musicSdk from '@/utils/musicSdk'
+import {
+  activateCarWith,
+  carWithLog,
+  folderReady,
+  isCarWithBuild,
+  isCarWithKuwo,
+  onCarWithEvent,
+  pushCarEvent,
+  pushCarEventWithData,
+  readRefs,
+  takePendingFolders,
+  writeCurrent,
+  writePlayMode,
+  writeQueue,
+} from '@/utils/nativeModules/carWith'
+import { encodeRef, parseRef, toCarSong } from './ref'
+import {
+  handleSunConnected,
+  handleSunDisconnected,
+  handleSunNightMode,
+  initSunTheme,
+} from '@/core/init/sunTheme'
+import {
+  updateCarWithCollectState,
+  updateCarWithPlayMode,
+} from '@/plugins/player/utils'
+import {
+  addLoveMusics,
+  buildSnapshot,
+  defaultFolderForType,
+  hasSnapshot,
+  isLoveMusic,
+  loadLazyFolder,
+  persistRefs,
+  prefetchCovers,
+  prepareLocalCoverBoot,
+  refMusic,
+  refreshLoveFolder,
+  refreshPlaylistFolders,
+  refreshUserPlaylistFolder,
+  rememberMusic,
+  removeLoveByRefs,
+  resolveLocalMusicByPath,
+  songsOfFolder,
+} from './snapshot'
+
+type MusicInfo = LX.Music.MusicInfo
+
+let initialized = false
+/*
+  RN pauses JS timers whenever no Activity is resumed (JavaTimerManager), so a
+  plain setTimeout debounce never fires while the phone app stays in the
+  background: the car kept the old queue/current song/favorites until the app
+  was brought forward again. BackgroundTimer runs on a native Handler and keeps
+  working in the background.
+*/
+let publishTimer: number | null = null
+let lastQueueSig = ''
+let lastCurrentRef = ''
+
+const backgroundSetTimeout = (fn: () => void, ms: number): number =>
+  BackgroundTimer.setTimeout(fn, ms)
+
+const backgroundClearTimeout = (timer: number) => {
+  BackgroundTimer.clearTimeout(timer)
+}
+
+const currentMusic = (): MusicInfo | null => {
+  const value = playerState.playMusicInfo.musicInfo as any
+  if (!value) return null
+  if (value.metadata?.musicInfo) return value.metadata.musicInfo as MusicInfo
+  return value as MusicInfo
+}
+
+export const publishPlayback = async (force = false) => {
+  try {
+    const music = currentMusic()
+    const queue = (getListMusicSync(playerState.playInfo.playerListId) as MusicInfo[]).filter(
+      (item) => item?.id && item?.name
+    )
+    queue.forEach(rememberMusic)
+    rememberMusic(music)
+
+    const queueSongs = queue.slice(0, 1000).map(toCarSong)
+    const queueSig =
+      queueSongs.map((song) => song.id).join(',') + `#${playerState.playInfo.playIndex}`
+    const currentRef = music ? toCarSong(music).id : ''
+    const queueChanged = force || queueSig !== lastQueueSig
+    const currentChanged = force || currentRef !== lastCurrentRef
+
+    if (queueChanged) await writeQueue(JSON.stringify(queueSongs))
+    if (currentChanged) {
+      await writeCurrent(music ? JSON.stringify(toCarSong(music)) : 'null')
+    }
+    if (queueChanged) {
+      lastQueueSig = queueSig
+      void persistRefs()
+      void pushCarEvent('API_EVENT_PLAY_LIST_CHANGED')
+    }
+    if (currentChanged) {
+      lastCurrentRef = currentRef
+      void pushCarEvent('API_EVENT_PLAY_SONG_CHANGED')
+      void publishFavoriteState()
+    }
+  } catch (e: any) {
+    carWithLog('publish', `failed ${e?.message ?? e}`)
+  }
+}
+
+const schedulePublish = () => {
+  if (publishTimer) return
+  publishTimer = backgroundSetTimeout(() => {
+    publishTimer = null
+    void publishPlayback()
+  }, 120)
+}
+
+/**
+ * QQ's third-party API only defines three play modes:
+ * 0 = 列表循环, 1 = 单曲循环, 2 = 随机播放.
+ */
+const carPlayMode = (): number => {
+  switch (settingState.setting['player.togglePlayMethod']) {
+    case MUSIC_TOGGLE_MODE.singleLoop:
+      return 1
+    case MUSIC_TOGGLE_MODE.random:
+      return 2
+    default:
+      return 0
+  }
+}
+
+/**
+ * CarWith's own card labels use a different order:
+ * 0 = 随机, 1 = 单曲, 2 = 列表.
+ */
+const carCardPlayMode = (): number => {
+  switch (settingState.setting['player.togglePlayMethod']) {
+    case MUSIC_TOGGLE_MODE.random:
+      return 0
+    case MUSIC_TOGGLE_MODE.singleLoop:
+      return 1
+    default:
+      return 2
+  }
+}
+
+const settingFromCarPlayMode = (value: unknown) => {
+  const mode = Number(value)
+  if (!Number.isFinite(mode)) return null
+  switch (Math.trunc(mode)) {
+    case 0:
+      return MUSIC_TOGGLE_MODE.listLoop
+    case 1:
+      return MUSIC_TOGGLE_MODE.singleLoop
+    case 2:
+      return MUSIC_TOGGLE_MODE.random
+    default:
+      return null
+  }
+}
+
+let lastPlayMode = -1
+let playModeTimer: number | null = null
+
+/** Native answers getPlayMode from this file; the event updates the car label. */
+const publishPlayMode = async (force = false) => {
+  const mode = carPlayMode()
+  if (force) lastPlayMode = -1
+  if (mode === lastPlayMode) return
+  lastPlayMode = mode
+  try {
+    await writePlayMode(mode)
+    await updateCarWithPlayMode(carCardPlayMode())
+    await pushCarEventWithData('API_EVENT_PLAY_MODE_CHANGED', { playMode: mode })
+    carWithLog(
+      'mode',
+      `playMode=${mode} setting=${settingState.setting['player.togglePlayMethod']}`
+    )
+  } catch (e: any) {
+    carWithLog('mode', `publish failed ${e?.message ?? e}`)
+  }
+}
+
+const schedulePlayMode = () => {
+  if (playModeTimer) return
+  playModeTimer = backgroundSetTimeout(() => {
+    playModeTimer = null
+    void publishPlayMode()
+  }, 100)
+}
+
+let lastFavoriteSig = ''
+const publishFavoriteState = async (force = false) => {
+  const music = currentMusic()
+  if (!music) return
+  try {
+    const ref = encodeRef(music)
+    const favorite = await isLoveMusic(music)
+    const sig = `${ref}|${favorite ? 1 : 0}`
+    if (!force && sig === lastFavoriteSig) return
+    lastFavoriteSig = sig
+    await updateCarWithCollectState(favorite)
+    await pushCarEventWithData('API_EVENT_SONG_FAVORITE_STATE_CHANGED', { isFavorite: favorite })
+    carWithLog('favorite', `state=${favorite ? 1 : 0} ${music.name ?? ''}`)
+  } catch (e: any) {
+    carWithLog('favorite', `state failed ${e?.message ?? e}`)
+  }
+}
+
+let loveTimer: number | null = null
+const scheduleLoveRefresh = () => {
+  if (loveTimer) return
+  loveTimer = backgroundSetTimeout(() => {
+    loveTimer = null
+    void (async () => {
+      await refreshLoveFolder()
+      await publishFavoriteState(true)
+    })().catch((e: any) => carWithLog('favorite', `refresh failed ${e?.message ?? e}`))
+  }, 200)
+}
+
+/*
+  Phone-side list edits (add/remove songs, create/rename/delete playlists) must
+  reach the car even with the app in the background: rebuild only the affected
+  playlist folder (or the 我的歌单 container) instead of a full snapshot.
+*/
+let playlistRefreshTimer: number | null = null
+let playlistRefreshAll = false
+const pendingPlaylistIds = new Set<string>()
+
+const schedulePlaylistRefresh = (listId?: string) => {
+  if (listId) {
+    pendingPlaylistIds.add(listId)
+  } else {
+    playlistRefreshAll = true
+  }
+  if (playlistRefreshTimer) return
+  playlistRefreshTimer = backgroundSetTimeout(() => {
+    playlistRefreshTimer = null
+    const all = playlistRefreshAll
+    const ids = Array.from(pendingPlaylistIds)
+    playlistRefreshAll = false
+    pendingPlaylistIds.clear()
+    void (async () => {
+      if (all) await refreshPlaylistFolders()
+      else for (const id of ids) await refreshUserPlaylistFolder(id)
+    })().catch((e: any) => carWithLog('snapshot', `list refresh failed ${e?.message ?? e}`))
+  }, 300)
+}
+
+const resolveRef = (ref: string): MusicInfo | null => {
+  const direct = refMusic.get(ref)
+  if (direct) return direct
+  const parsed = parseRef(ref)
+  if (!parsed) return null
+  for (const music of refMusic.values()) {
+    if (String(music.source) === parsed.source && String(music.id) === parsed.id) return music
+  }
+  for (const music of getListMusicSync(playerState.playInfo.playerListId) as MusicInfo[]) {
+    if (String(music.source) === parsed.source && String(music.id) === parsed.id) {
+      rememberMusic(music)
+      return music
+    }
+  }
+  return null
+}
+
+/**
+ * The car echoes the opaque refs from its song list. A cold start may have
+ * lost the in-memory map, and local songs can also arrive as bare file paths,
+ * so resolve both before giving up on a heart tap.
+ */
+const resolveFavouriteMusics = async (refs: string[]): Promise<MusicInfo[]> => {
+  const out: MusicInfo[] = []
+  const seen = new Set<string>()
+  for (const value of refs) {
+    const ref = String(value ?? '').trim()
+    if (!ref) continue
+    let music = resolveRef(ref)
+    if (!music) {
+      const parsed = parseRef(ref)
+      if (parsed?.source === 'local') {
+        music = await resolveLocalMusicByPath(parsed.id)
+      } else if (parsed?.source === 'tx') {
+        const rawMid = parsed.id.replace(/^tx_/, '')
+        try {
+          const txSearch = (musicSdk as any)?.tx?.musicSearch
+          const list = toOnlineList(await txSearch?.searchByMid?.(rawMid))
+          music = list[0] ?? null
+        } catch {}
+      } else if (!parsed) {
+        music = await resolveLocalMusicByPath(ref)
+      }
+    }
+    if (!music?.id || !music.name) continue
+    const key = encodeRef(music)
+    if (seen.has(key)) continue
+    seen.add(key)
+    out.push(music)
+  }
+  return out
+}
+
+const valueToRefs = (value: any): string[] => {
+  if (Array.isArray(value)) return value.map(String).filter(Boolean)
+  if (typeof value === 'string' && value.trim()) {
+    const text = value.trim()
+    if (text.startsWith('[')) {
+      try {
+        const parsed = JSON.parse(text)
+        if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean)
+      } catch {}
+    }
+    return [text]
+  }
+  return []
+}
+
+const refsFromArgs = (args: any): string[] => {
+  const keys = [
+    'songIdList',
+    'songMidList',
+    'midList',
+    'mids',
+    'songMids',
+    'songIds',
+    'idList',
+    'ids',
+    'localPathList',
+    'localPaths',
+    'pathList',
+    'paths',
+  ]
+  for (const key of keys) {
+    const refs = valueToRefs(args?.[key])
+    if (refs.length) return refs
+  }
+  const singleKeys = ['songMid', 'songId', 'mid', 'mId', 'path', 'localPath', 'filePath']
+  for (const key of singleKeys) {
+    const refs = valueToRefs(args?.[key])
+    if (refs.length) return refs
+  }
+  return []
+}
+
+const argIndex = (args: any): number => {
+  const raw = args?.index ?? args?.songIndex ?? args?.position ?? args?.startIndex ?? 0
+  const index = Number(raw)
+  return Number.isFinite(index) && index > 0 ? Math.floor(index) : 0
+}
+
+const playRefs = async (refs: string[], index: number) => {
+  const resolved: MusicInfo[] = []
+  const wanted = Math.max(0, Math.min(index, refs.length - 1))
+  let target = -1
+  refs.forEach((ref, position) => {
+    const music = resolveRef(ref)
+    if (!music) return
+    if (position === wanted) target = resolved.length
+    resolved.push(music)
+  })
+  if (!resolved.length || target < 0) {
+    carWithLog('play', `unresolved refs=${refs.length} index=${index} first=${String(refs[0] ?? '').slice(0, 60)}`)
+    return false
+  }
+  /*
+    A startup restore that is still pending would replace this request: handlePlay
+    jumps to the restored track and returns. The car tap is the newer intent.
+  */
+  if ((global as any).lx.restorePlayInfo) {
+    carWithLog('play', 'drop startup restore')
+    ;(global as any).lx.restorePlayInfo = null
+  }
+  // The temp list accepts local and online MusicInfo alike; the player builds
+  // the queue from it exactly as it does for a UI-initiated play.
+  await setTempList(LIST_IDS.TEMP, resolved as any)
+  await playList(LIST_IDS.TEMP, target)
+  carWithLog('play', `queue=${resolved.length}/${refs.length} index=${target}`)
+  void publishPlayback(true)
+  return true
+}
+
+/**
+ * playFolderType is the car's one-tap "play this folder" call (radio stations,
+ * 我的收藏). The songs may not be in the snapshot yet, so fill the folder first.
+ */
+const playCarFolder = async (args: any) => {
+  let folderId = String(args?.folderId ?? args?.folder_id ?? args?.id ?? '')
+  const rawType = String(args?.folderType ?? args?.folder_type ?? args?.type ?? '')
+  const folderType = Number(rawType) || 0
+  const typeName = String(
+    args?.folderTypeName ?? args?.folder_type_name ?? args?.typeName ?? args?.name ?? rawType
+  )
+  if (!folderId) folderId = defaultFolderForType(folderType, typeName)
+  const index = argIndex(args)
+  if (!folderId) return false
+  let refs = songsOfFolder(folderId)
+  if (!refs.length) {
+    await loadLazyFolder(folderId, folderType)
+    refs = songsOfFolder(folderId)
+  }
+  if (!refs.length) {
+    carWithLog('play', `folder ${folderId}/${folderType} empty`)
+    return false
+  }
+  return await playRefs(refs, index)
+}
+
+const normalizeText = (value: any) =>
+  String(value ?? '')
+    .toLowerCase()
+    .replace(/[\s'"“”‘’.,，、/\\|&;；()（）\-[\]!！:：]/g, '')
+
+/**
+ * SDK search results are flat provider rows (songmid/img/...). Every UI path
+ * runs them through toNewMusicInfo, which builds the `meta` block the player
+ * dereferences when it starts a track. Voice paths bypassed that conversion,
+ * so the play call crashed on `meta.picUrl` before any audio started.
+ */
+const toOnlineList = (rawList: any): MusicInfo[] =>
+  Array.isArray(rawList)
+    ? rawList.map((item) => toNewMusicInfo(item)).filter((item): item is MusicInfo => !!item)
+    : []
+
+/** Exact QQ artist match for requests like "播放周杰伦". */
+const resolveQQArtist = async (keyword: string) => {
+  try {
+    const txSearch = (musicSdk as any)?.tx?.musicSearch
+    const result = await txSearch?.searchSinger?.(keyword, 1, 8)
+    const want = normalizeText(keyword)
+    if (!want) return null
+    return (
+      (result?.list ?? []).find((item: any) => normalizeText(item?.name) === want) ?? null
+    )
+  } catch (e: any) {
+    carWithLog('voice', `artist lookup "${keyword}" failed ${e?.message ?? e}`)
+    return null
+  }
+}
+
+/**
+ * "播放周杰伦" is not a song request: load the artist's hot catalogue so the
+ * queue holds more than the one track the assistant picked.
+ */
+const playArtistHotSongs = async (rawKeyword: string) => {
+  const keyword = String(rawKeyword || '').trim()
+  if (!keyword) return false
+  const artist = await resolveQQArtist(keyword)
+  if (!artist) return false
+  try {
+    const artistApi = (musicSdk as any)?.tx?.artist
+    const result = await artistApi?.getSongs?.(artist.mid || artist.id, 'hot', 50)
+    const list = toOnlineList(result?.list)
+    if (!list.length) return false
+    carWithLog('voice', `artist "${keyword}" -> ${list.length} songs`)
+    await setTempList(LIST_IDS.TEMP, list as any)
+    await playList(LIST_IDS.TEMP, 0)
+    void publishPlayback(true)
+    return true
+  } catch (e: any) {
+    carWithLog('voice', `artist "${keyword}" failed ${e?.message ?? e}`)
+  }
+  return false
+}
+
+/**
+ * The assistant sends a single mid. Search its "title singer" to rebuild the
+ * result list around it, so the car queue is the search page instead of one
+ * lonely track. Exact-mid match keeps the requested rendition as target.
+ */
+const searchQueueForMid = async (mid: string, keyword: string) => {
+  try {
+    const txSearch = (musicSdk as any)?.tx?.musicSearch
+    const result = await txSearch?.search?.(keyword, 1, 20)
+    const list = toOnlineList(result?.list)
+    if (!list.length) return null
+    const index = list.findIndex((item) => {
+      const meta = item.meta as any
+      return [meta?.songmid, meta?.songId, meta?.id].some(
+        (value) => value != null && String(value) === mid
+      )
+    })
+    return index >= 0 ? { list, index } : null
+  } catch (e: any) {
+    carWithLog('voice', `queue search "${keyword}" failed ${e?.message ?? e}`)
+    return null
+  }
+}
+
+const searchAndPlay = async (rawKeyword: string) => {
+  const keyword = String(rawKeyword || '').trim()
+  if (!keyword) return false
+  // "播放周杰伦" style requests: prefer the artist catalogue over one song.
+  if (await playArtistHotSongs(keyword)) return true
+  try {
+    let groups: any[] = []
+    // Voice requests are QQ songs. Query QQ directly first: the generic
+    // multi-source search waits for every other provider before it returns,
+    // which made the assistant card time out before audio started.
+    try {
+      const txSearch = (musicSdk as any)?.tx?.musicSearch
+      const txResult = await txSearch?.search?.(keyword, 1, 15)
+      if (txResult?.list?.length) groups.push(txResult)
+    } catch (e: any) {
+      carWithLog('voice', `qq search "${keyword}" failed ${e?.message ?? e}`)
+    }
+    if (!groups.length) {
+      groups = (await searchMusic({ name: keyword, singer: '', source: undefined, limit: 15 })) as any[]
+    }
+    const ordered = [...groups].sort(
+      (a, b) => (a?.source === 'tx' ? 0 : 1) - (b?.source === 'tx' ? 0 : 1)
+    )
+    const want = normalizeText(keyword)
+    for (const source of ordered) {
+      const raw = source?.list
+      const list = toOnlineList(raw)
+      if (!list.length) {
+        if (Array.isArray(raw) && raw.length) {
+          carWithLog('voice', `search "${keyword}" ${source?.source ?? '?'} convert failed raw=${raw.length}`)
+        }
+        continue
+      }
+      let target = 0
+      for (let i = 0; i < Math.min(list.length, 10); i++) {
+        const name = normalizeText(list[i]?.name)
+        if (name && want.includes(name)) {
+          target = i
+          break
+        }
+      }
+      const song = list[target]
+      carWithLog(
+        'voice',
+        `search "${keyword}" ${source?.source ?? '?'} -> ${song?.name ?? ''} ${song?.singer ?? ''}`
+      )
+      await setTempList(LIST_IDS.TEMP, list as any)
+      await playList(LIST_IDS.TEMP, target)
+      void publishPlayback(true)
+      return true
+    }
+    carWithLog('voice', `search "${keyword}" no result`)
+  } catch (e: any) {
+    carWithLog('voice', `search "${keyword}" failed ${e?.message ?? e}`)
+  }
+  return false
+}
+
+type QQSongInfo = { mid: string; name: string; singer: string }
+const qqInfoCache = new Map<string, QQSongInfo | null>()
+
+const fetchQQSongInfo = async (raw: string): Promise<QQSongInfo | null> => {
+  if (qqInfoCache.has(raw)) return qqInfoCache.get(raw) ?? null
+  let info: QQSongInfo | null = null
+  try {
+    const param = /^\d+$/.test(raw)
+      ? `songid=${encodeURIComponent(raw)}`
+      : `songmid=${encodeURIComponent(raw)}`
+    const url =
+      `https://c.y.qq.com/v8/fcg-bin/fcg_play_single_song.fcg?${param}` +
+      `&format=json&platform=yqq&needNewCode=0&t=${Date.now()}`
+    const response = await fetch(url, {
+      headers: {
+        'User-Agent':
+          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
+        Referer: 'https://y.qq.com/',
+      },
+    })
+    const json: any = await response.json()
+    const item = json?.data?.[0]
+    if (item?.name) {
+      const singer = (item.singer ?? [])
+        .map((entry: any) => entry?.name)
+        .filter(Boolean)
+        .join(' ')
+      info = { mid: String(item.mid ?? raw), name: String(item.name), singer }
+    }
+  } catch (e: any) {
+    carWithLog('voice', `qq api ${raw.slice(0, 40)} failed ${e?.message ?? e}`)
+  }
+  qqInfoCache.set(raw, info)
+  return info
+}
+
+/**
+ * A voice request carries a QQ catalogue mid/id which this app never handed
+ * out. Resolve it to a real song instead of ignoring the command.
+ */
+const playUnknownRef = async (ref: string) => {
+  const parsed = parseRef(ref)
+  const source = parsed?.source ?? 'tx'
+  const raw = String(parsed?.id ?? ref ?? '').trim()
+  if (!raw || /[\\/]/.test(raw)) return false
+
+  if (source === 'tx' && /^[0-9A-Za-z]{10,16}$/.test(raw)) {
+    try {
+      const txSearch = (musicSdk as any)?.tx?.musicSearch
+      const rawList = await txSearch?.searchByMid?.(raw)
+      const list = toOnlineList(rawList)
+      if (list.length) {
+        const song = list[0]
+        carWithLog('voice', `mid ${raw} -> ${song?.name ?? ''} ${song?.singer ?? ''}`)
+        const keyword = `${song?.name ?? ''} ${song?.singer ?? ''}`.trim()
+        const queue = keyword ? await searchQueueForMid(raw, keyword) : null
+        if (queue) {
+          carWithLog('voice', `mid ${raw} queue=${queue.list.length} index=${queue.index}`)
+          await setTempList(LIST_IDS.TEMP, queue.list as any)
+          await playList(LIST_IDS.TEMP, queue.index)
+        } else {
+          carWithLog('voice', `mid ${raw} queue=1 (search miss)`)
+          await setTempList(LIST_IDS.TEMP, list as any)
+          await playList(LIST_IDS.TEMP, 0)
+        }
+        void publishPlayback(true)
+        return true
+      }
+      if (Array.isArray(rawList) && rawList.length) {
+        carWithLog('voice', `mid ${raw} convert failed raw=${rawList.length}`)
+      }
+    } catch (e: any) {
+      carWithLog('voice', `mid ${raw} failed ${e?.message ?? e}`)
+    }
+  }
+
+  const info = await fetchQQSongInfo(raw)
+  if (!info) {
+    carWithLog('voice', `unresolved ref ${raw.slice(0, 40)}`)
+    return false
+  }
+  return await searchAndPlay(`${info.name} ${info.singer}`.trim())
+}
+
+const playWithVoiceArgs = async (args: any) => {
+  const keyword = args?.keyword || args?.query || args?.search_key
+  if (keyword) return await searchAndPlay(String(keyword))
+  return false
+}
+
+/**
+ * Entry points for the MediaSession voice channel (XiaoAi drives the active
+ * session through onPlayFromSearch / onPlayFromMediaId). They reuse the same
+ * search/ref resolution as the CarWith binder so all voice channels behave
+ * identically.
+ */
+export const handleVoiceSearch = async (rawKeyword: string) => {
+  const keyword = String(rawKeyword || '').trim()
+  if (!keyword) return false
+  carWithLog('voice', `session search "${keyword}"`)
+  return await searchAndPlay(keyword)
+}
+
+export const handleVoiceId = async (rawId: string) => {
+  const id = String(rawId || '').trim()
+  if (!id) return false
+  carWithLog('voice', `session id "${id.slice(0, 120)}"`)
+  if (await playRefs([id], 0)) return true
+  return await playUnknownRef(id)
+}
+
+export const handleVoiceArtist = async (rawName: string) => {
+  const name = String(rawName || '').trim()
+  if (!name) return false
+  carWithLog('voice', `session artist "${name}"`)
+  return await searchAndPlay(name)
+}
+
+/**
+ * Heart tap on the CarWith now-playing card. Toggles the current song in the
+ * app's 我的收藏 (LIST_IDS.LOVE) and republishes COLLECT_STATE so the heart
+ * fills (or empties) right away.
+ */
+export const handleCarCollect = async () => {
+  const music = currentMusic()
+  if (!music) {
+    carWithLog('favorite', 'card collect without current song')
+    return
+  }
+  try {
+    const favorite = await isLoveMusic(music)
+    if (favorite) {
+      const removed = await removeLoveByRefs([encodeRef(music)])
+      carWithLog('favorite', `card remove ${removed} ${music.name ?? ''}`)
+      await updateCarWithCollectState(false)
+    } else {
+      const added = await addLoveMusics([music])
+      carWithLog('favorite', `card add ${added} ${music.name ?? ''}`)
+      await updateCarWithCollectState(added ? true : await isLoveMusic(music))
+    }
+    scheduleLoveRefresh()
+  } catch (e: any) {
+    carWithLog('favorite', `card toggle failed ${e?.message ?? e}`)
+  }
+}
+
+const handleCommand = async (cmd: string, args: any) => {
+  switch (cmd) {
+    case 'playSongId':
+    case 'playSongMid':
+    case 'playSongLocalPath': {
+      if (await playWithVoiceArgs(args)) break
+      const refs = refsFromArgs(args)
+      if (!refs.length) break
+      const played = await playRefs(refs, 0)
+      if (!played) await playUnknownRef(refs[0])
+      break
+    }
+    case 'playSongIdAtIndex':
+    case 'playSongMidAtIndex': {
+      if (await playWithVoiceArgs(args)) break
+      const refs = refsFromArgs(args)
+      if (!refs.length) break
+      const index = argIndex(args)
+      const played = await playRefs(refs, index)
+      if (!played) {
+        const target = refs[Math.max(0, Math.min(index, refs.length - 1))]
+        await playUnknownRef(target)
+      }
+      break
+    }
+    case 'playMusic':
+    case 'resumeMusic':
+      await ensurePlayerReady()
+      play()
+      break
+    case 'togglePlay':
+    case 'togglePlayPause':
+      await ensurePlayerReady()
+      if (playerState.isPlay) await pause()
+      else play()
+      break
+    case 'pauseMusic':
+    case 'stopMusic':
+      await pause()
+      break
+    case 'skipToNext':
+      await playNext()
+      break
+    case 'skipToPrevious':
+      await playPrev()
+      break
+    case 'setPlayMode':
+    case 'setPlayModeWithRet': {
+      // Official Data.PlayMode: 0=列表循环, 1=单曲循环, 2=随机播放.
+      const target = settingFromCarPlayMode(args?.playMode ?? args?.mode)
+      if (target) updateSetting({ 'player.togglePlayMethod': target })
+      else carWithLog('mode', `ignore playMode=${args?.playMode ?? args?.mode}`)
+      break
+    }
+    case 'addToFavourite':
+    case 'addToFavorite':
+    case 'addLocalPathToFavourite':
+    case 'addLocalPathToFavorite': {
+      const refs = refsFromArgs(args)
+      if (!refs.length) {
+        carWithLog('favorite', 'add without refs')
+        await publishFavoriteState(true)
+        break
+      }
+      const musics = await resolveFavouriteMusics(refs)
+      const added = await addLoveMusics(musics)
+      carWithLog('favorite', `add ${added}/${refs.length}`)
+      scheduleLoveRefresh()
+      if (!added) await publishFavoriteState(true)
+      break
+    }
+    case 'removeFromFavourite':
+    case 'removeFromFavorite':
+    case 'removeLocalPathFromFavourite':
+    case 'removeLocalPathFromFavorite': {
+      const refs = refsFromArgs(args)
+      const removed = await removeLoveByRefs(refs)
+      carWithLog('favorite', `remove ${removed}/${refs.length}`)
+      scheduleLoveRefresh()
+      break
+    }
+    case 'isFavouriteMid':
+    case 'isFavoriteMid':
+    case 'isFavouriteLocalPath':
+    case 'isFavoriteLocalPath':
+      // Native answers these from its favourites cache without waiting for JS.
+      break
+    case 'playFolderType':
+    case 'playFolder':
+      await playCarFolder(args)
+      break
+    case 'playKeyword':
+      await searchAndPlay(String(args?.keyword || ''))
+      break
+    case 'warmPlayer':
+      // XiaoAi launches the app first and only then drives the active
+      // MediaSession; binding the native player here gives it a target during
+      // its spinner instead of timing out into an unplayable result list.
+      await ensurePlayerReady()
+      carWithLog('player', 'session warm')
+      break
+    case 'playArtist':
+    case 'playSinger':
+      await searchAndPlay(
+        String(args?.keyword || args?.singer || args?.singerName || args?.artist || args?.name || '')
+      )
+      break
+    case 'deepLink':
+      await handleDeepLink(String(args?.url || ''))
+      break
+    default:
+      carWithLog('command', `unhandled ${cmd}`)
+  }
+  schedulePublish()
+}
+
+const safeHandleCommand = async (cmd: string, args: any) => {
+  try {
+    let brief = ''
+    try {
+      brief = JSON.stringify(args ?? {}).slice(0, 400)
+    } catch {}
+    carWithLog('js', `${cmd} ${brief}`)
+    await handleCommand(cmd, args)
+    const startsPlayback =
+      cmd.startsWith('play') ||
+      cmd === 'togglePlay' ||
+      cmd === 'togglePlayPause' ||
+      cmd === 'resumeMusic'
+    if (!startsPlayback) return
+    // Whether audio really started is the one thing the call trace cannot show,
+    // so re-check once the URL fetch had time to finish.
+    backgroundSetTimeout(() => {
+      const music = currentMusic()
+      carWithLog(
+        'play',
+        `state play=${playerState.isPlay} status=${playerState.statusText ?? ''} song=${music?.name ?? 'none'}`
+      )
+      /*
+        A play command that finished without a URL fetch and without any player
+        state is the "idle exit left a half-dead player" signature. Repair the
+        native side once and resume; statusText/gettingUrlId being set means a
+        normal fetch is still in flight and must not be interrupted.
+      */
+      if (!playerState.isPlay && !playerState.statusText && !global.lx.gettingUrlId && music) {
+        carWithLog('play', 'silent start, retry player')
+        /*
+          force: the first attempt may have been abandoned in a pending native
+          bind. Reusing that promise is exactly how one dead voice request used
+          to silence every later trigger until the app was restarted.
+        */
+        void ensurePlayerReady({ force: true })
+          .then(() => play())
+          .catch((e: any) => carWithLog('play', `retry failed ${e?.message ?? e}`))
+      }
+    }, 5_000)
+  } catch (e: any) {
+    carWithLog('command', `${cmd} failed ${e?.message ?? e}`)
+  }
+}
+
+const decodeParams = (query: string) => {
+  const params: Record<string, string> = {}
+  for (const part of query.split('&')) {
+    if (!part) continue
+    const index = part.indexOf('=')
+    const key = index >= 0 ? part.slice(0, index) : part
+    const value = index >= 0 ? part.slice(index + 1) : ''
+    try {
+      params[decodeURIComponent(key)] = decodeURIComponent(value)
+    } catch {
+      params[key] = value
+    }
+  }
+  return params
+}
+
+const pickString = (sources: Record<string, any>[], keys: string[]): string => {
+  for (const source of sources) {
+    for (const key of keys) {
+      const value = source?.[key]
+      if (value != null && String(value).trim()) return String(value).trim()
+    }
+  }
+  return ''
+}
+
+const splitMids = (value: string): string[] =>
+  value
+    .split(/[,;|\s]+/)
+    .map((item) => item.trim())
+    .filter(Boolean)
+
+/**
+ * Some voice clients (launcher integrations) put a UTF-8/base64 encoded
+ * keyword into the deep link. Chinese text decodes to valid UTF-8; arbitrary
+ * ASCII words usually fail the decode and are returned untouched.
+ */
+const decodeMaybeBase64 = (value: string): string => {
+  const text = value.trim()
+  const atobFn = (global as any)?.atob as ((input: string) => string) | undefined
+  if (typeof atobFn !== 'function') return text
+  if (text.length < 8 || text.length % 4 === 1 || !/^[A-Za-z0-9+/=_-]+$/.test(text)) return text
+  try {
+    const normalized = text.replace(/-/g, '+').replace(/_/g, '/')
+    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
+    const binary = atobFn(padded)
+    let encoded = ''
+    for (let i = 0; i < binary.length; i++) {
+      encoded += `%${binary.charCodeAt(i).toString(16).padStart(2, '0')}`
+    }
+    const decoded = decodeURIComponent(encoded)
+    if (decoded && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(decoded)) return decoded
+  } catch {}
+  return text
+}
+
+const DEEP_LINK_SCHEMES = ['qqmusicactive://', 'musictv://', 'qqmusic://']
+
+const handleDeepLink = async (url: string) => {
+  if (!DEEP_LINK_SCHEMES.some((scheme) => url.startsWith(scheme))) return
+  const query = url.split('?')[1] ?? ''
+  const params = decodeParams(query)
+  let payload: Record<string, any> = {}
+  if (params.p) {
+    try {
+      payload = JSON.parse(params.p)
+    } catch {
+      try {
+        payload = JSON.parse(decodeURIComponent(params.p))
+      } catch {}
+    }
+  }
+  const sources = [payload, params]
+  carWithLog(
+    'deeplink',
+    `scheme=${url.split('://')[0]} action=${params.action ?? payload.action ?? ''} ` +
+      `search=${pickString(sources, ['search_key', 'keyword', 'query', 'q'])} ` +
+      `m0=${params.m0 ?? payload.m0 ?? ''} m1=${params.m1 ?? payload.m1 ?? ''} ` +
+      `mb=${params.mb ?? payload.mb ?? ''}`
+  )
+
+  // QQ "continue playing" links carry no song at all.
+  if (/resumeSong|continueplay/i.test(url)) {
+    await ensurePlayerReady()
+    play()
+    return
+  }
+
+  const rawKeyword = pickString(sources, [
+    'search_key',
+    'keyword',
+    'query',
+    'q',
+    'songName',
+    'name',
+  ])
+  const keyword = rawKeyword ? decodeMaybeBase64(rawKeyword) : ''
+  if (keyword) {
+    await searchAndPlay(keyword)
+    return
+  }
+
+  const mid = pickString(sources, [
+    'm0',
+    'm1',
+    'mb',
+    'songmid',
+    'songMid',
+    'mid',
+    'songid',
+    'songId',
+    'id',
+  ])
+  const mids = mid ? splitMids(mid) : []
+  if (mids.length) {
+    await playUnknownRef(mids[0])
+    return
+  }
+  carWithLog('deeplink', 'no keyword or mid')
+}
+
+const handleNightMode = (mode: number) => {
+  if (mode !== 0 && mode !== 1) return
+  updateSetting({ 'common.isDarkTheme': mode === 1 })
+  setShouldUseDarkColors(mode === 1)
+  void getTheme().then((theme) => (theme ? applyTheme(theme) : undefined))
+  carWithLog('theme', `apply ${mode === 1 ? 'dark' : 'light'}`)
+}
+
+const onDisconnected = () => {
+  carWithLog('disconnect', 'pause')
+  void pause()
+}
+
+/**
+ * Native parks a browse reply (executeAsync does not time out on the car side)
+ * and asks JS for the missing folder/songs. This is also the cold-start path:
+ * the request itself wakes the headless runtime, so opening a playlist on the
+ * car no longer requires the phone app to be in the foreground.
+ */
+const inFlightFolderNeeds = new Set<string>()
+
+const handleFolderNeed = async (folderId: string, folderType: number, kind: string) => {
+  const id = String(folderId ?? '')
+  const type = Number(folderType) || 0
+  const need = `${kind}|${id}|${type}`
+  if (inFlightFolderNeeds.has(need)) return
+  inFlightFolderNeeds.add(need)
+  backgroundSetTimeout(() => inFlightFolderNeeds.delete(need), 60_000)
+  try {
+    if (kind === 'folder') {
+      // A folder/container list: the snapshot builder owns these. On a cold
+      // start it has just been rebuilt, so normally this answers immediately.
+      if (!hasSnapshot()) await buildSnapshot()
+      await folderReady(id, type)
+    } else {
+      await loadLazyFolder(id, type)
+    }
+  } catch (e: any) {
+    carWithLog('browse', `${kind} ${id}/${type} failed ${e?.message ?? e}`)
+    await folderReady(id, type).catch(() => {})
+  }
+}
+
+/**
+ * Browsing requests that arrived while the runtime was still booting. Native
+ * also replays them as events, but taking the list explicitly makes the
+ * headless task wait for these loads before it ends.
+ */
+const processPendingFolderRequests = async () => {
+  let list: Array<{ folderId?: string; folderType?: number; kind?: string }> = []
+  try {
+    const raw = await takePendingFolders()
+    const parsed = JSON.parse(raw)
+    if (Array.isArray(parsed)) list = parsed
+  } catch {}
+  if (!list.length) return
+  carWithLog('browse', `pending folders n=${list.length}`)
+  await Promise.allSettled(
+    list.map((item) =>
+      handleFolderNeed(String(item?.folderId ?? ''), Number(item?.folderType) || 0, String(item?.kind ?? 'songs'))
+    )
+  )
+}
+
+const subscribe = () => {
+  onCarWithEvent('CarWithCommand', (payload) => {
+    void safeHandleCommand(String(payload?.cmd ?? ''), payload?.args ?? {})
+  })
+  onCarWithEvent('CarWithNeedFolder', (payload) => {
+    void handleFolderNeed(
+      String(payload?.folderId ?? ''),
+      Number(payload?.folderType) || 0,
+      String(payload?.kind ?? 'songs')
+    )
+  })
+  onCarWithEvent('CarWithDeepLink', (payload) => {
+    void handleDeepLink(String(payload?.url ?? ''))
+  })
+  onCarWithEvent('CarWithNightMode', (payload) => {
+    /*
+      Kuwo: transient theme-follow (reverts on disconnect, never writes the
+      user's theme settings). QQ keeps the 06c behaviour below.
+    */
+    if (isCarWithKuwo()) handleSunNightMode(Number(payload?.mode))
+    else handleNightMode(Number(payload?.mode))
+  })
+  onCarWithEvent('CarWithConnected', (payload) => {
+    handleSunConnected(Number(payload?.mode))
+  })
+  onCarWithEvent('CarWithDisconnected', () => {
+    onDisconnected()
+    handleSunDisconnected()
+  })
+  onCarWithEvent('CarWithReconnect', () => {
+    void resumeCarWith()
+  })
+
+  const anyGlobal = global as any
+  anyGlobal.state_event?.on?.('playMusicInfoChanged', schedulePublish)
+  anyGlobal.state_event?.on?.('playInfoChanged', schedulePublish)
+  anyGlobal.state_event?.on?.('playStateChanged', schedulePublish)
+  anyGlobal.state_event?.on?.('configUpdated', (keys: string[]) => {
+    if (Array.isArray(keys) && keys.includes('player.togglePlayMethod')) schedulePlayMode()
+  })
+  anyGlobal.app_event?.on?.('myListMusicUpdate', (ids: string[]) => {
+    if (Array.isArray(ids) && ids.includes(LIST_IDS.LOVE)) scheduleLoveRefresh()
+  })
+
+  // User playlist create/rename/delete/reorder and song edits.
+  const listEvent = anyGlobal.list_event
+  if (listEvent?.on) {
+    const onMetaChanged = () => schedulePlaylistRefresh()
+    for (const name of [
+      'list_create',
+      'list_remove',
+      'list_update',
+      'list_update_position',
+      'list_data_overwrite',
+    ]) {
+      listEvent.on(name, onMetaChanged)
+    }
+    const onMusicChanged = (listId: string) => {
+      if (typeof listId === 'string' && listId) schedulePlaylistRefresh(listId)
+      else schedulePlaylistRefresh()
+    }
+    for (const name of [
+      'list_music_add',
+      'list_music_remove',
+      'list_music_overwrite',
+      'list_music_clear',
+      'list_music_update_position',
+      'list_music_update',
+    ]) {
+      listEvent.on(name, onMusicChanged)
+    }
+    listEvent.on('list_music_move', (fromId: string, toId: string) => {
+      if (fromId) schedulePlaylistRefresh(fromId)
+      if (toId) schedulePlaylistRefresh(toId)
+    })
+  }
+}
+
+const loadRefs = async () => {
+  const raw = await readRefs()
+  if (!raw) return
+  try {
+    const parsed = JSON.parse(raw) as Record<string, MusicInfo>
+    for (const [ref, music] of Object.entries(parsed)) {
+      if (music?.id && music?.name) refMusic.set(ref, music)
+    }
+  } catch (e: any) {
+    carWithLog('snapshot', `refs parse failed ${e?.message ?? e}`)
+  }
+}
+
+const handlePendingCommands = async (raw: string) => {
+  if (!raw) return
+  let list: any[] = []
+  try {
+    const parsed = JSON.parse(raw)
+    list = Array.isArray(parsed) ? parsed : [parsed]
+  } catch {
+    return
+  }
+  if (!list.length) return
+  carWithLog('init', `pending n=${list.length}`)
+  const now = Date.now()
+  for (const item of list) {
+    const cmd = String(item?.cmd ?? '')
+    const ts = Number(item?.ts) || 0
+    // A command queued while the UI could not start must not fire days later.
+    if (ts && now - ts > 10 * 60 * 1000) {
+      carWithLog('init', `skip stale ${cmd}`)
+      continue
+    }
+    await safeHandleCommand(cmd, item?.args ?? {})
+  }
+}
+
+/**
+ * Called once from core/init after settings, player and list data are ready.
+ * Everything here is a no-op in a normal (non-CarWith) build.
+ */
+export const initCarWith = async () => {
+  if (initialized || !isCarWithBuild()) return
+  initialized = true
+  const projection = isCarWithKuwo()
+  try {
+    await loadRefs()
+    subscribe()
+    if (projection) initSunTheme()
+    if (!projection) {
+      // A snapshot from the previous build can still hold local songs without
+      // artwork; clear it first so the car waits for the rebuilt list instead of
+      // showing blank tiles once more.
+      await prepareLocalCoverBoot()
+    }
+    // Atomically marks JS ready and returns everything the car sent while the
+    // runtime was booting. Playback is handled before the (slow) snapshot.
+    const pending = await activateCarWith()
+    await handlePendingCommands(pending)
+    if (projection) {
+      /*
+        A projected Kuwo app is kept alive for voice control. XiaoAi launches
+        it and then drives the active MediaSession, so the session has to exist
+        even before any song is chosen; otherwise the assistant spins, times
+        out and shows a result list it cannot play.
+      */
+      void ensurePlayerReady()
+        .then(() => carWithLog('player', 'session warm ready'))
+        .catch((e: any) => carWithLog('player', `session warm failed ${e?.message ?? e}`))
+    }
+    // Persist the current order before the car renders its control bar; native
+    // answers getPlayMode from this file even when JS is asleep.
+    await publishPlayMode(true)
+    if (!projection) {
+      await buildSnapshot()
+      // Folder requests that were parked before the runtime existed. Answering
+      // them here is what makes car browsing work with a headless cold start.
+      await processPendingFolderRequests()
+    }
+    await publishPlayback(true)
+    void pushCarEvent('API_EVENT_LOGIN_STATE_CHANGED')
+    if (!projection) {
+      // List data can finish loading after init in some login paths; refresh once.
+      backgroundSetTimeout(() => {
+        void buildSnapshot()
+          .catch(() => {})
+          .then(() => prefetchCovers())
+          .catch(() => {})
+      }, 5000)
+    }
+    carWithLog('init', projection ? 'ready (kuwo projection)' : 'ready')
+  } catch (e: any) {
+    carWithLog('init', `failed ${e?.message ?? e}`)
+  }
+}
+
+/**
+ * Called on every headless wake-up. The first one is covered by initCarWith;
+ * later ones matter when native queued a command because it considered JS not
+ * ready (a runtime that stayed alive but was re-flagged). Without this pass
+ * such a tap would sit in the pending file until the app UI was opened again.
+ */
+export const resumeCarWith = async () => {
+  if (!initialized || !isCarWithBuild()) return
+  try {
+    /*
+      A live JS runtime can still hold a dead native player after the CarWith
+      idle exit. Repair it on every wake-up, but do not create a player here for
+      a browse-only cold start: the first real play command does that itself.
+    */
+    if (isInitialized()) {
+      await ensurePlayerReady().catch((e: any) => {
+        carWithLog('player', `ready check failed ${e?.message ?? e}`)
+      })
+    }
+    const pending = await activateCarWith()
+    await handlePendingCommands(pending)
+  } catch (e: any) {
+    carWithLog('init', `resume failed ${e?.message ?? e}`)
+  }
+}
+
+export { buildSnapshot, loadLazyFolder }
diff --git a/src/core/carwith/ref.ts b/src/core/carwith/ref.ts
new file mode 100644
index 0000000..08dc142
--- /dev/null
+++ b/src/core/carwith/ref.ts
@@ -0,0 +1,83 @@
+const PREFIX = 'cw1'
+
+type MusicInfo = LX.Music.MusicInfo
+
+/**
+ * The car renders artwork with its own image loader in a modern-target app,
+ * which refuses cleartext HTTP. Provider covers are frequently handed out as
+ * `http://` (or protocol relative), so upgrade them before they leave the app.
+ */
+export const normalizeCarCoverUrl = (value: unknown): string => {
+  if (typeof value !== 'string') return ''
+  const text = value.trim()
+  if (!text || text === 'null') return ''
+  if (text.startsWith('//')) return `https:${text}`
+  if (/^http:\/\//i.test(text)) return `https://${text.slice(7)}`
+  return text
+}
+
+/**
+ * The car echoes {id, mid} back verbatim. Keeping our own compact reference in
+ * both fields means a play command can be resolved without a numeric id table.
+ */
+export const encodeRef = (music: MusicInfo): string =>
+  `${PREFIX}|${music.source}|${encodeURIComponent(String(music.id))}`
+
+export const parseRef = (ref: string): { source: string; id: string } | null => {
+  if (!ref.startsWith(`${PREFIX}|`)) return null
+  const first = ref.indexOf('|', PREFIX.length + 1)
+  if (first < 0) return null
+  const source = ref.slice(PREFIX.length + 1, first)
+  const raw = ref.slice(first + 1)
+  try {
+    return { source, id: decodeURIComponent(raw) }
+  } catch {
+    return { source, id: raw }
+  }
+}
+
+const intervalToMs = (interval?: string | null) => {
+  if (!interval) return 0
+  const parts = interval.split(':')
+  let seconds = 0
+  for (const part of parts) {
+    const value = parseInt(part, 10)
+    if (!isNaN(value)) seconds = seconds * 60 + value
+  }
+  return seconds * 1000
+}
+
+export interface CarSong {
+  id: string
+  mid: string
+  title: string
+  type: number
+  duration: number
+  genre: string
+  isAudition: boolean
+  isOrigin: boolean
+  singer: { id: number; mid: string; title: string }
+  album: { id: number; mid: string; title: string; coverUri: string }
+}
+
+export const toCarSong = (music: MusicInfo): CarSong => {
+  const meta = music.meta as any
+  const ref = encodeRef(music)
+  return {
+    id: ref,
+    mid: ref,
+    title: music.name || '',
+    type: 0,
+    duration: intervalToMs(music.interval),
+    genre: '',
+    isAudition: false,
+    isOrigin: true,
+    singer: { id: 0, mid: '', title: music.singer || '' },
+    album: {
+      id: Number(meta?.albumId) || 0,
+      mid: String(meta?.albumId ?? ''),
+      title: meta?.albumName || '',
+      coverUri: normalizeCarCoverUrl(meta?.picUrl),
+    },
+  }
+}
diff --git a/src/core/carwith/snapshot.ts b/src/core/carwith/snapshot.ts
new file mode 100644
index 0000000..2e0b57e
--- /dev/null
+++ b/src/core/carwith/snapshot.ts
@@ -0,0 +1,1408 @@
+import { LIST_IDS } from '@/config/constant'
+import { addListMusics, getListMusics, getUserLists, removeListMusics } from '@/core/list'
+import { getListDetail } from '@/core/leaderboard'
+import { findOnlineCoverUrl } from '@/core/music/utils'
+import { getLibrary } from '@/screens/Home/Views/LocalMusic/persistence'
+import { toMusicInfo } from '@/screens/Home/Views/LocalMusic/utils'
+import { getPlayHistory } from '@/utils/data'
+import { toNewMusicInfo } from '@/utils'
+import musicSdk from '@/utils/musicSdk'
+import txDailyRec from '@/utils/musicSdk/tx/dailyRec'
+import wyDailyRec from '@/utils/musicSdk/wy/dailyRec'
+import wyExtended from '@/utils/musicSdk/wy/extended'
+import kgDailyRec from '@/utils/musicSdk/kg/dailyRec'
+import settingState from '@/store/setting/state'
+import BackgroundTimer from 'react-native-background-timer'
+import { getData, saveData } from '@/plugins/storage'
+import { carWithLog, folderReady, readSnapshot, writeFavorites, writeRefs, writeSnapshot } from '@/utils/nativeModules/carWith'
+import { encodeRef, normalizeCarCoverUrl, parseRef, toCarSong, type CarSong } from './ref'
+import type { CarFolder, CarSnapshot } from './types'
+
+type MusicInfo = LX.Music.MusicInfo
+
+const FOLDER_LOCAL = 100
+const FOLDER_MY_LIST = 5
+const FOLDER_RANK = 2
+const FOLDER_RECOMMEND = 3
+const SONGS_PLAYLIST = 105
+const SONGS_RANK = 102
+/** Official FolderType.RECOMMEND_FOLDER_SONG_LIST. */
+const SONGS_RECOMMEND = 103
+/** Official FolderType.RADIO_SONG_LIST. */
+const SONGS_RADIO = 107
+/** Official FolderType.PERSONAL_RADIO_FOLDER_SONG_LIST. */
+const SONGS_PERSONAL_RADIO = 104
+const SONGS_LIKED = 201
+
+const ROOT_LOCAL = 'cw_local'
+const ROOT_PLAYLISTS = 'cw_playlists'
+const ROOT_RECOMMEND = 'cw_recommend'
+const ROOT_RANKS = 'cw_ranks'
+const ID_LOCAL_ALL = 'cw_local_all'
+const ID_LOVE = 'cw_love'
+const ID_RECENT = 'cw_recent'
+const ID_RADIO_FM = 'cw_radio_fm'
+const ID_RADIO_PERSONAL = 'cw_radio_personal'
+const ID_RADIO_HOT = 'cw_radio_hot'
+const ID_RADIO_KG = 'cw_radio_kg'
+
+const REC_TX_DAILY = 'cw_rec_tx_daily'
+const REC_TX_GUESS = 'cw_rec_tx_guess'
+const REC_TX_HOT = 'cw_rec_tx_hot'
+const REC_WY_DAILY = 'cw_rec_wy_daily'
+const PUBLIC_HOT_LIST = 'tx__26'
+
+const REC_CACHE_KEY = 'carwith.recommendPlaylists.v2'
+const REC_CACHE_TTL = 6 * 60 * 60 * 1000
+const REC_LIMIT = 18
+/** QQ playlist categories that suit driving: 旅行 / 背景音乐 / DJ神曲. */
+const REC_CATEGORY_TAGS = [36, 107, 3357] as const
+const LOCAL_COVER_KEY = 'carwith.localCovers.v1'
+const LOCAL_COVER_TTL = 7 * 24 * 60 * 60 * 1000
+const LOCAL_COVER_FAIL_TTL = 6 * 60 * 60 * 1000
+const LOCAL_COVER_BATCH = 40
+const LOCAL_COVER_CONCURRENCY = 4
+
+/*
+ * The car is used while driving, so its shelves should not be dominated by
+ * foreign-language playlists. Names are the only metadata available before a
+ * folder is opened, so filter on obvious language markers and on Hangul/Kana
+ * characters, plus a ratio guard for English-only titles.
+ */
+const PLAYLIST_FOREIGN_RE =
+  /(欧美|韩国|韩语|韩流|日本|日语|日系|日韩|美国|英国|法国|德国|德语|俄语|俄罗斯|俄式|越南|泰语|外语|英文|英语|Billboard|Oricon|Melon|JOOX|Beatport|K-?POP|J-?POP|KPOP|JPOP|ACG|动漫)/i
+const PLAYLIST_HANGUL_RE = /[\uac00-\ud7af]/
+const PLAYLIST_KANA_RE = /[\u3040-\u30ff]/
+const PLAYLIST_CJK_RE = /[\u3400-\u9fff]/g
+const PLAYLIST_LATIN_RE = /[A-Za-z]/g
+/** Strong driving words; used to surface car playlists above generic rows. */
+const CAR_PLAYLIST_RE =
+  /(车载|开车|驾车|驾驶|自驾|通勤|兜风|夜驾|高速|公路|路上|骑行|摩旅|飙车|飞驰|油门|引擎|马力|车厢|困意|长途|出行|旅途)/
+/** Charts to hide from the car's 排行榜 shelf; TOP500/KTV/DJ stay. */
+const CHART_FOREIGN_RE =
+  /(欧美|韩国|韩语|韩流|日本|日语|日系|日韩|美国|英国|法国|德国|德语|俄语|俄罗斯|越南|泰语|外语|英文|英语|Billboard|Oricon|Melon|JOOX|Beatport|K-?POP|J-?POP|KPOP|JPOP|ACG|动漫|UK排行榜|UK榜)/i
+
+const isForeignPlaylistName = (name: string) => {
+  if (!name) return true
+  if (PLAYLIST_FOREIGN_RE.test(name)) return true
+  if (PLAYLIST_HANGUL_RE.test(name) || PLAYLIST_KANA_RE.test(name)) return true
+  const cjk = (name.match(PLAYLIST_CJK_RE) ?? []).length
+  const latin = (name.match(PLAYLIST_LATIN_RE) ?? []).length
+  if (!cjk && latin >= 3) return true
+  return latin >= 8 && latin > cjk * 2
+}
+
+const isCarPlaylistName = (name: string) => CAR_PLAYLIST_RE.test(name)
+
+type RecPlaylist = { id: string; name: string; cover: string }
+type CoverCacheEntry = { url: string; at: number }
+
+/** Every song handed to the car, keyed by its opaque reference. */
+export const refMusic = new Map<string, MusicInfo>()
+let currentSnapshot: CarSnapshot | null = null
+let buildTask: Promise<void> | null = null
+const loadingFolders = new Set<string>()
+
+const folder = (
+  id: string,
+  mainTitle: string,
+  type: number,
+  subTitle = '',
+  isSongFolder = true,
+  picUrl = ''
+): CarFolder => ({ id, mainTitle, subTitle, picUrl, type, isSongFolder })
+
+/**
+ * The car loads picUrl with Glide inside its own process. Local file paths and
+ * the literal "null" string never render, so only hand over URLs it can load.
+ */
+const usableCover = (value: unknown): string => {
+  if (typeof value !== 'string') return ''
+  const text = normalizeCarCoverUrl(value)
+  if (!text || text === 'null') return ''
+  return /^(https?:)?\/\//i.test(text) || text.startsWith('content://') ? text : ''
+}
+
+const firstCover = (list: MusicInfo[]): string => {
+  for (const music of list) {
+    const pic = usableCover((music?.meta as any)?.picUrl)
+    if (pic) return pic
+  }
+  return ''
+}
+
+const coverOfSongs = (songs: Record<string, CarSong[]> | undefined, key: string): string =>
+  usableCover(songs?.[key]?.[0]?.album?.coverUri)
+
+const addSongs = (snapshot: CarSnapshot, key: string, list: MusicInfo[]) => {
+  const out: CarSong[] = []
+  for (const music of list) {
+    if (!music?.id || !music.name) continue
+    const ref = encodeRef(music)
+    refMusic.set(ref, music)
+    out.push(toCarSong(music))
+  }
+  snapshot.songs[key] = out
+  return out
+}
+
+const listOf = async (listId: string): Promise<MusicInfo[]> => {
+  try {
+    return (await getListMusics(listId)) as MusicInfo[]
+  } catch {
+    return []
+  }
+}
+
+/** Car firmware may echo `file://`, percent-encoded or plain absolute paths. */
+const normalizeLocalPath = (value: unknown): string => {
+  let text = String(value ?? '').trim()
+  if (!text) return ''
+  if (/^file:\/\//i.test(text)) text = text.slice(7)
+  try {
+    text = decodeURIComponent(text)
+  } catch {}
+  return text
+}
+
+const readLocalSongs = async (): Promise<MusicInfo[]> => {
+  try {
+    const library = await getLibrary()
+    return (library?.songs ?? [])
+      .map((song) => {
+        try {
+          return toMusicInfo(song)
+        } catch {
+          return null
+        }
+      })
+      .filter(Boolean) as MusicInfo[]
+  } catch (e: any) {
+    carWithLog('snapshot', `local failed ${e?.message ?? e}`)
+    return []
+  }
+}
+
+const readRecentSongs = async (): Promise<MusicInfo[]> => {
+  const recent: MusicInfo[] = []
+  try {
+    const history = await getPlayHistory()
+    const seen = new Set<string>()
+    for (const item of history) {
+      const music = item?.musicInfo
+      if (!music?.id || !music.name) continue
+      const key = `${music.source}|${music.id}`
+      if (seen.has(key)) continue
+      seen.add(key)
+      recent.push(music)
+      if (recent.length >= 200) break
+    }
+  } catch (e: any) {
+    carWithLog('snapshot', `history failed ${e?.message ?? e}`)
+  }
+  return recent
+}
+
+const boardsOf = (source: 'tx' | 'kg' | 'wy') => {
+  const list = (musicSdk as any)[source]?.leaderboard?.list
+  if (!Array.isArray(list)) return []
+  return list
+    .slice(0, 12)
+    .map((board: any) => ({
+      source,
+      bangid: String(board.bangid ?? board.id ?? ''),
+      name: String(board.name ?? ''),
+    }))
+    .filter(
+      (board: any) =>
+        board.bangid && board.name && !CHART_FOREIGN_RE.test(String(board.name))
+    )
+}
+
+/**
+ * Recommendation / leaderboard / radio sources always have songs. An empty
+ * cached list for one of them is a failed fetch from an older build, not a
+ * real empty folder.
+ */
+const isRetryableEmptyKey = (key: string) =>
+  key.startsWith('cw_rank_') ||
+  key.startsWith('cw_rpl_') ||
+  key.startsWith('cw_rec_') ||
+  key.startsWith('cw_radio_')
+
+const recCookie = (source: 'tx' | 'wy') =>
+  String((settingState.setting as any)[`common.${source}_cookie`] || '').trim()
+
+let recCache: { at: number; list: RecPlaylist[] } | null = null
+
+const validRecList = (value: any): RecPlaylist[] => {
+  if (!Array.isArray(value)) return []
+  const out: RecPlaylist[] = []
+  const seen = new Set<string>()
+  for (const item of value) {
+    const id = String(item?.id ?? '').trim()
+    const name = String(item?.name ?? '').trim()
+    if (!id || !name) continue
+    if (isForeignPlaylistName(name)) continue
+    const nameKey = name.replace(/\s+/g, '').toLowerCase()
+    if (seen.has(id) || seen.has(nameKey)) continue
+    seen.add(id)
+    seen.add(nameKey)
+    out.push({ id, name, cover: usableCover(item?.cover) })
+  }
+  return out
+}
+
+const readRecCache = async () => {
+  if (recCache) return recCache
+  try {
+    const raw = await getData<any>(REC_CACHE_KEY)
+    recCache = { at: Number(raw?.at) || 0, list: validRecList(raw?.list) }
+  } catch {
+    recCache = { at: 0, list: [] }
+  }
+  return recCache
+}
+
+const saveRecCache = async (list: RecPlaylist[]) => {
+  recCache = { at: Date.now(), list }
+  try {
+    await saveData(REC_CACHE_KEY, recCache)
+  } catch {}
+}
+
+/**
+ * QQ's playlist plaza works without a login (unlike 每日推荐 / 猜你喜欢, which
+ * answer "login required" and used to fall back to the same hot list three
+ * times). These are real playlists with covers and their own song list.
+ *
+ * The car shelf mixes the plaza with travel / background-music / DJ
+ * categories and puts driving playlists first. Chinese-only: foreign labels
+ * are filtered before the list reaches the car.
+ */
+const recPlaylistOf = (raw: any[]): RecPlaylist[] => {
+  const list: RecPlaylist[] = []
+  const seen = new Set<string>()
+  for (const item of raw) {
+    const id = String(item?.id ?? '').trim()
+    const name = String(item?.name ?? '').trim()
+    if (!id || !name || isForeignPlaylistName(name)) continue
+    const nameKey = name.replace(/\s+/g, '').toLowerCase()
+    if (seen.has(id) || seen.has(nameKey)) continue
+    seen.add(id)
+    seen.add(nameKey)
+    list.push({ id, name, cover: usableCover(item?.img) })
+  }
+  return list
+}
+
+const fetchRecPlaylists = async (): Promise<RecPlaylist[]> => {
+  const songList = (musicSdk as any)?.tx?.songList
+  if (!songList?.getList) return []
+  const fetchPage = async (sortId: string): Promise<any[]> => {
+    try {
+      const res: any = await songList.getList(sortId, '', 1)
+      return Array.isArray(res) ? res : (res?.list ?? [])
+    } catch {
+      return []
+    }
+  }
+  const fetchCategory = async (tagId: number): Promise<any[]> => {
+    try {
+      const res: any = await songList.getList('hot', tagId, 1)
+      return Array.isArray(res) ? res : (res?.list ?? [])
+    } catch {
+      return []
+    }
+  }
+  const [plazaRaw, travelRaw, bgmRaw, djRaw] = await Promise.all([
+    fetchPage('5'),
+    fetchCategory(REC_CATEGORY_TAGS[0]),
+    fetchCategory(REC_CATEGORY_TAGS[1]),
+    fetchCategory(REC_CATEGORY_TAGS[2]),
+  ])
+  const plaza = recPlaylistOf(plazaRaw.length ? plazaRaw : await fetchPage('hot'))
+  const travel = recPlaylistOf(travelRaw)
+  const bgm = recPlaylistOf(bgmRaw)
+  const dj = recPlaylistOf(djRaw)
+
+  const out: RecPlaylist[] = []
+  const seen = new Set<string>()
+  const take = (items: RecPlaylist[], cap: number) => {
+    let taken = 0
+    for (const item of items) {
+      if (taken >= cap || out.length >= REC_LIMIT) break
+      const nameKey = item.name.replace(/\s+/g, '').toLowerCase()
+      if (seen.has(item.id) || seen.has(nameKey)) continue
+      seen.add(item.id)
+      seen.add(nameKey)
+      out.push(item)
+      taken++
+    }
+  }
+
+  // Driving rows first, then a small travel / background / DJ mix, and the
+  // ordinary plaza list only fills the remaining slots.
+  const car = [...travel, ...bgm, ...dj, ...plaza].filter((item) =>
+    isCarPlaylistName(item.name)
+  )
+  take(car, 8)
+  take(travel, 3)
+  take(bgm, 3)
+  take(dj, 2)
+  take(plaza, REC_LIMIT)
+  if (out.length < REC_LIMIT) {
+    take(plaza, REC_LIMIT)
+    take(travel, REC_LIMIT)
+    take(bgm, REC_LIMIT)
+    take(dj, REC_LIMIT)
+  }
+  return out.slice(0, REC_LIMIT)
+}
+
+const recFolderId = (id: string) => `cw_rpl_${encodeURIComponent(id)}`
+
+const recommendFolders = (
+  list: RecPlaylist[],
+  previousSongs: Record<string, CarSong[]>
+): CarFolder[] => {
+  const folders: CarFolder[] = list.map((item) =>
+    folder(
+      recFolderId(item.id),
+      item.name,
+      SONGS_RECOMMEND,
+      isCarPlaylistName(item.name) ? '车载推荐' : 'QQ 歌单',
+      true,
+      item.cover
+    )
+  )
+  if (recCookie('tx')) {
+    folders.push(
+      folder(
+        REC_TX_DAILY,
+        '每日推荐 · QQ',
+        SONGS_RECOMMEND,
+        'QQ 登录',
+        true,
+        coverOfSongs(previousSongs, `${REC_TX_DAILY}|${SONGS_RECOMMEND}`)
+      )
+    )
+  }
+  if (recCookie('wy')) {
+    folders.push(
+      folder(
+        REC_WY_DAILY,
+        '每日推荐 · 网易',
+        SONGS_RECOMMEND,
+        '网易登录',
+        true,
+        coverOfSongs(previousSongs, `${REC_WY_DAILY}|${SONGS_RECOMMEND}`)
+      )
+    )
+  }
+  if (!folders.length) {
+    folders.push(
+      folder(
+        REC_TX_HOT,
+        '热歌推荐 · QQ',
+        SONGS_RECOMMEND,
+        '免登录',
+        true,
+        coverOfSongs(previousSongs, `${REC_TX_HOT}|${SONGS_RECOMMEND}`)
+      )
+    )
+  }
+  return folders
+}
+
+let recRefresh: Promise<void> | null = null
+
+/** Keeps the plaza rows fresh without re-fetching on every car connect. */
+const refreshRecommendPlaylists = () => {
+  if (recRefresh) return recRefresh
+  recRefresh = (async () => {
+    const list = await fetchRecPlaylists()
+    if (!list.length) return
+    const previous = recCache?.list ?? []
+    const unchanged =
+      previous.length === list.length &&
+      previous.every(
+        (item, index) =>
+          item.id === list[index].id &&
+          item.name === list[index].name &&
+          item.cover === list[index].cover
+      )
+    if (unchanged) return
+    await saveRecCache(list)
+    const snapshot = currentSnapshot
+    if (!snapshot) return
+    const folders = recommendFolders(list, snapshot.songs)
+    snapshot.children[`${ROOT_RECOMMEND}|${FOLDER_RECOMMEND}`] = folders
+    for (const item of folders) {
+      const key = `${item.id}|${item.type}`
+      if (!snapshot.lazy.includes(key)) snapshot.lazy.push(key)
+    }
+    snapshot.updatedAt = Date.now()
+    await writeSnapshot(JSON.stringify(snapshot))
+    carWithLog('rec', `refreshed n=${list.length}`)
+  })()
+    .catch((e: any) => {
+      carWithLog('rec', `refresh failed ${e?.message ?? e}`)
+    })
+    .finally(() => {
+      recRefresh = null
+    })
+  return recRefresh
+}
+
+let coverCache: Record<string, CoverCacheEntry> | null = null
+
+const readCoverCache = async () => {
+  if (coverCache) return coverCache
+  try {
+    coverCache = (await getData<Record<string, CoverCacheEntry>>(LOCAL_COVER_KEY)) ?? {}
+  } catch {
+    coverCache = {}
+  }
+  return coverCache
+}
+
+const saveCoverCache = async () => {
+  try {
+    await saveData(LOCAL_COVER_KEY, coverCache ?? {})
+  } catch {}
+}
+
+/** Covers already resolved for local songs, applied before the snapshot is written. */
+const applyCachedLocalCovers = async (list: MusicInfo[]) => {
+  const cache = await readCoverCache()
+  for (const music of list) {
+    const meta = music?.meta as any
+    if (!meta) continue
+    if (usableCover(meta.picUrl)) continue
+    const entry = cache[music.id]
+    if (entry?.url) meta.picUrl = entry.url
+  }
+}
+
+/** Local scans sometimes leave the artist inside the file name. */
+const localSearchInfo = (music: MusicInfo) => {
+  let name = music.name || ''
+  let singer = music.singer || ''
+  if (!singer && name.includes(' - ')) {
+    const parts = name.split(' - ')
+    name = parts[0].trim()
+    singer = parts.slice(1).join(' - ').trim()
+  }
+  return {
+    name,
+    singer,
+    albumName: String((music?.meta as any)?.albumName || ''),
+    interval: music.interval || '',
+  }
+}
+
+let localCoverTask: Promise<void> | null = null
+
+/**
+ * Local files almost never embed artwork, so the scan leaves picUrl empty and
+ * the car shows a blank tile. Resolve the first rows once (same lookup the
+ * phone's cover scan uses), remember the answer, and rewrite the snapshot.
+ */
+const backfillLocalCovers = () => {
+  if (localCoverTask) return localCoverTask
+  localCoverTask = (async () => {
+    const snapshot = currentSnapshot
+    if (!snapshot) return
+    const local = await readLocalSongs()
+    const cache = await readCoverCache()
+    const now = Date.now()
+    const pending = local
+      .filter((music) => {
+        if (usableCover((music?.meta as any)?.picUrl)) return false
+        const entry = cache[music.id]
+        if (!entry) return true
+        // Misses retry sooner than hits: a provider hiccup must not leave the
+        // whole library blank for a week.
+        const ttl = entry.url ? LOCAL_COVER_TTL : LOCAL_COVER_FAIL_TTL
+        return now - entry.at >= ttl
+      })
+      .slice(0, LOCAL_COVER_BATCH)
+    if (!pending.length) return
+    carWithLog('cover', `local backfill n=${pending.length}`)
+    const key = `${ID_LOCAL_ALL}|${FOLDER_LOCAL}`
+    const folders = snapshot.children[`${ROOT_LOCAL}|${FOLDER_LOCAL}`]
+    let done = 0
+    let written = 0
+    let changed = false
+    for (let i = 0; i < pending.length; i += LOCAL_COVER_CONCURRENCY) {
+      const chunk = pending.slice(i, i + LOCAL_COVER_CONCURRENCY)
+      const results = await Promise.allSettled(
+        chunk.map((music) => findOnlineCoverUrl(localSearchInfo(music)))
+      )
+      for (let j = 0; j < chunk.length; j++) {
+        const music = chunk[j]
+        const result = results[j]
+        const url = result.status === 'fulfilled' ? usableCover(result.value) : ''
+        cache[music.id] = { url, at: Date.now() }
+        if (!url) continue
+        done++
+        const ref = encodeRef(music)
+        const song = snapshot.songs[key]?.find((item) => item.id === ref)
+        if (song && song.album.coverUri !== url) {
+          song.album.coverUri = url
+          changed = true
+        }
+        const meta = music?.meta as any
+        if (meta) meta.picUrl = url
+        refMusic.set(ref, music)
+        if (folders?.[0] && !usableCover(folders[0].picUrl)) {
+          folders[0].picUrl = url
+          changed = true
+        }
+      }
+      await saveCoverCache()
+      // Publish as soon as a few rows resolve: the car may already be showing
+      // 本地音乐, and waiting for the whole batch leaves it blank for a while.
+      if (done > 0 && done - written >= 8) {
+        written = done
+        if (currentSnapshot === snapshot) {
+          snapshot.updatedAt = Date.now()
+          await writeSnapshot(JSON.stringify(snapshot))
+        }
+      }
+      await delay(150)
+    }
+    await saveCoverCache()
+    if (changed && currentSnapshot === snapshot) {
+      snapshot.updatedAt = Date.now()
+      await writeSnapshot(JSON.stringify(snapshot))
+    }
+    carWithLog('cover', `local backfill done ${done}/${pending.length}`)
+  })()
+    .catch((e: any) => {
+      carWithLog('cover', `local backfill failed ${e?.message ?? e}`)
+    })
+    .finally(() => {
+      localCoverTask = null
+    })
+  return localCoverTask
+}
+
+export const persistRefs = async () => {
+  const object: Record<string, MusicInfo> = {}
+  for (const [ref, music] of refMusic.entries()) object[ref] = music
+  try {
+    await writeRefs(JSON.stringify(object))
+  } catch {}
+}
+
+export const rememberMusic = (music?: MusicInfo | null) => {
+  if (!music?.id || !music.name) return
+  refMusic.set(encodeRef(music), music)
+}
+
+/** Resolve a local file path (plain, encoded or file://) to its library entry. */
+export const resolveLocalMusicByPath = async (raw: string): Promise<MusicInfo | null> => {
+  const wanted = normalizeLocalPath(raw)
+  if (!wanted) return null
+  const matches = (music: MusicInfo) => {
+    if (music.source !== 'local') return false
+    const meta = music.meta as any
+    return (
+      normalizeLocalPath(meta?.filePath) === wanted ||
+      normalizeLocalPath(meta?.songId) === wanted ||
+      normalizeLocalPath(music.id) === wanted
+    )
+  }
+  for (const music of refMusic.values()) {
+    if (matches(music)) return music
+  }
+  const local = await readLocalSongs()
+  return local.find(matches) ?? null
+}
+
+/**
+ * Native answers isFavouriteMid / isFavouriteLocalPath synchronously from this
+ * cache, so it must contain every identifier the car may echo back: our refs,
+ * provider ids/mids and local file paths.
+ */
+const favoritePayload = (love: MusicInfo[]) => {
+  const tokens = new Set<string>()
+  const paths = new Set<string>()
+  for (const music of love) {
+    if (!music?.id) continue
+    tokens.add(encodeRef(music))
+    const meta = music.meta as any
+    const rawId = String(music.id ?? '')
+    if (rawId) tokens.add(rawId)
+    if (music.source !== 'local') {
+      for (const value of [meta?.songmid, meta?.songId, meta?.id, meta?.mixSongId]) {
+        if (value != null && String(value).trim()) tokens.add(String(value).trim())
+      }
+    }
+    const path = normalizeLocalPath(meta?.filePath || (music.source === 'local' ? meta?.songId : ''))
+    if (path) {
+      paths.add(path)
+      tokens.add(path)
+    }
+  }
+  return { tokens: [...tokens], paths: [...paths], updatedAt: Date.now() }
+}
+
+export const refreshFavoritesCache = async () => {
+  try {
+    const love = await listOf(LIST_IDS.LOVE)
+    await writeFavorites(JSON.stringify(favoritePayload(love)))
+  } catch (e: any) {
+    carWithLog('favorite', `cache failed ${e?.message ?? e}`)
+  }
+}
+
+const sameLoveMusic = (a: MusicInfo, b: MusicInfo) => {
+  if (!a || !b) return false
+  if (a.source === b.source && String(a.id) === String(b.id)) return true
+  if (encodeRef(a) === encodeRef(b)) return true
+  const pathA = normalizeLocalPath((a.meta as any)?.filePath)
+  const pathB = normalizeLocalPath((b.meta as any)?.filePath)
+  return !!pathA && !!pathB && pathA === pathB
+}
+
+export const isLoveMusic = async (music: MusicInfo): Promise<boolean> => {
+  if (!music?.id) return false
+  const love = await listOf(LIST_IDS.LOVE)
+  return love.some((item) => sameLoveMusic(item, music))
+}
+
+export const addLoveMusics = async (musics: MusicInfo[]): Promise<number> => {
+  const list = musics.filter((music) => music?.id && music.name)
+  if (!list.length) return 0
+  await addListMusics(LIST_IDS.LOVE, list, 'top')
+  return list.length
+}
+
+const matchesFavoriteRef = (music: MusicInfo, raw: string): boolean => {
+  const text = String(raw ?? '').trim()
+  if (!text) return false
+  if (encodeRef(music) === text) return true
+  const parsed = parseRef(text)
+  if (parsed) {
+    if (parsed.source === String(music.source) && parsed.id === String(music.id)) return true
+    if (parsed.source === 'local') {
+      const path = normalizeLocalPath((music.meta as any)?.filePath)
+      if (path && path === normalizeLocalPath(parsed.id)) return true
+    }
+  }
+  const meta = music.meta as any
+  const path = normalizeLocalPath(meta?.filePath)
+  if (path && path === normalizeLocalPath(text)) return true
+  return [meta?.songmid, meta?.songId, meta?.id, meta?.mixSongId, music.id].some(
+    (value) => value != null && String(value) === text
+  )
+}
+
+export const removeLoveByRefs = async (refs: string[]): Promise<number> => {
+  if (!refs.length) return 0
+  const love = await listOf(LIST_IDS.LOVE)
+  const ids = love
+    .filter((item) => refs.some((ref) => matchesFavoriteRef(item, ref)))
+    .map((item) => item.id)
+    .filter(Boolean)
+  if (!ids.length) return 0
+  await removeListMusics(LIST_IDS.LOVE, ids)
+  return ids.length
+}
+
+/**
+ * The car caches the 我的收藏 folder while browsing. After a heart tap (or a
+ * phone-side edit) rewrite its songs, count and cover without rebuilding the
+ * whole snapshot.
+ */
+export const refreshLoveFolder = async () => {
+  const love = await listOf(LIST_IDS.LOVE)
+  const snapshot = currentSnapshot
+  if (snapshot) {
+    addSongs(snapshot, `${ID_LOVE}|${SONGS_LIKED}`, love)
+    const update = (folders?: CarFolder[]) => {
+      for (const item of folders ?? []) {
+        if (item.id !== ID_LOVE) continue
+        item.subTitle = `${love.length} 首`
+        item.picUrl = firstCover(love)
+        item.isSongFolder = true
+      }
+    }
+    update(snapshot.root)
+    update(snapshot.radio)
+    for (const list of Object.values(snapshot.children)) update(list)
+    snapshot.updatedAt = Date.now()
+    await writeSnapshot(JSON.stringify(snapshot))
+    await persistRefs()
+  }
+  await writeFavorites(JSON.stringify(favoritePayload(love)))
+  carWithLog('favorite', `love refresh n=${love.length}`)
+}
+
+/** Folder id the car uses for one user playlist. */
+const playlistFolderId = (id: string) => `cw_pl_${encodeURIComponent(id)}`
+
+/**
+ * Rebuilds 我的歌单 (我的收藏 / 最近播放 / user playlists) from the in-memory
+ * list store. Called on phone-side list changes; the debounce lives in the
+ * caller and uses BackgroundTimer so it also runs with the app backgrounded.
+ */
+export const refreshPlaylistFolders = async () => {
+  const snapshot = currentSnapshot
+  if (!snapshot) return
+  try {
+    const lists = await getUserLists()
+    const recent = await readRecentSongs()
+    const love = await listOf(LIST_IDS.LOVE)
+    const playlists: CarFolder[] = [
+      folder(ID_LOVE, '我的收藏', SONGS_LIKED, `${love.length} 首`, true, firstCover(love)),
+      folder(ID_RECENT, '最近播放', SONGS_PLAYLIST, `${recent.length} 首`, true, firstCover(recent)),
+    ]
+    addSongs(snapshot, `${ID_LOVE}|${SONGS_LIKED}`, love)
+    addSongs(snapshot, `${ID_RECENT}|${SONGS_PLAYLIST}`, recent)
+    for (const info of lists) {
+      const id = playlistFolderId(info.id)
+      const list = await listOf(info.id)
+      playlists.push(
+        folder(id, info.name || id, SONGS_PLAYLIST, `${list.length} 首`, true, firstCover(list))
+      )
+      addSongs(snapshot, `${id}|${SONGS_PLAYLIST}`, list)
+    }
+    snapshot.children[`${ROOT_PLAYLISTS}|${FOLDER_MY_LIST}`] = playlists
+    snapshot.updatedAt = Date.now()
+    await writeSnapshot(JSON.stringify(snapshot))
+    await persistRefs()
+    carWithLog('snapshot', `playlists refresh n=${lists.length}`)
+  } catch (e: any) {
+    carWithLog('snapshot', `playlists refresh failed ${e?.message ?? e}`)
+  }
+}
+
+/**
+ * Rewrites a single user playlist folder after its songs changed, so the car
+ * shows the new count/list without waiting for a full snapshot rebuild.
+ */
+export const refreshUserPlaylistFolder = async (listId: string) => {
+  const snapshot = currentSnapshot
+  if (!snapshot || !listId || listId === LIST_IDS.TEMP) return
+  const id = playlistFolderId(listId)
+  const folders = snapshot.children[`${ROOT_PLAYLISTS}|${FOLDER_MY_LIST}`]
+  if (!folders?.some((item) => item.id === id)) return
+  try {
+    const list = await listOf(listId)
+    addSongs(snapshot, `${id}|${SONGS_PLAYLIST}`, list)
+    for (const item of folders) {
+      if (item.id !== id) continue
+      item.subTitle = `${list.length} 首`
+      item.picUrl = firstCover(list)
+      item.isSongFolder = true
+    }
+    snapshot.updatedAt = Date.now()
+    await writeSnapshot(JSON.stringify(snapshot))
+    await persistRefs()
+    carWithLog('snapshot', `playlist ${listId} refresh n=${list.length}`)
+  } catch (e: any) {
+    carWithLog('snapshot', `playlist ${listId} refresh failed ${e?.message ?? e}`)
+  }
+}
+
+/**
+ * The car reads the snapshot from what is currently on screen (or opened it
+ * while the phone was still booting). Every entry point must share one build:
+ * two concurrent builds used to race and the second one could wipe lazy data.
+ */
+export const hasSnapshot = () => currentSnapshot != null
+
+/** Song references of a folder already in the snapshot (used by playFolderType). */
+export const songsOfFolder = (folderId: string): string[] => {
+  if (!folderId) return []
+  const songs = currentSnapshot?.songs
+  if (!songs) return []
+  const key = Object.keys(songs).find(
+    (item) => item === folderId || item.startsWith(`${folderId}|`)
+  )
+  if (!key) return []
+  return (songs[key] ?? []).map((song) => song.id).filter(Boolean)
+}
+
+/**
+ * Some firmware calls one-tap folder play with only a FolderType. Map the
+ * official numbers (and enum names) to the folder we expose for them.
+ */
+export const defaultFolderForType = (folderType: number, name = ''): string => {
+  const upper = String(name).toUpperCase()
+  if (
+    upper.includes('RADIO') ||
+    upper.includes('电台') ||
+    folderType === 4 ||
+    folderType === 104 ||
+    folderType === 107
+  ) {
+    return ID_RADIO_PERSONAL
+  }
+  if (upper.includes('LOCAL') || upper.includes('本地') || folderType === 100 || folderType === 108) {
+    return ID_LOCAL_ALL
+  }
+  if (
+    folderType === 201 ||
+    folderType === 101 ||
+    upper.includes('FAV') ||
+    upper.includes('我喜欢') ||
+    upper.includes('收藏')
+  ) {
+    return ID_LOVE
+  }
+  return ''
+}
+
+/**
+ * On the first launch after an upgrade the car can read the snapshot written by
+ * the previous build (local songs without artwork) before this runtime rebuilds
+ * it. Drop the stale local song list so the car parks that request and receives
+ * the rebuilt list instead of an un-covered one.
+ */
+export const prepareLocalCoverBoot = async () => {
+  try {
+    const raw = await readSnapshot()
+    if (!raw) return
+    const snapshot = JSON.parse(raw) as CarSnapshot
+    const key = `${ID_LOCAL_ALL}|${FOLDER_LOCAL}`
+    const songs = snapshot.songs?.[key]
+    if (!songs?.length) return
+    if (songs.some((song) => usableCover(song?.album?.coverUri))) return
+    delete snapshot.songs[key]
+    if (!Array.isArray(snapshot.lazy)) snapshot.lazy = []
+    if (!snapshot.lazy.includes(key)) snapshot.lazy.push(key)
+    const children = snapshot.children?.[`${ROOT_LOCAL}|${FOLDER_LOCAL}`]
+    if (children?.[0]) children[0].picUrl = ''
+    snapshot.updatedAt = Date.now()
+    await writeSnapshot(JSON.stringify(snapshot))
+    carWithLog('cover', 'local snapshot reset for cover rebuild')
+  } catch (e: any) {
+    carWithLog('cover', `local reset failed ${e?.message ?? e}`)
+  }
+}
+
+let localCoverPrimeStarted = false
+
+/**
+ * Resolve artwork for the first visible local rows before the first snapshot is
+ * written. Waiting is bounded so a slow provider cannot stall the car boot: the
+ * rest is handled by backfillLocalCovers in the background.
+ */
+const primeLocalCovers = async (list: MusicInfo[]) => {
+  if (localCoverPrimeStarted || !list.length) return
+  localCoverPrimeStarted = true
+  const cache = await readCoverCache()
+  const now = Date.now()
+  const pending = list
+    .filter((music) => {
+      if (usableCover((music?.meta as any)?.picUrl)) return false
+      const entry = cache[music.id]
+      if (!entry) return true
+      const ttl = entry.url ? LOCAL_COVER_TTL : LOCAL_COVER_FAIL_TTL
+      return now - entry.at >= ttl
+    })
+    .slice(0, LOCAL_COVER_BATCH)
+  if (!pending.length) return
+  const deadline = Date.now() + 5000
+  let resolved = 0
+  for (const music of pending) {
+    if (Date.now() > deadline) break
+    let url = ''
+    try {
+      url = usableCover(await findOnlineCoverUrl(localSearchInfo(music)))
+    } catch {}
+    cache[music.id] = { url, at: Date.now() }
+    if (url) {
+      const meta = music?.meta as any
+      if (meta) meta.picUrl = url
+      resolved++
+    }
+    if (resolved >= 4) break
+  }
+  await saveCoverCache()
+  carWithLog('cover', `local prime resolved=${resolved}/${pending.length}`)
+}
+
+const buildSnapshotInner = async () => {
+  // Keep the songs of lazy folders that were already fetched (recommend /
+  // leaderboard). They are expensive to re-fetch and the car has no way to
+  // refresh the section it is currently showing.
+  let previousSongs: Record<string, CarSong[]> = currentSnapshot?.songs ?? {}
+  if (!currentSnapshot) {
+    try {
+      const raw = await readSnapshot()
+      if (raw) previousSongs = (JSON.parse(raw) as CarSnapshot).songs ?? {}
+    } catch {}
+  }
+  const snapshot: CarSnapshot = {
+    version: 1,
+    updatedAt: Date.now(),
+    root: [],
+    radio: [],
+    children: {},
+    songs: {},
+    lazy: [],
+  }
+
+  // Local library (persisted scan result, no permission prompt here).
+  const local = await readLocalSongs()
+  await applyCachedLocalCovers(local)
+  await primeLocalCovers(local)
+  // 我的收藏 belongs to 我的歌单 (restored layout): both the car's heart button
+  // and the QQ AIDL favourite folder point at this one folder.
+  const love = await listOf(LIST_IDS.LOVE)
+  snapshot.children[`${ROOT_LOCAL}|${FOLDER_LOCAL}`] = [
+    folder(
+      ID_LOCAL_ALL,
+      '本地音乐',
+      FOLDER_LOCAL,
+      `${local.length} 首`,
+      true,
+      firstCover(local)
+    ),
+  ]
+  addSongs(snapshot, `${ID_LOCAL_ALL}|${FOLDER_LOCAL}`, local)
+  addSongs(snapshot, `${ID_LOVE}|${SONGS_LIKED}`, love)
+
+  // User playlists + recent plays.
+  try {
+    const lists = await getUserLists()
+    const recent = await readRecentSongs()
+    const playlists: CarFolder[] = [
+      folder(ID_LOVE, '我的收藏', SONGS_LIKED, `${love.length} 首`, true, firstCover(love)),
+      folder(
+        ID_RECENT,
+        '最近播放',
+        SONGS_PLAYLIST,
+        `${recent.length} 首`,
+        true,
+        firstCover(recent)
+      ),
+    ]
+    addSongs(snapshot, `${ID_RECENT}|${SONGS_PLAYLIST}`, recent)
+    for (const info of lists) {
+      const id = playlistFolderId(info.id)
+      const list = await listOf(info.id)
+      playlists.push(
+        folder(id, info.name || id, SONGS_PLAYLIST, `${list.length} 首`, true, firstCover(list))
+      )
+      addSongs(snapshot, `${id}|${SONGS_PLAYLIST}`, list)
+    }
+    snapshot.children[`${ROOT_PLAYLISTS}|${FOLDER_MY_LIST}`] = playlists
+  } catch (e: any) {
+    carWithLog('snapshot', `playlists failed ${e?.message ?? e}`)
+  }
+  if (!snapshot.children[`${ROOT_PLAYLISTS}|${FOLDER_MY_LIST}`]) {
+    snapshot.children[`${ROOT_PLAYLISTS}|${FOLDER_MY_LIST}`] = [
+      folder(ID_LOVE, '我的收藏', SONGS_LIKED, `${love.length} 首`, true, firstCover(love)),
+      folder(ID_RECENT, '最近播放', SONGS_PLAYLIST, '0 首'),
+    ]
+    snapshot.songs[`${ID_RECENT}|${SONGS_PLAYLIST}`] = []
+  }
+
+  // Recommendation shelf: real plaza playlists (anonymous) instead of the old
+  // fixed rows, whose login-gated members all fell back to the same hot list.
+  const cachedRec = await readRecCache()
+  let recList = cachedRec.list
+  if (!recList.length) {
+    try {
+      recList = await fetchRecPlaylists()
+      if (recList.length) await saveRecCache(recList)
+    } catch (e: any) {
+      carWithLog('rec', `initial fetch failed ${e?.message ?? e}`)
+    }
+  }
+  const recFolders = recommendFolders(recList, previousSongs)
+  snapshot.children[`${ROOT_RECOMMEND}|${FOLDER_RECOMMEND}`] = recFolders
+  for (const item of recFolders) snapshot.lazy.push(`${item.id}|${item.type}`)
+  if (cachedRec.list.length && Date.now() - cachedRec.at > REC_CACHE_TTL) {
+    void refreshRecommendPlaylists()
+  }
+
+  // Leaderboards: folder list is static, songs are fetched on demand.
+  const ranks: CarFolder[] = []
+  for (const source of ['tx', 'kg', 'wy'] as const) {
+    for (const board of boardsOf(source)) {
+      const id = `cw_rank_${source}_${board.bangid}`
+      ranks.push(
+        folder(
+          id,
+          board.name,
+          SONGS_RANK,
+          '',
+          true,
+          coverOfSongs(previousSongs, `${id}|${SONGS_RANK}`)
+        )
+      )
+      snapshot.lazy.push(`${id}|${SONGS_RANK}`)
+    }
+  }
+  snapshot.children[`${ROOT_RANKS}|${FOLDER_RANK}`] = ranks
+
+  // The car appends the radio tab itself; answer its folder request as well.
+  // Every station must resolve to songs without a login, otherwise the tab
+  // opens to an empty list (the old single 私人 FM needed a Netease cookie).
+  const radioCover = (id: string, type: number) =>
+    coverOfSongs(previousSongs, `${id}|${type}`)
+  const radio: CarFolder[] = [
+    folder(
+      ID_RADIO_PERSONAL,
+      '个性电台',
+      SONGS_PERSONAL_RADIO,
+      recCookie('tx') ? '按口味推荐' : '热歌连播',
+      true,
+      radioCover(ID_RADIO_PERSONAL, SONGS_PERSONAL_RADIO)
+    ),
+  ]
+  if (recCookie('tx')) {
+    radio.push(
+      folder(
+        ID_RADIO_HOT,
+        '热歌电台',
+        SONGS_RADIO,
+        '免登录',
+        true,
+        radioCover(ID_RADIO_HOT, SONGS_RADIO)
+      )
+    )
+  }
+  radio.push(
+    folder(
+      ID_RADIO_KG,
+      '酷狗电台',
+      SONGS_RADIO,
+      '免登录',
+      true,
+      radioCover(ID_RADIO_KG, SONGS_RADIO)
+    )
+  )
+  if (recCookie('wy')) {
+    radio.push(
+      folder(
+        ID_RADIO_FM,
+        '私人 FM · 网易',
+        SONGS_RADIO,
+        '网易登录',
+        true,
+        radioCover(ID_RADIO_FM, SONGS_RADIO)
+      )
+    )
+  }
+  snapshot.radio = radio
+  for (const item of radio) snapshot.lazy.push(`${item.id}|${item.type}`)
+
+  const localCount = snapshot.songs[`${ID_LOCAL_ALL}|${FOLDER_LOCAL}`]?.length ?? 0
+  const playlistCount = snapshot.children[`${ROOT_PLAYLISTS}|${FOLDER_MY_LIST}`]?.length ?? 0
+  snapshot.root = [
+    folder(
+      ROOT_LOCAL,
+      '本地歌曲',
+      FOLDER_LOCAL,
+      localCount ? `${localCount} 首` : '手机未扫描本地音乐',
+      false
+    ),
+    folder(ROOT_PLAYLISTS, '我的歌单', FOLDER_MY_LIST, `${playlistCount} 个列表`, false),
+    folder(ROOT_RECOMMEND, '推荐歌单', FOLDER_RECOMMEND, `${recFolders.length} 个推荐`, false),
+    folder(ROOT_RANKS, '排行榜', FOLDER_RANK, `${ranks.length} 个榜单`, false),
+  ]
+
+  for (const [key, songs] of Object.entries(previousSongs)) {
+    // Older builds cached a failed recommendation/leaderboard fetch as an
+    // empty list. Those sources never legitimately return zero songs, so drop
+    // the poisons: native then parks the next request and JS fetches again.
+    if (!songs.length && isRetryableEmptyKey(key)) continue
+    // Recommendation keys from older builds used the radio song type (107)
+    // and pointed at the duplicated hot-list fallback. Drop them so they do
+    // not linger as orphan rows.
+    if (key.startsWith('cw_rec_') && !key.endsWith(`|${SONGS_RECOMMEND}`)) continue
+    if (!snapshot.songs[key]) snapshot.songs[key] = songs
+  }
+
+  currentSnapshot = snapshot
+  await writeSnapshot(JSON.stringify(snapshot))
+  await persistRefs()
+  await refreshFavoritesCache()
+  void backfillLocalCovers()
+  carWithLog(
+    'snapshot',
+    `root=${snapshot.root.length} local=${snapshot.songs[`${ID_LOCAL_ALL}|${FOLDER_LOCAL}`]?.length ?? 0} playlists=${snapshot.children[`${ROOT_PLAYLISTS}|${FOLDER_MY_LIST}`]?.length ?? 0} rec=${recFolders.length} radio=${radio.length} lazy=${snapshot.lazy.length}`
+  )
+}
+
+export const buildSnapshot = async (): Promise<void> => {
+  if (buildTask) return buildTask
+  buildTask = buildSnapshotInner().finally(() => {
+    buildTask = null
+  })
+  return buildTask
+}
+
+const normalizeList = (value: any): MusicInfo[] => {
+  const list = value?.list ?? value
+  if (!Array.isArray(list)) return []
+  return list.filter((item: any) => item && item.id && item.name && item.source)
+}
+
+const hotList = async (): Promise<MusicInfo[]> => {
+  try {
+    return normalizeList(await getListDetail(PUBLIC_HOT_LIST, 1))
+  } catch {
+    return []
+  }
+}
+
+/** Kugou's daily recommendation is anonymous; fall back to its top board. */
+const kugouRadio = async (): Promise<MusicInfo[]> => {
+  try {
+    const list = normalizeList(await kgDailyRec.getRecommendSongs())
+    if (list.length) return list
+  } catch {}
+  const board = boardsOf('kg')[0]
+  if (board) {
+    try {
+      const list = normalizeList(await getListDetail(`kg__${board.bangid}`, 1))
+      if (list.length) return list
+    } catch {}
+  }
+  return await hotList()
+}
+
+/** Songs of a QQ plaza playlist; the detail API returns flat entries that the
+ * rest of the app expects in the new MusicInfo shape. */
+const playlistSongs = async (tid: string): Promise<MusicInfo[]> => {
+  const mod: any = (musicSdk as any)?.tx?.songList
+  if (!mod?.getListDetail) return []
+  try {
+    const res: any = await mod.getListDetail(tid, 1)
+    const list = Array.isArray(res) ? res : (res?.list ?? [])
+    return (Array.isArray(list) ? list : [])
+      .map((item: any) => toNewMusicInfo(item))
+      .filter((item): item is MusicInfo => !!item)
+      .slice(0, 300)
+  } catch {
+    return []
+  }
+}
+
+const txDaily = async (): Promise<MusicInfo[]> =>
+  normalizeList(await txDailyRec.getDailyRecommend().catch(() => null))
+
+const txGuess = async (): Promise<MusicInfo[]> =>
+  normalizeList(await txDailyRec.getGuessRecommend(100, 0, []).catch(() => null))
+
+/**
+ * Returns null when the id is not a folder this layer knows how to fill. That
+ * lets the caller answer without caching an empty list that would stick until
+ * the next app launch.
+ */
+const loadListFor = async (folderId: string): Promise<MusicInfo[] | null> => {
+  if (folderId === REC_TX_HOT) return hotList()
+  if (folderId === REC_TX_DAILY) return await txDaily()
+  if (folderId === REC_TX_GUESS) return await txGuess()
+  if (folderId === REC_WY_DAILY) {
+    const cookie = recCookie('wy')
+    if (!cookie) return []
+    return normalizeList(await wyDailyRec.getList(cookie))
+  }
+  if (folderId === ID_RADIO_FM) {
+    if (!recCookie('wy')) return []
+    return normalizeList(await wyExtended.getPersonalFm())
+  }
+  if (folderId === ID_RADIO_HOT) return hotList()
+  if (folderId === ID_RADIO_KG) return await kugouRadio()
+  if (folderId === ID_RADIO_PERSONAL) {
+    if (recCookie('tx')) {
+      const daily = await txDaily()
+      if (daily.length) return daily
+      const guess = await txGuess()
+      if (guess.length) return guess
+    }
+    return await hotList()
+  }
+  if (folderId === ID_LOCAL_ALL || folderId === ROOT_LOCAL) {
+    const list = await readLocalSongs()
+    await applyCachedLocalCovers(list)
+    return list
+  }
+  if (folderId === ID_LOVE) return await listOf(LIST_IDS.LOVE)
+  if (folderId === ID_RECENT) return await readRecentSongs()
+  // A playlist the car remembered from an earlier snapshot (or one that was
+  // added on the phone after the snapshot was written). The id is ours, so we
+  // can rebuild the list without refreshing everything.
+  const playlist = /^cw_pl_(.+)$/.exec(folderId)
+  if (playlist) {
+    try {
+      return await listOf(decodeURIComponent(playlist[1]))
+    } catch {
+      return await listOf(playlist[1])
+    }
+  }
+  // A recommended (plaza) playlist: the id after the prefix is the QQ tid.
+  const plaza = /^cw_rpl_(.+)$/.exec(folderId)
+  if (plaza) {
+    return await playlistSongs(decodeURIComponent(plaza[1]))
+  }
+  const rank = /^cw_rank_(tx|kg|wy)_(.+)$/.exec(folderId)
+  if (rank) {
+    return normalizeList(await getListDetail(`${rank[1]}__${rank[2]}`, 1))
+  }
+  return null
+}
+
+const updateFolderCover = (folderId: string, cover: string) => {
+  const snapshot = currentSnapshot
+  if (!snapshot || !cover) return
+  const visit = (folders?: CarFolder[]) => {
+    if (!folders?.length) return
+    for (const item of folders) {
+      if (item.id === folderId && item.picUrl !== cover) item.picUrl = cover
+    }
+  }
+  for (const list of Object.values(snapshot.children)) visit(list)
+  visit(snapshot.root)
+  visit(snapshot.radio)
+}
+
+const coverKeyOf = (snapshot: CarSnapshot, folderId: string): string | null => {
+  const prefix = `${folderId}|`
+  for (const [key, songs] of Object.entries(snapshot.songs)) {
+    if (!songs?.length) continue
+    if (key === folderId || key.startsWith(prefix)) return key
+  }
+  return null
+}
+
+const visitCarFolders = (snapshot: CarSnapshot, visitor: (folder: CarFolder) => void) => {
+  const visit = (folders?: CarFolder[]) => {
+    for (const item of folders ?? []) visitor(item)
+  }
+  visit(snapshot.radio)
+  for (const list of Object.values(snapshot.children)) visit(list)
+}
+
+/** A shelf that was opened once has songs but may still lack a cover. */
+const fillCoversFromSongs = (snapshot: CarSnapshot): boolean => {
+  let changed = false
+  visitCarFolders(snapshot, (item) => {
+    if (!item.isSongFolder || usableCover(item.picUrl)) return
+    const key = coverKeyOf(snapshot, item.id)
+    if (!key) return
+    const cover = coverOfSongs(snapshot.songs, key)
+    if (cover) {
+      item.picUrl = cover
+      changed = true
+    }
+  })
+  return changed
+}
+
+const collectCoverTargets = (snapshot: CarSnapshot): Array<{ id: string; type: number }> => {
+  const targets = new Map<string, number>()
+  visitCarFolders(snapshot, (item) => {
+    if (!item.isSongFolder || usableCover(item.picUrl)) return
+    if (coverKeyOf(snapshot, item.id)) return
+    targets.set(item.id, Number(item.type) || 0)
+  })
+  return Array.from(targets.entries()).map(([id, type]) => ({ id, type }))
+}
+
+// Plain JS timers pause while no Activity is resumed, which froze the cover
+// prefetch/backfill during background use; BackgroundTimer uses a native
+// Handler and keeps the car artwork filling in.
+const delay = (ms: number) => new Promise<void>((resolve) => BackgroundTimer.setTimeout(resolve, ms))
+
+let coverPrefetchStarted = false
+
+/**
+ * Called when native parks an executeAsync getFolderList/getSongList for a
+ * folder that is not in the snapshot yet. Fetches once, writes the snapshot,
+ * then lets native answer.
+ */
+export const loadLazyFolder = async (folderId: string, folderType: number) => {
+  const key = `${folderId}|${folderType}`
+  if (!currentSnapshot) await buildSnapshot()
+  if (loadingFolders.has(key)) return
+  const cached = currentSnapshot?.songs[key]
+  if (cached && !(cached.length === 0 && isRetryableEmptyKey(key))) {
+    await folderReady(folderId, folderType)
+    return
+  }
+  // The car may echo a type that differs from the one the entry was stored
+  // with (or an id that exists under another type). Answer from any key that
+  // belongs to this folder id.
+  const existingKey = Object.keys(currentSnapshot?.songs ?? {}).find(
+    (item) =>
+      (item === folderId || item.startsWith(`${folderId}|`)) &&
+      !(currentSnapshot?.songs[item]?.length === 0 && isRetryableEmptyKey(item))
+  )
+  if (existingKey) {
+    updateFolderCover(folderId, coverOfSongs(currentSnapshot?.songs, existingKey))
+    await folderReady(folderId, folderType)
+    return
+  }
+  if (cached) delete currentSnapshot?.songs[key]
+  loadingFolders.add(key)
+  try {
+    const list = await loadListFor(folderId)
+    if (list == null) {
+      carWithLog('lazy', `${folderId}/${folderType} unknown folder`)
+      return
+    }
+    const snapshot = currentSnapshot
+    if (!snapshot) return
+    addSongs(snapshot, key, list)
+    snapshot.lazy = snapshot.lazy.filter((item) => item !== key && item !== folderId)
+    snapshot.updatedAt = Date.now()
+    updateFolderCover(folderId, firstCover(list))
+    await writeSnapshot(JSON.stringify(snapshot))
+    await persistRefs()
+    carWithLog('lazy', `${folderId}/${folderType} songs=${list.length}`)
+  } catch (e: any) {
+    // Do not cache a failure as an empty folder: many of these come from a
+    // flaky provider and the next tap should retry instead of staying empty.
+    carWithLog('lazy', `${folderId}/${folderType} failed ${e?.message ?? e}`)
+  } finally {
+    loadingFolders.delete(key)
+    await folderReady(folderId, folderType)
+  }
+}
+
+/**
+ * Covers are the first song's artwork, so a folder that was never opened has
+ * no cover to show on the car. Fetch each such folder once after boot (a first
+ * page per board, throttled) instead of making the user tap through every row.
+ */
+export const prefetchCovers = async () => {
+  if (coverPrefetchStarted) return
+  coverPrefetchStarted = true
+  // Let player/list init and playback URL resolution settle first.
+  await delay(3000)
+  const snapshot = currentSnapshot
+  if (!snapshot) {
+    coverPrefetchStarted = false
+    return
+  }
+  if (fillCoversFromSongs(snapshot)) await writeSnapshot(JSON.stringify(snapshot))
+  const targets = collectCoverTargets(snapshot)
+  if (!targets.length) return
+  carWithLog('cover', `prefetch start n=${targets.length}`)
+  const startedAt = Date.now()
+  let done = 0
+  for (const target of targets) {
+    try {
+      await loadLazyFolder(target.id, target.type)
+      done++
+    } catch (e: any) {
+      carWithLog('cover', `${target.id} failed ${e?.message ?? e}`)
+    }
+    // One request at a time: this runs in the background and must not compete
+    // with playback or the snapshot the car is waiting for.
+    await delay(250)
+  }
+  carWithLog('cover', `prefetch done ${done}/${targets.length} in ${Date.now() - startedAt}ms`)
+}
diff --git a/src/core/carwith/types.ts b/src/core/carwith/types.ts
new file mode 100644
index 0000000..09e8696
--- /dev/null
+++ b/src/core/carwith/types.ts
@@ -0,0 +1,28 @@
+import type { CarSong } from './ref'
+
+export interface CarFolder {
+  id: string
+  mainTitle: string
+  subTitle: string
+  picUrl: string
+  type: number
+  isSongFolder: boolean
+}
+
+export interface CarSnapshot {
+  version: number
+  updatedAt: number
+  root: CarFolder[]
+  radio: CarFolder[]
+  children: Record<string, CarFolder[]>
+  songs: Record<string, CarSong[]>
+  lazy: string[]
+}
+
+export interface CarPlaybackState {
+  isPlaying: boolean
+  playMode: string
+  position: number
+  duration: number
+  updatedAt: number
+}
diff --git a/src/core/init/index.ts b/src/core/init/index.ts
index 0f4a16e..4937502 100644
--- a/src/core/init/index.ts
+++ b/src/core/init/index.ts
@@ -28,6 +28,8 @@ import { initPlatformAccounts } from '@/core/platformAccount'
 
 let isFirstPush = true
 const handlePushedHomeScreen = async () => {
+  // An Activity exists now: the Alert-based tips can be shown again.
+  ;(global as any).lx.carwithHeadless = false
   await cheatTip()
   if (settingState.setting['common.isAgreePact']) {
     if (isFirstPush) {
@@ -67,7 +69,7 @@ const handlePushedHomeScreen = async () => {
 }
 
 let isInited = false
-export default async () => {
+const initApp = async (): Promise<() => Promise<void>> => {
   if (isInited) return handlePushedHomeScreen
   bootLog('Initing...')
   commonActions.setFontSize(global.lx.fontSize)
@@ -120,6 +122,19 @@ export default async () => {
   await initCommonState(setting)
   bootLog('Common State inited.')
 
+  // CarWith bridge: no-op unless this APK was built with -Pcarwith=true.
+  // Snapshot building reads local/list data, so it must run after dataInit.
+  try {
+    const carWith = require('@/core/carwith') as typeof import('@/core/carwith')
+    // Exposed so the headless boot task (no Activity) can wait until queued
+    // voice commands have been consumed and playback requested before it ends.
+    const carwithInit = carWith.initCarWith()
+    ;(global as any).lx.carwithInitPromise = carwithInit
+    void carwithInit
+  } catch (err: any) {
+    bootLog(`CarWith init failed: ${err?.message ?? err}`)
+  }
+
   const playlistService = require('@/core/xiaomusic/xiaomiPlaylistService')
   try {
     playlistService.initPlayMode()
@@ -152,3 +167,20 @@ export default async () => {
 
   return handlePushedHomeScreen
 }
+
+/**
+ * Headless browsing can boot JS while the user is also opening the app. Both
+ * callers must share one initialization; running it twice used to rebuild the
+ * player and list stores concurrently and could lose the first run's data.
+ */
+let initPromise: Promise<() => Promise<void>> | null = null
+
+export default (): Promise<() => Promise<void>> => {
+  if (!initPromise) {
+    initPromise = initApp().catch((err) => {
+      initPromise = null
+      throw err
+    })
+  }
+  return initPromise
+}
diff --git a/src/core/init/player/lyric.ts b/src/core/init/player/lyric.ts
index a836199..52e77a4 100644
--- a/src/core/init/player/lyric.ts
+++ b/src/core/init/player/lyric.ts
@@ -18,10 +18,12 @@ import {
   showRemoteLyric,
 } from '@/core/desktopLyric'
 import playerState from '@/store/player/state'
-import { updateNowPlayingTitles } from '@/plugins/player/utils'
+import { updateNowPlayingTitles, updateCarWithLyrics } from '@/plugins/player/utils'
 import { setLastLyric } from '@/core/player/playInfo'
 import { state } from '@/plugins/player/playList'
 
+const isCarWithLyricEnabled = () => settingState.setting['player.isShowCarWithLyric'] === true
+
 const updateRemoteLyric = async (lrc?: string) => {
   setLastLyric(lrc)
   if (lrc == null) {
@@ -54,9 +56,13 @@ export default async (setting: LX.AppSetting) => {
       updateSetting({ 'desktopLyric.enable': false })
     })
   }
-  if (setting['player.isShowBluetoothLyric']) {
+  if (setting['player.isShowBluetoothLyric'] || setting['player.isShowCarWithLyric']) {
+    // Both lyrics features share the same per-line event source.
     showRemoteLyric(true).catch(() => {
-      updateSetting({ 'player.isShowBluetoothLyric': false })
+      if (settingState.setting['player.isShowBluetoothLyric'])
+        updateSetting({ 'player.isShowBluetoothLyric': false })
+      if (settingState.setting['player.isShowCarWithLyric'])
+        updateSetting({ 'player.isShowCarWithLyric': false })
     })
   }
   onDesktopLyricPositionChange((position) => {
@@ -71,11 +77,19 @@ export default async (setting: LX.AppSetting) => {
     }
   })
   onLyricLinePlay(({ text, extendedLyrics }) => {
-    if (!settingState.setting['player.isShowBluetoothLyric']) return
-    if (!text && !state.isPlaying) {
-      void updateRemoteLyric()
-    } else {
-      void updateRemoteLyric(text)
+    const isBluetoothLyric = settingState.setting['player.isShowBluetoothLyric']
+    const isCarWithLyric = isCarWithLyricEnabled()
+    if (!isBluetoothLyric && !isCarWithLyric) return
+    const isStop = !text && !state.isPlaying
+    if (isCarWithLyric) {
+      void updateCarWithLyrics(isStop ? '' : text, null)
+    }
+    if (isBluetoothLyric) {
+      if (isStop) {
+        void updateRemoteLyric()
+      } else {
+        void updateRemoteLyric(text)
+      }
     }
   })
 
@@ -83,6 +97,20 @@ export default async (setting: LX.AppSetting) => {
   global.app_event.on('pause', pause)
   global.app_event.on('stop', stop)
   global.app_event.on('error', pause)
-  global.app_event.on('musicToggled', stop)
-  global.app_event.on('lyricUpdated', setLyric)
+  global.app_event.on('musicToggled', () => {
+    stop()
+    if (isCarWithLyricEnabled()) {
+      // Do not leave the previous song's lyrics on the car screen while the
+      // next song's LRC is being fetched.
+      void updateCarWithLyrics('', '')
+    }
+  })
+  global.app_event.on('lyricUpdated', () => {
+    if (isCarWithLyricEnabled()) {
+      // A newly loaded song: drop the stale line, push the whole LRC. The
+      // per-line events will fill the current line as playback advances.
+      void updateCarWithLyrics('', playerState.musicInfo.lrc ?? '')
+    }
+    void setLyric()
+  })
 }
diff --git a/src/core/init/sunTheme.ts b/src/core/init/sunTheme.ts
new file mode 100644
index 0000000..5b47f5f
--- /dev/null
+++ b/src/core/init/sunTheme.ts
@@ -0,0 +1,156 @@
+/**
+ * CarWith theme-follow (Kuwo projection flavour only).
+ *
+ * Two dark sources, both active only while the CarWith virtual display is
+ * connected: the car's own day/night setting (ucar_night_mode) and, optionally,
+ * the local sunrise/sunset at the IP-geolocated position. Native events drive
+ * connect/disconnect/night-mode; a 2s background tick covers the sun crossing
+ * while connected. Disconnect reverts to the user-selected theme immediately
+ * and no location/network work happens while disconnected.
+ */
+import BackgroundTimer from 'react-native-background-timer'
+import settingState from '@/store/setting/state'
+import themeState from '@/store/theme/state'
+import { getTheme } from '@/theme/themes'
+import { applyTheme } from '@/core/theme'
+import { sunState, updateSunStatus } from '@/utils/sunState'
+import { isNightNow, nextSwitch } from '@/utils/sunrise'
+import { ensureSunLocation, type SunLocation } from '@/utils/sunLocation'
+import {
+  carWithLog,
+  getCarWithState,
+  isCarWithKuwo,
+} from '@/utils/nativeModules/carWith'
+
+let initialized = false
+let connected = false
+let carMode = -1
+let location: SunLocation | null = null
+let tickTimer: number | null = null
+
+const followCar = () => settingState.setting['common.followCarWithTheme'] === true
+const followSun = () => settingState.setting['common.followSunTheme'] === true
+
+const applyIfChanged = () => {
+  void getTheme().then((theme) => {
+    if (theme.id == themeState.theme.id && theme.isDark == themeState.theme.isDark) return
+    applyTheme(theme)
+  })
+}
+
+const formatTime = (date: Date) =>
+  `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`
+
+const updateStatus = () => {
+  if (!connected || !followSun() || !location) {
+    updateSunStatus({ place: '', time: '', event: '', source: '' })
+    return
+  }
+  const next = nextSwitch(new Date(), location)
+  if (!next) {
+    updateSunStatus({ place: location.place, time: '', event: 'polar', source: location.source })
+    return
+  }
+  updateSunStatus({
+    place: location.place,
+    time: formatTime(next.time),
+    event: next.event,
+    source: location.source,
+  })
+}
+
+/** Pure merge of the two dark sources; applies the theme only on a flip. */
+const recompute = () => {
+  const enabled = connected && (followCar() || followSun())
+  const night =
+    connected &&
+    ((followCar() && carMode === 1) ||
+      (followSun() && !!location && isNightNow(new Date(), location)))
+  const changed = sunState.enabled !== enabled || sunState.night !== night
+  sunState.enabled = enabled
+  sunState.night = night
+  updateStatus()
+  if (changed) {
+    carWithLog('theme', `sun enabled=${enabled} night=${night} car=${carMode}`)
+    applyIfChanged()
+  }
+}
+
+const refreshLocation = (force: boolean) => {
+  if (!connected || !followSun()) return
+  void ensureSunLocation(force).then((loc) => {
+    location = loc
+    recompute()
+  })
+}
+
+const tick = () => {
+  recompute()
+  // Self-throttling: normally a cache hit, network only when due.
+  refreshLocation(false)
+}
+
+const startTick = () => {
+  if (tickTimer != null) return
+  tickTimer = BackgroundTimer.setInterval(tick, 2000)
+}
+
+const stopTick = () => {
+  if (tickTimer == null) return
+  BackgroundTimer.clearInterval(tickTimer)
+  tickTimer = null
+}
+
+export const handleSunConnected = (mode: number) => {
+  connected = true
+  carMode = mode
+  startTick()
+  // The car may have driven to another city since the last fix.
+  refreshLocation(true)
+  recompute()
+}
+
+export const handleSunNightMode = (mode: number) => {
+  carMode = mode
+  recompute()
+}
+
+export const handleSunDisconnected = () => {
+  connected = false
+  carMode = -1
+  stopTick()
+  sunState.enabled = false
+  sunState.night = false
+  updateStatus()
+  applyIfChanged()
+}
+
+/** Settings switches changed; `force` re-queries the position right away. */
+export const refreshSunTheme = (force: boolean) => {
+  if (force) refreshLocation(true)
+  recompute()
+}
+
+/**
+ * Cold-start wiring, called once from initCarWith (projection branch). The
+ * native event subscriptions live in core/carwith's subscribe().
+ */
+export const initSunTheme = () => {
+  if (initialized || !isCarWithKuwo()) return
+  initialized = true
+  let lastFollowSun = followSun()
+  ;(global as any).state_event?.on?.('configUpdated', (keys: string[]) => {
+    if (!Array.isArray(keys)) return
+    if (!keys.includes('common.followCarWithTheme') && !keys.includes('common.followSunTheme')) {
+      return
+    }
+    const nowFollowSun = followSun()
+    const force = nowFollowSun && !lastFollowSun
+    lastFollowSun = nowFollowSun
+    refreshSunTheme(force)
+  })
+  // The car may already be connected when this runtime boots.
+  void getCarWithState().then((state) => {
+    if (state?.connected) handleSunConnected(state.nightMode)
+  })
+}
\ No newline at end of file
diff --git a/src/core/player/playInfo.ts b/src/core/player/playInfo.ts
index ca8668c..dc20703 100644
--- a/src/core/player/playInfo.ts
+++ b/src/core/player/playInfo.ts
@@ -100,11 +100,11 @@ const setPlayerMusicInfo = (musicInfo: LX.Music.MusicInfo | LX.Download.ListItem
       'progress' in musicInfo
         ? {
             id: musicInfo.id,
-            pic: musicInfo.metadata.musicInfo.meta.picUrl,
+            pic: musicInfo.metadata.musicInfo.meta?.picUrl ?? null,
             name: musicInfo.metadata.musicInfo.name,
             alias: musicInfo.metadata.musicInfo.alias,
             singer: musicInfo.metadata.musicInfo.singer,
-            album: musicInfo.metadata.musicInfo.meta.albumName ?? '',
+            album: musicInfo.metadata.musicInfo.meta?.albumName ?? '',
             artists: musicInfo.metadata.musicInfo.artists,
             lrc: null,
             tlrc: null,
@@ -114,11 +114,11 @@ const setPlayerMusicInfo = (musicInfo: LX.Music.MusicInfo | LX.Download.ListItem
           }
         : {
             id: musicInfo.id,
-            pic: musicInfo.meta.picUrl,
+            pic: musicInfo.meta?.picUrl ?? null,
             name: musicInfo.name,
             alias: musicInfo.alias,
             singer: musicInfo.singer,
-            album: musicInfo.meta.albumName ?? '',
+            album: musicInfo.meta?.albumName ?? '',
             artists: onlineMusicInfo.artists,
             lrc: null,
             tlrc: null,
diff --git a/src/core/player/player.ts b/src/core/player/player.ts
index 0c1e741..e002204 100644
--- a/src/core/player/player.ts
+++ b/src/core/player/player.ts
@@ -8,6 +8,7 @@ import {
   setStop,
   setVolume,
   initTrackInfo,
+  resetTrackList,
 } from '@/plugins/player'
 import { setStatusText } from '@/core/player/playStatus'
 import playerState from '@/store/player/state'
@@ -49,6 +50,7 @@ import { isCached } from '@/plugins/player/utils'
 import { preloadLog } from '@/utils/log'
 
 import BackgroundTimer from 'react-native-background-timer'
+import { NativeModules } from 'react-native'
 import { checkIgnoringBatteryOptimization, checkNotificationPermission } from '@/utils/tools'
 type RelayTarget = LX.OnlineSource | 'none'
 
@@ -858,18 +860,118 @@ const debouncePlay = (musicInfo: LX.Player.PlayMusic) => {
   applyLyric(musicInfo)
 }
 
+type NativePlayerHealth = { isPlayerReady?: () => Promise<boolean> }
+
+/** Cheap native check; a missing method means an older build, so assume ready. */
+const nativePlayerReady = async (): Promise<boolean> => {
+  const module = NativeModules.TrackPlayerModule as NativePlayerHealth | undefined
+  if (!module?.isPlayerReady) return true
+  try {
+    return await Promise.race([
+      module.isPlayerReady().then((value) => value === true),
+      new Promise<boolean>((resolve) => {
+        BackgroundTimer.setTimeout(() => resolve(false), 1_500)
+      }),
+    ])
+  } catch {
+    return false
+  }
+}
+
+const playerInitOptions = () => ({
+  volume: settingState.setting['player.volume'],
+  playRate: settingState.setting['player.playbackRate'],
+  cacheSize: settingState.setting['player.cacheSize']
+    ? parseInt(settingState.setting['player.cacheSize'])
+    : 0,
+  isHandleAudioFocus: settingState.setting['player.isHandleAudioFocus'],
+})
+
+let ensurePlayerPromise: Promise<void> | null = null
+let ensurePlayerStartedAt = 0
+/*
+  setupPlayer now fails on its own after 15s. A JS promise in an older runtime
+  could still be pending (the native bind outlived the timeout); routing every
+  later play call into it made the whole app silent until a restart. Past this
+  age the attempt is abandoned and a fresh setup runs.
+*/
+const ENSURE_PLAYER_STALL_MS = 20_000
+
+const resetPlayerInitState = () => {
+  global.lx.playerStatus.isInitialized = false
+  // Also release a stuck isIniting: otherwise initial() returns immediately
+  // and the fresh attempt never reaches native setupPlayer.
+  global.lx.playerStatus.isIniting = false
+  resetTrackList()
+  global.lx.playerTrackId = ''
+  global.lx.playerResolvedMusicId = ''
+}
+
+const runPlayerSetup = async (): Promise<void> => {
+  try {
+    await playerInitial(playerInitOptions())
+  } catch (err) {
+    // A rebind right after an idle stop can lose the first race; one retry.
+    global.lx.playerStatus.isInitialized = false
+    global.lx.playerStatus.isIniting = false
+    await new Promise<void>((resolve) => {
+      BackgroundTimer.setTimeout(resolve, 700)
+    })
+    await playerInitial(playerInitOptions())
+  }
+  if (!isInitialized()) throw new Error('player not initialized after setup')
+}
+
+/**
+ * The JS "initialized" flag can outlive the native MusicService: after the
+ * idle exit the service may be destroyed/rebound (or its playback released)
+ * while this runtime is still alive. Every play path goes through this check
+ * so a stale flag cannot skip setupPlayer and leave playback silent. A hung
+ * attempt is abandoned after ENSURE_PLAYER_STALL_MS so one failed voice
+ * request cannot poison every later trigger (app tap, car, media keys).
+ */
+export const ensurePlayerReady = async (options?: { force?: boolean }): Promise<void> => {
+  const force = options?.force === true
+  if (!force && isInitialized() && (await nativePlayerReady())) return
+
+  const now = Date.now()
+  if (ensurePlayerPromise) {
+    if (!force && now - ensurePlayerStartedAt < ENSURE_PLAYER_STALL_MS) {
+      return ensurePlayerPromise
+    }
+    console.log(
+      `[PLAYER][init] previous setup stalled ${now - ensurePlayerStartedAt}ms, retrying`
+    )
+    ensurePlayerPromise = null
+    resetPlayerInitState()
+  }
+
+  if (isInitialized() || global.lx.playerStatus.isIniting) {
+    console.log('[PLAYER][init] native service released, reinitializing')
+    resetPlayerInitState()
+  }
+
+  ensurePlayerStartedAt = now
+  const attempt = runPlayerSetup()
+  ensurePlayerPromise = attempt
+  void attempt.then(
+    () => {
+      if (ensurePlayerPromise === attempt) ensurePlayerPromise = null
+    },
+    (err) => {
+      if (ensurePlayerPromise === attempt) ensurePlayerPromise = null
+      console.log(`[PLAYER][init] setup failed: ${err instanceof Error ? err.message : err}`)
+    }
+  )
+  return attempt
+}
+
 export const handlePlay = async () => {
-  if (!isInitialized()) {
-    await checkNotificationPermission()
+  const neededInit = !isInitialized()
+  await ensurePlayerReady()
+  if (neededInit) {
+    void checkNotificationPermission()
     void checkIgnoringBatteryOptimization()
-    await playerInitial({
-      volume: settingState.setting['player.volume'],
-      playRate: settingState.setting['player.playbackRate'],
-      cacheSize: settingState.setting['player.cacheSize']
-        ? parseInt(settingState.setting['player.cacheSize'])
-        : 0,
-      isHandleAudioFocus: settingState.setting['player.isHandleAudioFocus'],
-    })
   }
 
   const { isCastActive } = await import('@/core/xiaomusic/xiaoaiCast')
@@ -1347,7 +1449,16 @@ export const play = () => {
     return
   }
   setStatusText('')
-  void setPlay()
+  /*
+    Resume is reachable without going through handlePlay (notification, media
+    key, in-app button). If the native service was recreated meanwhile, play()
+    would otherwise post to an unconfigured player.
+  */
+  void ensurePlayerReady()
+    .then(() => setPlay())
+    .catch((err) => {
+      console.log(`[PLAYER][play] setup before resume failed: ${err instanceof Error ? err.message : err}`)
+    })
 }
 
 /**
diff --git a/src/core/settingSearchIndex.ts b/src/core/settingSearchIndex.ts
index e925f6d..1a5d18a 100644
--- a/src/core/settingSearchIndex.ts
+++ b/src/core/settingSearchIndex.ts
@@ -225,6 +225,7 @@ export const SETTING_SEARCH_MAP: Record<string, GroupId> = {
   setting_play_main_process_timeout: 'play',
   setting_play_s2t: 'play',
   setting_play_show_bluetooth_lyric: 'play',
+  setting_play_show_carwith_lyric: 'play',
   setting_play_show_roma: 'play',
   setting_play_show_translation: 'play',
   setting_play_toggle_source_max_retry: 'play',
diff --git a/src/headlessBoot.ts b/src/headlessBoot.ts
new file mode 100644
index 0000000..d6ec1d8
--- /dev/null
+++ b/src/headlessBoot.ts
@@ -0,0 +1,46 @@
+import { carWithLog } from '@/utils/nativeModules/carWith'
+
+let bootPromise: Promise<boolean> | null = null
+
+/**
+ * Headless cold start (no Activity): run the normal core init, then wait for
+ * the CarWith layer to consume the commands that arrived while JS was down.
+ * The car binder queues those commands to a file, so playback starts from the
+ * same code path the UI uses.
+ */
+const boot = async (): Promise<boolean> => {
+  const startedAt = Date.now()
+  carWithLog('headless', 'js task start')
+  // Nothing can answer an Alert in this runtime: the notification and battery
+  // tips are UI dialogs, and awaiting them used to stall player init forever,
+  // which looked exactly like "tapping a song in the car does nothing".
+  ;(global as any).lx.carwithHeadless = true
+  try {
+    const { default: init } = await import('@/core/init')
+    await init()
+    const carwith = (global as any).lx?.carwithInitPromise as Promise<unknown> | undefined
+    if (carwith) await carwith.catch(() => undefined)
+    const player = (global as any).lx?.playerStatus
+    carWithLog(
+      'headless',
+      `js task done in ${Date.now() - startedAt}ms player=${player?.isInitialized ? 'ready' : 'cold'}`
+    )
+    return true
+  } catch (e: any) {
+    carWithLog('headless', `js task failed ${e?.message ?? e}`)
+    return false
+  }
+}
+
+export const carWithHeadlessTask = async () => {
+  if (!bootPromise) bootPromise = boot()
+  await bootPromise
+  // Commands that queued after the first activation (the runtime was alive but
+  // native still considered it cold) are drained on every wake-up.
+  try {
+    const carWith = await import('@/core/carwith')
+    await carWith.resumeCarWith()
+  } catch (e: any) {
+    carWithLog('headless', `resume failed ${e?.message ?? e}`)
+  }
+}
diff --git a/src/lang/zh-cn.json b/src/lang/zh-cn.json
index 127d37a..ad260ed 100644
--- a/src/lang/zh-cn.json
+++ b/src/lang/zh-cn.json
@@ -477,6 +477,17 @@
   "setting_basic_theme": "主题颜色",
   "setting_basic_theme_auto_theme": "跟随系统亮、暗模式切换主题",
   "setting_basic_theme_dark_theme": "切换暗色主题",
+  "setting_theme_follow_carwith_theme": "跟随CarWith亮、暗模式切换主题",
+  "setting_theme_follow_carwith_theme_desc": "仅在连接 CarWith 时生效：车机处于深色模式时使用暗色主题，车机浅色或读不到时回到你选择的主题。断开连接立即恢复，不产生网络请求，也不会修改你在主题列表里的选择。系统深色模式不会被覆盖成浅色。",
+  "setting_theme_follow_sun_theme": "CarWith连接时跟随日出日落切换主题",
+  "setting_theme_follow_sun_theme_desc": "仅在连接 CarWith 时生效：通过 HTTPS 查询 IP 所在城市，按当地日出、日落时间切换亮暗主题。刚连接时会重新定位一次（车可能已开到别的城市）；断开连接立即恢复你选择的主题，断开期间不发起任何网络请求。定位失败时使用上次定位或默认定位（北京）。极圈地区按白天处理。",
+  "setting_theme_follow_sun_status": "IP {place} · {time} {event} · {source}",
+  "setting_theme_follow_sun_status_polar": "IP {place} · 极圈地区 · {source}",
+  "setting_theme_follow_sun_sunrise": "日出",
+  "setting_theme_follow_sun_sunset": "日落",
+  "setting_theme_follow_sun_source_live": "定位成功",
+  "setting_theme_follow_sun_source_cache": "上次定位",
+  "setting_theme_follow_sun_source_default": "默认定位",
   "setting_basic_theme_dynamic_bg": "使用动态背景",
   "setting_basic_theme_dynamic_bg_global": "动态背景应用到全局",
   "setting_basic_theme_gradient_bg": "主题模糊渐变",
@@ -574,6 +585,7 @@
   "setting_play_lyric_bold": "歌词加粗显示",
   "setting_play_s2t": "将播放的中文歌词转换为繁体",
   "setting_play_show_bluetooth_lyric": "显示蓝牙歌词",
+  "setting_play_show_carwith_lyric": "显示CarWith车机歌词",
   "setting_play_show_roma": "显示歌词罗马音（如果可用）",
   "setting_play_show_translation": "显示歌词翻译（如果可用）",
   "setting_player": "播放设置",
diff --git a/src/lang/zh-tw.json b/src/lang/zh-tw.json
index 91994ee..952ae7c 100644
--- a/src/lang/zh-tw.json
+++ b/src/lang/zh-tw.json
@@ -476,6 +476,17 @@
   "setting_basic_theme": "主題顏色",
   "setting_basic_theme_auto_theme": "跟隨系統亮、暗模式切換主題",
   "setting_basic_theme_dark_theme": "切換暗色主題",
+  "setting_theme_follow_carwith_theme": "跟隨CarWith亮、暗模式切換主題",
+  "setting_theme_follow_carwith_theme_desc": "僅在連接 CarWith 時生效：車機處於深色模式時使用暗色主題，車機淺色或讀不到時回到你選擇的主題。斷開連接立即恢復，不產生網路請求，也不會修改你在主題列表裡的選擇。系統深色模式不會被覆蓋成淺色。",
+  "setting_theme_follow_sun_theme": "CarWith連接時跟隨日出日落切換主題",
+  "setting_theme_follow_sun_theme_desc": "僅在連接 CarWith 時生效：透過 HTTPS 查詢 IP 所在城市，按當地日出、日落時間切換亮暗主題。剛連接時會重新定位一次（車可能已開到別的城市）；斷開連接立即恢復你選擇的主題，斷開期間不發起任何網路請求。定位失敗時使用上次定位或預設定位（北京）。極圈地區按白天處理。",
+  "setting_theme_follow_sun_status": "IP {place} · {time} {event} · {source}",
+  "setting_theme_follow_sun_status_polar": "IP {place} · 極圈地區 · {source}",
+  "setting_theme_follow_sun_sunrise": "日出",
+  "setting_theme_follow_sun_sunset": "日落",
+  "setting_theme_follow_sun_source_live": "定位成功",
+  "setting_theme_follow_sun_source_cache": "上次定位",
+  "setting_theme_follow_sun_source_default": "預設定位",
   "setting_basic_theme_dynamic_bg": "使用動態背景",
   "setting_basic_theme_dynamic_bg_global": "動態背景套用到全域",
   "setting_basic_theme_gradient_bg": "主題模糊漸變",
@@ -573,6 +584,7 @@
   "setting_play_lyric_bold": "歌詞加粗顯示",
   "setting_play_s2t": "將播放的中文歌詞轉換為繁體",
   "setting_play_show_bluetooth_lyric": "顯示藍牙歌詞",
+  "setting_play_show_carwith_lyric": "顯示CarWith車機歌詞",
   "setting_play_show_roma": "顯示歌詞羅馬音（如果可用）",
   "setting_play_show_translation": "顯示歌詞翻譯（如果可用）",
   "setting_player": "播放設定",
diff --git a/src/plugins/lyricWord.ts b/src/plugins/lyricWord.ts
index 95adbe9..a3f5941 100644
--- a/src/plugins/lyricWord.ts
+++ b/src/plugins/lyricWord.ts
@@ -146,6 +146,146 @@ const normalizeInlineWordLine = (line: string): string | null => {
 const normalizeWordLyricLine = (line: string): string =>
   normalizeQrcLine(line) ?? normalizeA2Line(line) ?? normalizeInlineWordLine(line) ?? line
 
+const WORD_TOKEN_RE = /\(\d+,\d+(?:,\d+)?\)/g
+const WORD_TAG_RE = /<\d+(?:[.:]\d+)*(?:,\d+)?>/g
+const HAS_WORD_TOKEN_RE = /\(\d+,\d+(?:,\d+)?\)/
+const HAS_WORD_TAG_RE = /<\d+(?:[.:]\d+)*(?:,\d+)?>/
+const BARE_QRC_HEADER_RE = /^\[(\d+),(\d+)\]\s*$/
+const TIMED_LINE_RE = /^\[([\d:.]+)\](.*)$/
+/*
+  A stamp the phone lyric parser cannot read either, because the fraction went
+  negative: "[00:-1.0]作词: 林达浪/h3R3", "[00:00.-750]作曲: DiESi".
+*/
+const BAD_STAMP_LINE_RE = /^\[[\d:.]*-[\d:.]*\](.*)$/
+// What the phone lyric list really shows: a [mm:ss(.fff)] stamp and its text.
+const PLAIN_STAMP_RE = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\](.*)$/
+
+/*
+  Kuwo's online word files hold the same phrase twice: the plain timed line the
+  phone shows ("[00:12.250]我们的过去") and the word-sync line that carries the
+  per-word timing ("[12250,2820](12250,1290,0)我(13010,4780)们…"). The phone's
+  lrc-file-parser skips the second one - its stamp is not [mm:ss.fff] - so the
+  car must drop it as well, otherwise the line above the current lyric repeats
+  it. Same text within this window counts as the same phrase.
+*/
+const MIRROR_WINDOW_MS = 5_000
+
+const compareText = (text: string): string => text.replace(/\s+/g, '').toLocaleLowerCase()
+
+/*
+  Dropping the timing markers and keeping the text in order works for every
+  word-sync shape: AMLYRC/YRC puts "(start,duration,0)" before each word, the
+  postfix style after it, and the tag style uses "<mm:ss.xx>word" /
+  "<offset,duration>word".
+*/
+const stripWordMarkers = (body: string): string =>
+  body.replace(WORD_TOKEN_RE, '').replace(WORD_TAG_RE, '')
+
+/**
+ * CarWith's lyric page parses the whole LRC itself and only understands plain
+ * `[mm:ss.SSS]text` lines. The word-sync formats Kuwo's sources return -
+ * AMLYRC/YRC `[12250,2820](12250,1290,0)Start(13540,710,0)ing`, the same header
+ * on its own line followed by the words (`[13010,4780]` + the words), the
+ * postfix `Start(12250,1290,0)ing` style and the `<mm:ss.xx>` tag style - were
+ * forwarded verbatim, so the car printed the timing markers as lyrics.
+ * This rewrites those lines to `[mm:ss.SSS]text`, drops the ones that only
+ * repeat a plain timed line the phone already shows, and keeps credit lines
+ * whose stamp is unreadable as bare text (CarWith prints unparseable lines
+ * verbatim, so `作词: …` without a stamp still shows up). Ordinary LRC lines are
+ * left byte-identical. Returns null when nothing has to change, so the caller
+ * can keep the original untouched.
+ */
+export const toPlainTimedLyric = (text: string): string | null => {
+  const rawLines = text.replace(/\r/g, '').split('\n')
+
+  const plainLines: { time: number; text: string }[] = []
+  for (const line of rawLines) {
+    const timed = line.match(PLAIN_STAMP_RE)
+    if (!timed) continue
+    const body = timed[4] ?? ''
+    // Only a line the phone shows as-is counts: a word-sync line must not be
+    // compared with itself.
+    if (HAS_WORD_TOKEN_RE.test(body) || HAS_WORD_TAG_RE.test(body)) continue
+    const text2 = body.trim()
+    if (!text2) continue
+    plainLines.push({
+      time: parseTimestampMs(`${timed[1]}:${timed[2]}.${timed[3] ?? '0'}`),
+      text: compareText(text2),
+    })
+  }
+  const mirrorsPlainLine = (lineTime: number | null, body: string): boolean => {
+    const cmp = compareText(body)
+    if (!cmp) return true
+    return plainLines.some(
+      (plain) =>
+        plain.text === cmp &&
+        (lineTime == null || Math.abs(plain.time - lineTime) <= MIRROR_WINDOW_MS)
+    )
+  }
+
+  // A word line without a stamp of its own belongs to the line before it.
+  let lastTime: number | null = null
+  const out: string[] = []
+  let changed = 0
+  for (let i = 0; i < rawLines.length; i++) {
+    const line = rawLines[i]
+    const header = line.match(BARE_QRC_HEADER_RE)
+    if (header) {
+      const lineStart = Number(header[1])
+      const next = rawLines[i + 1] ?? ''
+      // AMLYRC puts the [start,duration] header on its own line and the words
+      // (or the credit text) on the line that follows it.
+      if (next && !next.startsWith('[')) {
+        i++
+        const body = stripWordMarkers(next).trim()
+        if (!mirrorsPlainLine(lineStart, body)) out.push(`[${formatTime(lineStart)}]${body}`)
+        changed++
+        continue
+      }
+      // An orphan header has nothing the car can show.
+      changed++
+      continue
+    }
+    const qrc = line.match(QRC_LINE)
+    if (qrc) {
+      lastTime = Number(qrc[1])
+      const body = stripWordMarkers(qrc[3] ?? '').trim()
+      if (!mirrorsPlainLine(lastTime, body)) out.push(`[${formatTime(lastTime)}]${body}`)
+      changed++
+      continue
+    }
+    const bad = line.match(BAD_STAMP_LINE_RE)
+    if (bad) {
+      const body = stripWordMarkers(bad[1] ?? '').trim()
+      if (body) out.push(body)
+      changed++
+      continue
+    }
+    const timed = line.match(TIMED_LINE_RE)
+    if (timed) {
+      lastTime = parseTimestampMs(timed[1])
+      const body = timed[2] ?? ''
+      // An ordinary timed line goes to the car untouched.
+      if (!body || (!HAS_WORD_TOKEN_RE.test(body) && !HAS_WORD_TAG_RE.test(body))) {
+        out.push(line)
+        continue
+      }
+      const stripped = stripWordMarkers(body).trim()
+      if (!mirrorsPlainLine(lastTime, stripped)) out.push(`[${formatTime(lastTime)}]${stripped}`)
+      changed++
+      continue
+    }
+    if (!line.startsWith('[') && (HAS_WORD_TOKEN_RE.test(line) || HAS_WORD_TAG_RE.test(line))) {
+      const stripped = stripWordMarkers(line).trim()
+      if (!mirrorsPlainLine(lastTime, stripped)) out.push(stripped)
+      changed++
+      continue
+    }
+    out.push(line)
+  }
+  return changed ? out.join('\n') : null
+}
+
 export const parseWordLyric = (text: string): ParsedWordLine[] => {
   const lineMap = new Map<number, ParsedWord[]>()
   for (const rawLine of text.split(/\r\n|\n/)) {
diff --git a/src/plugins/player/index.ts b/src/plugins/player/index.ts
index 0445bf7..320d1fc 100644
--- a/src/plugins/player/index.ts
+++ b/src/plugins/player/index.ts
@@ -1,4 +1,5 @@
 import TrackPlayer from 'react-native-track-player'
+import BackgroundTimer from 'react-native-background-timer'
 import {
   updateOptions,
   setVolume,
@@ -10,6 +11,38 @@ import {
 import { applySavedEq } from '@/utils/equalizer'
 import { applySavedAudioFx } from '@/utils/audioFx'
 
+/*
+  setupPlayer resolves only after the native MusicService binding connects. A
+  destroyed service plus a rejected background start used to leave that promise
+  pending forever: isIniting stayed true and every later play path silently
+  skipped initialization. Fail the attempt instead so the caller can rebind.
+*/
+const SETUP_PLAYER_TIMEOUT_MS = 15_000
+
+const withSetupTimeout = <T>(task: Promise<T>): Promise<T> =>
+  new Promise<T>((resolve, reject) => {
+    let settled = false
+    const timer = BackgroundTimer.setTimeout(() => {
+      if (settled) return
+      settled = true
+      reject(new Error(`setupPlayer timeout after ${SETUP_PLAYER_TIMEOUT_MS}ms`))
+    }, SETUP_PLAYER_TIMEOUT_MS)
+    task.then(
+      (value) => {
+        if (settled) return
+        settled = true
+        BackgroundTimer.clearTimeout(timer)
+        resolve(value)
+      },
+      (error) => {
+        if (settled) return
+        settled = true
+        BackgroundTimer.clearTimeout(timer)
+        reject(error)
+      }
+    )
+  })
+
 const initial = async ({
   volume,
   playRate,
@@ -23,29 +56,43 @@ const initial = async ({
 }) => {
   if (global.lx.playerStatus.isIniting || global.lx.playerStatus.isInitialized) return
   global.lx.playerStatus.isIniting = true
-  await migratePlayerCache()
-  await TrackPlayer.setupPlayer({
-    maxCacheSize: cacheSize * 1024,
-    maxBuffer: 60,
-    waitForBuffer: true,
-    handleAudioFocus: isHandleAudioFocus,
-    audioOffload: false,
-    autoUpdateMetadata: false,
-  })
-  global.lx.playerStatus.isInitialized = true
-  global.lx.playerStatus.isIniting = false
-  console.log(
-    `[PLAYER][cache] config cache_size=${cacheSize}MB cache_enabled=${cacheSize > 0} max_buffer=60s`
-  )
-  await updateOptions()
-  await setVolume(volume)
-  await setPlaybackRate(playRate)
-  onStateChange((state) => {
-    if (state === 'Playing' || state === 'Paused') {
-      safeApply(() => applySavedEq())
-      safeApply(() => applySavedAudioFx())
-    }
-  })
+  try {
+    await migratePlayerCache()
+    await withSetupTimeout(
+      TrackPlayer.setupPlayer({
+        maxCacheSize: cacheSize * 1024,
+        maxBuffer: 60,
+        waitForBuffer: true,
+        handleAudioFocus: isHandleAudioFocus,
+        audioOffload: false,
+        autoUpdateMetadata: false,
+      })
+    )
+    global.lx.playerStatus.isInitialized = true
+    // Keep isIniting for the duration of setup only; leaving it true blocked
+    // every later re-initialization after the native service was recreated.
+    global.lx.playerStatus.isIniting = false
+    console.log(
+      `[PLAYER][cache] config cache_size=${cacheSize}MB cache_enabled=${cacheSize > 0} max_buffer=60s`
+    )
+    await updateOptions()
+    await setVolume(volume)
+    await setPlaybackRate(playRate)
+    onStateChange((state) => {
+      if (state === 'Playing' || state === 'Paused') {
+        safeApply(() => applySavedEq())
+        safeApply(() => applySavedAudioFx())
+      }
+    })
+  } catch (error) {
+    /*
+      A rejected setup used to leave isIniting true forever: every later play
+      skipped initialization and silently produced no sound.
+    */
+    global.lx.playerStatus.isIniting = false
+    console.log(`[PLAYER][init] failed ${error instanceof Error ? error.message : String(error)}`)
+    throw error
+  }
 }
 
 const safeApply = (fn: (() => void) | undefined) => {
@@ -83,3 +130,4 @@ export {
   initTrackInfo,
   updateOptions,
 } from './utils'
+export { resetTrackList } from './playList'
diff --git a/src/plugins/player/playList.ts b/src/plugins/player/playList.ts
index 1f76937..69f3b6a 100644
--- a/src/plugins/player/playList.ts
+++ b/src/plugins/player/playList.ts
@@ -6,7 +6,7 @@ import { btoa } from 'react-native-quick-base64'
 // import { action as playerAction } from '@/store/modules/player'
 import settingState from '@/store/setting/state'
 import { webDAVLog } from '@/core/webdavMusic/logger'
-import { getPosition, getDuration } from './utils'
+import { getPosition, getDuration, updateCarWithLyrics } from './utils'
 
 const list: LX.Player.Track[] = []
 
@@ -212,6 +212,17 @@ const buildTracks = (
 
 const isTempTrack = (trackId: string) => /\/\/default$/.test(trackId)
 
+/**
+ * The native queue dies with its service; the JS mirror must die with it.
+ * Otherwise a rebound service reports index 0 while `list[0]` is still the
+ * previous song, and metadata/skip decisions use the wrong track.
+ */
+export const resetTrackList = () => {
+  list.length = 0
+  state.isPlaying = false
+  state.prevDuration = -1
+}
+
 export const getCurrentTrackId = async () => {
   const currentTrackIndex = await TrackPlayer.getCurrentTrack()
   return list[currentTrackIndex]?.id
@@ -306,9 +317,10 @@ const updateMetaInfo = async (mInfo: LX.Player.MusicInfo, lyric?: string) => {
   state.isPlaying = (await TrackPlayer.getState()) == State.Playing
   let artwork = mInfo.pic ?? prevArtwork
   if (mInfo.pic) prevArtwork = mInfo.pic
+  const isCarWithLyric = settingState.setting['player.isShowCarWithLyric'] === true
   let mainTitle: string
   let artistText: string
-  if (!state.isPlaying || lyric == null) {
+  if (!state.isPlaying || lyric == null || isCarWithLyric) {
     mainTitle = mInfo.name ?? 'Unknow'
     artistText = mInfo.singer ?? 'Unknow'
   } else {
@@ -336,6 +348,12 @@ const updateMetaInfo = async (mInfo: LX.Player.MusicInfo, lyric?: string) => {
     realAlbum
   )
 
+  if (isCarWithLyric) {
+    // Keep the real song name on the car screen; the lyrics travel through
+    // the dedicated ucar.* MediaSession keys instead of the title.
+    void updateCarWithLyrics(lyric ?? null, mInfo.lrc ?? '')
+  }
+
   // Update home screen widgets (4x1 & 4x2)
   const widgetTitle = mInfo.name ?? 'LX-X Music'
   const widgetArtist = mInfo.singer ?? '未在播放'
diff --git a/src/plugins/player/service.ts b/src/plugins/player/service.ts
index 66929f0..85e6a04 100644
--- a/src/plugins/player/service.ts
+++ b/src/plugins/player/service.ts
@@ -1,18 +1,20 @@
 import { AppState } from 'react-native'
 import TrackPlayer, { State as TPState, Event as TPEvent } from 'react-native-track-player'
 import playerState from '@/store/player/state'
-import { isTempId, isEmpty } from './utils'
+import { isTempId, isEmpty, updateCarWithPlayMode, updateCarWithCollectState } from './utils'
 import { exitApp } from '@/core/common'
 import { getCurrentTrackId } from './playList'
-import { pause, play, playNext, playPrev } from '@/core/player/player'
+import { pause, play, playNext, playPrev, ensurePlayerReady } from '@/core/player/player'
 import { showDesktopLyric, hideDesktopLyric } from '@/core/desktopLyric'
 import { updateSetting } from '@/core/common'
 import settingState from '@/store/setting/state'
+import { MUSIC_TOGGLE_MODE } from '@/config/constant'
 import { onWidgetPlayPause, onWidgetPrev, onWidgetNext } from '@/utils/nativeModules/musicWidget'
 import { playerLog } from '@/utils/log'
 import { getAllKeys, removeDataMultiple } from '@/plugins/storage'
 import { log } from '@/utils/log'
 import { isWyCloudMusic } from '@/core/music/utils'
+import { carWithLog } from '@/utils/nativeModules/carWith'
 
 let isInitialized = false
 let lastCloudPlayStartedId = ''
@@ -22,6 +24,37 @@ const handleExitApp = async (reason: string) => {
   exitApp(reason)
 }
 
+/*
+  CarWith's now-playing card has its own play-mode button and heart. Both are
+  disabled until the MediaSession metadata carries the matching ucar keys, so
+  the native side keeps publishing them from these two helpers. Card mode
+  order is 0 随机 / 1 单曲 / 2 列表 — different from QQ's AIDL Data.PlayMode
+  (0 列表 / 1 单曲 / 2 随机).
+*/
+const CAR_CARD_PLAY_MODE_KEY = 'ucar.media.bundle.PLAY_MODE'
+
+const carCardModeFromSetting = (): number => {
+  switch (settingState.setting['player.togglePlayMethod']) {
+    case MUSIC_TOGGLE_MODE.random:
+      return 0
+    case MUSIC_TOGGLE_MODE.singleLoop:
+      return 1
+    default:
+      return 2
+  }
+}
+
+const carCardSettingFromMode = (mode: number) => {
+  switch (mode) {
+    case 0:
+      return MUSIC_TOGGLE_MODE.random
+    case 1:
+      return MUSIC_TOGGLE_MODE.singleLoop
+    default:
+      return MUSIC_TOGGLE_MODE.listLoop
+  }
+}
+
 const registerPlaybackService = async () => {
   if (isInitialized) return
 
@@ -35,20 +68,32 @@ const registerPlaybackService = async () => {
     recoveryAttempt: number
   } | null = null
   TrackPlayer.addEventListener(TPEvent.RemotePlay, () => {
-    play()
+    carWithLog('media', 'play')
+    void ensurePlayerReady()
+      .then(() => play())
+      .catch(() => {})
   })
 
   TrackPlayer.addEventListener(TPEvent.RemotePause, () => {
+    carWithLog('media', 'pause')
     void pause()
   })
 
   TrackPlayer.addEventListener(TPEvent.RemoteNext, () => {
-    void playNext()
+    // Next also switches tracks, so the native player must exist first; after
+    // the idle exit playNext() would otherwise run against a dead service.
+    carWithLog('media', 'next')
+    void ensurePlayerReady()
+      .then(() => playNext())
+      .catch(() => {})
   })
 
   // SkipToPrevious -> Previous track (standard)
   TrackPlayer.addEventListener(TPEvent.RemotePrevious, () => {
-    void playPrev()
+    carWithLog('media', 'previous')
+    void ensurePlayerReady()
+      .then(() => playPrev())
+      .catch(() => {})
   })
 
   // JumpBackward (Rewind slot) -> LRC toggle
@@ -68,6 +113,7 @@ const registerPlaybackService = async () => {
   })
 
   TrackPlayer.addEventListener(TPEvent.RemoteStop, () => {
+    carWithLog('media', 'stop (notification cancelled)')
     void (async () => {
       const position = await TrackPlayer.getPosition().catch(() => -1)
       const playState = await TrackPlayer.getState().catch(() => -1)
@@ -81,6 +127,74 @@ const registerPlaybackService = async () => {
     void pause()
   })
 
+  /*
+    Voice assistants (XiaoAi) drive third-party players through the MediaSession
+    controller rather than by binding to the app. RNTP already forwards
+    session.onPlayFromSearch / onPlayFromMediaId as these two events; without
+    listeners the search request was silently dropped and the assistant card
+    stayed on its loading spinner.
+  */
+  TrackPlayer.addEventListener(TPEvent.RemotePlaySearch, (data: any) => {
+    const query = String(data?.query ?? '').trim()
+    const title = String(data?.title ?? '').trim()
+    const artist = String(data?.artist ?? '').trim()
+    const keyword = (query || [title, artist].filter(Boolean).join(' ')).trim()
+    carWithLog(
+      'media',
+      `playFromSearch query="${query}" title="${title}" artist="${artist}" focus="${data?.focus ?? ''}"`
+    )
+    if (!keyword) return
+    const voiceArtist = !query && !title ? artist : ''
+    if (voiceArtist) {
+      void (
+        require('@/core/carwith') as typeof import('@/core/carwith')
+      ).handleVoiceArtist(voiceArtist)
+      return
+    }
+    void (
+      require('@/core/carwith') as typeof import('@/core/carwith')
+    ).handleVoiceSearch(keyword)
+  })
+
+  TrackPlayer.addEventListener(TPEvent.RemotePlayId, (data: any) => {
+    const id = String(data?.id ?? '').trim()
+    carWithLog('media', `playFromId id="${id.slice(0, 120)}"`)
+    if (!id) return
+    void (
+      require('@/core/carwith') as typeof import('@/core/carwith')
+    ).handleVoiceId(id)
+  })
+
+  /*
+    CarWith taps on the now-playing card travel through MediaControllerCompat
+    .sendCustomAction, which RNTP now forwards here. The play-mode tap only
+    reports the currently displayed mode, so the app computes the next one.
+  */
+  TrackPlayer.addEventListener(TPEvent.RemoteCustomAction, (data: any) => {
+    const action = String(data?.action ?? '')
+    const extras = data?.extras ?? {}
+    carWithLog('media', `custom action=${action}`)
+    if (action === 'ucar.media.action.PLAY_MODE') {
+      const reported = Number(extras?.[CAR_CARD_PLAY_MODE_KEY])
+      const current = Number.isFinite(reported)
+        ? ((Math.trunc(reported) % 3) + 3) % 3
+        : carCardModeFromSetting()
+      const next = (current + 1) % 3
+      updateSetting({ 'player.togglePlayMethod': carCardSettingFromMode(next) })
+      void updateCarWithPlayMode(next)
+      carWithLog('mode', `card tap ${current} -> ${next}`)
+    } else if (action === 'ucar.media.action.COLLECT') {
+      void (
+        require('@/core/carwith') as typeof import('@/core/carwith')
+      ).handleCarCollect()
+    }
+  })
+
+  // Prime the card keys before the first track loads so neither button starts
+  // out grayed; the real favorite state follows with the first track change.
+  void updateCarWithPlayMode(carCardModeFromSetting())
+  void updateCarWithCollectState(false)
+
   // Widget button handlers
   onWidgetPlayPause(() => {
     void TrackPlayer.getState().then((state) => {
diff --git a/src/plugins/player/utils.ts b/src/plugins/player/utils.ts
index 71c982e..13d85f6 100644
--- a/src/plugins/player/utils.ts
+++ b/src/plugins/player/utils.ts
@@ -1,5 +1,6 @@
 import TrackPlayer, { Capability, Event, RepeatMode, State } from 'react-native-track-player'
 import BackgroundTimer from 'react-native-background-timer'
+import { NativeModules } from 'react-native'
 import { playMusic as handlePlayMusic } from './playList'
 import {
   existsFile,
@@ -9,6 +10,8 @@ import {
 } from '@/utils/fs'
 import { toast } from '@/utils/tools'
 import settingState from '@/store/setting/state'
+import { isCarWithKuwo, isCarWithBuild, carWithLog } from '@/utils/nativeModules/carWith'
+import { toPlainTimedLyric } from '../lyricWord'
 
 export { useBufferProgress } from './hook'
 
@@ -103,6 +106,110 @@ export const updateNowPlayingTitles = async (
   return TrackPlayer.updateNowPlayingTitles(duration, title, artist, album)
 }
 
+type NativeTrackPlayerLyricModule = {
+  updateNowPlayingLyrics?: (line: string | null, whole: string | null) => Promise<void>
+  updateCarWithPlayMode?: (mode: number) => Promise<void>
+  updateCarWithCollectState?: (favorite: boolean) => Promise<void>
+}
+
+/*
+  CarWith's lyric page parses the whole LRC itself and only understands the
+  canonical [mm:ss.SSS] stamp. LRCs that write the fraction with fewer digits
+  (e.g. QQ's credit lines "[00:00.0]作词: …") are not recognized as timed
+  lines, so the car printed the stamp verbatim for those lines. Rewriting every
+  stamp to [mm:ss.SSS] before the text leaves the app fixes that without
+  touching what the phone UI shows.
+*/
+const CARWITH_LYRIC_TAG_RE = /\[(\d{1,3})(?::(\d{1,2}))?(?::(\d{1,3}))?(?:[.:](\d{1,4}))?\]/g
+
+const padMilliseconds = (fraction: string | undefined): string =>
+  `${fraction ?? ''}000`.slice(0, 3)
+
+export const canonicalizeCarWithLyric = (lyric?: string | null): string | null => {
+  if (lyric == null) return null
+  if (!lyric.includes('[')) return lyric
+  return lyric.replace(CARWITH_LYRIC_TAG_RE, (tag, first, second, third, fraction) => {
+    if (second == null) return tag
+    const minutes = String(first).padStart(2, '0')
+    const seconds = String(second).padStart(2, '0')
+    if (third != null && fraction != null) {
+      // [hh:mm:ss.f] — a real hour stamp, keep it.
+      return `[${minutes}:${seconds}:${String(third).padStart(2, '0')}.${padMilliseconds(fraction)}]`
+    }
+    if (third != null) {
+      // [mm:ss:cc] — colons used as the fraction separator.
+      return `[${minutes}:${seconds}.${padMilliseconds(third)}]`
+    }
+    return `[${minutes}:${seconds}.${padMilliseconds(fraction)}]`
+  })
+}
+
+/*
+  Two more stamp shapes reach the car through the lyric source, not the build
+  flavour - both CarWith flavours read the same LX-X Music lyric data:
+  - word-sync (AMLYRC/YRC/QRC) timing, e.g. "[12250,2820](12250,1290,0)Start".
+    Those lines mirror a plain timed line the phone already shows, so they are
+    dropped when they repeat it and flattened when they do not.
+  - credit lines whose fraction went negative: "[00:-1.0]作词: …",
+    "[00:00.-750]作曲: …". Neither the timestamps nor the "(start,duration)"
+    markers mean anything to the car, so flatten them before sending.
+  Gated by isCarWithBuild(): a plain (non-CarWith) app keeps the 06a path only.
+  v26.12.06l: the gate used to be isCarWithKuwo(), which left the QQ flavour
+  with the raw markers for the very same songs.
+*/
+const normalizeCarWithLyric = (lyric: string | null, tag: string): string | null => {
+  if (lyric == null) return null
+  if (!isCarWithBuild()) return canonicalizeCarWithLyric(lyric)
+  const flattened = toPlainTimedLyric(lyric)
+  const out = canonicalizeCarWithLyric(flattened ?? lyric) ?? lyric
+  // Only the whole-LRC update is worth a log line; per-line updates repeat.
+  if (out !== lyric && tag == 'whole') {
+    carWithLog(
+      'lyric',
+      `word_lyric_flattened ${flattened != null} flavour=${
+        isCarWithKuwo() ? 'kuwo' : 'qq'
+      } lines=${lyric.split('\n').length}/${out.split('\n').length} len=${out.length}`
+    )
+  }
+  return out
+}
+
+/**
+ * CarWith (Xiaomi in-car display) lyric metadata.
+ * line/whole: undefined or null keeps the previous value, '' clears it.
+ */
+export const updateCarWithLyrics = async (
+  line?: string | null,
+  whole?: string | null
+): Promise<void> => {
+  const module = NativeModules.TrackPlayerModule as NativeTrackPlayerLyricModule | undefined
+  if (!module?.updateNowPlayingLyrics) return
+  await module.updateNowPlayingLyrics(
+    normalizeCarWithLyric(line ?? null, 'line'),
+    normalizeCarWithLyric(whole ?? null, 'whole')
+  )
+}
+
+/**
+ * CarWith card play-mode metadata (0 random / 1 single / 2 list).
+ * Without this key CarWith disables (grays out) its play-mode button.
+ */
+export const updateCarWithPlayMode = async (mode: number): Promise<void> => {
+  const module = NativeModules.TrackPlayerModule as NativeTrackPlayerLyricModule | undefined
+  if (!module?.updateCarWithPlayMode) return
+  await module.updateCarWithPlayMode(mode)
+}
+
+/**
+ * CarWith card favorite-state metadata. Without this key CarWith disables
+ * (grays out) its heart button.
+ */
+export const updateCarWithCollectState = async (favorite: boolean): Promise<void> => {
+  const module = NativeModules.TrackPlayerModule as NativeTrackPlayerLyricModule | undefined
+  if (!module?.updateCarWithCollectState) return
+  await module.updateCarWithCollectState(favorite)
+}
+
 export const resetPlay = async () => Promise.all([setPause(), setCurrentTime(0)])
 
 export const isCached = async (url: string) => TrackPlayer.isCached(url)
@@ -191,6 +298,10 @@ export const updateOptions = async (
       Capability.SkipToPrevious,
       Capability.SkipToNext,
       Capability.JumpBackward,
+      // Advertised to voice assistants (XiaoAi) through PlaybackState actions:
+      // without these the session looks unable to handle "play <song>" requests.
+      Capability.PlayFromSearch,
+      Capability.PlayFromId,
     ],
 
     notificationCapabilities: [
diff --git a/src/screens/Home/Views/Setting/settings/Player/IsShowBluetoothLyric.tsx b/src/screens/Home/Views/Setting/settings/Player/IsShowBluetoothLyric.tsx
index 9eb5347..7426c72 100644
--- a/src/screens/Home/Views/Setting/settings/Player/IsShowBluetoothLyric.tsx
+++ b/src/screens/Home/Views/Setting/settings/Player/IsShowBluetoothLyric.tsx
@@ -6,6 +6,7 @@ import { updateSetting } from '@/core/common'
 import { showRemoteLyric } from '@/core/desktopLyric'
 import { setLastLyric } from '@/core/player/playInfo'
 import playerState from '@/store/player/state'
+import settingState from '@/store/setting/state'
 import { createStyle, remoteLyricTip } from '@/utils/tools'
 import { state } from '@/plugins/player/playList'
 import { updateNowPlayingTitles } from '@/plugins/player/utils'
@@ -21,8 +22,9 @@ export default memo(() => (
             await remoteLyricTip()
           }
           updateSetting({ 'player.isShowBluetoothLyric': isShowBluetoothLyric })
-          void showRemoteLyric(isShowBluetoothLyric)
-          if (!isShowBluetoothLyric) {
+          if (isShowBluetoothLyric) {
+            void showRemoteLyric(true)
+          } else {
             setLastLyric()
             void updateNowPlayingTitles(
               (state.prevDuration || 0) * 1000,
@@ -30,6 +32,11 @@ export default memo(() => (
               playerState.musicInfo.singer ?? '',
               playerState.musicInfo.album ?? ''
             )
+            // CarWith lyrics share the same per-line event source, so only
+            // stop it when the CarWith toggle is off as well.
+            if (!settingState.setting['player.isShowCarWithLyric']) {
+              void showRemoteLyric(false)
+            }
           }
         })()
       }}
diff --git a/src/screens/Home/Views/Setting/settings/Player/IsShowCarWithLyric.tsx b/src/screens/Home/Views/Setting/settings/Player/IsShowCarWithLyric.tsx
new file mode 100644
index 0000000..4b0b131
--- /dev/null
+++ b/src/screens/Home/Views/Setting/settings/Player/IsShowCarWithLyric.tsx
@@ -0,0 +1,49 @@
+import { memo } from 'react'
+import { View } from 'react-native'
+
+import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
+import { updateSetting } from '@/core/common'
+import { showRemoteLyric } from '@/core/desktopLyric'
+import playerState from '@/store/player/state'
+import settingState from '@/store/setting/state'
+import { createStyle } from '@/utils/tools'
+import { updateCarWithLyrics } from '@/plugins/player/utils'
+
+export default memo(() => (
+  <View style={styles.content}>
+    <ToggleSettingItem
+      settingKey="player.isShowCarWithLyric"
+      label="setting_play_show_carwith_lyric"
+      onChange={(isShowCarWithLyric) => {
+        void (async () => {
+          updateSetting({ 'player.isShowCarWithLyric': isShowCarWithLyric })
+          if (isShowCarWithLyric) {
+            // Reuse the bluetooth lyric engine as the per-line event source.
+            try {
+              await showRemoteLyric(true)
+            } catch {
+              updateSetting({ 'player.isShowCarWithLyric': false })
+              return
+            }
+            void updateCarWithLyrics(
+              playerState.lastLyric ?? '',
+              playerState.musicInfo.lrc ?? ''
+            )
+          } else {
+            // Clear both keys so the car screen does not keep stale lyrics.
+            void updateCarWithLyrics('', '')
+            if (!settingState.setting['player.isShowBluetoothLyric']) {
+              void showRemoteLyric(false)
+            }
+          }
+        })()
+      }}
+    />
+  </View>
+))
+
+const styles = createStyle({
+  content: {
+    marginTop: 5,
+  },
+})
diff --git a/src/screens/Home/Views/Setting/settings/Player/index.tsx b/src/screens/Home/Views/Setting/settings/Player/index.tsx
index 0aa789c..deb9797 100644
--- a/src/screens/Home/Views/Setting/settings/Player/index.tsx
+++ b/src/screens/Home/Views/Setting/settings/Player/index.tsx
@@ -5,6 +5,7 @@ import { useSettingValue } from '@/store/setting/hook'
 import Section from '../../components/Section'
 import IsEnableWordByWordLyric from '../Basic/IsEnableWordByWordLyric'
 import IsShowBluetoothLyric from './IsShowBluetoothLyric'
+import IsShowCarWithLyric from './IsShowCarWithLyric'
 import IsPlayDetailKeepAwake from '../Basic/IsPlayDetailKeepAwake'
 import IsEnableAudioPreload from './IsEnableAudioPreload'
 import IsEnableCacheValidation from './IsEnableCacheValidation'
@@ -31,6 +32,7 @@ export const PlayerStyleSettings = () => {
       <IsEnableAudioPreload />
       <IsEnableCacheValidation />
       <IsShowBluetoothLyric />
+      <IsShowCarWithLyric />
       <IsPlayDetailKeepAwake />
       <IsAutoCleanPlayedList />
       <IsHandleAudioFocus />
diff --git a/src/screens/Home/Views/Setting/settings/Theme/FollowCarWithTheme.tsx b/src/screens/Home/Views/Setting/settings/Theme/FollowCarWithTheme.tsx
new file mode 100644
index 0000000..3c15bd2
--- /dev/null
+++ b/src/screens/Home/Views/Setting/settings/Theme/FollowCarWithTheme.tsx
@@ -0,0 +1,28 @@
+import { memo } from 'react'
+import { View } from 'react-native'
+
+import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
+import { updateSetting } from '@/core/common'
+import { refreshSunTheme } from '@/core/init/sunTheme'
+import { createStyle } from '@/utils/tools'
+
+/** Kuwo projection only: follow the car's day/night mode while connected. */
+export default memo(() => (
+  <View style={styles.content}>
+    <ToggleSettingItem
+      settingKey="common.followCarWithTheme"
+      label="setting_theme_follow_carwith_theme"
+      helpDesc="setting_theme_follow_carwith_theme_desc"
+      onChange={(value) => {
+        updateSetting({ 'common.followCarWithTheme': value })
+        refreshSunTheme(false)
+      }}
+    />
+  </View>
+))
+
+const styles = createStyle({
+  content: {
+    marginTop: 5,
+  },
+})
\ No newline at end of file
diff --git a/src/screens/Home/Views/Setting/settings/Theme/FollowSunTheme.tsx b/src/screens/Home/Views/Setting/settings/Theme/FollowSunTheme.tsx
new file mode 100644
index 0000000..01bc478
--- /dev/null
+++ b/src/screens/Home/Views/Setting/settings/Theme/FollowSunTheme.tsx
@@ -0,0 +1,75 @@
+import { memo, useEffect, useState } from 'react'
+import { View } from 'react-native'
+
+import Text from '@/components/common/Text'
+import ToggleSettingItem from '@/components/setting/ToggleSettingItem'
+import { updateSetting } from '@/core/common'
+import { refreshSunTheme } from '@/core/init/sunTheme'
+import { useI18n } from '@/lang/i18n'
+import { useSettingValue } from '@/store/setting/hook'
+import { useTheme } from '@/store/theme/hook'
+import { onSunStatusChange, sunStatus, type SunStatus } from '@/utils/sunState'
+import { createStyle } from '@/utils/tools'
+
+const useSunStatus = (): SunStatus => {
+  const [status, setStatus] = useState<SunStatus>({ ...sunStatus })
+  useEffect(
+    () =>
+      onSunStatusChange(() => {
+        setStatus({ ...sunStatus })
+      }),
+    []
+  )
+  return status
+}
+
+/** Kuwo projection only: follow local sunrise/sunset while connected. */
+export default memo(() => {
+  const t = useI18n()
+  const theme = useTheme()
+  const enabled = useSettingValue('common.followSunTheme')
+  const status = useSunStatus()
+
+  let statusLine = ''
+  if (enabled && status.place) {
+    const source = t(`setting_theme_follow_sun_source_${status.source || 'default'}` as any)
+    statusLine =
+      status.event === 'polar'
+        ? t('setting_theme_follow_sun_status_polar', { place: status.place, source })
+        : t('setting_theme_follow_sun_status', {
+            place: status.place,
+            time: status.time,
+            event: t(`setting_theme_follow_sun_${status.event || 'sunrise'}` as any),
+            source,
+          })
+  }
+
+  return (
+    <View style={styles.content}>
+      <ToggleSettingItem
+        settingKey="common.followSunTheme"
+        label="setting_theme_follow_sun_theme"
+        helpDesc="setting_theme_follow_sun_theme_desc"
+        onChange={(value) => {
+          updateSetting({ 'common.followSunTheme': value })
+          refreshSunTheme(value)
+        }}
+      />
+      {statusLine ? (
+        <Text size={12} color={theme['c-font-label']} style={styles.status}>
+          {statusLine}
+        </Text>
+      ) : null}
+    </View>
+  )
+})
+
+const styles = createStyle({
+  content: {
+    marginTop: 5,
+  },
+  status: {
+    marginLeft: 10,
+    marginTop: 2,
+  },
+})
\ No newline at end of file
diff --git a/src/screens/Home/Views/Setting/settings/ThemeScreen.tsx b/src/screens/Home/Views/Setting/settings/ThemeScreen.tsx
index b7a410d..eb1c00e 100644
--- a/src/screens/Home/Views/Setting/settings/ThemeScreen.tsx
+++ b/src/screens/Home/Views/Setting/settings/ThemeScreen.tsx
@@ -11,7 +11,12 @@ import IsFontShadow from './Theme/IsFontShadow'
 import CustomBg from './Theme/CustomBg'
 import BottomPlayerOpacity from './Theme/BottomPlayerOpacity'
 import BottomPlayerRadius from './Theme/BottomPlayerRadius'
+import FollowCarWithTheme from './Theme/FollowCarWithTheme'
+import FollowSunTheme from './Theme/FollowSunTheme'
 import HideNavigationBar from './Basic/HideNavigationBar'
+import { isCarWithKuwo } from '@/utils/nativeModules/carWith'
+
+const isKuwo = isCarWithKuwo()
 
 export default memo(() => {
   const t = useI18n()
@@ -27,6 +32,8 @@ export default memo(() => {
       <IsDynamicBg />
       <IsDynamicBgGlobal />
       <IsAutoTheme />
+      {isKuwo ? <FollowCarWithTheme /> : null}
+      {isKuwo ? <FollowSunTheme /> : null}
       <CustomBg />
       <BottomPlayerOpacity />
       <BottomPlayerRadius />
diff --git a/src/theme/themes/index.ts b/src/theme/themes/index.ts
index f052a32..9955bb4 100644
--- a/src/theme/themes/index.ts
+++ b/src/theme/themes/index.ts
@@ -15,6 +15,7 @@ import { type ImageSourcePropType } from 'react-native'
 import { createThemeColors } from './utils'
 import { createZip, parseZip, uint8ToBase64, base64ToUint8 } from './zipUtils'
 import { resolveLocalFontPath } from '@/core/theme/font'
+import { sunState } from '@/utils/sunState'
 
 const fixThemeColorFormat = (theme: LX.Theme): LX.Theme => {
   try {
@@ -738,9 +739,17 @@ export const buildActiveThemeColors = (theme: LX.Theme): LX.ActiveTheme => {
 export const getTheme = async () => {
   // fs.promises.readdir()
   const shouldUseDarkColors = themeState.shouldUseDarkColors
-  const isDarkTheme = settingState.setting['common.isAutoTheme']
-    ? shouldUseDarkColors
-    : settingState.setting['common.isDarkTheme']
+  /*
+    CarWith theme-follow (Kuwo) is an additional dark source OR-ed on top of the
+    user's choice: a connected car reporting dark (or local night) darkens the
+    theme, but never forces a system-dark theme back to light. sunState stays
+    false in every other build, so this is a no-op there.
+  */
+  const isDarkTheme =
+    (settingState.setting['common.isAutoTheme']
+      ? shouldUseDarkColors
+      : settingState.setting['common.isDarkTheme']) ||
+    (sunState.enabled && sunState.night)
 
   const userThemeId = settingState.setting['theme.id']
   let themeId = userThemeId
diff --git a/src/types/app_setting.d.ts b/src/types/app_setting.d.ts
index 1021cfa..0804a9d 100644
--- a/src/types/app_setting.d.ts
+++ b/src/types/app_setting.d.ts
@@ -37,6 +37,10 @@ declare global {
       'version.autoCheckUpdate': boolean
       'common.isAutoTheme': boolean
       'common.isDarkTheme': boolean
+      /** Follow the car's day/night mode while CarWith is connected (Kuwo). */
+      'common.followCarWithTheme': boolean
+      /** Follow local sunrise/sunset while CarWith is connected (Kuwo). */
+      'common.followSunTheme': boolean
 
       'common.langId': I18n['locale'] | null
 
@@ -219,6 +223,8 @@ declare global {
 
       'player.isShowBluetoothLyric': boolean
 
+      'player.isShowCarWithLyric': boolean
+
       'player.isEnableWordByWordLyric': boolean
 
       'player.isOldPlayerStyle': boolean
diff --git a/src/utils/nativeModules/carWith.ts b/src/utils/nativeModules/carWith.ts
new file mode 100644
index 0000000..d5efa8a
--- /dev/null
+++ b/src/utils/nativeModules/carWith.ts
@@ -0,0 +1,158 @@
+import { DeviceEventEmitter, NativeModules } from 'react-native'
+
+const nativeModule = NativeModules.CarWithModule as
+  | {
+      applicationId?: string
+      carwithEnabled?: boolean
+      carwithKuwo?: boolean
+      writeSnapshot(json: string): Promise<boolean>
+      writeQueue(json: string): Promise<boolean>
+      writeCurrent(json: string): Promise<boolean>
+      writeRefs(json: string): Promise<boolean>
+      writePlayMode(mode: number): Promise<boolean>
+      writeFavorites(json: string): Promise<boolean>
+      readRefs(): Promise<string | null>
+      readSnapshot(): Promise<string | null>
+      folderReady(folderId: string, folderType: number): Promise<boolean>
+      pendingFolders(): Promise<string>
+      pushEvent(name: string): Promise<string>
+      pushEventWithData(name: string, dataJson: string): Promise<string>
+      activateJs(): Promise<string>
+      consumePendingCommand(): Promise<string | null>
+      startKeepAlive(): void
+      stopKeepAlive(): void
+      notifyUserPlay(): void
+      log(tag: string, message: string): void
+      isEnabled(): Promise<boolean>
+      getActiveWindowInfo(): Promise<string | null>
+      getCarWithState(): Promise<string | null>
+    }
+  | undefined
+
+export const carWithNative = nativeModule
+export const isCarWithBuild = () => !!nativeModule?.carwithEnabled
+/** Kuwo projection flavour: the car shows the app UI, not a browse tree. */
+export const isCarWithKuwo = () => !!nativeModule?.carwithKuwo
+
+export const onCarWithEvent = (name: string, handler: (payload: any) => void) => {
+  return DeviceEventEmitter.addListener(name, (event: { payload?: string } | undefined) => {
+    if (!event?.payload) return
+    try {
+      handler(JSON.parse(event.payload))
+    } catch {
+      // A malformed native payload must not break the player listeners.
+    }
+  })
+}
+
+export const writeSnapshot = async (json: string) => {
+  await nativeModule?.writeSnapshot(json)
+}
+
+export const writeQueue = async (json: string) => {
+  await nativeModule?.writeQueue(json)
+}
+
+export const writeCurrent = async (json: string) => {
+  await nativeModule?.writeCurrent(json)
+}
+
+export const writeRefs = async (json: string) => {
+  await nativeModule?.writeRefs(json)
+}
+
+export const writePlayMode = async (mode: number) => {
+  await nativeModule?.writePlayMode(mode)
+}
+
+export const writeFavorites = async (json: string) => {
+  await nativeModule?.writeFavorites(json)
+}
+
+export const readRefs = async (): Promise<string | null> => {
+  return (await nativeModule?.readRefs()) ?? null
+}
+
+export const readSnapshot = async (): Promise<string | null> => {
+  return (await nativeModule?.readSnapshot()) ?? null
+}
+
+export const folderReady = async (folderId: string, folderType: number) => {
+  await nativeModule?.folderReady(folderId, folderType)
+}
+
+/**
+ * Browsing requests native parked before the JS runtime existed. Called once
+ * right after activateCarWith so those replies can be answered from the
+ * freshly built snapshot instead of waiting for the timeout.
+ */
+export const takePendingFolders = async (): Promise<string> => {
+  return (await nativeModule?.pendingFolders()) ?? '[]'
+}
+
+export const pushCarEvent = async (name: string) => {
+  await nativeModule?.pushEvent(name)
+}
+
+export const pushCarEventWithData = async (name: string, data: Record<string, any>) => {
+  await nativeModule?.pushEventWithData(name, JSON.stringify(data ?? {}))
+}
+
+export const activateCarWith = async (): Promise<string> => {
+  return (await nativeModule?.activateJs()) ?? '[]'
+}
+
+export const consumePendingCommand = async (): Promise<string | null> => {
+  return (await nativeModule?.consumePendingCommand()) ?? null
+}
+
+export const startKeepAlive = () => {
+  nativeModule?.startKeepAlive()
+}
+
+export const stopKeepAlive = () => {
+  nativeModule?.stopKeepAlive()
+}
+
+export const notifyUserPlay = () => {
+  nativeModule?.notifyUserPlay()
+}
+
+export const carWithLog = (tag: string, message: string) => {
+  nativeModule?.log(tag, message)
+}
+
+export interface ActiveWindowInfo {
+  width: number
+  height: number
+  scale: number
+  displayId: number
+}
+
+/** Real Activity window geometry; null when no window is laid out yet. */
+export const getActiveWindowInfo = async (): Promise<ActiveWindowInfo | null> => {
+  const json = await nativeModule?.getActiveWindowInfo()
+  if (!json) return null
+  try {
+    return JSON.parse(json) as ActiveWindowInfo
+  } catch {
+    return null
+  }
+}
+
+export interface CarWithState {
+  connected: boolean
+  /** ucar_night_mode: 1 = dark, 0 = light, -1 = unknown. */
+  nightMode: number
+}
+
+/** Current CarWith connection + day/night state (theme-follow cold start). */
+export const getCarWithState = async (): Promise<CarWithState | null> => {
+  const json = await nativeModule?.getCarWithState()
+  if (!json) return null
+  try {
+    return JSON.parse(json) as CarWithState
+  } catch {
+    return null
+  }
+}
diff --git a/src/utils/sunLocation.ts b/src/utils/sunLocation.ts
new file mode 100644
index 0000000..937a620
--- /dev/null
+++ b/src/utils/sunLocation.ts
@@ -0,0 +1,223 @@
+/**
+ * IP geolocation for the CarWith sunrise/sunset theme-follow (Kuwo only).
+ * HTTPS-only, called exclusively while CarWith is connected and the sun-follow
+ * switch is on; nothing here runs while disconnected.
+ *
+ * Three free providers are queried concurrently and voted: two answers within
+ * 2° are averaged, otherwise the answer closest to the other two wins. Results
+ * are cached; refresh is 2h normally, 30min within 90min of a sunrise/sunset,
+ * with an 8s round timeout, 15min failure backoff and at most 24 regular rounds
+ * per day. `force` (just connected / switch just enabled) bypasses the caps.
+ */
+import AsyncStorage from '@react-native-async-storage/async-storage'
+import BackgroundTimer from 'react-native-background-timer'
+import { nextSwitch, type SunPoint } from './sunrise'
+
+const CACHE_KEY = '@lx_sun_location'
+const BUDGET_KEY = '@lx_sun_budget'
+
+const NORMAL_REFRESH_MS = 2 * 60 * 60 * 1000
+const NEAR_REFRESH_MS = 30 * 60 * 1000
+const NEAR_WINDOW_MS = 90 * 60 * 1000
+const ROUND_TIMEOUT_MS = 8_000
+const FAIL_BACKOFF_MS = 15 * 60 * 1000
+const MAX_ROUNDS_PER_DAY = 24
+
+const DEFAULT_LOCATION = { lat: 39.9042, lon: 116.4074, place: '北京' }
+
+export interface SunLocation extends SunPoint {
+  place: string
+  source: 'live' | 'cache' | 'default'
+}
+
+interface CachedLocation extends SunPoint {
+  place: string
+  ts: number
+}
+
+interface Budget {
+  day: string
+  rounds: number
+  failUntil: number
+}
+
+let cached: CachedLocation | null = null
+let budget: Budget = { day: '', rounds: 0, failUntil: 0 }
+let stateLoaded = false
+let inFlight: Promise<SunLocation> | null = null
+
+const loadState = async () => {
+  if (stateLoaded) return
+  stateLoaded = true
+  try {
+    const raw = await AsyncStorage.getItem(CACHE_KEY)
+    if (raw) {
+      const parsed = JSON.parse(raw)
+      if (
+        Number.isFinite(parsed?.lat) &&
+        Number.isFinite(parsed?.lon) &&
+        Number.isFinite(parsed?.ts)
+      ) {
+        cached = {
+          lat: parsed.lat,
+          lon: parsed.lon,
+          place: String(parsed.place ?? ''),
+          ts: parsed.ts,
+        }
+      }
+    }
+  } catch {}
+  try {
+    const raw = await AsyncStorage.getItem(BUDGET_KEY)
+    if (raw) {
+      const parsed = JSON.parse(raw)
+      budget = {
+        day: String(parsed?.day ?? ''),
+        rounds: Number(parsed?.rounds) || 0,
+        failUntil: Number(parsed?.failUntil) || 0,
+      }
+    }
+  } catch {}
+}
+
+const saveState = () => {
+  void AsyncStorage.setItem(CACHE_KEY, JSON.stringify(cached ?? null)).catch(() => {})
+  void AsyncStorage.setItem(BUDGET_KEY, JSON.stringify(budget)).catch(() => {})
+}
+
+const dayKey = (now: number) => {
+  const d = new Date(now)
+  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
+}
+
+interface ProviderResult extends SunPoint {
+  place: string
+}
+
+const validPoint = (lat: unknown, lon: unknown): SunPoint | null => {
+  const la = Number(lat)
+  const lo = Number(lon)
+  if (!Number.isFinite(la) || !Number.isFinite(lo)) return null
+  if (la < -90 || la > 90 || lo < -180 || lo > 180) return null
+  if (la === 0 && lo === 0) return null
+  return { lat: la, lon: lo }
+}
+
+const fetchJson = async (url: string, signal: AbortSignal): Promise<any> => {
+  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } })
+  if (!response.ok) throw new Error(`http ${response.status}`)
+  return await response.json()
+}
+
+const queryProviders = async (signal: AbortSignal): Promise<ProviderResult[]> => {
+  const tasks: Array<Promise<ProviderResult | null>> = [
+    fetchJson('https://ipinfo.io/json', signal)
+      .then((json) => {
+        const [lat, lon] = String(json?.loc ?? '').split(',')
+        const point = validPoint(lat, lon)
+        return point ? { ...point, place: String(json?.city ?? '') } : null
+      })
+      .catch(() => null),
+    fetchJson('https://ipwho.is/', signal)
+      .then((json) => {
+        if (json?.success === false) return null
+        const point = validPoint(json?.latitude, json?.longitude)
+        return point ? { ...point, place: String(json?.city ?? '') } : null
+      })
+      .catch(() => null),
+    fetchJson('https://get.geojs.io/v1/ip/geo.json', signal)
+      .then((json) => {
+        const point = validPoint(json?.latitude, json?.longitude)
+        return point ? { ...point, place: String(json?.city ?? '') } : null
+      })
+      .catch(() => null),
+  ]
+  return (await Promise.all(tasks)).filter((item): item is ProviderResult => !!item)
+}
+
+const distance = (a: SunPoint, b: SunPoint) =>
+  Math.sqrt((a.lat - b.lat) ** 2 + (a.lon - b.lon) ** 2)
+
+/** Two answers within 2° agree -> average them; else the most central answer. */
+const vote = (results: ProviderResult[]): ProviderResult => {
+  if (results.length === 1) return results[0]
+  for (let i = 0; i < results.length; i++) {
+    for (let j = i + 1; j < results.length; j++) {
+      const a = results[i]
+      const b = results[j]
+      if (Math.abs(a.lat - b.lat) <= 2 && Math.abs(a.lon - b.lon) <= 2) {
+        return {
+          lat: (a.lat + b.lat) / 2,
+          lon: (a.lon + b.lon) / 2,
+          place: a.place || b.place,
+        }
+      }
+    }
+  }
+  let best = results[0]
+  let bestSum = Infinity
+  for (const candidate of results) {
+    const sum = results
+      .filter((other) => other !== candidate)
+      .reduce((acc, other) => acc + distance(candidate, other), 0)
+    if (sum < bestSum) {
+      bestSum = sum
+      best = candidate
+    }
+  }
+  return best
+}
+
+const refreshInterval = (now: number): number => {
+  if (!cached) return 0
+  const next = nextSwitch(new Date(now), cached)
+  if (next && next.time.valueOf() - now <= NEAR_WINDOW_MS) return NEAR_REFRESH_MS
+  return NORMAL_REFRESH_MS
+}
+
+const fromCache = (): SunLocation =>
+  cached
+    ? { lat: cached.lat, lon: cached.lon, place: cached.place, source: 'cache' }
+    : { ...DEFAULT_LOCATION, source: 'default' }
+
+const runRound = async (force: boolean): Promise<SunLocation> => {
+  await loadState()
+  const now = Date.now()
+  if (!force && cached && now - cached.ts < refreshInterval(now)) return fromCache()
+  if (!force && budget.failUntil > now) return fromCache()
+  const today = dayKey(now)
+  if (budget.day !== today) budget = { day: today, rounds: 0, failUntil: budget.failUntil }
+  if (!force && budget.rounds >= MAX_ROUNDS_PER_DAY) return fromCache()
+
+  budget.rounds += 1
+  const controller = new AbortController()
+  // RN pauses plain JS timers while no Activity is resumed; the car case runs
+  // in the background, so the round timeout must use the native timer.
+  const timer = BackgroundTimer.setTimeout(() => controller.abort(), ROUND_TIMEOUT_MS)
+  let results: ProviderResult[] = []
+  try {
+    results = await queryProviders(controller.signal)
+  } finally {
+    BackgroundTimer.clearTimeout(timer)
+  }
+  if (results.length) {
+    const winner = vote(results)
+    cached = { ...winner, ts: Date.now() }
+    saveState()
+    return { ...winner, source: 'live' }
+  }
+  budget.failUntil = Date.now() + FAIL_BACKOFF_MS
+  saveState()
+  return fromCache()
+}
+
+/** Self-throttling entry point; only ever called while connected + sun-follow on. */
+export const ensureSunLocation = async (force = false): Promise<SunLocation> => {
+  if (inFlight) return await inFlight
+  inFlight = runRound(force).catch(() => fromCache())
+  try {
+    return await inFlight
+  } finally {
+    inFlight = null
+  }
+}
\ No newline at end of file
diff --git a/src/utils/sunState.ts b/src/utils/sunState.ts
new file mode 100644
index 0000000..a488bba
--- /dev/null
+++ b/src/utils/sunState.ts
@@ -0,0 +1,57 @@
+/**
+ * Dependency-free leaf state for the CarWith theme-follow feature (Kuwo only).
+ * getTheme() reads it on every resolve; sunTheme.ts is the single writer.
+ * Keeping it a leaf avoids a cycle between theme resolution and the polling /
+ * location logic.
+ */
+
+export interface SunStatus {
+  /** City name from IP geolocation (or the default location). */
+  place: string
+  /** "7:12" style local time of the next sunrise/sunset; '' in polar regions. */
+  time: string
+  /** 'sunrise' | 'sunset' | 'polar'; '' before the first fix. */
+  event: '' | 'sunrise' | 'sunset' | 'polar'
+  /** How the current location was obtained. */
+  source: '' | 'live' | 'cache' | 'default'
+}
+
+export const sunState = {
+  /** True only while CarWith is connected AND at least one follow switch is on. */
+  enabled: false,
+  /** True when the connected car should currently use the dark theme. */
+  night: false,
+}
+
+export const sunStatus: SunStatus = {
+  place: '',
+  time: '',
+  event: '',
+  source: '',
+}
+
+type StatusListener = () => void
+const listeners = new Set<StatusListener>()
+
+export const onSunStatusChange = (listener: StatusListener) => {
+  listeners.add(listener)
+  return () => {
+    listeners.delete(listener)
+  }
+}
+
+export const updateSunStatus = (next: SunStatus) => {
+  if (
+    sunStatus.place === next.place &&
+    sunStatus.time === next.time &&
+    sunStatus.event === next.event &&
+    sunStatus.source === next.source
+  ) {
+    return
+  }
+  sunStatus.place = next.place
+  sunStatus.time = next.time
+  sunStatus.event = next.event
+  sunStatus.source = next.source
+  for (const listener of listeners) listener()
+}
\ No newline at end of file
diff --git a/src/utils/sunrise.ts b/src/utils/sunrise.ts
new file mode 100644
index 0000000..960fb33
--- /dev/null
+++ b/src/utils/sunrise.ts
@@ -0,0 +1,97 @@
+/**
+ * Sunrise/sunset from the standard solar-position equations (NOAA / suncalc).
+ * Pure astronomy: no network timetable. Polar regions where the sun does not
+ * rise/set on a given day are reported as `polar` and treated as daylight so a
+ * midnight-sun location is never misjudged as night.
+ */
+
+const rad = Math.PI / 180
+const dayMs = 86_400_000
+const J1970 = 2_440_588
+const J2000 = 2_451_545
+const e = rad * 23.4397 // obliquity of the Earth
+
+// Official sunrise/sunset zenith: 90°50' (refraction + solar disc radius).
+const h0 = -0.833 * rad
+
+const toDays = (date: Date) => date.valueOf() / dayMs - 0.5 + J1970 - J2000
+const fromJulian = (j: number) => new Date((j + 0.5 - J1970) * dayMs)
+
+const solarMeanAnomaly = (d: number) => rad * (357.5291 + 0.98560028 * d)
+const eclipticLongitude = (M: number) =>
+  M + rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M)) + rad * 102.9372 + Math.PI
+const declination = (L: number) => Math.asin(Math.sin(e) * Math.sin(L))
+const julianCycle = (d: number, lw: number) => Math.round(d - 0.0009 - lw / (2 * Math.PI))
+const approxTransit = (Ht: number, lw: number, n: number) => 0.0009 + (Ht + lw) / (2 * Math.PI) + n
+const solarTransitJ = (ds: number, M: number, L: number) =>
+  J2000 + ds + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L)
+const hourAngle = (h: number, phi: number, dec: number) =>
+  Math.acos((Math.sin(h) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec)))
+
+export interface SunPoint {
+  lat: number
+  lon: number
+}
+
+export interface SunTimes {
+  sunrise: Date | null
+  sunset: Date | null
+  /** True when the sun neither rises nor sets on this day at this location. */
+  polar: boolean
+}
+
+/** Sunrise/sunset for the local calendar day of `date` at the given point. */
+export const getSunTimes = (date: Date, point: SunPoint): SunTimes => {
+  const lw = rad * -point.lon
+  const phi = rad * point.lat
+  // Anchor on local noon so the cycle matches the user's calendar day.
+  const noon = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12)
+  const d = toDays(noon)
+  const n = julianCycle(d, lw)
+  const ds = approxTransit(0, lw, n)
+  const M = solarMeanAnomaly(ds)
+  const L = eclipticLongitude(M)
+  const dec = declination(L)
+  const Jnoon = solarTransitJ(ds, M, L)
+  const cosH =
+    (Math.sin(h0) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec))
+  if (cosH < -1 || cosH > 1 || !Number.isFinite(cosH)) {
+    return { sunrise: null, sunset: null, polar: true }
+  }
+  const w = hourAngle(h0, phi, dec)
+  const a = approxTransit(w, lw, n)
+  const Jset = solarTransitJ(a, M, L)
+  const Jrise = Jnoon - (Jset - Jnoon)
+  return { sunrise: fromJulian(Jrise), sunset: fromJulian(Jset), polar: false }
+}
+
+/** Polar regions are treated as daylight (never misjudged as night). */
+export const isNightNow = (date: Date, point: SunPoint): boolean => {
+  const times = getSunTimes(date, point)
+  if (times.polar || !times.sunrise || !times.sunset) return false
+  return date < times.sunrise || date > times.sunset
+}
+
+export interface NextSwitch {
+  time: Date
+  event: 'sunrise' | 'sunset'
+}
+
+/** The next upcoming sunrise/sunset (looks one day ahead across midnight). */
+export const nextSwitch = (date: Date, point: SunPoint): NextSwitch | null => {
+  const candidates: NextSwitch[] = []
+  for (const offset of [0, 1]) {
+    const day = new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset, 12)
+    const times = getSunTimes(day, point)
+    if (times.polar) continue
+    if (times.sunrise && times.sunrise > date) {
+      candidates.push({ time: times.sunrise, event: 'sunrise' })
+    }
+    if (times.sunset && times.sunset > date) {
+      candidates.push({ time: times.sunset, event: 'sunset' })
+    }
+  }
+  if (!candidates.length) return null
+  candidates.sort((a, b) => a.time.valueOf() - b.time.valueOf())
+  return candidates[0]
+}
\ No newline at end of file
diff --git a/src/utils/tools.ts b/src/utils/tools.ts
index e2e31f3..3a8c632 100644
--- a/src/utils/tools.ts
+++ b/src/utils/tools.ts
@@ -293,7 +293,21 @@ export const clipboardWriteText = (str: string) => {
   Clipboard.setString(str)
 }
 
+/**
+ * True while JS runs without an Activity (CarWith headless boot). Alerts cannot
+ * be shown or answered there, so anything that resolves only through a dialog
+ * button must be skipped instead of blocking the caller.
+ */
+export const isHeadlessRuntime = (): boolean => {
+  try {
+    return (global as any)?.lx?.carwithHeadless === true
+  } catch {
+    return false
+  }
+}
+
 export const checkNotificationPermission = async () => {
+  if (isHeadlessRuntime()) return
   const isHide = await getData(storageDataPrefix.notificationTipEnable)
   if (isHide != null) return
   const enabled = await isNotificationsEnabled()
@@ -335,6 +349,7 @@ export const checkNotificationPermission = async () => {
 }
 
 export const checkIgnoringBatteryOptimization = async () => {
+  if (isHeadlessRuntime()) return
   const isHide = await getData(storageDataPrefix.ignoringBatteryOptimizationTipEnable)
   if (isHide != null) return
   const enabled = await isIgnoringBatteryOptimization()
diff --git a/src/utils/windowSizeTools.ts b/src/utils/windowSizeTools.ts
index 96f0d78..4f3727a 100644
--- a/src/utils/windowSizeTools.ts
+++ b/src/utils/windowSizeTools.ts
@@ -1,5 +1,11 @@
 import { Dimensions, StatusBar } from 'react-native'
 import { getWindowSize as getWindowSizeRaw } from './nativeModules/utils'
+import {
+  type ActiveWindowInfo,
+  getActiveWindowInfo,
+  isCarWithKuwo,
+  onCarWithEvent,
+} from './nativeModules/carWith'
 
 import commonAction from '@/store/common/action'
 
@@ -7,6 +13,29 @@ export const HORIZONTAL_RATIO = 1.2
 
 const SIZE_TOLERANCE = 8
 
+/*
+  CarWith projects the Activity onto a virtual display, but RN's Dimensions
+  always report the phone (default) display. While the Activity window lives on
+  a non-default display, native reports its real geometry (ActiveWindowChanged /
+  getActiveWindowInfo) and that size owns windowSizeTools; phone Dimensions
+  updates are ignored until the window returns to the phone screen.
+*/
+let externalWindowActive = false
+export const hasExternalWindow = () => externalWindowActive
+
+const applyActiveWindow = (info: ActiveWindowInfo | null) => {
+  if (info && info.displayId !== 0 && info.width > 0 && info.height > 0 && info.scale > 0) {
+    externalWindowActive = true
+    windowSizeTools.setWindowSize(info.width / info.scale, info.height / info.scale)
+  } else if (externalWindowActive) {
+    externalWindowActive = false
+    const screen = Dimensions.get('screen')
+    if (screen.width && screen.height) {
+      windowSizeTools.setWindowSize(screen.width, screen.height)
+    }
+  }
+}
+
 export type SizeHandler = (size: { width: number; height: number }) => void
 export const getWindowSize = async () => {
   return getWindowSizeRaw().then((size) => {
@@ -35,6 +64,7 @@ export const windowSizeTools = {
   },
   async init() {
     Dimensions.addEventListener('change', ({ screen }) => {
+      if (externalWindowActive) return
       if (!screen.width || !screen.height) return
       if (!this.size.width || !this.size.height) return
       const wasHorizontal = this.size.width / this.size.height > HORIZONTAL_RATIO
@@ -60,6 +90,14 @@ export const windowSizeTools = {
         height: Math.round(window.height) + (StatusBar.currentHeight ?? 0),
       }
     }
+    // Kuwo projection flavour only; the QQ flavour keeps the 06c behaviour.
+    if (isCarWithKuwo()) {
+      onCarWithEvent('ActiveWindowChanged', applyActiveWindow)
+      // The car display may vanish with the Activity still parked on it; the
+      // disconnect event restores the phone size even without a layout pass.
+      onCarWithEvent('CarWithDisconnected', () => applyActiveWindow(null))
+      void getActiveWindowInfo().then(applyActiveWindow)
+    }
     return size
   },
   setWindowSize(width: number, height: number) {
```
<!-- END REPO-PATCH -->

---

## 附录 B：RNTP fork 完整补丁（rntp.patch）

- 上游：`https://github.com/lyswhut/react-native-track-player.git`
- 提交：`d4a062f76ba3d0c408e0f0827b721cc4bf46dffd`
- 内容：`android/src/main`、`android/build.gradle`、`android/proguard-rules.txt`、`lib`
- 大小：114504 字节
- SHA-256：`afc7b04eb61b5dc3dda440b4a2902e57828e96159fce7bd61ec4e0ddd0995157`
- 用法：克隆上游并检出上述提交，在 RNTP 根目录执行 `git apply rntp.patch`

<!-- BEGIN RNTP-PATCH -->
```diff
diff --git a/android/build.gradle b/android/build.gradle
index 45007c0..d502fc2 100644
--- a/android/build.gradle
+++ b/android/build.gradle
@@ -66,6 +66,8 @@ dependencies {
     // ExoPlayer Core
     implementation "androidx.media3:media3-exoplayer:1.8.0"
 
+    implementation 'org.jellyfin.media3:media3-ffmpeg-decoder:1.8.0+1'
+
     // ExoPlayer DASH
     if (dash) {
         implementation "androidx.media3:media3-exoplayer-dash:${media3Version}"
diff --git a/android/src/main/AndroidManifest.xml b/android/src/main/AndroidManifest.xml
index ad8c9ab..6c12039 100644
--- a/android/src/main/AndroidManifest.xml
+++ b/android/src/main/AndroidManifest.xml
@@ -8,7 +8,7 @@
     <application>
 
         <!-- The main service, handles playback, playlists and media buttons -->
-        <service android:name=".service.MusicService" android:enabled="true" android:exported="true">
+        <service android:name=".service.MusicService" android:enabled="true" android:exported="true" android:foregroundServiceType="mediaPlayback">
             <intent-filter>
                 <action android:name="android.intent.action.MEDIA_BUTTON" />
             </intent-filter>
diff --git a/android/src/main/java/com/guichaguri/trackplayer/TrackPlayer.java b/android/src/main/java/com/guichaguri/trackplayer/TrackPlayer.java
index ea26bd4..881d7e7 100644
--- a/android/src/main/java/com/guichaguri/trackplayer/TrackPlayer.java
+++ b/android/src/main/java/com/guichaguri/trackplayer/TrackPlayer.java
@@ -5,6 +5,8 @@ import com.facebook.react.bridge.NativeModule;
 import com.facebook.react.bridge.ReactApplicationContext;
 import com.facebook.react.uimanager.ViewManager;
 import com.guichaguri.trackplayer.module.MusicModule;
+import com.guichaguri.trackplayer.module.EqualizerModule;
+import java.util.Arrays;
 import java.util.Collections;
 import java.util.List;
 
@@ -17,7 +19,10 @@ public class TrackPlayer implements ReactPackage {
 
     @Override
     public List<NativeModule> createNativeModules(ReactApplicationContext reactContext) {
-        return Collections.singletonList(new MusicModule(reactContext));
+        return Arrays.asList(
+                new MusicModule(reactContext),
+                new EqualizerModule(reactContext)
+        );
     }
 
     @Override
diff --git a/android/src/main/java/com/guichaguri/trackplayer/module/EqualizerModule.java b/android/src/main/java/com/guichaguri/trackplayer/module/EqualizerModule.java
new file mode 100644
index 0000000..a8fe906
--- /dev/null
+++ b/android/src/main/java/com/guichaguri/trackplayer/module/EqualizerModule.java
@@ -0,0 +1,400 @@
+package com.guichaguri.trackplayer.module;
+
+import android.media.AudioFormat;
+import android.media.AudioManager;
+import android.media.AudioTrack;
+import android.media.audiofx.Equalizer;
+import android.os.Handler;
+import android.os.Looper;
+import android.util.Log;
+import com.facebook.react.bridge.Arguments;
+import com.facebook.react.bridge.Promise;
+import com.facebook.react.bridge.ReactApplicationContext;
+import com.facebook.react.bridge.ReactContextBaseJavaModule;
+import com.facebook.react.bridge.ReactMethod;
+import com.facebook.react.bridge.WritableArray;
+import com.facebook.react.bridge.WritableMap;
+
+import javax.annotation.Nonnull;
+
+public class EqualizerModule extends ReactContextBaseJavaModule {
+
+    private static final String TAG = "EqualizerModule";
+
+    private int sessionId = 0;
+
+    private AudioTrack keepAliveTrack;
+    private int keepAliveSession = 0;
+
+    private boolean playerSessionUnavailable = false;
+
+    private int boundSession = -1;
+
+    private Equalizer equalizer;
+    private boolean enabled = false;
+
+    private int[] lastBandLevels = null;
+    private static final int BAND_LEVEL_UNSET = Integer.MIN_VALUE;
+
+    private final Handler retryHandler = new Handler(Looper.getMainLooper());
+    private Runnable retryRunnable = null;
+    private static final long RETRY_DELAY_MS = 400L;
+    private static final int MAX_RETRIES = 20;
+    private int retryCount = 0;
+
+    public EqualizerModule(ReactApplicationContext reactContext) {
+        super(reactContext);
+        Log.d(TAG, "EqualizerModule constructed");
+        ensureKeepAlive();
+    }
+
+    @Nonnull
+    @Override
+    public String getName() {
+        return "EqualizerModule";
+    }
+
+    private void ensureKeepAlive() {
+        if (keepAliveTrack != null) return;
+        try {
+            int minBuf = AudioTrack.getMinBufferSize(
+                44100, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT);
+            int bufSize = Math.max(minBuf, 4096);
+            AudioTrack track = new AudioTrack(
+                AudioManager.STREAM_MUSIC,
+                44100,
+                AudioFormat.CHANNEL_OUT_MONO,
+                AudioFormat.ENCODING_PCM_16BIT,
+                bufSize,
+                AudioTrack.MODE_STREAM
+            );
+            track.play();
+            keepAliveTrack = track;
+            keepAliveSession = track.getAudioSessionId();
+            Log.d(TAG, "ensureKeepAlive: 保活轨道会话 id=" + keepAliveSession);
+        } catch (Throwable t) {
+            Log.e(TAG, "ensureKeepAlive 失败（保活轨道无法创建）", t);
+        }
+    }
+
+    @ReactMethod
+    public void setSessionId(int sid) {
+        Log.d(TAG, "setSessionId: " + sessionId + " -> " + sid);
+        if (sid == sessionId && sid > 0 && equalizer != null && boundSession == sid) {
+            Log.d(TAG, "setSessionId: already bound to " + sid + ", skip rebind");
+            return;
+        }
+        sessionId = sid;
+        playerSessionUnavailable = false;
+        cancelRetry();
+        retryCount = 0;
+        if (equalizer != null) {
+            try {
+                equalizer.release();
+            } catch (Exception ignored) {
+            }
+            equalizer = null;
+            boundSession = -1;
+        }
+    }
+
+    private Equalizer getOrCreate() {
+        int targetSession;
+        if (sessionId > 0 && !playerSessionUnavailable) {
+            targetSession = sessionId;
+        } else {
+            ensureKeepAlive();
+            targetSession = keepAliveSession;
+        }
+        if (targetSession <= 0) {
+            IllegalStateException ex = new IllegalStateException(
+                "无法创建均衡器：无有效音频会话且保活轨道创建失败");
+            Log.e(TAG, "getOrCreate: " + ex.getMessage());
+            throw ex;
+        }
+        if (equalizer == null || boundSession != targetSession) {
+            if (equalizer != null) {
+                try {
+                    equalizer.release();
+                } catch (Exception ignored) {
+                }
+            }
+            try {
+                Log.d(TAG, "getOrCreate: 创建 Equalizer(priority=0, session=" + targetSession + ")");
+                equalizer = new Equalizer(0, targetSession);
+                Log.d(TAG, "getOrCreate: 创建成功. numberOfBands=" + equalizer.getNumberOfBands() + " enabled=" + enabled);
+                equalizer.setEnabled(enabled);
+                replayBandLevels(equalizer);
+                short[] range = equalizer.getBandLevelRange();
+                Log.d(TAG, "getOrCreate: bandLevelRange=[" + range[0] + "," + range[1] + "]");
+                boundSession = targetSession;
+                playerSessionUnavailable = false;
+                Log.i(TAG, "[EQ-校验] 结论=【实例已创建】 目标会话=" + targetSession
+                    + " 播放器会话=" + sessionId
+                    + " 与播放流" + (targetSession == sessionId && sessionId > 0 ? "一致(作用于音乐)" : (sessionId <= 0 ? "无播放流(占位会话,无实际效果)" : "不一致(占位会话,无实际效果)")));
+            } catch (Throwable t) {
+                if (targetSession == sessionId && sessionId > 0 && keepAliveSession > 0) {
+                    Log.w(TAG, "getOrCreate: 会话 " + sessionId + " 暂不可挂 EQ（无活跃音频轨道），回退保活轨道", t);
+                    playerSessionUnavailable = true;
+                    scheduleRetry();
+                    try {
+                        equalizer = new Equalizer(0, keepAliveSession);
+                        equalizer.setEnabled(enabled);
+                        equalizer.getBandLevelRange();
+                        boundSession = keepAliveSession;
+                        Log.d(TAG, "getOrCreate: 已回退到保活轨道会话 " + keepAliveSession);
+                        Log.w(TAG, "[EQ-校验] 结论=【无效-未绑定播放流】 播放器会话=" + sessionId
+                            + " 实际挂载会话=" + keepAliveSession
+                            + " EQ 挂在保活占位轨道，滑块可调但无实际音频效果（等待自动重试挂回播放器会话）");
+                        return equalizer;
+                    } catch (Throwable t2) {
+                        Log.e(TAG, "getOrCreate: 保活轨道回退也失败", t2);
+                        equalizer = null;
+                        boundSession = -1;
+                        playerSessionUnavailable = false;
+                        throw t2;
+                    }
+                }
+                Log.e(TAG, "getOrCreate: 创建/初始化 Equalizer 失败！session=" + targetSession, t);
+                Log.e(TAG, "[EQ-校验] 结论=【无效-音效实例创建失败】 目标会话=" + targetSession
+                    + " 播放器会话=" + sessionId + " 异常=" + t);
+                equalizer = null;
+                boundSession = -1;
+                throw t;
+            }
+        }
+        return equalizer;
+    }
+
+    @ReactMethod
+    public void getNumberOfBands(Promise promise) {
+        try {
+            Equalizer eq = getOrCreate();
+            int n = (int) eq.getNumberOfBands();
+            Log.d(TAG, "getNumberOfBands -> " + n);
+            promise.resolve(n);
+        } catch (Exception e) {
+            Log.e(TAG, "getNumberOfBands 失败", e);
+            promise.reject("EQ_ERROR", e.getMessage(), e);
+        }
+    }
+
+    @ReactMethod
+    public void getBandLevelRange(Promise promise) {
+        try {
+            Equalizer eq = getOrCreate();
+            short[] range = eq.getBandLevelRange();
+            WritableArray arr = Arguments.createArray();
+            arr.pushInt(range[0]);
+            arr.pushInt(range[1]);
+            Log.d(TAG, "getBandLevelRange -> [" + range[0] + "," + range[1] + "]");
+            promise.resolve(arr);
+        } catch (Exception e) {
+            Log.e(TAG, "getBandLevelRange 失败", e);
+            promise.reject("EQ_ERROR", e.getMessage(), e);
+        }
+    }
+
+    @ReactMethod
+    public void getCenterFreq(int band, Promise promise) {
+        try {
+            Equalizer eq = getOrCreate();
+            int f = eq.getCenterFreq((short) band);
+            Log.d(TAG, "getCenterFreq(" + band + ") -> " + f);
+            promise.resolve(f);
+        } catch (Exception e) {
+            Log.e(TAG, "getCenterFreq 失败", e);
+            promise.reject("EQ_ERROR", e.getMessage(), e);
+        }
+    }
+
+    @ReactMethod
+    public void getBandLevel(int band, Promise promise) {
+        try {
+            Equalizer eq = getOrCreate();
+            int lvl = (int) eq.getBandLevel((short) band);
+            Log.d(TAG, "getBandLevel(" + band + ") -> " + lvl);
+            promise.resolve(lvl);
+        } catch (Exception e) {
+            Log.e(TAG, "getBandLevel 失败", e);
+            promise.reject("EQ_ERROR", e.getMessage(), e);
+        }
+    }
+
+    @ReactMethod
+    public void setBandLevel(int band, int level) {
+        try {
+            Equalizer eq = getOrCreate();
+            eq.setBandLevel((short) band, (short) level);
+            rememberBandLevel(band, level, eq.getNumberOfBands());
+        } catch (Exception ignored) {
+        }
+    }
+
+    private void rememberBandLevel(int band, int level, int bands) {
+        if (band < 0 || band >= bands) return;
+        if (lastBandLevels == null || lastBandLevels.length != bands) {
+            lastBandLevels = new int[bands];
+            java.util.Arrays.fill(lastBandLevels, BAND_LEVEL_UNSET);
+        }
+        lastBandLevels[band] = level;
+    }
+
+    private void replayBandLevels(Equalizer eq) {
+        int[] levels = lastBandLevels;
+        if (eq == null || levels == null) return;
+        int bands = Math.min(levels.length, eq.getNumberOfBands());
+        for (int i = 0; i < bands; i++) {
+            if (levels[i] == BAND_LEVEL_UNSET) continue;
+            try {
+                eq.setBandLevel((short) i, (short) levels[i]);
+            } catch (Exception ignored) {
+            }
+        }
+    }
+
+    @ReactMethod
+    public void getNumberOfPresets(Promise promise) {
+        try {
+            Equalizer eq = getOrCreate();
+            int n = (int) eq.getNumberOfPresets();
+            Log.d(TAG, "getNumberOfPresets -> " + n);
+            promise.resolve(n);
+        } catch (Exception e) {
+            Log.e(TAG, "getNumberOfPresets 失败", e);
+            promise.reject("EQ_ERROR", e.getMessage(), e);
+        }
+    }
+
+    @ReactMethod
+    public void getPresetName(int preset, Promise promise) {
+        try {
+            Equalizer eq = getOrCreate();
+            String name = eq.getPresetName((short) preset);
+            Log.d(TAG, "getPresetName(" + preset + ") -> " + name);
+            promise.resolve(name);
+        } catch (Exception e) {
+            Log.e(TAG, "getPresetName 失败", e);
+            promise.reject("EQ_ERROR", e.getMessage(), e);
+        }
+    }
+
+    @ReactMethod
+    public void usePreset(int preset) {
+        try {
+            Equalizer eq = getOrCreate();
+            boolean userEnabled = this.enabled;
+            try {
+                eq.setEnabled(true);
+                eq.usePreset((short) preset);
+            } finally {
+                eq.setEnabled(userEnabled);
+            }
+        } catch (Exception ignored) {
+        }
+    }
+
+    @ReactMethod
+    public void getPresetLevels(int preset, Promise promise) {
+        boolean applied = false;
+        try {
+            Equalizer eq = getOrCreate();
+            boolean userEnabled = this.enabled;
+            try {
+                eq.setEnabled(true);
+                try {
+                    eq.usePreset((short) preset);
+                    applied = true;
+                } catch (Exception ue) {
+                    Log.w(TAG, "getPresetLevels usePreset 失败（保活会话受限），JS 将回退内置标准曲线", ue);
+                }
+                int n = (int) eq.getNumberOfBands();
+                WritableArray arr = Arguments.createArray();
+                for (int i = 0; i < n; i++) {
+                    arr.pushInt((int) eq.getBandLevel((short) i));
+                }
+                WritableMap map = Arguments.createMap();
+                map.putBoolean("applied", applied);
+                map.putArray("levels", arr);
+                Log.d(TAG, "getPresetLevels(" + preset + ") applied=" + applied + " -> " + arr);
+                promise.resolve(map);
+            } finally {
+                try {
+                    eq.setEnabled(userEnabled);
+                } catch (Exception ignored) {
+                }
+            }
+        } catch (Exception e) {
+            Log.e(TAG, "getPresetLevels 失败", e);
+            promise.reject("EQ_ERROR", e.getMessage(), e);
+        }
+    }
+
+    @ReactMethod
+    public void setEnabled(boolean enabled) {
+        this.enabled = enabled;
+        try {
+            Equalizer eq = getOrCreate();
+            eq.setEnabled(enabled);
+        } catch (Exception ignored) {
+        }
+    }
+
+    @ReactMethod
+    public void release() {
+        cancelRetry();
+        if (equalizer != null) {
+            try {
+                equalizer.release();
+            } catch (Exception ignored) {
+            }
+            equalizer = null;
+        }
+        boundSession = -1;
+        if (keepAliveTrack != null) {
+            try {
+                keepAliveTrack.release();
+            } catch (Exception ignored) {
+            }
+            keepAliveTrack = null;
+            keepAliveSession = 0;
+        }
+    }
+
+    private void scheduleRetry() {
+        if (sessionId <= 0) return;
+        if (retryCount >= MAX_RETRIES) {
+            Log.d(TAG, "scheduleRetry: 已达最大重试次数(" + MAX_RETRIES + ")，停止自动重挂播放器会话（保持保活）");
+            return;
+        }
+        if (retryRunnable != null) retryHandler.removeCallbacks(retryRunnable);
+        retryRunnable = new Runnable() {
+            @Override
+            public void run() {
+                retryRunnable = null;
+                getReactApplicationContext().runOnNativeModulesQueueThread(new Runnable() {
+                    @Override
+                    public void run() {
+                        if (sessionId <= 0) return;
+                        retryCount++;
+                        Log.d(TAG, "retryPlayerSession: 第 " + retryCount + " 次尝试挂接播放器会话 " + sessionId);
+                        playerSessionUnavailable = false;
+                        try {
+                            getOrCreate();
+                        } catch (Throwable t) {
+                            Log.e(TAG, "retryPlayerSession 失败", t);
+                        }
+                    }
+                });
+            }
+        };
+        retryHandler.postDelayed(retryRunnable, RETRY_DELAY_MS);
+    }
+
+    private void cancelRetry() {
+        if (retryRunnable != null) {
+            retryHandler.removeCallbacks(retryRunnable);
+            retryRunnable = null;
+        }
+    }
+}
diff --git a/android/src/main/java/com/guichaguri/trackplayer/module/MusicEvents.java b/android/src/main/java/com/guichaguri/trackplayer/module/MusicEvents.java
index 95db8b0..e88f2d1 100644
--- a/android/src/main/java/com/guichaguri/trackplayer/module/MusicEvents.java
+++ b/android/src/main/java/com/guichaguri/trackplayer/module/MusicEvents.java
@@ -28,6 +28,7 @@ public class MusicEvents extends BroadcastReceiver {
     public static final String BUTTON_JUMP_FORWARD = "remote-jump-forward";
     public static final String BUTTON_JUMP_BACKWARD = "remote-jump-backward";
     public static final String BUTTON_DUCK = "remote-duck";
+    public static final String BUTTON_CUSTOM_ACTION = "remote-custom-action";
 
     // Playback Events
     public static final String PLAYBACK_STATE = "playback-state";
diff --git a/android/src/main/java/com/guichaguri/trackplayer/module/MusicModule.java b/android/src/main/java/com/guichaguri/trackplayer/module/MusicModule.java
index dba2794..8bb73f3 100644
--- a/android/src/main/java/com/guichaguri/trackplayer/module/MusicModule.java
+++ b/android/src/main/java/com/guichaguri/trackplayer/module/MusicModule.java
@@ -1,11 +1,16 @@
 package com.guichaguri.trackplayer.module;
 
+import android.app.ActivityManager;
 import android.content.ComponentName;
+import android.content.Context;
 import android.content.Intent;
 import android.content.IntentFilter;
 import android.content.ServiceConnection;
+import android.os.Build;
 import android.os.Bundle;
+import android.os.Handler;
 import android.os.IBinder;
+import android.os.Looper;
 import android.support.v4.media.RatingCompat;
 import android.support.v4.media.session.PlaybackStateCompat;
 import android.util.Log;
@@ -26,6 +31,7 @@ import androidx.media3.common.util.UnstableApi;
 
 import com.guichaguri.trackplayer.service.MusicBinder;
 import com.guichaguri.trackplayer.service.MusicService;
+import com.guichaguri.trackplayer.service.PlaybackStatus;
 import com.guichaguri.trackplayer.service.Utils;
 import com.guichaguri.trackplayer.service.models.NowPlayingMetadata;
 import com.guichaguri.trackplayer.service.models.Track;
@@ -53,6 +59,18 @@ public class MusicModule extends ReactContextBaseJavaModule implements ServiceCo
     private Bundle options;
     ReactApplicationContext reactAppContext;
 
+    /*
+     * A connection is not guaranteed to complete: after the 3-minute idle exit
+     * the service can be gone and Android 12+ rejects a background
+     * startForegroundService. BIND_AUTO_CREATE creates it again, and this
+     * watchdog keeps retrying instead of leaving setupPlayer pending forever.
+     */
+    private static final long CONNECT_WATCHDOG_MS = 4_000L;
+    private static final int MAX_CONNECT_ATTEMPTS = 6;
+    private final Handler connectHandler = new Handler(Looper.getMainLooper());
+    private int connectAttempts = 0;
+    private int connectGeneration = 0;
+
     public MusicModule(ReactApplicationContext reactAppContext) {
         super(reactAppContext);
         this.reactAppContext = reactAppContext;
@@ -86,6 +104,9 @@ public class MusicModule extends ReactContextBaseJavaModule implements ServiceCo
 
     @Override
     public void onServiceConnected(ComponentName name, IBinder service) {
+        connectHandler.removeCallbacksAndMessages(null);
+        connectGeneration++;
+        connectAttempts = 0;
         binder = (MusicBinder)service;
         connecting = false;
 
@@ -102,33 +123,136 @@ public class MusicModule extends ReactContextBaseJavaModule implements ServiceCo
 
     @Override
     public void onServiceDisconnected(ComponentName name) {
+        connectHandler.removeCallbacksAndMessages(null);
+        connectGeneration++;
         binder = null;
         connecting = false;
+        connectAttempts = 0;
+        // The service died with work still queued (crash, reclaim): reconnect.
+        if (!initCallbacks.isEmpty()) {
+            bindServiceWithWatchdog();
+        }
     }
 
 
+    private static boolean isAppForeground(android.content.Context context) {
+        try {
+            ActivityManager am = (ActivityManager) context.getSystemService(android.content.Context.ACTIVITY_SERVICE);
+            if (am == null) return true;
+            java.util.List<ActivityManager.RunningAppProcessInfo> processes = am.getRunningAppProcesses();
+            if (processes == null) return true;
+            String pkg = context.getPackageName();
+            for (ActivityManager.RunningAppProcessInfo info : processes) {
+                if (!pkg.equals(info.processName)) continue;
+                return info.importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_VISIBLE;
+            }
+            return true;
+        } catch (Throwable t) {
+            return true;
+        }
+    }
+
     /**
      * Waits for a connection to the service and/or runs the {@link Runnable} in the player thread
      */
     private void waitForConnection(Runnable r) {
+        if(binder != null && PlaybackStatus.serviceAlive) {
+            try {
+                binder.post(r);
+                return;
+            } catch(Throwable t) {
+                /*
+                 * The service object can outlive its manager (onTaskRemoved
+                 * calls destroy() but the binding keeps it alive), and then
+                 * handler is null. Posting used to throw and the caller never
+                 * ran: every play after the idle exit silently died.
+                 */
+                Log.w("RNTP", "stale binder unusable, rebinding: " + t.getMessage());
+                binder = null;
+                connecting = false;
+                try {
+                    getReactApplicationContext().unbindService(this);
+                } catch(Throwable ignored) {
+                }
+            }
+        }
+        /*
+         * A Binder object can survive its service in-process. Posting to that
+         * dead binder leaves the promise pending forever, which is exactly how
+         * "tap play and nothing happens" looks after the idle exit. Drop the
+         * stale connection and bind a fresh service instead.
+         */
         if(binder != null) {
-            binder.post(r);
-            return;
-        } else {
-            initCallbacks.add(r);
+            binder = null;
+            connecting = false;
+            try {
+                getReactApplicationContext().unbindService(this);
+            } catch(Throwable ignored) {
+            }
         }
+        initCallbacks.add(r);
 
         if(connecting) return;
 
+        bindServiceWithWatchdog();
+    }
+
+    private void bindServiceWithWatchdog() {
         ReactApplicationContext context = getReactApplicationContext();
+        if(context == null) return;
+
+        connecting = true;
+        final int generation = ++connectGeneration;
 
         // Binds the service to get a MediaWrapper instance
         Intent intent = new Intent(context, MusicService.class);
-        context.startService(intent);
+        try {
+            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
+                if (isAppForeground(context)) context.startForegroundService(intent);
+            } else {
+                context.startService(intent);
+            }
+        } catch (Exception e) {
+            Log.w("RNTP", "start service not allowed, bind will create it: " + e.getMessage());
+        }
         intent.setAction(Utils.CONNECT_INTENT);
-        context.bindService(intent, this, 0);
+        boolean bound = false;
+        try {
+            /*
+             * BIND_AUTO_CREATE is required here. With plain flags = 0 a dead
+             * service is never recreated when the background start was
+             * rejected, onServiceConnected never fires and setupPlayer (or any
+             * later call) stays pending for the lifetime of the JS runtime.
+             */
+            bound = context.bindService(intent, this, Context.BIND_AUTO_CREATE);
+        } catch(Throwable t) {
+            Log.w("RNTP", "bindService failed: " + t.getMessage());
+        }
+        if(!bound) {
+            Log.w("RNTP", "bindService returned false, watchdog will retry");
+        }
+        connectHandler.postDelayed(() -> onConnectWatchdog(generation), CONNECT_WATCHDOG_MS);
+    }
 
-        connecting = true;
+    private void onConnectWatchdog(int generation) {
+        if(generation != connectGeneration || binder != null) return;
+        if(initCallbacks.isEmpty()) {
+            connecting = false;
+            return;
+        }
+        if(connectAttempts >= MAX_CONNECT_ATTEMPTS) {
+            Log.w("RNTP", "giving up service connection after " + connectAttempts + " retries");
+            connecting = false;
+            return;
+        }
+        connectAttempts++;
+        Log.w("RNTP", "service connection timeout, retry " + connectAttempts);
+        try {
+            getReactApplicationContext().unbindService(this);
+        } catch(Throwable ignored) {
+        }
+        connecting = false;
+        bindServiceWithWatchdog();
     }
 
     /* ****************************** API ****************************** */
@@ -184,6 +308,30 @@ public class MusicModule extends ReactContextBaseJavaModule implements ServiceCo
         waitForConnection(() -> binder.setupPlayer(options, promise));
     }
 
+    /**
+     * Health probe for the JS "player is initialized" cache. The React runtime
+     * can outlive the native MusicService; after an idle stop/rebind the old
+     * flag would skip setupPlayer and every later play call would land on an
+     * unconfigured service. JS uses this to decide whether to initialize again.
+     */
+    @ReactMethod
+    public void isPlayerReady(final Promise promise) {
+        MusicBinder current = binder;
+        if (current == null || !PlaybackStatus.serviceAlive) {
+            Log.i(Utils.LOG, "isPlayerReady=false serviceAlive=" + PlaybackStatus.serviceAlive
+                + " binder=" + (current != null));
+            promise.resolve(false);
+            return;
+        }
+        try {
+            boolean ready = current.isPlaybackReady();
+            if (!ready) Log.i(Utils.LOG, "isPlayerReady=false playback=null serviceAlive=true");
+            promise.resolve(ready);
+        } catch (Throwable ignored) {
+            promise.resolve(false);
+        }
+    }
+
     @ReactMethod
     public void destroy(final Promise callback) {
         waitForConnection(() -> {
@@ -318,6 +466,30 @@ public class MusicModule extends ReactContextBaseJavaModule implements ServiceCo
       });
     }
 
+    @ReactMethod
+    public void updateNowPlayingLyrics(@Nullable String line, @Nullable String whole, final Promise callback) {
+      waitForConnection(() -> {
+        binder.updateCarWithLyrics(line, whole);
+        callback.resolve(null);
+      });
+    }
+
+    @ReactMethod
+    public void updateCarWithPlayMode(int mode, final Promise callback) {
+      waitForConnection(() -> {
+        binder.updateCarWithPlayMode(mode);
+        callback.resolve(null);
+      });
+    }
+
+    @ReactMethod
+    public void updateCarWithCollectState(boolean favorite, final Promise callback) {
+      waitForConnection(() -> {
+        binder.updateCarWithCollectState(favorite);
+        callback.resolve(null);
+      });
+    }
+
     @ReactMethod
     public void removeUpcomingTracks(final Promise callback) {
         waitForConnection(() -> {
@@ -521,4 +693,20 @@ public class MusicModule extends ReactContextBaseJavaModule implements ServiceCo
             waitForConnection(() -> callback.resolve(binder.getPlayback().getState()));
         }
     }
+
+    @ReactMethod
+    public void getAudioSessionId(final Promise callback) {
+        if (binder == null) {
+            callback.resolve(0);
+        } else {
+            waitForConnection(() -> {
+                try {
+                    callback.resolve(binder.getPlayback().getAudioSessionId());
+                } catch (Exception e) {
+                    Log.e(Utils.LOG, "getAudioSessionId failed", e);
+                    callback.resolve(0);
+                }
+            });
+        }
+    }
 }
diff --git a/android/src/main/java/com/guichaguri/trackplayer/service/MusicBinder.java b/android/src/main/java/com/guichaguri/trackplayer/service/MusicBinder.java
index 9f0c19a..963008d 100644
--- a/android/src/main/java/com/guichaguri/trackplayer/service/MusicBinder.java
+++ b/android/src/main/java/com/guichaguri/trackplayer/service/MusicBinder.java
@@ -41,6 +41,18 @@ public class MusicBinder extends Binder {
         return playback;
     }
 
+    /**
+     * True when this service already owns a configured playback. After the
+     * service was destroyed (idle exit + process reclaim) and later rebound,
+     * the manager is new and playback is still null: JS must call setupPlayer
+     * again instead of assuming its cached "initialized" flag is still valid.
+     * A bound service whose task was removed keeps its Binder alive while
+     * MusicService.destroy() nulls the handler, so that counts as not ready.
+     */
+    public boolean isPlaybackReady() {
+        return service.handler != null && manager != null && manager.getPlayback() != null;
+    }
+
     public void setupPlayer(Bundle bundle, Promise promise) {
         manager.switchPlayback(manager.createLocalPlayback(bundle));
         promise.resolve(null);
@@ -72,6 +84,30 @@ public class MusicBinder extends Binder {
       session.setActive(true);
     }
 
+    public void updateCarWithLyrics(String line, String whole) {
+      MetadataManager metadata = manager.getMetadata();
+      metadata.updateCarWithLyrics(getPlayback(), line, whole);
+      MediaSessionCompat session = metadata.getSession();
+      if (session.isActive()) return;
+      session.setActive(true);
+    }
+
+    public void updateCarWithPlayMode(int mode) {
+      MetadataManager metadata = manager.getMetadata();
+      metadata.updateCarWithState(mode, null, getPlayback());
+      MediaSessionCompat session = metadata.getSession();
+      if (session.isActive()) return;
+      session.setActive(true);
+    }
+
+    public void updateCarWithCollectState(boolean favorite) {
+      MetadataManager metadata = manager.getMetadata();
+      metadata.updateCarWithState(null, favorite ? "1" : "0", getPlayback());
+      MediaSessionCompat session = metadata.getSession();
+      if (session.isActive()) return;
+      session.setActive(true);
+    }
+
     public int getRatingType() {
         return manager.getMetadata().getRatingType();
     }
diff --git a/android/src/main/java/com/guichaguri/trackplayer/service/MusicManager.java b/android/src/main/java/com/guichaguri/trackplayer/service/MusicManager.java
index 73f54b8..9a71ab9 100644
--- a/android/src/main/java/com/guichaguri/trackplayer/service/MusicManager.java
+++ b/android/src/main/java/com/guichaguri/trackplayer/service/MusicManager.java
@@ -22,12 +22,23 @@ import android.os.PowerManager.WakeLock;
 import android.util.Log;
 
 import androidx.media3.common.C;
+import androidx.media3.common.Format;
+import androidx.media3.common.MimeTypes;
 import androidx.media3.common.TrackSelectionParameters;
 import androidx.media3.common.util.UnstableApi;
 import androidx.media3.exoplayer.DefaultLoadControl;
 import androidx.media3.exoplayer.DefaultRenderersFactory;
 import androidx.media3.exoplayer.ExoPlayer;
 import androidx.media3.exoplayer.LoadControl;
+import androidx.media3.exoplayer.Renderer;
+import androidx.media3.exoplayer.audio.AudioRendererEventListener;
+import androidx.media3.exoplayer.audio.AudioSink;
+import androidx.media3.exoplayer.audio.MediaCodecAudioRenderer;
+import androidx.media3.exoplayer.mediacodec.MediaCodecInfo;
+import androidx.media3.exoplayer.mediacodec.MediaCodecSelector;
+import androidx.media3.decoder.ffmpeg.FfmpegAudioRenderer;
+
+import java.util.ArrayList;
 
 import com.guichaguri.trackplayer.module.MusicEvents;
 import com.guichaguri.trackplayer.service.metadata.MetadataManager;
@@ -65,6 +76,7 @@ public class MusicManager {
     private boolean stopWithApp = false;
     // private boolean alwaysPauseOnInterruption = false;
     private String playState = null;
+    private boolean shouldHandleAudioFocus = true;
 
     @SuppressLint("InvalidWakeLockTag")
     public MusicManager(MusicService service) {
@@ -123,6 +135,7 @@ public class MusicManager {
     public LocalPlayback createLocalPlayback(Bundle options) {
         boolean autoUpdateMetadata = options.getBoolean("autoUpdateMetadata", true);
         boolean shouldHandleAudioFocus = options.getBoolean("handleAudioFocus", true);
+        this.shouldHandleAudioFocus = shouldHandleAudioFocus;
         boolean shouldEnableAudioOffload = options.getBoolean("audioOffload", true);
         int minBuffer = (int)Utils.toMillis(options.getDouble("minBuffer", Utils.toSeconds(DEFAULT_MIN_BUFFER_MS)));
         int maxBuffer = (int)Utils.toMillis(options.getDouble("maxBuffer", Utils.toSeconds(DEFAULT_MAX_BUFFER_MS)));
@@ -136,13 +149,55 @@ public class MusicManager {
                 .setBackBuffer(backBuffer, false)
                 .build();
 
-        DefaultRenderersFactory renderersFactory = new DefaultRenderersFactory(service);
+        //
+        //   DecoderInputBuffer$InsufficientCapacityException: Buffer too small (32768 < 64310)
+        //
+        //
+        //
+        DefaultRenderersFactory renderersFactory = new DefaultRenderersFactory(service) {
+            @Override
+            protected void buildAudioRenderers(
+                    Context context,
+                    int extensionRendererMode,
+                    MediaCodecSelector mediaCodecSelector,
+                    boolean enableDecoderFallback,
+                    AudioSink audioSink,
+                    Handler eventHandler,
+                    AudioRendererEventListener eventListener,
+                    ArrayList<Renderer> out) {
+                out.add(0, new FfmpegAudioRenderer(eventHandler, eventListener, audioSink));
+                out.add(new MediaCodecAudioRenderer(context, mediaCodecSelector, enableDecoderFallback,
+                        eventHandler, eventListener, audioSink) {
+                    @Override
+                    protected int getCodecMaxInputSize(MediaCodecInfo codecInfo, Format format, Format[] streamFormats) {
+                        int size = super.getCodecMaxInputSize(codecInfo, format, streamFormats);
+                        if (format != null && MimeTypes.AUDIO_FLAC.equals(format.sampleMimeType)) {
+                            return Math.max(size, 64 * 1024);
+                        }
+                        return size;
+                    }
+                });
+                StringBuilder rendererOrder = new StringBuilder();
+                for (Renderer r : out) {
+                    rendererOrder.append(r.getName()).append(',');
+                }
+                Log.i("MusicManager", "audio renderer order: " + rendererOrder);
+            }
+        };
 
         ExoPlayer player = new ExoPlayer.Builder(service, renderersFactory)
                 .setLoadControl(control)
                 .setWakeMode(WAKE_MODE_NONE)
                 .build();
 
+        try {
+            android.media.AudioManager am =
+                (android.media.AudioManager) service.getSystemService(Context.AUDIO_SERVICE);
+            if (am != null) {
+                player.setAudioSessionId(am.generateAudioSessionId());
+            }
+        } catch (Throwable ignored) {
+        }
 
         TrackSelectionParameters trackSelectionParameters = player.getTrackSelectionParameters().buildUpon()
             .setAudioOffloadPreferences(new TrackSelectionParameters.AudioOffloadPreferences.Builder()
@@ -178,6 +233,7 @@ public class MusicManager {
     public void onPlay() {
         Log.d(Utils.LOG, "onPlay");
         if(playback == null) return;
+        PlaybackStatus.playing = true;
 
         Track track = playback.getCurrentTrack();
         if(track == null) return;
@@ -203,6 +259,7 @@ public class MusicManager {
 
     public void onPause() {
         Log.d(Utils.LOG, "onPause");
+        PlaybackStatus.playing = false;
 
         // Unregisters the noisy receiver
         if(receivingNoisyEvents) {
@@ -220,6 +277,7 @@ public class MusicManager {
 
     public void onStop() {
         Log.d(Utils.LOG, "onStop");
+        PlaybackStatus.playing = false;
 
         // Unregisters the noisy receiver
         if(receivingNoisyEvents) {
@@ -239,6 +297,7 @@ public class MusicManager {
 
     public void onStateChange(int state) {
         Log.d(Utils.LOG, "onStateChange");
+        PlaybackStatus.playing = Utils.isPlaying(state);
 
         Bundle bundle = new Bundle();
         bundle.putInt("state", state);
@@ -310,11 +369,11 @@ public class MusicManager {
     }
 
     public void onAudioFocusChange(boolean permanent, boolean paused, boolean ducking) {
+        if (!shouldHandleAudioFocus) return;
         Bundle bundle = new Bundle();
         bundle.putBoolean("permanent", permanent);
         bundle.putBoolean("paused", paused);
         bundle.putBoolean("ducking", ducking);
-        // Log.e(Utils.LOG, "permanent： " + permanent + "  paused: " + paused + "  ducking: " + ducking);
         service.emit(MusicEvents.BUTTON_DUCK, bundle);
     }
 
diff --git a/android/src/main/java/com/guichaguri/trackplayer/service/MusicService.java b/android/src/main/java/com/guichaguri/trackplayer/service/MusicService.java
index 505f244..3b77fbb 100644
--- a/android/src/main/java/com/guichaguri/trackplayer/service/MusicService.java
+++ b/android/src/main/java/com/guichaguri/trackplayer/service/MusicService.java
@@ -4,6 +4,8 @@ import android.content.Intent;
 import android.os.Bundle;
 import android.os.Handler;
 import android.os.IBinder;
+import android.os.Looper;
+import android.os.SystemClock;
 
 import androidx.core.app.NotificationCompat;
 import androidx.localbroadcastmanager.content.LocalBroadcastManager;
@@ -26,6 +28,59 @@ public class MusicService extends HeadlessJsTaskService {
     MusicManager manager;
     Handler handler;
 
+    /*
+     * The service used to hold a foreground slot (and therefore the process)
+     * forever once it had been started, even with nothing playing and the app
+     * swiped away. Three idle minutes after playback and the UI are both gone,
+     * the notification is dropped; the next play re-promotes it through
+     * MetadataManager.updateNotification(), which calls startForeground again.
+     */
+    private static final long IDLE_FOREGROUND_TIMEOUT_MS = 3 * 60 * 1000L;
+    private static final long IDLE_CHECK_INTERVAL_MS = 60 * 1000L;
+    private final Handler idleHandler = new Handler(Looper.getMainLooper());
+    private long lastActiveAt = SystemClock.elapsedRealtime();
+    private boolean idleForegroundDropped = false;
+    private final Runnable idleCheck = new Runnable() {
+        @Override
+        public void run() {
+            checkIdle();
+            idleHandler.postDelayed(this, IDLE_CHECK_INTERVAL_MS);
+        }
+    };
+
+    private void checkIdle() {
+        boolean playing = PlaybackStatus.playing;
+        if (manager != null && manager.getPlayback() != null) {
+            playing = playing || Utils.isPlaying(manager.getPlayback().getState());
+        }
+        boolean hasActivity = false;
+        try {
+            ReactContext reactContext =
+                getReactNativeHost().getReactInstanceManager().getCurrentReactContext();
+            hasActivity = reactContext != null && reactContext.hasCurrentActivity();
+        } catch (Throwable ignored) {
+        }
+        long now = SystemClock.elapsedRealtime();
+        if (playing || hasActivity || PlaybackStatus.carVisible) {
+            lastActiveAt = now;
+            idleForegroundDropped = false;
+            PlaybackStatus.playing = playing;
+            return;
+        }
+        if (!idleForegroundDropped && now - lastActiveAt >= IDLE_FOREGROUND_TIMEOUT_MS) {
+            idleForegroundDropped = true;
+            try {
+                stopForeground(true);
+            } catch (Throwable ignored) {
+            }
+            // Bound clients keep the service object alive; dropping the started
+            // flag only lowers the process priority so it can be reclaimed.
+            stopSelf();
+            android.util.Log.i(Utils.LOG,
+                "idle: dropped foreground after " + (now - lastActiveAt) + "ms");
+        }
+    }
+
     @Nullable
     @Override
     protected HeadlessJsTaskConfig getTaskConfig(Intent intent) {
@@ -74,10 +129,16 @@ public class MusicService extends HeadlessJsTaskService {
             if(reactContext == null || !reactContext.hasCurrentActivity()) {
                 String channel = Utils.getNotificationChannel(this);
 
-                // Sets the service to foreground with an empty notification
-                startForeground(1, new NotificationCompat.Builder(this, channel).build());
-                // Stops the service right after
-                stopSelf();
+                try {
+                    // Sets the service to foreground with an empty notification
+                    startForeground(1, new NotificationCompat.Builder(this, channel).build());
+                    // Stops the service right after
+                    stopSelf();
+                } catch (Exception e) {
+                    // Background promotion rejected; a bound playback service
+                    // must not be stopped here.
+                    android.util.Log.w(Utils.LOG, "onStartForeground rejected: " + e.getMessage());
+                }
             }
         }
     }
@@ -86,6 +147,15 @@ public class MusicService extends HeadlessJsTaskService {
     @Override
     public IBinder onBind(Intent intent) {
         if(Utils.CONNECT_INTENT.equals(intent.getAction())) {
+            /*
+             * Headless cold start binds without starting: onStartCommand never
+             * runs, so the manager used to stay null and setupPlayer crashed.
+             * Create it lazily here as well.
+             */
+            if(manager == null) {
+                if(handler == null) handler = new Handler();
+                manager = new MusicManager(this);
+            }
             return new MusicBinder(this, manager);
         }
 
@@ -94,19 +164,48 @@ public class MusicService extends HeadlessJsTaskService {
 
     @Override
     public int onStartCommand(Intent intent, int flags, int startId) {
+        /*
+         * CarWith warms this service from its own foreground service before JS
+         * calls setupPlayer. That start exists only to promote the process and
+         * must not run the "TrackPlayer" headless task, which would execute
+         * before setup and confuse the playback service.
+         */
+        if(intent != null && Utils.CONNECT_INTENT.equals(intent.getAction())) {
+            if(manager == null) manager = new MusicManager(this);
+            if(handler == null) handler = new Handler();
+            return START_NOT_STICKY;
+        }
+
         if(intent != null && Intent.ACTION_MEDIA_BUTTON.equals(intent.getAction())) {
             // Check if the app is on background, then starts a foreground service and then ends it right after
             onStartForeground();
 
             if(manager != null) {
                 MediaButtonReceiver.handleIntent(manager.getMetadata().getSession(), intent);
+            } else {
+                /*
+                 * Cold media key: the process was started only to deliver this
+                 * button, so there is no session or playback to act on. Hand
+                 * the key to the app's CarWith receiver, which queues a play
+                 * command and boots the JS runtime headlessly. Without this a
+                 * headset/Bluetooth key after the idle exit did nothing.
+                 */
+                try {
+                    Intent relay = new Intent("com.lxwalnut.music.mobile.MEDIA_BUTTON_COLD");
+                    relay.setPackage(getPackageName());
+                    android.view.KeyEvent keyEvent = intent.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
+                    relay.putExtra(Intent.EXTRA_KEY_EVENT, (android.os.Parcelable) keyEvent);
+                    sendBroadcast(relay);
+                } catch (Throwable t) {
+                    android.util.Log.w(Utils.LOG, "media button relay failed: " + t.getMessage());
+                }
             }
 
             return START_NOT_STICKY;
         }
 
-        manager = new MusicManager(this);
-        handler = new Handler();
+        if(manager == null) manager = new MusicManager(this);
+        if(handler == null) handler = new Handler();
 
         super.onStartCommand(intent, flags, startId);
         return START_NOT_STICKY;
@@ -115,14 +214,28 @@ public class MusicService extends HeadlessJsTaskService {
     @Override
     public void onCreate() {
         super.onCreate();
+        PlaybackStatus.serviceAlive = true;
         String channel = Utils.getNotificationChannel(this);
-        startForeground(1, new NotificationCompat.Builder(this, channel).build());
+        try {
+            startForeground(1, new NotificationCompat.Builder(this, channel).build());
+        } catch (Exception e) {
+            // Android 12+: a bound-only start from the background may not be
+            // promoted to a foreground service. Playback still runs while the
+            // process is kept alive by the app's own keep-alive service.
+            android.util.Log.w(Utils.LOG, "startForeground rejected: " + e.getMessage());
+        }
+        lastActiveAt = SystemClock.elapsedRealtime();
+        idleHandler.removeCallbacks(idleCheck);
+        idleHandler.postDelayed(idleCheck, IDLE_CHECK_INTERVAL_MS);
     }
 
     @Override
     public void onDestroy() {
         super.onDestroy();
 
+        idleHandler.removeCallbacks(idleCheck);
+        PlaybackStatus.playing = false;
+        PlaybackStatus.serviceAlive = false;
         destroy();
         stopForeground(true);
     }
diff --git a/android/src/main/java/com/guichaguri/trackplayer/service/PlaybackStatus.java b/android/src/main/java/com/guichaguri/trackplayer/service/PlaybackStatus.java
new file mode 100644
index 0000000..2e6db24
--- /dev/null
+++ b/android/src/main/java/com/guichaguri/trackplayer/service/PlaybackStatus.java
@@ -0,0 +1,28 @@
+package com.guichaguri.trackplayer.service;
+
+/**
+ * Process-wide playback flag.
+ *
+ * CarWith's keep-alive service lives in the app module and needs to know
+ * whether audio is still running before it gives up its foreground slot. The
+ * React Native module's own bindings are not accessible from there, so the
+ * player publishes the state through this tiny holder.
+ */
+public final class PlaybackStatus {
+
+    /** True while TrackPlayer is playing or buffering. */
+    public static volatile boolean playing = false;
+
+    /** True while the CarWith virtual display is attached (car page visible). */
+    public static volatile boolean carVisible = false;
+
+    /**
+     * True between MusicService.onCreate and onDestroy. A Binder object can
+     * outlive its service in-process, so JS must check this flag before
+     * trusting its cached "player initialized" state.
+     */
+    public static volatile boolean serviceAlive = false;
+
+    private PlaybackStatus() {
+    }
+}
diff --git a/android/src/main/java/com/guichaguri/trackplayer/service/metadata/ButtonEvents.java b/android/src/main/java/com/guichaguri/trackplayer/service/metadata/ButtonEvents.java
index 7f3773b..94d296f 100644
--- a/android/src/main/java/com/guichaguri/trackplayer/service/metadata/ButtonEvents.java
+++ b/android/src/main/java/com/guichaguri/trackplayer/service/metadata/ButtonEvents.java
@@ -141,4 +141,14 @@ public class ButtonEvents extends MediaSessionCompat.Callback {
         Utils.setRating(bundle, "rating", rating);
         service.emit(MusicEvents.BUTTON_SET_RATING, bundle);
     }
+
+    @Override
+    public void onCustomAction(String action, Bundle extras) {
+        Bundle bundle = new Bundle();
+        bundle.putString("action", action);
+        if (extras != null) {
+            bundle.putBundle("extras", new Bundle(extras));
+        }
+        service.emit(MusicEvents.BUTTON_CUSTOM_ACTION, bundle);
+    }
 }
diff --git a/android/src/main/java/com/guichaguri/trackplayer/service/metadata/MetadataManager.java b/android/src/main/java/com/guichaguri/trackplayer/service/metadata/MetadataManager.java
index 852b89f..ffc0bfb 100644
--- a/android/src/main/java/com/guichaguri/trackplayer/service/metadata/MetadataManager.java
+++ b/android/src/main/java/com/guichaguri/trackplayer/service/metadata/MetadataManager.java
@@ -55,17 +55,48 @@ public class MetadataManager {
     private final MusicManager manager;
     private final MediaSessionCompat session;
 
+    /*
+     * Token of the single RNTP session, exposed for the car MediaBrowserService
+     * shim. A voice client that browses before any track has played still gets
+     * a controller once the warmed session exists.
+     */
+    private static volatile MediaSessionCompat.Token sSessionToken;
+
     private int ratingType = RatingCompat.RATING_NONE;
     private int forwardJumpInterval = 15;
     private int backwardJumpInterval = 15;
     private long actions = 0;
     private long compactActions = 0;
+    /*
+     * True once a real track published a PlaybackState. Until then the session
+     * stays on the warmed paused state and follows capability updates, because
+     * RNTP calls updateOptions twice during setup: the native service first
+     * (no capabilities) and JS right after (real action mask).
+     */
+    private boolean playbackStateFromPlayback = false;
     private CustomTarget<Bitmap> artworkTarget;
     private NotificationCompat.Builder builder;
     private MediaMetadataCompat.Builder prevMetadata = null;
+    private MediaMetadataCompat.Builder nowPlayingMetadata = null;
     private Uri prevArtwork = null;
     private Bitmap prevArtResource = null;
 
+    // CarWith (Xiaomi in-car display) reads lyrics from these MediaSession
+    // metadata keys. The values are cached because RNTP rebuilds the metadata
+    // on pause/resume/track changes, which would otherwise drop the lyrics.
+    private static final String CARWITH_KEY_LYRICS_LINE = "ucar.media.metadata.LYRICS_LINE";
+    private static final String CARWITH_KEY_LYRICS_WHOLE = "ucar.media.metadata.LYRICS_WHOLE";
+    // CarWith's now-playing card only enables (ungrays) the play-mode and
+    // favorite buttons when these two metadata keys are present. PLAY_MODE is
+    // a long (0 random / 1 single / 2 list); COLLECT_STATE is the string "1"
+    // when the song is favorited, anything else = not favorited.
+    private static final String CARWITH_KEY_PLAY_MODE = "ucar.media.metadata.PLAY_MODE";
+    private static final String CARWITH_KEY_COLLECT_STATE = "ucar.media.metadata.COLLECT_STATE";
+    private String carWithLyricLine = null;
+    private String carWithLyricWhole = null;
+    private int carWithPlayMode = -1;
+    private String carWithCollectState = null;
+
     private Action previousAction, rewindAction, playAction, pauseAction, stopAction, forwardAction, nextAction;
 
     @SuppressLint("UnspecifiedImmutableFlag")
@@ -74,16 +105,33 @@ public class MetadataManager {
         this.manager = manager;
 
         String channel = Utils.getNotificationChannel(service);
-        this.builder = new NotificationCompat.Builder(service, channel);
+        this.builder = new NotificationCompat.Builder(service, channel).setShowWhen(false);
         this.session = new MediaSessionCompat(service, "TrackPlayer", null, null);
+        sSessionToken = session.getSessionToken();
 
-        session.setFlags(MediaSessionCompat.FLAG_HANDLES_QUEUE_COMMANDS);
+        session.setFlags(
+            MediaSessionCompat.FLAG_HANDLES_MEDIA_BUTTONS |
+            MediaSessionCompat.FLAG_HANDLES_TRANSPORT_CONTROLS |
+            MediaSessionCompat.FLAG_HANDLES_QUEUE_COMMANDS);
         session.setCallback(new ButtonEvents(service, manager));
 
         Context context = service.getApplicationContext();
         String packageName = context.getPackageName();
         Intent openApp = context.getPackageManager().getLaunchIntentForPackage(packageName);
 
+        // MIUI/XiaoAi's voice music card opens the player through the session
+        // activity ("LX-X Music >"). Without it that row silently does nothing.
+        Intent sessionApp = openApp != null
+            ? new Intent(openApp)
+            : new Intent(Intent.ACTION_MAIN).setPackage(packageName);
+        sessionApp.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
+        try {
+            session.setSessionActivity(PendingIntent.getActivity(
+                context, 7, sessionApp, PendingIntent.FLAG_CANCEL_CURRENT));
+        } catch (Throwable t) {
+            android.util.Log.w(Utils.LOG, "setSessionActivity failed: " + t.getMessage());
+        }
+
         if (openApp == null) {
             openApp = new Intent();
             openApp.setPackage(packageName);
@@ -113,6 +161,59 @@ public class MetadataManager {
         return session;
     }
 
+    /**
+     * Copies the cached CarWith lyric keys into a metadata builder.
+     * A null cached value means "not modified yet" and leaves the key absent.
+     */
+    private void applyCarWithLyrics(MediaMetadataCompat.Builder metadata) {
+        if (metadata == null) return;
+        if (carWithLyricLine != null) metadata.putString(CARWITH_KEY_LYRICS_LINE, carWithLyricLine);
+        if (carWithLyricWhole != null) metadata.putString(CARWITH_KEY_LYRICS_WHOLE, carWithLyricWhole);
+    }
+
+    /**
+     * Updates the CarWith lyric metadata.
+     *
+     * @param line  current lyric line, null = keep the cached line, "" = clear
+     * @param whole whole LRC text, null = keep the cached text, "" = clear
+     */
+    public void updateCarWithLyrics(@Nullable ExoPlayback playback, @Nullable String line, @Nullable String whole) {
+        if (line != null) carWithLyricLine = line;
+        if (whole != null) carWithLyricWhole = whole;
+
+        MediaMetadataCompat.Builder metadata = nowPlayingMetadata != null ? nowPlayingMetadata : prevMetadata;
+        if (metadata == null) return;
+
+        applyCarWithLyrics(metadata);
+        session.setMetadata(metadata.build());
+        if (playback != null) updatePlaybackState(playback);
+    }
+
+    /**
+     * Copies the cached CarWith play-mode / favorite keys into a metadata builder.
+     */
+    private void applyCarWithState(MediaMetadataCompat.Builder metadata) {
+        if (metadata == null) return;
+        if (carWithPlayMode >= 0) metadata.putLong(CARWITH_KEY_PLAY_MODE, carWithPlayMode);
+        if (carWithCollectState != null) metadata.putString(CARWITH_KEY_COLLECT_STATE, carWithCollectState);
+    }
+
+    /**
+     * Updates the CarWith play-mode / favorite metadata. Passing null keeps the
+     * cached value; the keys are only published once a real value is known.
+     */
+    public void updateCarWithState(@Nullable Integer playMode, @Nullable String collectState, @Nullable ExoPlayback playback) {
+        if (playMode != null) carWithPlayMode = playMode;
+        if (collectState != null) carWithCollectState = collectState;
+
+        MediaMetadataCompat.Builder metadata = nowPlayingMetadata != null ? nowPlayingMetadata : prevMetadata;
+        if (metadata == null) return;
+
+        applyCarWithState(metadata);
+        session.setMetadata(metadata.build());
+        if (playback != null) updatePlaybackState(playback);
+    }
+
     /**
      * Updates the metadata options
      * @param options The options
@@ -170,6 +271,67 @@ public class MetadataManager {
         session.setRatingType(ratingType);
 
         updateNotification();
+
+        // Keep the session discoverable for voice assistants (XiaoAi) even
+        // before the first song starts: only active sessions are listed to
+        // third-party controllers, and the first request usually arrives when
+        // nothing is playing yet.
+        if (!session.isActive()) session.setActive(true);
+
+        /*
+         * setActive alone is not enough on MIUI: the media panel and XiaoAi
+         * ignore a session whose PlaybackState is still null, so the warmed
+         * session was never picked as a search target and onPlayFromSearch
+         * never arrived. Publish a paused state with the player's real action
+         * mask plus a placeholder card until a track supplies its metadata.
+         * actions == 0 means the native setup pass ran before JS handed over
+         * the capability list; skip it and wait for the real options.
+         */
+        if (!playbackStateFromPlayback && actions != 0) {
+            if (prevMetadata == null && nowPlayingMetadata == null) {
+                MediaMetadataCompat.Builder warm = new MediaMetadataCompat.Builder();
+                warm.putString(MediaMetadataCompat.METADATA_KEY_TITLE, "LX-X Music");
+                warm.putString(MediaMetadataCompat.METADATA_KEY_ARTIST, "小爱语音点歌");
+                warm.putLong(MediaMetadataCompat.METADATA_KEY_DURATION, 0);
+                session.setMetadata(warm.build());
+
+                builder.setContentTitle("LX-X Music");
+                builder.setContentText("小爱语音点歌");
+            }
+
+            PlaybackStateCompat.Builder pb = new PlaybackStateCompat.Builder();
+            pb.setActions(actions);
+            pb.setState(PlaybackStateCompat.STATE_PAUSED, 0, 1f);
+            session.setPlaybackState(pb.build());
+
+            // A MediaStyle notification is what MIUI's media card (and some
+            // voice pipelines) enumerate; without it the session stays hidden
+            // even with an active state.
+            updatePlayback(false);
+            updateNotification();
+            carWithLog("warm state=PAUSED actions=0x" + Long.toHexString(actions));
+        }
+    }
+
+    /** Token shared with the car MediaBrowserService shim. */
+    public static MediaSessionCompat.Token getSessionTokenStatic() {
+        return sSessionToken;
+    }
+
+    /**
+     * Mirrors important native session events into the app's carwith.log so a
+     * car-side log can distinguish "assistant never searched" from "search
+     * arrived but playback failed".
+     */
+    private void carWithLog(String message) {
+        try {
+            Intent intent = new Intent("com.lxwalnut.music.mobile.carwith.LOG");
+            intent.setPackage(service.getPackageName());
+            intent.putExtra("tag", "session");
+            intent.putExtra("msg", message);
+            service.sendBroadcast(intent);
+        } catch (Throwable ignored) {
+        }
     }
 
     public int getRatingType() {
@@ -201,6 +363,8 @@ public class MetadataManager {
 
         MediaMetadataCompat.Builder metadata = track.toMediaMetadata();
 
+        applyCarWithLyrics(metadata);
+        applyCarWithState(metadata);
         metadata.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, bitmap);
         builder.setLargeIcon(bitmap);
 
@@ -214,6 +378,8 @@ public class MetadataManager {
      */
     public void updateMetadata(ExoPlayback playback, TrackMetadata track, boolean isPlaying) {
         MediaMetadataCompat.Builder metadata = track.toMediaMetadata();
+        applyCarWithLyrics(metadata);
+        applyCarWithState(metadata);
         prevMetadata = metadata;
 
         RequestManager rm = Glide.with(service.getApplicationContext());
@@ -274,6 +440,9 @@ public class MetadataManager {
         metadata.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, prevArtResource);
       }
       metadata.putLong(METADATA_KEY_DURATION, duration);
+      applyCarWithLyrics(metadata);
+      applyCarWithState(metadata);
+      nowPlayingMetadata = metadata;
       session.setMetadata(metadata.build());
       updatePlaybackState(playback);
     }
@@ -283,13 +452,14 @@ public class MetadataManager {
      */
     @SuppressLint("RestrictedApi")
     public void updatePlayback(boolean playing) {
+        builder.setOngoing(playing); // [rntp-fg-patch] setOngoing 播放态通知常驻，防止 ROM（如 OPPO ColorOS/旧华为）误杀前台媒体服务
         List<Integer> compact = new ArrayList<>();
         builder.mActions.clear();
 
         // Adds the media buttons to the notification
 
-        addAction(previousAction, PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS, compact);
         addAction(rewindAction, PlaybackStateCompat.ACTION_REWIND, compact);
+        addAction(previousAction, PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS, compact);
 
         if(playing) {
             addAction(pauseAction, PlaybackStateCompat.ACTION_PAUSE, compact);
@@ -337,7 +507,11 @@ public class MetadataManager {
 
     @SuppressLint("RestrictedApi")
     public void updatePlayback(ExoPlayback playback, boolean playing) {
-        if (prevMetadata != null) session.setMetadata(prevMetadata.build());
+        if (prevMetadata != null) {
+            applyCarWithLyrics(prevMetadata);
+            applyCarWithState(prevMetadata);
+            session.setMetadata(prevMetadata.build());
+        }
         updatePlayback(playing);
         updatePlaybackState(playback);
         updateNotification();
@@ -348,6 +522,10 @@ public class MetadataManager {
      * @param playback The player
      */
     private void updatePlaybackState(ExoPlayback playback) {
+        if (!playbackStateFromPlayback) {
+            playbackStateFromPlayback = true;
+            carWithLog("playback state=" + playback.getState());
+        }
         // Updates the media session state
         PlaybackStateCompat.Builder pb = new PlaybackStateCompat.Builder();
         pb.setActions(actions);
@@ -369,15 +547,40 @@ public class MetadataManager {
 
         session.setActive(false);
         session.release();
+        sSessionToken = null;
     }
 
     private void updateNotification() {
         // Log.d(Utils.LOG, "updateNotification");
         // Log.e(Utils.LOG, Log.getStackTraceString(new Throwable()));
         if(session.isActive()) {
-            service.startForeground(1, builder.build());
+            try {
+                service.startForeground(1, builder.build());
+            } catch (Exception e) {
+                /*
+                 * Headless playback binds MusicService without an Activity, so
+                 * Android 12+ can refuse to promote it to a foreground service.
+                 * Post the same media notification through the notification
+                 * manager instead of losing the playback controls entirely.
+                 */
+                try {
+                    NotificationManager nm =
+                        (NotificationManager) service.getSystemService(Context.NOTIFICATION_SERVICE);
+                    if (nm != null) nm.notify(1, builder.build());
+                } catch (Exception ignored) {
+                }
+            }
         } else {
-            service.stopForeground(true);
+            try {
+                service.stopForeground(true);
+            } catch (Exception ignored) {
+            }
+            try {
+                NotificationManager nm =
+                    (NotificationManager) service.getSystemService(Context.NOTIFICATION_SERVICE);
+                if (nm != null) nm.cancel(1);
+            } catch (Exception ignored) {
+            }
         }
     }
 
diff --git a/android/src/main/java/com/guichaguri/trackplayer/service/player/ExoPlayback.java b/android/src/main/java/com/guichaguri/trackplayer/service/player/ExoPlayback.java
index ba1342b..9e4b0f9 100644
--- a/android/src/main/java/com/guichaguri/trackplayer/service/player/ExoPlayback.java
+++ b/android/src/main/java/com/guichaguri/trackplayer/service/player/ExoPlayback.java
@@ -26,6 +26,7 @@ import androidx.media3.common.TrackGroup;
 import androidx.media3.common.util.UnstableApi;
 import androidx.media3.datasource.HttpDataSource;
 import androidx.media3.exoplayer.ExoPlaybackException;
+import androidx.media3.exoplayer.ExoPlayer;
 import androidx.media3.exoplayer.metadata.MetadataOutput;
 
 import com.google.common.collect.ImmutableList;
@@ -257,6 +258,13 @@ public abstract class ExoPlayback<T extends Player> implements Player.Listener,
         return PlaybackStateCompat.STATE_NONE;
     }
 
+    public int getAudioSessionId() {
+        if (player instanceof ExoPlayer) {
+            return ((ExoPlayer) player).getAudioSessionId();
+        }
+        return 0;
+    }
+
     public void destroy() {
         player.release();
     }
diff --git a/lib/hooks.d.ts b/lib/hooks.d.ts
new file mode 100644
index 0000000..28357d9
--- /dev/null
+++ b/lib/hooks.d.ts
@@ -0,0 +1,24 @@
+import { State, Event } from './interfaces';
+/** Get current playback state and subsequent updatates  */
+export declare const usePlaybackState: () => State;
+type Handler = (payload: {
+    type: Event;
+    [key: string]: any;
+}) => void;
+/**
+ * Attaches a handler to the given TrackPlayer events and performs cleanup on unmount
+ * @param events - TrackPlayer events to subscribe to
+ * @param handler - callback invoked when the event fires
+ */
+export declare const useTrackPlayerEvents: (events: Event[], handler: Handler) => void;
+export interface ProgressState {
+    position: number;
+    duration: number;
+    buffered: number;
+}
+/**
+ * Poll for track progress for the given interval (in miliseconds)
+ * @param interval - ms interval
+ */
+export declare function useProgress(updateInterval?: number): ProgressState;
+export {};
diff --git a/lib/hooks.js b/lib/hooks.js
new file mode 100644
index 0000000..e857f51
--- /dev/null
+++ b/lib/hooks.js
@@ -0,0 +1,180 @@
+"use strict";
+var __assign = (this && this.__assign) || function () {
+    __assign = Object.assign || function(t) {
+        for (var s, i = 1, n = arguments.length; i < n; i++) {
+            s = arguments[i];
+            for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p))
+                t[p] = s[p];
+        }
+        return t;
+    };
+    return __assign.apply(this, arguments);
+};
+var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
+    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
+    return new (P || (P = Promise))(function (resolve, reject) {
+        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
+        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
+        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
+        step((generator = generator.apply(thisArg, _arguments || [])).next());
+    });
+};
+var __generator = (this && this.__generator) || function (thisArg, body) {
+    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g;
+    return g = { next: verb(0), "throw": verb(1), "return": verb(2) }, typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
+    function verb(n) { return function (v) { return step([n, v]); }; }
+    function step(op) {
+        if (f) throw new TypeError("Generator is already executing.");
+        while (g && (g = 0, op[0] && (_ = 0)), _) try {
+            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
+            if (y = 0, t) op = [op[0] & 2, t.value];
+            switch (op[0]) {
+                case 0: case 1: t = op; break;
+                case 4: _.label++; return { value: op[1], done: false };
+                case 5: _.label++; y = op[1]; op = [0]; continue;
+                case 7: op = _.ops.pop(); _.trys.pop(); continue;
+                default:
+                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
+                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
+                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
+                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
+                    if (t[2]) _.ops.pop();
+                    _.trys.pop(); continue;
+            }
+            op = body.call(thisArg, _);
+        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
+        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
+    }
+};
+Object.defineProperty(exports, "__esModule", { value: true });
+exports.useProgress = exports.useTrackPlayerEvents = exports.usePlaybackState = void 0;
+var react_1 = require("react");
+var trackPlayer_1 = require("./trackPlayer");
+var interfaces_1 = require("./interfaces");
+/** Get current playback state and subsequent updatates  */
+var usePlaybackState = function () {
+    var _a = (0, react_1.useState)(interfaces_1.State.None), state = _a[0], setState = _a[1];
+    var isUnmountedRef = (0, react_1.useRef)(true);
+    (0, react_1.useEffect)(function () {
+        isUnmountedRef.current = false;
+        return function () {
+            isUnmountedRef.current = true;
+        };
+    }, []);
+    (0, react_1.useEffect)(function () {
+        function setPlayerState() {
+            return __awaiter(this, void 0, void 0, function () {
+                var playerState;
+                return __generator(this, function (_a) {
+                    switch (_a.label) {
+                        case 0: return [4 /*yield*/, trackPlayer_1.default.getState()
+                            // If the component has been unmounted, exit
+                        ];
+                        case 1:
+                            playerState = _a.sent();
+                            // If the component has been unmounted, exit
+                            if (isUnmountedRef.current)
+                                return [2 /*return*/];
+                            setState(playerState);
+                            return [2 /*return*/];
+                    }
+                });
+            });
+        }
+        // Set initial state
+        setPlayerState();
+        var sub = trackPlayer_1.default.addEventListener(interfaces_1.Event.PlaybackState, function (data) {
+            setState(data.state);
+        });
+        return function () { return sub.remove(); };
+    }, []);
+    return state;
+};
+exports.usePlaybackState = usePlaybackState;
+/**
+ * Attaches a handler to the given TrackPlayer events and performs cleanup on unmount
+ * @param events - TrackPlayer events to subscribe to
+ * @param handler - callback invoked when the event fires
+ */
+var useTrackPlayerEvents = function (events, handler) {
+    var savedHandler = (0, react_1.useRef)();
+    (0, react_1.useEffect)(function () {
+        savedHandler.current = handler;
+    }, [handler]);
+    (0, react_1.useEffect)(function () {
+        if (__DEV__) {
+            var allowedTypes_1 = Object.values(interfaces_1.Event);
+            var invalidTypes = events.filter(function (type) { return !allowedTypes_1.includes(type); });
+            if (invalidTypes.length) {
+                console.warn('One or more of the events provided to useTrackPlayerEvents is ' +
+                    "not a valid TrackPlayer event: ".concat(invalidTypes.join("', '"), ". ") +
+                    'A list of available events can be found at ' +
+                    'https://react-native-kit.github.io/react-native-track-player/documentation/#events');
+            }
+        }
+        var subs = events.map(function (event) {
+            // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
+            return trackPlayer_1.default.addEventListener(event, function (payload) { return savedHandler.current(__assign(__assign({}, payload), { type: event })); });
+        });
+        return function () { return subs.forEach(function (sub) { return sub.remove(); }); };
+    }, [events]);
+};
+exports.useTrackPlayerEvents = useTrackPlayerEvents;
+/**
+ * Poll for track progress for the given interval (in miliseconds)
+ * @param interval - ms interval
+ */
+function useProgress(updateInterval) {
+    var _this = this;
+    var _a = (0, react_1.useState)({ position: 0, duration: 0, buffered: 0 }), state = _a[0], setState = _a[1];
+    var playerState = (0, exports.usePlaybackState)();
+    var stateRef = (0, react_1.useRef)(state);
+    var isUnmountedRef = (0, react_1.useRef)(true);
+    (0, react_1.useEffect)(function () {
+        isUnmountedRef.current = false;
+        return function () {
+            isUnmountedRef.current = true;
+        };
+    }, []);
+    var getProgress = function () { return __awaiter(_this, void 0, void 0, function () {
+        var _a, position, duration, buffered, state;
+        return __generator(this, function (_b) {
+            switch (_b.label) {
+                case 0: return [4 /*yield*/, Promise.all([
+                        trackPlayer_1.default.getPosition(),
+                        trackPlayer_1.default.getDuration(),
+                        trackPlayer_1.default.getBufferedPosition(),
+                    ])
+                    // If the component has been unmounted, exit
+                ];
+                case 1:
+                    _a = _b.sent(), position = _a[0], duration = _a[1], buffered = _a[2];
+                    // If the component has been unmounted, exit
+                    if (isUnmountedRef.current)
+                        return [2 /*return*/];
+                    // If there is no change in properties, exit
+                    if (position === stateRef.current.position &&
+                        duration === stateRef.current.duration &&
+                        buffered === stateRef.current.buffered)
+                        return [2 /*return*/];
+                    state = { position: position, duration: duration, buffered: buffered };
+                    stateRef.current = state;
+                    setState(state);
+                    return [2 /*return*/];
+            }
+        });
+    }); };
+    (0, react_1.useEffect)(function () {
+        if (playerState === interfaces_1.State.None) {
+            setState({ position: 0, duration: 0, buffered: 0 });
+            return;
+        }
+        // Set initial state
+        getProgress();
+        // Create interval to update state periodically
+        var poll = setInterval(getProgress, updateInterval || 1000);
+        return function () { return clearInterval(poll); };
+    }, [playerState, updateInterval]);
+    return state;
+}
+exports.useProgress = useProgress;
diff --git a/lib/index.d.ts b/lib/index.d.ts
new file mode 100644
index 0000000..bcf2aa5
--- /dev/null
+++ b/lib/index.d.ts
@@ -0,0 +1,4 @@
+import TrackPlayer from './trackPlayer';
+export * from './hooks';
+export * from './interfaces';
+export default TrackPlayer;
diff --git a/lib/index.js b/lib/index.js
new file mode 100644
index 0000000..cb42364
--- /dev/null
+++ b/lib/index.js
@@ -0,0 +1,20 @@
+"use strict";
+var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
+    if (k2 === undefined) k2 = k;
+    var desc = Object.getOwnPropertyDescriptor(m, k);
+    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
+      desc = { enumerable: true, get: function() { return m[k]; } };
+    }
+    Object.defineProperty(o, k2, desc);
+}) : (function(o, m, k, k2) {
+    if (k2 === undefined) k2 = k;
+    o[k2] = m[k];
+}));
+var __exportStar = (this && this.__exportStar) || function(m, exports) {
+    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
+};
+Object.defineProperty(exports, "__esModule", { value: true });
+var trackPlayer_1 = require("./trackPlayer");
+__exportStar(require("./hooks"), exports);
+__exportStar(require("./interfaces"), exports);
+exports.default = trackPlayer_1.default;
diff --git a/lib/interfaces.d.ts b/lib/interfaces.d.ts
new file mode 100644
index 0000000..84ecadb
--- /dev/null
+++ b/lib/interfaces.d.ts
@@ -0,0 +1,214 @@
+export declare enum IOSCategory {
+    Playback = "playback",
+    PlayAndRecord = "playAndRecord",
+    MultiRoute = "multiRoute",
+    Ambient = "ambient",
+    SoloAmbient = "soloAmbient",
+    Record = "record"
+}
+export declare enum IOSCategoryMode {
+    Default = "default",
+    GameChat = "gameChat",
+    Measurement = "measurement",
+    MoviePlayback = "moviePlayback",
+    SpokenAudio = "spokenAudio",
+    VideoChat = "videoChat",
+    VideoRecording = "videoRecording",
+    VoiceChat = "voiceChat",
+    VoicePrompt = "voicePrompt"
+}
+export declare enum IOSCategoryOptions {
+    MixWithOthers = "mixWithOthers",
+    DuckOthers = "duckOthers",
+    InterruptSpokenAudioAndMixWithOthers = "interruptSpokenAudioAndMixWithOthers",
+    AllowBluetooth = "allowBluetooth",
+    AllowBluetoothA2DP = "allowBluetoothA2DP",
+    AllowAirPlay = "allowAirPlay",
+    DefaultToSpeaker = "defaultToSpeaker"
+}
+export interface PlayerOptions {
+    /**
+     * Minimum time in seconds that needs to be buffered.
+     */
+    minBuffer?: number;
+    /**
+     * Maximum time in seconds that needs to be buffered
+     */
+    maxBuffer?: number;
+    /**
+     * Time in seconds that should be kept in the buffer behind the current playhead time.
+     */
+    backBuffer?: number;
+    /**
+     * Minimum time in seconds that needs to be buffered to start playing.
+     */
+    playBuffer?: number;
+    /**
+     * Maximum cache size in kilobytes.
+     */
+    maxCacheSize?: number;
+    /**
+     * [AVAudioSession.Category](https://developer.apple.com/documentation/avfoundation/avaudiosession/1616615-category) for iOS.
+     * Sets on `play()`.
+     */
+    iosCategory?: IOSCategory;
+    /**
+     * [AVAudioSession.Mode](https://developer.apple.com/documentation/avfoundation/avaudiosession/1616508-mode) for iOS.
+     * Sets on `play()`.
+     */
+    iosCategoryMode?: IOSCategoryMode;
+    /**
+     * [AVAudioSession.CategoryOptions](https://developer.apple.com/documentation/avfoundation/avaudiosession/1616503-categoryoptions) for iOS.
+     * Sets on `play()`.
+     */
+    iosCategoryOptions?: IOSCategoryOptions[];
+    /**
+     * Indicates whether the player should automatically delay playback in order to minimize stalling.
+     * Defaults to `false`.
+     */
+    waitForBuffer?: boolean;
+    /**
+     * Whether to handle audio focus.
+     * Defaults to `true`.
+     */
+    handleAudioFocus?: boolean;
+    /**
+     * Whether to enable audio offload.
+     * Defaults to `true`.
+     */
+    audioOffload?: boolean;
+    /**
+     * Indicates whether the player should automatically update now playing metadata data in control center / notification.
+     * Defaults to `true`.
+     */
+    autoUpdateMetadata?: boolean;
+}
+export declare enum RatingType {
+    Heart,
+    ThumbsUpDown,
+    ThreeStars,
+    FourStars,
+    FiveStars,
+    Percentage
+}
+export interface FeedbackOptions {
+    /** Marks wether the option should be marked as active or "done" */
+    isActive: boolean;
+    /** The title to give the action (relevant for iOS) */
+    title: string;
+}
+export declare enum Capability {
+    Play,
+    PlayFromId,
+    PlayFromSearch,
+    Pause,
+    Stop,
+    SeekTo,
+    Skip,
+    SkipToNext,
+    SkipToPrevious,
+    JumpForward,
+    JumpBackward,
+    SetRating,
+    Like,
+    Dislike,
+    Bookmark
+}
+export type ResourceObject = number;
+export interface MetadataOptions {
+    ratingType?: RatingType;
+    forwardJumpInterval?: number;
+    backwardJumpInterval?: number;
+    likeOptions?: FeedbackOptions;
+    dislikeOptions?: FeedbackOptions;
+    bookmarkOptions?: FeedbackOptions;
+    capabilities?: Capability[];
+    stopWithApp?: boolean;
+    alwaysPauseOnInterruption?: boolean;
+    notificationCapabilities?: Capability[];
+    compactCapabilities?: Capability[];
+    icon?: ResourceObject;
+    playIcon?: ResourceObject;
+    pauseIcon?: ResourceObject;
+    stopIcon?: ResourceObject;
+    previousIcon?: ResourceObject;
+    nextIcon?: ResourceObject;
+    rewindIcon?: ResourceObject;
+    forwardIcon?: ResourceObject;
+    color?: number;
+}
+export declare enum Event {
+    PlaybackState = "playback-state",
+    PlaybackError = "playback-error",
+    PlaybackQueueEnded = "playback-queue-ended",
+    PlaybackTrackChanged = "playback-track-changed",
+    PlaybackMetadataReceived = "playback-metadata-received",
+    RemotePlay = "remote-play",
+    RemotePlayId = "remote-play-id",
+    RemotePlaySearch = "remote-play-search",
+    RemotePause = "remote-pause",
+    RemoteStop = "remote-stop",
+    RemoteSkip = "remote-skip",
+    RemoteNext = "remote-next",
+    RemotePrevious = "remote-previous",
+    RemoteJumpForward = "remote-jump-forward",
+    RemoteJumpBackward = "remote-jump-backward",
+    RemoteSeek = "remote-seek",
+    RemoteSetRating = "remote-set-rating",
+    RemoteDuck = "remote-duck",
+    RemoteLike = "remote-like",
+    RemoteDislike = "remote-dislike",
+    RemoteBookmark = "remote-bookmark",
+    RemoteCustomAction = "remote-custom-action"
+}
+export declare enum TrackType {
+    Default = "default",
+    Dash = "dash",
+    HLS = "hls",
+    SmoothStreaming = "smoothstreaming"
+}
+export declare enum RepeatMode {
+    Off,
+    Track,
+    Queue
+}
+export declare enum PitchAlgorithm {
+    Linear,
+    Music,
+    Voice
+}
+export declare enum State {
+    None,
+    Ready,
+    Playing,
+    Paused,
+    Stopped,
+    Buffering,
+    Connecting
+}
+export interface TrackMetadataBase {
+    title?: string;
+    album?: string;
+    artist?: string;
+    duration?: number;
+    artwork?: string | ResourceObject;
+    description?: string;
+    genre?: string;
+    date?: string;
+    rating?: number | boolean;
+    isLiveStream?: boolean;
+}
+export interface NowPlayingMetadata extends TrackMetadataBase {
+    elapsedTime?: number;
+}
+export interface Track extends TrackMetadataBase {
+    url: string | ResourceObject;
+    type?: TrackType;
+    userAgent?: string;
+    contentType?: string;
+    pitchAlgorithm?: PitchAlgorithm;
+    headers?: {
+        [key: string]: any;
+    };
+    [key: string]: any;
+}
diff --git a/lib/interfaces.js b/lib/interfaces.js
new file mode 100644
index 0000000..26494cd
--- /dev/null
+++ b/lib/interfaces.js
@@ -0,0 +1,117 @@
+"use strict";
+Object.defineProperty(exports, "__esModule", { value: true });
+exports.State = exports.PitchAlgorithm = exports.RepeatMode = exports.TrackType = exports.Event = exports.Capability = exports.RatingType = exports.IOSCategoryOptions = exports.IOSCategoryMode = exports.IOSCategory = void 0;
+var react_native_1 = require("react-native");
+var TrackPlayer = react_native_1.NativeModules.TrackPlayerModule;
+var IOSCategory;
+(function (IOSCategory) {
+    IOSCategory["Playback"] = "playback";
+    IOSCategory["PlayAndRecord"] = "playAndRecord";
+    IOSCategory["MultiRoute"] = "multiRoute";
+    IOSCategory["Ambient"] = "ambient";
+    IOSCategory["SoloAmbient"] = "soloAmbient";
+    IOSCategory["Record"] = "record";
+})(IOSCategory = exports.IOSCategory || (exports.IOSCategory = {}));
+var IOSCategoryMode;
+(function (IOSCategoryMode) {
+    IOSCategoryMode["Default"] = "default";
+    IOSCategoryMode["GameChat"] = "gameChat";
+    IOSCategoryMode["Measurement"] = "measurement";
+    IOSCategoryMode["MoviePlayback"] = "moviePlayback";
+    IOSCategoryMode["SpokenAudio"] = "spokenAudio";
+    IOSCategoryMode["VideoChat"] = "videoChat";
+    IOSCategoryMode["VideoRecording"] = "videoRecording";
+    IOSCategoryMode["VoiceChat"] = "voiceChat";
+    IOSCategoryMode["VoicePrompt"] = "voicePrompt";
+})(IOSCategoryMode = exports.IOSCategoryMode || (exports.IOSCategoryMode = {}));
+var IOSCategoryOptions;
+(function (IOSCategoryOptions) {
+    IOSCategoryOptions["MixWithOthers"] = "mixWithOthers";
+    IOSCategoryOptions["DuckOthers"] = "duckOthers";
+    IOSCategoryOptions["InterruptSpokenAudioAndMixWithOthers"] = "interruptSpokenAudioAndMixWithOthers";
+    IOSCategoryOptions["AllowBluetooth"] = "allowBluetooth";
+    IOSCategoryOptions["AllowBluetoothA2DP"] = "allowBluetoothA2DP";
+    IOSCategoryOptions["AllowAirPlay"] = "allowAirPlay";
+    IOSCategoryOptions["DefaultToSpeaker"] = "defaultToSpeaker";
+})(IOSCategoryOptions = exports.IOSCategoryOptions || (exports.IOSCategoryOptions = {}));
+var RatingType;
+(function (RatingType) {
+    RatingType[RatingType["Heart"] = TrackPlayer.RATING_HEART] = "Heart";
+    RatingType[RatingType["ThumbsUpDown"] = TrackPlayer.RATING_THUMBS_UP_DOWN] = "ThumbsUpDown";
+    RatingType[RatingType["ThreeStars"] = TrackPlayer.RATING_3_STARS] = "ThreeStars";
+    RatingType[RatingType["FourStars"] = TrackPlayer.RATING_4_STARS] = "FourStars";
+    RatingType[RatingType["FiveStars"] = TrackPlayer.RATING_5_STARS] = "FiveStars";
+    RatingType[RatingType["Percentage"] = TrackPlayer.RATING_PERCENTAGE] = "Percentage";
+})(RatingType = exports.RatingType || (exports.RatingType = {}));
+var Capability;
+(function (Capability) {
+    Capability[Capability["Play"] = TrackPlayer.CAPABILITY_PLAY] = "Play";
+    Capability[Capability["PlayFromId"] = TrackPlayer.CAPABILITY_PLAY_FROM_ID] = "PlayFromId";
+    Capability[Capability["PlayFromSearch"] = TrackPlayer.CAPABILITY_PLAY_FROM_SEARCH] = "PlayFromSearch";
+    Capability[Capability["Pause"] = TrackPlayer.CAPABILITY_PAUSE] = "Pause";
+    Capability[Capability["Stop"] = TrackPlayer.CAPABILITY_STOP] = "Stop";
+    Capability[Capability["SeekTo"] = TrackPlayer.CAPABILITY_SEEK_TO] = "SeekTo";
+    Capability[Capability["Skip"] = TrackPlayer.CAPABILITY_SKIP] = "Skip";
+    Capability[Capability["SkipToNext"] = TrackPlayer.CAPABILITY_SKIP_TO_NEXT] = "SkipToNext";
+    Capability[Capability["SkipToPrevious"] = TrackPlayer.CAPABILITY_SKIP_TO_PREVIOUS] = "SkipToPrevious";
+    Capability[Capability["JumpForward"] = TrackPlayer.CAPABILITY_JUMP_FORWARD] = "JumpForward";
+    Capability[Capability["JumpBackward"] = TrackPlayer.CAPABILITY_JUMP_BACKWARD] = "JumpBackward";
+    Capability[Capability["SetRating"] = TrackPlayer.CAPABILITY_SET_RATING] = "SetRating";
+    Capability[Capability["Like"] = TrackPlayer.CAPABILITY_LIKE] = "Like";
+    Capability[Capability["Dislike"] = TrackPlayer.CAPABILITY_DISLIKE] = "Dislike";
+    Capability[Capability["Bookmark"] = TrackPlayer.CAPABILITY_BOOKMARK] = "Bookmark";
+})(Capability = exports.Capability || (exports.Capability = {}));
+var Event;
+(function (Event) {
+    Event["PlaybackState"] = "playback-state";
+    Event["PlaybackError"] = "playback-error";
+    Event["PlaybackQueueEnded"] = "playback-queue-ended";
+    Event["PlaybackTrackChanged"] = "playback-track-changed";
+    Event["PlaybackMetadataReceived"] = "playback-metadata-received";
+    Event["RemotePlay"] = "remote-play";
+    Event["RemotePlayId"] = "remote-play-id";
+    Event["RemotePlaySearch"] = "remote-play-search";
+    Event["RemotePause"] = "remote-pause";
+    Event["RemoteStop"] = "remote-stop";
+    Event["RemoteSkip"] = "remote-skip";
+    Event["RemoteNext"] = "remote-next";
+    Event["RemotePrevious"] = "remote-previous";
+    Event["RemoteJumpForward"] = "remote-jump-forward";
+    Event["RemoteJumpBackward"] = "remote-jump-backward";
+    Event["RemoteSeek"] = "remote-seek";
+    Event["RemoteSetRating"] = "remote-set-rating";
+    Event["RemoteDuck"] = "remote-duck";
+    Event["RemoteLike"] = "remote-like";
+    Event["RemoteDislike"] = "remote-dislike";
+    Event["RemoteBookmark"] = "remote-bookmark";
+    Event["RemoteCustomAction"] = "remote-custom-action";
+})(Event = exports.Event || (exports.Event = {}));
+var TrackType;
+(function (TrackType) {
+    TrackType["Default"] = "default";
+    TrackType["Dash"] = "dash";
+    TrackType["HLS"] = "hls";
+    TrackType["SmoothStreaming"] = "smoothstreaming";
+})(TrackType = exports.TrackType || (exports.TrackType = {}));
+var RepeatMode;
+(function (RepeatMode) {
+    RepeatMode[RepeatMode["Off"] = TrackPlayer.REPEAT_OFF] = "Off";
+    RepeatMode[RepeatMode["Track"] = TrackPlayer.REPEAT_TRACK] = "Track";
+    RepeatMode[RepeatMode["Queue"] = TrackPlayer.REPEAT_QUEUE] = "Queue";
+})(RepeatMode = exports.RepeatMode || (exports.RepeatMode = {}));
+var PitchAlgorithm;
+(function (PitchAlgorithm) {
+    PitchAlgorithm[PitchAlgorithm["Linear"] = TrackPlayer.PITCH_ALGORITHM_LINEAR] = "Linear";
+    PitchAlgorithm[PitchAlgorithm["Music"] = TrackPlayer.PITCH_ALGORITHM_MUSIC] = "Music";
+    PitchAlgorithm[PitchAlgorithm["Voice"] = TrackPlayer.PITCH_ALGORITHM_VOICE] = "Voice";
+})(PitchAlgorithm = exports.PitchAlgorithm || (exports.PitchAlgorithm = {}));
+var State;
+(function (State) {
+    State[State["None"] = TrackPlayer.STATE_NONE] = "None";
+    State[State["Ready"] = TrackPlayer.STATE_READY] = "Ready";
+    State[State["Playing"] = TrackPlayer.STATE_PLAYING] = "Playing";
+    State[State["Paused"] = TrackPlayer.STATE_PAUSED] = "Paused";
+    State[State["Stopped"] = TrackPlayer.STATE_STOPPED] = "Stopped";
+    State[State["Buffering"] = TrackPlayer.STATE_BUFFERING] = "Buffering";
+    State[State["Connecting"] = TrackPlayer.STATE_CONNECTING] = "Connecting";
+})(State = exports.State || (exports.State = {}));
diff --git a/lib/trackPlayer.d.ts b/lib/trackPlayer.d.ts
new file mode 100644
index 0000000..d749cd9
--- /dev/null
+++ b/lib/trackPlayer.d.ts
@@ -0,0 +1,77 @@
+import { MetadataOptions, PlayerOptions, Event, Track, State, TrackMetadataBase, NowPlayingMetadata, RepeatMode } from './interfaces';
+declare function setupPlayer(options?: PlayerOptions): Promise<void>;
+declare function destroy(): any;
+type ServiceHandler = () => Promise<void>;
+declare function registerPlaybackService(factory: () => ServiceHandler): void;
+declare function addEventListener(event: Event, listener: (data: any) => void): import("react-native").EmitterSubscription;
+declare function add(tracks: Track | Track[], insertBeforeIndex?: number): Promise<void>;
+declare function remove(tracks: number | number[]): Promise<void>;
+declare function removeUpcomingTracks(): Promise<void>;
+declare function skip(trackIndex: number): Promise<void>;
+declare function skipToNext(): Promise<void>;
+declare function skipToPrevious(): Promise<void>;
+declare function updateOptions(options?: MetadataOptions): Promise<void>;
+declare function updateMetadataForTrack(trackIndex: number, metadata: TrackMetadataBase): Promise<void>;
+declare function clearNowPlayingMetadata(): Promise<void>;
+declare function updateNowPlayingMetadata(metadata: NowPlayingMetadata, playing: boolean): Promise<void>;
+declare function updateNowPlayingTitles(duration: number, title: string, artist: string, album: string): Promise<void>;
+declare function reset(): Promise<void>;
+declare function play(): Promise<void>;
+declare function pause(): Promise<void>;
+declare function stop(): Promise<void>;
+declare function seekTo(position: number): Promise<void>;
+declare function setVolume(level: number): Promise<void>;
+declare function setRate(rate: number): Promise<void>;
+declare function setRepeatMode(mode: RepeatMode): Promise<RepeatMode>;
+declare function getVolume(): Promise<number>;
+declare function getRate(): Promise<number>;
+declare function getTrack(trackIndex: number): Promise<Track | null>;
+declare function getQueue(): Promise<Track[]>;
+declare function getCurrentTrack(): Promise<number>;
+declare function getDuration(): Promise<number>;
+declare function getBufferedPosition(): Promise<number>;
+declare function getPosition(): Promise<number>;
+declare function getState(): Promise<State>;
+declare function getRepeatMode(): Promise<RepeatMode>;
+declare function isCached(url: string): Promise<boolean>;
+declare function getCacheSize(): Promise<number>;
+declare function clearCache(): Promise<void>;
+declare const _default: {
+    setupPlayer: typeof setupPlayer;
+    destroy: typeof destroy;
+    registerPlaybackService: typeof registerPlaybackService;
+    addEventListener: typeof addEventListener;
+    add: typeof add;
+    remove: typeof remove;
+    removeUpcomingTracks: typeof removeUpcomingTracks;
+    skip: typeof skip;
+    skipToNext: typeof skipToNext;
+    skipToPrevious: typeof skipToPrevious;
+    updateOptions: typeof updateOptions;
+    updateMetadataForTrack: typeof updateMetadataForTrack;
+    clearNowPlayingMetadata: typeof clearNowPlayingMetadata;
+    updateNowPlayingMetadata: typeof updateNowPlayingMetadata;
+    updateNowPlayingTitles: typeof updateNowPlayingTitles;
+    reset: typeof reset;
+    play: typeof play;
+    pause: typeof pause;
+    stop: typeof stop;
+    seekTo: typeof seekTo;
+    setVolume: typeof setVolume;
+    setRate: typeof setRate;
+    setRepeatMode: typeof setRepeatMode;
+    getVolume: typeof getVolume;
+    getRate: typeof getRate;
+    getTrack: typeof getTrack;
+    getQueue: typeof getQueue;
+    getCurrentTrack: typeof getCurrentTrack;
+    getDuration: typeof getDuration;
+    getBufferedPosition: typeof getBufferedPosition;
+    getPosition: typeof getPosition;
+    getState: typeof getState;
+    getRepeatMode: typeof getRepeatMode;
+    isCached: typeof isCached;
+    getCacheSize: typeof getCacheSize;
+    clearCache: typeof clearCache;
+};
+export default _default;
diff --git a/lib/trackPlayer.js b/lib/trackPlayer.js
new file mode 100644
index 0000000..b3cd005
--- /dev/null
+++ b/lib/trackPlayer.js
@@ -0,0 +1,468 @@
+"use strict";
+var __assign = (this && this.__assign) || function () {
+    __assign = Object.assign || function(t) {
+        for (var s, i = 1, n = arguments.length; i < n; i++) {
+            s = arguments[i];
+            for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p))
+                t[p] = s[p];
+        }
+        return t;
+    };
+    return __assign.apply(this, arguments);
+};
+var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
+    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
+    return new (P || (P = Promise))(function (resolve, reject) {
+        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
+        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
+        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
+        step((generator = generator.apply(thisArg, _arguments || [])).next());
+    });
+};
+var __generator = (this && this.__generator) || function (thisArg, body) {
+    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g;
+    return g = { next: verb(0), "throw": verb(1), "return": verb(2) }, typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
+    function verb(n) { return function (v) { return step([n, v]); }; }
+    function step(op) {
+        if (f) throw new TypeError("Generator is already executing.");
+        while (g && (g = 0, op[0] && (_ = 0)), _) try {
+            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
+            if (y = 0, t) op = [op[0] & 2, t.value];
+            switch (op[0]) {
+                case 0: case 1: t = op; break;
+                case 4: _.label++; return { value: op[1], done: false };
+                case 5: _.label++; y = op[1]; op = [0]; continue;
+                case 7: op = _.ops.pop(); _.trys.pop(); continue;
+                default:
+                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
+                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
+                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
+                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
+                    if (t[2]) _.ops.pop();
+                    _.trys.pop(); continue;
+            }
+            op = body.call(thisArg, _);
+        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
+        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
+    }
+};
+var __spreadArray = (this && this.__spreadArray) || function (to, from, pack) {
+    if (pack || arguments.length === 2) for (var i = 0, l = from.length, ar; i < l; i++) {
+        if (ar || !(i in from)) {
+            if (!ar) ar = Array.prototype.slice.call(from, 0, i);
+            ar[i] = from[i];
+        }
+    }
+    return to.concat(ar || Array.prototype.slice.call(from));
+};
+Object.defineProperty(exports, "__esModule", { value: true });
+var react_native_1 = require("react-native");
+// @ts-ignore
+var resolveAssetSource = require("react-native/Libraries/Image/resolveAssetSource");
+var interfaces_1 = require("./interfaces");
+var TrackPlayer = react_native_1.NativeModules.TrackPlayerModule;
+var emitter = react_native_1.Platform.OS !== 'android' ? new react_native_1.NativeEventEmitter(TrackPlayer) : react_native_1.DeviceEventEmitter;
+var isSetupedPlayer = false;
+// MARK: - Helpers
+function resolveImportedPath(path) {
+    if (!path)
+        return undefined;
+    return resolveAssetSource(path) || path;
+}
+// MARK: - General API
+function setupPlayer(options) {
+    if (options === void 0) { options = {}; }
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            isSetupedPlayer = true;
+            return [2 /*return*/, TrackPlayer.setupPlayer(options || {})];
+        });
+    });
+}
+function destroy() {
+    isSetupedPlayer = false;
+    return TrackPlayer.destroy();
+}
+function registerPlaybackService(factory) {
+    if (react_native_1.Platform.OS === 'android') {
+        // Registers the headless task
+        react_native_1.AppRegistry.registerHeadlessTask('TrackPlayer', factory);
+    }
+    else {
+        // Initializes and runs the service in the next tick
+        setImmediate(factory());
+    }
+}
+// eslint-disable-next-line @typescript-eslint/no-explicit-any
+function addEventListener(event, listener) {
+    return emitter.addListener(event, listener);
+}
+// MARK: - Queue API
+function add(tracks, insertBeforeIndex) {
+    return __awaiter(this, void 0, void 0, function () {
+        var i;
+        return __generator(this, function (_a) {
+            // Clone the array before modifying it
+            if (Array.isArray(tracks)) {
+                tracks = __spreadArray([], tracks, true);
+            }
+            else {
+                tracks = [tracks];
+            }
+            if (tracks.length < 1)
+                return [2 /*return*/];
+            for (i = 0; i < tracks.length; i++) {
+                // Clone the object before modifying it
+                tracks[i] = __assign({}, tracks[i]);
+                // Resolve the URLs
+                tracks[i].url = resolveImportedPath(tracks[i].url);
+                tracks[i].artwork = resolveImportedPath(tracks[i].artwork);
+            }
+            // Note: we must be careful about passing nulls to non nullable parameters on Android.
+            return [2 /*return*/, TrackPlayer.add(tracks, insertBeforeIndex === undefined ? -1 : insertBeforeIndex)];
+        });
+    });
+}
+function remove(tracks) {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            if (!isSetupedPlayer)
+                return [2 /*return*/, Promise.resolve()];
+            if (!Array.isArray(tracks)) {
+                tracks = [tracks];
+            }
+            return [2 /*return*/, TrackPlayer.remove(tracks)];
+        });
+    });
+}
+function removeUpcomingTracks() {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            if (!isSetupedPlayer)
+                return [2 /*return*/, Promise.resolve()];
+            return [2 /*return*/, TrackPlayer.removeUpcomingTracks()];
+        });
+    });
+}
+function skip(trackIndex) {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            if (!isSetupedPlayer)
+                return [2 /*return*/, Promise.resolve()];
+            return [2 /*return*/, TrackPlayer.skip(trackIndex)];
+        });
+    });
+}
+function skipToNext() {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            if (!isSetupedPlayer)
+                return [2 /*return*/, Promise.resolve()];
+            return [2 /*return*/, TrackPlayer.skipToNext()];
+        });
+    });
+}
+function skipToPrevious() {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            if (!isSetupedPlayer)
+                return [2 /*return*/, Promise.resolve()];
+            return [2 /*return*/, TrackPlayer.skipToPrevious()];
+        });
+    });
+}
+// MARK: - Control Center / Notifications API
+function updateOptions(options) {
+    if (options === void 0) { options = {}; }
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            options = __assign({}, options);
+            // Resolve the asset for each icon
+            options.icon = resolveImportedPath(options.icon);
+            options.playIcon = resolveImportedPath(options.playIcon);
+            options.pauseIcon = resolveImportedPath(options.pauseIcon);
+            options.stopIcon = resolveImportedPath(options.stopIcon);
+            options.previousIcon = resolveImportedPath(options.previousIcon);
+            options.nextIcon = resolveImportedPath(options.nextIcon);
+            options.rewindIcon = resolveImportedPath(options.rewindIcon);
+            options.forwardIcon = resolveImportedPath(options.forwardIcon);
+            return [2 /*return*/, TrackPlayer.updateOptions(options)];
+        });
+    });
+}
+function updateMetadataForTrack(trackIndex, metadata) {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            if (!isSetupedPlayer)
+                return [2 /*return*/, Promise.resolve()
+                    // Clone the object before modifying it
+                ];
+            // Clone the object before modifying it
+            metadata = Object.assign({}, metadata);
+            // Resolve the artwork URL
+            metadata.artwork = resolveImportedPath(metadata.artwork);
+            return [2 /*return*/, TrackPlayer.updateMetadataForTrack(trackIndex, metadata)];
+        });
+    });
+}
+function clearNowPlayingMetadata() {
+    if (!isSetupedPlayer)
+        return Promise.resolve();
+    return TrackPlayer.clearNowPlayingMetadata();
+}
+function updateNowPlayingMetadata(metadata, playing) {
+    if (!isSetupedPlayer)
+        return Promise.resolve();
+    // Clone the object before modifying it
+    metadata = Object.assign({}, metadata);
+    // Resolve the artwork URL
+    metadata.artwork = resolveImportedPath(metadata.artwork);
+    return TrackPlayer.updateNowPlayingMetadata(metadata, playing);
+}
+function updateNowPlayingTitles(duration, title, artist, album) {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            return [2 /*return*/, TrackPlayer.updateNowPlayingTitles(duration, title, artist, album)];
+        });
+    });
+}
+// MARK: - Player API
+function reset() {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            return [2 /*return*/, TrackPlayer.reset()];
+        });
+    });
+}
+function play() {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            if (!isSetupedPlayer)
+                return [2 /*return*/, Promise.resolve()];
+            return [2 /*return*/, TrackPlayer.play()];
+        });
+    });
+}
+function pause() {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            if (!isSetupedPlayer)
+                return [2 /*return*/, Promise.resolve()];
+            return [2 /*return*/, TrackPlayer.pause()];
+        });
+    });
+}
+function stop() {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            if (!isSetupedPlayer)
+                return [2 /*return*/, Promise.resolve()];
+            return [2 /*return*/, TrackPlayer.stop()];
+        });
+    });
+}
+function seekTo(position) {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            if (!isSetupedPlayer)
+                return [2 /*return*/, Promise.resolve()];
+            return [2 /*return*/, TrackPlayer.seekTo(position)];
+        });
+    });
+}
+function setVolume(level) {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            if (!isSetupedPlayer)
+                return [2 /*return*/, Promise.resolve()];
+            return [2 /*return*/, TrackPlayer.setVolume(level)];
+        });
+    });
+}
+function setRate(rate) {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            if (!isSetupedPlayer)
+                return [2 /*return*/, Promise.resolve()];
+            return [2 /*return*/, TrackPlayer.setRate(rate)];
+        });
+    });
+}
+function setRepeatMode(mode) {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            return [2 /*return*/, TrackPlayer.setRepeatMode(mode)];
+        });
+    });
+}
+// MARK: - Getters
+function getVolume() {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            return [2 /*return*/, TrackPlayer.getVolume()];
+        });
+    });
+}
+function getRate() {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            if (!isSetupedPlayer)
+                return [2 /*return*/, Promise.resolve(0)];
+            return [2 /*return*/, TrackPlayer.getRate()];
+        });
+    });
+}
+function getTrack(trackIndex) {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            if (!isSetupedPlayer)
+                return [2 /*return*/, Promise.resolve(null)];
+            return [2 /*return*/, TrackPlayer.getTrack(trackIndex)];
+        });
+    });
+}
+function getQueue() {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            if (!isSetupedPlayer)
+                return [2 /*return*/, Promise.resolve([])];
+            return [2 /*return*/, TrackPlayer.getQueue()];
+        });
+    });
+}
+function getCurrentTrack() {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            if (!isSetupedPlayer)
+                return [2 /*return*/, Promise.resolve(-1)];
+            return [2 /*return*/, TrackPlayer.getCurrentTrack()];
+        });
+    });
+}
+function getDuration() {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            switch (_a.label) {
+                case 0:
+                    if (!isSetupedPlayer)
+                        return [2 /*return*/, Promise.resolve(0)];
+                    return [4 /*yield*/, TrackPlayer.getDuration()];
+                case 1: return [2 /*return*/, (_a.sent()) / 1000];
+            }
+        });
+    });
+}
+function getBufferedPosition() {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            switch (_a.label) {
+                case 0:
+                    if (!isSetupedPlayer)
+                        return [2 /*return*/, Promise.resolve(0)];
+                    return [4 /*yield*/, TrackPlayer.getBufferedPosition()];
+                case 1: return [2 /*return*/, (_a.sent()) / 1000];
+            }
+        });
+    });
+}
+function getPosition() {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            switch (_a.label) {
+                case 0:
+                    if (!isSetupedPlayer)
+                        return [2 /*return*/, Promise.resolve(0)];
+                    return [4 /*yield*/, TrackPlayer.getPosition()];
+                case 1: return [2 /*return*/, (_a.sent()) / 1000];
+            }
+        });
+    });
+}
+function getState() {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            if (!isSetupedPlayer)
+                return [2 /*return*/, Promise.resolve(interfaces_1.State.None)];
+            return [2 /*return*/, TrackPlayer.getState()];
+        });
+    });
+}
+function getRepeatMode() {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            if (!isSetupedPlayer)
+                return [2 /*return*/, Promise.resolve(interfaces_1.RepeatMode.Off)];
+            return [2 /*return*/, TrackPlayer.getRepeatMode()];
+        });
+    });
+}
+function isCached(url) {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            if (!isSetupedPlayer)
+                return [2 /*return*/, false];
+            return [2 /*return*/, TrackPlayer.isCached(url)];
+        });
+    });
+}
+function getCacheSize() {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            if (!isSetupedPlayer)
+                return [2 /*return*/, 0];
+            return [2 /*return*/, TrackPlayer.getCacheSize()];
+        });
+    });
+}
+function clearCache() {
+    return __awaiter(this, void 0, void 0, function () {
+        return __generator(this, function (_a) {
+            if (!isSetupedPlayer)
+                return [2 /*return*/];
+            return [2 /*return*/, TrackPlayer.clearCache()];
+        });
+    });
+}
+exports.default = {
+    // MARK: - General API
+    setupPlayer: setupPlayer,
+    destroy: destroy,
+    registerPlaybackService: registerPlaybackService,
+    addEventListener: addEventListener,
+    // MARK: - Queue API
+    add: add,
+    remove: remove,
+    removeUpcomingTracks: removeUpcomingTracks,
+    skip: skip,
+    skipToNext: skipToNext,
+    skipToPrevious: skipToPrevious,
+    // MARK: - Control Center / Notifications API
+    updateOptions: updateOptions,
+    updateMetadataForTrack: updateMetadataForTrack,
+    clearNowPlayingMetadata: clearNowPlayingMetadata,
+    updateNowPlayingMetadata: updateNowPlayingMetadata,
+    updateNowPlayingTitles: updateNowPlayingTitles,
+    // MARK: - Player API
+    reset: reset,
+    play: play,
+    pause: pause,
+    stop: stop,
+    seekTo: seekTo,
+    setVolume: setVolume,
+    setRate: setRate,
+    setRepeatMode: setRepeatMode,
+    // MARK: - Getters
+    getVolume: getVolume,
+    getRate: getRate,
+    getTrack: getTrack,
+    getQueue: getQueue,
+    getCurrentTrack: getCurrentTrack,
+    getDuration: getDuration,
+    getBufferedPosition: getBufferedPosition,
+    getPosition: getPosition,
+    getState: getState,
+    getRepeatMode: getRepeatMode,
+    isCached: isCached,
+    getCacheSize: getCacheSize,
+    clearCache: clearCache
+};
```
<!-- END RNTP-PATCH -->

---

## 附录 C：签名 keystore（Base64）

- 文件：`carwith-test2.keystore`
- alias：`carwith`
- store password：`carwith2026`
- key password：`carwith2026`
- keystore SHA-256：`b82ed8dbff2ba5e07e394042eb41cb643ea4c017be8df5d64f3315c827d45603`
- 证书 SHA-256：`80653a4040c7e3e87004c3524938b86534e5b61f0a90742e93573871542ccb13`

3.2 的提取脚本会自动 Base64 解码。手工解码：

```bash
base64 -d keystore.b64 > carwith-test2.keystore
sha256sum carwith-test2.keystore
# b82ed8dbff2ba5e07e394042eb41cb643ea4c017be8df5d64f3315c827d45603
```

<!-- BEGIN KEYSTORE-B64 -->
```text
MIIKNgIBAzCCCeAGCSqGSIb3DQEHAaCCCdEEggnNMIIJyTCCBbAGCSqGSIb3DQEHAaCCBaEEggWd
MIIFmTCCBZUGCyqGSIb3DQEMCgECoIIFQDCCBTwwZgYJKoZIhvcNAQUNMFkwOAYJKoZIhvcNAQUM
MCsEFFUHO3DW5zJy8vUWalCw9AOFi7uKAgInEAIBIDAMBggqhkiG9w0CCQUAMB0GCWCGSAFlAwQB
KgQQhaOUVPmPc9/AY2AfuolhpgSCBNDuYOuG3wnu2V7AYZ1d6eSDIybNqRioKQylgoobg7BPjvDQ
f4DJaREzqePPmEpPqB0UoaCAD0e6wdYoynwj9VGp2qcIKhgXxhHqZX7hEu/MVVD3yitjdYjlMBD7
RSghTh1eZtkJ5k+Y7X2FHov6q/h+spWcq4Ibq6Zx9KRBfWOilcCtb9cs6EvBfLUZO0yRk7XA7Ko3
DPsL+lOBnzWV31YqmyggC4WIF3d72qjeGoegtOn6dduyufBjoxVld/I+7xzY48B8tjfRbTYfb7lO
Hn6Y+/vlaRN+dIfd8X4TERjYQsRWOHsGmIkszqEDrKBB41Imlbth/Q18E2i3x2y1QIJUBLM58dA7
c1aM4s46sNA1xm6cVwpDBZ4AgHWN2V4mKhyZdsveok/hjiJl0XJpyWN7xYuqxFLrNv73KI073lmw
DU6LRIYO0lqoZooGYsX/mq8zG0DJvP/YQlgcyMPiW74v/9gqD3qubZ1jDW6Mb/vO8KI/VFxOOiga
aUC5R6iy4rwQqQZXH26PolbqNFH+/lDkUuLrYe3KsfQadLpFphCbYRvZsW/dnfAgRUZWf5J/swET
CKYUc9rWkejZBFqz3ZZccSawK4ybi5U9ajxhfKBeTQIgs6d51ydOpbDT/xBOsuTmvJsUCTNlRJx6
ICu7/+98UXibT3DOReHlEvLRw9Qodnj2AwyQippzGlFxLJwIF8tiUVGzUqDOjtlF++nBKPCCOyHX
IMhE6MnJ7z1rSq1vgKbB8UNTaNGbxNQA5cmWnfN/m4taaPcMX8EXEnUSe7x8/CKjk87rRyZEV+KY
NsDTKiAVK29GB7ayc+QLRcaQ+FOGMw1kjwR95h7Argn5rlpzm1k6MN8QRZ6MFfzYKjTlw7aMEiI+
nRqjzeGBAiKqS3uqJhwwrzKzGQxX8+jN/Hd40DJlJMEQixbDsQiy0dLagFMfrdHM74W3RjXTrlzO
rr1ef8BrmZ+oQZ1ZzwjQCyXd5w/i0QkIgj01fvDDtbz1Ho/3b2BsSKoR2MC6+jwPu7YKHI9WY05l
XlZrv3a+xBLICucbSQAyFxGwEdjImNZT3DyFxXpi4IACJj79R171+pd7eJMD1bhA34Tsmim8CitX
UsktKtDsKoF4lCxU3QuEIiBDzEfyz5Gl7TkyUXMbM8H0Ys2CGsryjNBL1ZElTTtjBrNefqWBjGm1
IFFmFxANgTeinqP0dk/SRTPSn9L2QwEjsdHwStUhJo6+18bjIiaBObKdH+2aEQo2GbfgUeSLv6WL
odK78mdgOoZMWXfIcyy2kTHtsdIIMz8khMSf3E9KePkDU4dxhXllFreyNqa/8Mg81SVw/AG9dzin
zNLq7PCOjek1L2tjkC/4cvQwg05FsQ/qXXZPgFoiZUtMsYN5jwzaH0EoEF4ZBRvJwjy53LU45zcz
pHx9bCPWyU793EBXGUHiYu5TsaUiy2E0OxGj968hDWX+jc/pA+1OAfiON4111/SvqkC5XOhyxZ28
xm50TIZaNVaaefiQ0C/I901uw6v3tJC7RmppGSXR3EMiUFzsMKzj+EIZRm4S1Xwn2mddtiOl/H2P
cL1jftsCBiv1abAdTDcj1wvSEiP1jfUjXE7MiN8WqiYikgCv3p/l/61KIzS0Mwuw8fKXLmhfFNLa
9jFCMB0GCSqGSIb3DQEJFDEQHg4AYwBhAHIAdwBpAHQAaDAhBgkqhkiG9w0BCRUxFAQSVGltZSAx
Nzk2MDA2OTgyMDc2MIIEEQYJKoZIhvcNAQcGoIIEAjCCA/4CAQAwggP3BgkqhkiG9w0BBwEwZgYJ
KoZIhvcNAQUNMFkwOAYJKoZIhvcNAQUMMCsEFIbwEw5y3vb8xMWVZU64yM5mfDX2AgInEAIBIDAM
BggqhkiG9w0CCQUAMB0GCWCGSAFlAwQBKgQQB2Apqrkv2dDbo4gJNU9BmICCA4CAp9acFMGoq8u8
6pw2dR7dqWILLKPhcxyXhJ60JAFzINdEdUf6Q1YQ92Xz7stPnhlXSoJ383fuCia/9aNZnv0yN0ai
xg81qHxuSKCD0hvnARQJZiD3ENG4Uw3nf9g4t/Z7gmsag427Kzsde+G8Ri7SbuSF9CUs3HmDYl6H
qlGuGEgNMNa2pZ5rC1zAYajVNwh7qzH3/+SYzlf9cZMrL0FeAezXEKR8Ini1Z/2MHcRB3WOf1OO1
kXYkDnR+ikZlvzYxpM+1gLpSebMIj0a2kbyum8L/4q/7YQkS85z1Z+czpf6oUGimo7QCi70v4GJC
4LCqE3WK4zUj0wzmX8B8a6NcAfp7CDPgsSeXSkAmxfc4QlBahIYqsg/Uyp25AlZvMXr9hDpJnm97
uOLMaJJXSaaIXLOOd1r2mk0TYp4BrT2/FjHw4e39hB1/GxRXRx36NbJXDqGhbpsyxcVw90F6IGcN
CE1xdW2i7hycB78SA0UIlva/xQUZyZ0YCHMwkE4KrpInejU3VFyyuUZehE1xqo6ye5vDJPPsyWI3
LjvqXnVOOEIygVi4kPEaGjLL8N5lseaUqq0roAi03Fl8cpjqK1mydFjz5JbIYC+UZWRfDcE3Mfi9
A3R9MzspZwqTIjxa3rLMPzAB/CNY+6Sn1b7le/J2ipnZdT7k2JJ1s84q4ekwYa4m/xNS+IUBECAI
HUcOOJvl2dyfEJ8D+CMWmqPSAjS76pv09Ids9QKXTcUg+/kj/57QKHsja2tg334CRFAwR25eNrZs
gzzb58ONcGO5Aqbq5kQOpsPfjjdPkBafdwN8/7pbSDzTYLF8LRdiZQHXJeUoNZbRri4muvBpjRYB
iyL9zsns3FqYuUR1sK8e24RHViyI+j76y8rJNVBHGSH2vS9Pi1Mp2FkUrse6ZuwYNiTzTNzLXGU7
Nemnd7HIl5mHoBnqLAJZrOnoEZ1BUTOBW6j1xtCtoexcyk/TP3bWOb/iW6+1wk+EAhjDaJXwLF2a
TTp224VfloWk50IQP+Odh/zk2xjhLYG160MihScMbdnJJ59eo1+/+93p48xw0Ha0C1pLkjwrcDpD
r6deHKjMm1zXc6pXM2CZLV3OO+XLbaeJxlnSPlgpndssDSG9fhjV5sfqFHv0MNSK6Iv4C6xgIfoI
LeAFP43j5wIrbc+cItwHHxVXlMuu+884VNl5Q498yDBNMDEwDQYJYIZIAWUDBAIBBQAEIIDROwSn
Jbt/wxmOGPal/Nrdhu2EBlGWoFyMbzzNPjTOBBQ9S3F9kfLxcerQQ0rP2pAtyJgFrwICJxA=
```
<!-- END KEYSTORE-B64 -->

---

## 附录 D：verify-apk.sh

校验包名、版本、targetSdk、ABI、FGS 权限、证书、Manifest 组件开关（Kuwo/QQ）、`MainActivity` 无 `screenOrientation`、Kuwo `EntryActivity` alias、`ProviderService` 启用/禁用和关键代码标记（含 06a 的 `warm state=PAUSED` / `onSearch query=`，以及 06b 的 `cn.kuwo.service.remote.ProviderService` / `IAutoSdkAidlInterface` / `kwService` 标记）。默认校验 Kuwo 投影版；第二个参数传 `qq` 校验 QQ 五栏版。

<!-- BEGIN VERIFY-SCRIPT -->
```bash
#!/usr/bin/env bash
#
# Sanity-check a CarWith release APK against the v26.12.06k (kuwo) /
# v26.12.06l (qq) reference builds.
# Usage: bash verify-apk.sh /path/to/app-release.apk [kuwo|qq]
#
# kuwo (default): projection flavour, package cn.kuwo.player  -> v26.12.06k
# qq            : five-column flavour, package com.tencent.qqmusic -> v26.12.06l
#
# Note: a rebuild is NOT byte-identical (APK timestamps / zip ordering), so
# this checks identity of package, version, ABI, signature, manifest
# components and code markers instead of comparing the whole-file SHA-256.
set -euo pipefail

APK="${1:?usage: verify-apk.sh <apk> [kuwo|qq]}"
FLAVOUR="${2:-kuwo}"
ANDROID_HOME="${ANDROID_HOME:-/opt/android-sdk}"
BUILD_TOOLS="${BUILD_TOOLS:-$(ls -d "$ANDROID_HOME"/build-tools/* 2>/dev/null | sort -V | tail -1)}"
# build-tools 35 ships aapt2 only; older SDKs ship aapt. Support both.
if [ -x "$BUILD_TOOLS/aapt" ]; then
  AAPT="$BUILD_TOOLS/aapt"
  AAPT_FAMILY="aapt"
elif [ -x "$BUILD_TOOLS/aapt2" ]; then
  AAPT="$BUILD_TOOLS/aapt2"
  AAPT_FAMILY="aapt2"
else
  echo "FAIL: neither aapt nor aapt2 found in $BUILD_TOOLS" >&2
  exit 1
fi
APKSIGNER="$BUILD_TOOLS/apksigner"
EXPECTED_CERT="${EXPECTED_CERT:-80653a4040c7e3e87004c3524938b86534e5b61f0a90742e93573871542ccb13}"

case "$FLAVOUR" in
  kuwo) EXPECTED_PACKAGE="${EXPECTED_PACKAGE:-cn.kuwo.player}" ;;
  qq)   EXPECTED_PACKAGE="${EXPECTED_PACKAGE:-com.tencent.qqmusic}" ;;
  *) echo "unknown flavour: $FLAVOUR (use kuwo or qq)" >&2; exit 2 ;;
esac

fail() { echo "FAIL: $*" >&2; exit 1; }

dump_tree() { # dump_tree <apk>
  if [ "$AAPT_FAMILY" = "aapt2" ]; then
    "$AAPT" dump xmltree --file AndroidManifest.xml "$1"
  else
    "$AAPT" dump xmltree "$1" AndroidManifest.xml
  fi
}

[ -f "$APK" ] || fail "APK not found: $APK"
[ -x "$AAPT" ] || fail "aapt/aapt2 not found: $AAPT"
[ -x "$APKSIGNER" ] || fail "apksigner not found: $APKSIGNER"

echo "==> badging ($FLAVOUR)"
BADGING="$("$AAPT" dump badging "$APK")"
echo "$BADGING" | head -3
grep -q "package: name='$EXPECTED_PACKAGE' versionCode='261128' versionName='26.11.28'" <<<"$BADGING" \
  || fail "package/version mismatch"
grep -q "targetSdkVersion:'29'" <<<"$BADGING" || fail "targetSdkVersion != 29"
grep -q "native-code: 'arm64-v8a'" <<<"$BADGING" || fail "not arm64-v8a"
grep -q "application-label:'LX-X Music'" <<<"$BADGING" || fail "application label changed"

echo "==> permissions"
PERMS="$("$AAPT" dump permissions "$APK")"
for p in FOREGROUND_SERVICE_SPECIAL_USE FOREGROUND_SERVICE_MEDIA_PLAYBACK; do
  grep -q "android.permission.$p" <<<"$PERMS" || fail "missing permission $p"
done

echo "==> signature"
CERTS="$("$APKSIGNER" verify --print-certs "$APK")"
echo "$CERTS" | grep -E "Signer #1 certificate (DN|SHA-256 digest)"
CERT="$(echo "$CERTS" | sed -n 's/.*SHA-256 digest: //p' | head -1)"
[ "$CERT" = "$EXPECTED_CERT" ] || fail "signature mismatch: $CERT (expected $EXPECTED_CERT; use the bundled keystore for the same signature)"

echo "==> ABI contents"
LIST="$(unzip -l "$APK")"
echo "$LIST" | grep 'lib/' | awk '{print $4}' | cut -d/ -f2 | sort -u
grep -q 'lib/arm64-v8a/' <<<"$LIST" || fail "no arm64-v8a libs"
if grep -qE 'lib/(armeabi-v7a|x86|x86_64)/' <<<"$LIST"; then
  fail "unexpected extra ABI"
fi

echo "==> manifest components"
TREE="$(dump_tree "$APK")"

component_enabled() {   # component_enabled <class> <0x0|0xffffffff>
  echo "$TREE" | grep -A3 "android:name(0x01010003)=\"$1\"" \
    | grep -q "android:enabled(0x0101000e)=(type 0x12)$2"
}

for comp in \
  "com.lxwalnut.music.mobile.carwith.CarWithEntryActivity" \
  "com.lxwalnut.music.mobile.carwith.KeepAliveService" \
  "com.lxwalnut.music.mobile.carwith.CarWithHeadlessService" \
  "com.lxwalnut.music.mobile.carwith.VoiceCommandReceiver" \
  "com.lxwalnut.music.mobile.carwith.CarWithMediaButtonReceiver" \
  "com.lxwalnut.music.mobile.carwith.CarWithMediaBrowserService" \
  "com.lxwalnut.music.mobile.carwith.CarWithLogReceiver" \
  "com.lxwalnut.music.mobile.MainActivity"; do
  grep -q "$comp" <<<"$TREE" || fail "missing component: $comp"
done
component_enabled "com.lxwalnut.music.mobile.carwith.CarWithEntryActivity" 0xffffffff \
  || fail "CarWithEntryActivity should be enabled"
component_enabled "com.lxwalnut.music.mobile.carwith.KeepAliveService" 0xffffffff \
  || fail "KeepAliveService should be enabled"
component_enabled "com.lxwalnut.music.mobile.carwith.CarWithHeadlessService" 0xffffffff \
  || fail "CarWithHeadlessService should be enabled"
component_enabled "com.lxwalnut.music.mobile.carwith.CarWithMediaBrowserService" 0xffffffff \
  || fail "CarWithMediaBrowserService should be enabled"
grep -q "android.media.browse.MediaBrowserService" <<<"$TREE" \
  || fail "missing MediaBrowserService intent filter"
grep -q "com.lxwalnut.music.mobile.carwith.LOG" <<<"$TREE" \
  || fail "missing carwith.LOG log-relay filter"

if [ "$FLAVOUR" = "kuwo" ]; then
  # The app keeps its native orientation; CarWith rotates the projected screen.
  if grep -A8 "android:name(0x01010003)=\"com.lxwalnut.music.mobile.MainActivity\"" <<<"$TREE" \
    | grep -q "android:screenOrientation"; then
    fail "MainActivity must not force an orientation"
  fi
  grep -q "android:scheme(0x01010027)=\"kuwo\"" <<<"$TREE" || fail "missing kuwo scheme"
  grep -q "android:scheme(0x01010027)=\"kwmusic\"" <<<"$TREE" || fail "missing kwmusic scheme"
  grep -q "android:scheme(0x01010027)=\"com.kuwo.kwmusic.kwmusicForKwsing\"" <<<"$TREE" \
    || fail "missing kuwo kwsing scheme"
  grep -q "cn.kuwo.player.imcs.action.MUSIC_CONTROL" <<<"$TREE" \
    || fail "missing Kuwo MUSIC_CONTROL receiver action"
  grep -q "android:name(0x01010003)=\"cn.kuwo.player.activities.MainActivity\"" <<<"$TREE" \
    || fail "missing Kuwo MainActivity alias"
  component_enabled "cn.kuwo.player.activities.MainActivity" 0xffffffff \
    || fail "Kuwo MainActivity alias should be enabled"
  grep -q "android:name(0x01010003)=\"cn.kuwo.player.activities.EntryActivity\"" <<<"$TREE" \
    || fail "missing Kuwo EntryActivity alias"
  component_enabled "cn.kuwo.player.activities.EntryActivity" 0xffffffff \
    || fail "Kuwo EntryActivity alias should be enabled"
  grep -q "android.intent.action.SEARCH" <<<"$TREE" || fail "missing SEARCH receiver action"
  component_enabled "cn.kuwo.mod.car.HapBindReceiver" 0xffffffff \
    || fail "Kuwo HapBindReceiver should be enabled"
  grep -q "android:name(0x01010003)=\"HAP_BIND\"" <<<"$TREE" || fail "missing HAP_BIND filter"
  # XiaoAi's car music plugin binds Kuwo's private music-box service; without
  # it the assistant logs 绑定音乐盒后台服务失败 and never plays.
  grep -q "android:name(0x01010003)=\"cn.kuwo.service.remote.ProviderService\"" <<<"$TREE" \
    || fail "missing Kuwo ProviderService declaration"
  component_enabled "cn.kuwo.service.remote.ProviderService" 0xffffffff \
    || fail "Kuwo ProviderService should be enabled in kuwo build"
  grep -q "cn.kuwo.kwmusicauto.action.STARTAPP" <<<"$TREE" \
    || fail "missing Kuwo STARTAPP filter"
  # 06h: unlike 06g, the kuwo music-box open actions are advertised on an
  # ACTIVITY (the entry alias), exactly like the real cn.kuwo.player manifest.
  # Without an activity match, an implicit STARTAPP resolves to nothing and
  # XiaoAi's card tap is silently dropped.
  ALIAS_BLOCK="$(grep -A50 "android:name(0x01010003)=\"cn.kuwo.player.activities.EntryActivity\"" <<<"$TREE")"
  for act in STARTAPP SEARCH_MUSIC PLAY_MUSIC PREFETCH_MUSIC PLAY_INSERT_MUSIC PLAY_ALL_MUSIC; do
    grep -q "cn.kuwo.kwmusicauto.action.$act" <<<"$ALIAS_BLOCK" \
      || fail "kuwo entry alias must advertise cn.kuwo.kwmusicauto.action.$act on an activity"
  done
  for scheme in kuwomusic kwapp kwurl kwunionlogin; do
    grep -q "android:scheme(0x01010027)=\"$scheme\"" <<<"$ALIAS_BLOCK" \
      || fail "kuwo entry alias must advertise the $scheme scheme"
  done
  # The alias must not add a second launcher icon.
  grep -q "android.intent.category.LAUNCHER" <<<"$ALIAS_BLOCK" \
    && fail "kuwo entry alias must not carry the LAUNCHER category"
  true
  # QQ private protocol must be off in the projection build.
  component_enabled "com.lxwalnut.music.mobile.carwith.QQApiService" 0x0 \
    || fail "QQApiService should be disabled in kuwo build"
  for alias in \
    "com.tencent.qqmusic.third.DispacherActivityForThird" \
    "com.tencent.qqmusic.activity.AppStarterActivity" \
    "com.tencent.qqmusic.activity.SearchActivity"; do
    component_enabled "$alias" 0x0 || fail "$alias should be disabled in kuwo build"
  done
else
  for comp in \
    "com.tencent.qqmusic.third.DispacherActivityForThird" \
    "com.tencent.qqmusic.activity.AppStarterActivity" \
    "com.tencent.qqmusic.activity.SearchActivity"; do
    component_enabled "$comp" 0xffffffff || fail "QQ alias disabled: $comp"
  done
  component_enabled "com.lxwalnut.music.mobile.carwith.QQApiService" 0xffffffff \
    || fail "QQApiService should be enabled in qq build"
  grep -q "com.tencent.qqmusic.third.api.QQMusicApiService" <<<"$TREE" \
    || fail "missing QQMusicApiService action"
  if grep -A8 "android:name(0x01010003)=\"com.lxwalnut.music.mobile.MainActivity\"" <<<"$TREE" \
    | grep -q "android:screenOrientation"; then
    fail "MainActivity must not force an orientation"
  fi
  component_enabled "cn.kuwo.player.activities.MainActivity" 0x0 \
    || fail "Kuwo MainActivity alias should be disabled in qq build"
  component_enabled "cn.kuwo.player.activities.EntryActivity" 0x0 \
    || fail "Kuwo EntryActivity alias should be disabled in qq build"
  component_enabled "cn.kuwo.mod.car.HapBindReceiver" 0x0 \
    || fail "Kuwo HapBindReceiver should be disabled in qq build"
  component_enabled "cn.kuwo.service.remote.ProviderService" 0x0 \
    || fail "Kuwo ProviderService should be disabled in qq build"
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "==> code markers (Hermes bundle)"
unzip -p "$APK" assets/index.android.bundle > "$TMP/bundle"
for marker in "ensurePlayerReady" "silent start, retry player" "CarWithReconnect" \
              "ready check failed" "setupPlayer timeout" "playKeyword" "warmPlayer" \
              "ActiveWindowChanged"; do
  grep -a -q "$marker" "$TMP/bundle" || fail "missing JS marker: $marker"
done

echo "==> code markers (dex)"
unzip -o -q "$APK" 'classes*.dex' -d "$TMP/dex"
cat "$TMP"/dex/classes*.dex > "$TMP/dex.bin"
for marker in "isPlayerReady" "serviceAlive" "warm player service" \
              "stale binder unusable" "MEDIA_BUTTON_COLD" "cold key code=" \
              "warm state=PAUSED" "playback state=" "onSearch query=" \
              "CarWithMediaBrowserService" "CarWithLogReceiver" \
              "com.lxwalnut.music.mobile.carwith.LOG"; do
  grep -a -q "$marker" "$TMP/dex.bin" || fail "missing native marker: $marker"
done

if [ "$FLAVOUR" = "kuwo" ]; then
  # ActiveWindowChanged is 06e and kuwo-only on the native side: R8 folds the
  # BuildConfig.CARWITH_KUWO branch away, so it lives only in the kuwo dex.
  grep -a -q "ActiveWindowChanged" "$TMP/dex.bin" \
    || fail "missing kuwo window-size native marker: ActiveWindowChanged"
  for marker in "HAP bind action=" "activity intent " "activity search" "carwithKuwo" \
                "cn.kuwo.mod.car.HapBindReceiver" "warm session for launch" \
                "cn.kuwo.service.remote.ProviderService" \
                "cn.kuwo.player.sdk.IAutoSdkAidlInterface" "kwService"; do
    grep -a -q "$marker" "$TMP/dex.bin" || fail "missing kuwo native marker: $marker"
  done
  grep -a -q "kuwo projection" "$TMP/bundle" || fail "missing kuwo projection JS marker"
  # 06f: CarWith theme-follow (car day/night + sunrise/sunset), kuwo only.
  for marker in "CarWithConnected" "followCarWithTheme" "followSunTheme" \
                "@lx_sun_location" "getCarWithState"; do
    grep -a -q "$marker" "$TMP/bundle" || fail "missing kuwo theme-follow JS marker: $marker"
  done
  for marker in "CarWith display up night=" "getCarWithState"; do
    grep -a -q "$marker" "$TMP/dex.bin" || fail "missing kuwo theme-follow native marker: $marker"
  done
  # 06g: tapping the app row ("LX-X Music >") in XiaoAi's phone music card has
  # to open the app. Kuwo only: the markers live in the kuwo music-box service
  # and in the kuwo-gated entry-activity branches.
  for marker in "intent STARTAPP open player UI" "warm session for explicit entry"; do
    grep -a -q "$marker" "$TMP/dex.bin" || fail "missing kuwo card-tap native marker: $marker"
  done
  # 06h: the same tap now arrives as a resolvable activity intent (music-box
  # action or kuwo-scheme link), handled by the kuwo-gated entry branches.
  for marker in "kuwo box action" "kuwo family link"; do
    grep -a -q "$marker" "$TMP/dex.bin" || fail "missing kuwo card-tap activity marker: $marker"
  done
  # 06i: the music-box service's ongoing 车载语音点歌 notification has to go away
  # with the keep-alive exit, so the service now leaves its foreground state.
  for marker in "idle exit: remove foreground notification" "remove foreground notification"; do
    grep -a -q "$marker" "$TMP/dex.bin" || fail "missing kuwo idle-exit marker: $marker"
  done
  # 06j: word-sync (AMLYRC/YRC) stamps and negative credit stamps are flattened
  # before they reach CarWith's lyric page. JS-only; the runtime gate is
  # isCarWithKuwo(), so a rebuilt QQ bundle contains the code but never runs it.
  # console.log is stripped from release bundles (babel transform-remove-console),
  # so the field marker is the carWithLog() string, which survives as a literal.
  for marker in "word_lyric_flattened" "toPlainTimedLyric"; do
    grep -a -q "$marker" "$TMP/bundle" || fail "missing kuwo lyric-flatten JS marker: $marker"
  done
  # 06k: a word-sync line that only mirrors a plain timed line is dropped (the
  # car repeated the current line), and an unreadable credit stamp keeps its text
  # without the stamp. Hermes keeps the regex sources verbatim, and the new log
  # line count is a plain string literal - all three are 06k-only.
  for marker in '\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]' ' lines='; do
    grep -a -q -F "$marker" "$TMP/bundle" || fail "missing kuwo lyric-dedup JS marker: $marker"
  done
  grep -a -q "carwithKuwo" "$TMP/bundle" \
    || fail "missing carwithKuwo JS flavour gate in bundle"
else
  for marker in "QQApiService" "com.tencent.qqmusic"; do
    grep -a -q "$marker" "$TMP/dex.bin" || fail "missing qq native marker: $marker"
  done
  # 06l: the lyric flattener is no longer kuwo-gated. Both CarWith flavours read
  # the same LX-X Music lyric data, so the QQ five-column build now flattens word-sync
  # stamps too. Up to v26.12.06c the QQ bundle only had the 06a pad-the-fraction path,
  # so all four markers below are 06l-only. console.log is stripped from release
  # bundles, hence the carWithLog() string, the exported helper name, the regex source
  # Hermes keeps verbatim, and the new "flavour=" field in the log line.
  for marker in "word_lyric_flattened" "toPlainTimedLyric" "flavour=" ' lines='; do
    grep -a -q -F "$marker" "$TMP/bundle" || fail "missing qq lyric-flatten JS marker: $marker"
  done
  grep -a -q -F '\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]' "$TMP/bundle" \
    || fail "missing qq lyric-dedup JS marker: PLAIN_STAMP_RE"
  grep -a -q "carwithKuwo" "$TMP/bundle" \
    || fail "missing carwithKuwo JS flavour gate in bundle"
fi

echo
if [ "$FLAVOUR" = "kuwo" ]; then
  echo "PASS: Kuwo projection package, version, ABI, permissions, signature, manifest components and v26.12.06k code markers are correct."
else
  echo "PASS: QQ package, version, ABI, permissions, signature, manifest components and v26.12.06l code markers are correct."
fi
```
<!-- END VERIFY-SCRIPT -->

---

## 附录 E：单文档完整性自检

完成 3.2 后应得到：

| 文件 | 字节数 | SHA-256 |
| --- | --- | --- |
| `repo.patch` | 362,924 | `fbdbcdba78cd2baab6121353b3faa4f69fccfd92add6f907fbcdec6b1d62b499` |
| `rntp.patch` | 114,504 | `afc7b04eb61b5dc3dda440b4a2902e57828e96159fce7bd61ec4e0ddd0995157` |
| `carwith-test2.keystore` | 2,618 | `b82ed8dbff2ba5e07e394042eb41cb643ea4c017be8df5d64f3315c827d45603` |
| `verify-apk.sh` | 15,667 | `eb3dcc2cd2170561263b4798c5f21c8c7f5ade4ee54639addda8a241214aeaf8` |
| `assets/index.android.bundle`（06l QQ 参考 APK 内） | 7,055,120 | `41051706793f1fa26df515fb412e02794b9b25c69d0abe257a73ac399c2c5b9d` |
| `classes.dex` + `classes2.dex`（合并，06l QQ 参考 APK 内） | 8,970,484 | `1a866d9bc5f7700fba0a91fa3655e9a0738b7a0cda7e63679dfae27dea2a1f22` |
| `assets/index.android.bundle`（06k 参考 APK 内） | 7,054,956 | `bdfdf4acd536c85e01144cd1b95161051f4e9cf30884a48526412a397d212046` |
| `classes.dex` + `classes2.dex`（合并，06k 参考 APK 内） | 8,972,564 | `afab12213432b15acf413975ba6f60420d15aeb2034c0fd805eda5c2e3d55340` |

这些值来自参考构建；只要文档没有被截断或改写，提取结果就应当完全一致。
