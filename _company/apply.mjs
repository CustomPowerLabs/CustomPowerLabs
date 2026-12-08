// Writes the company's statutory details into the site from company.json, so they are
// kept in one place.
//
//   node _company/apply.mjs           update the files
//   node _company/apply.mjs --check   list what is out of date and change nothing (exit 1 if anything is)
//
// To move the registered office, or add the VAT or ICO number, edit company.json (null
// means "leave it out") and run this. No version stamp needs bumping. It rewrites:
//   - every page's footer, between the <!-- company:copyright --> and <!-- company:legal --> markers
//   - the "Who we are" paragraph of privacy.html, between <!-- company:privacy --> markers
//   - the site's Organization structured data (JSON-LD) in every page
//   - the "- Company:" line of llms.txt
//   - the forms server's copy, ../CustomPowerLabs-api/src/company.json, when that folder exists.
//     The emails only change once that repo's tests pass and it is deployed.
// A page made by copying another keeps the markers. If a page with the site footer has lost
// them, this stops and says so.
//
// The folder name starts with "_" so GitHub Pages (Jekyll) does not serve it. The repository
// itself is public, so nothing goes in company.json that should not be public.

import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const check = process.argv.includes('--check');
const fail = (message) => { console.error(`apply: ${message}`); process.exit(2); };

const companyFile = join(here, 'company.json');
const companyJson = readFileSync(companyFile, 'utf8');
const c = JSON.parse(companyJson);
for (const key of ['brand', 'name', 'registeredIn', 'companyNumber', 'incorporated', 'email']) {
  if (!c[key]) fail(`company.json has no ${key}`);
}

const SITE = 'https://custompowerlabs.com';
const ORG_ID = `${SITE}/#organization`;

const esc = (value) => String(value).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
const longDate = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

// The disclosure line. The forms server builds the same line for its emails (src/company.js there).
const legalLine = [
  c.name,
  `Registered in ${c.registeredIn}`,
  `Company number ${c.companyNumber}`,
  c.registeredOffice && `Registered office: ${c.registeredOffice}`,
  c.vatNumber && `VAT number ${c.vatNumber}`,
].filter(Boolean).join(' · ');

// The copyright year shown before script.js puts in the current one.
const year = c.incorporated.slice(0, 4);

const regions = {
  copyright: () => `<span>© <span data-year>${year}</span> ${esc(c.name)}. All rights reserved.</span>`,
  legal: () => `<p class="footer-legal">${esc(legalLine)}</p>`,
  privacy: () => [
    `<p>${esc(c.brand)} is the trading name of ${esc(c.name)}, a prototype engineering consultancy based in Hampshire, England.`,
    `The company is registered in ${esc(c.registeredIn)} with company number ${esc(c.companyNumber)}${c.registeredOffice ? `, and its registered office is ${esc(c.registeredOffice)}` : ''}.`,
    `${esc(c.name)} is the data controller for the personal information described on this page${c.icoNumber ? ` and is registered with the Information Commissioner's Office under number ${esc(c.icoNumber)}` : ''}.`,
    `For anything to do with your data, email <a href="mailto:${esc(c.email)}">${esc(c.email)}</a>.</p>`,
  ].join(' '),
};

const llmsLine = `- Company: ${c.brand} is the trading name of ${c.name}, registered in ${c.registeredIn} with company number ${c.companyNumber}, incorporated ${longDate(c.incorporated)}`
  + `${c.registeredOffice ? `. Registered office: ${c.registeredOffice}` : ''}${c.vatNumber ? `. VAT number ${c.vatNumber}` : ''}.`;

// Rebuilds obj with key placed straight after `after`; a null value removes the key.
const placeAfter = (obj, after, key, value) => {
  const entries = Object.entries(obj).filter(([k]) => k !== key);
  if (value != null) {
    const at = entries.findIndex(([k]) => k === after);
    entries.splice(at < 0 ? entries.length : at + 1, 0, [key, value]);
  }
  for (const k of Object.keys(obj)) delete obj[k];
  Object.assign(obj, Object.fromEntries(entries));
};

