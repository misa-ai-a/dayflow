// Render docs/TRACEABILITY.md from docs/traceability.json.
import { readFileSync, writeFileSync } from 'node:fs';

const data = JSON.parse(readFileSync(new URL('../docs/traceability.json', import.meta.url), 'utf8'));
const rows = data.rows;
const count = (status) => rows.filter((r) => r.status === status).length;
const lines = [];
lines.push('# DAYFLOW traceability matrix');
lines.push('');
lines.push('Requirement -> code -> acceptance test -> verified state. Generated from `docs/traceability.json` by `node tools/build-matrix.mjs`; edit the JSON, not this file.');
lines.push('');
lines.push('Rule version: `' + data.ruleVersion + '`. Rows: ' + rows.length + ' - verified ' + count('verified') + ', partial ' + count('partial') + ', unverified ' + count('unverified') + ', blocked ' + count('blocked') + '.');
lines.push('');
lines.push('| ID | Requirement | Code | Test | State |');
lines.push('| --- | --- | --- | --- | --- |');
for (const row of rows) {
  const code = row.code.map((c) => '`' + c + '`').join('<br>');
  const tests = row.tests.length ? row.tests.map((t) => '`' + t + '`').join('<br>') : '-';
  const note = row.note ? '<br><em>' + row.note + '</em>' : '';
  lines.push('| ' + row.id + ' | ' + row.requirement + note + ' | ' + code + ' | ' + tests + ' | ' + row.status + ' |');
}
lines.push('');
lines.push('## What each state means');
lines.push('');
lines.push('- **verified**: a test in this repository exercises it and passed in the run recorded in `docs/TEST-REPORT.md`.');
lines.push('- **partial**: the behaviour exists but part of it (a browser or device step) is only covered by the manual checklist in `docs/QA.md`.');
lines.push('- **unverified**: written but never executed here. Android is the only such row.');
lines.push('- **blocked**: needs something this environment does not have (signing, a device, a store account).');
writeFileSync(new URL('../docs/TRACEABILITY.md', import.meta.url), lines.join('\n') + '\n');
console.log('wrote docs/TRACEABILITY.md with ' + rows.length + ' rows');
