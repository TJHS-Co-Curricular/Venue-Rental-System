# CLAUDE.md — 场地借用系统（Venue-Rental-System）

> 通用规范在全局规则（`~/.claude/rules/zhijie-standard/`，Apps Script 项目看 `lang-apps-script.md`），这里**只写本项目特有、或和全局不同的内容**。
> 和全局不同的地方写在「本项目例外」，并说明原因。版本记录见 `CHANGELOG.md`；当前版本见 `apps-script/Config.js` 的 `APP_VERSION`。
> 本项目 2026-12-15 对齐 `claude-rules/templates/apps-script` 起始包。
> 业务规则见 [docs/需求规格.md](docs/需求规格.md)（需求编号如 `R-BK-06`，标「✅ 已确认」的改之前先问维护者）；各部分的详细设计和坑点见 @docs/设计说明.md；部署与上线检查见 [docs/上线检查清单.md](docs/上线检查清单.md)。

⚠️ 改代码前先读「绝对不能改的部分」「写入约定」「权限模型」三节。违反它们的改动，会把已经修好的严重 bug 带回来。可能有别的 Claude 会话同时改这个项目：动手前先看文件的最新版本，用合并的方式改。

## 1. 项目一句话

联课活动处的管理员用网页登记场地借用和特殊状态，老师、学生在公开的矩阵总表、日历、电视看板查看；资料存在绑定的 Google 试算表「联课处场地系统-资料库」（当数据库，分页锁死），用 clasp + `push.js` 发布。

## 2. 文件夹

```
push.js              发布（改版本号、CHANGELOG、README → clasp push → 核对线上版本）
tests/run_tests.js   测试（假的 SpreadsheetApp，只用合成资料）：node tests/run_tests.js
tests/gas_fake.js    假的 Apps Script 环境（不是 @ 的格子会像真的一样自动转成日期 / 时间 / 公式）
tests/preview.js     用假资料产生 .preview/*.html，浏览器打开看亮色 / 深色
assets/              网页图标原稿（scripts/make_favicon.py 产生；网页实际读 CCA-LOGO 仓库那一份）
docs/                需求规格、设计说明、上线检查清单；archive/ 放一次性的交接文件
apps-script/         ← clasp 的根目录，这里的文件全部会上传到 Google（线上 .js 叫 .gs）
  Config.js          版本号 APP_VERSION / APP_DATE、程序名 APP_NAME（唯一来源）
  Code.js            路由 doGet、身份检查、锁、缓存、写入工具、借用 CRUD、冲突检测、整批编辑、特殊状态、电视看板资料、维护工具
  Public.js          公开资料的唯一出口 getPublicData（白名单，不给 email）；管理端完整资料 adminReadMonth
  Protect.js         锁分页：protectSheet_（新分页自动锁）、protectAllSheets（拥有者维护）
  SettingsData.js    系统设定页面的后端
  Holidays.js        订阅学校全年行事历的假期（网址在系统设定 › 假期订阅；只读别人的日历；要「连接外部服务」权限）
  Central.js         统一权限、共用格式版本、年份锁、借用单位里的学会：从联课处应用中心读（只读）
  Routine.js         学会的例常活动：从应用中心读日期和场地，合进画面、借用检查；批准了的延长联课从学会申请读（都只读，不存进月份表）
  Notify.js          每天 6:30 的场地安排电邮、借用写进 Google 日历；每 5 分钟的定时器
  Cleanup.js         每月定时清理、触发器安装
  Export.js          年度矩阵导出（只给试算表菜单用）
  Menu.js            试算表菜单「🏛️ 场地系统」（onOpen + menu*）
  Theme.html         共用颜色变量（规范名字）、深色模式、主题切换；资料颜色默认值 VR_COLORS
  Admin.html         管理端（不加 page / 任何不认得的 page）
  Settings.html      系统设定（?page=settings）
  Table.html         矩阵总表 + 活动预告（?page=table）
  Viewver.html       日历（?page=view）。文件名就是 Viewver（历史拼写），不要改
  TVBoard.html       电视看板（?page=tv）
  appsscript.json    清单；oauthScopes 列出全部权限，用到新的 Google 服务一定要加（测试会查），改了要重新授权
```

