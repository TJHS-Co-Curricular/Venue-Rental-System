/**
 * Notify.gs —— 每日场地安排电邮、借用自动写进 Google 日历（线上叫 Notify.gs，跟 Code.gs 共享全局作用域）
 * ====================================================================
 * 维护者定（2026-12-31，R-NT-01 ~ 05）：
 *   - 只有三个礼堂（TV_BOARD_VENUE_NAMES）；特殊状态不进日历。
 *   - 每天早上 6:30 寄一封「今日 + 明日」场地安排给固定名单（系统设定 › 通知与日历；名单空白 = 不寄）。
 *   - 借用新增、修改、移动、删除后，约 5 分钟内写进专用日历（日历 ID 在 Script Property，只有拥有者能改；空白 = 不写）。
 *
 * 只有一个每 5 分钟的定时器 venueTimerTick（试算表菜单「检查 / 更新授权」由系统账号按一次就装好）：
 *   - 保存借用时只记下「哪个月要更新」（calendarMark_），不等日历：保存一样快，日历出错也不影响借用。
 *   - 失败会记下原因（系统设定看得到），5 分钟后自动再试。每天第一次还会把这个月起的全部月份核对一次。
 *   - 6:30 以后第一次执行就寄信；寄不出去每 5 分钟再试，到中午 12 点为止。
 * 日历里只动自己写的活动（说明最后一行有「[#记录ID#指纹]」），别人手动加的不碰。
 */

const NOTIFY_TRIGGER_HANDLER = "venueTimerTick"; // 已安装的定时器绑定这个名字，不能改
const NOTIFY_TIMER_MINUTES = 5;
const DIGEST_FROM = "06:30";
const DIGEST_UNTIL = "12:00"; // 过了中午就不补寄
const DIGEST_SENT_PROP = "DIGEST_SENT"; // 最后一次寄出的日期
const DIGEST_STATUS_PROP = "DIGEST_STATUS";
const CALENDAR_ID_PROP = "CALENDAR_ID";
const CALENDAR_STATUS_PROP = "CALENDAR_STATUS";
const CALENDAR_DAILY_PROP = "CALENDAR_DAILY";
const CALENDAR_DIRTY_PROP = "CAL_DIRTY|"; // 后面加 yyyy-MM = 这个月要更新
const CALENDAR_MAX_CHANGES = 100; // 一次最多改几个活动：Google 不准短时间内大量新增 / 删除
const CALENDAR_MAX_MS = 240000;
const CALENDAR_MARK_RE = /\[#([^#\]]+)#([0-9a-f]{8})\]/;

/** 定时器入口。从浏览器叫会被挡（跟 cleanupOldTrashAndAuditLogs 同一个做法） */
function venueTimerTick(e) {
  if (!isGenuineTriggerEvent_(e, NOTIFY_TRIGGER_HANDLER)) requireOwner_();
  const lock = LockService.getUserLock(); // 不用写入锁：日历要写一阵子，不能挡住管理员保存
  if (!lock.tryLock(1000)) return;
  try {
    digestTick_();
    calendarTick_();
  } finally {
    lock.releaseLock();
  }
}

/** 装好定时器（已经有就不动）。定时器属于执行的人，所以只由系统账号从菜单叫。回传 true = 这次新装的 */
function ensureNotifyTrigger_() {
  if (notifyTimerOn_()) return false;
  ScriptApp.newTrigger(NOTIFY_TRIGGER_HANDLER).timeBased().everyMinutes(NOTIFY_TIMER_MINUTES).create();
  return true;
}

function notifyTimerOn_() {
  return ScriptApp.getProjectTriggers().some((t) => t.getHandlerFunction() === NOTIFY_TRIGGER_HANDLER);
}

function notifyProps_() {
  return PropertiesService.getScriptProperties();
}

function saveNotifyStatus_(prop, ok, text) {
  if (!ok) console.error(text);
  notifyProps_().setProperty(prop, JSON.stringify({ ok: ok, at: nowStamp_(), text: text }));
}

function readNotifyStatus_(prop) {
  try {
    return JSON.parse(notifyProps_().getProperty(prop) || "null");
  } catch (e) {
    return null;
  }
}

// ==================== 📧 每日场地安排 ====================

function notifyRecipients_() {
  const sheet = getSettingsSheet_();
  if (!sheet) return [];
  return readSettingsSection_(sheet, settingsColumns_(sheet), "notifyEmails").map((r) => r.email).filter(Boolean);
}

function digestTick_() {
  try {
    const today = todayIso_();
    const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "HH:mm");
    if (now < DIGEST_FROM || now >= DIGEST_UNTIL) return;
    if (notifyProps_().getProperty(DIGEST_SENT_PROP) === today) return;
    const to = notifyRecipients_();
    if (to.length === 0) return;
    sendDigest_(to, today);
    notifyProps_().setProperty(DIGEST_SENT_PROP, today);
    saveNotifyStatus_(DIGEST_STATUS_PROP, true, `已寄给 ${to.length} 位`);
  } catch (err) {
    saveNotifyStatus_(DIGEST_STATUS_PROP, false, "每日场地安排寄不出去：" + err.message);
  }
}

