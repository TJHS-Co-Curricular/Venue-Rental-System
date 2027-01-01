/**
 * gas_fake.js —— 假的 Apps Script 环境（SpreadsheetApp / Session / Utilities / LockService /
 * CacheService / PropertiesService / ScriptApp / HtmlService），给 run_tests.js 用。
 *
 * 重点：
 *   - 不是纯文本（@）的格子会像真的 Google Sheets 一样自动转换："06:00" 变成时间、"5/10/2026" 变成日期、
 *     "=…" 开头变成公式错误。这样才测得出写入格式的问题。
 *   - 分页受保护时，只有拥有者（OWNER）能改。
 *   - 只用合成资料（test.tjhs 邮箱）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const OWNER = 'system@test.tjhs';

function autoConvert(v) {
  if (typeof v !== 'string') return v;
  if (/^\d{1,2}:\d{2}$/.test(v)) { const [h, m] = v.split(':').map(Number); return new Date(1899, 11, 30, h, m); }
  const d = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v);
  if (d) return new Date(Number(d[3]), Number(d[1]) - 1, Number(d[2])); // 美国地区：月/日
  if (/^[=+\-]/.test(v) && v.length > 1) return '#ERROR!';
  return v;
}

function makeEnv(opts) {
  opts = opts || {};
  const state = { user: OWNER, effective: OWNER, props: {}, cache: new Map(), triggers: [], mails: [], calendars: {}, uuid: 0, now: opts.now || null };

  class Range {
    constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr: nr || 1, nc: nc || 1 }); }
    cells(fn) { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) fn(this.r + i, this.c + j, i, j); }
    getValues() { const o = []; for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) row.push(this.sh.get(this.r + i, this.c + j)); o.push(row); } return o; }
    getValue() { return this.sh.get(this.r, this.c); }
    getDisplayValues() { return this.getValues().map(r => r.map(String)); }
    setValues(v) {
      this.sh.guard();
      if (v.length !== this.nr || v.some(r => r.length !== this.nc)) throw new Error('setValues 大小不对：' + v.length + 'x' + (v[0] || []).length + ' vs ' + this.nr + 'x' + this.nc);
      this.cells((r, c, i, j) => this.sh.put(r, c, v[i][j]));
      return this;
    }
    setValue(x) { this.sh.guard(); this.sh.put(this.r, this.c, x); return this; }
    setNumberFormat(f) { this.cells((r, c) => { this.sh.fmt[r + ',' + c] = f; }); return this; }
    getBackgrounds() { const o = []; for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) row.push(this.sh.bg[(this.r + i) + ',' + (this.c + j)] || '#ffffff'); o.push(row); } return o; }
    setBackgrounds(v) { this.cells((r, c, i, j) => { this.sh.bg[r + ',' + c] = v[i][j] || '#ffffff'; }); return this; }
    setBackground(x) { this.cells((r, c) => { this.sh.bg[r + ',' + c] = x || '#ffffff'; }); return this; }
    clearContent() { this.sh.guard(); this.cells((r, c) => this.sh.put(r, c, '', true)); return this; }
    deleteCells() { // 只支持 ROWS：下面的格子往上补
      this.sh.guard();
      for (let i = this.nr - 1; i >= 0; i--) {
        const r = this.r + i;
        for (let rr = r; rr < this.sh.maxRows; rr++) for (let c = this.c; c < this.c + this.nc; c++) this.sh.put(rr, c, this.sh.get(rr + 1, c), true);
        for (let c = this.c; c < this.c + this.nc; c++) this.sh.put(this.sh.maxRows, c, '', true);
      }
      return this;
    }
    getRow() { return this.r; } getColumn() { return this.c; } getNumRows() { return this.nr; } getNumColumns() { return this.nc; }
    getSheet() { return this.sh; }
  }
  // 设格式、排版这一类不影响资料的方法，一律回传自己
  ['setFontWeight', 'setFontSize', 'setFontColor', 'setFontColors', 'setWrap', 'setVerticalAlignment', 'setHorizontalAlignment', 'setBorder', 'setNote']
    .forEach(n => { Range.prototype[n] = function () { return this; }; });

  class Sheet {
    constructor(ss, name) { this.ss = ss; this.name = name; this.data = []; this.fmt = {}; this.bg = {}; this.maxRows = 1000; this.maxCols = 26; this.prot = null; }
    getName() { return this.name; }
    setName(n) { this.guard(); this.name = n; return this; }
    guard() { if (this.prot && state.effective !== OWNER) throw new Error('分页受保护：' + this.name); }
    get(r, c) { const row = this.data[r - 1]; const v = row ? row[c - 1] : undefined; return v === undefined || v === null ? '' : v; }
    put(r, c, x, raw) {
      if (r > this.maxRows) throw new Error('超出工作表范围：第 ' + r + ' 行（共 ' + this.maxRows + ' 行）');
      while (this.data.length < r) this.data.push([]);
      const row = this.data[r - 1]; while (row.length < c) row.push('');
      row[c - 1] = raw || this.fmt[r + ',' + c] === '@' ? x : autoConvert(x);
    }
    getRange(r, c, nr, nc) {
      if (typeof r === 'string') throw new Error('假的环境不支持 A1 写法：' + r);
      if (r < 1 || c < 1 || (nr !== undefined && nr < 1) || (nc !== undefined && nc < 1)) throw new Error('getRange 参数不对：' + [r, c, nr, nc]);
      if (r + (nr || 1) - 1 > this.maxRows) throw new Error('getRange 超出工作表范围');
      return new Range(this, r, c, nr, nc);
    }
    getDataRange() { return new Range(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
    getLastRow() { for (let i = this.data.length; i > 0; i--) if (this.data[i - 1].some(x => x !== '' && x !== null && x !== undefined)) return i; return 0; }
    getLastColumn() { let m = 0; this.data.forEach(r => { for (let j = r.length; j > m; j--) if (r[j - 1] !== '' && r[j - 1] !== undefined) { m = j; break; } }); return m; }
    getMaxRows() { return this.maxRows; } getMaxColumns() { return this.maxCols; }
    insertRowsAfter(after, n) { this.maxRows += n; return this; }
    insertColumnsAfter(after, n) { this.guard(); this.maxCols += n; this.data.forEach(r => { if (r.length > after) r.splice(after, 0, ...Array(n).fill('')); }); return this; }
    insertColumnAfter(after) { return this.insertColumnsAfter(after, 1); }
    deleteColumns(c, n) { this.guard(); this.data.forEach(r => r.splice(c - 1, n || 1)); this.maxCols -= (n || 1); return this; }
    appendRow(row) { this.guard(); const r = this.getLastRow() + 1; if (r > this.maxRows) this.maxRows = r; row.forEach((x, j) => this.put(r, j + 1, x)); return this; }
    deleteRow(r) { return this.deleteRows(r, 1); }
    deleteRows(r, n) {
      this.guard();
      if (this.maxRows - n < 1 + this.frozen) throw new Error('不能删掉所有非冻结行');
      this.data.splice(r - 1, n); this.maxRows -= n; return this;
    }
    setFrozenRows(n) { this.frozen = n; } setFrozenColumns() {}
    setColumnWidth() { return this; } setColumnWidths() { return this; } setRowHeight() { return this; } setRowHeights() { return this; }
    getType() { return 'GRID'; }
    getSheetId() { return this.ss.sheets.indexOf(this) + 1; }
    getProtections() { return this.prot ? [this.prot] : []; }
    protect() {
      const sh = this;
      const p = { editors: [OWNER], domain: true, desc: '',
        setDescription(d) { p.desc = d; return p; }, getDescription() { return p.desc; },
        getEditors() { return p.editors.map(e => ({ getEmail: () => e })); },
        removeEditors(list) { const rm = list.map(u => (typeof u === 'string' ? u : u.getEmail())); p.editors = p.editors.filter(e => !rm.includes(e)); return p; },
        addEditor(e) { p.editors.push(e); return p; },
        canDomainEdit() { return p.domain; }, setDomainEdit(b) { p.domain = b; return p; },
        remove() { sh.prot = null; } };
      sh.prot = p; return p;
    }
    rows() { return this.data.slice(1); }
  }
  Sheet.prototype.frozen = 0;

  class Spreadsheet {
    constructor(name) { this.name = name; this.sheets = []; this.id = 'SS_' + name; }
    getSheetByName(n) { return this.sheets.find(s => s.name === n) || null; }
    insertSheet(n) { if (this.getSheetByName(n)) throw new Error('已经有这个分页：' + n); const s = new Sheet(this, n); this.sheets.push(s); return s; }
    getSheets() { return this.sheets.slice(); }
    deleteSheet(s) { s.guard(); this.sheets = this.sheets.filter(x => x !== s); }
    setActiveSheet() {} getId() { return this.id; } getUrl() { return 'https://docs.google.com/spreadsheets/d/' + this.id; } getName() { return this.name; }
    getOwner() { return { getEmail: () => OWNER }; }
  }

  const ss = new Spreadsheet('测试资料库');
  const created = [];
  const html = opts.htmlDir;
  const tplObj = (file, extra) => {
    const o = Object.assign({ file, setTitle(t) { o.title = t; return o; }, addMetaTag() { return o; }, setFaviconUrl(u) { o.fav = u; return o; }, setXFrameOptionsMode() { return o; }, getContent() { return o.html || ''; } }, extra);
    return o;
  };
  const nowDate = () => (state.now ? new Date(state.now) : new Date());
  const ctx = {
    console,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ss, getActive: () => ss,
      // 假的「联课处应用中心」（统一权限）：state.central = 「权限」整页的值；没有 = 打不开
      openById: id => { const book = (state.books || {})[id]; if (book) return { getSheetByName: n => (book[n] ? { getName: () => n, getDataRange: () => ({ getValues: () => book[n] }) } : null) }; state.centralReads = (state.centralReads || 0) + 1; if (!state.central) throw new Error('没有权限打开'); const tabs = Object.assign({ 权限: state.central }, state.centralTabs); return { getSheetByName: n => (tabs[n] ? { getName: () => n, getDataRange: () => ({ getValues: () => tabs[n] }) } : null) }; },
      // state.centralTabs = 应用中心其它分页（设定、年份）；state.books = { 试算表 ID: {分页: 值} } 别的试算表（学会申请）
      create: n => { const s = new Spreadsheet(n); created.push(s); return s; },
      flush() { state.flushes = (state.flushes || 0) + 1; },
      Dimension: { ROWS: 'ROWS', COLUMNS: 'COLUMNS' },
      SheetType: { GRID: 'GRID' },
      ProtectionType: { SHEET: 'SHEET', RANGE: 'RANGE' },
      BorderStyle: { SOLID: 'SOLID' },
      getUi: () => { throw new Error('网页里不能用 getUi'); },
    },
    Session: {
      getActiveUser: () => ({ getEmail: () => state.user }),
      getEffectiveUser: () => ({ getEmail: () => state.effective }),
      getScriptTimeZone: () => 'Asia/Singapore',
    },
    Utilities: {
      base64Decode: s => Array.from(Buffer.from(s, 'base64')),
      newBlob: b => ({ getDataAsString: () => Buffer.from(b).toString('utf8') }),
      getUuid: () => 'uuid-' + (++state.uuid),
      formatDate(d, tz, f) {
        const s = new Date(d.getTime() + 8 * 3600e3).toISOString();
        return f.replace('yyyy', s.slice(0, 4)).replace('MM', s.slice(5, 7)).replace('dd', s.slice(8, 10))
          .replace('HH', s.slice(11, 13)).replace('mm', s.slice(14, 16)).replace('ss', s.slice(17, 19)).replace('SSS', s.slice(20, 23));
      },
      computeDigest: (alg, s) => Array.from(require('crypto').createHash('md5').update(String(s)).digest()).map(b => (b > 127 ? b - 256 : b)),
      DigestAlgorithm: { MD5: 'MD5' }, Charset: { UTF_8: 'UTF_8' },
    },
    UrlFetchApp: { fetch: url => { if (!state.fetch) throw new Error('测试：没有网络'); const r = state.fetch(url); return { getResponseCode: () => r.code, getContentText: () => r.text }; } },
    LockService: { getScriptLock: () => ({ waitLock() { if (state.locked) throw new Error('锁住了'); state.locked = true; }, tryLock() { return !state.locked && (state.locked = true); }, releaseLock() { state.locked = false; } }), getUserLock: () => ({ tryLock: () => !state.userLocked && (state.userLocked = true), releaseLock() { state.userLocked = false; } }) },
    Logger: { log() {} },
    CacheService: { getScriptCache: () => ({
      get: k => (state.cache.has(k) ? state.cache.get(k) : null),
      put: (k, v, t) => { (state.ttl = state.ttl || {})[k] = t; state.cache.set(k, v); },
      removeAll: ks => ks.forEach(k => state.cache.delete(k)),
      remove: k => state.cache.delete(k),
    }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in state.props ? state.props[k] : null), setProperty: (k, v) => { state.props[k] = String(v); }, deleteProperty: k => { delete state.props[k]; }, getKeys: () => Object.keys(state.props) }) },
    // state.directory = { 邮箱: 姓名 }；没有 = 查不到通讯录。照真的一样是前缀搜寻
    People: { People: { searchDirectoryPeople: q => { state.dirReads = (state.dirReads || 0) + 1; if (!state.directory) throw new Error('测试：没有通讯录'); return { people: Object.keys(state.directory).filter(e => e.startsWith(q.query.slice(0, 3))).map(e => ({ names: [{ displayName: state.directory[e] }], emailAddresses: [{ value: e }] })) }; } } },
    MailApp: { sendEmail: m => { if (state.mailError) throw new Error(state.mailError); state.mails.push(m); }, getRemainingDailyQuota: () => 1500 },
    CalendarApp: { getCalendarById: id => state.calendars[id] || null, getDefaultCalendar: () => ({}) },
    ScriptApp: {
      getService: () => ({ getUrl: () => 'https://script.google.com/a/macros/test.tjhs/s/TEST/exec' }),
      getProjectTriggers: () => state.triggers.slice(),
      newTrigger: h => { const t = { h, id: 'trg' + state.triggers.length }; const b = { timeBased: () => b, onMonthDay: () => b, atHour: () => b, everyMinutes: () => b, create: () => { const tr = { getHandlerFunction: () => h, getUniqueId: () => t.id }; state.triggers.push(tr); return tr; } }; return b; },
      AuthMode: { FULL: 'FULL' }, AuthorizationStatus: { REQUIRED: 'REQUIRED', NOT_REQUIRED: 'NOT_REQUIRED' },
      getAuthorizationInfo: () => ({ getAuthorizationStatus: () => (state.needAuth ? 'REQUIRED' : 'NOT_REQUIRED'), getAuthorizationUrl: () => 'https://accounts.google.com/test' }),
      deleteTrigger: t => { state.triggers = state.triggers.filter(x => x !== t); },
    },
    HtmlService: {
      createTemplateFromFile: f => { const t = { evaluate() { return tplObj(f, { vars: Object.assign({}, t) }); } }; return t; },
      createHtmlOutputFromFile: f => tplObj(f, { html: fs.readFileSync(path.join(html, f + '.html'), 'utf8') }),
      createHtmlOutput: h => tplObj('', { html: h }),
      XFrameOptionsMode: { ALLOWALL: 'ALLOWALL' },
    },
  };
  // 假日历：state.calendars[id] = env.makeCalendar('名字')
  const makeCalendar = (name, extra) => {
    const cal = Object.assign({ events: [], getName: () => name, isMyPrimaryCalendar: () => false, isOwnedByMe: () => true,
      getEvents: (a, b) => cal.events.filter(e => e.start < b && e.end > a),
      createEvent(title, start, end, o) {
        if (cal.failAfter !== undefined && cal.failAfter-- <= 0) throw new Error('短时间内新增太多活动');
        const e = { title, start, end, location: (o || {}).location || '', description: (o || {}).description || '' };
        Object.assign(e, { getTitle: () => e.title, getStartTime: () => e.start, getEndTime: () => e.end, getDescription: () => e.description, deleteEvent() { cal.events = cal.events.filter(x => x !== e); } });
        cal.events.push(e); return e;
      } }, extra);
    return cal;
  };
  // 假的「现在」：测试可以固定日期
  if (state.now) {
    const RealDate = Date;
    ctx.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(state.now); } static now() { return new RealDate(state.now).getTime(); } };
  }
  vm.createContext(ctx);
  return { ctx, ss, state, created, makeCalendar, OWNER, Sheet, Spreadsheet };
}

/** 载入 apps-script 里全部 .js / .gs（跟线上一样共享全局作用域） */
function loadProject(env, dir) {
  const files = fs.readdirSync(dir).filter(f => /\.(js|gs)$/.test(f)).sort();
  // const 宣告在 vm 里不会挂到 ctx 上：全部串起来跑一次，最后把要用的名字挂出来
  let src = files.map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n;\n');
  const names = new Set();
  for (const m of src.matchAll(/^(?:function\s+([A-Za-z0-9_$]+)|(?:const|let|var)\s+([A-Za-z0-9_$]+))/gm)) names.add(m[1] || m[2]);
  src += '\n;globalThis.__exports = {' + Array.from(names).map(n => JSON.stringify(n) + ': typeof ' + n + ' === "undefined" ? undefined : ' + n).join(',') + '};';
  vm.runInContext(src, env.ctx, { filename: 'apps-script(合并).js' });
  return { files, g: env.ctx.__exports, names: Array.from(names) };
}

module.exports = { makeEnv, loadProject, OWNER };
