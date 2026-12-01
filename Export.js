/**
 * 📦 年度矩阵导出（线上叫 Export.gs，跟 Code.gs / Cleanup.gs 共享全局作用域）
 * ====================================================================
 * 把某一年的借用记录按月份排成矩阵（每行一个场地、每列一天），产生一个**新的 Google 试算表**
 * 放在拥有者的 Google Drive，给年尾存档用。资料库本身不会被修改。
 *
 * - 格子：单位编号 + 时间（同一格几笔就换行），底色 = 单位颜色；🚧 = 特殊状态；假期黄色。
 * - 第一张分页「说明与单位」：导出资讯、每月笔数、图例、单位对照（编号 → 单位全名）。
 * - 场地照《场地编号》的顺序；记录里的场地已经不在《场地编号》的，排在最后面另外标明。
 * - 借用记录只保留今年 + 去年（R-CU-02），所以某一年的记录最晚要在隔年年底前导出。
 *
 * 权限：管理员白名单（requireAdminAccess）。只读资料库、写的是另一个新文件，所以不拿写入锁
 * （导出可能要几十秒，拿锁会让其他管理员这段时间都不能登记）；只有写操作日志那一下拿锁。
 */

const EXPORT_NO_COLOR = "#dbeafe"; // 单位没设颜色：淡蓝（跟管理端矩阵一样）
const EXPORT_MIXED_COLOR = "#e2e8f0"; // 同一格有几个不同颜色的单位：浅灰
const EXPORT_HOLIDAY_CELL = "#fff59d";
const EXPORT_HOLIDAY_HEAD = "#fde047";
const EXPORT_WEEKEND_CELL = "#f8fafc";
const EXPORT_WEEKEND_HEAD = "#e2e8f0";
const EXPORT_HEAD_BG = "#334155";
const EXPORT_STATUS_DEFAULT = "#f59e0b"; // 特殊状态没上色时用的颜色
const EXPORT_WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"];
const EXPORT_HEADER_ROWS = 3; // 第 1 行标题、第 2 行说明、第 3 行日期表头

function exportYearMatrix(year) {
  const operatorEmail = requireAdminAccess();
  const y = Number(year);
  if (!Number.isInteger(y) || y < 2000 || y > 2100) {
    throw new Error("⛔ 年份不对，请输入 4 位数的年份（例如 2026）。");
  }

  const tz = Session.getScriptTimeZone();
  const venues = readVenuesFromSheet_();
  const unitColorList = readUnitColorMap_();
  const unitColorMap = new Map(unitColorList.map((u) => [u.unit, u.color]));
  const holidays = readHolidaySettings_();
  const statusColorMap = new Map(getSpecialStatusesFromSheet().map((s) => [s.name, s.color]));
  const statuses = readSpecialStatusForRange(y + "-01-01", y + "-12-31");

  // 先把 12 个月的记录读完，整年一笔都没有就不产生空文件
  const months = [];
  let total = 0;
  for (let m = 1; m <= 12; m++) {
    const key = y + "-" + String(m).padStart(2, "0");
    const records = readRecordsForMonth(key);
    total += records.length;
    months.push({ m: m, key: key, records: records });
  }
  if (total === 0 && statuses.length === 0) {
    throw new Error(`⛔ ${y} 年没有任何借用记录或特殊状态（借用记录只保留今年和去年，可能已经被清理）。`);
  }

  const exportedAt = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd HH:mm");
  const fileName = `场地借用矩阵-${y}（导出 ${exportedAt}）`;
  const out = SpreadsheetApp.create(fileName);

  const unitUsage = new Map(); // 单位全名 → 笔数
  const monthCounts = [];
  months.forEach((mo) => {
    const sheet = mo.m === 1 ? out.getSheets()[0].setName(mo.key) : out.insertSheet(mo.key);
    const monthStatuses = statuses.filter((s) => s.date && s.date.substring(0, 7) === mo.key);
    writeExportMonthSheet_(sheet, y, mo.m, mo.records, monthStatuses, venues, {
      unitColorMap: unitColorMap,
      statusColorMap: statusColorMap,
      holidays: holidays,
    });
    mo.records.forEach((r) => {
      const u = String(r.单位 || "").trim();
      if (u) unitUsage.set(u, (unitUsage.get(u) || 0) + 1);
    });
    monthCounts.push([mo.key, mo.records.length, monthStatuses.length]);
  });

  const info = out.insertSheet("说明与单位", 0);
  writeExportInfoSheet_(info, y, exportedAt, operatorEmail, monthCounts, unitUsage, unitColorMap);
  out.setActiveSheet(info);

  // 文件建在拥有者的 Drive；按导出的管理员不是拥有者的话，把他加成编辑者才打得开
  let sharedWith = "";
  if (!isOwner_() && operatorEmail) {
    try {
      out.addEditor(operatorEmail);
      sharedWith = operatorEmail;
    } catch (e) {
      console.error("导出文件加编辑者失败: " + e.message);
    }
  }

  try {
    withScriptLock_(() =>
      logSpecialStatusAudit_("导出年度矩阵", operatorEmail, `导出 ${y} 年矩阵：借用 ${total} 笔、特殊状态 ${statuses.length} 笔`),
    );
  } catch (e) {
    // 写日志失败（例如系统正忙）不影响导出结果
  }

  return {
    success: true,
    url: out.getUrl(),
    name: fileName,
    year: y,
    count: total,
    statusCount: statuses.length,
    sharedWith: sharedWith,
  };
}