- 这些文件共享全局作用域：**不能有同名的顶层 `const`**，否则整个项目载入失败（测试会抓）。`Export.js` 的常量一律 `EXPORT_` 开头。`.js` 和 `.html` 不能同名。
- 三个礼堂名单有三份拷贝，改一份要改全部（测试会比对）：`Code.js` 的 `TV_BOARD_VENUE_NAMES`、`Admin.html` 的 `MAJOR_HALL_NAMES`、`Table.html` 的 `PREVIEW_HALL_NAMES`。
- 改完功能要同步更新：`CHANGELOG.md`、`README.md`（使用方式变了）、本文件（规范变了）、`docs/设计说明.md`（设计变了）、`docs/需求规格.md`（新需求编号）、`docs/上线检查清单.md`（新的检查项）。

## 3. 部署与命令

| 部署 | 执行身份 | 访问 | 网址 |
|---|---|---|---|
| 正式部署 `AKfycbysW08R9szQRi7xvvdto4MPPV2DsxSWnvtUr4-u2hlR8Pg4_a4q5Go4Eg4dBYkPrxilkA` | 我（部署者 = 拥有者） | 任何人，不用登入（见「本项目例外」） | `https://script.google.com/a/macros/tsunjin.edu.my/s/AKfycbysW08R9szQRi7xvvdto4MPPV2DsxSWnvtUr4-u2hlR8Pg4_a4q5Go4Eg4dBYkPrxilkA/exec` |
| `@HEAD`（测试部署 `/dev`） | — | 只有编辑者 | 永远跑最新上传的代码，用来分辨问题出在上传还是部署 |

网页参数：不加 / 任何不认得的值 = 管理端；`?page=settings` 系统设定；`?page=table` 矩阵总表；`?page=view` 日历；`?page=tv` 电视看板。`Menu.js` 的 `MENU_WEB_APP_URL` 写死了正式网址，部署 ID 变了要一起改。

```powershell
cd D:\00-Data\Documents\Github\Venue-Rental-System
node tests/run_tests.js              # 全部通过才可以 push
node tests/preview.js                # 产生 .preview/，用浏览器看网页
node push.js "这次改了什么"           # 小版本 +1；--minor / --major / --dry
```

- **只用 `node push.js` 上传**；绝不 `clasp deploy`、不直接 `clasp push`、不 `clasp pull`（会盖掉本地还没推上去的修改；push.js 核对版本时只拉到临时文件夹）。上传会删掉线上有、本地没有的文件。
- 部署由维护者手动：Apps Script 编辑器「部署 → 管理部署 → 选原本的部署 → ✏️ 编辑 → 版本选『新版本』→ 部署」。**不要新增部署**（网址会变，电视看板还在跑旧网址）。
- `clasp login` 用学校账号；`.clasp.json` 在 `apps-script/`（`rootDir: ""`），不进 git。
- 维护函数（只有拥有者在 Apps Script 编辑器选函数运行）：`installMonthlyCleanupTrigger`、`uninstallMonthlyCleanupTrigger`、`protectAllSheets`、`clearConfigCache`、`cleanupOldBookingMonthSheets`、`fixTimeColumnFormatting`、`migrateAllSheetsToSplitTimeSchema`。
- 加了 OAuth 权限（例：新的 Google 服务）要提醒维护者（菜单「检查 / 更新授权」，**先授权再部署**；`authReport_` 也加一行）：拥有者在试算表按一次菜单或在编辑器运行一个函数，按「允许」。

## 4. 绝对不能改的部分

