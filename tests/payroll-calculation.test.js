const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const APP_PATH = path.join(PROJECT_ROOT, 'src', 'index.html');
const STORAGE_KEY = 'attendance_mgmt_v4';
const LEGACY_KEY = 'attendance_mgmt_v2';
const BACKUP_KEY = STORAGE_KEY + '_backup_reminder';

function createElementStub(id = '') {
  return {
    id,
    value: '',
    innerHTML: '',
    textContent: '',
    checked: false,
    disabled: false,
    dataset: {},
    style: {},
    classList: {
      add() {},
      remove() {},
      toggle() {},
      contains() { return false; }
    },
    addEventListener() {},
    removeEventListener() {},
    appendChild() {},
    click() {},
    reset() {},
    setAttribute() {},
    getAttribute() { return null; }
  };
}

function extractAppScript() {
  const html = fs.readFileSync(APP_PATH, 'utf8');
  const marker = '//  CONSTANTS';
  const markerIndex = html.indexOf(marker);
  assert.notEqual(markerIndex, -1, 'app script marker should exist');
  const scriptOpen = html.lastIndexOf('<script>', markerIndex);
  assert.notEqual(scriptOpen, -1, 'app script tag should exist');
  const scriptStart = html.indexOf('>', scriptOpen) + 1;
  const scriptEnd = html.indexOf('</script>', scriptStart);
  return html.slice(scriptStart, scriptEnd);
}

function loadApp() {
  const elements = new Map();
  const storage = new Map();
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, createElementStub(id));
      return elements.get(id);
    },
    querySelectorAll() {
      return [];
    },
    addEventListener() {},
    createElement(tagName) {
      const el = createElementStub(tagName);
      el.tagName = String(tagName).toUpperCase();
      return el;
    }
  };

  const context = {
    console,
    document,
    localStorage: {
      getItem(key) {
        return storage.has(key) ? storage.get(key) : null;
      },
      setItem(key, value) {
        storage.set(key, String(value));
      },
      removeItem(key) {
        storage.delete(key);
      },
      clear() {
        storage.clear();
      }
    },
    alert(message) {
      throw new Error(`Unexpected alert: ${message}`);
    },
    confirm() {
      return true;
    },
    bootstrap: {
      Modal: Object.assign(
        function Modal() {
          return { show() {}, hide() {} };
        },
        {
          getInstance() {
            return { show() {}, hide() {} };
          }
        }
      )
    },
    Blob,
    TextEncoder,
    crypto: webcrypto,
    setTimeout,
    FileReader: class FileReader {},
    URL: {
      createObjectURL() {
        return 'blob:test';
      },
      revokeObjectURL() {}
    }
  };
  context.window = { print() {} };

  vm.createContext(context);
  vm.runInContext(extractAppScript(), context, { filename: APP_PATH });

  return context;
}

function seedData(app, data) {
  app.localStorage.setItem(STORAGE_KEY, JSON.stringify({
    employees: [],
    attendance: [],
    leaveRecs: [],
    holidayOverrides: [],
    insuranceRates: [],
    monthlyPayrollAdjustments: [],
    ...data
  }));
}

function settlementEmployee() {
  return { id: 'emp-settlement', name: 'Settlement Example', type: 'monthly', salary: 30000,
    bonus: 0, labor: 0, health: 0, retirement: 0, other: 0, active: true };
}

test('saved settlement keeps payroll and outputs unchanged after company rule changes', () => {
  const app = loadApp();
  const emp = settlementEmployee();
  seedData(app, { employees: [emp], attendance: [{ id: 'att-settlement', empId: emp.id,
    date: '2026-10-01', checkIn: '08:00', checkOut: '19:00', dayType: 'normal' }] });
  const saved = app.savePayrollSettlement(2026, 10);
  const data = app.getData();
  app.scheduleCompanyRules(data, { overtime: { firstTwoHoursMultiplier: 5 } }, '2026-10');
  data.employees[0].salary = 45000;
  data.employees[0].name = 'Changed Name';
  app.saveData(data);
  assert.equal(app.buildPayrollSnapshots(2026, 10)[0].summary.netPay, saved.snapshots[0].summary.netPay);
  assert.equal(JSON.stringify(app.buildPayrollSnapshots(2026, 10)), JSON.stringify(saved.snapshots));
  assert.match(app.buildPayslipPrintHtml(saved.snapshots[0]), /Settlement Example/);
  assert.throws(() => app.savePayrollSettlement(2026, 10), /已鎖定/);
  app.document.getElementById('payMonth').value = '2026-10';
  app.document.getElementById('reportMonth').value = '2026-10';
  assert.doesNotThrow(() => app.calculatePayroll());
  assert.match(app.document.getElementById('payrollResult').innerHTML, /Settlement Example/);
  assert.doesNotThrow(() => app.renderReports());
  app.refreshReportEmployeeFilter();
  assert.match(app.document.getElementById('reportEmpFilter').innerHTML, /Settlement Example/);
});

test('locked months reject attendance, leave and payroll adjustment edits', () => {
  const app = loadApp();
  const emp = settlementEmployee();
  seedData(app, { employees: [emp] });
  app.savePayrollSettlement(2026, 10);
  for (const [field, record] of [
    ['attendance', { id: 'att', empId: emp.id, date: '2026-10-01' }],
    ['leaveRecs', { id: 'leave', empId: emp.id, date: '2026-10-01' }],
    ['monthlyPayrollAdjustments', { id: 'adj', empId: emp.id, month: '2026-10' }]
  ]) {
    const data = app.getData(); data[field].push(record);
    assert.throws(() => app.saveData(data), /已鎖定/);
    assert.equal(app.getData()[field].length, 0);
  }
});

test('reopen requires a reason and resaving retains prior settlement revision', () => {
  const app = loadApp(); const emp = settlementEmployee();
  seedData(app, { employees: [emp] });
  app.savePayrollSettlement(2026, 10);
  assert.throws(() => app.reopenPayrollSettlement(2026, 10, ' '), /原因/);
  app.reopenPayrollSettlement(2026, 10, 'correct bonus');
  const data = app.getData(); data.employees[0].bonus = 1000; app.saveData(data);
  app.savePayrollSettlement(2026, 10);
  const settlement = app.getData().payrollSettlements[0];
  assert.equal(settlement.revisions.length, 2);
  assert.equal(settlement.revisions[0].snapshots[0].summary.netPay, 30000);
  assert.equal(settlement.revisions[1].snapshots[0].summary.netPay, 31000);
  assert.equal(settlement.revisions[1].reason, 'correct bonus');
});

