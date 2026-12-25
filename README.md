# 英语 Anki

熟词锚点记忆、场景插画与 FSRS 间隔复习一体化的英语学习桌面应用。每个词条由「熟词锚点 → 场景插画 → 具体事件联想句」构成，复习节奏由 FSRS 按你的实际表现安排。

> 当前源码版本 **4.4.0** · 源码公开、非商业免费 · Windows 10/11 x64 · 本地优先、无账号、无云端依赖

**下载最新安装包：** [GitHub Releases](https://github.com/SeanStellar/english-anki/releases/latest)

## 界面预览

以下截图来自实际运行的应用。

### 今日计划

![今日计划](docs/screenshots/home.png)

首页按当天到期卡片和可用时间生成学习计划：待新学、待复习、预计用时、连续学习天数和各词库进度都集中在一屏。新词数量会根据每日预算和智能负荷保护自动调整。

### 选择词单

![选择词单](docs/screenshots/choose-deck.png)

开始学习前先选择词单。上方是完整词书，下方按模块拆分；模块词单包含在完整词书中，学习进度共享。

### 沉浸学习

![学习卡片：先回忆](docs/screenshots/study-question.png)

![学习卡片：揭晓锚点与插画](docs/screenshots/study-answer.png)

先尝试回忆，再揭晓熟词锚点、场景插画和联想句。卡片底部按「重来 / 模糊 / 记住了 / 太简单」评分，FSRS 会根据评分安排下一次复习。

### 词库

![词库](docs/screenshots/library.png)

支持搜索单词、释义和音标，按未学习/学习中/已掌握筛选，查看每个词的状态和下次复习时间；也可以添加单词、批量导入、导出 CSV 或导出 Anki `.apkg` 词库包。

### 学习统计

![学习统计](docs/screenshots/stats.png)

统计页汇总主动回忆次数、学习天数、总学习时长和当前掌握词数，并给出下一步学习建议、薄弱词复习入口和个性化 FSRS 参数。

### 学习设置

![学习设置](docs/screenshots/settings.png)

可调整每日新词、每日复习上限、智能负荷保护、每日时间预算、性能模式、自动朗读与朗读音色、学习休息提醒和界面缩放。

## 功能

- 专升本英语 3000 词通用词库（高职英语课程标准附录），3000 张场景插画
- 考研英语全量词汇 5530 条，按词频排序表 v7.1 收录，与专升本词书分别学习
- 考研词条的音标与词性参考 [ECDICT](https://github.com/skywind3000/ECDICT)，许可见 [LICENSE-ECDICT.txt](LICENSE-ECDICT.txt)。缺少匹配插画的考研词条使用基础卡片。
- 多词书清单：内置词书由 `renderer/data/decks.json` 管理，可继续扩展四级、六级、雅思等词书
- 熟词锚点联想、图像提示与逐步揭晓
- 5773 个内置单词配备男女双音色离线真人发音（Kokoro-82M，美音），自定义词自动回退系统语音
- FSRS 间隔复习、按词书分别计算每日额度与时间预算、独立续学
- 自定义词库：CSV/TSV/TXT 导入、CSV 导出、编辑与内容纠错
- Anki 词库包（.apkg）导出：任意词库可导出，内置词库附带场景插画
- 学习统计、薄弱词复习、个性化 FSRS 校准
- SHA-256 备份、gzip 备份、旧备份兼容、跨设备文件夹同步
- 本地优先；无账号、无云端依赖

## 下载与安装

- 公开发布版安装包：[English-Anki-4.4.0-Setup.exe](https://github.com/SeanStellar/english-anki/releases/download/v4.4.0/English-Anki-4.4.0-Setup.exe)
- 系统：Windows 10/11 x64
- 授权：个人、学习、研究等非商业使用免费；商业使用需单独授权，见 [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md)
- 安装包暂未代码签名，Windows SmartScreen 提示时选择「更多信息 → 仍要运行」
- 覆盖安装会沿用本机学习记录；升级前建议在应用内先备份

### iOS 版（未签名 IPA 侧载）

iOS 与安卓共用同一套 Capacitor Web 层与同步桥接，支持整屏设置、本地备份恢复、导出分享，以及与桌面/安卓互通的 **WebDAV（坚果云/NAS）**、**Backblaze B2**、**OneDrive（设备码授权）** 跨设备同步（同步密码与刷新令牌保存在 iOS 本机 Keychain 钥匙串中，不进入学习数据或备份文件）。

- 支持 iOS 15.0 及以上 iPhone / iPad；日常竖屏、学习横屏与设置分栏自动适配，刘海/灵动岛/Home Indicator 安全区已避让。
- 手势与键盘：设置详情或学习中可从屏幕左边缘向右滑返回；iOS 上滑切后台时会先保存并尽力上传一次最新进度（约 3.5 秒内），再次打开 App 时自动拉取云端最新进度。
- 导出的学习记录会写入「文件」App 可见的「我的 iPhone → 英语 Anki」目录，也可直接通过系统分享发送。

Windows 本机不能编译 iOS，GitHub Actions 会在公开仓库的 macOS runner 上构建未签名 IPA：

1. Windows 先安装网页版 iTunes、iCloud 和 Sideloadly（不要使用 Microsoft Store 版 iTunes/iCloud）
2. 打开仓库 **Actions → iOS Build → Run workflow**，等待任务完成
3. 在对应 run 页面下载 **EnglishAnki-unsigned-ipa** artifact，解压得到 `English-Anki-<版本>-iOS-unsigned.ipa`
4. 用数据线连接 iPhone 并信任电脑，在 Sideloadly 中选择该 `.ipa` 和免费 Apple ID，点击 **Start**
5. iPhone 首次打开侧载应用时，在 **设置 → 通用 → VPN 与设备管理** 中信任开发者证书；如提示开发者模式，在 **设置 → 隐私与安全 → 开发者模式** 中开启并重启
6. 免费账号签名有效期为 7 天，且最多同时保留 3 个侧载 App；Sideloadly 可开启自动刷新，在电脑保持运行时自动续签，也可到期手动重签

**iOS 使用同步的注意点**：
- 建议在 iOS 系统「设置 → 英语 Anki」（或系统设置搜索）确认允许使用蜂窝数据与无线局域网；若使用 Backblaze B2 等海外服务，网络不佳时可开启「自动同步」并利用启动/前台同步进度条手动跳过。
- 在「数据同步」中配置与电脑相同的传输服务、地址/桶/前缀；首次与电脑对齐时请先在数据最新的一端点「上传本机数据」，再在另一端点「使用云端数据」。
- 如需本机离线副本，在「设置 → 备份恢复」中定期「立即备份」。

该 IPA 用于个人侧载测试，未经过 App Store 审核。正式上架 App Store 需要 Apple Developer 账号（$99/年）及额外审核准备。

## 参与测试

v4.4.0 已发布，欢迎安装试用。测试清单、重点流程和已知限制见 [TESTING.md](TESTING.md)；发现问题可以直接用 [测试反馈模板](https://github.com/SeanStellar/english-anki/issues/new?template=test_report.yml) 提交，也可以直接在 [公开测试 Issue #1](https://github.com/SeanStellar/english-anki/issues/1) 留言。

反馈时请附上：应用版本、Windows 版本、安装方式、复现步骤和截图。请不要上传自己的学习记录或备份文件。

## 社区交流

- QQ 群：**1056570825**（开源英语 Anki 交流群）

## 多词书

新增四级、六级、雅思、考研等词书不需要改代码：

1. 在 `renderer/data/` 放入词条数组 JSON，每条至少包含 `id`、`word`、`phonetic`、`pos`、`meaning`、`tier`、`tierName`、`deckId`；`id` 全局唯一。
2. 在 `decks.json` 的 `decks` 数组追加一项：`id`、`name`、`short`、`desc`、`color`、`icon`、`file`；需要分层时再加 `tiers` 数组（每层带 `id`、`name`、`tier`）。
3. 重启应用，首页和词库页会自动出现新词书；`defaultDeck` 决定默认进入哪一本。

## 开发

要求 Node.js 22+。

```bash
npm install
npm start                  # 启动应用
npm test                   # 单元测试
npm run test:integration   # Electron 备份恢复集成测试
npm run dist               # 构建 NSIS 安装程序与便携版
```

`npm run dist` 先编译 preload，再输出 `dist/English-Anki-4.4.0-Setup.exe` 和便携版 `dist/English-Anki-4.4.0-Portable.exe`；正式发布只上传 Setup。iOS 工程位于 `ios/`，构建并同步到 iOS 原生工程运行 `npm run mobile:ios`（会自动执行 `npm run mobile:web`、`cap sync ios` 及 `node scripts/sync-ios-native.js` 对齐版本号和原生插件源码）。

## 数据位置

- 安装版：`%APPDATA%\english-anki`
- 便携版：exe 同目录的 `EnglishAnkiData`
- 备份：默认在用户数据目录的 `backups`，自动保留最近 20 份
- 同步：选择 OneDrive/坚果云等目录后生成 `english-anki-sync.json`

## 目录

```text
main.js                  Electron 主进程、数据/备份/同步/窗口
apkg-export.js           Anki .apkg 词库包生成
preload.bundle.js        sandbox preload
renderer/                前端页面、样式、词库和故事数据
  assets/memory-scenes/  3000 张 800x600 WebP 插画
  data/decks.json        内置词书清单
  data/zhuanshengben-3000.json  通用专升本 3000 词
docs/screenshots/        应用界面截图
tests/                   单元测试与 Electron 集成测试
tools/                   词库审核工具
audit/                   词库审核报告
```

## 说明

- 插画为 800×600 WebP；原始 960×720 版本另行备份，不在仓库中。
- 故事句经过批量重写与自动审计，仍建议对内容做人工抽查。
- `.apkg` 导出使用 Anki 兼容的 `anki-apkg-export` 生成；导入后的卡片是全新卡片，不继承应用内 FSRS 进度。

## 授权与商业使用

本项目从 **v4.2.0** 起采用双授权：

- **代码**：PolyForm Noncommercial License 1.0.0。个人、学习、研究等非商业用途免费；商业使用需单独授权，完整条款见 [LICENSE](LICENSE)。
- **素材**：内置截图、场景插画、故事句、释义编排等采用 CC BY-NC 4.0，署名 SeanStellar / 英语 Anki，详见 [LICENSE-ASSETS.md](LICENSE-ASSETS.md)。
- **商业授权**：邮箱 s3156708512@163.com，QQ 3156708512；适用场景和说明见 [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md)。
- **历史版本**：v4.1.0 及更早按 MIT 发布。MIT 已授予的权利不可撤回，继续适用于那些版本；v4.2.0 起适用上述非商业授权。
- **品牌**：代码和素材许可不包含商标许可；“英语 Anki”名称、图标和品牌标识未经许可不得用于商业招生、卖课或暗示官方背书。
- **说明**：本项目是“源码公开、非商业免费”，不是 OSI 定义下的开源许可证。商业合作建议由双方律师审阅合同。
