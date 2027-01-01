/**
 * Routine.gs —— 例常活动：从「联课处应用中心」读，哪一天哪个学会用哪间课室（跟 Code.gs 共享全局作用域）
 *
 * 只读：日期、学会平时的场地和时间只在应用中心填（「例常活动」「例常活动场地」分页），本系统不写回去、
 * 也**不存进月份表**，每次读资料时算出来合在一起（维护者定 2027-01-01，R-RT-01）。
 * - 某一天谁在用 = 那天有「有效」的例常活动 + 场地那一行的年份、星期对得上、「使用中」。
 * - 显示（routineShow_）：读不到应用中心就用最近一次读到的（最多 6 小时），再没有就只显示借用。
 * - 借用检查（routineFor_）：读不到就抛错，先不能保存（不能当成没有人用）。
 * - 延长联课（R-RT-06）：学会申请「申请」分页里「已批准」、有「延长到」的，期间里那个学会的每次例常活动结束时间延后。
 *   只读；读不到跟读不到应用中心一样处理。没填学会申请的网址 = 照平时的时间。
 * 没接上应用中心、或应用中心还没有这两页 = 没有例常活动。
 */

const ROUTINE_EVENT = "例常活动";
const EXTEND_TYPE = "延长联课"; // 学会申请「申请」分页的申请类型，两边约好不改
const EXTEND_PROP = "EXTEND_APPLY_URL"; // 学会申请试算表的网址（Script Property）
const ROUTINE_WEEKDAYS = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];

/** 对场地、学会代码用：不分大小写、不看空格 */
function routineKey_(s) {
  return String(s === null || s === undefined ? "" : s).replace(/\s+/g, "").toUpperCase();
}

/** 单位「A01-某某」「A01 某某」→ 学会代码「A01」。旧名单用空格隔开，两种都要认（跟网页 vrSameUnit 一样） */
function unitCode_(unit) {
  const text = String(unit || "").trim();
  const m = /^[A-Za-z]+\s*\d+/.exec(text);
  return routineKey_(m ? m[0] : text.split("-")[0]);
}

/** 直接读某一年 → { dates: [日期], rows: [[编号, 学会代码, 学会名称, 星期, 场地, 开始, 结束, 备注]] }。读不到会抛错 */
function routineFetch_(year) {
  const book = centralOpen_(centralUrl_());
  const days = book.getSheetByName("例常活动");
  const venues = book.getSheetByName("例常活动场地");
  if (!days || !venues) return { dates: [], rows: [] };
  const clubs = book.getSheetByName("学会");
  const names = new Map();
  (clubs ? centralRows_(clubs, ["代码", "学会名称"]) : []).forEach((r) => names.set(routineKey_(r["代码"]), r["学会名称"]));
  const dates = centralRows_(days, ["日期", "状态"])
    .filter((r) => r["状态"] === "有效" && /^\d{4}-\d{2}-\d{2}$/.test(r["日期"]) && r["日期"].substring(0, 4) === year)
    .map((r) => r["日期"]);
  const rows = centralRows_(venues, ["编号", "年份", "学会代码", "星期", "场地", "开始", "结束", "状态", "备注"])
    .filter((r) => r["状态"] === "使用中" && r["年份"] === year)
    .map((r) => [r["编号"], r["学会代码"], names.get(routineKey_(r["学会代码"])) || "", r["星期"], r["场地"], r["开始"], r["结束"], r["备注"]]);
  return { dates: Array.from(new Set(dates)).sort(), rows: rows };
}

/** 某一年的例常活动。useLast = 读不到时可以用最近一次的（只给显示用） */
function routineYear_(year, useLast) {
  return centralCached_("routine:" + year, centralUrl_(), () => routineFetch_(year), useLast);
}

// ==================== ⏰ 延长联课（学会申请） ====================

function extendUrl_() {
  return String(PropertiesService.getScriptProperties().getProperty(EXTEND_PROP) || "").trim();
}

/** 直接读学会申请的「申请」分页 → 已批准的延长联课 [{ id, club, from, to, until }]。读不到会抛错 */
function extendFetch_(url) {
  const id = centralId_(url);
  if (!id) throw new Error("网址要像 https://docs.google.com/spreadsheets/d/…");
  const sheet = SpreadsheetApp.openById(id).getSheetByName("申请");
  if (!sheet) throw new Error("那份试算表没有「申请」分页");
  return centralRows_(sheet, ["申请编号", "申请类型", "学会编号", "开始日期", "结束日期", "状态", "延长到"], "学会申请")
    .filter((r) => r["申请类型"] === EXTEND_TYPE && r["状态"] === "已批准" && r["延长到"])
    .map((r) => {
      const iso = /^\d{4}-\d{2}-\d{2}$/;
      const until = timeStrToMinutes_(r["延长到"]);
      // 已经批准却看不懂：不能当成没有延长
      if (!iso.test(r["开始日期"]) || !iso.test(r["结束日期"]) || until === null) {
        throw new Error("学会申请的 " + r["申请编号"] + " 日期或「延长到」看不懂，请到学会申请检查");
      }
      return { id: r["申请编号"], club: routineKey_(r["学会编号"]), from: r["开始日期"], to: r["结束日期"], until: r["延长到"].padStart(5, "0") };
    });
}

/** 已批准的延长联课。没填网址 = 没有延长 */
function extendList_(useLast) {
  const url = extendUrl_();
  return url ? centralCached_("extend", url, () => extendFetch_(url), useLast) : [];
}

/** 那个学会那一天延长到几点；没有延长、或平时已经更晚 = ""。有两份批准就看比较晚的 */
function extendUntil_(list, club, date, end) {
  let until = "";
  list.forEach((x) => {
    if (x.club === club && x.from <= date && date <= x.to && x.until > end && x.until > until) until = x.until;
  });
  return until;
}