test('scheduled rules keep prior months on baseline and apply at the effective month', () => {
  const app = loadApp(); const emp = settlementEmployee();
  seedData(app, { employees: [emp] });
  const data = app.getData();
  app.scheduleCompanyRules(data, { overtime: { firstTwoHoursMultiplier: 2 } }, '2026-11');
  app.saveData(data);
  const makeRecord = date => ({ id: date, empId: emp.id, date, checkIn: '08:00', checkOut: '19:00', dayType: 'normal' });
  assert.equal(app.calcRecord(makeRecord('2026-10-01'), emp).otPay, 168);
  assert.equal(app.calcRecord(makeRecord('2026-11-02'), emp).otPay, 250);
  assert.throws(() => app.scheduleCompanyRules(data, {}, '2026-13'), /有效/);
});

test('invalid imports never replace current data and valid imports preserve recovery data', () => {
  const app = loadApp(); const emp = settlementEmployee();
  seedData(app, { employees: [emp] });
  const original = app.localStorage.getItem(STORAGE_KEY);
  assert.throws(() => app.applyImportedData({ employees: {}, attendance: [] }), /陣列/);
  assert.throws(() => app.applyImportedData({ employees: [null], attendance: [] }), /無效/);
  assert.throws(() => app.applyImportedData({ employees: [emp], attendance: [], insuranceRates: [{}] }), /生效日期/);
  assert.throws(() => app.applyImportedData({ employees: [{ ...emp, bonus: '1000' }], attendance: [] }), /金額/);
  assert.throws(() => app.applyImportedData({ employees: [emp], attendance: [{ id: 'bad', empId: 'missing', date: '2026-10-01' }] }), /不存在/);
  assert.equal(app.localStorage.getItem(STORAGE_KEY), original);
  app.applyImportedData({ employees: [], attendance: [] });
  assert.equal(app.getData().employees.length, 0);
  assert.equal(app.localStorage.getItem(STORAGE_KEY + '_before_import'), original);
});

test('storage failure during restore preserves active data', () => {
  const app = loadApp(); const emp = settlementEmployee();
  seedData(app, { employees: [emp] });
  const original = app.localStorage.getItem(STORAGE_KEY);
  app.localStorage.setItem(STORAGE_KEY + '_before_import', 'previous recovery');
  const write = app.localStorage.setItem;
  app.localStorage.setItem = (key, value) => { if (key === STORAGE_KEY) throw new Error('Quota exceeded'); write(key, value); };
  assert.throws(() => app.applyImportedData({ employees: [], attendance: [] }), /Quota/);
  assert.equal(app.localStorage.getItem(STORAGE_KEY), original);
  assert.equal(app.localStorage.getItem(STORAGE_KEY + '_before_import'), 'previous recovery');
});

test('fresh installations and settlement backup round trips preserve new structures', () => {
  const app = loadApp();
  assert.equal(app.getData().payrollSettlements.length, 0);
  assert.equal(app.getData().companyRuleVersions.length, 0);
  seedData(app, { employees: [settlementEmployee()] });
  app.savePayrollSettlement(2026, 10);
  const saved = JSON.stringify(app.getData());
  assert.doesNotThrow(() => app.validateImportData(JSON.parse(saved)));
  app.applyImportedData(JSON.parse(saved));
  assert.equal(app.buildPayrollSnapshots(2026, 10)[0].summary.netPay, 30000);
});

test('v2.4 migration copies records, revisions and locked outputs without writing to v2.3', () => {
  const baseline = loadApp();
  const emp = { ...settlementEmployee(), insuranceMode: 'table' };
  seedData(baseline, { employees: [emp], insuranceRates: baseline.buildOfficialInsuranceRates(2026) });
  baseline.savePayrollSettlement(2026, 11);
  baseline.reopenPayrollSettlement(2026, 11, 'fixture');
  baseline.savePayrollSettlement(2026, 11);
  const raw = JSON.parse(JSON.stringify(baseline.getData()));
  for (const name of ['workspaceVersion', 'insuranceProfiles', 'insuranceRuleVersions']) delete raw[name];
  const oldText = JSON.stringify(raw);
  const app = loadApp();
  app.localStorage.setItem(LEGACY_KEY, oldText);
  app.localStorage.setItem(LEGACY_KEY + '_before_import', 'untouched recovery');
  assert.equal(app.getData().employees.length, 0);
  assert.equal(app.prepareLegacyMigration(raw).payrollSettlements[0].revisions.length, 2);
  assert.equal(app.localStorage.getItem(STORAGE_KEY), null);
  app.applyLegacyMigration(raw);
  const saved = JSON.parse(app.localStorage.getItem(STORAGE_KEY));
  for (const field of Object.keys(raw)) assert.deepEqual(saved[field], raw[field]);
  assert.throws(() => app.applyLegacyMigration(raw), /新版已有/);
  const data = app.getData();
  app.scheduleInsuranceRule(data, app.builtinInsuranceRule('labor'));
  app.scheduleInsuranceRule(data, app.builtinInsuranceRule('retirement'));
  app.saveData(data);
  assert.equal(app.localStorage.getItem(LEGACY_KEY), oldText);
  assert.equal(app.localStorage.getItem(LEGACY_KEY + '_before_import'), 'untouched recovery');
  assert.equal(JSON.stringify(app.buildPayrollSnapshots(2026, 12)), JSON.stringify(baseline.buildPayrollSnapshots(2026, 12)));
  assert.equal(JSON.stringify(app.buildReportWorkbookData(2026, 11)), JSON.stringify(baseline.buildReportWorkbookData(2026, 11)));
  assert.equal(app.buildPayslipPrintHtml(app.buildPayrollSnapshots(2026, 11)[0]),
    baseline.buildPayslipPrintHtml(baseline.buildPayrollSnapshots(2026, 11)[0]));
});

test('legacy migration refuses malformed data, v2.4 files and quota errors without partial writes', () => {
  const app = loadApp();
  const legacy = { employees: [settlementEmployee()], attendance: [] };
  app.localStorage.setItem(LEGACY_KEY, JSON.stringify(legacy));
  assert.throws(() => app.applyLegacyMigration({ ...legacy, attendance: {} }), /陣列/);
  assert.throws(() => app.applyLegacyMigration({ ...legacy, workspaceVersion: 4 }), /v2.3/);
  const write = app.localStorage.setItem;
  app.localStorage.setItem = (key, value) => { if (key === STORAGE_KEY) throw new Error('Quota exceeded'); write(key, value); };
  assert.throws(() => app.applyLegacyMigration(legacy), /Quota/);
  assert.equal(app.localStorage.getItem(STORAGE_KEY), null);
  assert.equal(app.localStorage.getItem(LEGACY_KEY), JSON.stringify(legacy));
});

