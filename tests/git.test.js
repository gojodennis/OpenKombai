const test = require('node:test');
const assert = require('node:assert/strict');
const { parseWorktreeList } = require('../build/main/git.js');

test('parseWorktreeList parses porcelain output with branch, head and bare', () => {
  const out = [
    'worktree C:/proj',
    'HEAD 1111111111111111111111111111111111111111',
    'branch refs/heads/main',
    '',
    'worktree C:/proj--wt-feature',
    'HEAD 2222222222222222222222222222222222222222',
    'branch refs/heads/feature/nav',
    '',
    'worktree C:/proj-bare',
    'bare',
    '',
  ].join('\n');
  const trees = parseWorktreeList(out);
  assert.equal(trees.length, 3);
  assert.deepEqual(trees[0], { path: 'C:/proj', head: '1111111111111111111111111111111111111111', branch: 'main' });
  assert.equal(trees[1].branch, 'feature/nav');
  assert.equal(trees[1].path, 'C:/proj--wt-feature');
  assert.equal(trees[2].bare, true);
  assert.equal(trees[2].branch, undefined);
});

test('parseWorktreeList handles detached head and trailing data without blank line', () => {
  const out = ['worktree C:/x', 'HEAD abcdef', 'detached', ''].join('\n');
  const trees = parseWorktreeList(out);
  assert.equal(trees.length, 1);
  assert.equal(trees[0].path, 'C:/x');
  assert.equal(trees[0].head, 'abcdef');
  assert.equal(trees[0].branch, undefined);
});