const updateOrganizations = (node) => {
  if (Array.isArray(node)) { node.forEach(updateOrganizations); return; }
  if (!node || typeof node !== 'object') return;
  for (const value of Object.values(node)) updateOrganizations(value);
  if (node['@type'] !== 'Organization') return;
  if (node['@id'] === ORG_ID) {
    placeAfter(node, 'alternateName', 'legalName', c.name);
    placeAfter(node, 'legalName', 'foundingDate', c.incorporated);
    placeAfter(node, 'foundingDate', 'identifier', {
      '@type': 'PropertyValue', propertyID: 'Companies House company number', value: c.companyNumber,
    });
    placeAfter(node, 'identifier', 'vatID', c.vatNumber || null);
  } else if (String(node.url || '').startsWith(SITE)) {
    placeAfter(node, 'name', 'legalName', c.name); // a page's publisher, named in place
  }
};

const applyToPage = (html, file) => {
  const found = new Set();
  let out = html.replace(/(<!-- company:([a-z-]+) -->)[\s\S]*?(<!-- \/company:\2 -->)/g, (whole, open, name, close) => {
    if (!regions[name]) fail(`${file}: unknown marker company:${name}`);
    found.add(name);
    return open + regions[name]() + close;
  });
  if (out.includes('class="site-footer"')) {
    for (const name of ['copyright', 'legal']) {
      if (!found.has(name)) fail(`${file}: the footer has no <!-- company:${name} --> marker (copy the footer from index.html)`);
    }
  }
  out = out.replace(/(<script type="application\/ld\+json">\r?\n)([\s\S]*?)(\r?\n[ \t]*<\/script>)/g, (whole, open, body, close) => {
    const data = JSON.parse(body);
    const before = JSON.stringify(data);
    updateOrganizations(data);
    if (JSON.stringify(data) === before) return whole; // leave hand formatting alone
    const indent = body.match(/^[ \t]*/)[0];
    const eol = html.includes('\r\n') ? '\r\n' : '\n';
    return open + JSON.stringify(data, null, 2).split('\n').map((line) => indent + line).join(eol) + close;
  });
  return out;
};

const pages = [];
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name.startsWith('_') || entry.name === 'node_modules') continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path);
    else if (entry.name.endsWith('.html')) pages.push(path);
  }
};
walk(root);

// Everything is worked out (and any problem reported) before a single file is written.
const writes = [];
const update = (path, next) => {
  const now = existsSync(path) ? readFileSync(path, 'utf8') : null;
  if (now !== next) writes.push([path, next]);
};

for (const path of pages) update(path, applyToPage(readFileSync(path, 'utf8'), relative(root, path)));

const llmsPath = join(root, 'llms.txt');
const llms = readFileSync(llmsPath, 'utf8');
if (!/^- Company: .*$/m.test(llms)) fail('llms.txt has no "- Company:" line to update');
update(llmsPath, llms.replace(/^- Company: .*$/m, llmsLine));

const apiSrc = resolve(root, '..', 'CustomPowerLabs-api', 'src');
if (existsSync(apiSrc)) update(join(apiSrc, 'company.json'), companyJson);
else console.log('apply: ../CustomPowerLabs-api not found, so the forms server copy was not checked');

const changed = writes.map(([path]) => relative(root, path).replaceAll('\\', '/'));
if (!check) for (const [path, next] of writes) writeFileSync(path, next);

if (!changed.length) console.log('apply: everything is up to date');
else console.log(`apply: ${check ? 'out of date' : 'updated'}:\n  ${changed.join('\n  ')}`);
if (changed.some((f) => f.includes('CustomPowerLabs-api')) && !check) {
  console.log('apply: the forms server copy changed: run its tests and deploy it for the emails to change');
}
process.exit(check && changed.length ? 1 : 0);