test('2027 tables use official exact declared tiers, leave health pending, accept zero override and exclude pension from deductions', () => {
  const app = loadApp();
  const emp = { ...settlementEmployee(), insuranceMode: 'table', salary: 50000 };
  seedData(app, { employees: [emp] });
  const data = app.getData();
  app.scheduleInsuranceRule(data, app.builtinInsuranceRule('labor'));
  app.scheduleInsuranceRule(data, app.builtinInsuranceRule('retirement'));
  app.scheduleInsuranceProfile(data, { empId: emp.id, effectiveMonth: '2027-01', fullTime: true,
    wages: { labor: 30900, health: 30900, retirement: 31800 } });
  app.saveData(data);
  let snapshot = app.buildPayrollSnapshots(2027, 1)[0];
  assert.equal(snapshot.summary.labor, 804);
  assert.equal(snapshot.summary.retirement, 1908);
  assert.match(snapshot.summary.insurancePending.health, /尚無/);
  assert.throws(() => app.savePayrollSettlement(2027, 1), /保險待核對/);
  assert.throws(() => app.buildReportWorkbookData(2027, 1), /保險待核對/);
  app.document.getElementById('payMonth').value = '2027-01';
  app.calculatePayroll();
  assert.match(app.document.getElementById('payrollResult').innerHTML, /待核對/);
  data.monthlyPayrollAdjustments.push({ empId: emp.id, month: '2027-01', healthOverride: 0 });
  app.saveData(data);
  snapshot = app.savePayrollSettlement(2027, 1).snapshots[0];
  assert.equal(snapshot.summary.health, 0);
  assert.equal(snapshot.summary.netPay, 50000 - 804);
  assert.equal(snapshot.summary.insuranceDetail.health.description, '當月覆寫');
  const next = app.getData();
  app.scheduleInsuranceProfile(next, { empId: emp.id, effectiveMonth: '2027-02', fullTime: true,
    wages: { labor: 31800, retirement: 30900 } });
  app.saveData(next);
  assert.equal(app.buildPayrollSnapshots(2027, 1)[0].summary.labor, 804);
  assert.equal(app.buildPayrollSnapshots(2027, 2)[0].summary.labor, 827);
  assert.equal(app.buildPayrollSnapshots(2027, 2)[0].summary.retirement, 1854);
  const workbook = app.buildReportWorkbookData(2027, 1);
  assert.match(workbook.sheets['薪資總表'][0].保險版本及級距, /30900/);
  const restore = loadApp();
  restore.applyImportedData(JSON.parse(JSON.stringify(app.getData())));
  assert.equal(JSON.stringify(restore.buildPayrollSnapshots(2027, 1)), JSON.stringify(app.buildPayrollSnapshots(2027, 1)));
});

test('unsupported payroll scenarios require overrides even when profiles or server tables exist', () => {
  const app = loadApp();
  const emp = { ...settlementEmployee(), insuranceMode: 'table', type: 'hourly', salary: 200 };
  seedData(app, { employees: [emp] });
  const data = app.getData();
  app.scheduleInsuranceRule(data, app.builtinInsuranceRule('labor'));
  app.scheduleInsuranceProfile(data, { empId: emp.id, effectiveMonth: '2027-01', fullTime: true, wages: { labor: 30900 } });
  app.saveData(data);
  const get = draft => app.getEmployeeInsuranceDeduction(draft, '2027-01-01');
  for (const draft of [emp, { ...emp, type: 'monthly', start: '2027-01-02' },
    { ...emp, type: 'monthly', disabilityLevel: 'mild' }]) assert.match(get(draft).pending.labor, /人工情境/);
  const next = app.getData();
  app.scheduleInsuranceProfile(next, { empId: emp.id, effectiveMonth: '2027-01', fullTime: true, wages: { labor: 30901 } });
  app.saveData(next);
  assert.match(get({ ...emp, type: 'monthly' }).pending.labor, /不在此版本/);
});

test('TSV validates explicit coverage, rejects formulas and does not override or fall back when a later version lacks a prior tier', () => {
  const app = loadApp();
  const kind = 'health';
  const header = '月投保金額\t本人全月自付額\r\n';
  assert.throws(() => app.parseInsuranceRuleTsv(kind, '錯欄\t金額\n30900\t1'), /表頭/);
  assert.throws(() => app.parseInsuranceRuleTsv(kind, header + '30900\t=1+2'), /整數/);
  const rows = app.parseInsuranceRuleTsv(kind, '\uFEFF' + header + '30,900\t479\r\n31800\t493');
  const rule = { kind, effectiveMonth: '2027-01', title: '測試用，非正式', source: '虛構來源', expected: [30900, 31800], rows };
  assert.throws(() => app.validateInsuranceRule({ ...rule, rows: [rows[0], rows[0]] }), /重複/);
  assert.throws(() => app.validateInsuranceRule({ ...rule, rows: [rows[0]] }), /缺漏/);
  const emp = { ...settlementEmployee(), insuranceMode: 'table' };
  seedData(app, { employees: [emp] });
  const data = app.getData();
  app.scheduleInsuranceRule(data, rule);
  assert.throws(() => app.scheduleInsuranceRule(data, rule), /不可覆蓋/);
  assert.throws(() => app.validateInsuranceRule({ ...rule, effectiveMonth: '2027-02-15' }), /生效月份/);
  app.scheduleInsuranceRule(data, { ...rule, effectiveMonth: '2027-02', expected: [31800], rows: [rows[1]] });
  app.scheduleInsuranceProfile(data, { empId: emp.id, effectiveMonth: '2027-01', fullTime: true, wages: { health: 30900 } });
  app.saveData(data);
  assert.equal(app.buildPayrollSnapshots(2027, 1)[0].summary.health, 479);
  assert.match(app.buildPayrollSnapshots(2027, 2)[0].summary.insurancePending.health, /不在此版本/);
});