// 单位「编号-名称」取编号（跟管理端矩阵的 unitShortCode 一样）
function exportUnitShortCode_(unit) {
  const u = String(unit || "").trim();
  if (!u) return "?";
  const i = u.indexOf("-");
  return i > 0 ? u.substring(0, i).trim() : u.substring(0, 3);
}

// 深/浅字色：亮度 > 0.6 用深色字（跟其他页面同一个门槛）
function exportInkOn_(hex) {
  const n = parseInt(String(hex).slice(1), 16);
  if (isNaN(n)) return "#1e293b";
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? "#1e293b" : "#ffffff";
}

// 跟白色混合（ratio = 原色占多少），特殊状态的格子用淡色底，字才看得清楚
function exportTint_(hex, ratio) {
  const n = parseInt(String(hex).slice(1), 16);
  if (isNaN(n)) return "#ffffff";
  const mix = (c) => Math.round(c * ratio + 255 * (1 - ratio));
  const r = mix((n >> 16) & 255), g = mix((n >> 8) & 255), b = mix(n & 255);
  return "#" + [r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("");
}

function exportValidColor_(c) {
  return /^#[0-9a-f]{6}$/i.test(String(c || "")) ? String(c).toLowerCase() : "";
}

function writeExportMonthSheet_(sheet, year, month, records, statuses, venues, cfg) {
  const days = new Date(year, month, 0).getDate();
  const cols = 2 + days;
  const monthKey = year + "-" + String(month).padStart(2, "0");

  // 假期（每年通用的月/日设定）
  const holidayDays = new Set();
  cfg.holidays.forEach((h) => {
    if (Number(h.month) !== month) return;
    for (let d = Math.max(1, h.start); d <= Math.min(days, h.end); d++) holidayDays.add(d);
  });
  const dayInfo = [];
  for (let d = 1; d <= days; d++) {
    const dow = new Date(year, month - 1, d).getDay();
    dayInfo.push({ d: d, dow: dow, weekend: dow === 0 || dow === 6, holiday: holidayDays.has(d) });
  }

  // 场地行：先照《场地编号》，再补上记录里有、但已经不在表里的场地
  const rows = venues.map((v) => ({ code: v.code, name: v.name && v.name !== v.code ? v.name : "" }));
  const rowIndex = new Map();
  rows.forEach((r, i) => rowIndex.set(r.code, i));
  const nameToCode = new Map();
  venues.forEach((v) => {
    if (v.name && !nameToCode.has(v.name)) nameToCode.set(v.name, v.code);
  });
  const rowOf = (raw) => {
    const s = String(raw || "").trim();
    if (!s) return -1;
    if (rowIndex.has(s)) return rowIndex.get(s);
    if (nameToCode.has(s)) return rowIndex.get(nameToCode.get(s));
    rows.push({ code: s, name: "（已不在《场地编号》）" });
    rowIndex.set(s, rows.length - 1);
    return rows.length - 1;
  };

  // 格子内容
  const cellRecs = new Map(); // "行|日" → [记录]
  const cellStats = new Map(); // "行|日" → [状态名]
  records.forEach((r) => {
    const date = String(r.使用日期 || "");
    if (date.substring(0, 7) !== monthKey) return;
    const k = rowOf(r.场地) + "|" + Number(date.substring(8, 10));
    if (!cellRecs.has(k)) cellRecs.set(k, []);
    cellRecs.get(k).push(r);
  });
  statuses.forEach((s) => {
    const k = rowOf(s.venueCode || s.venueName) + "|" + Number(s.date.substring(8, 10));
    if (!cellStats.has(k)) cellStats.set(k, []);
    if (cellStats.get(k).indexOf(s.status) === -1) cellStats.get(k).push(s.status);
  });

  const values = [];
  const bgs = [];
  const inks = [];
  // 第 1、2 行：标题 + 说明
  const blankRow = (v) => {
    const r = new Array(cols).fill("");
    r[0] = v;
    return r;
  };
  values.push(blankRow(`${year}年${month}月 场地借用矩阵（借用 ${records.length} 笔${statuses.length ? "，特殊状态 " + statuses.length + " 笔" : ""}）`));
  values.push(blankRow("格子 = 单位编号 + 时间（单位全名见「说明与单位」）；底色 = 单位颜色；🚧 = 特殊状态；黄色 = 假期；灰色表头 = 周末"));
  bgs.push(new Array(cols).fill("#ffffff"), new Array(cols).fill("#ffffff"));
  inks.push(new Array(cols).fill("#0f172a"), new Array(cols).fill("#64748b"));
  // 第 3 行：日期表头
  const head = ["场地", "名称"];
  const headBg = [EXPORT_HEAD_BG, EXPORT_HEAD_BG];
  const headInk = ["#ffffff", "#ffffff"];
  dayInfo.forEach((info) => {
    head.push(info.d + "\n" + EXPORT_WEEKDAYS[info.dow]);
    const bg = info.holiday ? EXPORT_HOLIDAY_HEAD : info.weekend ? EXPORT_WEEKEND_HEAD : EXPORT_HEAD_BG;
    headBg.push(bg);
    headInk.push(exportInkOn_(bg));
  });
  values.push(head);
  bgs.push(headBg);
  inks.push(headInk);

  rows.forEach((row, ri) => {
    const v = [row.code, row.name];
    const b = ["#f1f5f9", "#f1f5f9"];
    const k = ["#0f172a", "#475569"];
    dayInfo.forEach((info) => {
      const key = ri + "|" + info.d;
      const recs = (cellRecs.get(key) || []).slice().sort((a, c) =>
        String(a["时间(开始)"] || a.时间 || "").localeCompare(String(c["时间(开始)"] || c.时间 || "")));
      const stats = cellStats.get(key) || [];
      const lines = [];
      if (stats.length) lines.push("🚧" + stats.join("、"));
      recs.forEach((r) => {
        const t = r.时间 && r.时间 !== "-" ? r.时间 : "";
        lines.push((exportUnitShortCode_(r.单位) + " " + t).trim());
      });
      v.push(lines.join("\n"));

      let bg = info.holiday ? EXPORT_HOLIDAY_CELL : info.weekend ? EXPORT_WEEKEND_CELL : "#ffffff";
      if (recs.length) {
        const colors = [];
        recs.forEach((r) => {
          const c = exportValidColor_(cfg.unitColorMap.get(String(r.单位 || "").trim()));
          if (c && colors.indexOf(c) === -1) colors.push(c);
        });
        bg = colors.length === 1 ? colors[0] : colors.length > 1 ? EXPORT_MIXED_COLOR : EXPORT_NO_COLOR;
      } else if (stats.length) {
        bg = exportTint_(exportValidColor_(cfg.statusColorMap.get(stats[0])) || EXPORT_STATUS_DEFAULT, 0.35);
      }
      b.push(bg);
      k.push(exportInkOn_(bg));
    });
    values.push(v);
    bgs.push(b);
    inks.push(k);
  });

  const totalRows = values.length;
  if (sheet.getMaxColumns() < cols) sheet.insertColumnsAfter(sheet.getMaxColumns(), cols - sheet.getMaxColumns());
  if (sheet.getMaxRows() < totalRows) sheet.insertRowsAfter(sheet.getMaxRows(), totalRows - sheet.getMaxRows());
  const all = sheet.getRange(1, 1, totalRows, cols);
  // 先设成纯文本：「12 08:00-10:00」「1\n四」这类文字不能让 Sheets 自动转成日期/时间
  all.setNumberFormat("@").setValues(values).setBackgrounds(bgs).setFontColors(inks)
    .setFontSize(9).setVerticalAlignment("top").setWrap(true);
  sheet.getRange(1, 1, 1, cols).merge().setFontSize(14).setFontWeight("bold").setWrap(false);
  sheet.getRange(2, 1, 1, cols).merge().setWrap(false);
  sheet.getRange(EXPORT_HEADER_ROWS, 1, 1, cols).setFontWeight("bold")
    .setHorizontalAlignment("center").setVerticalAlignment("middle");
  if (rows.length) {
    sheet.getRange(EXPORT_HEADER_ROWS + 1, 1, rows.length, 1).setFontWeight("bold");
    sheet.getRange(EXPORT_HEADER_ROWS, 1, rows.length + 1, cols)
      .setBorder(true, true, true, true, true, true, "#cbd5e1", SpreadsheetApp.BorderStyle.SOLID);
  }
  // 每个星期一前面一条粗线（跟管理端矩阵一样）
  dayInfo.forEach((info, i) => {
    if (info.dow === 1 && info.d > 1) {
      sheet.getRange(EXPORT_HEADER_ROWS, 3 + i, rows.length + 1, 1)
        .setBorder(null, true, null, null, null, null, "#64748b", SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
    }
  });
  sheet.setColumnWidth(1, 70);
  sheet.setColumnWidth(2, 110);
  sheet.setColumnWidths(3, days, 78);
  sheet.setRowHeight(EXPORT_HEADER_ROWS, 32);
  sheet.setFrozenRows(EXPORT_HEADER_ROWS);
  sheet.setFrozenColumns(2);
  // 多余的空白行列删掉，下载成 Excel 比较干净
  if (sheet.getMaxColumns() > cols) sheet.deleteColumns(cols + 1, sheet.getMaxColumns() - cols);
  if (sheet.getMaxRows() > totalRows) sheet.deleteRows(totalRows + 1, sheet.getMaxRows() - totalRows);
}

function writeExportInfoSheet_(sheet, year, exportedAt, operatorEmail, monthCounts, unitUsage, unitColorMap) {
  const rows = [
    [`${year} 年场地借用矩阵（年度存档）`, "", ""],
    ["导出时间", exportedAt, ""],
    ["导出人", operatorEmail, ""],
    ["说明", "每个月一张分页：每行一个场地、每列一天；格子 = 单位编号 + 时间；🚧 = 特殊状态；黄色 = 假期", ""],
    ["", "", ""],
    ["月份", "借用笔数", "特殊状态笔数"],
  ];
  monthCounts.forEach((m) => rows.push([m[0], String(m[1]), String(m[2])]));
  const sum = monthCounts.reduce((a, m) => [a[0] + m[1], a[1] + m[2]], [0, 0]);
  rows.push(["合计", String(sum[0]), String(sum[1])]);
  rows.push(["", "", ""]);
  const unitHeadRow = rows.length + 1;
  rows.push(["单位编号", "单位", "借用笔数"]);
  const units = Array.from(unitUsage.keys()).sort((a, b) =>
    exportUnitShortCode_(a).localeCompare(exportUnitShortCode_(b), "zh", { numeric: true }));
  units.forEach((u) => rows.push([exportUnitShortCode_(u), u, String(unitUsage.get(u))]));

  sheet.getRange(1, 1, rows.length, 3).setNumberFormat("@").setValues(rows);
  sheet.getRange(1, 1).setFontSize(14).setFontWeight("bold");
  sheet.getRange(6, 1, 1, 3).setFontWeight("bold").setBackground("#e2e8f0");
  sheet.getRange(6 + monthCounts.length + 1, 1, 1, 3).setFontWeight("bold");
  sheet.getRange(unitHeadRow, 1, 1, 3).setFontWeight("bold").setBackground("#e2e8f0");
  units.forEach((u, i) => {
    const c = exportValidColor_(unitColorMap.get(u));
    if (c) sheet.getRange(unitHeadRow + 1 + i, 1).setBackground(c).setFontColor(exportInkOn_(c));
  });
  sheet.setColumnWidth(1, 90);
  sheet.setColumnWidth(2, 260);
  sheet.setColumnWidth(3, 110);
}
