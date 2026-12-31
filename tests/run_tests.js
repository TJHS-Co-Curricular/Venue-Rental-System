/**
 * run_tests.js —— 不用 Google 也能跑的测试：假的 SpreadsheetApp / Session / HtmlService…（见 gas_fake.js）
 *   node tests/run_tests.js
 * 只用合成资料（test.tjhs 邮箱、测试单位甲）。全部通过才可以 push（全局规范 60-testing.md）。
 * 第 1 节「规矩检查」来自起始包，每个项目都留着；本项目的例外写在 CLAUDE.md「本项目例外」。
 */
'use strict';
const fs = require('fs'), path = require('path');
const { makeEnv, loadProject, OWNER } = require('./gas_fake');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'apps-script');
let pass = 0, fail = 0; const fails = [];
function ok(name, cond, info) { if (cond) pass++; else { fail++; fails.push(name + (info !== undefined ? '  → ' + JSON.stringify(info).slice(0, 400) : '')); } }
function throws(name, fn, re) { let m = ''; try { fn(); } catch (e) { m = e.message; } ok(name, m && (!re || re.test(m)), m || '（没有出错）'); }
const read = f => fs.readFileSync(path.join(SRC, f), 'utf8');
const srcFiles = fs.readdirSync(SRC);
const codeFiles = srcFiles.filter(f => /\.(js|gs)$/.test(f));
const htmlFiles = srcFiles.filter(f => f.endsWith('.html'));

const ADMIN = 'boss@test.tjhs', ADMIN2 = 't1@test.tjhs', NOBODY = 'nobody@test.tjhs';

/* ---------- 准备：合成的《系统设定》 ---------- */
function freshEnv(opts) {
  const env = makeEnv(Object.assign({ htmlDir: SRC }, opts));
  const P = loadProject(env, SRC);
  const sh = env.ss.insertSheet('系统设定');
  const rows = [
    ['场地编号', '场地名称', '单位', '管理员邮箱', '管理员姓名', '假期设定(月)', '开始(日期)', '结束(日期)', '特殊状态'],
    ['A101', '测试课室一', '01-测试单位甲', ADMIN, '测试主任', '12', '01', '31', '维修'],
    ['A102', '测试课室二', 'B2-测试学会乙', ADMIN2, '测试老师', '', '', '', '不外借'],
    ['大礼堂', '大礼堂', '', '', '', '', '', '', ''],
  ];
  rows.forEach((r, i) => r.forEach((v, j) => sh.put(i + 1, j + 1, v, true)));
  sh.bg['2,3'] = '#ff0000';
  sh.bg['2,9'] = '#00ff00';
  env.as = (u, fn) => { const was = env.state.user; env.state.user = u; try { return fn(); } finally { env.state.user = was; } };
  return Object.assign(env, P);
}

