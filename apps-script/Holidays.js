/**
 * ====================================================================
 * 🇲🇾 从网上抓马来西亚公共假期（线上叫 Holidays.gs）
 * ====================================================================
 * 系统设定 › 假期 的「抓取公共假期」按钮用（维护者定 2026-12-27，R-HD-06）。
 * 只负责抓和整理，不写入：管理员在网页上勾选、按保存，才走原本的 saveSystemSettingsSection。
 *
 * 来源是 Google 公开的「马来西亚假期」日历（ics 文字档），不用登入、不用密钥，也不送出任何资料。
 * 需要「连接外部服务」权限（UrlFetchApp）：第一次部署前，拥有者要先在编辑器运行一次任何函数授权。
 * 说明栏的写法：Public holiday = 全国；Public holiday in A, B = 只有这些州；Observance = 普通节日（不放假）。
 */
const PUBLIC_HOLIDAY_ICS_URL =
  "https://calendar.google.com/calendar/ical/en.malaysia%23holiday%40group.v.calendar.google.com/public/basic.ics";

// 英文名 → 中文名；没列到的照英文显示，管理员可以在网页上自己改
const PUBLIC_HOLIDAY_NAMES = {
  "New Year's Day": "元旦",
  "Thaipusam": "大宝森节",
  "Federal Territory Day": "联邦直辖区日",
  "Chinese New Year's Day": "农历新年（初一）",
  "Second Day of Chinese New Year": "农历新年（初二）",
  "Chinese New Year Holiday": "农历新年假期",
  "Nuzul Al-Quran": "可兰经降世日",
  "Hari Raya Puasa": "开斋节（第一天）",
  "Hari Raya Puasa Holiday Day 2": "开斋节（第二天）",
  "Hari Raya Puasa Holiday": "开斋节假期",
  "Good Friday": "耶稣受难日",
  "Labour Day": "劳动节",
  "Hari Raya Haji": "哈芝节",
  "Hari Raya Haji (Day 2)": "哈芝节（第二天）",
  "Hari Raya Haji holiday": "哈芝节假期",
  "Day of Arafat": "阿拉法特日",
  "Wesak Day": "卫塞节",
  "The Yang di-Pertuan Agong's Birthday": "国家元首诞辰",
  "Muharram": "回历新年",
  "The Prophet Muhammad's Birthday": "先知穆罕默德诞辰",
  "Malaysia's National Day": "国庆日",
  "Malaysia Day": "马来西亚日",
  "Diwali": "屠妖节",
  "Christmas Day": "圣诞节",
  "Isra and Mi'raj": "登霄节",
};

/** 抓某一年的公共假期：[{ date, name, states, tentative }]；states 空清单 = 全国。只给管理员 */
function fetchPublicHolidays(year) {
  requireAdmin_();
  const y = Number(year);
  if (!Number.isInteger(y) || y < 2000 || y > 2100) throw new Error("⛔ 年份不对：" + year);
  let text = "";
  try {
    const res = UrlFetchApp.fetch(PUBLIC_HOLIDAY_ICS_URL, { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw new Error("网站回应 " + res.getResponseCode());
    text = res.getContentText("UTF-8");
  } catch (err) {
    throw new Error("⛔ 抓不到公共假期。原因：" + err.message + "。请稍后再试，或自己按「新增一行」填。");
  }
  if (text.indexOf("BEGIN:VCALENDAR") === -1) {
    throw new Error("⛔ 抓不到公共假期。原因：网站给的内容不是日历。请稍后再试，或自己按「新增一行」填。");
  }
  return parsePublicHolidays_(text).filter((h) => h.date.substring(0, 4) === String(y));
}

function parsePublicHolidays_(icsText) {
  const text = icsText.replace(/\r?\n[ \t]/g, ""); // ics 太长的行会折行，先接回来
  const unescapeText = (s) => s.replace(/\\n/gi, "\n").replace(/\\([\\,;])/g, "$1").trim();
  const list = [];
  text.split("BEGIN:VEVENT").slice(1).forEach((block) => {
    const field = (key) => {
      const m = block.match(new RegExp("^" + key + "(?:;[^:\\r\\n]*)?:(.*)$", "m"));
      return m ? unescapeText(m[1]) : "";
    };
    const kind = field("DESCRIPTION").split("\n")[0].match(/^Public holiday(?: in (.+))?$/);
    const day = field("DTSTART").match(/^(\d{4})(\d{2})(\d{2})/);
    if (!kind || !day) return;
    const summary = field("SUMMARY");
    const english = summary.replace(/\s*\((regional holiday|tentative)\)/g, "").trim();
    list.push({
      date: day[1] + "-" + day[2] + "-" + day[3],
      name: publicHolidayName_(english),
      states: kind[1] ? kind[1].split(",").map((s) => s.trim()).filter(Boolean) : [],
      tentative: /\(tentative\)/.test(summary),
    });
  });
  return list.sort((a, b) => a.date.localeCompare(b.date));
}

function publicHolidayName_(english) {
  const known = (s) => (Object.prototype.hasOwnProperty.call(PUBLIC_HOLIDAY_NAMES, s) ? PUBLIC_HOLIDAY_NAMES[s] : "");
  if (known(english)) return known(english);
  // 补假的几种写法：X observed、Day off for X、X Holiday
  const m = english.match(/^(.+) observed$/) || english.match(/^Day off for (.+)$/) || english.match(/^(.+) Holiday$/);
  return m && known(m[1]) ? known(m[1]) + "补假" : english;
}
