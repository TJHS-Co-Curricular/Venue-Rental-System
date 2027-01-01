/**
 * preview.js —— 用合成资料把每个网页做成可以直接用浏览器打开的预览（看亮色 / 深色）
 *   node tests/preview.js        → .preview/Admin.html、Table.html …（.preview/ 不进 git）
 * 资料由假的试算表 + 真正的后端程序算出来；google.script.run 换成一个假的，照名字回传这些资料。
 * 只用合成资料（测试单位甲、test.tjhs 邮箱）。
 */
'use strict';
const fs = require('fs'), path = require('path');
const { makeEnv, loadProject, OWNER } = require('./gas_fake');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'apps-script');
const OUT = path.join(ROOT, '.preview');
const read = f => fs.readFileSync(path.join(SRC, f), 'utf8');
const ADMIN = 'boss@test.tjhs';

const env = makeEnv({ htmlDir: SRC });
const { g } = loadProject(env, SRC);
const sh = env.ss.insertSheet('系统设定');
[
  ['场地编号', '场地名称', '单位', '管理员邮箱', '管理员姓名', '假期设定(月)', '开始(日期)', '结束(日期)', '特殊状态'],
  ['A101', '测试课室一', '01-测试单位甲', ADMIN, '测试主任', '12', '24', '31', '维修'],
  ['A102', '测试课室二', '02-测试单位乙', 't1@test.tjhs', '测试老师', '', '', '', '不外借'],
  ['A103', '测试课室三', 'B2-测试学会丙', '', '', '', '', '', ''],
  ['大礼堂', '大礼堂', '03-测试单位丁', '', '', '', '', '', ''],
  ['大讲堂', '大讲堂', 'C1 测试学会丁', '', '', '', '', '', ''],
  ['伯才堂', '伯才堂', 'PTA-测试家协', '', '', '', '', '', ''],
].forEach((r, i) => r.forEach((v, j) => sh.put(i + 1, j + 1, v, true)));
Object.assign(sh.bg, { '2,3': '#f87171', '3,3': '#60a5fa', '5,3': '#fde68a', '2,9': '#9ca3af', '3,9': '#a78bfa' });

const as = (u, fn) => { const w = env.state.user; env.state.user = u; try { return fn(); } finally { env.state.user = w; } };
const today = new Date();
const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const day = n => { const d = new Date(today); d.setDate(d.getDate() + n); return iso(d); };
const add = (venues, from, to, event, unit, s, e, filler) => as(ADMIN, () => g.createRecord({ venues, useDate: from, endDate: to, event, unit, timeStart: s, timeEnd: e, filler }));
add(['A101', 'A102'], day(-3), day(2), '测试排练', '01-测试单位甲', '14:00', '16:00');
add(['大礼堂'], day(0), day(1), '测试大会', '03-测试单位丁', '08:00', '12:00');
add(['大礼堂'], day(0), '', '测试讲座', '02-测试单位乙', '13:00', '15:00', '测试老师 (t1@test.tjhs)');
add(['大讲堂', 'A103'], day(1), day(4), '测试学会活动', 'B2-测试学会丙', '15:00', '17:30');
add(['伯才堂'], day(2), '', '测试比赛', '02-测试单位乙', '09:00', '11:00');
add(['A101'], day(5), '', '测试补课', '02-测试单位乙', '07:30', '09:00');
as(ADMIN, () => g.createSpecialStatusEntries({ venues: ['A103'], statusNames: ['维修'], useDate: day(-1), endDate: day(1) }));
as(ADMIN, () => g.createSpecialStatusEntries({ venues: ['伯才堂'], statusNames: ['不外借'], useDate: day(3), endDate: day(3) }));