test('backup reminders default to weekly, honor 15/30 days, and skip clean or empty data', () => {
  const app = loadApp();
  const now = Date.parse('2027-01-20T00:00:00Z');
  const day = 86400000;
  const old = 'a'.repeat(64);
  const current = 'b'.repeat(64);
  const data = { ...app.createEmptyData(), employees: [settlementEmployee()] };
  const decide = (prefs, digest = current, fixture = data) => app.evaluateBackupReminder(app.normalizeBackupPreferences(prefs), digest, fixture, now);
  assert.equal(decide(undefined, current, app.createEmptyData()).reason, '');
  assert.equal(app.getBackupPreferences().interval, 7);
  assert.equal(decide(undefined).reason, 'periodic');
  for (const interval of [7, 15, 30]) {
    const confirmed = { digest: old, capturedAt: now - interval * day, confirmedAt: now - interval * day };
    assert.equal(decide({ interval, confirmed }).reason, 'periodic');
    assert.equal(decide({ interval, confirmed: { ...confirmed, confirmedAt: confirmed.confirmedAt + 1 } }).reason, '');
    assert.equal(decide({ interval, confirmed }, old).changed, false);
  }
  assert.equal(decide({ interval: 0 }).reason, '');
  assert.equal(decide({ snoozeUntil: now + 1, snoozedAt: now - 1 }).reason, '');
  assert.equal(decide({ snoozeUntil: now, snoozedAt: now - 1 }).reason, 'periodic');
});

test('locking a newer month prompts independently of the periodic interval and older snooze', () => {
  const app = loadApp();
  const now = Date.parse('2027-02-01T01:00:00Z');
  const data = { ...app.createEmptyData(), payrollSettlements: [{ status: 'locked', month: '2027-01',
    revisions: [{ savedAt: new Date(now - 1000).toISOString() }] }] };
  const confirmed = { digest: 'a'.repeat(64), capturedAt: now - 2000, confirmedAt: now - 500 };
  const prefs = app.normalizeBackupPreferences({ interval: 0, confirmed, snoozedAt: now - 1500, snoozeUntil: now + 500 });
  const decide = (settings, digest = 'b'.repeat(64)) => app.evaluateBackupReminder(settings, digest, data, now);
  assert.equal(decide(prefs).reason, 'settlement');
  assert.equal(decide(prefs).month, '2027-01');
  assert.equal(decide({ ...prefs, afterSettlement: false }).reason, '');
  assert.equal(decide({ ...prefs, snoozedAt: now - 500 }).reason, '');
  assert.equal(decide(prefs, confirmed.digest).reason, '');
  app.postponeBackup('tomorrow', now);
  const tomorrow = new Date(now);
  tomorrow.setHours(24, 0, 0, 0);
  assert.equal(app.getBackupPreferences().snoozeUntil, tomorrow.getTime());
  app.postponeBackup('later', now);
  assert.equal(app.getBackupPreferences().snoozeUntil, now + 3600000);
});

test('export creates a full JSON download, confirms only the captured version, and leaves original storage alone', async () => {
  const app = loadApp();
  const emp = settlementEmployee();
  seedData(app, { employees: [emp] });
  app.savePayrollSettlement(2026, 12);
  app.localStorage.setItem(LEGACY_KEY, 'old workspace bytes');
  const oldData = app.localStorage.getItem(STORAGE_KEY);
  const oldDigest = await app.backupDigest(oldData);
  let blob;
  app.URL.createObjectURL = value => { blob = value; return 'blob:test'; };
  assert.equal(app.confirmBackupSaved(), false);
  assert.equal(app.exportData(), true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.getBackupPreferences().confirmed, null);
  assert.equal(app.getBackupPreferences().pending.digest, oldDigest);
  assert.equal(app.localStorage.getItem(STORAGE_KEY), oldData);
  const exported = JSON.parse(await blob.text());
  assert.equal(exported.workspaceVersion, 4);
  assert.equal(exported.employees[0].id, emp.id);
  assert.equal(exported.payrollSettlements[0].revisions.length, 1);
  assert.equal(Object.hasOwn(exported, 'pending'), false);
  const edited = app.getData();
  edited.employees[0].note = 'changed after export';
  app.saveData(edited);
  assert.equal(app.confirmBackupSaved(), true);
  assert.equal(app.getBackupPreferences().confirmed.digest, oldDigest);
  assert.equal(app.getBackupPreferences().pending, null);
  const newDigest = await app.backupDigest(app.localStorage.getItem(STORAGE_KEY));
  assert.equal(app.evaluateBackupReminder(app.getBackupPreferences(), newDigest, app.getData()).changed, true);
  assert.equal(app.localStorage.getItem(LEGACY_KEY), 'old workspace bytes');
  assert.doesNotMatch(app.localStorage.getItem(BACKUP_KEY), /Settlement Example/);
});

test('restricted reminder storage does not alter payroll and can still record confirmation for this session', async () => {
  const app = loadApp();
  seedData(app, { employees: [settlementEmployee()] });
  const raw = app.localStorage.getItem(STORAGE_KEY);
  const set = app.localStorage.setItem;
  app.localStorage.setItem = (key, val) => { if (key === BACKUP_KEY) throw new Error('full'); set(key, val); };
  assert.equal(app.exportData(), true);
  await app.backupDigest(raw);
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(app.getBackupPreferences().pending);
  assert.equal(app.confirmBackupSaved(), true);
  assert.ok(app.getBackupPreferences().confirmed);
  assert.equal(app.localStorage.getItem(BACKUP_KEY), null);
  assert.equal(app.localStorage.getItem(STORAGE_KEY), raw);
});

test('corrupt or unsupported workspace freezes writes and raw recovery is byte-preserving', async () => {
  for (const bad of ['', '{broken', '{"employees":{}}', '{"workspaceVersion":9,"employees":[],"attendance":[]}']) {
    const app = loadApp();
    app.localStorage.setItem(STORAGE_KEY, bad);
    app.localStorage.setItem(STORAGE_KEY + '_before_import', 'original recovery');
    const replacement = { employees: [settlementEmployee()], attendance: [] };
    let blob;
    app.URL.createObjectURL = value => { blob = value; return 'blob:test'; };
    assert.equal(app.getData().employees.length, 0);
    assert.equal(app.document.getElementById('workspaceUI').hidden, true);
    assert.equal(app.document.getElementById('workspaceRescue').hidden, false);
    for (const action of [() => app.saveData(replacement), () => app.applyLegacyMigration(replacement),
      () => app.applyImportedData(replacement), () => app.exportData(), () => app.clearAllData()])
      assert.throws(action, /本機資料格式異常/);
    assert.equal(app.localStorage.getItem(STORAGE_KEY), bad);
    assert.equal(app.localStorage.getItem(STORAGE_KEY + '_before_import'), 'original recovery');
    app.exportRecoveryRaw();
    assert.equal(await blob.text(), bad);
  }
});

