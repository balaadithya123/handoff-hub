// Unicode + cross-script memory ranking. Run: node --test scripts/ai.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { tokenize, rankMemoriesLocal, detectConflicts } from '../src/ai.js';

test('tokenizes Chinese/Japanese/Korean words and CJK bigrams', () => {
  const zh = tokenize('数据库迁移到 Supabase');
  assert.ok(zh.includes('supabase'));
  assert.ok(zh.some(t => t.includes('数据')));
  assert.ok(tokenize('データベース移行').length > 0);
  assert.ok(tokenize('데이터베이스 이전').length > 0);
});

test('partial Chinese query matches a longer memory word', () => {
  const memories = [
    { memory: '数据库迁移完成', at: '2026-01-01' },
    { memory: 'design the landing page', at: '2026-01-02' }
  ];
  const ranked = rankMemoriesLocal(memories, '数据库', 2);
  assert.equal(ranked[0].memory, '数据库迁移完成');
});

test('Arabic and Devanagari are segmented, not stripped', () => {
  assert.ok(tokenize('قاعدة البيانات').length >= 2);
  assert.ok(tokenize('डेटाबेस माइग्रेशन').length >= 2);
  assert.ok(tokenize('база данных').length >= 2);
});

test('English stopwords are still ignored', () => {
  const tokens = tokenize('the database and the server');
  assert.ok(!tokens.includes('the'));
  assert.ok(!tokens.includes('and'));
  assert.ok(tokens.includes('database'));
});

test('detects a Chinese contradiction without English cues', () => {
  const hits = detectConflicts('不要使用 Supabase 作为认证', ['使用 Supabase 作为认证']);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].severity, 'likely');
});
