/**
 * Central.gs —— 统一权限：管理员从「联课处应用中心」（CCA-Portal）的「权限」分页读
 * （全局规范 lang-apps-script-permission.md，维护者定 2026-12-18；跟 Code.gs 共享全局作用域）
 *
 * 开关：Script Property CENTRAL_PERM_URL（系统设定页 › 管理员，只有拥有者能填）。空白 = 照用《系统设定》的【管理员邮箱】。
 * 接上之后：谁是管理员只看应用中心 venue 那一栏（只读，不写回去）；《系统设定》的【管理员姓名】只用来显示旧记录的姓名。
 * 读不到（网址错、没权限、少了栏）→ 除了拥有者，没有人是管理员。绝不退回旧名单。公开页面照常。
 *
 * 每次读都先看应用中心「设定」分页的「共用格式版本」：比 CENTRAL_FORMAT 大 = 当成读不到（维护者定 2026-12-30）。
 * 年份锁：那一年在应用中心「年份」分页锁住，借用和特殊状态都不能改（按使用日期算，维护者定 2026-12-30）。
 *
 * 用 SpreadsheetApp.openById 读：本项目没写 oauthScopes，本来就有试算表权限，这样不用加进阶服务、不用重新授权。
 */

/** 本系统在应用中心的系统代码。交付后不改 */
const APP_PERM_CODE = "venue";
/** 认得的应用中心「共用格式版本」 */
const CENTRAL_FORMAT = 1;
const CENTRAL_PROP = "CENTRAL_PERM_URL";
const CENTRAL_LAST_SECONDS = 21600; // 读不到时，最近一次的资料最多用 6 小时（CacheService 的上限）
const CLUBS_TTL = 300; // 秒：学会名单，约 5 分钟后生效，跟其它系统一样（维护者定 2027-01-01）
const CENTRAL_TTL = 60; // 秒：在应用中心改了，最多 1 分钟后生效（维护者定 2026-12-18，取代「立即生效」）

function centralId_(url) {
  const m = /^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{20,})/.exec(String(url || "").trim());
  return m ? m[1] : "";
}

function centralUrl_() {
  return String(PropertiesService.getScriptProperties().getProperty(CENTRAL_PROP) || "").trim();
}

/** 纯计算：「权限」整页的值 → { 邮箱: {role, name} }。同一个邮箱只认第一行；状态不是「使用中」= 没有角色 */
function centralParse_(values, code) {
  const text = (x) => String(x === null || x === undefined ? "" : x).trim();
  const head = (values[0] || []).map(text);
  const at = {};
  ["邮箱", "姓名", "状态", code].forEach((h) => {
    at[h] = head.indexOf(h);
    if (at[h] < 0) throw new Error("统一权限的「权限」分页没有「" + h + "」这一栏");
  });
  const out = {};
  values.slice(1).forEach((r) => {
    const email = text(r[at["邮箱"]]).toLowerCase();
    if (!email || Object.prototype.hasOwnProperty.call(out, email)) return;
    out[email] = { role: text(r[at["状态"]]) === "使用中" ? text(r[at[code]]) : "", name: text(r[at["姓名"]]) };
  });
  return out;
}

/** 一页的值 → [{标题: 文字}]；少了要用的栏就抛错。from = 谁的分页（错误消息用） */
function centralRows_(sheet, heads, from) {
  const text = (x) => String(x === null || x === undefined ? "" : x).trim();
  const values = sheet.getDataRange().getValues();
  const head = (values[0] || []).map(text);
  heads.forEach((h) => {
    if (head.indexOf(h) < 0) throw new Error((from || "应用中心") + "的「" + sheet.getName() + "」分页没有「" + h + "」这一栏");
  });
  return values.slice(1).map((r) => {
    const o = {};
    heads.forEach((h) => (o[h] = text(r[head.indexOf(h)])));
    return o;
  });
}

/** 打开应用中心，先看共用格式版本：没写 = 1；比认得的大 → 抛错（各处当成读不到） */
function centralOpen_(url) {
  const id = centralId_(url);
  if (!id) throw new Error("网址要像 https://docs.google.com/spreadsheets/d/…");
  const book = SpreadsheetApp.openById(id);
  const settings = book.getSheetByName("设定");
  const row = settings ? centralRows_(settings, ["项目", "值"]).find((r) => r["项目"] === "共用格式版本") : null;
  const version = (row && row["值"]) || "1";
  if (!(Number(version) <= CENTRAL_FORMAT)) {
    throw new Error("应用中心的格式改了，请更新这个系统（共用格式版本 " + version + "，这个系统只认得 " + CENTRAL_FORMAT + "）");
  }
  return book;
}

