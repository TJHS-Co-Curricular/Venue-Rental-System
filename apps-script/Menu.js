/**
 * 🏛️ 试算表上方的「场地系统」菜单（线上叫 Menu.gs，跟 Code.gs 共享全局作用域）
 * ====================================================================
 * 打开《联课处场地系统-资料库》时，简易触发器 onOpen 在 File / Edit … 旁边加一个菜单。
 *
 * ⚠️ 菜单功能是以「按的那个人」自己的身份执行（不是网页应用的部署者身份），所以：
 *   - 每个菜单功能第一行一样要 requireAdmin_()（不在管理员白名单的人会看到 ⛔）。
 *   - 从菜单导出的年度矩阵文件建在按的那个人自己的 Google Drive。
 *   - 这里刻意不放拥有者维护函数（清理、迁移、触发器）：在菜单里 getActiveUser() 跟
 *     getEffectiveUser() 永远是同一个人，requireOwner_() 挡不住其他编辑者。
 * 函数名是公开的（菜单要叫得到），浏览器 google.script.run 叫到也没用：网页应用里
 * SpreadsheetApp.getUi() 会直接报错。onOpen 是简易触发器，整个项目只能有一个。
 */

// 网页应用的固定网址（原部署，不会变；见 CLAUDE.md「命令」）。菜单里 ScriptApp.getService().getUrl()
// 不一定拿得到正式网址，所以写死。
const MENU_WEB_APP_URL =
  "https://script.google.com/a/macros/tsunjin.edu.my/s/AKfycbysW08R9szQRi7xvvdto4MPPV2DsxSWnvtUr4-u2hlR8Pg4_a4q5Go4Eg4dBYkPrxilkA/exec";

function onOpen(e) {
  try {
    SpreadsheetApp.getUi()
      .createMenu("🏛️ 场地系统")
      .addItem("📦 导出年度矩阵…", "menuExportYearMatrix")
      .addSeparator()
      .addItem("🌐 打开管理端 / 公众页面", "menuOpenPages")
      .addItem("🔄 清除设定缓存（改了颜色马上生效）", "menuClearConfigCache")
      .addSeparator()
      .addItem("🔑 检查 / 更新授权", "appMenuAuth")
      .addToUi();
  } catch (err) {
    // 不是在试算表里打开（例如从编辑器直接运行）就没有菜单可加，忽略
  }
}

function menuExportYearMatrix() {
  requireAdmin_();
  const ui = SpreadsheetApp.getUi();
  const now = new Date();
  const defYear = now.getMonth() < 6 ? now.getFullYear() - 1 : now.getFullYear();
  const resp = ui.prompt(
    "📦 导出年度矩阵",
    `要导出哪一年？（直接按「确定」= ${defYear}）\n\n` +
      "会产生一个新的 Google 试算表：每月一张矩阵分页（格子 = 单位编号 + 时间）。\n" +
      "完成后会写出那一年有几笔借用（一个场地一天 = 一笔）。",
    ui.ButtonSet.OK_CANCEL,
  );
  if (resp.getSelectedButton() !== ui.Button.OK) return;
  const text = String(resp.getResponseText() || "").trim();
  const year = text ? Number(text) : defYear;

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.toast("正在导出，大约要半分钟到一分钟，请不要关掉这个页面…", "📦 导出年度矩阵", -1);
  let res;
  try {
    res = exportYearMatrix_(year);
  } catch (err) {
    ss.toast("", "", 1);
    ui.alert("导出失败", String(err && err.message ? err.message : err), ui.ButtonSet.OK);
    return;
  }
  ss.toast("✅ 完成", "📦 导出年度矩阵", 3);
  const html =
    `<div style="font-family:sans-serif;font-size:14px;line-height:1.6">` +
    `<p>已导出 <b>${res.year}</b> 年：借用 <b>${res.count}</b> 笔、特殊状态 <b>${res.statusCount}</b> 笔。</p>` +
    `<p><a href="${menuEscape_(res.url)}" target="_blank" rel="noopener" style="font-size:15px">` +
    `打开「${menuEscape_(res.name)}」</a></p>` +
    `<p style="color:#64748b;font-size:12px">文件在你自己的 Google Drive（我的云端硬盘）。` +
    `要 Excel：在那个试算表按「文件 → 下载 → Microsoft Excel」。</p></div>`;
  ui.showModalDialog(HtmlService.createHtmlOutput(html).setWidth(460).setHeight(190), "✅ 导出完成");
}

function menuOpenPages() {
  requireAdmin_();
  const links = [
    ["🛠️ 管理端", ""],
    ["📊 矩阵总表", "?page=table"],
    ["📅 日历", "?page=view"],
    ["📺 电视看板", "?page=tv"],
    ["⚙️ 系统设定", "?page=settings"],
  ];
  const html =
    `<div style="font-family:sans-serif;font-size:15px;line-height:2.2">` +
    links
      .map((l) => `<div><a href="${menuEscape_(MENU_WEB_APP_URL + l[1])}" target="_blank" rel="noopener">${l[0]}</a></div>`)
      .join("") +
    `</div>`;
  SpreadsheetApp.getUi().showModalDialog(
    HtmlService.createHtmlOutput(html).setWidth(300).setHeight(260),
    "🌐 打开页面",
  );
}

