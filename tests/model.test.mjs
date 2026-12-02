import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTrail,
  hostLabel,
  hueFor,
  isRootFolderId,
  isSafeBookmarkUrl,
  letterFor,
  lockLabel,
  rootEntries,
  rootKind,
  rootsOf,
  visibleChildren
} from '../extension/bookmark-model.js';

const folder = (id, title, parentId, extra = {}) => ({id, title, parentId, ...extra});
const link = (id, title, url, parentId) => ({id, title, url, parentId});

test('rootKind recognises permanent roots and extra browser roots', () => {
  assert.equal(rootKind({id: '1', folderType: 'bookmarks-bar'}), 'bar');
  assert.equal(rootKind({id: '2'}), 'other');
  assert.equal(rootKind({id: '9', folderType: undefined}), 'extra:9');
  assert.equal(rootKind(null), '');
});

test('rootsOf keeps only visible folders and drops unmodifiable roots', () => {
  const tree = [{
    id: '0',
    children: [
      folder('1', '收藏夹栏', '0', {children: []}),
      {id: '2', title: '其他收藏夹', parentId: '0', unmodifiable: true, children: []},
      {id: '3', title: '受管理', parentId: '0', folderType: 'managed', children: []},
      link('4', '一个网址', 'https://example.com', '0')
    ]
  }];
  assert.deepEqual(rootsOf(tree).map(node => node.id), ['1']);
});

test('rootEntries flattens root children in browser order', () => {
  const roots = [
    {id: '1', children: [folder('a', '开发', '1'), link('b', 'GitHub', 'https://github.com', '1')]},
    {id: '2', children: [folder('c', '阅读', '2')]}
  ];
  assert.deepEqual(rootEntries(roots).map(node => node.id), ['a', 'b', 'c']);
});

test('rootEntries skips protected entries', () => {
  const roots = [{id: '1', children: [{id: 'x', title: '受保护', unmodifiable: true}]}];
  assert.deepEqual(rootEntries(roots), []);
});

test('buildTrail walks to the folder root without including it', async () => {
  const nodes = {
    '10': folder('10', 'AI 工具', '1'),
    '11': folder('11', '开发工具', '1', {}),
    '1': folder('1', '收藏夹栏', '0')
  };
  nodes['10'].parentId = '11';
  const getNode = async id => nodes[id];
  const trail = await buildTrail('10', getNode);
  assert.deepEqual(trail.map(node => node.title), ['开发工具', 'AI 工具']);
});

test('buildTrail returns empty trail for root and stops at depth one', async () => {
  const nodes = {
    '20': folder('20', '书签', '1'),
    '1': folder('1', '收藏夹栏', '0')
  };
  assert.deepEqual(await buildTrail('', async id => nodes[id]), []);
  assert.deepEqual((await buildTrail('20', async id => nodes[id])).map(node => node.id), ['20']);
});

test('lockLabel reflects the three lock states', () => {
  assert.equal(lockLabel(null, ''), '锁定当前层级');
  assert.equal(lockLabel('', ''), '已锁定');
  assert.equal(lockLabel('', '12'), '更新锁定');
  assert.equal(lockLabel('12', '12'), '已锁定');
});

test('isSafeBookmarkUrl blocks script urls and allows normal pages', () => {
  assert.equal(isSafeBookmarkUrl('https://example.com'), true);
  assert.equal(isSafeBookmarkUrl('file:///C:/demo.html'), true);
  assert.equal(isSafeBookmarkUrl('javascript:alert(1)'), false);
  assert.equal(isSafeBookmarkUrl('data:text/html,hello'), false);
  assert.equal(isSafeBookmarkUrl('not a url'), false);
});

test('letterFor prefers a readable title and falls back to hostname', () => {
  assert.equal(letterFor('Codex', 'https://chatgpt.com'), 'C');
  assert.equal(letterFor('开发工具', 'https://example.com'), '开');
  assert.equal(letterFor('🚀 发射', 'https://example.com'), '🚀');
  assert.equal(letterFor('', 'https://www.github.com/a'), 'G');
  assert.equal(letterFor('', 'not a url'), '?');
});

test('hostLabel removes www and names local files', () => {
  assert.equal(hostLabel('https://www.github.com/a'), 'github.com');
  assert.equal(hostLabel('file:///C:/demo.html'), '本地文件');
  assert.equal(hostLabel('chrome://settings'), 'chrome://settings');
  assert.equal(hostLabel('oops'), '无法解析的地址');
});

test('hueFor is stable and inside the hue range', () => {
  const first = hueFor('https://example.com');
  assert.equal(first, hueFor('https://example.com'));
  assert.ok(first >= 0 && first < 360);
});

test('visibleChildren removes protected nodes and isRootFolderId matches roots', () => {
  assert.deepEqual(
    visibleChildren([{id: 'a'}, {id: 'b', unmodifiable: true}]).map(node => node.id),
    ['a']
  );
  assert.equal(isRootFolderId('2', [{id: '1'}, {id: '2'}]), true);
  assert.equal(isRootFolderId('3', [{id: '1'}]), false);
});
