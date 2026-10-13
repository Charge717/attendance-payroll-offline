const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const version = JSON.parse(read('package.json')).version;
assert.match(version, /^\d+\.\d+\.\d+$/);
const html = read('src/index.html');
assert.ok(html.includes(`<title>出勤薪資管理系統 v${version}</title>`), 'Browser title version mismatch');
assert.ok(html.includes(`貓落去 v${version}</strong>`), 'Navbar version mismatch');
assert.ok(read('README.md').includes(`version-v${version}-informational`), 'README badge version mismatch');
assert.ok(read('CHANGELOG.md').includes(`## v${version} - `), 'Changelog version missing');
console.log(`Release version audit passed: v${version} in package, title, navbar, README and changelog.`);
