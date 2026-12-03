import test from 'node:test';
import assert from 'node:assert/strict';
import { PDF_TOOLS, HEADER_CATEGORY_GROUPS } from '../data/toolsCatalog';
import { DEFAULT_SETTINGS } from './settingsStorage';
import {
  getLocalizedGroupMeta,
  getLocalizedToolTitle,
  getUiStrings,
  URDU_TOOL_TITLES,
} from './uiTranslations';

test('DEFAULT_SETTINGS defaults uiLanguage to English (en)', () => {
  assert.equal(DEFAULT_SETTINGS.uiLanguage, 'en');
});

test('getUiStrings returns complete English and Urdu dictionaries', () => {
  const en = getUiStrings('en');
  const ur = getUiStrings('ur');

  assert.equal(en.settings.pageTitle, 'Settings');
  assert.equal(ur.settings.pageTitle, 'ترتیبات');
  assert.ok(ur.settings.urduHint.includes('font-urdu'));
  assert.ok(/[\u0600-\u06FF]/.test(ur.dashboard.heroTitle));
  assert.ok(/[\u0600-\u06FF]/.test(ur.nav.allTools));
});

test('Every catalog tool and header category group has an Urdu translation', () => {
  assert.equal(Object.keys(URDU_TOOL_TITLES).length, PDF_TOOLS.length);

  for (const tool of PDF_TOOLS) {
    const urTitle = getLocalizedToolTitle(tool.id, tool.title, 'ur');
    assert.ok(urTitle.length > 0, `Missing Urdu title for ${tool.id}`);
    assert.equal(getLocalizedToolTitle(tool.id, tool.title, 'en'), tool.title);
  }

  for (const group of HEADER_CATEGORY_GROUPS) {
    const urGroup = getLocalizedGroupMeta(group, 'ur');
    assert.ok(urGroup.label.length > 0);
    assert.ok(/[\u0600-\u06FF]/.test(urGroup.label), `Group ${group.id} should have Urdu label`);
  }
});