1. **工作表名称和第 1 行标题不能改、不能删，只能补栏**：《系统设定》（旧名《场地编号》也认得，一律用 `getSettingsSheet_()`）《特殊状态》《公告栏》《已删除记录(回收站)》《操作日志》、月份表名 `yyyy-MM`、`HEADERS` 的栏名、`SPECIAL_STATUS_RECORD_HEADERS`、`AUDIT_HEADERS`。
2. **函数名不能改**：`cleanupOldTrashAndAuditLogs`、`venueTimerTick`（已安装的定时触发器绑定这两个名字）；`onEdit`、`onOpen`（简易触发器，整个项目各只能有一个）；菜单叫的 `menuExportYearMatrix`、`menuOpenPages`、`menuClearConfigCache`；网页叫的 `getPublicData`、`getWebAppUrl`（旧电视看板也靠它判断能不能重新载入）以及管理端 / 设定页叫的写入函数。
3. **文件名不能改**：`Viewver.html`（`PUBLIC_PAGES` 引用它）；`Code` / `Cleanup` / `Export` / `Menu` / `Admin` / `Settings` / `Table` / `TVBoard` / `Theme` 都被代码引用。
4. **删除特殊状态不能用 `deleteRow()`**：同一行 A 栏的状态定义会一起被删掉。只能 `getRange(行, 3, 1, 8).deleteCells(ROWS)`。
5. **「系统时间戳」是批次识别码**：同一次提交共享同一个值；修改、整批修改都沿用原值；新值由 `batchStamp_()` 产生（毫秒）。不要拿它做日期计算，也不要改格式。
6. **特殊状态不能阻挡借用**（R-SS-03 ✅）。**公告来源不能改回 Google 文档**（R-AN-03 ✅）。People API 只准按邮箱查姓名（`directoryName_`），不要用 `people/me`（永远是拥有者）。
7. **借用记录清理是永久删除**，所以 2027-01-01 起关闭（设 0，全部留着，R-CU-02）。改 `CLEANUP_BOOKING_RETENTION_YEARS` 前先问维护者。
8. 不要提交 `.clasp.json`。CDN 保持固定版本号，不要改成 `latest` 或不带版本的网址。

## 5. 写入约定（必读）

1. **一律用 `appendRowsAsText_(sheet, rows, startCol?, startRow?)` 写入**，不要用 `appendRow()` / 直接 `setValues()` 写使用者资料。它先把格子设成 `@` 纯文本再写：Google Sheets 会把 `"06:00"` 转成时间、把 `"5/10/2026"` 按地区转成日期（美国地区日/月对调）、把 `=` `+` `-` 开头的文字当公式。新建的月份表、回收站、特殊状态记录区整块预设为 `@`。日期存 `dd/MM/yyyy` 文字、时间存 `HH:mm` 文字；前后端之间一律 `yyyy-MM-dd`。
2. **所有改动表格的操作包在 `withScriptLock_(fn)` 里**（最多等 30 秒；结束时先 `SpreadsheetApp.flush()` 再放锁）。冲突检查在拿到锁之后做。锁**不可重入**：锁里面不要再呼叫另一个也会拿锁的公开函数。
3. 写完：改了设定就 `clearConfigCache_()`（这个项目的 cacheBump，缓存钥匙带版本号）；每笔写入都进《操作日志》（借用 `buildAuditRow_`，其它 `logSpecialStatusAudit_`）；删除、修改的旧版本进《已删除记录(回收站)》。
4. **整批写或整批不写**：`createRecord` 先扫完整批冲突再写；`updateRecord`、`updateBatch`、`moveBatch` 比对网页打开时看到的内容，有人改过就拒绝；**删任何借用之前，先写进回收站并 `flush()`**；`updateBatch`、`moveBatch` 先写新的再删旧的（中途失败最多多出重复，不会丢资料）；系统设定按 `settingsStamp_` 拒绝过期的保存。
5. 删行前呼叫 `ensureSpareRow_(sheet)`；「填写日期」由服务器 `todayIso_()` 决定，不信任浏览器；本地今天用 `localTodayIso()` / `todayIso_()`，不要用 `toISOString()`。
6. 改借用、特殊状态前叫 `assertYearsUnlocked_(日期)`（年份锁，新旧日期都要看）；改借用再叫 `calendarMark_(日期)`，不要在保存时直接写日历。日历活动说明里的 `[#记录ID#指纹]` 格式不能改。
7. 给人看的日期用 `showDate_()` / 网页 `vrDate()`（`DD.MM.YYYY`），存表仍用 `dd/MM/yyyy`，两种不要混。
8. 新建分页后马上 `protectSheet_(sheet)`（只有拥有者能直接改）。编号用 `"ID_" + Utilities.getUuid()`，不重用。

