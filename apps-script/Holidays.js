/**
 * ====================================================================
 * 🔗 订阅日历里的假期（线上叫 Holidays.gs）
 * ====================================================================
 * 维护者定（2026-12-27，R-HD-06）：假期直接订阅学校全年行事历；网址放在系统设定 ›「假期订阅」，可以有几个。
 * 网页看到的假期 = 《系统设定》手填的（readHolidaySettings_）+ 这里订阅来的，两边在 getHolidaySettings_ 合并。
 *
 * - 每个订阅：名称、网址（公开的 ics，也认得 Google 日历的分享网址和日历 ID）、关键字
 *   （标题有其中一个才算；留空 = 整天活动全部算）。只看整天活动，重复活动（RRULE）不展开。
 * - 缓存 6 小时；每次抓成功都另外存一份在 Script Properties，之后抓不到就用那一份，画面不会突然没有假期。
 * - 只读别人的日历，不写入、不送出资料。需要「连接外部服务」权限（UrlFetchApp）。
 */
const HOLIDAY_FEED_CACHE_KEY = "cfg:holidayFeeds";
const HOLIDAY_FEED_SECONDS = 21600; // 6 小时（CacheService 的上限）
const HOLIDAY_FEED_RETRY_SECONDS = 600; // 有一个抓不到时，10 分钟后再试
const HOLIDAY_FEED_PROP = "HOLIDAY_FEED|";

// 《系统设定》还没有「假期订阅网址」栏时用的默认订阅；在系统设定保存过一次之后，就只看表格
const HOLIDAY_FEED_DEFAULTS = [
  {
    name: "学校全年行事历",
    url: "https://calendar.google.com/calendar/ical/webmaster%40tsunjin.edu.my/public/basic.ics",
    keywords: "假期、补假",
  },
];

/** 系统设定页：订阅的状态和抓到的假期。refresh = true 会马上重新抓。只给管理员 */
function getHolidayFeedStatus(refresh) {
  requireAdmin_();
  return loadHolidayFeeds_(refresh === true);
}

// 回传 { feeds: [{ name, count, error, stale }], holidays: [{ year, month, start, end, name }] }
function loadHolidayFeeds_(refresh) {
  const cacheKey = configCacheKey_(HOLIDAY_FEED_CACHE_KEY);
  let cache = null;
  try {
    cache = CacheService.getScriptCache();
    const hit = refresh ? null : cache.get(cacheKey);
    if (hit) return JSON.parse(hit);
  } catch (e) {
    cache = null;
  }

  const sheet = getSettingsSheet_();
  const feeds = sheet ? readSettingsSection_(sheet, settingsColumns_(sheet), "holidayFeeds") : [];
  const thisYear = Number(todayIso_().substring(0, 4));
  const years = [thisYear - 1, thisYear, thisYear + 1, thisYear + 2]; // 借用只保留去年和今年
  const out = { feeds: [], holidays: [] };
  feeds.forEach((feed) => {
    const status = { name: feed.name, count: 0, error: "", stale: false };
    let list = [];
    try {
      list = fetchHolidayFeed_(feed).filter((h) => years.indexOf(h.year) !== -1);
      saveHolidayFeedCopy_(feed, years, list);
    } catch (err) {
      status.error = err.message;
      list = readHolidayFeedCopy_(feed, years);
      status.stale = list.length > 0;
      console.error("订阅的假期抓不到：" + feed.name + "：" + err.message);
    }
    status.count = list.length;
    out.feeds.push(status);
    out.holidays = out.holidays.concat(list);
  });

  if (cache) {
    try {
      cache.put(cacheKey, JSON.stringify(out), out.feeds.some((f) => f.error) ? HOLIDAY_FEED_RETRY_SECONDS : HOLIDAY_FEED_SECONDS);
    } catch (e) {
      // 太大存不进缓存：下次再抓
    }
  }
  return out;
}

function fetchHolidayFeed_(feed) {
  const res = UrlFetchApp.fetch(feed.url, { muteHttpExceptions: true });
  const code = res.getResponseCode();
  if (code === 404 || code === 403) throw new Error("日历打不开，请检查网址，并确认那个日历已经设成公开");
  if (code !== 200) throw new Error("网站回应 " + code);
  const text = res.getContentText("UTF-8");
  if (text.indexOf("BEGIN:VCALENDAR") === -1) throw new Error("网址给的内容不是日历");
  return parseHolidayIcs_(text, feed.keywords);
}

// 上一次抓成功的那一份：每个订阅、每一年各存一笔（一笔最多 9KB）。钥匙跟网址、关键字绑定，改了就不会用到旧的
function holidayFeedPropKey_(feed, year) {
  return HOLIDAY_FEED_PROP + settingsStamp_([feed.url, feed.keywords]).substring(0, 12) + "|" + year;
}