function sendDigest_(recipients, today) {
  MailApp.sendEmail({
    to: recipients.join(","),
    subject: `场地安排 ${showDate_(today)}`,
    body: digestText_(today),
    name: APP_NAME,
  });
}

/** 信的内容（纯文字，格式照维护者 2026-12-31 给的样本） */
function digestText_(today) {
  const d = parseIsoDate_(today, "日期");
  const tomorrow = Utilities.formatDate(
    new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1),
    Session.getScriptTimeZone(),
    "yyyy-MM-dd",
  );
  const halls = majorHalls_();
  const records = readRecordsForRange_(today, tomorrow);
  const line = (v) => String(v || "").replace(/\s+/g, " ").trim();
  const day = (label, date) => {
    const blocks = halls.map((hall, i) => {
      const list = records
        .filter((r) => r["使用日期"] === date && String(r["场地"]).trim() === hall.code)
        .sort((a, b) => String(a["时间"]).localeCompare(String(b["时间"])));
      const body = list.length
        ? list
            .map((r) =>
              [
                "单位 ：" + line(r["单位"]),
                "活动 ：" + line(r["活动"]),
                "场地 ：" + line(hall.name || hall.code),
                "时间 ：" + line(r["时间"]),
                "填写 ：" + publicFiller_(r["填写人"]),
                "日期 ：" + showDate_(date),
              ].join("\n"),
            )
            .join("\n\n")
        : `(${label}无备注)`;
      return `📌 【${TV_BOARD_VENUE_NAMES[i]}】:\n${body}`;
    });
    return `【${label}】 (${showDate_(date)}) 场地安排\n\n${blocks.join("\n\n")}`;
  };
  return day("今日", today) + "\n\n\n" + day("明日", tomorrow) + `\n\n—— ${APP_NAME}自动寄出`;
}

/** 系统设定页：寄一封今天的场地安排给按的人自己，看看格式 */
function sendTestDigest() {
  const email = requireAdmin_();
  sendDigest_([email], todayIso_());
  return { success: true, email: email };
}

// ==================== 📅 写进 Google 日历 ====================

function calendarId_() {
  return String(notifyProps_().getProperty(CALENDAR_ID_PROP) || "").trim();
}

/** 记下这些日期的月份要更新日历（在写入锁里、写入之前叫）。出错不能影响借用 */
function calendarMark_(dates) {
  try {
    if (!calendarId_()) return;
    const months = new Set(dates.map((d) => String(d || "").substring(0, 7)).filter((m) => /^\d{4}-\d{2}$/.test(m)));
    months.forEach((m) => notifyProps_().setProperty(CALENDAR_DIRTY_PROP + m, Utilities.getUuid()));
  } catch (err) {
    console.error("记不下要更新的日历月份（明天会全部核对一次）：" + err.message);
  }
}

