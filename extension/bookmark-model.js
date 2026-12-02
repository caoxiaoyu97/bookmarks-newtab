export const ROOT_ID = '';
export const ROOT_TITLE = '全部收藏夹';

const FOLDER_TYPES = new Map([
  ['bookmarks-bar', 'bar'],
  ['other', 'other'],
  ['mobile', 'mobile']
]);

const PERMANENT_IDS = {1: 'bar', 2: 'other', 3: 'mobile'};
const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'ftp:', 'file:']);

export function rootKind(node) {
  if (!node) return '';
  if (FOLDER_TYPES.has(node.folderType)) return FOLDER_TYPES.get(node.folderType);
  return PERMANENT_IDS[node.id] ?? 'extra:' + node.id;
}

export function isFolder(node) {
  return Boolean(node) && node.url === undefined;
}

export function isVisible(node) {
  return Boolean(node) && node.unmodifiable !== true && node.folderType !== 'managed';
}

export function rootsOf(tree) {
  const root = Array.isArray(tree) ? tree[0] : tree;
  return (root?.children ?? []).filter(isVisible).filter(isFolder);
}

export function rootEntries(roots) {
  const entries = [];
  for (const root of roots) {
    for (const child of root.children ?? []) {
      if (isVisible(child)) entries.push(child);
    }
  }
  return entries;
}

export function visibleChildren(nodes) {
  return (nodes ?? []).filter(isVisible);
}

export function isRootFolderId(folderId, roots) {
  return roots.some(root => root.id === folderId);
}

// The trail never includes physical roots such as "Bookmarks bar": the
// virtual root already shows their children, and the UI hides that level.
export async function buildTrail(folderId, getNode) {
  const trail = [];
  if (!folderId) return trail;
  let node = await getNode(folderId);
  while (node && isFolder(node)) {
    if (!node.parentId || node.parentId === '0') break;
    trail.unshift(node);
    node = await getNode(node.parentId);
  }
  return trail;
}

export function lockLabel(lockedId, currentId) {
  if (lockedId === null || lockedId === undefined) return '锁定当前层级';
  return lockedId === currentId ? '已锁定' : '更新锁定';
}

export function isSafeBookmarkUrl(url) {
  try {
    return SAFE_PROTOCOLS.has(new URL(url).protocol);
  } catch {
    return false;
  }
}

export function isRemoteUrl(url) {
  try {
    const protocol = new URL(url).protocol;
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

export function letterFor(title, url) {
  const source = (title ?? '').trim();
  if (source) {
    const first = Array.from(source)[0];
    if (/[\p{L}\p{N}]/u.test(first)) return first.toUpperCase();
    if (/\p{Extended_Pictographic}/u.test(first)) return first;
  }
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    return host ? Array.from(host)[0].toUpperCase() : '?';
  } catch {
    return '?';
  }
}

export function hueFor(seed) {
  let hash = 0;
  for (const char of String(seed ?? '')) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  return hash % 360;
}

export function hostLabel(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'file:') return '本地文件';
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return parsed.protocol + '//' + (parsed.hostname || '');
    }
    return parsed.hostname.replace(/^www\./, '') || parsed.protocol.replace(':', '');
  } catch {
    return '无法解析的地址';
  }
}