## 6. 权限模型

部署是 `ANYONE_ANONYMOUS` + 以部署者身份执行：`Session.getEffectiveUser()` 永远是拥有者，`getActiveUser()` 才是真正的访问者（`isOwner_()` = 两者相同）。`google.script.run` 叫得到**所有名字不以 `_` 结尾的顶层函数**，所以每个函数必须属于下面其中一类（测试的 `PUBLIC_OK` 是同一份名单，会扫头 3 行）：

| 类别 | 规则 | 函数 |
|---|---|---|
| 页面路由 | `doGet()`：`PUBLIC_PAGES`（`view`/`table`/`tv`）直接回传；**其他任何 page 值**一律当管理端，先过 `checkAdminWhitelist_()` | `doGet` |
| 公开资料（唯一出口） | `getPublicData(kind, …)`：`PUBLIC_DATA_KINDS` 白名单；只回传 `PUBLIC_RECORD_FIELDS` 的栏位，「填写人」经 `publicFiller_` 拿掉 email；月份 / 日期先检查格式，区间 ≤ 120 天 | `getPublicData` |
| 公开但无害 | 不写入、不泄漏管理资讯 | `getWebAppUrl`（只回传网址）、`getTvBoardWeekData`（**过渡用**，转给 `getPublicData('tvWeek')`，给部署时还开着的旧电视看板；1.0.0 之后的下一个版本移除） |
| 管理员 | 头 3 行 `requireAdmin_()`；会写入的整个包在 `withScriptLock_()` | `adminReadMonth`、`readBatch`、`readSpecialStatusList`、`createRecord`、`updateRecord`、`updateBatch`、`moveBatch`、`batchDeleteRecords`、`createSpecialStatusEntries`、`deleteSpecialStatusEntries`、`getSystemSettings`、`getHolidayFeedStatus`、`saveSystemSettingsSection`（管理员名单另要拥有者）、`sendTestDigest`、`lookupDirectoryName`、`saveCentralPermUrl`（另要拥有者）、`saveCalendarTarget`（另要拥有者）、`renameSettingsSheetToNewName`（另要拥有者） |
| 拥有者维护 | 头 3 行 `requireOwner_()`（只有拥有者本人在编辑器运行才成立） | `protectAllSheets`、`migrateAllSheetsToSplitTimeSchema`、`fixTimeColumnFormatting`、`clearConfigCache`、`cleanupOldBookingMonthSheets`、`installMonthlyCleanupTrigger`、`uninstallMonthlyCleanupTrigger` |
| 定时触发器入口 | `isGenuineTriggerEvent_(e, 名称)` 比对 `e.triggerUid`，否则退回 `requireOwner_()`。**函数名不能改** | `cleanupOldTrashAndAuditLogs`、`venueTimerTick` |
| 试算表菜单 | 第一行 `requireAdmin_()`；以**按的人**的身份执行，`requireOwner_()` 在菜单里挡不住其他编辑者，所以拥有者维护函数**不放进菜单** | `onOpen`、`menuExportYearMatrix`、`menuOpenPages`、`menuClearConfigCache`、`appMenuAuth`（拥有者按才会装定时器） |
| 简易触发器 | 从浏览器呼叫传不进真正的表格范围，`try/catch` 安静跳过 | `onEdit` |
| 私有 | **名字以 `_` 结尾**（含所有读表、写表、工具函数） | 其余全部 |