// 学会的例常活动（假的应用中心）：今天、明天、上星期、下星期；对不上的场地也放一行
const WD = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
const rtDays = [-7, 0, 1, 7, 8].map(day), rtYears = Array.from(new Set(rtDays.map(d => d.slice(0, 4))));
env.state.central = [['邮箱', '姓名', '状态', 'venue'], [ADMIN, '测试主任', '使用中', '管理员']];
const rv = [];
rtYears.forEach(y => [0, 1].forEach(n => [['B2', 'A103', '14:00', '15:55', ''], ['C1', 'A103', '16:00', '17:30', ''], ['C1', 'A102', '16:30', '17:30', '测试备注'], ['B2', '大礼堂', '16:00', '18:00', ''], ['C1', 'X999', '14:00', '15:00', '']]
  .forEach(([c, v, s, e, m]) => rv.push(['RV' + String(rv.length + 1).padStart(4, '0'), y, c, WD[new Date(day(n) + 'T00:00:00Z').getUTCDay()], v, s, e, '使用中', m, '']))));
env.state.centralTabs = {
  学会: [['代码', '学会名称', '组别', '状态'], ['B2', '测试学会丙', '', '使用中'], ['C1', '测试学会丁', '', '使用中']],
  例常活动: [['编号', '名称', '日期', '状态', '更新时间']].concat(rtDays.map((d, i) => ['ACT00' + (i + 1), '测试例常', d, '有效', ''])),
  例常活动场地: [['编号', '年份', '学会代码', '星期', '场地', '开始', '结束', '状态', '备注', '更新时间']].concat(rv),
};
as(OWNER, () => g.saveCentralPermUrl('https://docs.google.com/spreadsheets/d/TESTTESTTESTTESTTESTTEST/edit'));
// 批准了的延长联课：今天到下星期，C1 延长到 18:30
env.state.books = { APPLYAPPLYAPPLYAPPLYAPPLY: { 申请: [['申请编号', '申请类型', '学会编号', '开始日期', '结束日期', '状态', '延长到'], ['S001', '延长联课', 'C1', day(0), day(7), '已批准', '18:30']] } };
as(OWNER, () => g.saveExtendUrl('https://docs.google.com/spreadsheets/d/APPLYAPPLYAPPLYAPPLYAPPLY/edit'));

const month = iso(today).slice(0, 7);
const from = day(-70), to = day(70);
// 订阅的假期：合成的行事历
const Y = today.getFullYear(), ev = (a, b, n) => `BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:${a}\r\nDTEND;VALUE=DATE:${b}\r\nSUMMARY:${n}\r\nEND:VEVENT\r\n`;
env.state.fetch = () => ({ code: 200, text: 'BEGIN:VCALENDAR\r\n' + ev(Y + '0523', Y + '0608', '*学校假期 (Cuti Sekolah)') + ev(Y + '0831', Y + '0901', '*公共假期：国庆日 (Cuti)') + ev(Y + '1225', Y + '1226', '*公共假期：圣诞节 (Cuti)') + 'END:VCALENDAR' });
const cid = 'preview@group.calendar.google.com';
env.state.calendars[cid] = env.makeCalendar('场地借用');
as(OWNER, () => { g.saveCalendarTarget(cid); g.ensureNotifyTrigger_(); g.venueTimerTick(); });
const DATA = {
  venues: g.getPublicData('venues'), units: g.getPublicData('units'), unitColors: g.getPublicData('unitColors'),
  specialTypes: g.getPublicData('specialTypes'), holidays: g.getPublicData('holidays'),
  rangeRecords: g.getPublicData('rangeRecords', from, day(50)).concat(g.getPublicData('rangeRecords', day(51), to)),
  rangeStatus: g.getPublicData('rangeStatus', from, day(50)).concat(g.getPublicData('rangeStatus', day(51), to)),
  tvWeek: g.getPublicData('tvWeek'),
  adminMonth: as(ADMIN, () => g.adminReadMonth(month)),
  statusList: as(ADMIN, () => g.readSpecialStatusList()),
  feeds: as(ADMIN, () => g.getHolidayFeedStatus(true)),
  settings: as(OWNER, () => g.getSystemSettings()),
};

