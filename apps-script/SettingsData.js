/**
 * ====================================================================
 * ⚙️ 系统设定页面的读写（线上叫 SettingsData.gs）
 * ====================================================================
 * 网页 ?page=settings（Settings.html）用来编辑《系统设定》表的七个清单：
 *   场地（A 栏编号、B 栏名称，按位置）、单位（名称 + 格子底色）、管理员（邮箱 + 姓名）、
 *   假期（月 / 开始日 / 结束日，可以加年份和名称）、假期订阅（网址 / 关键字 / 名称）、特殊状态种类（名称 + 格子底色）、
 *   每日通知的收件人（邮箱 + 姓名，Notify.gs）。
 * 每个清单分开保存。保存 = 把那几栏第 2 行以下清空，再照网页上的顺序重新写入；
 * 表头和其他栏位不动。
 *
 * - 读、写都要管理员；管理员名单只有拥有者能改（避免管理员互相加减、或把自己锁在外面）。
 * - 防止覆盖别人的改动：读的时候回传每个清单的 stamp（内容的 MD5），保存时在锁里重新算，
 *   不一样就拒绝（有人在表格里直接改过，或另一个管理员刚保存过）。
 * - 写入一律 appendRowsAsText_()（纯文本，"01" 不会变成 1、"=" 开头不会变公式）。
 * - 保存后清设定缓存，网页重新整理就看到新设定；写一笔操作日志。
 */

const SETTINGS_SECTIONS = ["venues", "units", "admins", "holidays", "holidayFeeds", "statuses", "notifyEmails"];
const SETTINGS_SECTION_LABELS = {
  venues: "场地",
  units: "单位",
  admins: "管理员",
  holidays: "假期",
  holidayFeeds: "假期订阅",
  statuses: "特殊状态种类",
  notifyEmails: "每日通知收件人",
};
const SETTINGS_MAX_ROWS = 500;
const SETTINGS_HEX_RE = /^#[0-9a-f]{6}$/i;

// 各清单在《系统设定》表里是哪几栏（1-index）。找表头的规则跟各个读取函数一致；
// 找不到的栏回传 0，保存时会在最右边新增一栏（标准表头）。
function settingsColumns_(sheet) {
  const lastColumn = Math.max(sheet.getLastColumn(), 2);
  const raw = sheet.getRange(1, 1, 1, lastColumn).getValues()[0];
  const stripped = raw.map((h) => String(h || "").replace(/\s+/g, ""));
  const holidayHeaders = stripped.map((h) => h.replace(/（/g, "(").replace(/）/g, ")"));
  const find = (name) => stripped.indexOf(name) + 1;

  const monthCol = holidayHeaders.findIndex((h) => h.indexOf("假期设定") === 0) + 1;
  const findAfter = (exact, prefix) => {
    const exactIdx = holidayHeaders.indexOf(exact);
    if (exactIdx !== -1) return exactIdx + 1;
    if (!monthCol) return 0;
    for (let i = monthCol; i < holidayHeaders.length; i++) {
      if (holidayHeaders[i].indexOf(prefix) === 0) return i + 1;
    }
    return 0;
  };
  return {
    venueCode: 1,
    venueName: 2,
    unit: find("单位"),
    adminEmail: find("管理员邮箱"),
    adminName: find("管理员姓名"),
    holidayMonth: monthCol,
    holidayStart: findAfter("开始(日期)", "开始"),
    holidayEnd: findAfter("结束(日期)", "结束"),
    holidayYear: find("假期年份"),
    holidayName: find("假期名称"),
    feedUrl: find("假期订阅网址"),
    feedKeywords: find("假期订阅关键字"),
    feedName: find("假期订阅名称"),
    status: find("特殊状态") || find("状态"),
    notifyEmail: find("通知邮箱"),
    notifyName: find("通知姓名"),
  };
}

// 新增栏位时用的标准表头
const SETTINGS_NEW_HEADERS = {
  unit: "单位",
  adminEmail: "管理员邮箱",
  adminName: "管理员姓名",
  holidayMonth: "假期设定(月)",
  holidayStart: "开始(日期)",
  holidayEnd: "结束(日期)",
  holidayYear: "假期年份",
  holidayName: "假期名称",
  feedUrl: "假期订阅网址",
  feedKeywords: "假期订阅关键字",
  feedName: "假期订阅名称",
  status: "特殊状态",
  notifyEmail: "通知邮箱",
  notifyName: "通知姓名",
};