function menuClearConfigCache() {
  requireAdmin_();
  clearConfigCache_();
  SpreadsheetApp.getActiveSpreadsheet().toast(
    "下次打开或刷新网页就会读到最新的场地、单位颜色、假期、特殊状态设定。",
    "🔄 已清除设定缓存",
    5,
  );
}

/**
 * 检查 / 更新授权（维护者定 2026-12-30，写法照 CCA-Portal）：程序加了新权限后，系统账号按一次就好。
 * Google 会先自己跳出「需要授权」，允许之后这里把每样服务实际用一次；系统账号按还会装好 5 分钟定时器。
 */
function appMenuAuth() {
  requireAdmin_();
  SpreadsheetApp.getUi().alert(authReport_());
}

/** 每样服务用一次，一样一行（纯文字） */
function authReport_() {
  const lines = [];
  let need = false;
  const check = (label, fn) => {
    try {
      lines.push(fn());
    } catch (e) {
      lines.push(`✘ ${label}：${e.message}`);
    }
  };
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  check("授权状态", () => {
    const info = ScriptApp.getAuthorizationInfo(ScriptApp.AuthMode.FULL);
    need = info.getAuthorizationStatus() === ScriptApp.AuthorizationStatus.REQUIRED;
    return need ? "✘ 还要授权：请打开这个网址按「允许」：" + info.getAuthorizationUrl() : "✔ 授权状态：不用再授权";
  });
  check("本系统试算表", () => "✔ 本系统试算表：读得到（" + ss.getName() + "）");
  check("统一权限试算表", () => {
    if (!centralUrl_()) return "・ 统一权限试算表：没有设定（用本系统自己的管理员名单）";
    centralFetch_(centralUrl_());
    return "✔ 统一权限试算表：读得到，有 " + APP_PERM_CODE + " 那一栏，共用格式版本对";
  });
  check("例常活动", () => (centralUrl_() ? routineReport_() : "・ 例常活动：没有接上应用中心，不显示"));
  check("延长联课", () => (centralUrl_() ? extendReport_() : "・ 延长联课：没有接上应用中心，不显示"));
  check("单位", () => (centralUrl_() ? unitReport_() : "・ 单位：没有接上应用中心，用《系统设定》的名单"));
  check("假期订阅", () => {
    const bad = loadHolidayFeeds_(true).feeds.filter((f) => f.error);
    return bad.length ? "・ 假期订阅：" + bad.map((f) => f.name + "（" + f.error + "）").join("、") : "✔ 假期订阅：连得到";
  });
  check("学校通讯录", () => {
    let name = "";
    try {
      name = directoryLookup_(String(Session.getActiveUser().getEmail()).toLowerCase());
    } catch (e) {
      return "・ 学校通讯录：查不了，收件人姓名要手填（" + e.message + "）"; // 不影响其它功能，不当成失败
    }
    return name ? "✔ 学校通讯录：查得到（" + name + "）" : "・ 学校通讯录：查不到你的姓名（学校可能没开通讯录共享），收件人姓名要手填";
  });
  check("寄信", () => "✔ 寄信：可以（今天还能寄给 " + MailApp.getRemainingDailyQuota() + " 人）");
  check("Google 日历", () => {
    const id = calendarId_();
    if (!id) {
      CalendarApp.getDefaultCalendar();
      return "・ Google 日历：可以用，还没设定要写进哪个日历（系统设定 › 通知与日历）";
    }
    const calendar = CalendarApp.getCalendarById(id);
    if (!calendar) throw new Error("打不开设定的日历");
    return "✔ Google 日历：打得开（" + calendar.getName() + "）";
  });
  check("定时器", () => {
    // 定时器属于按的人，只能由系统账号装：别人装的读不到资料，也会重复寄信
    const owner = ss.getOwner();
    if (!owner || String(owner.getEmail()).toLowerCase() !== String(Session.getActiveUser().getEmail()).toLowerCase()) {
      return "・ 定时器：要用系统账号（试算表拥有者）按这一项才会安装";
    }
    return ensureNotifyTrigger_() ? "✔ 定时器：已装好（每 5 分钟）" : "✔ 定时器：已经在（每 5 分钟）";
  });
  return (
    (need ? "授权还没完成。" : lines.some((l) => l[0] === "✘") ? "有项目不能用，请看 ✘ 那几行。" : "授权都好了。") +
    `（${APP_NAME} v${APP_VERSION}）\n\n${lines.join("\n")}\n\n` +
    "网页要用新的程序，还要到 Apps Script › 部署 › 管理部署 › 编辑 › 新版本。"
  );
}

function menuEscape_(s) {
  return String(s === null || s === undefined ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
