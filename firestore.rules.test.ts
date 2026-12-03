import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PDF_TOOLS } from './src/data/toolsCatalog';

/**
 * Validates that production firestore.rules encodes every security invariant
 * and covers every collection defined in firebase-blueprint.json.
 */
describe('Firestore Security Rules & Blueprint Invariants', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
  const rulesText = fs.readFileSync(rulesPath, 'utf8');
  const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8')) as {
    entities: Record<
      string,
      {
        properties: Record<string, { maxLength?: number; pattern?: string }>;
        required?: string[];
      }
    >;
    firestore: Record<string, unknown>;
  };

  it('starts with global default-deny catch-all rule', () => {
    assert.match(rulesText, /rules_version = '2';/);
    assert.match(rulesText, /match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/);
  });

  it('enforces verified email, owner isolation, and no PII listing on /users/{userId}', () => {
    assert.match(rulesText, /request\.auth\.token\.email_verified == true/);
    assert.match(rulesText, /allow get: if isOwner\(userId\) && isValidId\(userId\);/);
    assert.match(rulesText, /allow list: if false;/);
    assert.match(rulesText, /incoming\(\)\.uid == existing\(\)\.uid/);
    assert.match(rulesText, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);
    assert.match(rulesText, /incoming\(\)\.lastLoginAt == request\.time/);
  });

  it('rejects shadow privilege fields by locking allowed keys in create and update', () => {
    assert.match(
      rulesText,
      /data\.keys\(\)\.hasOnly\(\['uid', 'email', 'displayName', 'photoURL', 'createdAt', 'lastLoginAt'\]\)/
    );
    assert.match(
      rulesText,
      /affectedKeys\(\)\.hasOnly\(\['email', 'displayName', 'photoURL', 'lastLoginAt'\]\)/
    );
  });

  it('restricts analytics reads and queries strictly to verified authorized admin emails', () => {
    assert.match(rulesText, /function isAuthorizedAdmin\(\)/);
    assert.match(rulesText, /sanwalmalik2006@gmail\.com/);
    assert.match(rulesText, /match \/analytics_summary\/\{summaryId\}[\s\S]*allow get: if isAuthorizedAdmin\(\)/);
    assert.match(rulesText, /match \/analytics_daily\/\{dateKey\}[\s\S]*allow get: if isAuthorizedAdmin\(\)[\s\S]*allow list: if isAuthorizedAdmin\(\)/);
    assert.match(rulesText, /match \/analytics_daily_tools\/\{dailyToolId\}[\s\S]*allow get: if isAuthorizedAdmin\(\)[\s\S]*allow list: if isAuthorizedAdmin\(\)/);
  });

  it('enforces bounded +1 increments and existsAfter atomicity for totalUsers and uniqueUsers', () => {
    assert.match(rulesText, /next\.totalUsers <= prev\.totalUsers \+ 1/);
    assert.match(rulesText, /existsAfter\(\/databases\/\$\(database\)\/documents\/users\/\$\(request\.auth\.uid\)\)/);
    assert.match(rulesText, /next\.uniqueUsers <= prev\.uniqueUsers \+ 1/);
    assert.match(rulesText, /existsAfter\(\/databases\/\$\(database\)\/documents\/daily_user_presence\/\$\(dateKey \+ '_' \+ request\.auth\.uid\)\)/);
  });

  it('covers every collection defined in firebase-blueprint.json', () => {
    const paths = Object.keys(blueprint.firestore);
    for (const expected of [
      '/users/{userId}',
      '/analytics_summary/{summaryId}',
      '/analytics_daily/{dateKey}',
      '/analytics_daily_tools/{dailyToolId}',
      '/daily_user_presence/{presenceId}',
      '/test/connection',
    ]) {
      assert.ok(paths.includes(expected), `Blueprint missing ${expected}`);
    }
    assert.match(rulesText, /match \/users\/\{userId\}/);
    assert.match(rulesText, /match \/analytics_summary\/\{summaryId\}/);
    assert.match(rulesText, /match \/analytics_daily\/\{dateKey\}/);
    assert.match(rulesText, /match \/analytics_daily_tools\/\{dailyToolId\}/);
    assert.match(rulesText, /match \/daily_user_presence\/\{presenceId\}/);
    assert.match(rulesText, /match \/test\/connection/);
  });

  it('allows every registered ToolId in PDF_TOOLS inside isValidToolId', () => {
    assert.equal(PDF_TOOLS.length, 40);
    for (const tool of PDF_TOOLS) {
      assert.ok(
        rulesText.includes(`'${tool.id}'`),
        `firestore.rules isValidToolId is missing '${tool.id}'`
      );
    }
  });
});