// 每个清单用到哪几栏；colorKey = 要连底色一起读写的那一栏
const SETTINGS_SECTION_COLUMNS = {
  venues: { keys: ["venueCode", "venueName"] },
  units: { keys: ["unit"], colorKey: "unit" },
  admins: { keys: ["adminEmail", "adminName"] },
  holidays: { keys: ["holidayMonth", "holidayStart", "holidayEnd", "holidayYear", "holidayName"] },
  holidayFeeds: { keys: ["feedUrl", "feedKeywords", "feedName"] },
  statuses: { keys: ["status"], colorKey: "status" },
  notifyEmails: { keys: ["notifyEmail", "notifyName"] },
};

function settingsCellText_(v) {
  if (v === null || v === undefined) return "";
  return String(v).trim();
}

function settingsColor_(c) {
  const color = String(c || "").toLowerCase();
  return SETTINGS_HEX_RE.test(color) && color !== "#ffffff" ? color : "";
}

// 读一个清单的原始内容（照表格顺序，整行空白的跳过；不去重复，网页上看到的就是表格里的样子）
function readSettingsSection_(sheet, cols, section) {
  const def = SETTINGS_SECTION_COLUMNS[section];
  const lastRow = sheet.getLastRow();
  const colNums = def.keys.map((k) => cols[k]);
  // 还没有订阅栏（从没保存过）= 默认订阅学校行事历；保存成空的 = 不订阅
  if (section === "holidayFeeds" && !colNums[0]) return HOLIDAY_FEED_DEFAULTS.map((f) => Object.assign({}, f));
  if (lastRow <= 1 || !colNums[0]) return [];
  const count = lastRow - 1;
  const columns = colNums.map((c) =>
    c ? sheet.getRange(2, c, count, 1).getValues().map((r) => settingsCellText_(r[0])) : null,
  );
  const colors = def.colorKey
    ? sheet.getRange(2, cols[def.colorKey], count, 1).getBackgrounds().map((r) => settingsColor_(r[0]))
    : null;

  const rows = [];
  for (let i = 0; i < count; i++) {
    const v = columns.map((col) => (col ? col[i] : ""));
    if (v.every((x) => !x)) continue;
    if (section === "venues") rows.push({ code: v[0], name: v[1] });
    else if (section === "units") rows.push({ name: v[0], color: colors[i] });
    else if (section === "admins" || section === "notifyEmails") rows.push({ email: v[0], name: v[1] });
    else if (section === "holidays") rows.push({ month: v[0], start: v[1], end: v[2], year: v[3], name: v[4] });
    else if (section === "holidayFeeds") rows.push({ url: v[0], keywords: v[1], name: v[2] });
    else rows.push({ name: v[0], color: colors[i] });
  }
  return rows;
}

function settingsStamp_(rows) {
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.MD5,
    JSON.stringify(rows),
    Utilities.Charset.UTF_8,
  );
  return bytes.map((b) => ((b + 256) % 256).toString(16).padStart(2, "0")).join("");
}

function requireSettingsSheet_() {
  const sheet = getSettingsSheet_();
  if (!sheet) throw new Error("⛔ 找不到《系统设定》工作表（也找不到旧名字《场地编号》），请先在试算表里建好。");
  return sheet;
}

/**
 * 按邮箱从学校通讯录查姓名（全局规范 lang-apps-script.md 第 8 节）；查到、查不到都记 6 小时。
 * 查不到（校外邮箱、没开通讯录共享、还没授权、出错）回传 ''，不报错。只用来显示，不判断权限。
 * 一定要按邮箱查：网页以部署者身份执行，people/me 永远是拥有者。
 */
function directoryName_(email) {
  const key = String(email || "").trim().toLowerCase();
  if (!key) return "";
  try {
    return directoryLookup_(key);
  } catch (e) {
    console.warn("查不到学校通讯录：" + e.message);
    return "";
  }
}

function directoryLookup_(email) {
  const cache = CacheService.getScriptCache();
  const cacheKey = configCacheKey_("dir|" + email);
  const hit = cache.get(cacheKey);
  if (hit) return JSON.parse(hit).name;
  const res = People.People.searchDirectoryPeople({
    query: email,
    readMask: "names,emailAddresses",
    sources: ["DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE"],
  });
  // query 是前缀搜寻，可能回传别人：再比对一次邮箱完全相同
  const person = ((res && res.people) || []).find((p) =>
    (p.emailAddresses || []).some((a) => String(a.value || "").toLowerCase() === email),
  );
  const found = person && person.names && person.names[0];
  const name = found ? String(found.displayName || "").trim() : "";
  cache.put(cacheKey, JSON.stringify({ name: name }), 21600);
  return name;
}