// 假的 google.script.run：照函数名回传上面的资料（月份 / 区间在浏览器里过滤）
const MOCK = `<script>
(function () {
  var D = ${JSON.stringify(DATA)};
  function inRange(x, a, b) { return x >= a && x <= b; }
  function answer(name, args) {
    switch (name) {
      case 'getPublicData':
        var k = args[0];
        if (k === 'monthRecords') return D.rangeRecords.filter(function (r) { return r.使用日期.slice(0, 7) === args[1]; });
        if (k === 'monthStatus') return D.rangeStatus.filter(function (r) { return r.date.slice(0, 7) === args[1]; });
        if (k === 'rangeRecords') return D.rangeRecords.filter(function (r) { return inRange(r.使用日期, args[1], args[2]); });
        if (k === 'rangeStatus') return D.rangeStatus.filter(function (r) { return inRange(r.date, args[1], args[2]); });
        return D[k];
      case 'adminReadMonth': return D.adminMonth.filter(function (r) { return r.使用日期.slice(0, 7) === args[0]; });
      case 'readSpecialStatusList': return D.statusList.filter(function (r) { return !args[0] || r.date.slice(0, 7) === args[0]; });
      case 'getSystemSettings': return D.settings;
      case 'getHolidayFeedStatus': return D.feeds;
      case 'saveSystemSettingsSection': return { success: true, rows: args[1], stamp: 'x' };
      case 'lookupDirectoryName': return /@test\.tjhs$/.test(args[0]) ? '测试老师' : '';
      case 'sendTestDigest': return { success: true, email: 'boss@test.tjhs' };
      case 'getWebAppUrl': return 'https://script.google.com/a/macros/test.tjhs/s/PREVIEW/exec';
      default: return { success: true, count: 0 };
    }
  }
  function runner(ok, fail, user) {
    return new Proxy({}, { get: function (t, name) {
      if (name === 'withSuccessHandler') return function (f) { return runner(f, fail, user); };
      if (name === 'withFailureHandler') return function (f) { return runner(ok, f, user); };
      if (name === 'withUserObject') return function (u) { return runner(ok, fail, u); };
      return function () { var a = [].slice.call(arguments); setTimeout(function () { try { ok && ok(answer(name, a), user); } catch (e) { console.error(e); } }, 30); };
    } });
  }
  window.google = { script: { run: runner(null, null), host: { close: function () {} } } };
})();
</script>`;

const render = (file, vars) => {
  const src = read(file).replace(/<\?!=\s*include_\('(\w+)'\)\s*;?\s*\?>/g, (m, n) => read(n + '.html'));
  let code = 'let out = "";\n', i = 0, m; const re = /<\?(=|!=)?([\s\S]*?)\?>/g;
  while ((m = re.exec(src))) { code += 'out += ' + JSON.stringify(src.slice(i, m.index)) + ';\n'; code += m[1] ? 'out += (' + m[2].replace(/;\s*$/, '') + ');\n' : m[2] + '\n'; i = re.lastIndex; }
  return new Function(...Object.keys(vars), code + 'out += ' + JSON.stringify(src.slice(i)) + ';\nreturn out;')(...Object.values(vars));
};

fs.mkdirSync(OUT, { recursive: true });
const V = { ver: g.APP_VERSION, year: String(today.getFullYear()), name: g.APP_NAME };
const PAGE = { Admin: 'admin', Settings: 'settings', Table: 'table', Viewver: 'view' };
for (const p of ['Admin', 'Settings', 'Table', 'Viewver', 'TVBoard']) {
  const bar = PAGE[p] ? as(ADMIN, () => g.appBar_(PAGE[p])) : '';
  const html = render(p + '.html', Object.assign({ bar }, V)).replace(/<head>/i, '<head>\n' + MOCK);
  fs.writeFileSync(path.join(OUT, p + '.html'), html, 'utf8');
}
console.log('预览已产生：' + OUT);