test('browser storage failures do not fall back to a writable empty workspace', () => {
  const app = loadApp();
  const get = app.localStorage.getItem;
  app.localStorage.getItem = key => {
    if (key === STORAGE_KEY) throw new Error('Storage disabled');
    return get(key);
  };
  assert.throws(() => app.saveData({ employees: [], attendance: [] }), /拒絕讀取/);
  assert.equal(app.document.getElementById('workspaceUI').hidden, true);
  assert.equal(app.document.getElementById('workspaceRescue').hidden, true);
  assert.equal(app.localStorage.getItem(STORAGE_KEY + '_before_import'), null);
});

test('employee names and notes remain text in employee, report, and payslip views', () => {
  const app = loadApp();
  const emp = { ...settlementEmployee(), name: '<b>名字</b>', note: '<i>註記</i>' };
  seedData(app, { employees: [emp] });
  app.renderEmployees();
  assert.match(app.document.getElementById('empTbody').innerHTML, /&lt;b&gt;名字&lt;\/b&gt;/);
  app.document.getElementById('reportMonth').value = '2026-12';
  app.renderReports();
  assert.match(app.document.getElementById('reportResult').innerHTML, /&lt;i&gt;註記&lt;\/i&gt;/);
  const html = app.buildPayslipPrintHtml(app.buildPayrollSnapshots(2026, 12)[0]);
  assert.match(html, /&lt;b&gt;名字&lt;\/b&gt;/);
  assert.match(html, /&lt;i&gt;註記&lt;\/i&gt;/);
  assert.doesNotMatch(html, /<i>註記<\/i>/);
});

test('paid half-day bereavement leave covers the morning absence and prevents tardiness deduction', () => {
  const app = loadApp();
  const emp = {
    id: 'emp-chen',
    name: '陳莉蓉',
    type: 'monthly',
    salary: 30000,
    bonus: 0,
    labor: 0,
    health: 0,
    retirement: 0,
    other: 0,
    active: true
  };
  const attendance = {
    id: 'att-afternoon',
    empId: emp.id,
    date: '2026-04-22',
    checkIn: '13:00',
    checkOut: '17:00',
    dayType: 'normal',
    holidayMode: '',
    note: ''
  };
  seedData(app, {
    employees: [emp],
    attendance: [attendance],
    leaveRecs: [{
      id: 'leave-bereavement-am',
      empId: emp.id,
      date: attendance.date,
      type: 'bereavement',
      days: 0.5,
      hours: 0,
      bereavementTier: '8',
      bereavementCaseKey: '2026-父喪',
      note: '上午喪假'
    }]
  });

  const calc = app.calcRecord(attendance, emp);
  assert.equal(calc.tardinessMin, 0);
  assert.equal(calc.tardinessDeduct, 0);
  assert.equal(calc.normalHours, 8);

  const payroll = app.calcMonthlyPayroll(emp, 2026, 4);
  assert.equal(payroll.totalTardMin, 0);
  assert.equal(payroll.totalTardDeduct, 0);
  assert.equal(payroll.totalLeaveDeduct, 0);
  assert.equal(payroll.totalNormalHours, 8);
});

test('personal leave minutes cover absent time while regular worked minutes remain payable', () => {
  const app = loadApp();
  const emp = {
    id: 'emp-hourly',
    name: '時薪員工',
    type: 'hourly',
    salary: 125,
    bonus: 0,
    labor: 0,
    health: 0,
    retirement: 0,
    other: 0,
    active: true
  };
  const attendance = {
    id: 'att-afternoon',
    empId: emp.id,
    date: '2026-04-22',
    checkIn: '13:00',
    checkOut: '17:00',
    dayType: 'normal',
    holidayMode: '',
    note: ''
  };
  seedData(app, {
    employees: [emp],
    attendance: [attendance],
    leaveRecs: [{
      id: 'leave-personal-am',
      empId: emp.id,
      date: attendance.date,
      type: 'personal',
      days: 0,
      hours: 4,
      note: '上午事假'
    }]
  });

  const payroll = app.calcMonthlyPayroll(emp, 2026, 4);
  assert.equal(payroll.totalTardMin, 0);
  assert.equal(payroll.totalLeaveMinutes, 240);
  assert.equal(payroll.totalLeaveDeduct, 0);
  assert.equal(payroll.totalNormalHours, 4);
  assert.equal(payroll.hourlyPay, 500);
  assert.equal(payroll.gross, 500);
});

test('checkout inside lunch counts only actual lunch overlap for early leave and normal hours', () => {
  const app = loadApp();
  const emp = {
    id: 'emp-monthly',
    name: '月薪員工',
    type: 'monthly',
    salary: 30000,
    bonus: 0,
    labor: 0,
    health: 0,
    retirement: 0,
    other: 0,
    active: true
  };
  const attendance = {
    id: 'att-lunch-checkout',
    empId: emp.id,
    date: '2026-04-27',
    checkIn: '07:51',
    checkOut: '12:02',
    dayType: 'normal',
    holidayMode: '',
    note: ''
  };

  const calc = app.calcRecord(attendance, emp);
  assert.equal(calc.tardinessMin, 0);
  assert.equal(calc.earlyLeaveMin, 240);
  assert.equal(calc.normalHours, 4);
  assert.equal(calc.earlyLeaveDeduct, 500);
});

test('full weekday and lunch boundary checkouts keep lunch unpaid without shrinking work minutes', () => {
  const app = loadApp();
  const emp = {
    id: 'emp-monthly',
    name: '月薪員工',
    type: 'monthly',
    salary: 30000,
    bonus: 0,
    labor: 0,
    health: 0,
    retirement: 0,
    other: 0,
    active: true
  };

  const fullDay = app.calcRecord({
    empId: emp.id,
    date: '2026-04-27',
    checkIn: '08:00',
    checkOut: '17:00',
    dayType: 'normal',
    holidayMode: '',
    note: ''
  }, emp);
  assert.equal(fullDay.normalHours, 8);
  assert.equal(fullDay.earlyLeaveMin, 0);

  const duringLunch = app.calcRecord({
    empId: emp.id,
    date: '2026-04-27',
    checkIn: '08:00',
    checkOut: '12:59',
    dayType: 'normal',
    holidayMode: '',
    note: ''
  }, emp);
  assert.equal(duringLunch.normalHours, 4);
  assert.equal(duringLunch.earlyLeaveMin, 240);

  const beforeLunch = app.calcRecord({
    empId: emp.id,
    date: '2026-04-27',
    checkIn: '08:00',
    checkOut: '11:59',
    dayType: 'normal',
    holidayMode: '',
    note: ''
  }, emp);
  assert.equal(beforeLunch.normalHours, 3.98);
  assert.equal(beforeLunch.earlyLeaveMin, 241);
});