/** 系统设定页：打完邮箱就查姓名给管理员核对 */
function lookupDirectoryName(email) {
  requireAdmin_();
  return directoryName_(email);
}

// 通知收件人：姓名以通讯录为准，查不到才用表格里存的。auto = 通讯录查到的（网页锁住不用手填）
function withDirectoryNames_(section, rows) {
  if (section !== "notifyEmails") return rows;
  return rows.map((r) => {
    const name = directoryName_(r.email);
    return name ? { email: r.email, name: name, auto: true } : r;
  });
}

/** 系统设定页面：一次读出全部清单（管理员才能看） */
function getSystemSettings() {
  requireAdmin_();
  const sheet = requireSettingsSheet_();
  const cols = settingsColumns_(sheet);
  const sections = {};
  SETTINGS_SECTIONS.forEach((section) => {
    const rows = readSettingsSection_(sheet, cols, section);
    sections[section] = sectionForPage_(section, rows);
  });
  const central = centralStatusForSettings_(sections);
  if (central.on) central.clubs = sections.units.clubs;
  return {
    central: central,
    notify: notifyStateForSettings_(),
    sheetName: sheet.getName(),
    legacyName: sheet.getName() === LEGACY_SETTINGS_SHEET_NAME,
    isOwner: isOwner_(),
    sections: sections,
  };
}

// 接上统一权限时，「管理员」分页改成显示应用中心的名单（只能看）。网址只给拥有者
function centralStatusForSettings_(sections) {
  const url = centralUrl_();
  if (!url) return { on: false };
  const out = { on: true, error: "", extend: !!extendUrl_(), minutes: CENTRAL_TTL / 60, clubMinutes: CLUBS_TTL / 60 };
  if (isOwner_()) {
    out.url = url;
    out.extendUrl = extendUrl_();
  }
  let rows = [];
  try {
    rows = Array.from(centralAdmins_().entries()).map(([email, name]) => ({ email: email, name: name }));
  } catch (e) {
    out.error = "读不到统一权限，现在只有系统账号能进管理端：" + (e && e.message ? e.message : e);
  }
  sections.admins = { rows: rows, stamp: "" };
  return out;
}

// 检查、整理网页送来的清单；有问题就丢出 ⛔ 讯息（指出第几行）
function normalizeSettingsRows_(section, rows) {
  if (!Array.isArray(rows)) throw new Error("⛔ 资料格式不对，请重新载入页面再试。");
  if (rows.length > SETTINGS_MAX_ROWS) throw new Error(`⛔ 一个清单最多 ${SETTINGS_MAX_ROWS} 行。`);
  const seen = new Set();
  const out = [];
  const text = (v) => settingsCellText_(v);
  const dupCheck = (key, lineNo, label) => {
    const k = key.replace(/\s+/g, "").toLowerCase();
    if (seen.has(k)) throw new Error(`⛔ 第 ${lineNo} 行的${label}「${key}」重复了。`);
    seen.add(k);
  };
  const dayOrEmpty = (v, lineNo, label) => {
    const s = text(v);
    if (!s) return "";
    const n = Number(s);
    if (!Number.isInteger(n) || n < 1 || n > 31) throw new Error(`⛔ 第 ${lineNo} 行的${label}要填 1～31。`);
    return String(n).padStart(2, "0");
  };

  rows.forEach((r, i) => {
    const lineNo = i + 1;
    r = r || {};
    if (section === "venues") {
      const code = text(r.code);
      const name = text(r.name);
      if (!code && !name) return;
      if (!code) throw new Error(`⛔ 第 ${lineNo} 行的场地编号不能空白。`);
      dupCheck(code, lineNo, "场地编号");
      out.push({ code: code, name: name });
    } else if (section === "units" || section === "statuses") {
      const name = text(r.name);
      if (!name) return;
      dupCheck(name, lineNo, section === "units" ? "单位" : "状态");
      const color = String(r.color || "").toLowerCase();
      if (color && !SETTINGS_HEX_RE.test(color)) throw new Error(`⛔ 第 ${lineNo} 行的颜色格式不对。`);
      out.push({ name: name, color: settingsColor_(color) });
    } else if (section === "admins" || section === "notifyEmails") {
      const email = text(r.email).toLowerCase();
      const name = text(r.name);
      if (!email && !name) return;
      if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)) throw new Error(`⛔ 第 ${lineNo} 行的邮箱格式不对。`);
      dupCheck(email, lineNo, "邮箱");
      out.push({ email: email, name: name });
    } else if (section === "holidayFeeds") {
      const name = text(r.name);
      if (!name && !text(r.url)) return;
      if (!name) throw new Error(`⛔ 第 ${lineNo} 行要填名称。`);
      const url = normalizeFeedUrl_(r.url);
      if (!url) throw new Error(`⛔ 第 ${lineNo} 行的网址不对。请贴日历的「iCal 格式公开网址」（结尾是 .ics）、Google 日历的分享网址，或日历 ID。`);
      if (out.length >= 5) throw new Error("⛔ 最多订阅 5 个日历。");
      dupCheck(url, lineNo, "网址");
      out.push({ url: url, keywords: text(r.keywords), name: name });
    } else {
      const monthText = text(r.month);
      const startText = text(r.start);
      const endText = text(r.end);
      const yearText = text(r.year);
      const name = text(r.name);
      if (!monthText && !startText && !endText && !yearText && !name) return;
      if (yearText && !/^20\d{2}$/.test(yearText)) throw new Error(`⛔ 第 ${lineNo} 行的年份要填 4 位数（例如 2027），每年都一样就留空。`);
      const month = Number(monthText);
      if (!Number.isInteger(month) || month < 1 || month > 12) throw new Error(`⛔ 第 ${lineNo} 行的月份要填 1～12。`);
      const start = dayOrEmpty(startText, lineNo, "开始日");
      const end = dayOrEmpty(endText, lineNo, "结束日");
      if (!start && !end) throw new Error(`⛔ 第 ${lineNo} 行至少要填开始日或结束日。`);
      out.push({ month: String(month).padStart(2, "0"), start: start, end: end, year: yearText, name: name });
    }
  });
  return out;
}