function saveHolidayFeedCopy_(feed, years, list) {
  const props = PropertiesService.getScriptProperties();
  years.forEach((year) => {
    const rows = list.filter((h) => h.year === year).map((h) => [h.month, h.start, h.end, h.name]);
    const key = holidayFeedPropKey_(feed, year);
    const text = JSON.stringify(rows);
    try {
      if (props.getProperty(key) !== text) props.setProperty(key, text);
    } catch (e) {
      console.error("订阅的假期存不了备份：" + e.message); // 只是没有备份，这次抓到的照样能用
    }
  });
}

function readHolidayFeedCopy_(feed, years) {
  const props = PropertiesService.getScriptProperties();
  const list = [];
  years.forEach((year) => {
    try {
      JSON.parse(props.getProperty(holidayFeedPropKey_(feed, year)) || "[]").forEach((r) =>
        list.push({ year: year, month: r[0], start: r[1], end: r[2], name: r[3] }),
      );
    } catch (e) {
      // 备份坏了就当作没有
    }
  });
  return list;
}

// 管理员贴的网址 → ics 网址。认得：ics 网址、webcal://、Google 日历的分享网址（?cid=）、嵌入网址（?src=）、日历 ID
function normalizeFeedUrl_(input) {
  const text = String(input || "").trim().replace(/^webcal:\/\//i, "https://");
  const googleIcs = (id) => "https://calendar.google.com/calendar/ical/" + encodeURIComponent(id) + "/public/basic.ics";
  if (/^[^\s@\/?]+@[^\s@\/?]+\.[^\s@\/?]+$/.test(text)) return googleIcs(text);
  if (!/^https:\/\/[^\s\/]+\/\S+$/i.test(text)) return "";
  if (/^https:\/\/calendar\.google\.com\//i.test(text) && !/\.ics$/i.test(text)) {
    const m = text.match(/[?&](cid|src)=([^&#]+)/);
    if (!m) return "";
    let id = decodeURIComponent(m[2]);
    if (id.indexOf("@") === -1) {
      try {
        id = id.replace(/=+$/, "");
        while (id.length % 4) id += "=";
        id = Utilities.newBlob(Utilities.base64Decode(id)).getDataAsString();
      } catch (e) {
        return "";
      }
    }
    return /@/.test(id) ? googleIcs(id) : "";
  }
  return text;
}

function parseHolidayIcs_(icsText, keywords) {
  const text = icsText.replace(/\r?\n[ \t]/g, ""); // ics 太长的行会折行，先接回来
  const words = String(keywords || "").split(/[、,，;；\s]+/).filter(Boolean);
  const list = [];
  text.split("BEGIN:VEVENT").slice(1).forEach((block) => {
    const field = (key) => {
      const m = block.match(new RegExp("^" + key + "(?:;[^:\\r\\n]*)?:(.*)$", "m"));
      return m ? m[1].replace(/\\n/gi, " ").replace(/\\([\\,;])/g, "$1").trim() : "";
    };
    const summary = field("SUMMARY");
    if (!summary || (words.length && !words.some((w) => summary.indexOf(w) !== -1))) return;
    if (field("STATUS") === "CANCELLED") return;
    const name = holidayFeedName_(summary);
    holidayMonthParts_(field("DTSTART"), field("DTEND")).forEach((p) => list.push(Object.assign(p, { name: name })));
  });
  return list.sort((a, b) => a.year - b.year || a.month - b.month || a.start - b.start);
}

// 整天活动的开始日 ~ 结束日（ics 的 DTEND 是「结束的隔天」）→ 每个月一段。不是整天活动 = 空清单
function holidayMonthParts_(startText, endText) {
  const toDate = (s) => {
    const m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
    return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
  };
  let cur = toDate(startText);
  if (!cur) return [];
  const endNext = toDate(endText);
  const last = endNext && endNext > cur ? new Date(endNext.getTime() - 86400000) : cur;
  const parts = [];
  while (cur <= last && parts.length < 24) {
    const monthEnd = new Date(Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth() + 1, 0));
    const end = monthEnd < last ? monthEnd : last;
    parts.push({ year: cur.getUTCFullYear(), month: cur.getUTCMonth() + 1, start: cur.getUTCDate(), end: end.getUTCDate() });
    cur = new Date(monthEnd.getTime() + 86400000);
  }
  return parts;
}

// 「*公共假期：开斋节 (Cuti Hari Raya Aidilfitri)」→「开斋节」；没有中文名就留括号里的马来文
function holidayFeedName_(summary) {
  const text = summary.replace(/^[\s*]+/, "").trim();
  const inside = (text.match(/\(([^()]*)/) || ["", ""])[1].trim();
  const main = text.replace(/\s*\(.*$/, "").replace(/[：:]\s*$/, "").trim();
  const short = main.replace(/^公共假期[：:]\s*/, "");
  return short === "公共假期" && inside ? inside : short || inside || text;
}