/** 直接读（出错会抛错）：保存网址时用来检查 */
function centralFetch_(url) {
  const sheet = centralOpen_(url).getSheetByName("权限");
  if (!sheet) throw new Error("那份试算表没有「权限」分页");
  return centralParse_(sheet.getDataRange().getValues(), APP_PERM_CODE);
}

/** 读到才缓存 1 分钟；读不到会抛错，也不缓存 */
function centralAll_() {
  const url = centralUrl_();
  const key = configCacheKey_("central:" + centralId_(url));
  let cache = null;
  try {
    cache = CacheService.getScriptCache();
    const hit = cache.get(key);
    if (hit) return JSON.parse(hit);
  } catch (e) {
    cache = null;
  }
  const all = centralFetch_(url);
  if (cache) {
    try {
      cache.put(key, JSON.stringify(all), CENTRAL_TTL);
    } catch (e) {
      // 太大放不进缓存就每次直接读
    }
  }
  return all;
}

/** 接上后的管理员名单 Map<email, 姓名>（读不到会抛错，checkAdminWhitelist_ 会当成没有权限） */
function centralAdmins_() {
  const all = centralAll_();
  const admins = new Map();
  Object.keys(all).sort().forEach((email) => {
    if (all[email].role === "管理员") admins.set(email, all[email].name);
  });
  return admins;
}

/** 「访问被拒绝」页：接上了但读不到应用中心时，说明不是账号的问题 */
function centralProblemHtml_() {
  if (!centralUrl_()) return "";
  try {
    centralAll_();
    return "";
  } catch (e) {
    return "<p>⚠️ 现在读不到联课处应用中心，只有系统账号能进入：" + escapeHtmlServer_(e && e.message ? e.message : e) + "</p>";
  }
}

/**
 * 读别的系统的资料，缓存 1 分钟（跟权限一样；ttl 可以另外给）；另外留一份「最近一次」6 小时。
 * useLast = 读不到时可以用最近一次的（只给显示用）；不然读不到就抛错
 */
function centralCached_(name, url, producer, useLast, ttl) {
  const key = configCacheKey_(name + ":" + centralId_(url));
  let cache = null;
  try {
    cache = CacheService.getScriptCache();
    const hit = cache.get(key);
    if (hit) return JSON.parse(hit);
  } catch (e) {
    cache = null;
  }
  let data;
  try {
    data = producer();
  } catch (e) {
    const last = useLast && cache ? cache.get(key + ":last") : null;
    if (!last) throw e;
    return JSON.parse(last);
  }
  if (cache) {
    try {
      const text = JSON.stringify(data);
      cache.put(key, text, ttl || CENTRAL_TTL);
      cache.put(key + ":last", text, CENTRAL_LAST_SECONDS);
    } catch (e) {
      // 太大放不进缓存就每次直接读
    }
  }
  return data;
}

// ==================== 🏢 借用单位 ====================

/** 学会（字母开头）才从应用中心读；行政单位（数字开头）应用中心没有，照用《系统设定》 */
function isClubUnit_(unit) {
  return /^[A-Za-z]/.test(String(unit || "").trim());
}

/** 应用中心「学会」分页 → [[代码, 学会名称, 使用中?]]。读不到会抛错 */
function centralClubs_(useLast) {
  const url = centralUrl_();
  return centralCached_("clubs", url, () => {
    const sheet = centralOpen_(url).getSheetByName("学会");
    if (!sheet) throw new Error("应用中心没有「学会」分页");
    return centralRows_(sheet, ["代码", "学会名称", "状态"])
      .filter((r) => r["代码"])
      .map((r) => [r["代码"], r["学会名称"], r["状态"] === "使用中"]);
  }, useLast, CLUBS_TTL);
}

/**
 * 单位下拉选项 = 《系统设定》的行政单位 + 应用中心「使用中」的学会（维护者定 2027-01-01，R-CL-05）。
 * 《系统设定》里的学会，应用中心有同一个代码的就不用本系统那一份；应用中心没有的照样列出来。
 * 没接上、读不到 = 照用《系统设定》（名单只是选项，不影响权限和借用检查）
 */
function getUnitList_() {
  const local = getUnitsFromSheet_();
  if (!centralUrl_()) return local;
  let clubs;
  try {
    clubs = centralClubs_(true);
  } catch (e) {
    console.error("读不到应用中心的学会名单：" + (e && e.message ? e.message : e));
    return local;
  }
  const codes = new Set(clubs.map((c) => unitCode_(c[0])));
  return local
    .filter((u) => !(isClubUnit_(u) && codes.has(unitCode_(u))))
    .concat(clubs.filter((c) => c[2]).map((c) => c[0] + "-" + c[1]))
    .sort();
}