/** 这个月起，有月份表的全部重新核对 */
function calendarMarkAll_() {
  const thisMonth = todayIso_().substring(0, 7);
  calendarMark_(
    SpreadsheetApp.getActiveSpreadsheet()
      .getSheets()
      .map((s) => s.getName())
      .filter((n) => /^\d{4}-\d{2}$/.test(n) && n >= thisMonth),
  );
}

function calendarDirtyMonths_() {
  return notifyProps_()
    .getKeys()
    .filter((k) => k.indexOf(CALENDAR_DIRTY_PROP) === 0)
    .map((k) => k.substring(CALENDAR_DIRTY_PROP.length))
    .sort();
}

function calendarTick_() {
  const id = calendarId_();
  if (!id) return;
  try {
    const props = notifyProps_();
    const today = todayIso_();
    if (props.getProperty(CALENDAR_DAILY_PROP) !== today) {
      calendarMarkAll_();
      props.setProperty(CALENDAR_DAILY_PROP, today);
    }
    const months = calendarDirtyMonths_();
    if (months.length === 0) return;
    const calendar = CalendarApp.getCalendarById(id);
    if (!calendar) throw new Error("打不开日历（可能被删除，或系统账号没有权限）");

    const run = { left: CALENDAR_MAX_CHANGES, until: Date.now() + CALENDAR_MAX_MS, created: 0, removed: 0, skipped: 0 };
    for (const month of months) {
      const stamp = props.getProperty(CALENDAR_DIRTY_PROP + month);
      if (!syncCalendarMonth_(calendar, month, run)) break; // 这次的额度用完，5 分钟后接着做
      // 更新途中又有人改了这个月 → 标记不一样了，留着下次再做
      if (props.getProperty(CALENDAR_DIRTY_PROP + month) === stamp) props.deleteProperty(CALENDAR_DIRTY_PROP + month);
    }
    const left = calendarDirtyMonths_().length;
    saveNotifyStatus_(
      CALENDAR_STATUS_PROP,
      true,
      `写入 ${run.created} 个、拿掉 ${run.removed} 个活动` +
        (run.skipped ? `；${run.skipped} 笔时间格式不对，没有写进去` : "") +
        (left ? `；还有 ${left} 个月没做完，会自动继续` : ""),
    );
  } catch (err) {
    saveNotifyStatus_(CALENDAR_STATUS_PROP, false, "写不进日历，5 分钟后再试：" + err.message);
  }
}

/** 让日历的这个月和借用记录一样。回传 false = 额度用完，还没做完 */
function syncCalendarMonth_(calendar, month, run) {
  const halls = new Map(majorHalls_().map((h) => [h.code, h.name || h.code]));
  // 拿写入锁读：不会读到「新的写了、旧的还没删」的中间状态
  const records = withScriptLock_(() => readRecordsForMonth_(month)).filter((r) => halls.has(String(r["场地"]).trim()));
  const want = new Map();
  records.forEach((r) => {
    const ev = calendarEventOf_(r, halls.get(String(r["场地"]).trim()));
    if (ev) want.set(ev.id, ev);
    else run.skipped++;
  });

  const [y, m] = month.split("-").map(Number);
  const spend = () => run.left-- > 0 && Date.now() < run.until;
  for (const ev of calendar.getEvents(new Date(y, m - 1, 1), new Date(y, m, 1))) {
    const mark = CALENDAR_MARK_RE.exec(ev.getDescription() || "");
    if (!mark) continue; // 不是本系统写的
    const w = want.get(mark[1]);
    const same =
      w && w.sign === mark[2] && ev.getTitle() === w.title &&
      ev.getStartTime().getTime() === w.start.getTime() && ev.getEndTime().getTime() === w.end.getTime();
    if (same) {
      want.delete(mark[1]);
      continue;
    }
    if (!spend()) return false;
    ev.deleteEvent();
    run.removed++;
  }
  for (const w of want.values()) {
    if (!spend()) return false;
    calendar.createEvent(w.title, w.start, w.end, { location: w.location, description: w.description });
    run.created++;
  }
  return true;
}