// 把整理好的清单变成每一栏要写的值
function settingsRowsToColumns_(section, rows) {
  if (section === "venues") return [rows.map((r) => r.code), rows.map((r) => r.name)];
  if (section === "units" || section === "statuses") return [rows.map((r) => r.name)];
  if (section === "admins" || section === "notifyEmails") return [rows.map((r) => r.email), rows.map((r) => r.name)];
  if (section === "holidayFeeds") return [rows.map((r) => r.url), rows.map((r) => r.keywords), rows.map((r) => r.name)];
  return [rows.map((r) => r.month), rows.map((r) => r.start), rows.map((r) => r.end), rows.map((r) => r.year), rows.map((r) => r.name)];
}

/**
 * 一个清单给网页看的样子 { rows, stamp }。「单位」不列应用中心已经有的学会；
 * stamp 连「哪些没列出来」一起算：打开页面后应用中心的名单变了，保存会被拒绝，不会漏掉或重复
 */
function sectionForPage_(section, rows) {
  if (section !== "units") return { rows: withDirectoryNames_(section, rows), stamp: settingsStamp_(rows) };
  const split = splitUnitRows_(rows);
  return {
    rows: split.shown,
    stamp: settingsStamp_([rows, split.hidden]),
    clubs: split.clubs.filter((c) => c[2]).map((c) => c[0] + "-" + c[1]),
  };
}

// 「单位」保存：应用中心已经有的学会不能在这里加；没列给网页看的接回后面，不会被删掉
function unitRowsToSave_(rows, current) {
  const split = splitUnitRows_(current);
  const names = new Map(split.clubs.map((c) => [unitCode_(c[0]), c[0] + "-" + c[1]]));
  rows.forEach((r) => {
    if (isClubUnit_(r.name) && names.has(unitCode_(r.name))) {
      throw new Error(`⛔ 「${r.name}」应用中心已经有了（${names.get(unitCode_(r.name))}），不用在这里加。要改名称或停用，请到「联课处应用中心 › 系统设定 › 学会」。`);
    }
  });
  return rows.concat(split.hidden);
}

function settingsSummary_(section, rows) {
  if (section === "venues") return `场地 ${rows.length} 个`;
  if (section === "units") return `单位 ${rows.length} 个`;
  if (section === "admins") return `管理员 ${rows.length} 位`;
  if (section === "holidays") return `假期 ${rows.length} 段`;
  if (section === "notifyEmails") return `每日通知收件人 ${rows.length} 位`;
  if (section === "holidayFeeds") return `假期订阅 ${rows.length} 个`;
  return `特殊状态种类 ${rows.length} 个`;
}