/**
 * 系统设定「单位」分页：应用中心已经有的学会（含停用的）不列，只列本系统自己要管的（维护者定 2027-01-01，R-CL-06）。
 * 藏起来的照样留在《系统设定》里（退回不用应用中心时还在）。没接上、读不到 = 全部列出来
 * 回传 { shown: [行], hidden: [行], clubs: [[代码, 名称, 使用中?]] }
 */
function splitUnitRows_(rows) {
  let clubs = [];
  if (centralUrl_()) {
    try {
      clubs = centralClubs_(true);
    } catch (e) {
      console.error("读不到应用中心的学会名单：" + (e && e.message ? e.message : e));
    }
  }
  const codes = new Set(clubs.map((c) => unitCode_(c[0])));
  const central = (r) => isClubUnit_(r.name) && codes.has(unitCode_(r.name));
  return { shown: rows.filter((r) => !central(r)), hidden: rows.filter(central), clubs: clubs };
}

/** 检查授权那一行：几个学会、几个行政单位、本系统自己加的学会 */
function unitReport_() {
  const clubs = centralClubs_(false);
  const codes = new Set(clubs.map((c) => unitCode_(c[0])));
  const local = getUnitsFromSheet_();
  const own = local.filter(isClubUnit_);
  const extra = own.filter((u) => !codes.has(unitCode_(u)));
  return "✔ 单位：应用中心的学会 " + clubs.filter((c) => c[2]).length + " 个、本系统的行政单位 " + (local.length - own.length) + " 个" +
    (extra.length ? "、本系统自己加的学会 " + extra.length + " 个（应用中心没有）：" + extra.join("、") : "");
}

// ==================== 🔒 年份锁 ====================

/** 锁住的年份 ["2026", …]。同一年只认第一行；应用中心还没有「年份」分页 = 从来没锁过。读不到会抛错，也不缓存 */
function centralLockedYears_() {
  const url = centralUrl_();
  const key = configCacheKey_("years:" + centralId_(url));
  let cache = null;
  try {
    cache = CacheService.getScriptCache();
    const hit = cache.get(key);
    if (hit) return JSON.parse(hit);
  } catch (e) {
    cache = null;
  }
  const sheet = centralOpen_(url).getSheetByName("年份");
  const seen = new Set();
  const list = [];
  (sheet ? centralRows_(sheet, ["年份", "状态"]) : []).forEach((r) => {
    if (seen.has(r["年份"])) return;
    seen.add(r["年份"]);
    if (r["状态"] === "锁住") list.push(r["年份"]);
  });
  if (cache) {
    try {
      cache.put(key, JSON.stringify(list), CENTRAL_TTL);
    } catch (e) {
      // 存不进缓存就每次直接读
    }
  }
  return list;
}

/** 写入之前叫：这些使用日期有哪一年锁住就抛错，整批不写（系统账号也一样）。没接上应用中心 = 不锁 */
function assertYearsUnlocked_(dates) {
  if (!centralUrl_()) return;
  let locked;
  try {
    locked = centralLockedYears_();
  } catch (e) {
    throw new Error("⛔ 现在读不到联课处应用中心，不知道年份有没有锁住，先不能保存。请稍后再试。（" + (e && e.message ? e.message : e) + "）");
  }
  const hit = Array.from(new Set(dates.map((d) => normalizeDateToISO_(d).substring(0, 4)))).filter((y) => locked.indexOf(y) !== -1);
  if (hit.length) {
    throw new Error("⛔ " + hit.sort().join("、") + " 年已经锁住，只能看不能改。真的要改，请系统账号到「联课处应用中心 › 系统设定 › 年份」解锁。");
  }
}

/** 系统设定页：接上 / 换 / 清空统一权限试算表的网址（只有拥有者） */
function saveCentralPermUrl(url) {
  const operatorEmail = requireAdmin_();
  if (!isOwner_()) throw new Error("⛔ 统一权限试算表只有系统账号（拥有者）可以改。");
  const clean = String(url || "").trim();
  if (clean) {
    try {
      centralFetch_(clean);
    } catch (e) {
      throw new Error("⛔ 读不到统一权限试算表，没有保存：" + (e && e.message ? e.message : e));
    }
  }
  return withScriptLock_(() => {
    const old = centralUrl_();
    PropertiesService.getScriptProperties().setProperty(CENTRAL_PROP, clean);
    if (old !== clean) {
      logSpecialStatusAudit_("修改系统设定", operatorEmail, (clean ? "接上统一权限" : "退回自己的管理员名单") + "：" + (old || "（空）") + " → " + (clean || "（空）"));
    }
    return { success: true, connected: !!clean };
  });
}