- **统一权限**（全局规范 `lang-apps-script-permission.md`，代码 `venue`，`Central.js`）：Script Property `CENTRAL_PERM_URL` 有填 = 管理员只从应用中心读，最多 1 分钟生效（维护者定 2026-12-18，取代原本的「立即生效」）；读不到不退回旧名单，公开页面照常。网址在系统设定 ›「选项与设定」填。更新时间：权限、年份锁、例常活动、延长联课 1 分钟（撞场地检查要新的，不要改长），学会名单 5 分钟（`CLUBS_TTL`，维护者定 2027-01-01）。用 `SpreadsheetApp.openById`，不用进阶服务（`spreadsheets` 权限已经够用）。
- `readAdminDirectory_()` 判断权限；`readAdminNames_()` 只用来显示「填写人」姓名（含已停用的人），不要混用。
- 没接上时的白名单（《系统设定》【管理员邮箱】）**不能加缓存**：移除管理员要立即生效。拥有者永远在白名单内。
- 新增公开函数前先想能不能加进 `PUBLIC_DATA_KINDS`；画面要多显示一样东西才把栏位加进 `PUBLIC_RECORD_FIELDS`。
- 前端：资料放进 `innerHTML` 前一律 `escapeHtml()`；不要把资料拼进 `onclick="..."`，用 `addEventListener` 或 `data-*` + 事件委派；每个 `google.script.run` 都要有 `withFailureHandler`。

## 7. 网页外观

- 每页在 Bootstrap 之后 `<?!= include_('Theme'); ?>`；`doGet` 用 `renderPage_(file)` 传 `ver` / `year` / `name` 给页脚 `© 年份 循人中学 · 场地借用系统 · v版本号`。
- **外观跟联课处其它系统一样**（维护者定 2027-01-01）：校蓝、深蓝顶栏、下划线分页、卡片；Bootstrap 的按钮、卡片、分页在 `Theme.html` 统一换色，页面里不用再写 `bg-primary` / `bg-dark` 的卡片标题。
- 顶栏由 `appBar_(page)`（Code.js）产生，模板里 `<?!= bar ?>`：日历、总表；管理员再加「借用管理」「系统设定」（公开页面也会查一次是不是管理员，只决定显示什么，进不进得去由 `doGet` 检查）。
- **电视看板照旧的颜色**：`<html data-skin="tv">`，旧的颜色值在 `Theme.html` 的 `data-skin="tv"` 三段。改共用颜色后要确认电视看板没变。
- 颜色一律用 `Theme.html` 的变量（规范名字 `--bg`、`--surface`、`--text`、`--accent`…，加上本项目的 `--holiday-*`、`--sun-*`、`--select`、`--unit-default`…）；组件里不写死颜色（测试会扫）。单位、特殊状态的颜色是**资料**（《系统设定》格子底色），深色模式也不变；它们没上色时的默认值在 `VR_COLORS`。
- 主题切换存在 `localStorage` 的 `venue-theme`，同时设 Bootstrap 的 `data-bs-theme`。深色下不要用 `bg-white`、`text-dark`、`btn-outline-dark`（改用 `bg-body`、`text-body`、`btn-outline-secondary`）。

## 8. 已确认的规则

完整清单在 [docs/需求规格.md](docs/需求规格.md)，这里只列最常被问到的：

