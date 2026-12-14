/**
 * 🏛️ 试算表上方的「场地系统」菜单（线上叫 Menu.gs，跟 Code.gs 共享全局作用域）
 * ====================================================================
 * 打开《联课处场地系统-资料库》时，简易触发器 onOpen 在 File / Edit … 旁边加一个菜单。
 *
 * ⚠️ 菜单功能是以「按的那个人」自己的身份执行（不是网页应用的部署者身份），所以：
 *   - 每个菜单功能第一行一样要 requireAdminAccess()（不在管理员白名单的人会看到 ⛔）。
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
      .addToUi();
  } catch (err) {
    // 不是在试算表里打开（例如从编辑器直接运行）就没有菜单可加，忽略
  }
}

function menuExportYearMatrix() {
  requireAdminAccess();
  const ui = SpreadsheetApp.getUi();
  const now = new Date();
  const defYear = now.getMonth() < 6 ? now.getFullYear() - 1 : now.getFullYear();
  const resp = ui.prompt(
    "📦 导出年度矩阵",
    `要导出哪一年？（直接按「确定」= ${defYear}）\n\n` +
      "会产生一个新的 Google 试算表：每月一张矩阵分页（格子 = 单位编号 + 时间）。\n" +
      "借用记录只保留今年和去年，更早的已经清理掉了。",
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
  requireAdminAccess();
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
  requireAdminAccess();
  clearConfigCache_();
  SpreadsheetApp.getActiveSpreadsheet().toast(
    "下次打开或刷新网页就会读到最新的场地、单位颜色、假期、特殊状态设定。",
    "🔄 已清除设定缓存",
    5,
  );
}

function menuEscape_(s) {
  return String(s === null || s === undefined ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
