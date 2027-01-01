/**
 * Public.gs —— 公开资料的唯一出口（线上叫 Public.gs，跟 Code.gs 共享全局作用域）
 *
 * 部署是「任何人，不用登入」（维护者定 2026-11-28），所以矩阵总表、日历、电视看板拿到的资料
 * 一律经过这里的白名单（lang-apps-script.md 第 2 节）：
 *   - 只回传画面要用的栏位；画面要多显示一样东西，才加进 PUBLIC_RECORD_FIELDS。
 *   - 「填写人」只给姓名，拿掉 email（维护者定 2026-12-15）。管理端要完整资料用 adminReadMonth()。
 *   - 参数先检查格式，区间最多 PUBLIC_MAX_RANGE_DAYS 天，避免有人一次读整个资料库。
 */

const PUBLIC_RECORD_FIELDS = ["场地", "活动", "单位", "时间(开始)", "时间(结束)", "时间", "使用日期", "填写日期", "填写人", "例常"];
const PUBLIC_MAX_RANGE_DAYS = 120;

/** 公开页面叫的唯一函数：kind = 要哪一种资料（见 PUBLIC_DATA_KINDS） */
function getPublicData(kind, a, b) {
  const fn = PUBLIC_DATA_KINDS[kind];
  if (!fn || !Object.prototype.hasOwnProperty.call(PUBLIC_DATA_KINDS, kind)) throw new Error("⛔ 不认得的资料种类。");
  return fn(a, b);
}

const PUBLIC_DATA_KINDS = {
  venues: () => getVenuesFromSheet_(),
  units: () => getUnitList_(),
  unitColors: () => getUnitColorMap_(),
  specialTypes: () => getSpecialStatusesFromSheet_(),
  holidays: () => getHolidaySettings_(),
  monthRecords: (month) => readRecordsForMonth_(publicMonth_(month)).concat(routineShowMonth_(month)).map(publicRecord_),
  monthStatus: (month) => readSpecialStatusForMonth_(publicMonth_(month)).map(publicStatus_),
  rangeRecords: (from, to) => {
    publicRange_(from, to);
    return readRecordsForRange_(from, to).concat(routineShow_(from, to)).map(publicRecord_);
  },
  rangeStatus: (from, to) => {
    publicRange_(from, to);
    return readSpecialStatusForRange_(from, to).map(publicStatus_);
  },
  tvWeek: () => {
    const d = getTvBoardWeekData_();
    if (d && Array.isArray(d.records)) d.records = d.records.map(publicRecord_);
    if (d && Array.isArray(d.specialStatus)) d.specialStatus = d.specialStatus.map(publicStatus_);
    return d;
  },
};

/** 管理端矩阵：这个月的完整记录（含 ID、系统时间戳、填写人 email）+ 学会的例常活动（例常 = true，只能看不能改），只给管理员 */
function adminReadMonth(monthKey) {
  requireAdmin_();
  return readRecordsForMonth_(publicMonth_(monthKey)).concat(routineShowMonth_(monthKey));
}

/**
 * 过渡用（1.0.0）：部署新版时还开着的电视看板是旧网页，会叫这个旧名字；电视 6 小时内会自己
 * 重新载入成新网页。下一个版本移除。回传的资料一样经过白名单。
 */
function getTvBoardWeekData() {
  return getPublicData("tvWeek");
}

function publicMonth_(month) {
  const m = String(month || "");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) throw new Error("⛔ 月份格式不对：" + m);
  return m;
}

function publicRange_(from, to) {
  const re = /^\d{4}-\d{2}-\d{2}$/;
  if (!re.test(String(from || "")) || !re.test(String(to || ""))) throw new Error("⛔ 日期格式不对。");
  const days = (Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000;
  if (!(days >= 0) || days > PUBLIC_MAX_RANGE_DAYS) throw new Error("⛔ 日期范围太大。");
}

/** 「姓名 (email)」→「姓名」；只有 email 的旧资料 →「管理员」 */
function publicFiller_(text) {
  const s = String(text || "")
    .replace(/\(?\s*[^\s()<>]+@[^\s()<>]+\s*\)?/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return s || (String(text || "").trim() ? "管理员" : "");
}

function publicRecord_(r) {
  const o = {};
  PUBLIC_RECORD_FIELDS.forEach((k) => {
    if (r[k] !== undefined) o[k] = k === "填写人" ? publicFiller_(r[k]) : r[k];
  });
  return o;
}

function publicStatus_(s) {
  return {
    venueCode: s.venueCode,
    venueName: s.venueName,
    status: s.status,
    color: s.color,
    date: s.date,
    filler: publicFiller_(s.filler),
  };
}