test('monthly payroll totals sum all employee net pay for the settlement header', () => {
  const app = loadApp();
  const totals = app.getPayrollSummaryTotals([
    { summary: { grossBeforeDeduction: 30000, deductions: 1200, netPay: 28800 } },
    { summary: { grossBeforeDeduction: 18500, deductions: 500, netPay: 18000 } }
  ]);

  assert.equal(totals.employeeCount, 2);
  assert.equal(totals.grossBeforeDeduction, 48500);
  assert.equal(totals.deductions, 1700);
  assert.equal(totals.netPay, 46800);
});

test('monthly employee leaving mid-month uses leave date for proportional base salary', () => {
  const app = loadApp();
  const emp = {
    id: 'emp-leave-mid-month',
    name: '月底前離職員工',
    type: 'monthly',
    salary: 30000,
    start: '2026-01-01',
    leaveDate: '2026-04-07',
    bonus: 0,
    labor: 0,
    health: 0,
    retirement: 0,
    other: 0,
    active: false
  };

  seedData(app, { employees: [emp] });

  const snapshot = app.buildPayrollSnapshot(emp, 2026, 4);
  assert.equal(snapshot.summary.baseAmount, 7000);
  assert.equal(snapshot.summary.isPartialBase, true);
  assert.equal(snapshot.summary.partialWorkDays, 7);
  assert.equal(snapshot.summary.partialLabel, '月中離職');
  assert.equal(snapshot.summary.netPay, 7000);
});

test('monthly partial-month salary prorates base salary and fixed bonus together', () => {
  const app = loadApp();
  const emp = {
    id: 'emp-partial-bonus',
    name: '未足月固定加給員工',
    type: 'monthly',
    salary: 45000,
    start: '2026-01-01',
    leaveDate: '2026-04-23',
    bonus: 2000,
    labor: 0,
    health: 0,
    retirement: 0,
    other: 0,
    active: false
  };

  seedData(app, { employees: [emp] });

  const snapshot = app.buildPayrollSnapshot(emp, 2026, 4);
  assert.equal(snapshot.summary.baseAmount, 36033);
  assert.equal(snapshot.summary.bonus, 0);
  assert.equal(snapshot.summary.isPartialBase, true);
  assert.equal(snapshot.summary.partialWorkDays, 23);
  assert.equal(snapshot.summary.netPay, 36033);
});

test('monthly partial-month tardiness deduction uses the full monthly salary basis including fixed bonus', () => {
  const app = loadApp();
  const emp = {
    id: 'emp-partial-tardy',
    name: '未足月遲到員工',
    type: 'monthly',
    salary: 45000,
    start: '2026-01-01',
    leaveDate: '2026-04-23',
    bonus: 2000,
    labor: 0,
    health: 0,
    retirement: 0,
    other: 0,
    active: false
  };
  const attendance = {
    id: 'att-partial-tardy',
    empId: emp.id,
    date: '2026-04-22',
    checkIn: '09:00',
    checkOut: '17:00',
    dayType: 'normal',
    holidayMode: '',
    note: ''
  };

  seedData(app, { employees: [emp], attendance: [attendance] });

  const calc = app.calcRecord(attendance, emp);
  assert.equal(calc.tardinessMin, 60);
  assert.equal(calc.tardinessDeduct, 195.83);

  const payroll = app.calcMonthlyPayroll(emp, 2026, 4);
  assert.equal(payroll.totalTardDeduct, 196);
});

test('monthly partial-month overtime and holiday pay use the full monthly salary basis including fixed bonus', () => {
  const app = loadApp();
  const emp = {
    id: 'emp-partial-ot',
    name: '未足月加班員工',
    type: 'monthly',
    salary: 45000,
    start: '2026-01-01',
    leaveDate: '2026-04-23',
    bonus: 2000,
    labor: 0,
    health: 0,
    retirement: 0,
    other: 0,
    active: false
  };

  const saturday = app.calcRecord({
    empId: emp.id,
    date: '2026-04-18',
    checkIn: '08:00',
    checkOut: '17:00',
    dayType: 'saturday',
    holidayMode: '',
    note: ''
  }, emp);
  assert.equal(saturday.otHours, 8);
  assert.equal(saturday.otPay, 2487);

  const holiday = app.calcRecord({
    empId: emp.id,
    date: '2026-04-20',
    checkIn: '08:00',
    checkOut: '17:00',
    dayType: 'holiday',
    holidayMode: 'pay_day',
    note: ''
  }, emp);
  assert.equal(holiday.otPay, 1567);
});

test('employee with leave date is excluded from future payroll months but kept in historical month snapshots', () => {
  const app = loadApp();
  const emp = {
    id: 'emp-history-only',
    name: '歷史月份員工',
    type: 'monthly',
    salary: 30000,
    start: '2026-01-01',
    leaveDate: '2026-04-07',
    bonus: 0,
    labor: 0,
    health: 0,
    retirement: 0,
    other: 0,
    active: false
  };

  seedData(app, { employees: [emp] });

  assert.equal(app.buildPayrollSnapshots(2026, 4, '').length, 1);
  assert.equal(app.buildPayrollSnapshots(2026, 5, '').length, 0);
});

test('missing attendance anomalies stop after leave date', () => {
  const app = loadApp();
  const emp = {
    id: 'emp-anomaly-stop',
    name: '離職異常截止',
    type: 'monthly',
    salary: 30000,
    start: '2026-04-01',
    leaveDate: '2026-04-07',
    bonus: 0,
    labor: 0,
    health: 0,
    retirement: 0,
    other: 0,
    active: false
  };

  seedData(app, { employees: [emp] });

  const anomalies = app.detectMonthlyAnomalies(2026, 4, '');
  assert.ok(anomalies.length > 0);
  assert.equal(anomalies.some(item => item.date > '2026-04-07'), false);
});

// ─── A 群：請假扣薪費率驗證 ─────────────────────────────────────────────────