/* ===== 1. 规矩检查（起始包；lang-apps-script.md） ===== */
{
  const env = freshEnv();
  // 网页（google.script.run）叫得到所有不以 _ 结尾的函数 → 头 3 行要检查身份；
  // 公开函数（不用登入的页面要用）列在这里，跟 CLAUDE.md「权限模型」同一份
  const PUBLIC_OK = [
    'doGet', 'onOpen', 'onEdit',                        // 页面入口、简易触发器
    'cleanupOldTrashAndAuditLogs',                       // 定时触发器（里面用 isGenuineTriggerEvent_ 检查）
    'venueTimerTick',                                    // 同上：每 5 分钟（Notify.js）
    'getPublicData',                                     // 公开资料的唯一出口（白名单，Public.js）
    'getTvBoardWeekData',                                // 过渡：旧的电视看板网页叫这个，转给 getPublicData
    'getWebAppUrl',                                      // 只回传网址（电视看板重新载入前检查网络）
  ];
  const GUARD = /require(Admin|User|Owner)_\(/;
  const bad = [];
  for (const f of codeFiles) {
    const s = read(f);
    for (const m of s.matchAll(/^function\s+([A-Za-z0-9]+)\s*\([^)]*\)\s*\{([^\n]*\n){0,3}/gm)) {
      const name = m[1];
      if (name.endsWith('_') || PUBLIC_OK.includes(name)) continue;
      if (!GUARD.test(m[0])) bad.push(f + ' ' + name);
    }
  }
  ok('规矩：网页叫得到的函数头 3 行都检查身份（公开的列在 PUBLIC_OK）', !bad.length, bad);
  const base = f => f.replace(/\.(js|gs|html)$/, '');
  ok('规矩：.gs 和 .html 没有同名', !htmlFiles.some(h => codeFiles.map(base).includes(base(h))));
  const cfg = read('Config.js');
  const cl = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  const ver = (/var APP_VERSION = '([^']+)'/.exec(cfg) || [])[1];
  ok('规矩：版本号只有 Config.js 一个来源，CHANGELOG 第一条 = 当前版本', !!ver && (cl.match(/^## \d+\.\d+\.\d+/m) || [''])[0] === '## ' + ver, ver);
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  ok('规矩：README 开头的版本 = 当前版本', readme.includes('系统版本：**' + ver + '**'));
  ok('规矩：版本号没有写死在别的文件', codeFiles.concat(htmlFiles).filter(f => f !== 'Config.js').every(f => !new RegExp("['\"]v?" + (ver || 'x').replace(/\./g, '\\.') + "['\"]").test(read(f))));
  ok('规矩：apps-script 里没有 push.js、测试（clasp 会全部上传）', !srcFiles.some(f => /push\.js|test/i.test(f)));
  ok('规矩：顶层名字不重复（共享全局作用域，重复会让整个项目载入失败）', !!env.g.doGet);
}

/* ===== 1b. 网页外观（70-web-ui.md） ===== */
{
  const th = read('Theme.html');
  ok('外观：深色模式三段都有', /prefers-color-scheme: dark/.test(th) && /:root:not\(\[data-theme="light"\]\)/.test(th) && /:root\[data-theme="dark"\]/.test(th));
  ok('外观：用规范的颜色变量名字', ['--bg', '--surface', '--surface-2', '--line', '--text', '--text-2', '--muted', '--accent', '--accent-soft', '--accent-ink', '--good', '--warn', '--bad', '--good-soft', '--warn-soft', '--bad-soft', '--radius', '--shadow', '--font', '--mono'].every(v => th.includes(v + ':')));
  const hard = htmlFiles.filter(f => f !== 'Theme.html').map(f => [f, read(f).match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g) || []]).filter(x => x[1].length);
  ok('外观：网页组件里不写死颜色（只在 Theme.html）', !hard.length, hard);
  const OLD = /var\(--(ink|page-bg|panel-bg|header-bg|grid-line|grid-line-soft|accent-dark)\)/;
  ok('外观：不再用旧的颜色变量名字', htmlFiles.every(f => !OLD.test(read(f))), htmlFiles.filter(f => OLD.test(read(f))));
  ok('外观：每页都载入 Theme', htmlFiles.filter(f => f !== 'Theme.html' && f !== 'Busy.html').every(f => /include_\('Theme'\)/.test(read(f))));
  // 本项目例外（CLAUDE.md）：Bootstrap 5.3.0、FullCalendar 6.1.8 从 jsdelivr 读，版本固定；其他外网资源一律不准
  const CDN_OK = /^https:\/\/cdn\.jsdelivr\.net\/npm\/(bootstrap@5\.3\.0|fullcalendar@6\.1\.8|@fullcalendar\/core@6\.1\.8)\//;
  const ext = []; htmlFiles.forEach(f => { for (const m of read(f).matchAll(/<(?:script|link)[^>]+(?:src|href)="(https?:[^"]+)"/g)) if (!CDN_OK.test(m[1])) ext.push(f + ' ' + m[1]); });
  ok('外观：网页不连外网（只有例外名单里的固定版本 CDN）', !ext.length, ext);

  // 把模板「算出来」：include_ 换成文件内容、<?= ?> 换成值
  const render = (file, vars) => {
    const src = read(file).replace(/<\?!=\s*include_\('(\w+)'\)\s*;?\s*\?>/g, (m, n) => read(n + '.html'));
    let code = 'let out = "";\n', i = 0, m; const re = /<\?(=|!=)?([\s\S]*?)\?>/g;
    while ((m = re.exec(src))) { code += 'out += ' + JSON.stringify(src.slice(i, m.index)) + ';\n'; code += m[1] ? 'out += (' + m[2].replace(/;\s*$/, '') + ');\n' : m[2] + '\n'; i = re.lastIndex; }
    return new Function(...Object.keys(vars), code + 'out += ' + JSON.stringify(src.slice(i)) + ';\nreturn out;')(...Object.values(vars));
  };
  const V = { ver: '9.9.9', year: '2026', name: '测试系统' };
  const pages = ['Admin', 'Settings', 'Table', 'Viewver', 'TVBoard'];
  const out = {}; let syn = '';
  pages.forEach(p => {
    out[p] = render(p + '.html', V);
    try { new Function([...out[p].matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x => x[1]).join('\n;\n')); } catch (e) { syn += p + '：' + e.message + '  '; }
  });
  ok('网页：每页的程序语法都对', !syn, syn);
  ok('外观：页脚 © 年份 循人中学 · 程序名 · v版本号', pages.every(p => /© 2026 循人中学 · 测试系统 · v9\.9\.9/.test(out[p])), pages.filter(p => !/© 2026 循人中学/.test(out[p])));
  // 本项目例外：电视看板挂在墙上没人按，不放切换按钮，跟着电视的系统设定
  ok('外观：右上角有「自动 / 亮 / 暗」切换（电视看板除外）', pages.filter(p => p !== 'TVBoard').every(p => /id="themeBtn"/.test(out[p])));
}

/* ===== 2. 权限与页面 ===== */
{
  const env = freshEnv();
  const { g, as } = env;
  const pub = as('', () => g.doGet({ parameter: { page: 'table' } }));
  ok('页面：?page=table 不用登入', pub.file === 'Table');
  const deny = as(NOBODY, () => g.doGet({ parameter: { page: 'xyz' } }));
  ok('页面：不认得的 page 当管理端，没登记的人被挡', /访问被拒绝/.test(deny.html || ''), deny);
  const adm = as(ADMIN, () => g.doGet({ parameter: {} }));
  ok('页面：管理员打开 = 管理端', adm.file === 'Admin', adm.file);
  const set = as(ADMIN, () => g.doGet({ parameter: { page: 'settings' } }));
  ok('页面：?page=settings = 系统设定', set.file === 'Settings');
  ok('页面：网页图标', /CCA-VENUE\/favicon-table\.ico$/.test(pub.fav || ''), pub.fav);
  ok('页面：模板拿到版本号、年份、程序名', pub.vars.ver === g.APP_VERSION && /^\d{4}$/.test(pub.vars.year) && pub.vars.name === g.APP_NAME, pub.vars);
  ok('页面：拒绝访问页有页脚和版本号', deny.html.includes('v' + g.APP_VERSION) && /循人中学/.test(deny.html));
  throws('权限：没登记的人不能新增借用', () => as(NOBODY, () => g.createRecord({ venues: ['A101'], useDate: '2026-12-20', event: 'x', unit: 'y', timeStart: '08:00', timeEnd: '09:00' })), /权限不足/);
  throws('权限：没登录也不能删', () => as('', () => g.batchDeleteRecords(['ID_x'])), /权限不足/);
  throws('权限：维护函数只有拥有者', () => as(ADMIN, () => g.clearConfigCache()), /拥有者/);
  ok('权限：拥有者永远是管理员', as(OWNER, () => g.requireAdmin_()) === OWNER);
  throws('权限：管理员名单只有拥有者能改', () => as(ADMIN, () => g.saveSystemSettingsSection('admins', [], 'x')), /拥有者/);
}

/* ===== 3. 借用：写成文字、冲突、修改、删除 ===== */
{
  const env = freshEnv();
  const { g, as, ss } = env;
  const rec = { venues: ['A101', 'A102'], useDate: '2026-12-20', endDate: '2026-12-21', event: '=测试活动', unit: '01-测试单位甲', timeStart: '08:00', timeEnd: '10:00' };
  const r = as(ADMIN, () => g.createRecord(rec));
  ok('新增：2 天 × 2 场地 = 4 笔', r.success && r.count === 4, r);
  const sh = ss.getSheetByName('2026-12');
  ok('新增：月份表自动建立、表头正确', sh && sh.get(1, 1) === 'ID' && sh.get(1, 10) === '系统时间戳');
  const row = sh.data[1];
  ok('写入：时间、日期、= 开头的活动都存成文字', row[4] === '08:00' && row[8] === '20/12/2026' && row[2] === '=测试活动', row);
  ok('写入：填写人自动带入「姓名 (邮箱)」', row[6] === '测试主任 (' + ADMIN + ')', row[6]);
  ok('写入：同一次提交共用系统时间戳', new Set(sh.rows().map(x => x[9])).size === 1);
  ok('写入：每笔都有操作日志', ss.getSheetByName('操作日志').rows().length === 4);
  throws('冲突：同场地同时段被挡', () => as(ADMIN, () => g.createRecord(Object.assign({}, rec, { venues: ['A101'], endDate: '', timeStart: '09:00', timeEnd: '11:00' }))), /⛔/);
  ok('冲突：接着的时段可以', as(ADMIN, () => g.createRecord(Object.assign({}, rec, { venues: ['A101'], endDate: '', timeStart: '10:00', timeEnd: '11:00' }))).count === 1);
  throws('校验：结束早于开始', () => as(ADMIN, () => g.createRecord(Object.assign({}, rec, { useDate: '2026-12-25', endDate: '', timeStart: '10:00', timeEnd: '09:00' }))), /⛔/);
  throws('校验：一次超过 200 笔', () => as(ADMIN, () => g.createRecord(Object.assign({}, rec, { useDate: '2026-01-01', endDate: '2026-12-31', timeStart: '06:00', timeEnd: '07:00' }))), /⛔/);

  const recs = g.readRecordsForMonth_('2026-12');
  ok('读取：日期换成 yyyy-MM-dd、有组合时间', recs.length === 5 && recs[0].使用日期 === '2026-12-20' && recs[0].时间 === '08:00-10:00', recs[0]);
  const id = recs[0].ID, stamp = recs[0].系统时间戳;
  as(ADMIN, () => g.updateRecord(id, { venues: ['A101'], useDate: '2026-12-22', event: '改过', unit: '01-测试单位甲', timeStart: '13:00', timeEnd: '14:00' }, '2026-12'));
  const after = g.readRecordsForMonth_('2026-12').find(x => x.ID === id);
  ok('修改：原地更新、保留系统时间戳', after && after.活动 === '改过' && after.系统时间戳 === stamp, after);
  ok('修改：旧版本进回收站', ss.getSheetByName('已删除记录(回收站)').rows().length === 1);
  const del = as(ADMIN, () => g.batchDeleteRecords([id, recs[1].ID], ['2026-12']));
  ok('删除：2 笔', del.count === 2 && g.readRecordsForMonth_('2026-12').length === 3, del);
  ok('删除：进回收站', ss.getSheetByName('已删除记录(回收站)').rows().length === 3);
  throws('修改：已删除的不会复活', () => as(ADMIN, () => g.updateRecord(id, { venues: ['A101'], useDate: '2026-12-22', event: 'x', unit: 'y', timeStart: '13:00', timeEnd: '14:00' }, '2026-12')), /⛔/);

  // 整批修改
  const batch = as(ADMIN, () => g.readBatch(stamp));
  ok('整批：读出同批剩下的记录', batch.length === 2, batch);
  as(ADMIN, () => g.updateBatch(stamp, batch.map(x => x.ID), { venues: ['A102'], useDate: '2026-12-28', endDate: '2026-12-29', event: '整批改', unit: '01-测试单位甲', timeStart: '15:00', timeEnd: '16:00' }));
  const nb = g.readRecordsForMonth_('2026-12').filter(x => x.系统时间戳 === stamp);
  ok('整批：沿用系统时间戳、换成新设定', nb.length === 2 && nb.every(x => x.活动 === '整批改' && x.场地 === 'A102'), nb);
  throws('整批：别人改过就拒绝', () => as(ADMIN, () => g.updateBatch(stamp, ['ID_不存在'], { venues: ['A102'], useDate: '2026-12-28', event: 'x', unit: 'y', timeStart: '15:00', timeEnd: '16:00' })), /⛔/);
}

/* ===== 3b. 移动一笔（R-BK-23，维护者定 2026-12-27）：updateRecord 带 expected ===== */
{
  const env = freshEnv();
  const { g, as, ss } = env;
  const base = { useDate: '2026-12-20', event: '活动甲', unit: '01-测试单位甲', timeStart: '08:00', timeEnd: '10:00', filler: '测试老师' };
  as(ADMIN, () => g.createRecord(Object.assign({}, base, { venues: ['A101'] })));
  as(ADMIN, () => g.createRecord(Object.assign({}, base, { venues: ['A102'], event: '活动乙' })));
  const read = mk => as(ADMIN, () => g.adminReadMonth(mk));
  const old = read('2026-12').find(x => x.活动 === '活动甲');
  const move = (rec, venue, date, exp) => as(ADMIN, () => g.updateRecord(rec.ID, Object.assign({}, base, { venues: [venue], useDate: date }), rec.使用日期.slice(0, 7), exp));
  throws('移动：目标同时段有人借就挡下', () => move(old, 'A102', '2026-12-20', old), /⛔.*冲突/);
  ok('移动：挡下时原本那笔不变', read('2026-12').find(x => x.ID === old.ID).场地 === 'A101');
  as(ADMIN, () => g.createSpecialStatusEntries({ venues: ['A101'], statusNames: ['维修'], useDate: '2026-12-20', endDate: '' }));
  as(ADMIN, () => g.createSpecialStatusEntries({ venues: ['A102'], statusNames: ['维修'], useDate: '2027-01-05', endDate: '' }));
  const statusOf = () => JSON.stringify(as(ADMIN, () => g.readSpecialStatusList()));
  const statusBefore = statusOf();
  move(old, 'A102', '2027-01-05', old);
  ok('移动：只移借用，特殊状态留在原地、也不阻挡（维护者定 2026-12-27）', JSON.parse(statusBefore).length === 2 && statusOf() === statusBefore, statusOf());
  const now = read('2027-01').find(x => x.ID === old.ID);
  ok('移动：跨月换场地和日期', now && now.场地 === 'A102' && now.使用日期 === '2027-01-05' && !read('2026-12').some(x => x.ID === old.ID), now);
  ok('移动：活动、单位、时间、填写人、批次不变', ['活动', '单位', '时间', '填写人', '系统时间戳'].every(k => now[k] === old[k]), now);
  ok('移动：旧版本进回收站', ss.getSheetByName('已删除记录(回收站)').rows().length === 1);
  throws('移动：别人刚改过就拒绝', () => move(now, 'A101', '2027-01-06', old), /刚刚被其他人/);
}

/* ===== 3c. 整批移动（R-BK-24，维护者定 2026-12-27）：日期一起移，场地只换点的那一个 ===== */
{
  const env = freshEnv();
  const { g, as, ss } = env;
  const read = mk => as(ADMIN, () => g.adminReadMonth(mk));
  const batchOf = s => as(ADMIN, () => g.readBatch(s));
  const show = list => list.map(x => x.场地 + ' ' + x.使用日期).sort().join(', ');
  const mv = (list, a, venue, date) => as(ADMIN, () => g.moveBatch(a.系统时间戳, list, a.ID, venue, date));
  as(ADMIN, () => g.createRecord({ venues: ['A101', 'A102'], useDate: '2026-12-30', endDate: '2026-12-31', event: '整批活动', unit: '01-测试单位甲', timeStart: '08:00', timeEnd: '10:00', filler: '测试老师' }));
  const stamp = read('2026-12')[0].系统时间戳;
  // 其中一笔单独改过时间：移动后要保留
  const odd = batchOf(stamp).find(x => x.场地 === 'A102' && x.使用日期 === '2026-12-31');
  as(ADMIN, () => g.updateRecord(odd.ID, { venues: ['A102'], useDate: '2026-12-31', event: '整批活动', unit: '01-测试单位甲', timeStart: '13:00', timeEnd: '14:00', filler: '测试老师' }, '2026-12'));
  as(ADMIN, () => g.createSpecialStatusEntries({ venues: ['A101'], statusNames: ['维修'], useDate: '2026-12-30', endDate: '' }));
  const status = () => JSON.stringify(as(ADMIN, () => g.readSpecialStatusList()));
  const st0 = status(), trash = () => ss.getSheetByName('已删除记录(回收站)').rows().length, t0 = trash();

  let list = batchOf(stamp);
  const ids = list.map(x => x.ID).sort().join();
  const at = (v, d) => list.find(x => x.场地 === v && x.使用日期 === d);
  throws('整批移动：不是管理员不能叫', () => as(NOBODY, () => g.moveBatch(stamp, list, list[0].ID, 'A101', '2027-01-01')), /管理员/);
  mv(list, at('A101', '2026-12-30'), 'A101', '2026-12-31');
  list = batchOf(stamp);
  ok('整批移动：日期全部往后 1 天，可以跨月', show(list) === 'A101 2026-12-31, A101 2027-01-01, A102 2026-12-31, A102 2027-01-01', show(list));
  ok('整批移动：跨月后旧月份表没有留下重复', read('2026-12').length === 2 && read('2027-01').length === 2);
  ok('整批移动：每笔的 ID、批次、各自的时间都保留', list.map(x => x.ID).sort().join() === ids && list.find(x => x.ID === odd.ID).时间 === '13:00-14:00' && list.every(x => x.活动 === '整批活动' && x.填写人 === '测试老师'), list);
  ok('整批移动：旧版本进回收站、特殊状态不动', trash() === t0 + 4 && status() === st0);

  mv(list, at('A101', '2026-12-31'), 'A103', '2026-12-31');
  list = batchOf(stamp);
  ok('整批移动：同一天换场地 = 只换点的那个场地', show(list) === 'A102 2026-12-31, A102 2027-01-01, A103 2026-12-31, A103 2027-01-01' && trash() === t0 + 6, show(list));

  as(ADMIN, () => g.createRecord({ venues: ['A103'], useDate: '2027-01-03', endDate: '', event: '别人的活动', unit: '01-测试单位甲', timeStart: '09:00', timeEnd: '11:00', filler: '测试老师' }));
  const before = show(list);
  throws('整批移动：任何一笔冲突就挡下', () => mv(list, at('A102', '2026-12-31'), 'A102', '2027-01-02'), /别人的活动.*整批都没有移动/);
  ok('整批移动：挡下时整批都没动', show(batchOf(stamp)) === before && trash() === t0 + 6);
  throws('整批移动：移完自己跟自己重叠也挡下', () => mv(list, at('A103', '2027-01-01'), 'A102', '2027-01-20'), /冲突/);
  as(ADMIN, () => g.batchDeleteRecords([odd.ID], ['2027-01']));
  throws('整批移动：别人刚删过一笔就拒绝', () => mv(list, at('A103', '2026-12-31'), 'A101', '2026-12-31'), /刚刚被其他人/);
  list = batchOf(stamp);
  mv(list, at('A103', '2026-12-31'), 'A101', '2027-01-10');
  list = batchOf(stamp);
  ok('整批移动：单独删掉的不会补回来', list.length === 3 && show(list) === 'A101 2027-01-10, A101 2027-01-11, A102 2027-01-10', show(list));
}

/* ===== 3d. 资料安全（1.5.0，维护者定 2026-12-27） ===== */
{
  const env = freshEnv();
  const { g, as, ss } = env;
  const read = mk => as(ADMIN, () => g.adminReadMonth(mk));
  const form = { useDate: '2026-12-20', event: '活动甲', unit: '01-测试单位甲', timeStart: '08:00', timeEnd: '10:00', filler: '测试老师' };
  // 旧的日志分页只有 8 栏：自动补「使用日期」，旧的行不动
  const log = ss.insertSheet('操作日志');
  ['时间', '操作类型', '操作人邮箱', '记录ID', '场地', '活动', '单位', '时间段'].forEach((h, j) => log.put(1, j + 1, h, true));
  ['2026-12-01 08:00:00', '新增', ADMIN, 'ID_旧', 'A101', '旧活动', '', '08:00-09:00'].forEach((x, j) => log.put(2, j + 1, x, true));
  as(ADMIN, () => g.createRecord(Object.assign({}, form, { venues: ['A101', 'A102'], endDate: '2026-12-21' })));
  ok('日志：旧分页自动补「使用日期」栏，旧标题和旧行不变', log.get(1, 8) === '时间段' && log.get(1, 9) === '使用日期' && log.get(2, 4) === 'ID_旧' && !log.get(2, 9));
  ok('日志：每笔借用都写使用日期', log.rows().slice(1).map(r => r[8]).sort().join() === '20/12/2026,20/12/2026,21/12/2026,21/12/2026', log.rows());

  // 编辑：别人刚改过就拒绝
  const seen = read('2026-12').find(x => x.场地 === 'A101' && x.使用日期 === '2026-12-20');
  const batchSeen = as(ADMIN, () => g.readBatch(seen.系统时间戳));
  const save = (rec, event, exp) => as(ADMIN2, () => g.updateRecord(rec.ID, Object.assign({}, form, { venues: ['A101'], event }), '2026-12', exp));
  save(seen, '甲改过', seen);
  throws('编辑：别人刚改过内容就拒绝，不盖掉', () => save(seen, '乙改过', seen), /刚刚被其他人/);
  ok('编辑：先保存的那份还在', read('2026-12').find(x => x.ID === seen.ID).活动 === '甲改过');
  const batchSave = list => as(ADMIN, () => g.updateBatch(seen.系统时间戳, list, Object.assign({}, form, { venues: ['A101'], event: '整批改' })));
  throws('整批编辑：笔数一样但内容被改过也拒绝', () => batchSave(batchSeen), /刚刚被其他人/);
  ok('整批编辑：没有人改过就可以保存', batchSave(as(ADMIN, () => g.readBatch(seen.系统时间戳))).created === 1);

  // 删除：先进回收站才删。假装写回收站时出错，借用必须还在
  const left = read('2026-12');
  const trash = ss.getSheetByName('已删除记录(回收站)');
  const realRange = trash.getRange;
  trash.getRange = () => { throw new Error('测试：写不进回收站'); };
  throws('删除：写不进回收站就不删', () => as(ADMIN, () => g.batchDeleteRecords(left.map(x => x.ID), ['2026-12'])), /写不进回收站/);
  trash.getRange = realRange;
  ok('删除：写不进回收站时借用还在', read('2026-12').length === left.length && left.length > 0);
  const t0 = trash.rows().length;
  as(ADMIN, () => g.batchDeleteRecords(left.map(x => x.ID), ['2026-12']));
  ok('删除：正常时进回收站并删掉', trash.rows().length === t0 + left.length && read('2026-12').length === 0);

  // 特殊状态：取消时逐笔写日志
  as(ADMIN, () => g.createSpecialStatusEntries({ venues: ['A101', 'A102'], statusNames: ['维修'], useDate: '2026-12-01', endDate: '2026-12-02' }));
  const st = as(ADMIN, () => g.readSpecialStatusList()).filter(s => s.date === '2026-12-02');
  as(ADMIN, () => g.deleteSpecialStatusEntries(st.map(s => s.id)));
  const del = log.rows().filter(r => r[1] === '删除特殊状态');
  ok('日志：取消特殊状态逐笔写场地、状态、日期', del.length === 2 && del.map(r => r[4]).sort().join() === 'A101,A102' && del.every(r => r[5] === '维修' && r[8] === '02/12/2026'), del);

  // 特殊状态读取失败要报错，不能当成没有状态
  const ssSheet = ss.getSheetByName('特殊状态');
  const realLast = ssSheet.getLastRow;
  ssSheet.getLastRow = () => { throw new Error('测试：读不到'); };
  throws('特殊状态：管理端读取失败要报错', () => as(ADMIN, () => g.readSpecialStatusList()), /特殊状态读取失败/);
  throws('特殊状态：公开页面读取失败要报错', () => as(NOBODY, () => g.getPublicData('monthStatus', '2026-12')), /特殊状态读取失败/);
  ssSheet.getLastRow = realLast;
}

/* ===== 4. 特殊状态：删除不能动到 A 栏定义 ===== */
{
  const env = freshEnv();
  const { g, as, ss } = env;
  const r = as(ADMIN, () => g.createSpecialStatusEntries({ venues: ['A101', 'A102'], statusNames: ['维修'], useDate: '2026-12-01', endDate: '2026-12-02' }));
  ok('特殊状态：2 场地 × 2 天', r.success && r.count === 4, r);
  const sh = ss.getSheetByName('特殊状态');
  const aCol = () => sh.data.slice(1).map(x => x[0]).filter(Boolean);
  const before = aCol();
  const list = as(ADMIN, () => g.readSpecialStatusList());
  ok('特殊状态：清单 4 笔，日期是文字', list.length === 4 && list[0].date === '2026-12-02', list[0]);
  as(ADMIN, () => g.deleteSpecialStatusEntries([list[0].id, list[1].id]));
  ok('特殊状态：删掉 2 笔剩 2 笔', as(ADMIN, () => g.readSpecialStatusList()).length === 2);
  // 管理端只载入矩阵那个月（维护者提出 2026-12-27）
  as(ADMIN, () => g.createSpecialStatusEntries({ venues: ['A101'], statusNames: ['维修'], useDate: '2026-12-31', endDate: '2027-01-01' }));
  const inMonth = m => as(ADMIN, () => g.readSpecialStatusList(m)).map(x => x.date);
  ok('特殊状态：给月份只回传那个月', inMonth('2027-01').join() === '2027-01-01' && inMonth('2026-12').length === 3 && inMonth('2026-12').every(d => d.startsWith('2026-12')), [inMonth('2027-01'), inMonth('2026-12')]);
  ok('特殊状态：没有资料的月份是空清单', inMonth('2027-02').length === 0);
  ok('特殊状态：不给月份回传全部（旧网页）', inMonth().length === 4);
  throws('特殊状态：月份格式不对要报错', () => inMonth('2026-13'), /月份格式不对/);
  throws('权限：给月份也只给管理员', () => as(NOBODY, () => g.readSpecialStatusList('2026-12')), /权限不足/);
  throws('权限：特殊状态清单（含 email）只给管理员', () => as(NOBODY, () => g.readSpecialStatusList()), /权限不足/);
  ok('特殊状态：A 栏定义没有被删', JSON.stringify(aCol()) === JSON.stringify(before), [before, aCol()]);
  const types = g.getSpecialStatusesFromSheet_();
  ok('特殊状态：种类读《系统设定》【特殊状态】栏 + 底色', types[0].name === '维修' && types[0].color === '#00ff00', types);
}

/* ===== 5. 系统设定页面 ===== */
{
  const env = freshEnv();
  const { g, as, ss } = env;
  const s = as(ADMIN, () => g.getSystemSettings());
  ok('设定：读出 5 个清单', ['venues', 'units', 'admins', 'holidays', 'statuses'].every(k => s.sections[k]), Object.keys(s.sections));
  const venues = s.sections.venues.rows.concat([{ code: 'A103', name: '测试课室三' }]);
  const r = as(ADMIN, () => g.saveSystemSettingsSection('venues', venues, s.sections.venues.stamp));
  ok('设定：保存场地', r.success && g.getVenuesFromSheet_().some(v => v.code === 'A103'), r);
  throws('设定：页面打开后被改过就拒绝', () => as(ADMIN, () => g.saveSystemSettingsSection('venues', venues, s.sections.venues.stamp)), /被改过/);
  ok('设定：有操作日志', ss.getSheetByName('操作日志').rows().some(x => x[1] === '修改系统设定'));
}

/* ===== 5b. 假期分年份、订阅日历里的假期（维护者定 2026-12-27，R-HD-06） ===== */
{
  const env = freshEnv();
  const { g, as, ss } = env;
  const Y = new Date().getFullYear() + 1; // 订阅只留去年～后年，所以用相对的年份
  const ev = (a, b, name, extra) => `BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:${a}\r\nDTEND;VALUE=DATE:${b}\r\n${extra || ''}SUMMARY:${name}\r\nEND:VEVENT\r\n`;
  const cal = list => 'BEGIN:VCALENDAR\r\n' + list.join('') + 'END:VCALENDAR';
  // 写法照真实的学校行事历，内容是合成的
  const school = cal([
    ev(Y + '0522', Y + '0607', '*学校假期 (Cuti Sekolah)'), ev(Y + '0310', Y + '0312', '*公共假期：开斋节 (Cuti Hari\r\n  Raya Aidilfitri)'),
    ev(Y + '0208', Y + '0209', ' *公共假期补假 (Cuti Hari Ganti)'), ev(Y + '0501', Y + '0502', '*公共假期：(Cuti Hari Pekerja)'),
    ev(Y + '1023', Y + '1030', '高三备考假'), ev(Y + '0111', Y + '0112', '*周会 (一) 甲组'), ev(Y + '0701', Y + '0702', '*学校假期', 'STATUS:CANCELLED\r\n'),
    ev((Y - 1) + '1220', Y + '0103', '*学校假期 (Cuti Sekolah)'), ev('20150101', '20150102', '*学校假期'),
    `BEGIN:VEVENT\r\nDTSTART:${Y}0801T010000Z\r\nDTEND:${Y}0801T020000Z\r\nSUMMARY:假期前会议\r\nEND:VEVENT\r\n`,
  ]);
  const asked = [];
  let reply = { code: 200, text: school };
  env.state.fetch = u => { asked.push(u); return reply; };
  const show = l => l.filter(h => h.year === Y).map(h => [h.month, h.start, h.end, h.name].join(' ')).join('|');
  const WANT = '1 1 2 学校假期|2 8 8 公共假期补假|3 10 11 开斋节|5 1 1 Cuti Hari Pekerja|5 22 31 学校假期|6 1 6 学校假期';
  const pub = g.getPublicData('holidays');
  ok('订阅：没设定过就默认订阅学校行事历，公开页面直接看得到', show(pub) === WANT, show(pub));
  ok('订阅：手填的假期照旧，太旧的年份不要', JSON.stringify(pub[0]) === JSON.stringify({ month: 12, start: 1, end: 31 }) && !pub.some(h => h.year === 2015), pub);
  g.getPublicData('holidays');
  ok('订阅：有缓存，不会每次都去抓', asked.length === 1, asked.length);
  reply = { code: 503, text: '' };
  let st = as(ADMIN, () => g.getHolidayFeedStatus(true));
  ok('订阅：抓不到就用上一次的，并讲明原因', /503/.test(st.feeds[0].error) && st.feeds[0].stale && show(st.holidays) === WANT && show(g.getPublicData('holidays')) === WANT, st.feeds);
  throws('订阅：状态只给管理员看', () => as(NOBODY, () => g.getHolidayFeedStatus(true)), /权限不足/);

  const feeds = as(ADMIN, () => g.getSystemSettings()).sections.holidayFeeds;
  ok('订阅：设定页看到默认那一个', feeds.rows.length === 1 && feeds.rows[0].name === '学校全年行事历', feeds);
  const save = (rows, stamp) => as(ADMIN, () => g.saveSystemSettingsSection('holidayFeeds', rows, stamp));
  throws('订阅：网址不对就拒绝', () => save([{ name: '甲', url: 'http://x' }], feeds.stamp), /网址不对/);
  const cid = Buffer.from('abc@group.calendar.google.com').toString('base64').replace(/=+$/, '');
  const G = 'https://calendar.google.com/calendar/ical/abc%40group.calendar.google.com/public/basic.ics';
  ok('订阅：认得日历 ID、分享网址、嵌入网址、webcal', ['abc@group.calendar.google.com', 'https://calendar.google.com/calendar/u/0?cid=' + cid,
    'https://calendar.google.com/calendar/embed?src=abc%40group.calendar.google.com&ctz=Asia', G, G.replace('https', 'webcal')].every(u => g.normalizeFeedUrl_(u) === G));
  const saved = save([{ name: '测试日历', url: 'abc@group.calendar.google.com', keywords: '' }], feeds.stamp);
  reply = { code: 200, text: cal([ev(Y + '0404', Y + '0405', '测试活动')]) };
  ok('订阅：换了网址就只看新的；关键字留空 = 整天活动都算', show(g.getPublicData('holidays')) === '4 4 4 测试活动' && asked[asked.length - 1] === G, show(g.getPublicData('holidays')));
  save([], saved.stamp);
  ok('订阅：清单清空 = 不订阅，不会跳回默认', as(ADMIN, () => g.getHolidayFeedStatus(false)).feeds.length === 0 && g.getPublicData('holidays').length === 1);

  const old = g.getPublicData('holidays');
  ok('假期：旧表格（没有年份、名称栏）照旧是每年通用', JSON.stringify(old) === JSON.stringify([{ month: 12, start: 1, end: 31 }]), old);
  const sec = as(ADMIN, () => g.getSystemSettings()).sections.holidays;
  const rows = sec.rows.concat([{ month: '3', start: '10', end: '10', year: '2027', name: '开斋节（第一天）' }]);
  as(ADMIN, () => g.saveSystemSettingsSection('holidays', rows, sec.stamp));
  const now = g.getPublicData('holidays');
  ok('假期：保存年份和名称，旧的一笔不变', now.length === 2 && !('year' in now[0]) && now[1].year === 2027 && now[1].month === 3 && now[1].name === '开斋节（第一天）', now);
  const head = ss.getSheetByName('系统设定').data[0];
  ok('假期：新栏加在最右边，原本的标题不动', head.slice(0, 9).join() === '场地编号,场地名称,单位,管理员邮箱,管理员姓名,假期设定(月),开始(日期),结束(日期),特殊状态' && head.slice(-2).join() === '假期年份,假期名称', head);
  const s2 = as(ADMIN, () => g.getSystemSettings()).sections.holidays;
  throws('假期：年份格式不对就拒绝', () => as(ADMIN, () => g.saveSystemSettingsSection('holidays', [{ month: '3', start: '1', end: '', year: '27' }], s2.stamp)), /年份要填 4 位数/);

  const themeJs = read('Theme.html').match(/function vrHolidayDays[\s\S]*?\n}\n/)[0];
  const days = new Function(themeJs + 'return vrHolidayDays;')();
  ok('假期：网页只在那一年显示，每年通用的照旧', days(now, 2027, 3).get(10) === '开斋节（第一天）' && days(now, 2028, 3).size === 0 && days(now, 2026, 12).size === 31 && days(now, '2030', '12').get(31) === '假期');
  ok('假期：超过当月天数会截掉', Array.from(days([{ month: 2, start: 25, end: 31 }], 2027, 2).keys()).join() === '25,26,27,28');
}

/* ===== 6. 公开资料只经过 getPublicData（白名单），不给 email ===== */
{
  const env = freshEnv();
  const { g, as } = env;
  as(ADMIN, () => g.createRecord({ venues: ['A101'], useDate: '2026-12-20', event: '测试活动', unit: '01-测试单位甲', timeStart: '08:00', timeEnd: '10:00' }));
  as(ADMIN, () => g.createRecord({ venues: ['A102'], useDate: '2026-12-20', event: '测试活动二', unit: '01-测试单位甲', timeStart: '08:00', timeEnd: '10:00', filler: '测试老师 (t9@test.tjhs)' }));
  as(ADMIN, () => g.createSpecialStatusEntries({ venues: ['A101'], statusNames: ['维修'], useDate: '2026-12-21' }));
  const pubJson = JSON.stringify([
    as('', () => g.getPublicData('monthRecords', '2026-12')), as('', () => g.getPublicData('rangeRecords', '2026-12-01', '2026-12-31')),
    as('', () => g.getPublicData('monthStatus', '2026-12')), as('', () => g.getPublicData('rangeStatus', '2026-12-01', '2026-12-31')),
  ]);
  ok('公开：不用登入读得到资料', /测试活动二/.test(pubJson) && /维修/.test(pubJson));
  ok('公开：没有 email', !/@/.test(pubJson), pubJson.match(/[^"]*@[^"]*/g));
  ok('公开：填写人只留姓名', /"填写人":"测试主任"/.test(pubJson) && /"填写人":"测试老师"/.test(pubJson), pubJson.slice(0, 300));
  ok('公开：没有 ID、系统时间戳（白名单栏位）', !/"ID"|系统时间戳|"id"/.test(pubJson));
  ok('公开：只有 email 的旧填写人 →「管理员」', g.publicFiller_('a@test.tjhs') === '管理员' && g.publicFiller_('') === '' && g.publicFiller_('张老师') === '张老师');
  const tv = as('', () => g.getTvBoardWeekData());
  ok('公开：电视看板（过渡用旧名字）一样经过白名单', tv && Array.isArray(tv.records) && !/@/.test(JSON.stringify(tv)), tv);
  throws('公开：不认得的种类', () => g.getPublicData('__proto__'), /不认得/);
  throws('公开：不认得的种类（内部函数名）', () => g.getPublicData('constructor'), /不认得/);
  throws('公开：日期范围太大', () => g.getPublicData('rangeRecords', '2020-01-01', '2026-12-31'), /太大/);
  throws('公开：月份格式不对', () => g.getPublicData('monthRecords', '2026-12-01'), /格式/);
  const full = as(ADMIN, () => g.adminReadMonth('2026-12'));
  ok('管理端：完整资料（ID、email）', full.length === 2 && full[0].ID && /@/.test(full[0].填写人), full[0]);
  throws('管理端：没登记的人读不到完整资料', () => as(NOBODY, () => g.adminReadMonth('2026-12')), /权限不足/);

  // 网页叫的后端函数：都要存在；公开页面只能叫 getPublicData / getWebAppUrl
  const fnNames = new Set(env.names);
  // 从 google.script.run 往后读，括号外的「.名字(」就是这一串的方法；遇到括号外的 ; 结束
  const called = f => {
    if (f === 'Busy.html') return [];   // 共用的载入中遮罩：只是包住 google.script.run，不叫后端
    const s = read(f), out = new Set();
    for (const m of s.matchAll(/google\.script\.run/g)) {
      let depth = 0, quote = '';
      for (let i = m.index + m[0].length; i < s.length; i++) {
        const c = s[i];
        if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; continue; }
        if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
        if (c === '(' || c === '{' || c === '[') depth++;
        else if (c === ')' || c === '}' || c === ']') depth--;
        else if (depth === 0 && c === ';') break;
        else if (depth === 0 && c === '.') {
          const t = /^\.\s*([A-Za-z0-9_]+)\s*\(/.exec(s.slice(i, i + 80));
          if (t && !/^with/.test(t[1])) out.add(t[1]);
        }
        if (depth < 0) break;
      }
    }
    return Array.from(out);
  };
  const missing = [], leaky = [];
  for (const f of htmlFiles) for (const n of called(f)) {
    if (!fnNames.has(n)) missing.push(f + ' ' + n);
    else if (['Table.html', 'Viewver.html', 'TVBoard.html'].includes(f) && !['getPublicData', 'getWebAppUrl'].includes(n)) leaky.push(f + ' ' + n);
  }
  ok('网页：叫的后端函数都存在', !missing.length, missing);
  ok('网页：找得到 google.script.run 的呼叫', htmlFiles.reduce((n, f) => n + called(f).length, 0) >= 15);
  ok('网页：公开页面只叫 getPublicData / getWebAppUrl', !leaky.length, leaky);
}

/* ===== 7. 储存：锁、flush、缓存版本、分页锁住 ===== */
{
  const env = freshEnv();
  const { g, as, ss, state } = env;
  const f0 = state.flushes || 0;
  as(ADMIN, () => g.createRecord({ venues: ['A101'], useDate: '2027-01-05', event: '测试', unit: '01-测试单位甲', timeStart: '08:00', timeEnd: '09:00' }));
  ok('储存：写入后 flush 才放锁', (state.flushes || 0) > f0 && !state.locked);
  ok('锁分页：新建的月份表、操作日志自动锁住', ss.getSheetByName('2027-01').prot && ss.getSheetByName('操作日志').prot);
  const p = ss.getSheetByName('2027-01').prot;
  ok('锁分页：只有拥有者能改、网域不能改', p.editors.join() === OWNER && !p.domain, p.editors);
  throws('锁分页：只有拥有者能运行 protectAllSheets', () => as(ADMIN, () => g.protectAllSheets()), /拥有者/);
  const msg = as(OWNER, () => g.protectAllSheets());
  ok('锁分页：拥有者运行后全部锁住', ss.getSheets().every(s => s.prot) && /已锁住/.test(msg), msg);
  state.effective = ADMIN; // 模拟别人直接改试算表
  throws('锁分页：别人直接改分页被挡', () => ss.getSheetByName('系统设定').getRange(2, 1).setValue('乱改'), /受保护/);
  state.effective = OWNER;
  ok('锁分页：网页（以拥有者身份执行）照样能写', as(ADMIN, () => g.createRecord({ venues: ['A102'], useDate: '2027-01-05', event: '测试', unit: '01-测试单位甲', timeStart: '08:00', timeEnd: '09:00' })).count === 1);
  g.getVenuesFromSheet_();
  ok('缓存：钥匙前面有版本号', Array.from(state.cache.keys()).every(k => k.startsWith('v' + g.APP_VERSION + '|')) && state.cache.size > 0, Array.from(state.cache.keys()));
  as(ADMIN, () => g.getSystemSettings());
  const s = as(ADMIN, () => g.getSystemSettings());
  as(ADMIN, () => g.saveSystemSettingsSection('venues', s.sections.venues.rows, s.sections.venues.stamp));
  ok('缓存：改了设定就清掉', !Array.from(state.cache.keys()).some(k => /cfg:venues/.test(k)));
}

/* ===== 7b. 统一权限：管理员从「联课处应用中心」读（全局规范 lang-apps-script-permission.md） ===== */
{
  const env = freshEnv(), { g, as, state } = env, URL_ = 'https://docs.google.com/spreadsheets/d/TESTTESTTESTTESTTESTTEST/edit';
  const H = ['邮箱', '姓名', '状态', '备注', 'portal', 'complaint', 'venue'];
  const table = () => [H, ['C1@test.tjhs', '中央管理员', '使用中', '', '', '', '管理员'], ['off@test.tjhs', '已停用的人', '停用', '', '', '', '管理员'], ['oth@test.tjhs', '', '使用中', '', '管理员', '管理员', ''],
    ['bad@test.tjhs', '', '使用中', '', '', '', '老师'], ['oth@test.tjhs', '重复', '使用中', '', '', '', '管理员']];
  const isAdm = u => { try { as(u, () => g.adminReadMonth('2027-01')); return true; } catch (e) { if (!/白名单/.test(e.message)) throw e; return false; } };
  ok('统一权限：没填网址 → 和以前一样，不去读', isAdm(ADMIN) && !isAdm('c1@test.tjhs') && !state.centralReads && as(ADMIN, () => g.getSystemSettings()).central.on === false);
  throws('统一权限：一般管理员不能改来源', () => as(ADMIN, () => g.saveCentralPermUrl(URL_)), /系统账号/);
  throws('统一权限：不是管理员更不能', () => as(NOBODY, () => g.saveCentralPermUrl(URL_)), /白名单/);
  throws('统一权限：读不到 → 不保存', () => as(OWNER, () => g.saveCentralPermUrl(URL_)), /读不到/);
  state.central = [H.slice(0, 6)];
  throws('统一权限：没有 venue 那一栏 → 不保存', () => as(OWNER, () => g.saveCentralPermUrl(URL_)), /venue/);
  ok('统一权限：上面几次都没有接上', !state.props.CENTRAL_PERM_URL && isAdm(ADMIN));
  state.central = table();
  ok('统一权限：系统账号可以接上', as(OWNER, () => g.saveCentralPermUrl(URL_)).connected === true);
  ok('统一权限：只看 venue 那一栏；停用、别的角色、重复行都不算', isAdm('c1@test.tjhs') && !isAdm('off@test.tjhs') && !isAdm('oth@test.tjhs') && !isAdm('bad@test.tjhs'));
  ok('统一权限：旧名单不再有效，拥有者永远可以', !isAdm(ADMIN) && !isAdm(ADMIN2) && isAdm(OWNER));
  state.centralReads = 0; isAdm('c1@test.tjhs'); isAdm('c1@test.tjhs');
  ok('统一权限：1 分钟内不用重读', state.centralReads === 0);
  const s = as('c1@test.tjhs', () => g.getSystemSettings()), so = as(OWNER, () => g.getSystemSettings());
  ok('统一权限：设定页显示应用中心的管理员；网址只给拥有者', s.central.on && s.central.url === undefined && so.central.url === URL_ && s.sections.admins.rows.length === 1 && s.sections.admins.rows[0].email === 'c1@test.tjhs', s.sections.admins);
  throws('统一权限：旧名单不能再改', () => as(OWNER, () => g.saveSystemSettingsSection('admins', [], '')), /联课处应用中心/);
  ok('统一权限：别的清单照样可以保存', as('c1@test.tjhs', () => g.saveSystemSettingsSection('units', s.sections.units.rows, s.sections.units.stamp)).success);
  ok('统一权限：「填写人」姓名从应用中心取，旧的人照旧显示', g.getCurrentUserDisplayLabel_('c1@test.tjhs') === '中央管理员 (c1@test.tjhs)' && g.getCurrentUserDisplayLabel_(ADMIN) === '测试主任 (' + ADMIN + ')' && g.getCurrentUserDisplayLabel_('off@test.tjhs') === '已停用的人 (off@test.tjhs)');
  ok('统一权限：挡下的页面叫人找应用中心', /联课处应用中心/.test(as(ADMIN, () => g.doGet({ parameter: {} })).getContent()));
  state.central = null; state.cache.clear(); const ce = console.error; console.error = () => {};
  ok('统一权限：读不到 → 没有人是管理员，不退回旧名单', !isAdm('c1@test.tjhs') && !isAdm(ADMIN) && isAdm(OWNER));
  ok('统一权限：读不到 → 公开页面照常', Array.isArray(as('', () => g.getPublicData('venues'))) && g.getCurrentUserDisplayLabel_(ADMIN) === '测试主任 (' + ADMIN + ')');
  ok('统一权限：读不到 → 系统账号看得到原因', /读不到统一权限/.test(as(OWNER, () => g.getSystemSettings()).central.error));
  console.error = ce; state.central = table();
  ok('统一权限：恢复后马上能用', isAdm('c1@test.tjhs'));
  ok('统一权限：清空 → 退回《系统设定》的名单', as(OWNER, () => g.saveCentralPermUrl('')).connected === false && isAdm(ADMIN) && !isAdm('c1@test.tjhs') && as(ADMIN, () => g.getSystemSettings()).sections.admins.rows.length === 2);
}

/* ===== 7c. 共用格式版本、年份锁、检查授权（维护者定 2026-12-30，CCA-System/CLAUDE.md；场地借用 2026-12-31 加入） ===== */
{
  const env = freshEnv(), { g, as, state, ss } = env, URL_ = 'https://docs.google.com/spreadsheets/d/TESTTESTTESTTESTTESTTEST/edit';
  const rec = (d, e, v) => ({ venues: [v || 'A101'], useDate: d, endDate: e, event: '测试', unit: '01-测试单位甲', timeStart: '08:00', timeEnd: '09:00' });
  const add = (d, e) => as(ADMIN, () => g.createRecord(rec(d, e)));
  const st = (d, e) => as(ADMIN, () => g.createSpecialStatusEntries({ venues: ['A101'], statusNames: ['维修'], useDate: d, endDate: e }));
  add('2026-12-30'); add('2027-01-05'); st('2026-12-30');
  state.central = [['邮箱', '姓名', '状态', 'venue'], [ADMIN, '测试主任', '使用中', '管理员']];
  const lock = rows => { state.centralTabs = Object.assign({}, state.centralTabs, { 年份: [['年份', '状态']].concat(rows) }); state.cache.clear(); };
  lock([['2026', '锁住']]);
  ok('年份锁：没接上应用中心 = 不锁', add('2026-12-29').success);
  as(OWNER, () => g.saveCentralPermUrl(URL_));
  const n = () => ss.getSheetByName('2026-12').getLastRow() + '|' + ss.getSheetByName('2027-01').getLastRow() + '|' + ss.getSheetByName('特殊状态').getLastRow();
  const before = n(), R = /2026 年已经锁住/;
  const r26 = as(ADMIN, () => g.adminReadMonth('2026-12'))[0], r27 = as(ADMIN, () => g.adminReadMonth('2027-01'))[0];
  const s26 = as(ADMIN, () => g.readSpecialStatusList())[0];
  throws('年份锁：不能新增', () => add('2026-12-20'), R);
  throws('年份锁：跨年的一批，有一天锁住就整批不写', () => add('2026-12-31', '2027-01-02'), R);
  throws('年份锁：不能修改', () => as(ADMIN, () => g.updateRecord(r26.ID, rec('2026-12-30'))), R);
  throws('年份锁：不能把别年的借用改进来', () => as(ADMIN, () => g.updateRecord(r27.ID, rec('2026-12-10'))), R);
  throws('年份锁：不能把锁住的借用改去别年', () => as(ADMIN, () => g.updateRecord(r26.ID, rec('2027-01-20'))), R);
  throws('年份锁：不能删除，系统账号也一样', () => as(OWNER, () => g.batchDeleteRecords([r26.ID])), R);
  throws('年份锁：不能整批修改', () => as(ADMIN, () => g.updateBatch(r26.系统时间戳, [r26], rec('2027-01-20'))), R);
  throws('年份锁：不能整批移动', () => as(ADMIN, () => g.moveBatch(r26.系统时间戳, [r26], r26.ID, 'A101', '2027-01-20')), R);
  throws('年份锁：不能新增特殊状态', () => st('2026-12-20'), R);
  throws('年份锁：不能取消特殊状态', () => as(ADMIN, () => g.deleteSpecialStatusEntries([s26.id])), R);
  ok('年份锁：上面全部没有写进去', n() === before, [before, n()]);
  ok('年份锁：别的年份照常', add('2027-01-20').success && as(ADMIN, () => g.updateRecord(r27.ID, rec('2027-01-06'))).success);
  ok('年份锁：锁住的还看得到', as('', () => g.getPublicData('monthRecords', '2026-12')).length === 2);
  lock([['2026', '使用中'], ['2026', '锁住']]);
  ok('年份锁：同一年只认第一行；解锁后可以改', add('2026-12-20').success);
  delete state.centralTabs.年份; state.cache.clear();
  ok('年份锁：应用中心还没有「年份」分页 = 不锁', add('2026-12-21').success);

  const isAdm = u => { try { as(u, () => g.adminReadMonth('2027-01')); return true; } catch (e) { return false; } };
  const format = v => { state.centralTabs = { 设定: [['项目', '值'], ['共用格式版本', v]] }; state.cache.clear(); };
  format('1'); ok('格式版本：一样 → 照常读', isAdm(ADMIN));
  const ce = console.error; console.error = () => {};
  format('2');
  ok('格式版本：比较大 → 不放行任何人，系统账号除外', !isAdm(ADMIN) && isAdm(OWNER));
  ok('格式版本：被挡的页面、系统设定都写明原因', /应用中心的格式改了，请更新这个系统/.test(as(ADMIN, () => g.doGet({ parameter: {} })).getContent()) && /格式改了/.test(as(OWNER, () => g.getSystemSettings()).central.error));
  throws('格式版本：不知道年份有没有锁 → 先不能保存', () => as(OWNER, () => g.createRecord(rec('2027-02-01'))), /先不能保存/);
  ok('格式版本：公开页面照常', as('', () => g.getPublicData('venues')).length === 3);
  console.error = ce; format('1');

  let shown = ''; const menu = [];
  const m = { createMenu: () => m, addItem: (a, b) => { menu.push(b); return m; }, addSeparator: () => m, addToUi() {}, alert: t => { shown = t; } };
  env.ctx.SpreadsheetApp.getUi = () => m;
  state.fetch = () => ({ code: 200, text: 'BEGIN:VCALENDAR' });
  g.onOpen(); ok('检查授权：选单有这一项', menu.includes('appMenuAuth'));
  throws('检查授权：不是管理员不能用', () => as(NOBODY, () => g.appMenuAuth()), /权限不足/);
  as(ADMIN, () => g.appMenuAuth());
  ok('检查授权：一般管理员按不会装定时器', !state.triggers.length && /・ 定时器/.test(shown), shown);
  as(OWNER, () => g.appMenuAuth());
  ok('检查授权：都好了，每样一行', /^授权都好了/.test(shown) && !/✘/.test(shown) && ['授权状态', '本系统试算表', '统一权限试算表', '假期订阅', '寄信', 'Google 日历', '定时器'].every(x => new RegExp('^[✔・] ' + x, 'm').test(shown)), shown);
  as(OWNER, () => g.appMenuAuth());
  ok('检查授权：再按一次不会装第二个定时器', state.triggers.length === 1);
  state.needAuth = true; as(OWNER, () => g.appMenuAuth());
  ok('检查授权：还没授权 → 给网址', /授权还没完成/.test(shown) && /https:\/\/accounts\.google\.com\/test/.test(shown));
}

/* ===== 7d. 每日场地安排电邮、写进日历（维护者定 2026-12-31，R-NT-01 ~ 05） ===== */
{
  const at = t => new Date(t + '+08:00').toISOString();
  const env = freshEnv({ now: at('2026-12-31T06:00:00') }), { g, as, state } = env;
  const ce = console.error; console.error = () => {};
  g.ensureNotifyTrigger_();
  const tick = () => as('', () => g.venueTimerTick({ triggerUid: 'trg0' }));
  // 每批错开一秒：批次靠系统时间戳分辨
  const book = (v, d, e, s, t, ev) => { state.now = new Date(Date.parse(state.now) + 1000).toISOString(); return as(ADMIN, () => g.createRecord({ venues: v, useDate: d, endDate: e, event: ev, unit: '01-测试单位甲', timeStart: s, timeEnd: t })); };
  book(['大礼堂'], '2026-12-31', '', '14:00', '16:00', '下午活动'); book(['大礼堂'], '2026-12-31', '', '08:00', '10:00', '早上活动');
  book(['A101'], '2026-12-31', '', '08:00', '10:00', '课室活动'); book(['大礼堂'], '2027-01-01', '2027-01-02', '09:00', '10:00', '新年活动');
  throws('定时器：别人从浏览器叫会被挡', () => as(ADMIN, () => g.venueTimerTick({ triggerUid: '假的' })), /拥有者/);

  const save = (rows, u) => { const s = as(OWNER, () => g.getSystemSettings()).sections.notifyEmails; return as(u || ADMIN, () => g.saveSystemSettingsSection('notifyEmails', rows, s.stamp)); };
  state.now = at('2026-12-31T06:31:00'); tick();
  ok('电邮：名单空白 = 不寄', !state.mails.length);
  throws('电邮：收件人格式不对整批不写', () => save([{ email: 'a@test.tjhs, b@test.tjhs', name: '' }]), /邮箱格式/);
  throws('电邮：不是管理员不能改名单', () => save([], NOBODY), /权限不足/);
  save([{ email: 'X1@test.tjhs', name: '测试甲' }, { email: 'x2@test.tjhs', name: '' }]);
  const rowsNow = () => as(ADMIN, () => g.getSystemSettings()).sections.notifyEmails.rows;
  ok('通讯录：查不到就用手填的姓名，不报错', rowsNow()[0].name === '测试甲' && !rowsNow()[0].auto && as(ADMIN, () => g.lookupDirectoryName('x1@test.tjhs')) === '');
  state.directory = { 'x11@test.tjhs': '别人', 'x1@test.tjhs': '通讯录甲' };
  ok('通讯录：按邮箱查，邮箱要完全相同才算；大小写不分', as(ADMIN, () => g.lookupDirectoryName(' X1@test.tjhs')) === '通讯录甲' && as(ADMIN, () => g.lookupDirectoryName('x2@test.tjhs')) === '');
  const reads = state.dirReads; ok('通讯录：打开页面就看到通讯录的姓名，6 小时内不重查', rowsNow()[0].name === '通讯录甲' && rowsNow()[0].auto === true && state.dirReads === reads);
  const sv = save([{ email: 'X1@test.tjhs', name: '乱填' }, { email: 'x2@test.tjhs', name: '手填乙' }]);
  ok('通讯录：保存时以通讯录为准，查不到才用手填的', sv.rows[0].name === '通讯录甲' && sv.rows[1].name === '手填乙' && env.ss.getSheetByName('系统设定').rows().some(r => r.includes('通讯录甲')), sv.rows);
  ok('通讯录：保存后可以接着再保存（不会误判别人改过）', as(ADMIN, () => g.saveSystemSettingsSection('notifyEmails', sv.rows, sv.stamp)).success);
  throws('通讯录：不是管理员不能查', () => as(NOBODY, () => g.lookupDirectoryName('x1@test.tjhs')), /权限不足/);
  {
    const aj = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps-script', 'appsscript.json'), 'utf8')), src = codeFiles.map(read).join('\n');
    const need = { SpreadsheetApp: 'spreadsheets', getUi: 'script.container.ui', getActiveUser: 'userinfo.email', UrlFetchApp: 'script.external_request', newTrigger: 'script.scriptapp', MailApp: 'script.send_mail', CalendarApp: 'calendar', 'People.People': 'directory.readonly' };
    ok('规矩：用到的 Google 服务都列在 appsscript.json 的权限里', Object.keys(need).every(k => src.includes(k) && aj.oauthScopes.includes('https://www.googleapis.com/auth/' + need[k])) && !/DriveApp|GmailApp|DocumentApp|AdminDirectory\./.test(src));
    ok('规矩：People 进阶服务有打开；网页访问设定没变', aj.dependencies.enabledAdvancedServices[0].userSymbol === 'People' && aj.webapp.access === 'ANYONE_ANONYMOUS' && aj.webapp.executeAs === 'USER_DEPLOYING');
  }
  state.now = at('2026-12-31T06:29:00'); tick(); ok('电邮：6:30 以前不寄', !state.mails.length);
  state.now = at('2026-12-31T06:30:00'); state.mailError = '额度用完'; tick();
  ok('电邮：寄不出去会记下原因', /额度用完/.test(as(ADMIN, () => g.getSystemSettings()).notify.digest.text) && !state.mails.length);
  state.mailError = ''; tick(); tick();
  ok('电邮：下一次自动再试，一天只寄一封，两位都收到', state.mails.length === 1 && state.mails[0].to === 'x1@test.tjhs,x2@test.tjhs', state.mails);
  const b = state.mails[0].body, hall = (day, h) => b.split('【明日】')[day].split('【' + h + '】:')[1].split('📌')[0];
  ok('电邮：标题是今日、明日', /^【今日】 \(31\.12\.2026\) 场地安排/.test(b) && b.includes('【明日】 (01.01.2027) 场地安排'), b);
  ok('电邮：没有活动写「无备注」', /\(今日无备注\)/.test(hall(0, '大讲堂')) && /\(明日无备注\)/.test(hall(1, '伯才堂')));
  ok('电邮：同一个礼堂照时间排，每栏都有', hall(0, '大礼堂').indexOf('早上活动') < hall(0, '大礼堂').indexOf('下午活动') &&
    hall(0, '大礼堂').includes('单位 ：01-测试单位甲\n活动 ：早上活动\n场地 ：大礼堂\n时间 ：08:00-10:00\n填写 ：测试主任\n日期 ：31.12.2026'), hall(0, '大礼堂'));
  ok('电邮：只有三个礼堂，没有 email', !/课室活动|@/.test(b));
  state.now = at('2027-01-01T12:00:00'); tick(); ok('电邮：过了中午不补寄', state.mails.length === 1);
  state.now = at('2027-01-02T06:33:00'); tick(); ok('电邮：第二天照寄', state.mails.length === 2);
  as(ADMIN, () => g.sendTestDigest()); ok('电邮：试寄只寄给按的人', state.mails[2].to === ADMIN);

  state.now = at('2026-12-31T13:00:00');
  const ID = 'venue@group.calendar.google.com', cal = state.calendars[ID] = env.makeCalendar('场地');
  state.calendars['main@test.tjhs'] = env.makeCalendar('主日历', { isMyPrimaryCalendar: () => true });
  state.calendars['other@test.tjhs'] = env.makeCalendar('别人的', { isOwnedByMe: () => false });
  throws('日历：只有系统账号能改', () => as(ADMIN, () => g.saveCalendarTarget(ID)), /系统账号/);
  throws('日历：打不开就不保存', () => as(OWNER, () => g.saveCalendarTarget('no@group.calendar.google.com')), /没有保存/);
  throws('日历：不能用系统账号的主日历', () => as(OWNER, () => g.saveCalendarTarget('main@test.tjhs')), /主日历/);
  throws('日历：不能写进别人的日历', () => as(OWNER, () => g.saveCalendarTarget('other@test.tjhs')), /不是系统账号建立/);
  tick(); ok('日历：没设定就不写', !cal.events.length);
  as(ADMIN, () => g.createSpecialStatusEntries({ venues: ['大礼堂'], statusNames: ['维修'], useDate: '2026-12-31' }));
  cal.createEvent('别人手动加的', new Date(2026, 11, 31, 8), new Date(2026, 11, 31, 9), {});
  as(OWNER, () => g.saveCalendarTarget(ID)); tick();
  const list = () => cal.events.map(e => e.title.replace('大礼堂 · ', '') + ' ' + e.start.getDate() + ' ' + e.start.getHours() + '-' + e.end.getHours()).sort().join('；');
  ok('日历：接上后写进三个礼堂的借用；课室、特殊状态不写', list() === ['下午活动 31 14-16', '早上活动 31 8-10', '新年活动 1 9-10', '新年活动 2 9-10', '别人手动加的 31 8-9'].sort().join('；'), list());
  ok('日历：只写姓名，不写 email', cal.events.every(e => !/@/.test(e.description)) && /填写：测试主任/.test(cal.events[1].description));
  const same = cal.events.slice(); as(OWNER, () => g.calendarMarkAll_()); tick();
  ok('日历：没有改变就完全不动', cal.events.length === same.length && cal.events.every((e, i) => e === same[i]));
  const find = (mk, ev) => as(ADMIN, () => g.adminReadMonth(mk)).find(r => r.活动 === ev);
  const x = find('2026-12', '早上活动');
  as(ADMIN, () => g.updateRecord(x.ID, { venues: ['大礼堂'], useDate: '2027-01-04', event: '早上活动改', unit: x.单位, timeStart: '10:00', timeEnd: '11:00', filler: x.填写人 }));
  as(ADMIN, () => g.batchDeleteRecords([find('2026-12', '下午活动').ID])); tick();
  ok('日历：修改（换月份）、删除跟着变，手动加的留着', list() === ['早上活动改 4 10-11', '新年活动 1 9-10', '新年活动 2 9-10', '别人手动加的 31 8-9'].sort().join('；'), list());
  const y = find('2027-01', '新年活动'), batch = as(ADMIN, () => g.readBatch(y.系统时间戳));
  as(ADMIN, () => g.moveBatch(y.系统时间戳, batch, batch[0].ID, '大礼堂', '2027-02-01')); tick();
  ok('日历：整批移动跟着变', cal.events.filter(e => /新年活动/.test(e.title) && e.start.getMonth() === 1).length === 2 && cal.events.length === 4, list());
  const z = as(ADMIN, () => g.readBatch(y.系统时间戳));
  as(ADMIN, () => g.updateBatch(y.系统时间戳, z, { venues: ['大礼堂'], useDate: '2027-02-10', event: '新年活动', unit: 'x', timeStart: '09:00', timeEnd: '10:00' })); tick();
  ok('日历：整批修改跟着变', cal.events.filter(e => /新年活动/.test(e.title)).map(e => e.start.getDate()).join() === '10', list());
  cal.events.find(e => /早上活动改/.test(e.title)).title = '在日历里乱改'; as(OWNER, () => g.calendarMarkAll_()); tick();
  ok('日历：在日历里改的会被盖回来', /早上活动改/.test(list()) && !/乱改/.test(list()));

  cal.failAfter = 2; ok('日历：写不进去也不影响借用', book(['大礼堂'], '2027-03-01', '2027-03-05', '08:00', '09:00', '连续活动').count === 5);
  tick(); const s1 = as(ADMIN, () => g.getSystemSettings()).notify;
  ok('日历：失败记下原因，留着再试', !s1.calendar.ok && s1.pending === 1, s1);
  delete cal.failAfter; tick();
  ok('日历：下次接着写完，不重复', cal.events.filter(e => /连续活动/.test(e.title)).length === 5 && as(ADMIN, () => g.getSystemSettings()).notify.pending === 0);
  book(['大礼堂'], '2027-04-01', '2027-06-30', '08:00', '09:00', '很多天'); tick(); tick();
  ok('日历：一次最多改 100 个，剩下的下次做，不重复', cal.events.filter(e => /很多天/.test(e.title)).length === 91);
  ok('日历：ID 只给系统账号看', as(ADMIN, () => g.getSystemSettings()).notify.calendarId === undefined && as(OWNER, () => g.getSystemSettings()).notify.calendarId === ID);
  as(OWNER, () => g.saveCalendarTarget('')); const c0 = cal.events.length; book(['大礼堂'], '2027-07-01', '', '08:00', '09:00', '停止后'); tick();
  ok('日历：清空后不再写，也不留标记', cal.events.length === c0 && !Object.keys(state.props).some(k => /^CAL_DIRTY/.test(k)));
  console.error = ce;
}

/* ===== 7e. 日期、时间写法（维护者定 2026-12-30） ===== */
{
  const js = /<script>([\s\S]*?)<\/script>/.exec(read('Theme.html'))[1].split('/* 主题切换')[0];
  const f = new Function(js + '; return { vrDate, vrDateIn, vrTimeIn };')();
  ok('日期：显示 DD.MM.YYYY', f.vrDate('2027-01-05') === '05.01.2027' && f.vrDate('') === '' && f.vrDate(undefined) === '');
  ok('日期：打的换成 yyyy-MM-dd', f.vrDateIn('5.1.2027') === '2027-01-05' && f.vrDateIn(' 05/01/2027 ') === '2027-01-05');
  ok('日期：打错的不接受', ['31.02.2027', '2027-01-05', '5.1.27', '5.13.2027', 'x', ''].every(x => f.vrDateIn(x) === ''));
  ok('时间：换成 24 小时 HH:MM', f.vrTimeIn('8:00') === '08:00' && f.vrTimeIn('0830') === '08:30' && f.vrTimeIn('24:00') === '' && f.vrTimeIn('8') === '');
  ok('日期：网页不用浏览器的日期、时间格', htmlFiles.every(x => !/type="(date|time)"/.test(read(x))));
}

/* ===== 8. 项目结构 ===== */
{
  const gi = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  ok('结构：.clasp.json 不进 git', /^\.clasp\.json$/m.test(gi));
  ok('结构：三份礼堂名单一致', (() => {
    const pick = (f, n) => (new RegExp(n + '\\s*=\\s*\\[([^\\]]*)\\]').exec(read(f)) || [])[1];
    const a = pick('Code.js', 'TV_BOARD_VENUE_NAMES'), b = pick('Admin.html', 'MAJOR_HALL_NAMES'), c = pick('Table.html', 'PREVIEW_HALL_NAMES');
    const norm = x => (x || '').replace(/['"\s]/g, '');
    return a && norm(a) === norm(b) && norm(a) === norm(c);
  })());
}

/* ===== 9. push.js：版本号、CHANGELOG、README 一起改 ===== */
{
  const { plan } = require(path.join(ROOT, 'push.js'));
  const p = plan({ config: "var APP_VERSION = '1.2.3';\nvar APP_DATE = '2026-01-01';", changelog: '# 更新记录\n\n---\n\n## 1.2.3（2026-01-01）\n', readme: '> 系统版本：**1.2.3**（2026-01-01）' }, 'minor', '加了测试', '2026-12-14');
  ok('push.js：中版本 +1，三个文件一起改', p.to === '1.3.0' && /APP_VERSION = '1\.3\.0'/.test(p.config) && /## 1\.3\.0（2026-12-14）\n\n- 加了测试/.test(p.changelog) && /\*\*1\.3\.0\*\*/.test(p.readme), p);
}


/* ===== 载入中遮罩（维护者定 2026-12-31）：等后端时整页盖住、「载入中…」居中、按不到别的按钮 ===== */
{
  const BDIR = path.join(__dirname, '..', 'apps-script');
  const bread = f => fs.readFileSync(path.join(BDIR, f), 'utf8');
  const bok = (name, cond, info) => { if (cond) pass++; else { fail++; fails.push(name + (info !== undefined ? '  → ' + JSON.stringify(info).slice(0, 300) : '')); } };
  const busy = bread('Busy.html');
  const pages = fs.readdirSync(BDIR).filter(f => f.endsWith('.html') && /<!DOCTYPE html>/i.test(bread(f)) && !/* 没人操作的电视看板 */['TVBoard.html'].includes(f));
  bok('载入中遮罩：每个网页都 include_(\'Busy\')', pages.length > 0 && pages.every(f => /include_\('Busy'\)/.test(bread(f))), pages.filter(f => !/include_\('Busy'\)/.test(bread(f))));
  bok('载入中遮罩：整页盖住，「载入中…」上下左右居中', /#busyMask \{ position: fixed; inset: 0;[^}]*align-items: center; justify-content: center;/.test(busy) && busy.includes('载入中…'));
  bok('载入中遮罩：键盘也挡（Tab / Enter 按不到下面的按钮）', /addEventListener\('keydown', stopKey, true\)/.test(busy));
  // 用假的 google.script.run 跑一次：送出就挡，回来（成功或失败）才拿掉；几个同时在等，全部回来才拿掉；quiet 不挡
  const timers = [], calls = [];
  const mkEl = () => { const c = new Set(); return { classList: { add: (...a) => a.forEach(x => c.add(x)), remove: (...a) => a.forEach(x => c.delete(x)), contains: x => c.has(x) }, setAttribute() {}, innerHTML: '' }; };
  let maskEl = null;
  const runner = st => new Proxy({}, { get: (_, k) => k === 'withSuccessHandler' ? f => runner(Object.assign({}, st, { ok: f })) : k === 'withFailureHandler' ? f => runner(Object.assign({}, st, { bad: f })) : k === 'withUserObject' ? u => runner(Object.assign({}, st, { u })) : typeof k === 'string' ? (...a) => { calls.push(Object.assign({ fn: k, args: a }, st)); } : undefined });
  const bctx = { Proxy, google: { script: { run: runner({}) } }, getComputedStyle: () => ({ display: 'none' }),
    setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearTimeout: id => { if (timers[id - 1]) timers[id - 1].f = () => {}; },
    document: { body: { appendChild: el => { maskEl = el; } }, documentElement: {}, activeElement: null, addEventListener() {}, querySelectorAll: () => [], contains: () => false, createElement: mkEl } };
  bctx.window = bctx;
  const vm = require('vm');
  vm.createContext(bctx);
  vm.runInContext(/<script>([\s\S]*)<\/script>/.exec(busy)[1], bctx);
  const tick = () => { for (const t of timers.splice(0)) if (t.ms <= 1000) t.f(); };
  const on = () => !!maskEl && maskEl.classList.contains('on'), shown = () => !!maskEl && maskEl.classList.contains('show');
  const got = [];
  bctx.google.script.run.withSuccessHandler((v, u) => got.push(v + '/' + u)).withUserObject(7).apiA(1);
  tick();
  bok('载入中遮罩：送出就盖住、显示「载入中…」', on() && shown() && calls.length === 1 && calls[0].args[0] === 1);
  bctx.google.script.run.withFailureHandler(e => got.push('错:' + e)).apiB();
  calls[0].ok('好', calls[0].u); tick();
  bok('载入中遮罩：还有一个没回来，继续挡', on() && got[0] === '好/7');
  calls[1].bad('x'); tick();
  bok('载入中遮罩：全部回来（含失败）才拿掉，原本的回调照常', !on() && got[1] === '错:x');
  bctx.Busy.quiet(() => bctx.google.script.run.apiC()); tick();
  bok('载入中遮罩：Busy.quiet（背景刷新）不挡', !on() && calls.length === 3);
}
console.log(`\n通过 ${pass} 项，失败 ${fail} 项`);
if (fail) { console.log('\n失败：\n  ' + fails.join('\n  ')); process.exitCode = 1; }