/**
 * 保存一个清单。stamp = 打开页面时读到的版本；表格在那之后被改过就拒绝。
 * 回传 { success, rows, stamp }（保存后重新读出来的内容）。
 */
function saveSystemSettingsSection(section, rows, stamp) {
  const operatorEmail = requireAdmin_(); // 🛡️ 写入前强制校验管理员白名单
  if (SETTINGS_SECTIONS.indexOf(section) === -1) throw new Error("⛔ 不认得的设定项目。");
  if (section === "admins" && !isOwner_()) {
    throw new Error("⛔ 管理员名单只有系统拥有者可以修改。");
  }
  if (section === "admins" && centralUrl_()) {
    throw new Error("⛔ 本系统已接上统一权限，请到「联课处应用中心 › 系统设定 › 权限」改。");
  }
  let clean = withDirectoryNames_(section, normalizeSettingsRows_(section, rows)); // 锁外面查通讯录
  if (section === "venues" && clean.length === 0) {
    throw new Error("⛔ 至少要留一个场地。");
  }

  return withScriptLock_(() => {
    const sheet = requireSettingsSheet_();
    let cols = settingsColumns_(sheet);
    const before = readSettingsSection_(sheet, cols, section);
    if (sectionForPage_(section, before).stamp !== stamp) {
      throw new Error("⛔ 《系统设定》在你打开这页之后被改过了（可能有人直接改了表格，或另一位管理员刚保存" +
        (section === "units" ? "，或应用中心的学会名单改了" : "") + "）。请按「重新载入」再改一次。");
    }
    if (section === "units") clean = unitRowsToSave_(clean, before);

    // 缺的栏位加在最右边（例如表格还没有【特殊状态】栏）
    const def = SETTINGS_SECTION_COLUMNS[section];
    def.keys.forEach((key) => {
      if (cols[key]) return;
      const newCol = sheet.getLastColumn() + 1;
      if (newCol > sheet.getMaxColumns()) sheet.insertColumnsAfter(sheet.getMaxColumns(), 1);
      sheet.getRange(1, newCol).setValue(SETTINGS_NEW_HEADERS[key]);
      cols = settingsColumns_(sheet);
    });

    // 先清空这几栏第 2 行以下（文字；有颜色的栏连底色一起清），再照顺序写入
    const lastRow = sheet.getLastRow();
    const colNums = def.keys.map((k) => cols[k]);
    if (lastRow > 1) {
      colNums.forEach((c) => {
        const range = sheet.getRange(2, c, lastRow - 1, 1);
        range.clearContent();
        if (def.colorKey && c === cols[def.colorKey]) range.setBackground(null);
      });
    }
    const columns = settingsRowsToColumns_(section, clean);
    colNums.forEach((c, i) => {
      appendRowsAsText_(sheet, columns[i].map((v) => [v]), c, 2);
    });
    if (def.colorKey && clean.length > 0) {
      sheet
        .getRange(2, cols[def.colorKey], clean.length, 1)
        .setBackgrounds(clean.map((r) => [r.color || null]));
    }

    clearConfigCache_();
    logSpecialStatusAudit_("修改系统设定", operatorEmail, `${SETTINGS_SECTION_LABELS[section]}：${settingsSummary_(section, clean)}`);

    const saved = readSettingsSection_(sheet, settingsColumns_(sheet), section);
    return Object.assign({ success: true }, sectionForPage_(section, saved));
  });
}

/** 把旧名字《场地编号》的工作表改名成《系统设定》（只有拥有者能按） */
function renameSettingsSheetToNewName() {
  requireAdmin_();
  if (!isOwner_()) throw new Error("⛔ 工作表改名只有系统拥有者可以操作。");
  return withScriptLock_(() => {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (ss.getSheetByName(SETTINGS_SHEET_NAME)) return { success: true, sheetName: SETTINGS_SHEET_NAME };
    const sheet = ss.getSheetByName(LEGACY_SETTINGS_SHEET_NAME);
    if (!sheet) throw new Error("⛔ 找不到《场地编号》工作表。");
    sheet.setName(SETTINGS_SHEET_NAME);
    clearConfigCache_();
    logSpecialStatusAudit_("修改系统设定", Session.getActiveUser().getEmail(), "工作表《场地编号》改名为《系统设定》");
    return { success: true, sheetName: SETTINGS_SHEET_NAME };
  });
}
