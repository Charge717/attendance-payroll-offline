const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
const browser = process.env.CHROMIUM_BIN || [
  path.join(process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', 'Microsoft/Edge/Application/msedge.exe'),
  path.join(process.env.ProgramFiles || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'),
  '/usr/bin/chromium', '/usr/bin/google-chrome'
].find(file => fs.existsSync(file));
assert.ok(browser, 'Set CHROMIUM_BIN to a local Chromium, Chrome or Edge executable.');

// Run the uncompiled app as file:// with a disposable browser profile and fictional records only.
async function exercise() {
  const el = id => document.getElementById(id);
  const expect = (condition, label) => { if (!condition) throw new Error(label); };
  const wait = async (condition, label) => {
    for (let i = 0; i < 35 && !condition(); i++) await new Promise(resolve => setTimeout(resolve, 30));
    expect(condition(), label);
  };
  const messages = [];
  window.alert = message => messages.push(message);
  window.confirm = message => !message.startsWith('是否先下載');
  const oldKey = 'attendance_mgmt_v2';
  const newKey = 'attendance_mgmt_v4';
  await wait(() => el('backupInterval').value === '7' && el('backupReminder').hidden, 'weekly default but no reminder for blank workspace');
  const raw = JSON.stringify({
    employees: [{ id: 'fictional', name: '範例員工', type: 'monthly', salary: 40000, insuranceMode: 'table' }],
    attendance: [], insuranceRates: [{ id: 'fixture', effectiveDate: '2026-01-01', minSalary: 0, maxSalary: '', labor: 750, health: 466, retirement: 1800 }]
  });
  localStorage.setItem(oldKey, raw);
  expect(localStorage.getItem(newKey) === null && getData().employees.length === 0, 'workspaces must be isolated');
  const input = el('migrationFile');
  const transfer = new DataTransfer();
  transfer.items.add(new File([raw], 'fixture.json', { type: 'application/json' }));
  input.files = transfer.files;
  input.dispatchEvent(new Event('change'));
  for (let i = 0; i < 40 && !messages.length; i++) await new Promise(resolve => setTimeout(resolve, 40));
  expect(messages.some(message => message.includes('移轉完成')), 'FileReader migration must succeed: ' + messages.join(' | '));
  const decBefore = JSON.stringify(buildPayrollSnapshots(2026, 12));
  expect(buildPayrollSnapshots(2026, 12)[0].summary.labor === 750, 'preserve v2.3 payroll');

  for (const kind of ['labor', 'retirement']) {
    el('insVersionKind').value = kind;
    loadBuiltinInsuranceDraft();
    expect(el('insVersionPreview').textContent.includes('尚未排定'), 'show built-in preview');
    el('insVersionVerified').checked = true;
    activateInsuranceDraft();
    expect(el('insVersionPreview').textContent === '已排定。', 'activate verified version');
  }
  el('insProfileEmployee').value = 'fictional';
  el('insProfileMonth').value = '2027-01';
  el('insProfileFullTime').checked = true;
  el('insProfileLabor').value = '30900';
  el('insProfileRetirement').value = '31800';
  el('insProfileHealth').value = '30900';
  saveInsuranceProfileForm();
  el('payMonth').value = '2027-01';
  calculatePayroll();
  expect(el('payrollResult').textContent.includes('待核對') && el('payrollResult').textContent.includes('804'), 'verified amount and pending health visible');
  saveSelectedSettlement();
  expect(messages.at(-1).includes('不可鎖定'), 'unknown health must prevent locking');

  el('reportMonth').value = '2027-01';
  renderReports();
  el('payAdjHealthOverride_fictional').value = '0';
  saveVisibleMonthlyAdjustments();
  saveSelectedSettlement();
  const jan = buildPayrollSnapshots(2027, 1)[0];
  expect(jan.summary.netPay === 39196 && jan.summary.retirement === 1908, 'net excludes employer contribution; honor zero override');
  await wait(() => !el('backupReminder').hidden && el('backupReminderText').textContent.includes('2027-01 月結已鎖定'), 'month lock offers a backup');
  el('backupInterval').value = '15';
  saveBackupSettings();
  let download;
  const originalUrl = URL.createObjectURL;
  const originalClick = HTMLAnchorElement.prototype.click;
  try {
    URL.createObjectURL = blob => { download = blob; return originalUrl.call(URL, blob); };
    // --dump-dom uses virtual time; actual browser disk downloads are exercised separately.
    HTMLAnchorElement.prototype.click = function () {};
    el('backupReminder').querySelector('button').click();
    await wait(() => !el('backupBannerConfirm').hidden, 'download is awaiting manual confirmation');
    const backup = JSON.parse(await download.text());
    expect(backup.workspaceVersion === 4 && backup.payrollSettlements.some(row => row.month === '2027-01'), 'backup contains the locked month');
    expect(getBackupPreferences().confirmed === null && getBackupPreferences().interval === 15, 'download must not confirm saved automatically');
    el('backupBannerConfirm').click();
    await wait(() => el('backupReminder').hidden && el('backupStatus').textContent.includes('上次確認存好'), 'confirmed backup hides reminder');
  } finally { URL.createObjectURL = originalUrl; HTMLAnchorElement.prototype.click = originalClick; }
  const report = buildReportWorkbookData(2027, 1);
  const bytes = buildXlsxBytes(report.sheetNames, report.sheets);
  expect(bytes[0] === 80 && bytes[1] === 75 && report.sheets['薪資總表'][0].勞保 === 804, 'UTF-8 Excel workbook generated');

  el('insVersionKind').value = 'health';
  el('insVersionMonth').value = '2027-02';
  el('insVersionName').value = '虛構測試表';
  el('insVersionSource').value = '虛構來源，只用於測試';
  el('insVersionExpected').value = '30900';
  el('insVersionPaste').value = '月投保金額\t本人全月自付額\n30900\t479';
  expect(previewInsuranceDraft()?.rows[0][1] === 479, 'TSV paste preview');
  el('insVersionVerified').checked = true;
  activateInsuranceDraft();
  expect(buildPayrollSnapshots(2027, 2)[0].summary.health === 479, 'later version applies only from effective month');
  expect(JSON.stringify(buildPayrollSnapshots(2027, 1)[0]) === JSON.stringify(jan), 'locked January unchanged');
  expect(JSON.stringify(buildPayrollSnapshots(2026, 12)) === decBefore, 'unlocked December unchanged');
  expect(localStorage.getItem(oldKey) === raw, 'legacy storage unchanged byte-for-byte');
  localStorage.setItem(newKey, '{corrupt-fixture');
  getData();
  expect(!el('workspaceSafety').hidden && el('workspaceUI').hidden && !el('workspaceRescue').hidden, 'damaged storage enters read-only recovery');
  let blocked = false;
  try { applyImportedData({ employees: [], attendance: [] }); } catch { blocked = true; }
  expect(blocked && localStorage.getItem(newKey) === '{corrupt-fixture', 'a corrupted workspace cannot be overwritten');
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'payroll-offline-smoke-'));
try {
  const html = fs.readFileSync(path.join(root, 'src', 'index.html'), 'utf8');
  const script = `<script>document.addEventListener('DOMContentLoaded', () => {
    const result = document.createElement('pre'); result.id = 'offline-smoke-result'; document.body.append(result);
    (${exercise.toString()})().then(() => { result.textContent = 'OFFLINE-SMOKE-PASSED'; }, error => {
      result.textContent = 'OFFLINE-SMOKE-FAILED: ' + error.stack;
    });
  });</script>`;
  const file = path.join(dir, 'index.html');
  const bodyEnd = html.lastIndexOf('</body>');
  assert.ok(bodyEnd > 0, 'App must have a closing body tag.');
  fs.writeFileSync(file, html.slice(0, bodyEnd) + script + html.slice(bodyEnd));
  const output = spawnSync(browser, ['--headless=new', '--no-first-run', '--disable-gpu', '--disable-background-networking',
    '--host-resolver-rules=MAP * ~NOTFOUND', `--user-data-dir=${path.join(dir, 'browser')}`,
    '--virtual-time-budget=5000', '--dump-dom', pathToFileURL(file).href], { encoding: 'utf8', timeout: 45000, maxBuffer: 16 * 1024 * 1024 });
  assert.ifError(output.error);
  assert.equal(output.status, 0, output.stderr);
  const result = /<pre id="offline-smoke-result">([^<]*)<\/pre>/.exec(output.stdout)?.[1];
  assert.equal(result, 'OFFLINE-SMOKE-PASSED', `Browser marker: ${result || '(missing)'}; serialized DOM: ${output.stdout.length} bytes`);
  console.log('Offline migration, backup export and confirmation, corruption guard, TSV activation and XLSX generation passed.');
} finally {
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
}