/** 一笔借用 → 日历活动；时间格式不对回传 null。填写人只写姓名，不写 email */
function calendarEventOf_(r, hallName) {
  const start = timeStrToMinutes_(r["时间(开始)"]);
  const end = timeStrToMinutes_(r["时间(结束)"]);
  const range = start !== null && end !== null ? { start: start, end: end } : parseTimeRangeToMinutes_(r["时间"]);
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(r["使用日期"] || "");
  if (!day || !range || range.end <= range.start) return null;
  const at = (min) => new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]), Math.floor(min / 60), min % 60);
  const title = `${hallName} · ${r["活动"] || "（无活动名称）"}`;
  const text = `单位：${r["单位"] || "-"}\n填写：${publicFiller_(r["填写人"]) || "-"}`;
  const sign = settingsStamp_([title, hallName, text]).substring(0, 8);
  return {
    id: String(r["ID"]),
    title: title,
    start: at(range.start),
    end: at(range.end),
    location: hallName,
    sign: sign,
    description: `${text}\n\n由${APP_NAME}自动写入，要改请到管理端改。\n[#${r["ID"]}#${sign}]`,
  };
}

/** 系统设定页：设定 / 更换 / 清空要写进去的日历（只有拥有者）。可以贴日历 ID 或分享网址 */
function saveCalendarTarget(input) {
  const operatorEmail = requireAdmin_();
  if (!isOwner_()) throw new Error("⛔ 日历只有系统账号（拥有者）可以改。");
  const text = String(input || "").trim();
  let id = "";
  if (text) {
    const m = /\/calendar\/ical\/([^/]+)\//.exec(normalizeFeedUrl_(text) || "");
    if (!m) throw new Error("⛔ 认不出是哪个日历。请贴日历设置里的「日历 ID」（像 xxxx@group.calendar.google.com）。");
    id = decodeURIComponent(m[1]);
    const calendar = CalendarApp.getCalendarById(id);
    if (!calendar) throw new Error("⛔ 系统账号打不开这个日历，没有保存。请用系统账号建立日历。");
    if (calendar.isMyPrimaryCalendar()) throw new Error("⛔ 这是系统账号自己的主日历，没有保存。请另外新建一个专用的日历。");
    if (!calendar.isOwnedByMe()) throw new Error("⛔ 这个日历不是系统账号建立的，没有保存。请用系统账号新建一个专用的日历。");
  }
  return withScriptLock_(() => {
    const old = calendarId_();
    if (old !== id) {
      const props = notifyProps_();
      calendarDirtyMonths_().forEach((mk) => props.deleteProperty(CALENDAR_DIRTY_PROP + mk));
      props.setProperty(CALENDAR_ID_PROP, id);
      props.setProperty(CALENDAR_STATUS_PROP, "");
      calendarMarkAll_();
      logSpecialStatusAudit_("修改系统设定", operatorEmail, `写进日历：${old || "（空）"} → ${id || "（空）"}`);
    }
    return { success: true, connected: !!id };
  });
}

/** 给系统设定页：两样功能现在的状态。日历 ID 只给拥有者；订阅网址给管理员转发 */
function notifyStateForSettings_() {
  const id = calendarId_();
  const out = {
    calendarOn: !!id,
    subscribeUrl: id ? "https://calendar.google.com/calendar/r?cid=" + encodeURIComponent(id) : "",
    digest: readNotifyStatus_(DIGEST_STATUS_PROP),
    calendar: readNotifyStatus_(CALENDAR_STATUS_PROP),
    pending: calendarDirtyMonths_().length,
    timerOn: false,
  };
  if (isOwner_()) out.calendarId = id;
  try {
    out.timerOn = notifyTimerOn_();
  } catch (e) {
    // 查不到就当成还没装，网页会叫人按菜单
  }
  return out;
}