test('monthly full-month sick leave deduction: 8h × hourlyRate(125) × 0.5 = 500', () => {
  // hourlyRate = 30000 / 30 / 8 = 125；病假乘數 0.5
  // deduct = Math.round(125 × 8 × 0.5) = 500
  const app = loadApp();
  const emp = {
    id: 'emp-sick-full',
    name: '滿月病假員工',
    type: 'monthly',
    salary: 30000,
    bonus: 0,
    labor: 0,
    health: 0,
    retirement: 0,
    other: 0,
    active: true
  };
  seedData(app, {
    employees: [emp],
    leaveRecs: [{
      id: 'leave-sick-full',
      empId: emp.id,
      date: '2026-04-15',
      type: 'sick',
      days: 0,
      hours: 8,
      note: ''
    }]
  });

  const payroll = app.calcMonthlyPayroll(emp, 2026, 4);
  assert.equal(payroll.totalLeaveDeduct, 500);

  const snapshot = app.buildPayrollSnapshot(emp, 2026, 4);
  assert.equal(snapshot.summary.leaveDeduct, 500);
  assert.equal(snapshot.summary.isPartialBase, false);
});

test('monthly full-month personal leave deduction: 4h × hourlyRate(125) × 1.0 = 500', () => {
  // hourlyRate = 30000 / 30 / 8 = 125；事假乘數 1.0
  // deduct = Math.round(125 × 4 × 1.0) = 500
  const app = loadApp();
  const emp = {
    id: 'emp-personal-full',
    name: '滿月事假員工',
    type: 'monthly',
    salary: 30000,
    bonus: 0,
    labor: 0,
    health: 0,
    retirement: 0,
    other: 0,
    active: true
  };
  seedData(app, {
    employees: [emp],
    leaveRecs: [{
      id: 'leave-personal-full',
      empId: emp.id,
      date: '2026-04-15',
      type: 'personal',
      days: 0,
      hours: 4,
      note: ''
    }]
  });

  const payroll = app.calcMonthlyPayroll(emp, 2026, 4);
  assert.equal(payroll.totalLeaveDeduct, 500);
});

test('monthly partial-month sick leave uses full monthly salary rate, not prorated rate', () => {
  // 未足月員工（23天）病假費率必須等同滿月：fullAmount/30/8 = 30000/30/8 = 125
  // 若誤用比例後金額：23000/30/8 = 95.83 → 與正確值 125 不同
  // deduct = Math.round(125 × 8 × 0.5) = 500（而非 Math.round(95.83 × 8 × 0.5) = 383）
  const app = loadApp();
  const emp = {
    id: 'emp-sick-partial',
    name: '未足月病假員工',
    type: 'monthly',
    salary: 30000,
    start: '2026-01-01',
    leaveDate: '2026-04-23',
    bonus: 0,
    labor: 0,
    health: 0,
    retirement: 0,
    other: 0,
    active: false
  };
  seedData(app, {
    employees: [emp],
    leaveRecs: [{
      id: 'leave-sick-partial',
      empId: emp.id,
      date: '2026-04-15',
      type: 'sick',
      days: 0,
      hours: 8,
      note: ''
    }]
  });

  const snapshot = app.buildPayrollSnapshot(emp, 2026, 4);
  assert.equal(snapshot.summary.isPartialBase, true);
  assert.equal(snapshot.summary.partialWorkDays, 23);
  assert.equal(snapshot.summary.baseAmount, 23000);
  // 關鍵驗證：請假扣薪與滿月相同（費率用全薪，不用比例後金額）
  assert.equal(snapshot.summary.leaveDeduct, 500);
});

// ─── B 群：伙食津貼流程驗證 ──────────────────────────────────────────────────

test('employee-level meal allowance appears in full-month payroll snapshot', () => {
  // 員工設定伙食津貼 2400，滿月不比例
  // mealAllowance = 2400，netPay = 30000 + 2400 = 32400
  const app = loadApp();
  const emp = {
    id: 'emp-meal-full',
    name: '滿月伙食員工',
    type: 'monthly',
    salary: 30000,
    mealAllowance: 2400,
    bonus: 0,
    labor: 0,
    health: 0,
    retirement: 0,
    other: 0,
    active: true
  };
  seedData(app, { employees: [emp] });

  const snapshot = app.buildPayrollSnapshot(emp, 2026, 4);
  assert.equal(snapshot.summary.mealAllowance, 2400);
  assert.equal(snapshot.summary.netPay, 32400);
});

test('employee-level meal allowance is prorated for partial-month employee', () => {
  // 伙食津貼 2400，在職 10 天 → Math.round(2400/30×10) = 800
  // proratedBase = Math.round(30000/30×10) = 10000
  // netPay = 10000 + 800 = 10800
  const app = loadApp();
  const emp = {
    id: 'emp-meal-partial',
    name: '未足月伙食員工',
    type: 'monthly',
    salary: 30000,
    mealAllowance: 2400,
    start: '2026-04-01',
    leaveDate: '2026-04-10',
    bonus: 0,
    labor: 0,
    health: 0,
    retirement: 0,
    other: 0,
    active: false
  };
  seedData(app, { employees: [emp] });

  const snapshot = app.buildPayrollSnapshot(emp, 2026, 4);
  assert.equal(snapshot.summary.isPartialBase, true);
  assert.equal(snapshot.summary.partialWorkDays, 10);
  assert.equal(snapshot.summary.baseAmount, 10000);
  assert.equal(snapshot.summary.mealAllowance, 800);
  assert.equal(snapshot.summary.netPay, 10800);
});

test('monthly adjustment meal allowance is added to net pay', () => {
  // 員工無伙食津貼，月結手動設定 1800 → netPay = 30000 + 1800 = 31800
  const app = loadApp();
  const emp = {
    id: 'emp-meal-adj',
    name: '月結伙食員工',
    type: 'monthly',
    salary: 30000,
    bonus: 0,
    labor: 0,
    health: 0,
    retirement: 0,
    other: 0,
    active: true
  };
  seedData(app, {
    employees: [emp],
    monthlyPayrollAdjustments: [{
      id: 'adj-meal',
      empId: emp.id,
      month: '2026-04',
      mealAllowance: 1800
    }]
  });

  const snapshot = app.buildPayrollSnapshot(emp, 2026, 4);
  assert.equal(snapshot.summary.mealAllowance, 1800);
  assert.equal(snapshot.summary.netPay, 31800);
});

// ─── C 群：端對端薪資單驗證 ──────────────────────────────────────────────────