| 项目 | 决定 | 来源 |
|---|---|---|
| 公开页面任何人可看（不用登入） | 部署「任何人」 | 维护者定（2026-11-28），R-SC-01 |
| 公开页面的填写人 | 只显示姓名，不显示 email | 维护者定（2026-12-15），R-SC-01 |
| 试算表分页 | 全部锁住，只有拥有者能直接改；一律用网页改 | 维护者定（2026-12-15），R-SC-07 |
| 管理员名单 | 只有拥有者能在系统设定页改 | 维护者定（2026-12-14），R-SC-06 |
| 特殊状态 | 只标记、不阻挡借用 | R-SS-03 ✅ |
| 借用记录保留 | 先全部留着，不自动删除（维护者定 2027-01-01，取代「今年 + 去年」）；年度存档用菜单导出 | R-CU-02 ✅、R-CU-04 |
| 公告栏 | 只放自动活动预告；不用 Google 文档当来源 | 维护者定（2026-11-28），R-AN-03 ✅ |
| 每日电邮、日历 | 6:30 寄固定名单；只有三个礼堂；特殊状态不进日历；日历给全校看 | 维护者定（2026-12-31），R-NT-01 ~ 05 |
| 年份锁、格式版本、检查授权、日期写法 | 跟联课处其它系统一样 | 维护者定（2026-12-31），R-CC-01 ~ 04 |
| 学会的例常活动 | 只在应用中心填，这里读来显示；时间重叠就挡借用（学会借自己的课室除外）；不能在这里改 | 维护者定（2027-01-01），R-RT-01 ~ 05 |
| 延长联课 | 学会申请「已批准」、有「延长到」的，期间里例常活动跟着延长；只读，网址在系统设定填 | 维护者定（2027-01-01），R-RT-06 |
| 借用单位 | 学会读应用中心，行政单位留在本系统；单位分页只列应用中心没有的；代码后面「-」或空格都认；旧记录不改写 | 维护者定（2027-01-01），R-CL-05、06 |
| 年度导出 | 只在试算表菜单，网页没有入口 | 维护者定（2026-12-01） |
| 单次上限 | 借用 200 笔、特殊状态 1000 笔（前后端常量要一起改） | R-BK-07 |

## 9. 本项目例外

| 全局规范 | 本项目 | 原因 |
|---|---|---|
| 部署访问「学校网域」 | 「任何人，不用登入」 | 维护者定（2026-11-28）：公开页面给所有人看，电视可能没登入。管理端靠白名单挡，公开资料靠 `getPublicData` 白名单 |
| 系统设定在 `?page=admin` | 管理端是不加参数（或 `?page=admin`），系统设定是 `?page=settings` | 管理员已经收藏了这些网址，改了会坏 |
| 不真删、只标状态 | 删除借用是真删（先进回收站）；特殊状态删格子；每月清理永久删除回收站 / 日志超过 3 个月的行（借用月份表 2027-01-01 起不删） | 已确认的规则 R-CU-01 ✅；改成标状态要改资料结构和所有读取 |
| 按标题找栏 | 《系统设定》A 栏 = 场地编号、B 栏 = 场地名称按位置读；《特殊状态》记录区从 C 栏起按位置 | 历史结构，老师已经习惯；其余栏位都按标题找 |
| 网页不连外网 | Bootstrap 5.3.0、FullCalendar 6.1.8 从 cdn.jsdelivr.net 读（版本固定，测试只放行这几个网址） | Apps Script 不能放静态文件，塞进页面每页多约 500KB；用 Apps Script 本来就要连网 |
| 网页图标网址放设定 | 写死在 `Code.js` 的 `FAVICON_BASE_URL`（CCA-LOGO 仓库 `CCA-VENUE/`） | 维护者定（2026-12-10）：换图只要在那个仓库换文件，不用重新部署 |
| 写入锁叫 `withLock_`、修改记录分页叫「修改记录」 | `withScriptLock_`（`LockService.getScriptLock`）、《操作日志》 | 分页名称不能改；函数名只是叫法不同，做法一样 |
| 主题切换在每页右上角 | 电视看板没有按钮，跟着电视的系统设定（也读得到同一台电脑存的选择） | 挂在墙上没人会去按 |

## 10. 待确认

- 1.0.0 之后的下一个版本：拿掉过渡用的 `getTvBoardWeekData`（确认所有电视都已经重新载入过新版）。
- `docs/archive/HANDOFF.md` 提到旧会话的测试脚本还在 Claude 项目里；1.0.0 已经有新的 `tests/`，旧脚本要不要找回来对照【待确认】。
- clasp、Node 的版本：目前用 clasp 3.4.1、Node 26（2026-12-15 维护者电脑）。
