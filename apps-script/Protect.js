/**
 * Protect.gs —— 分页全部锁住（线上叫 Protect.gs，跟 Code.gs 共享全局作用域）
 *
 * 试算表是资料库，老师和其他管理员一律用网页改（维护者定 2026-12-15，lang-apps-script.md 第 1 节）。
 * 网页应用以部署者（拥有者）身份执行，所以分页锁住后网页照样能写；直接打开试算表的人只能看。
 *   - 程序新建的分页（月份表、回收站、操作日志、特殊状态、公告栏）建好就自动锁。
 *   - 已经有的分页：拥有者在 Apps Script 编辑器选 protectAllSheets 运行一次。
 *   - 单位、特殊状态的颜色改在「⚙️ 系统设定」页面（不用再到试算表上色）。
 *   - 真的要直接改表格：拥有者自己可以改（锁对拥有者无效）。
 */

const PROTECT_DESCRIPTION = "场地借用系统：请用网页修改（⚙️ 系统设定 / 管理端）";

/** 锁一张分页：只有拥有者（执行这段程序的人）能改 */
function protectSheet_(sheet) {
  try {
    sheet.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach((p) => p.remove());
    const p = sheet.protect().setDescription(PROTECT_DESCRIPTION);
    const me = String(Session.getEffectiveUser().getEmail() || "").toLowerCase();
    const others = p.getEditors().filter((u) => String(u.getEmail()).toLowerCase() !== me);
    if (others.length) p.removeEditors(others);
    if (p.canDomainEdit()) p.setDomainEdit(false);
    return true;
  } catch (e) {
    console.error("锁分页失败：" + sheet.getName() + "：" + e.message);
    return false; // 锁不上不能让写入失败
  }
}

/** 【维护工具】把所有分页都锁住。只有拥有者在 Apps Script 编辑器运行 */
function protectAllSheets() {
  requireOwner_();
  return withScriptLock_(() => {
    const names = [];
    SpreadsheetApp.getActiveSpreadsheet()
      .getSheets()
      .forEach((sh) => {
        if (protectSheet_(sh)) names.push(sh.getName());
      });
    logSpecialStatusAudit_("锁住分页", Session.getActiveUser().getEmail(), "锁住 " + names.length + " 张分页");
    return "✅ 已锁住 " + names.length + " 张分页：" + names.join("、");
  });
}