test('end-to-end partial-month payroll: prorated base + prorated meal - insurance - sick leave = netPay', () => {
  // 完整計算鏈驗證（未足月 23 天）：
  //   proratedBase   = Math.round(30000/30×23)    = 23000
  //   proratedMeal   = Math.round(1800/30×23)     = 1380
  //   sickLeaveDeduct = Math.round(125×8×0.5)     = 500  ← 費率用全薪 30000/30/8=125
  //   grossBeforeDeduction = 23000 + 1380 - 500   = 23880
  //   deductions     = labor(584) + health(372)   = 956
  //   netPay         = 23880 - 956                = 22924
  const app = loadApp();
  const emp = {
    id: 'emp-e2e-partial',
    name: '端對端未足月員工',
    type: 'monthly',
    salary: 30000,
    mealAllowance: 1800,
    start: '2026-01-01',
    leaveDate: '2026-04-23',
    bonus: 0,
    labor: 584,
    health: 372,
    retirement: 0,
    other: 0,
    active: false
  };
  seedData(app, {
    employees: [emp],
    leaveRecs: [{
      id: 'leave-e2e',
      empId: emp.id,
      date: '2026-04-15',
      type: 'sick',
      days: 0,
      hours: 8,
      note: ''
    }]
  });

  const snapshot = app.buildPayrollSnapshot(emp, 2026, 4);
  assert.equal(snapshot.summary.isPartialBase, true);
  assert.equal(snapshot.summary.partialWorkDays, 23);
  assert.equal(snapshot.summary.baseAmount, 23000);
  assert.equal(snapshot.summary.mealAllowance, 1380);
  assert.equal(snapshot.summary.leaveDeduct, 500);
  assert.equal(snapshot.summary.grossBeforeDeduction, 23880);
  assert.equal(snapshot.summary.deductions, 956);
  assert.equal(snapshot.summary.netPay, 22924);
});

// ─── D 群：公司規則自訂 ────────────────────────────────────────────────────────

test('legacy backups are normalized with Taiwan default company rules', () => {
  const app = loadApp();
  seedData(app, {});

  const data = app.getData();
  assert.equal(data.companyRules.presetId, 'tw-2026');
  assert.equal(data.companyRules.workSchedule.standardStart, '08:00');
  assert.equal(data.companyRules.workSchedule.standardEnd, '17:00');
  assert.equal(data.companyRules.overtime.weekdayStart, '18:00');
});

test('custom company rules use configured workday and weekday overtime start', () => {
  const app = loadApp();
  const emp = {
    id: 'emp-custom-rules',
    name: '自訂規則員工',
    type: 'monthly',
    salary: 30000,
    bonus: 0,
    labor: 0,
    health: 0,
    retirement: 0,
    other: 0,
    active: true
  };
  seedData(app, {
    employees: [emp],
    companyRules: {
      presetId: 'custom',
      workSchedule: {
        standardStart: '09:00',
        standardEnd: '18:00',
        unpaidBreakEnabled: true,
        lunchStart: '12:30',
        lunchEnd: '13:30'
      },
      overtime: {
        weekdayStart: '19:00',
        restDayStart: '09:00',
        restDayEnd: '18:00',
        restDayOvertimeStart: '19:00',
        firstTwoHoursMultiplier: 1.5,
        afterTwoHoursMultiplier: 2
      }
    }
  });

  const calc = app.calcRecord({
    id: 'att-custom-rules',
    empId: emp.id,
    date: '2026-04-20',
    checkIn: '09:00',
    checkOut: '20:00',
    dayType: 'normal'
  }, emp);

  assert.equal(calc.tardinessMin, 0);
  assert.equal(calc.earlyLeaveMin, 0);
  assert.equal(calc.normalHours, 8);
  assert.equal(calc.otHours, 1);
  assert.equal(calc.otPay, 188);
});

test('custom leave deduction rates apply to day-based leave and custom standard day length', () => {
  const app = loadApp();
  const emp = {
    id: 'emp-custom-leave',
    name: '自訂假別員工',
    type: 'monthly',
    salary: 30000,
    bonus: 0,
    labor: 0,
    health: 0,
    retirement: 0,
    other: 0,
    active: true
  };
  seedData(app, {
    employees: [emp],
    leaveRecs: [{
      id: 'leave-custom-other',
      empId: emp.id,
      date: '2026-04-21',
      type: 'other',
      days: 1,
      hours: 0,
      note: ''
    }],
    companyRules: {
      presetId: 'custom',
      workSchedule: {
        standardStart: '09:00',
        standardEnd: '17:00',
        unpaidBreakEnabled: true,
        lunchStart: '12:00',
        lunchEnd: '12:30'
      },
      leaveDeductionMultipliers: {
        annual: 0,
        personal: 1,
        sick: 0.5,
        menstrual: 0.5,
        bereavement: 0,
        comp_use: 0,
        other: 0.75
      }
    }
  });

  const payroll = app.calcMonthlyPayroll(emp, 2026, 4);
  assert.equal(payroll.totalLeaveMinutes, 450);
  assert.equal(payroll.totalLeaveDeduct, 703);
});

test('custom holiday default mode uses compensatory leave when record mode is blank', () => {
  const app = loadApp();
  const emp = {
    id: 'emp-custom-holiday',
    name: '自訂假日員工',
    type: 'monthly',
    salary: 30000,
    bonus: 0,
    labor: 0,
    health: 0,
    retirement: 0,
    other: 0,
    active: true
  };
  seedData(app, {
    employees: [emp],
    companyRules: {
      presetId: 'custom',
      specialDays: {
        holidayDefaultMode: 'comp_leave'
      }
    }
  });

  const calc = app.calcRecord({
    id: 'att-custom-holiday',
    empId: emp.id,
    date: '2026-05-01',
    checkIn: '08:00',
    checkOut: '17:00',
    dayType: 'holiday',
    holidayMode: ''
  }, emp);

  assert.equal(calc.otPay, 0);
  assert.equal(calc.compLeave, 8);
});

test('attendance preview renders configured rest day rule text without throwing', () => {
  const app = loadApp();
  const emp = {
    id: 'emp-preview-rest-day',
    name: 'Preview Rest Day',
    type: 'monthly',
    salary: 30000,
    bonus: 0,
    labor: 0,
    health: 0,
    retirement: 0,
    other: 0,
    active: true
  };
  seedData(app, {
    employees: [emp],
    companyRules: {
      presetId: 'custom',
      overtime: {
        restDayStart: '09:00',
        restDayEnd: '18:00',
        restDayOvertimeStart: '19:00'
      }
    }
  });

  app.document.getElementById('attEmpId').value = emp.id;
  app.document.getElementById('attDate').value = '2026-04-25';
  app.document.getElementById('attIn').value = '09:00';
  app.document.getElementById('attOut').value = '20:00';
  app.document.getElementById('attDayType').value = 'saturday';
  app.document.getElementById('attHolidayMode').value = 'pay_day';

  assert.doesNotThrow(() => app.updateAttPreview());
  assert.match(app.document.getElementById('attPreview').innerHTML, /09:00~18:00/);
});
