const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
const docs = path.join(root, 'docs');
const screenshots = path.join(docs, 'screenshots', 'v2.4-migration');
const guide = 'v2.4-migration-guide.zh-TW';
const browser = process.env.CHROMIUM_BIN || [
  path.join(process.env.ProgramFiles || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'),
  path.join(process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', 'Microsoft/Edge/Application/msedge.exe'),
  '/usr/bin/chromium', '/usr/bin/google-chrome'
].find(file => fs.existsSync(file));
assert.ok(browser, 'Set CHROMIUM_BIN to a local Chromium executable; Node 22+ is required.');
assert.equal(typeof WebSocket, 'function', 'The guide generator uses the Node 22+ built-in WebSocket.');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, description) {
  for (let i = 0; i < 100; i++) {
    const value = await check();
    if (value) return value;
    await sleep(100);
  }
  throw new Error(`Timed out: ${description}`);
}

async function render() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'payroll-manual-'));
  const profile = path.join(temp, 'profile');
  const v23 = path.join(temp, 'v23.html');
  const v24 = path.join(temp, 'v24.html');
  fs.writeFileSync(v23, execFileSync('git', ['show', 'v2.3.0:src/index.html'], { cwd: root, maxBuffer: 12e6 }));
  fs.writeFileSync(v24, execFileSync('git', ['show', 'v2.4.0:src/index.html'], { cwd: root, maxBuffer: 12e6 }));
  fs.mkdirSync(screenshots, { recursive: true });
  // No real browser profile, credentials, or payroll file is opened.
  const child = spawn(browser, ['--headless=new', '--no-first-run', '--disable-background-networking',
    '--host-resolver-rules=MAP * ~NOTFOUND', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'],
  { stdio: 'ignore', windowsHide: true });
  let socket;
  try {
    const portFile = path.join(profile, 'DevToolsActivePort');
    const port = await until(() => fs.existsSync(portFile) && Number(fs.readFileSync(portFile, 'utf8').split('\n')[0]), 'local Chromium debugging port');
    const url = `http://127.0.0.1:${port}/json/list`;
    const tabs = await (await fetch(url)).json();
    socket = new WebSocket(tabs.find(tab => tab.type === 'page').webSocketDebuggerUrl);
    await until(() => socket.readyState === WebSocket.OPEN, 'debug connection');
    const requests = new Map();
    let seq = 0;
    socket.addEventListener('message', event => {
      const response = JSON.parse(event.data);
      if (!response.id || !requests.has(response.id)) return;
      const { resolve, reject } = requests.get(response.id);
      requests.delete(response.id);
      if (response.error) reject(new Error(response.error.message));
      else resolve(response.result);
    });
    const cdp = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++seq;
      requests.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async (fn, ...args) => {
      const result = await cdp('Runtime.evaluate', { expression: `(${fn})(${args.map(arg => JSON.stringify(arg)).join(',')})`,
        returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception.description);
      return result.result.value;
    };
    const open = async file => {
      const href = pathToFileURL(file).href;
      await cdp('Page.navigate', { url: href });
      await until(() => evaluate(url => location.href === url && document.readyState === 'complete', href), href);
      await evaluate(() => document.fonts.ready.then(() => true));
    };
    const shot = async (name, first, last, markers = []) => {
      const clip = await evaluate((from, to, labels) => {
        for (const node of document.querySelectorAll('.guide-marker')) node.remove();
        scrollTo(0, 0);
        const box = selector => {
          const el = document.querySelector(selector);
          if (!el || !el.getClientRects().length) throw new Error(`Not visible: ${selector}`);
          return el.getBoundingClientRect();
        };
        for (const [selector, label] of labels) {
          const r = box(selector);
          const node = document.createElement('div');
          node.className = 'guide-marker';
          node.style = `position:absolute;z-index:1200;pointer-events:none;left:${r.left - 3}px;top:${r.top - 3}px;width:${r.width + 6}px;height:${r.height + 6}px;border:2.5px solid #00747a;border-radius:7px;`;
          const badge = document.createElement('b');
          badge.style = 'position:absolute;left:-11px;top:-11px;width:25px;height:25px;display:grid;place-items:center;border:2px solid white;border-radius:50%;background:#075d65;color:white;font:700 15px sans-serif;box-shadow:0 1px 5px #33415570;';
          badge.textContent = label;
          node.appendChild(badge);
          document.body.appendChild(node);
        }
        const top = Math.floor(box(from).top - 14);
        const bottom = Math.ceil(box(to).bottom + 10);
        const container = from === '.page' || from.startsWith('.page:nth') ? box(from) : box('#mainTabs');
        const x = Math.max(0, Math.floor(container.left - 16));
        return { x, y: Math.max(0, top), width: Math.ceil(container.right - x + 15), height: bottom - Math.max(0, top), scale: 1 };
      }, first, last, markers);
      assert.ok(clip.width > 300 && clip.height > 45 && clip.height < 1400, `${name}: crop is not printable: ${JSON.stringify(clip)}`);
      const result = await cdp('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
      fs.writeFileSync(name, Buffer.from(result.data, 'base64'));
    };

    await cdp('Page.enable');
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1150, height: 960, deviceScaleFactor: 1.35, mobile: false });
    await open(v23);
    const legacyFixture = await evaluate(() => {
      const data = createEmptyData();
      data.employees = [{ id: 'manual-example', name: '範例員工', type: 'monthly', salary: 34000, insuranceMode: 'table', start: '2026-10-01' }];
      data.insuranceRates = [{ id: 'manual-only', effectiveDate: '2026-01-01', minSalary: 0, maxSalary: '', labor: 850, health: 527, retirement: 2040 }];
      for (const day of [1, 2, 3]) data.attendance.push({ id: `att-${day}`, empId: 'manual-example', date: `2026-12-0${day}`, checkIn: '08:00', checkOut: '17:00', dayType: 'normal' });
      saveData(data);
      savePayrollSettlement(2026, 12, '手冊虛構示例');
      document.querySelector('[data-tab="backup"]').click();
      return JSON.stringify(getData());
    });
    await shot(path.join(screenshots, '01-old-export.png'), '#mainTabs', '#tab-backup .row',
      [['[data-tab="backup"]', '1'], ['button[onclick="exportData()"]', '2']]);

    await open(v24);
    await evaluate(async json => {
      document.querySelector('[data-tab="backup"]').click();
      window.confirm = () => false;
      window.alert = () => {};
      const file = new File([json], '舊版備份-虛構示例.json', { type: 'application/json' });
      const transfer = new DataTransfer();
      transfer.items.add(file);
      const input = document.getElementById('migrationFile');
      input.files = transfer.files;
      input.dispatchEvent(new Event('change'));
      for (let i = 0; i < 30; i++) {
        if (document.getElementById('importPreview').textContent.includes('修訂版')) return;
        await new Promise(resolve => setTimeout(resolve, 45));
      }
      throw new Error('The real migration preview did not appear.');
    }, legacyFixture);
    await shot(path.join(screenshots, '02-new-migration.png'), '#mainTabs', '#tab-backup .row',
      [['[data-tab="backup"]', '1'], ['button[onclick*="migrationFile"]', '2'], ['#importPreview', '3']]);
    await evaluate(json => {
      applyLegacyMigration(JSON.parse(json));
      refreshAfterImport();
      document.querySelector('[data-tab="payroll"]').click();
      document.getElementById('payMonth').value = '2026-12';
      calculatePayroll();
    }, legacyFixture);
    await shot(path.join(screenshots, '03-check-settlement.png'), '#mainTabs', '#payrollResult > .row',
      [['#payMonth', '1'], ['#settlementStatus', '2']]);
    await evaluate(() => {
      document.querySelector('[data-tab="employees"]').click();
      document.getElementById('insuranceVersionPanel').open = true;
      document.getElementById('insVersionKind').value = 'labor';
      loadBuiltinInsuranceDraft();
      const preview = document.getElementById('insVersionPreview');
      preview.style.maxHeight = '90px';
      preview.style.overflowY = 'scroll';
      document.getElementById('insVersionVerified').checked = true;
    });
    await shot(path.join(screenshots, '04-rule-preview.png'), '#insuranceVersionPanel > summary', 'button[onclick="activateInsuranceDraft()"]',
      [['#insVersionKind', '1'], ['button[onclick="loadBuiltinInsuranceDraft()"]', '2'], ['button[onclick="activateInsuranceDraft()"]', '3']]);
    await shot(path.join(screenshots, '05-paste-template.png'), 'label:has(#insVersionExpected)', '#insVersionPreview',
      [['button[onclick="downloadInsuranceTemplate()"]', '1'], ['#insVersionPaste', '2'], ['button[onclick="previewInsuranceDraft()"]', '3']]);
    await evaluate(() => {
      document.getElementById('insProfileEmployee').value = 'manual-example';
      document.getElementById('insProfileMonth').value = '2027-01';
      document.getElementById('insProfileLabor').value = '30900';
      document.getElementById('insProfileRetirement').value = '31800';
      document.getElementById('insProfileFullTime').checked = true;
    });
    await shot(path.join(screenshots, '06-employee-tier.png'), '#insuranceVersionPanel h6', 'button[onclick="saveInsuranceProfileForm()"]');
    await open(path.join(docs, `${guide}.html`));
    assert.equal(await evaluate(() => [...document.images].filter(img => img.complete && img.naturalWidth > 0).length), 6);
    await cdp('Emulation.setEmulatedMedia', { media: 'print' });
    const pdf = await cdp('Page.printToPDF', { printBackground: true, preferCSSPageSize: true, displayHeaderFooter: false });
    fs.writeFileSync(path.join(docs, `${guide}.pdf`), Buffer.from(pdf.data, 'base64'));
    if (process.env.GUIDE_PREVIEW_DIR) {
      const directory = path.resolve(process.env.GUIDE_PREVIEW_DIR);
      fs.mkdirSync(directory, { recursive: true });
      await cdp('Emulation.setEmulatedMedia', { media: 'screen' });
      for (let i = 1; i <= 5; i++) {
        const selector = `.page:nth-of-type(${i})`;
        await shot(path.join(directory, `page-${i}.png`), selector, selector);
      }
    }
    console.log(`Created ${path.join(docs, `${guide}.pdf`)} with six real UI screenshots.`);
  } finally {
    socket?.close();
    if (child.exitCode == null) {
      child.kill();
      await Promise.race([new Promise(resolve => child.once('exit', resolve)), sleep(1000)]);
    }
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
  }
}

render().catch(error => { console.error(error); process.exitCode = 1; });
