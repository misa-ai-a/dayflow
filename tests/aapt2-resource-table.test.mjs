import assert from 'node:assert/strict';
import test from 'node:test';
import {
  launcherResourceCoverage,
  parseAapt2ResourceDump,
  resolveResourceId,
} from '../tools/aapt2-resource-table.mjs';

const dump = `Binary APK
Package name=com.planora.app id=7f
  type mipmap id=08 entryCount=2
    resource 0x7f080000 com.planora.app:mipmap/ic_launcher
      (mdpi) (file) res/0Z.png
      (hdpi) (file) res/2K.png
      (xhdpi) (file) res/4z.png
      (xxhdpi) (file) res/5P.png
      (xxxhdpi) (file) res/8K.png
      (anydpi-v26) (file) res/ab.xml
    resource 0x7f080001 com.planora.app:mipmap/ic_launcher_round
      (mdpi) (file) res/cd.png
      (hdpi) (file) res/ef.png
      (xhdpi) (file) res/gh.png
      (xxhdpi) (file) res/ij.png
      (xxxhdpi) (file) res/kl.png
      (anydpi-v26) (file) res/mn.xml
  type drawable id=06 entryCount=4
    resource 0x7f060000 drawable/ic_launcher_background
      () (file) res/op.xml
    resource 0x7f060001 drawable/ic_launcher_foreground
      () (file) res/qr.xml
    resource 0x7f060002 drawable/ic_launcher_monochrome
      () (file) res/st.xml
    resource 0x7f060003 drawable/ic_stat_planora
      () (file) res/uv.xml
`;

test('aapt2 resource parser keeps obfuscated paths, IDs, and all config variants', () => {
  const entries = parseAapt2ResourceDump(dump);
  assert.equal(entries.length, 6);
  const launcher = entries.find((entry) => entry.name === 'mipmap/ic_launcher');
  assert.equal(launcher.id, 0x7f080000);
  assert.deepEqual([...launcher.configs].sort(), ['anydpi-v26', 'hdpi', 'mdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']);
  assert.match(launcher.values.get('mdpi'), /res\/0Z\.png/);
  assert.match(launcher.values.get('anydpi-v26'), /res\/ab\.xml/);
  assert.equal(resolveResourceId(entries, 0x7f080001), 'mipmap/ic_launcher_round');
  assert.equal(resolveResourceId(entries, '0x7f060003'), 'drawable/ic_stat_planora');
});

test('launcher table coverage requires five legacy densities and adaptive variants', () => {
  const checks = launcherResourceCoverage(parseAapt2ResourceDump(dump));
  const icon = checks.find((check) => check.name === 'mipmap/ic_launcher');
  const round = checks.find((check) => check.name === 'mipmap/ic_launcher_round');
  assert.equal(icon.exists, true);
  assert.deepEqual(icon.missingDensities, []);
  assert.equal(icon.hasAdaptive, true);
  assert.equal(round.exists, true);
  assert.deepEqual(round.missingDensities, []);
  assert.equal(round.hasAdaptive, true);
  for (const name of [
    'drawable/ic_launcher_foreground',
    'drawable/ic_launcher_background',
    'drawable/ic_launcher_monochrome',
    'drawable/ic_stat_planora',
  ]) {
    assert.equal(checks.find((check) => check.name === name)?.exists, true, name);
  }
});