/** 系统设定页：接上 / 换 / 清空学会申请试算表的网址（只有拥有者） */
function saveExtendUrl(url) {
  const operatorEmail = requireAdmin_();
  if (!isOwner_()) throw new Error("⛔ 学会申请试算表只有系统账号（拥有者）可以改。");
  const clean = String(url || "").trim();
  if (clean) {
    try {
      extendFetch_(clean);
    } catch (e) {
      throw new Error("⛔ 读不到学会申请试算表，没有保存：" + (e && e.message ? e.message : e));
    }
  }
  return withScriptLock_(() => {
    const old = extendUrl_();
    PropertiesService.getScriptProperties().setProperty(EXTEND_PROP, clean);
    if (old !== clean) {
      logSpecialStatusAudit_("修改系统设定", operatorEmail, "学会申请试算表：" + (old || "（空）") + " → " + (clean || "（空）"));
    }
    return { success: true, connected: !!clean };
  });
}

/** 检查授权那一行 */
function extendReport_() {
  const url = extendUrl_();
  if (!url) return "・ 延长联课：还没填学会申请试算表的网址（系统设定 › 选项与设定），例常活动只显示平时的时间";
  const today = todayIso_();
  return "✔ 延长联课：读得到，已批准、还没结束的 " + extendFetch_(url).filter((x) => x.to >= today).length + " 份";
}

// ==================== 📅 合进画面、借用检查 ====================

/** 应用中心写的场地 → 本系统的场地编号（编号或名称都认）。对不上的回传 "" */
function routineVenueFinder_() {
  const codes = new Map();
  const list = getVenuesFromSheet_();
  list.forEach((v) => codes.set(routineKey_(v.code), v.code));
  list.forEach((v) => {
    if (v.name && !codes.has(routineKey_(v.name))) codes.set(routineKey_(v.name), v.code);
  });
  return (text) => codes.get(routineKey_(text)) || "";
}

/** from ~ to（含头尾）的例常活动，样子跟借用记录一样，多一个「例常」记号。读不到会抛错 */
function routineFor_(from, to, useLast) {
  if (!centralUrl_()) return [];
  const out = [];
  let venueOf = null;
  let extend = null;
  for (let year = Number(from.substring(0, 4)); year <= Number(to.substring(0, 4)); year++) {
    const data = routineYear_(String(year), useLast);
    const dates = data.dates.filter((d) => d >= from && d <= to);
    if (!dates.length || !data.rows.length) continue;
    if (!venueOf) {
      venueOf = routineVenueFinder_();
      extend = extendList_(useLast);
    }
    dates.forEach((date) => {
      const weekday = ROUTINE_WEEKDAYS[new Date(date + "T00:00:00Z").getUTCDay()];
      data.rows.forEach((r) => {
        if (r[3] !== weekday) return;
        const until = extendUntil_(extend, routineKey_(r[1]), date, r[6]);
        const end = until || r[6];
        out.push({
          ID: r[0] + "|" + date,
          场地: venueOf(r[4]) || r[4],
          活动: ROUTINE_EVENT + (until ? "（延长到 " + until + "）" : ""),
          单位: r[1] + (r[2] ? "-" + r[2] : ""), // 跟单位下拉选项（getUnitList_）同一种写法
          "时间(开始)": r[5],
          "时间(结束)": end,
          时间: r[5] + "-" + end,
          填写人: "",
          填写日期: "",
          使用日期: date,
          系统时间戳: "",
          例常: true,
          延长: !!until,
          备注: r[7],
        });
      });
    });
  }
  return out;
}

/** 给画面看的：读不到也不能让整页打不开，就只显示借用 */
function routineShow_(from, to) {
  try {
    return routineFor_(from, to, true);
  } catch (e) {
    console.error("读不到应用中心的例常活动：" + (e && e.message ? e.message : e));
    return [];
  }
}

function routineShowMonth_(month) {
  return routineShow_(month + "-01", month + "-31");
}

/** 借用检查：把这个月的例常活动加进冲突索引（buildMonthConflictIndex_ 叫）。读不到就挡下 */
function routineAddToIndex_(index, monthKey) {
  let list;
  try {
    list = routineFor_(monthKey + "-01", monthKey + "-31", false);
  } catch (e) {
    throw new Error("⛔ 现在读不到联课处应用中心或学会申请，不知道例常活动（和延长联课）有没有用到这间课室，先不能保存。请稍后再试。（" + (e && e.message ? e.message : e) + "）");
  }
  list.forEach((r) => {
    const start = timeStrToMinutes_(r["时间(开始)"]);
    const end = timeStrToMinutes_(r["时间(结束)"]);
    if (start === null || end === null || end <= start) return;
    const key = r["场地"] + "|" + r["使用日期"];
    if (!index.has(key)) index.set(key, []);
    index.get(key).push({ id: r.ID, event: r["活动"], start: start, end: end, display: r["时间"], routineUnit: r["单位"], extended: r.延长 });
  });
}

/** 检查授权那一行：今年起填了几天、几间；场地编号对不上的列出来 */
function routineReport_() {
  const year = todayIso_().substring(0, 4);
  const data = routineFetch_(year);
  const venueOf = routineVenueFinder_();
  const bad = Array.from(new Set(data.rows.map((r) => r[4]).filter((v) => !venueOf(v))));
  const text = "例常活动：" + year + " 年 " + data.dates.length + " 天、" + data.rows.length + " 行场地";
  return bad.length
    ? "・ " + text + "。这些场地在本系统找不到，不会显示、也不会挡借用，请到应用中心改成一样的编号：" + bad.join("、")
    : "✔ " + text;
}
