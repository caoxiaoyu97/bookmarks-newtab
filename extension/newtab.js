import {
  ROOT_ID,
  ROOT_TITLE,
  buildTrail,
  hostLabel,
  hueFor,
  isFolder,
  isRemoteUrl,
  isRootFolderId,
  isSafeBookmarkUrl,
  letterFor,
  lockLabel,
  rootEntries,
  rootsOf,
  visibleChildren
} from './bookmark-model.js';

const grid = document.getElementById('grid');
const empty = document.getElementById('empty');
const emptyTitle = document.getElementById('emptyTitle');
const emptyHint = document.getElementById('emptyHint');
const crumbs = document.getElementById('crumbs');
const lockBtn = document.getElementById('lockBtn');
const lockText = document.getElementById('lockText');
const themeBtn = document.getElementById('themeBtn');
const toastEl = document.getElementById('toast');
const immersiveZone = document.getElementById('immersiveZone');
const gestureHint = document.getElementById('gestureHint');
const groupsSection = document.getElementById('groups');
const groupRow = document.getElementById('groupRow');
const wallpaperEl = document.getElementById('wallpaper');
const wallpaperVideo = document.getElementById('wallpaperVideo');
const wallpaperBtn = document.getElementById('wallpaperBtn');
const favoriteBtn = document.getElementById('favoriteBtn');
const favoritesModal = document.getElementById('favoritesModal');
const favoritesGrid = document.getElementById('favoritesGrid');
const favoritesCount = document.getElementById('favoritesCount');
const favoritesEmpty = document.getElementById('favoritesEmpty');
const favoriteTagRow = document.getElementById('favoriteTagRow');
const favoriteTagField = document.getElementById('favoriteTagField');
const favoriteTagSelect = document.getElementById('favoriteTagSelect');
const manageFavoritesBtn = document.getElementById('manageFavoritesBtn');
const favoritesClose = document.getElementById('favoritesClose');
const wallpaperPrev = document.getElementById('wallpaperPrev');
const wallpaperNext = document.getElementById('wallpaperNext');
const opacityBtn = document.getElementById('opacityBtn');
const opacityPanel = document.getElementById('opacityPanel');
const opacityRange = document.getElementById('opacityRange');
const opacityValue = document.getElementById('opacityValue');
const sourceRow = document.getElementById('sourceRow');

const THEME_ORDER = ['system', 'light', 'dark'];
const THEME_NAMES = {system: '跟随系统', light: '浅色', dark: '深色'};
const DEFAULT_ICON_SEEDS = [
  'https://favicon-newtab-unused.invalid/',
  'http://favicon-newtab-unused.invalid/'
];
const GESTURE_THRESHOLD = 42;
const BING_WALLPAPER_BASE = 'https://cn.bing.com/HPImageArchive.aspx?format=js&n=8&mkt=zh-CN';
const BING_ORIGINS = ['https://cn.bing.com/*', 'https://www.bing.com/*'];
const ARCHIVE_BASE = 'https://bing.npanuhin.me/CN-zh';
const ARCHIVE_MAX_MONTHS = 120;
const WALLHAVEN_SEARCH =
  'https://wallhaven.cc/api/v1/search?sorting=random&purity=100&categories=111&ratios=16x9&atleast=2560x1440';
const QIANQIAN_LIST = 'https://qianqian.163.com/recommend/default/hot';
const WALLPAPER_SOURCES = ['bing', 'wallhaven', 'qianqian', 'favorites'];
const UNTAGGED_TAG = '__untagged__';
const MONTH_CACHE_MS = 6 * 60 * 60 * 1000;
const GROUP_COLORS = {
  grey: '#9aa4b2',
  blue: '#4a7aff',
  red: '#e05252',
  yellow: '#e0b23c',
  green: '#3fa66a',
  pink: '#e06a9a',
  purple: '#8a6ae0',
  cyan: '#3fb3c6',
  orange: '#e08a3c'
};
const FOLDER_SVG =
  '<svg class="folder-glyph" viewBox="0 0 24 24" aria-hidden="true">' +
  '<path d="M2.8 7.5A2.7 2.7 0 0 1 5.5 4.8h3.3c.7 0 1.4.3 1.9.8l1.4 1.4h6.4a2.7 2.7 0 0 1 2.7 2.7v6.2a2.7 2.7 0 0 1-2.7 2.7H5.5a2.7 2.7 0 0 1-2.7-2.7V7.5Z" fill="currentColor" opacity=".9"/>' +
  '<path d="M2.8 10.1h18.4" stroke="rgba(255,255,255,.4)" stroke-width="1.1"/>' +
  '</svg>';

const state = {
  roots: [],
  trail: [],
  currentId: ROOT_ID,
  lockedId: null,
  theme: 'system',
  groups: [],
  wallpaper: 'none',
  source: 'bing',
  wallpaperKind: 'image',
  cursorSeq: 0,
  favoriteTag: '',
  favoriteFilter: '',
  wallpaperUrl: '',
  wallpaperSourceUrl: '',
  surfaceOpacity: 0.82
};

let renderToken = 0;
let toastTimer = 0;
let refreshTimer = 0;

function call(fn, ...args) {
  return new Promise((resolve, reject) => {
    fn(...args, result => {
      const error = chrome.runtime.lastError;
      if (error) {
        reject(new Error(error.message));
        return;
      }
      resolve(result);
    });
  });
}

const api = {
  tree: () => call(chrome.bookmarks.getTree.bind(chrome.bookmarks)),
  get: id => call(chrome.bookmarks.get.bind(chrome.bookmarks), id),
  subtree: id => call(chrome.bookmarks.getSubTree.bind(chrome.bookmarks), id)
};

function storageGet(defaults) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.get(defaults, value => {
      const error = chrome.runtime.lastError;
      if (error) {
        reject(new Error(error.message));
        return;
      }
      resolve(value);
    });
  });
}

function storageSet(value) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.set(value, () => {
      const error = chrome.runtime.lastError;
      if (error) {
        reject(new Error(error.message));
        return;
      }
      resolve();
    });
  });
}

function toast(message) {
  window.clearTimeout(toastTimer);
  toastEl.textContent = message;
  toastEl.classList.add('show');
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), 1800);
}

function faviconUrl(url) {
  return chrome.runtime.getURL('/_favicon/') +
    '?pageUrl=' + encodeURIComponent(url) + '&size=64';
}

let signatureCanvas;
let signatureContext;

function imageSignature(img) {
  try {
    if (!img.naturalWidth) return null;
    if (!signatureCanvas) {
      signatureCanvas = document.createElement('canvas');
      signatureCanvas.width = 16;
      signatureCanvas.height = 16;
      signatureContext = signatureCanvas.getContext('2d', {willReadFrequently: true});
    }
    signatureContext.clearRect(0, 0, 16, 16);
    signatureContext.drawImage(img, 0, 0, 16, 16);
    const data = signatureContext.getImageData(0, 0, 16, 16).data;
    let hash = 0x811c9dc5;
    for (let index = 0; index < data.length; index += 1) {
      hash ^= data[index];
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16);
  } catch {
    return null;
  }
}

function loadFaviconImage(url) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = faviconUrl(url);
  });
}

let defaultIconSignatures;
function getDefaultIconSignatures() {
  if (!defaultIconSignatures) {
    defaultIconSignatures = Promise.all(DEFAULT_ICON_SEEDS.map(async seed => {
      const img = await loadFaviconImage(seed);
      return img ? imageSignature(img) : null;
    })).then(list => new Set(list.filter(Boolean)));
  }
  return defaultIconSignatures;
}

function letterIcon(node) {
  const span = document.createElement('span');
  span.className = 'letter';
  span.textContent = letterFor(node.title, node.url);
  span.style.setProperty('--hue', String(hueFor(node.url || node.title)));
  return span;
}

function createFolderCard(node) {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'card folder';
  card.dataset.id = node.id;
  card.title = node.title || '未命名文件夹';
  card.setAttribute('aria-label', '打开文件夹 ' + (node.title || '未命名'));
  card.addEventListener('click', () => navigate(node.id));

  const icon = document.createElement('span');
  icon.className = 'card-icon';
  icon.innerHTML = FOLDER_SVG;

  const title = document.createElement('span');
  title.className = 'card-title';
  title.textContent = node.title || '未命名文件夹';

  const count = visibleChildren(node.children).length;
  const meta = document.createElement('span');
  meta.className = 'card-meta';
  meta.textContent = count + ' 项';
  meta.title = String(count);

  card.append(icon, title, meta);
  return card;
}

function createLinkCard(node) {
  const safe = isSafeBookmarkUrl(node.url);
  const card = document.createElement(safe ? 'a' : 'div');
  card.className = 'card link' + (safe ? '' : ' blocked');
  card.dataset.id = node.id;
  if (safe) {
    card.href = node.url;
    card.title = node.url;
  } else {
    card.title = '浏览器不允许从新标签页打开这个地址';
  }
  card.setAttribute('aria-label', (node.title || hostLabel(node.url)) + (safe ? '' : '，不支持的链接'));

  const icon = document.createElement('span');
  icon.className = 'card-icon';
  if (isRemoteUrl(node.url)) {
    const img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.src = faviconUrl(node.url);
    img.addEventListener('load', async () => {
      const defaults = await getDefaultIconSignatures();
      if (!icon.isConnected || !defaults.size) return;
      const signature = imageSignature(img);
      if (signature && defaults.has(signature)) icon.replaceChildren(letterIcon(node));
    });
    img.addEventListener('error', () => {
      icon.replaceChildren(letterIcon(node));
    }, {once: true});
    icon.append(img);
  } else {
    icon.append(letterIcon(node));
  }

  const title = document.createElement('span');
  title.className = 'card-title';
  title.textContent = (node.title || '').trim() || hostLabel(node.url);

  const meta = document.createElement('span');
  meta.className = 'card-meta';
  meta.textContent = safe ? hostLabel(node.url) : '不支持的链接';

  card.append(icon, title, meta);
  return card;
}

function renderGrid(entries) {
  const fragment = document.createDocumentFragment();
  for (const node of entries) {
    fragment.append(isFolder(node) ? createFolderCard(node) : createLinkCard(node));
  }
  grid.replaceChildren(fragment);

  const isEmpty = entries.length === 0;
  grid.hidden = isEmpty;
  empty.hidden = !isEmpty;
  if (isEmpty) {
    emptyTitle.textContent = state.currentId ? '这个文件夹还是空的' : '收藏夹还是空的';
    emptyHint.textContent = state.currentId
      ? '在浏览器收藏夹里给这个文件夹添加网址后，这里会自动出现。'
      : '在浏览器收藏夹里添加网址后，这里会自动出现。';
  }
}

function normalizeGroups(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const groups = [];
  for (const entry of value) {
    if (!entry || typeof entry.title !== 'string') continue;
    const title = entry.title.trim();
    if (!title || seen.has(title)) continue;
    const tabs = (Array.isArray(entry.tabs) ? entry.tabs : [])
      .filter(tab => tab && typeof tab.url === 'string' && isSafeBookmarkUrl(tab.url))
      .map(tab => ({title: typeof tab.title === 'string' ? tab.title : '', url: tab.url}));
    if (!tabs.length) continue;
    seen.add(title);
    groups.push({
      title,
      color: typeof entry.color === 'string' ? entry.color : 'blue',
      tabs
    });
    if (groups.length >= 30) break;
  }
  return groups;
}

function renderGroups() {
  groupsSection.hidden = state.groups.length === 0;
  const fragment = document.createDocumentFragment();
  for (const group of state.groups) {
    const tile = document.createElement('div');
    tile.className = 'group-tile';
    tile.dataset.title = group.title;
    tile.style.setProperty('--group-color', GROUP_COLORS[group.color] || GROUP_COLORS.blue);

    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'group-open';
    open.title = '打开标签组 ' + group.title;
    open.setAttribute('aria-label', '打开标签组 ' + group.title);

    const dot = document.createElement('span');
    dot.className = 'group-dot';
    const name = document.createElement('span');
    name.className = 'group-name';
    name.textContent = group.title;
    const count = document.createElement('span');
    count.className = 'group-count';
    count.textContent = String(group.tabs.length);
    open.append(dot, name, count);
    open.addEventListener('click', () => openGroup(group));

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'group-remove';
    remove.textContent = '×';
    remove.title = '移除 ' + group.title;
    remove.setAttribute('aria-label', '移除标签组 ' + group.title);
    remove.addEventListener('click', () => removeGroup(group.title));

    tile.append(open, remove);
    fragment.append(tile);
  }
  groupRow.replaceChildren(fragment);
}

async function openGroup(group) {
  try {
    const openGroups = await call(chrome.tabGroups.query.bind(chrome.tabGroups), {title: group.title});
    for (const current of openGroups) {
      const tabs = await call(chrome.tabs.query.bind(chrome.tabs), {groupId: current.id});
      if (tabs.length) {
        await call(chrome.tabs.update.bind(chrome.tabs), tabs[0].id, {active: true});
        toast('已切换到 ' + group.title);
        return;
      }
    }

    const urls = group.tabs.map(item => item.url).filter(isSafeBookmarkUrl);
    if (!urls.length) {
      toast('这个标签组没有可打开的网址');
      return;
    }

    const stored = await storageGet({groupTabs: {}});
    const tabMap = stored.groupTabs && typeof stored.groupTabs === 'object'
      ? {...stored.groupTabs}
      : {};
    const previous = Array.isArray(tabMap[group.title]) ? tabMap[group.title] : [];
    const live = [];
    for (const tabId of previous) {
      try {
        await call(chrome.tabs.get.bind(chrome.tabs), tabId);
        live.push(tabId);
      } catch {
        // The tab was closed; drop its stale id.
      }
    }
    if (live.length) {
      tabMap[group.title] = live;
      await storageSet({groupTabs: tabMap});
      await call(chrome.tabs.update.bind(chrome.tabs), live[0], {active: true});
      toast('已切换到 ' + group.title);
      return;
    }

    const tabIds = [];
    for (const url of urls) {
      try {
        const tab = await call(chrome.tabs.create.bind(chrome.tabs), {url, active: false});
        tabIds.push(tab.id);
      } catch {
        // Skip a single bad URL and keep opening the rest.
      }
    }
    if (!tabIds.length) {
      toast('这个标签组没有可打开的网址');
      return;
    }
    tabMap[group.title] = tabIds;
    await storageSet({groupTabs: tabMap});
    await call(chrome.tabs.update.bind(chrome.tabs), tabIds[0], {active: true});
    toast('已打开 ' + group.title + '（' + tabIds.length + ' 个标签）');
  } catch (error) {
    toast('打开标签组失败：' + error.message);
  }
}

async function removeGroup(title) {
  try {
    const openGroups = await call(chrome.tabGroups.query.bind(chrome.tabGroups), {title});
    if (openGroups.length) {
      toast('请先关闭这个标签组再移除');
      return;
    }
  } catch {
    // If the group cannot be checked, allow removing the local tile.
  }
  state.groups = state.groups.filter(group => group.title !== title);
  renderGroups();
  try {
    await storageSet({savedGroups: state.groups});
  } catch {
    toast('移除标签组失败');
  }
}

function crumbSeparator() {
  const span = document.createElement('span');
  span.className = 'sep';
  span.textContent = '›';
  span.setAttribute('aria-hidden', 'true');
  return span;
}

function renderCrumbs() {
  const atRoot = state.trail.length === 0;
  const children = [];
  const root = document.createElement(atRoot ? 'span' : 'button');

  if (atRoot) {
    root.className = 'current crumb-root';
    root.setAttribute('aria-current', 'page');
    root.textContent = ROOT_TITLE;
  } else {
    root.className = 'crumb-root';
    root.type = 'button';
    root.textContent = ROOT_TITLE;
    root.addEventListener('click', () => navigate(ROOT_ID));
  }
  children.push(root);

  if (!atRoot) {
    const track = document.createElement('div');
    track.className = 'crumb-track';
    state.trail.forEach((node, index) => {
      track.append(crumbSeparator());
      const last = index === state.trail.length - 1;
      const label = node.title || '未命名文件夹';
      if (last) {
        const current = document.createElement('span');
        current.className = 'current';
        current.setAttribute('aria-current', 'page');
        current.textContent = label;
        current.title = label;
        track.append(current);
        return;
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.title = label;
      button.addEventListener('click', () => navigate(node.id));
      track.append(button);
    });
    children.push(track);
  }

  crumbs.replaceChildren(...children);
  const track = crumbs.querySelector('.crumb-track');
  if (track) track.scrollLeft = track.scrollWidth;

  const folderName = state.trail.at(-1)?.title || ROOT_TITLE;
  document.title = folderName + ' · 收藏夹桌面';
}

function updateLockButton() {
  const locked = state.lockedId !== null && state.lockedId !== undefined;
  lockBtn.dataset.locked = locked ? 'true' : 'false';
  lockBtn.setAttribute('aria-pressed', locked ? 'true' : 'false');
  lockText.textContent = lockLabel(state.lockedId, state.currentId);
  if (!locked) {
    lockBtn.title = '把当前文件夹设为新标签页起点';
  } else if (state.lockedId === state.currentId) {
    lockBtn.title = '新标签页会直接打开这个文件夹';
  } else {
    lockBtn.title = '把新标签页起点更新为当前文件夹';
  }
}

async function folderExists(id) {
  if (!id) return true;
  try {
    const nodes = await api.get(id);
    return Boolean(nodes[0] && nodes[0].url === undefined);
  } catch (error) {
    return false;
  }
}

async function ensureLockIsValid() {
  if (state.lockedId === null || state.lockedId === ROOT_ID) return;
  if (await folderExists(state.lockedId)) return;
  state.lockedId = null;
  await storageSet({lockedFolderId: null});
}

async function refresh() {
  const token = ++renderToken;
  const tree = await api.tree();
  if (token !== renderToken) return;

  state.roots = rootsOf(tree);
  await ensureLockIsValid();
  if (token !== renderToken) return;

  if (state.currentId && isRootFolderId(state.currentId, state.roots)) {
    state.currentId = ROOT_ID;
  }
  const exists = state.currentId ? await folderExists(state.currentId) : true;
  if (state.currentId && !exists) {
    state.currentId = ROOT_ID;
    state.trail = [];
  }

  let entries;
  if (state.currentId === ROOT_ID) {
    entries = rootEntries(state.roots);
  } else {
    const nodes = await api.subtree(state.currentId);
    if (!nodes[0] || nodes[0].url !== undefined) throw new Error('目标不是文件夹');
    entries = visibleChildren(nodes[0].children);
  }
  if (token !== renderToken) return;

  state.trail = await buildTrail(state.currentId, async id => {
    const nodes = await api.get(id);
    return nodes[0];
  });
  if (token !== renderToken) return;

  renderCrumbs();
  renderGrid(entries);
  updateLockButton();
}

async function safeRefresh() {
  try {
    await refresh();
  } catch (error) {
    console.error('[收藏夹桌面] 刷新失败', error);
    state.currentId = ROOT_ID;
    state.trail = [];
    await refresh().catch(() => showError(error));
  }
}

function showError(error) {
  grid.hidden = true;
  empty.hidden = false;
  emptyTitle.textContent = '读取收藏夹失败';
  emptyHint.textContent = error?.message || '请确认扩展拥有书签权限后重试。';
}

async function navigate(id) {
  if (id === state.currentId) return;
  state.currentId = id;
  await safeRefresh();
  window.scrollTo(0, 0);
}

function parentFolderId() {
  if (!state.trail.length) return null;
  return state.trail.length > 1 ? state.trail[state.trail.length - 2].id : ROOT_ID;
}

async function navigateUp() {
  const target = parentFolderId();
  if (target === null || target === state.currentId) return;
  const from = state.currentId;
  await navigate(target);
  const card = from ? grid.querySelector('[data-id="' + CSS.escape(from) + '"]') : null;
  card?.focus();
}

const gesture = {active: false, startX: 0, startY: 0, recognized: false, suppressMenu: false};

function resetGesture() {
  gesture.active = false;
  gesture.recognized = false;
  gestureHint.classList.remove('show');
}

function positionGestureHint(x, y) {
  const margin = 80;
  gestureHint.style.left = Math.min(Math.max(x, margin), window.innerWidth - margin) + 'px';
  gestureHint.style.top = Math.min(Math.max(y, 90), window.innerHeight - 60) + 'px';
}

document.addEventListener('pointerdown', event => {
  if (event.button !== 2 || !state.trail.length) return;
  gesture.active = true;
  gesture.startX = event.clientX;
  gesture.startY = event.clientY;
  gesture.recognized = false;
});

document.addEventListener('pointermove', event => {
  if (!gesture.active) return;
  if ((event.buttons & 2) !== 2) {
    resetGesture();
    return;
  }
  const dx = event.clientX - gesture.startX;
  const dy = event.clientY - gesture.startY;
  if (!gesture.recognized) {
    if (dx > -GESTURE_THRESHOLD || Math.abs(dy) > Math.abs(dx) * 1.6) return;
    gesture.recognized = true;
    gestureHint.classList.add('show');
  }
  positionGestureHint(event.clientX, event.clientY);
});

document.addEventListener('pointerup', event => {
  if (event.button !== 2) return;
  const recognized = gesture.active && gesture.recognized;
  resetGesture();
  if (!recognized) return;
  gesture.suppressMenu = true;
  window.setTimeout(() => {
    gesture.suppressMenu = false;
  }, 300);
  navigateUp();
});

document.addEventListener('pointercancel', resetGesture);
window.addEventListener('blur', resetGesture);

document.addEventListener('contextmenu', event => {
  if (!gesture.suppressMenu) return;
  event.preventDefault();
  gesture.suppressMenu = false;
});

function applyTheme() {
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const dark = state.theme === 'dark' || (state.theme === 'system' && prefersDark);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.themeMode = state.theme;
  themeBtn.title = '主题：' + THEME_NAMES[state.theme];
  themeBtn.setAttribute('aria-label', '切换主题，当前为' + THEME_NAMES[state.theme]);
}

async function setTheme(theme, {persist = true} = {}) {
  state.theme = THEME_ORDER.includes(theme) ? theme : 'system';
  applyTheme();
  if (persist) await storageSet({theme: state.theme});
}

function applyWallpaper() {
  const active = state.wallpaper === 'random' && Boolean(state.wallpaperUrl);
  const isVideo = active && state.wallpaperKind === 'video';
  document.documentElement.dataset.wallpaper = active ? 'true' : 'false';
  document.documentElement.dataset.wallpaperVideo = isVideo ? 'true' : 'false';
  if (active && !isVideo) {
    wallpaperEl.style.setProperty('--wallpaper-image', 'url("' + state.wallpaperUrl.replace(/"/g, '%22') + '")');
  } else {
    wallpaperEl.style.removeProperty('--wallpaper-image');
  }
  if (active) {
    document.documentElement.dataset.wallpaperSrc = state.wallpaperSourceUrl || state.wallpaperUrl;
  } else {
    delete document.documentElement.dataset.wallpaperSrc;
  }
  if (isVideo) {
    if (wallpaperVideo.getAttribute('src') !== state.wallpaperUrl) {
      wallpaperVideo.setAttribute('src', state.wallpaperUrl);
    }
    wallpaperVideo.play().catch(() => {});
  } else {
    wallpaperVideo.pause();
    wallpaperVideo.removeAttribute('src');
    wallpaperVideo.load();
  }
  wallpaperBtn.dataset.active = state.wallpaper === 'random' ? 'true' : 'false';
  wallpaperBtn.setAttribute('aria-pressed', state.wallpaper === 'random' ? 'true' : 'false');
  wallpaperBtn.title = state.wallpaper === 'random' ? '背景图：开' : '背景图：关';
}

function applySurfaceOpacity(value) {
  const opacity = Math.min(Math.max(Number(value) || 0.82, 0.3), 1);
  const percent = Math.round(opacity * 100);
  const topbar = Math.round(Math.min(Math.max(opacity * 0.52, 0.12), 0.6) * 100);
  state.surfaceOpacity = opacity;
  document.documentElement.style.setProperty('--surface-alpha', percent + '%');
  document.documentElement.style.setProperty('--topbar-alpha', topbar + '%');
  opacityRange.value = String(percent);
  opacityValue.textContent = percent + '%';
  return opacity;
}

function setOpacityPanel(open) {
  opacityPanel.hidden = !open;
  opacityBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function applySourceButtons() {
  for (const button of sourceRow.querySelectorAll('.source-btn')) {
    button.dataset.active = button.dataset.source === state.source ? 'true' : 'false';
  }
}

async function setWallpaperSource(source) {
  const next = WALLPAPER_SOURCES.includes(source) ? source : 'bing';
  if (next === state.source) return;
  state.source = next;
  applySourceButtons();
  refreshTagOptions().catch(() => {});
  try {
    await storageSet({wallpaperSource: next});
  } catch {
    toast('图源设置保存失败');
    return;
  }
  await withWallpaperLock(async () => {
    const queue = await readQueue();
    queue.source = next;
    await saveQueue(queue);
  });
  if (state.wallpaper === 'random') {
    state.deck = null;
    state.wallpaperUrl = '';
    applyWallpaper();
    loadWallpaper();
  }
}

let favoritePreviewUrls = [];

async function refreshTagOptions() {
  const cards = await loadFavoriteCards();
  const tags = [...new Set(cards.flatMap(card => card.tags))].sort((first, second) => first.localeCompare(second, 'zh'));
  favoriteTagSelect.replaceChildren();
  for (const tag of ['', UNTAGGED_TAG, ...tags]) {
    const option = document.createElement('option');
    option.value = tag;
    option.textContent = tag === '' ? '全部' : tag === UNTAGGED_TAG ? '无标签' : tag;
    favoriteTagSelect.append(option);
  }
  if (!['', UNTAGGED_TAG, ...tags].includes(state.favoriteTag)) state.favoriteTag = '';
  favoriteTagSelect.value = state.favoriteTag;
  favoriteTagField.hidden = state.source !== 'favorites' || cards.length === 0;
}

async function renderFavorites() {
  const cards = await loadFavoriteCards();
  const tags = [...new Set(cards.flatMap(card => card.tags))].sort((first, second) => first.localeCompare(second, 'zh'));
  if (state.favoriteFilter && state.favoriteFilter !== UNTAGGED_TAG && !tags.includes(state.favoriteFilter)) {
    state.favoriteFilter = '';
  }

  favoriteTagRow.replaceChildren();
  for (const tag of ['', UNTAGGED_TAG, ...tags]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'favorite-tag';
    button.textContent = tag === '' ? '全部' : tag === UNTAGGED_TAG ? '无标签' : tag;
    button.dataset.tag = tag;
    button.dataset.active = tag === state.favoriteFilter ? 'true' : 'false';
    favoriteTagRow.append(button);
  }
  favoriteTagRow.hidden = cards.length === 0;

  for (const url of favoritePreviewUrls) URL.revokeObjectURL(url);
  favoritePreviewUrls = [];

  let visible = cards;
  if (state.favoriteFilter === UNTAGGED_TAG) {
    visible = cards.filter(card => card.tags.length === 0);
  } else if (state.favoriteFilter) {
    visible = cards.filter(card => card.tags.includes(state.favoriteFilter));
  }

  favoritesGrid.replaceChildren();
  for (const card of visible) {
    const wrapper = document.createElement('div');
    wrapper.className = 'favorite-card';
    wrapper.dataset.url = card.url;
    wrapper.dataset.tags = card.tags.join(',');
    wrapper.dataset.kind = card.kind;

    const preview = URL.createObjectURL(card.blob);
    favoritePreviewUrls.push(preview);
    let media;
    if (card.kind === 'video') {
      media = document.createElement('video');
      media.muted = true;
      media.loop = true;
      media.playsInline = true;
      media.preload = 'metadata';
      media.className = 'favorite-card-video';
    } else {
      media = document.createElement('img');
      media.alt = '收藏的背景';
      media.loading = 'lazy';
    }
    media.src = preview;

    const chips = document.createElement('div');
    chips.className = 'favorite-card-tags';
    for (const tag of card.tags) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'favorite-chip';
      chip.dataset.tag = tag;
      chip.textContent = tag;
      chips.append(chip);
    }

    const suggest = document.createElement('div');
    suggest.className = 'favorite-card-suggest';
    for (const tag of tags) {
      if (card.tags.includes(tag)) continue;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'favorite-chip';
      chip.dataset.tag = tag;
      chip.textContent = '+' + tag;
      suggest.append(chip);
    }
    suggest.hidden = suggest.children.length === 0;

    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = '标签，逗号分隔';
    input.value = card.tags.join(', ');
    input.dataset.role = 'tags';

    const actions = document.createElement('div');
    actions.className = 'favorite-card-actions';
    const useButton = document.createElement('button');
    useButton.type = 'button';
    useButton.dataset.action = 'use';
    useButton.textContent = '设为背景';
    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.dataset.action = 'delete';
    deleteButton.textContent = '删除';
    actions.append(useButton, deleteButton);

    wrapper.append(media, chips, suggest, input, actions);
    favoritesGrid.append(wrapper);
  }

  favoritesCount.textContent = visible.length + ' 张';
  favoritesEmpty.hidden = visible.length > 0;
}

async function openFavorites() {
  setOpacityPanel(false);
  favoritesModal.hidden = false;
  await renderFavorites();
}

function closeFavorites() {
  favoritesModal.hidden = true;
  for (const url of favoritePreviewUrls) URL.revokeObjectURL(url);
  favoritePreviewUrls = [];
}

function setImmersive(active) {
  if (active) {
    document.documentElement.dataset.immersive = 'true';
  } else {
    delete document.documentElement.dataset.immersive;
  }
}

const immersiveHover = new Set();
let immersiveTimer;

function refreshImmersive() {
  window.clearTimeout(immersiveTimer);
  if (immersiveHover.size) {
    setImmersive(true);
    return;
  }
  immersiveTimer = window.setTimeout(() => {
    setImmersive(false);
  }, 150);
}

function bindImmersive(element, key) {
  element.addEventListener('mouseenter', () => {
    immersiveHover.add(key);
    refreshImmersive();
  });
  element.addEventListener('mouseleave', () => {
    immersiveHover.delete(key);
    refreshImmersive();
  });
}

function bindLowerHide(element, key) {
  const update = event => {
    const lower = event.clientY >= window.innerHeight * 0.68;
    element.dataset.lower = lower ? 'true' : 'false';
    if (lower) {
      immersiveHover.add(key);
    } else {
      immersiveHover.delete(key);
    }
    refreshImmersive();
  };
  element.addEventListener('mouseenter', update);
  element.addEventListener('pointermove', update);
  element.addEventListener('mouseleave', () => {
    delete element.dataset.lower;
    immersiveHover.delete(key);
    refreshImmersive();
  });
}

function exitImmersive() {
  immersiveHover.clear();
  window.clearTimeout(immersiveTimer);
  setImmersive(false);
}

async function hasBingPermission() {
  try {
    return await chrome.permissions.contains({origins: BING_ORIGINS});
  } catch {
    return false;
  }
}

async function hasWallhavenPermission() {
  try {
    return await chrome.permissions.contains({origins: ['https://wallhaven.cc/*']});
  } catch {
    return false;
  }
}

async function hasQianqianPermission() {
  try {
    return await chrome.permissions.contains({origins: ['https://qianqian.163.com/*']});
  } catch {
    return false;
  }
}

async function fetchBingWallpapers() {
  const results = await Promise.allSettled([0, 8].map(async offset => {
    const response = await fetch(BING_WALLPAPER_BASE + '&idx=' + offset, {
      cache: 'no-store',
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const data = await response.json();
    return (Array.isArray(data.images) ? data.images : [])
      .filter(image => typeof image?.url === 'string')
      .map(image => ({
        url: new URL(image.url, 'https://cn.bing.com').href,
        key: image.urlbase || image.url
      }));
  }));

  const seen = new Set();
  const urls = [];
  for (const result of results) {
    if (result.status !== 'fulfilled') continue;
    for (const item of result.value) {
      if (seen.has(item.key)) continue;
      seen.add(item.key);
      urls.push(item.url);
    }
  }
  return urls;
}

function normalizeWallpaperState(value) {
  if (!value || !Array.isArray(value.urls)) return null;
  const urls = value.urls.filter(url => typeof url === 'string');
  if (!urls.length) return null;
  const index = Number.isInteger(value.index)
    ? Math.min(Math.max(value.index, 0), urls.length - 1)
    : 0;
  const kinds = {};
  if (value.kinds && typeof value.kinds === 'object') {
    for (const [url, kind] of Object.entries(value.kinds)) {
      if (kind === 'video') kinds[url] = 'video';
    }
  }
  return {
    at: Number(value.at) || 0,
    source: WALLPAPER_SOURCES.includes(value.source) ? value.source : 'bing',
    month: typeof value.month === 'string' ? value.month : '',
    seed: typeof value.seed === 'string' ? value.seed : '',
    page: Number.isInteger(value.page) ? value.page : 0,
    kinds,
    urls,
    index,
    currentUrl: typeof value.currentUrl === 'string' ? value.currentUrl : ''
  };
}

function wallpaperKey(url) {
  try {
    const parsed = new URL(url);
    return parsed.searchParams.get('id') || parsed.origin + parsed.pathname;
  } catch {
    return url;
  }
}

function currentMonthKey() {
  const now = new Date();
  return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
}

function shiftMonth(month, delta) {
  if (!month) return '';
  const [year, monthNumber] = month.split('-').map(Number);
  const date = new Date(year, monthNumber - 1 + delta, 1);
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
}

function normalizeWallpaperMonths(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const months = {};
  for (const [key, entry] of Object.entries(value)) {
    if (!/^\d{4}-\d{2}$/.test(key) || !entry || !Array.isArray(entry.urls)) continue;
    months[key] = {
      at: Number(entry.at) || 0,
      urls: entry.urls.filter(url => typeof url === 'string')
    };
  }
  return months;
}

function archiveMonthUrl(month) {
  return ARCHIVE_BASE + '.' + month.replace('-', '.') + '.json';
}

async function refreshArchiveMonth(month, months) {
  const cached = months[month];
  try {
    const response = await fetch(archiveMonthUrl(month), {
      cache: 'no-store',
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) {
      if (cached?.urls) return cached.urls;
      if (response.status === 404) {
        months[month] = {at: Date.now(), urls: []};
        return [];
      }
      return null;
    }
    const data = await response.json();
    const urls = (Array.isArray(data) ? data : [])
      .filter(item => item && typeof item.url === 'string')
      .sort((first, second) => String(second.date || '').localeCompare(String(first.date || '')))
      .map(item => item.url);
    months[month] = {at: Date.now(), urls};
    return urls;
  } catch {
    return cached?.urls ?? null;
  }
}

async function loadArchiveMonth(month, months) {
  if (!month) return [];
  const cached = months[month];
  if (cached && Array.isArray(cached.urls)) {
    if (month === currentMonthKey() && Date.now() - cached.at >= MONTH_CACHE_MS) {
      refreshArchiveMonth(month, months)
        .then(() => persistWallpaperMonths(months))
        .catch(() => {});
    }
    return cached.urls;
  }
  return refreshArchiveMonth(month, months);
}

async function persistWallpaperMonths(months) {
  const keys = Object.keys(months).sort().reverse().slice(0, 18);
  const trimmed = {};
  for (const key of keys) trimmed[key] = months[key];
  try {
    await storageSet({wallpaperMonths: trimmed});
  } catch {
    // The current image can still be shown.
  }
}

async function findNewestUnseen(months, seen) {
  let month = currentMonthKey();
  let emptyStreak = 0;
  let hasData = false;
  for (let attempt = 0; attempt < ARCHIVE_MAX_MONTHS; attempt += 1) {
    const urls = await loadArchiveMonth(month, months);
    if (urls === null) return {found: null, hasData};
    if (urls.length) {
      hasData = true;
      emptyStreak = 0;
      const index = urls.findIndex(url => !seen.has(wallpaperKey(url)));
      if (index >= 0) return {found: {month, urls, index}, hasData};
    } else {
      emptyStreak += 1;
      if (emptyStreak >= 3) break;
    }
    month = shiftMonth(month, -1);
  }
  return {found: null, hasData};
}

function preloadWallpaper(deck, months) {
  warmWallpaperCache(deck, months)
    .then(() => persistWallpaperMonths(months))
    .catch(() => {});
}

function oldestCachedMonth(months, beforeMonth) {
  const keys = Object.keys(months)
    .filter(key => key < beforeMonth && months[key]?.urls?.length)
    .sort();
  return keys[0] || '';
}

const IMAGE_CACHE_DB = 'bookmarks-newtab-images';
const IMAGE_CACHE_STORE = 'wallpaper';
const FAVORITE_STORE = 'favorites';
const IMAGE_CACHE_AHEAD = 2;
const IMAGE_CACHE_LIMIT = 12;
let imageCachePromise = null;
const wallpaperObjectUrls = new Map();

function openImageCache() {
  if (!imageCachePromise) {
    imageCachePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(IMAGE_CACHE_DB, 2);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(IMAGE_CACHE_STORE)) {
          request.result.createObjectStore(IMAGE_CACHE_STORE);
        }
        if (!request.result.objectStoreNames.contains(FAVORITE_STORE)) {
          request.result.createObjectStore(FAVORITE_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  return imageCachePromise;
}

async function runStore(storeName, mode, pick) {
  const db = await openImageCache();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, mode);
    const request = pick(transaction.objectStore(storeName));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function runImageCache(mode, pick) {
  return runStore(IMAGE_CACHE_STORE, mode, pick);
}

function readFavorite(url) {
  return runStore(FAVORITE_STORE, 'readonly', store => store.get(url));
}

function writeFavorite(url, record) {
  return runStore(FAVORITE_STORE, 'readwrite', store => store.put(record, url));
}

function deleteFavorite(url) {
  return runStore(FAVORITE_STORE, 'readwrite', store => store.delete(url));
}

async function listFavoriteEntries() {
  try {
    const db = await openImageCache();
    return await new Promise(resolve => {
      const transaction = db.transaction(FAVORITE_STORE, 'readonly');
      const store = transaction.objectStore(FAVORITE_STORE);
      const keysRequest = store.getAllKeys();
      const valuesRequest = store.getAll();
      transaction.oncomplete = () => resolve(keysRequest.result
        .map((key, index) => ({key, at: Number(valuesRequest.result[index]?.at) || 0}))
        .sort((first, second) => second.at - first.at));
      transaction.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

function favoriteTags(record) {
  return Array.isArray(record?.tags) ? record.tags.filter(tag => typeof tag === 'string') : [];
}

function parseTags(value) {
  const tags = [];
  for (const part of String(value || '').split(/[,，、\s]+/)) {
    const tag = part.trim().slice(0, 12);
    if (tag && !tags.includes(tag)) tags.push(tag);
  }
  return tags.slice(0, 8);
}

async function writeFavoriteTags(url, tags) {
  const record = await readFavorite(url);
  if (!record?.blob) return;
  await writeFavorite(url, {
    blob: record.blob,
    at: Number(record.at) || 0,
    tags,
    kind: record.kind === 'video' ? 'video' : 'image'
  });
}

async function loadFavoriteCards() {
  const entries = await listFavoriteEntries();
  const cards = [];
  for (const entry of entries) {
    const record = await readFavorite(entry.key);
    if (!record?.blob) continue;
    cards.push({
      url: entry.key,
      at: entry.at,
      tags: favoriteTags(record),
      blob: record.blob,
      kind: record.kind === 'video' ? 'video' : 'image'
    });
  }
  return cards;
}

async function readCachedImage(url) {
  try {
    const record = await runImageCache('readonly', store => store.get(url));
    if (!record) return null;
    if (record instanceof Blob) return record;
    return record.blob instanceof Blob ? record.blob : null;
  } catch {
    return null;
  }
}

function writeCachedImage(url, blob) {
  return runImageCache('readwrite', store => store.put({blob, at: Date.now()}, url));
}

function deleteCachedImage(url) {
  return runImageCache('readwrite', store => store.delete(url));
}

async function listCachedEntries() {
  try {
    const db = await openImageCache();
    return await new Promise(resolve => {
      const transaction = db.transaction(IMAGE_CACHE_STORE, 'readonly');
      const store = transaction.objectStore(IMAGE_CACHE_STORE);
      const keysRequest = store.getAllKeys();
      const valuesRequest = store.getAll();
      transaction.oncomplete = () => resolve(keysRequest.result.map((key, index) => {
        const record = valuesRequest.result[index];
        if (record instanceof Blob) return {key, at: 0};
        return {key, at: Number(record?.at) || 0};
      }));
      transaction.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

async function clearWallpaperCache() {
  try {
    await runImageCache('readwrite', store => store.clear());
  } catch {
    // The next warm pass trims whatever is left.
  }
}

async function displayWallpaperUrl(remoteUrl) {
  const prepared = wallpaperObjectUrls.get(remoteUrl);
  if (prepared) return prepared;
  try {
    const blob = await readCachedImage(remoteUrl);
    if (blob) return rememberObjectUrl(remoteUrl, blob);
    const favorite = await readFavorite(remoteUrl);
    if (favorite?.blob) return rememberObjectUrl(remoteUrl, favorite.blob);
    return remoteUrl;
  } catch {
    return remoteUrl;
  }
}

function rememberObjectUrl(url, blob) {
  const objectUrl = URL.createObjectURL(blob);
  wallpaperObjectUrls.set(url, objectUrl);
  return objectUrl;
}

async function pickCachedIndex(urls, startIndex) {
  try {
    const entries = await listCachedEntries();
    if (!entries.length) return startIndex;
    const cached = new Set(entries.map(entry => entry.key));
    const limit = Math.min(urls.length, startIndex + IMAGE_CACHE_AHEAD + 1);
    for (let index = startIndex; index < limit; index += 1) {
      if (cached.has(urls[index])) return index;
    }
  } catch {
    return startIndex;
  }
  return startIndex;
}

async function downloadWallpaperImage(url) {
  const response = await fetch(url, {signal: AbortSignal.timeout(90000)});
  if (!response.ok) return false;
  const blob = await response.blob();
  if (!blob.size) return false;
  await writeCachedImage(url, blob);
  return true;
}

async function trimWallpaperCache(keep) {
  const entries = await listCachedEntries();
  if (entries.length <= IMAGE_CACHE_LIMIT) return;
  const kept = new Set(keep);
  let excess = entries.length - IMAGE_CACHE_LIMIT;
  const removable = entries
    .filter(entry => !kept.has(entry.key))
    .sort((first, second) => first.at - second.at);
  for (const entry of removable) {
    if (excess <= 0) return;
    try {
      await deleteCachedImage(entry.key);
      excess -= 1;
    } catch {
      return;
    }
  }
}

async function warmWallpaperCache(deck, months) {
  if (state.wallpaper !== 'random' || !deck?.urls?.length) return;
  let cached = new Set();
  try {
    cached = new Set((await listCachedEntries()).map(entry => entry.key));
  } catch {
    return;
  }
  const ahead = [];
  for (let step = 1; step <= IMAGE_CACHE_AHEAD + 1; step += 1) {
    const url = deck.urls[deck.index + step];
    if (url && deck.kinds?.[url] !== 'video') ahead.push(url);
  }
  if (deck.month && ahead.length < IMAGE_CACHE_AHEAD + 1) {
    try {
      const older = await loadArchiveMonth(shiftMonth(deck.month, -1), months);
      if (older?.length) ahead.push(...older.slice(0, IMAGE_CACHE_AHEAD + 1));
    } catch {
      // The current image is already shown; the next page load retries.
    }
  }
  const wanted = ahead.slice(0, IMAGE_CACHE_AHEAD);
  for (const url of wanted) {
    if (cached.has(url)) continue;
    try {
      if (await downloadWallpaperImage(url)) cached.add(url);
    } catch {
      // Keep walking; a slow image should not block the rest.
    }
  }
  await trimWallpaperCache([deck.currentUrl || '', ...wanted]);
}

async function showWallpaper(deck) {
  const url = deck.urls[deck.index];
  if (!url) return;
  deck.currentUrl = url;
  try {
    const stored = await storageGet({seenWallpapers: []});
    const seen = Array.isArray(stored.seenWallpapers)
      ? stored.seenWallpapers.filter(key => typeof key === 'string')
      : [];
    const key = wallpaperKey(url);
    if (!seen.includes(key)) seen.push(key);
    await storageSet({wallpaperState: deck, seenWallpapers: seen.slice(-500)});
  } catch {
    // The current tab still shows the selected image.
  }
  const kind = deck.kinds?.[url] === 'video' ? 'video' : 'image';
  state.wallpaperKind = kind;
  state.wallpaperSourceUrl = url;
  state.wallpaperUrl = await displayWallpaperUrl(url);
  applyWallpaper();
  watchWallpaperImage();
  refreshFavoriteState();
  rememberWallpaper(url, kind);
}

async function applyStoredWallpaper(url, kind = 'image') {
  state.wallpaperKind = kind;
  state.wallpaperSourceUrl = url;
  state.wallpaperUrl = await displayWallpaperUrl(url);
  applyWallpaper();
  refreshFavoriteState();
}

async function refreshFavoriteState() {
  const url = state.wallpaperSourceUrl;
  let active = false;
  if (url) {
    try {
      active = Boolean(await readFavorite(url));
    } catch {
      active = false;
    }
  }
  favoriteBtn.dataset.active = active ? 'true' : 'false';
  favoriteBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
}

async function toggleFavorite() {
  const url = state.wallpaperSourceUrl;
  if (!url) {
    toast('先打开背景图再收藏');
    return;
  }
  try {
    const existing = await readFavorite(url);
    if (existing) {
      await deleteFavorite(url);
      toast('已取消收藏');
    } else {
      let blob = await readCachedImage(url);
      if (!blob) {
        const response = await fetch(url, {signal: AbortSignal.timeout(90000)});
        if (response.ok) blob = await response.blob();
      }
      if (!blob?.size) {
        toast('收藏失败，图片还没下载完');
        return;
      }
      await writeFavorite(url, {blob, at: Date.now(), kind: state.wallpaperKind});
      toast('已收藏，可在设置里切到「收藏」图源');
    }
    await refreshFavoriteState();
    await refreshTagOptions();
    if (state.source === 'favorites') loadWallpaper();
  } catch {
    toast('收藏失败');
  }
}

let archiveImageFailed = false;

function watchWallpaperImage() {
  if (archiveImageFailed || state.wallpaperKind === 'video') return;
  if (!state.wallpaperUrl || state.wallpaperUrl.startsWith('blob:')) return;
  const probe = new Image();
  probe.onerror = () => {
    if (archiveImageFailed || state.wallpaper !== 'random') return;
    archiveImageFailed = true;
    toast('背景图被浏览器拦截，已改用 Bing 官方图源；重新加载扩展可恢复');
    loadWallpaperUnlocked().catch(() => {});
  };
  probe.src = state.wallpaperUrl;
}

async function withWallpaperLock(task) {
  if (navigator.locks?.request) {
    return navigator.locks.request('bookmarks-newtab-wallpaper', task);
  }
  return task();
}

async function loadWallpaper() {
  if (state.wallpaper !== 'random') return;
  await loadWallpaperUnlocked();
}

async function fetchWallhavenPage(seed, page) {
  const query = WALLHAVEN_SEARCH + '&page=' + page + (seed ? '&seed=' + encodeURIComponent(seed) : '');
  const response = await fetch(query, {cache: 'no-store', signal: AbortSignal.timeout(8000)});
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const data = await response.json();
  const urls = (Array.isArray(data.data) ? data.data : [])
    .filter(item => typeof item?.path === 'string')
    .map(item => item.path);
  return {
    urls,
    seed: typeof data.meta?.seed === 'string' ? data.meta.seed : seed,
    page
  };
}

async function findWallhavenDeck(deck, seen) {
  let seed = deck?.source === 'wallhaven' ? deck.seed || '' : '';
  let page = deck?.source === 'wallhaven' ? deck.page || 0 : 0;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    page += 1;
    let result;
    try {
      result = await fetchWallhavenPage(seed, page);
    } catch {
      return null;
    }
    if (!result.urls.length) {
      seed = '';
      page = 0;
      continue;
    }
    seed = result.seed;
    const index = result.urls.findIndex(url => !seen.has(wallpaperKey(url)));
    if (index >= 0) return {urls: result.urls, index, seed, page};
  }
  return null;
}

async function loadWallhaven(deck, seen) {
  const found = await findWallhavenDeck(deck, seen);
  if (found) {
    const index = await pickCachedIndex(found.urls, found.index);
    const nextDeck = {
      at: Date.now(),
      source: 'wallhaven',
      seed: found.seed,
      page: found.page,
      urls: found.urls,
      index,
      currentUrl: found.urls[index]
    };
    await showWallpaper(nextDeck);
    preloadWallpaper(nextDeck, {});
    state.deck = nextDeck;
    return;
  }
  if (deck?.currentUrl) {
    await applyStoredWallpaper(deck.currentUrl);
    return;
  }

  state.wallpaperSourceUrl = '';
  state.wallpaperUrl = '';
  applyWallpaper();
  const allowed = await hasWallhavenPermission();
  toast(allowed ? 'Wallhaven 图片获取失败，请检查网络' : '请在扩展管理页重新加载扩展，以启用 Wallhaven 权限');
}

function extractQianqianEntries(html) {
  const match = html.match(/<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!match) return [];
  let data;
  try {
    data = JSON.parse(match[1]);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const pick = value => (typeof value === 'number' && Number.isInteger(value) ? data[value] : null);
  const entries = [];
  for (const item of data) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    if (typeof item.staticCover !== 'number') continue;
    if (pick(item.format) === 'picture') {
      const url = pick(item.cover) || pick(item.staticCover);
      if (typeof url === 'string') entries.push({url, kind: 'image'});
    } else {
      const video = pick(item.previewVideo);
      if (typeof video === 'string') entries.push({url: video, kind: 'video'});
    }
  }
  return entries;
}

async function fetchQianqianPage(page) {
  const response = await fetch(QIANQIAN_LIST + '?page=' + page, {
    cache: 'no-store',
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const html = await response.text();
  return {entries: extractQianqianEntries(html), page};
}

async function findQianqianDeck(deck, seen) {
  let page = deck?.source === 'qianqian' ? deck.page || 0 : 0;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    page += 1;
    let result;
    try {
      result = await fetchQianqianPage(page);
    } catch {
      return null;
    }
    if (!result.entries.length) {
      page = 0;
      continue;
    }
    const urls = [];
    const kinds = {};
    for (const entry of result.entries) {
      if (urls.includes(entry.url)) continue;
      urls.push(entry.url);
      if (entry.kind === 'video') kinds[entry.url] = 'video';
    }
    const index = urls.findIndex(url => !seen.has(wallpaperKey(url)));
    if (index >= 0) return {urls, kinds, index, page};
  }
  return null;
}

async function loadQianqian(deck, seen) {
  const found = await findQianqianDeck(deck, seen);
  if (found) {
    const nextDeck = {
      at: Date.now(),
      source: 'qianqian',
      month: '',
      seed: '',
      page: found.page,
      kinds: found.kinds,
      urls: found.urls,
      index: found.index,
      currentUrl: found.urls[found.index]
    };
    state.deck = nextDeck;
    await showWallpaper(nextDeck);
    preloadWallpaper(nextDeck, {});
    return;
  }
  state.wallpaperSourceUrl = '';
  state.wallpaperUrl = '';
  applyWallpaper();
  const allowed = await hasQianqianPermission();
  toast(allowed ? '千千壁纸获取失败，请检查网络' : '请在扩展管理页重新加载扩展，以启用千千壁纸权限');
}

async function loadFavorites(deck) {
  let entries = await listFavoriteEntries();
  if (state.favoriteTag === UNTAGGED_TAG) {
    const filtered = [];
    for (const entry of entries) {
      const record = await readFavorite(entry.key);
      if (!favoriteTags(record).length) filtered.push(entry);
    }
    entries = filtered;
  } else if (state.favoriteTag) {
    const filtered = [];
    for (const entry of entries) {
      const record = await readFavorite(entry.key);
      if (favoriteTags(record).includes(state.favoriteTag)) filtered.push(entry);
    }
    entries = filtered;
  }
  if (!entries.length) {
    const reason = state.favoriteTag === UNTAGGED_TAG
      ? '没有未打标签的收藏'
      : state.favoriteTag
        ? '这个标签下还没有收藏的图'
        : '还没有收藏的背景图，点右上角爱心收藏当前这张';
    toast(reason);
    return;
  }
  const urls = entries.map(entry => entry.key);
  const kinds = {};
  for (const entry of entries) {
    const record = await readFavorite(entry.key);
    if (record?.kind === 'video') kinds[entry.key] = 'video';
  }
  let index = 0;
  if (deck?.source === 'favorites' && deck.currentUrl) {
    const previous = urls.indexOf(deck.currentUrl);
    if (previous >= 0) index = (previous + 1) % urls.length;
  }
  const nextDeck = {
    at: Date.now(),
    source: 'favorites',
    month: '',
    seed: '',
    page: 0,
    kinds,
    urls,
    index,
    currentUrl: urls[index]
  };
  state.deck = nextDeck;
  await showWallpaper(nextDeck);
}

const QUEUE_KEY = 'wallpaperQueue';
const QUEUE_DISPLAY_LIMIT = 20;
const QUEUE_PENDING_TARGET = 3;
const QUEUE_PENDING_LIMIT = 12;

async function readQueue() {
  const stored = await storageGet({wallpaperQueue: null});
  const raw = stored.wallpaperQueue || {};
  const queue = {
    seq: Number(raw.seq) || 0,
    source: WALLPAPER_SOURCES.includes(raw.source) ? raw.source : 'bing',
    favoriteTag: typeof raw.favoriteTag === 'string' ? raw.favoriteTag : '',
    displayed: [],
    pending: {},
    cursors: {},
    fetching: {}
  };
  const used = new Set();
  for (const item of Array.isArray(raw.displayed) ? raw.displayed : []) {
    if (!item || typeof item.url !== 'string' || used.has(item.url)) continue;
    used.add(item.url);
    queue.displayed.push({seq: Number(item.seq) || 0, url: item.url, kind: item.kind === 'video' ? 'video' : 'image'});
  }
  queue.displayed.sort((first, second) => first.seq - second.seq);
  queue.displayed = queue.displayed.slice(-QUEUE_DISPLAY_LIMIT);
  for (const source of WALLPAPER_SOURCES) {
    const list = Array.isArray(raw.pending && raw.pending[source]) ? raw.pending[source] : [];
    queue.pending[source] = list
      .filter(item => item && typeof item.url === 'string')
      .map(item => ({url: item.url, kind: item.kind === 'video' ? 'video' : 'image'}))
      .slice(0, QUEUE_PENDING_LIMIT);
    const cursor = raw.cursors && raw.cursors[source];
    queue.cursors[source] = cursor && typeof cursor === 'object' ? cursor : {};
    queue.fetching[source] = Number(raw.fetching && raw.fetching[source]) || 0;
  }
  return queue;
}

function saveQueue(queue) {
  return storageSet({[QUEUE_KEY]: queue});
}

async function loadSeenKeys() {
  const stored = await storageGet({seenWallpapers: []});
  return new Set(Array.isArray(stored.seenWallpapers) ? stored.seenWallpapers : []);
}

async function markSeenUrls(urls) {
  if (!urls.length) return;
  const stored = await storageGet({seenWallpapers: []});
  const current = Array.isArray(stored.seenWallpapers) ? stored.seenWallpapers : [];
  const merged = [...new Set([...current, ...urls])].slice(-500);
  await storageSet({seenWallpapers: merged});
}

function batchFrom(urls, kinds, start) {
  const items = [];
  const end = Math.min(urls.length, start + 8);
  for (let index = start; index < end; index += 1) {
    const url = urls[index];
    if (!url) continue;
    items.push({url, kind: kinds && kinds[url] === 'video' ? 'video' : 'image'});
  }
  return items;
}

function enqueueBatch(queue, source, batch) {
  const list = queue.pending[source];
  const known = new Set(list.map(item => item.url));
  for (const item of batch.items) {
    if (known.has(item.url)) continue;
    known.add(item.url);
    list.push(item);
  }
  queue.pending[source] = list.slice(0, QUEUE_PENDING_LIMIT);
  if (batch.cursor) queue.cursors[source] = batch.cursor;
}

async function popPending(queue, source) {
  const list = queue.pending[source];
  while (list.length) {
    const item = list.shift();
    queue.seq = Math.max(Date.now(), queue.seq + 1);
    const entry = {seq: queue.seq, url: item.url, kind: item.kind};
    queue.displayed.push(entry);
    if (queue.displayed.length > QUEUE_DISPLAY_LIMIT) {
      queue.displayed = queue.displayed.slice(-QUEUE_DISPLAY_LIMIT);
    }
    await saveQueue(queue);
    return entry;
  }
  return null;
}

async function fetchQueueBatch(source) {
  try {
    if (source === 'favorites') {
      const entries = await listFavoriteEntries();
      const items = [];
      for (const entry of entries) {
        const record = await readFavorite(entry.key);
        if (!record || !record.blob) continue;
        const tags = favoriteTags(record);
        if (state.favoriteTag === UNTAGGED_TAG) {
          if (tags.length) continue;
        } else if (state.favoriteTag && !tags.includes(state.favoriteTag)) {
          continue;
        }
        items.push({url: entry.key, kind: record.kind === 'video' ? 'video' : 'image'});
      }
      return {items, cursor: {}};
    }
    const seen = await loadSeenKeys();
    const queue = await readQueue();
    if (source === 'wallhaven') {
      const cursor = queue.cursors.wallhaven || {};
      const found = await findWallhavenDeck(
        {source: 'wallhaven', seed: cursor.seed || '', page: Number(cursor.page) || 0},
        seen
      );
      if (!found) return null;
      return {
        items: batchFrom(found.urls, {}, found.index),
        cursor: {seed: found.seed, page: found.page}
      };
    }
    if (source === 'qianqian') {
      const cursor = queue.cursors.qianqian || {};
      const found = await findQianqianDeck(
        {source: 'qianqian', page: Number(cursor.page) || 0},
        seen
      );
      if (!found) return null;
      return {
        items: batchFrom(found.urls, found.kinds, found.index),
        cursor: {page: found.page}
      };
    }
    const stored = await storageGet({wallpaperMonths: {}});
    const months = normalizeWallpaperMonths(stored.wallpaperMonths);
    const search = archiveImageFailed ? {found: null, hasData: false} : await findNewestUnseen(months, seen);
    if (search.found) {
      const cursor = queue.cursors.bing || {};
      return {
        items: batchFrom(search.found.urls, {}, search.found.index),
        cursor: {month: search.found.month || cursor.month || ''}
      };
    }
    if (search.hasData) return null;
    const official = await fetchBingWallpapers();
    if (!official.length) return null;
    return {items: official.map(url => ({url, kind: 'image'})), cursor: {}};
  } catch {
    return null;
  }
}

async function takeQueueItem() {
  const source = state.source;
  const popped = await withWallpaperLock(async () => {
    const queue = await readQueue();
    const entry = await popPending(queue, source);
    if (!entry) return null;
    await markSeenUrls([wallpaperKey(entry.url)]);
    return entry;
  });
  if (popped) {
    prefetchPendingItems(source);
    return popped;
  }
  const batch = await fetchQueueBatch(source);
  if (!batch || !batch.items.length) return null;
  return withWallpaperLock(async () => {
    const queue = await readQueue();
    enqueueBatch(queue, source, batch);
    await saveQueue(queue);
    const entry = await popPending(queue, source);
    if (!entry) return null;
    await markSeenUrls([wallpaperKey(entry.url)]);
    return entry;
  });
}

async function ensureQueuePending(source) {
  const queue = await readQueue();
  if (queue.pending[source].length >= QUEUE_PENDING_TARGET) return;
  if (Date.now() - queue.fetching[source] < 30000) return;
  await withWallpaperLock(async () => {
    const locked = await readQueue();
    if (locked.pending[source].length >= QUEUE_PENDING_TARGET) return;
    locked.fetching[source] = Date.now();
    await saveQueue(locked);
  });
  const batch = await fetchQueueBatch(source);
  if (!batch || !batch.items.length) return;
  await withWallpaperLock(async () => {
    const locked = await readQueue();
    enqueueBatch(locked, source, batch);
    await saveQueue(locked);
  });
  prefetchPendingItems(source);
}

function prefetchPendingItems(source) {
  readQueue()
    .then(async queue => {
      const items = queue.pending[source].slice(0, 2);
      let videoPrefetched = false;
      for (const item of items) {
        if (item.kind === 'video') {
          if (videoPrefetched) continue;
          videoPrefetched = true;
        }
        try {
          const cached = await readCachedImage(item.url);
          if (!cached) await downloadWallpaperImage(item.url);
        } catch {
          // Next page load retries.
        }
      }
      await trimCachedWallpapers('');
    })
    .catch(() => {});
}

function nextDisplayedAbove(list, seq) {
  for (const item of list) {
    if (item.seq > seq) return item;
  }
  return null;
}

function lastDisplayedBelow(list, seq) {
  for (let index = list.length - 1; index >= 0; index -= 1) {
    if (list[index].seq < seq) return list[index];
  }
  return null;
}

async function displayQueueItem(entry) {
  state.cursorSeq = entry.seq;
  state.wallpaperKind = entry.kind;
  state.wallpaperSourceUrl = entry.url;
  state.wallpaperUrl = await displayWallpaperUrl(entry.url);
  applyWallpaper();
  watchWallpaperImage();
  refreshFavoriteState();
  if (entry.kind === 'video') cacheVideoWallpaper(entry.url);
}

async function cacheVideoWallpaper(url) {
  try {
    const cached = await readCachedImage(url);
    if (cached) return;
    await downloadWallpaperImage(url);
    await trimCachedWallpapers(url);
  } catch {
    // Streaming still works without a cached copy.
  }
}

async function trimCachedWallpapers(keepUrl) {
  try {
    const queue = await readQueue();
    const keep = new Set();
    if (keepUrl) keep.add(keepUrl);
    let videoKept = 0;
    for (let index = queue.displayed.length - 1; index >= 0; index -= 1) {
      const item = queue.displayed[index];
      if (item.kind === 'video') {
        if (videoKept >= 3) continue;
        videoKept += 1;
      }
      keep.add(item.url);
    }
    for (const source of WALLPAPER_SOURCES) {
      for (const item of queue.pending[source]) keep.add(item.url);
    }
    const entries = await listCachedEntries();
    if (entries.length <= 40) return;
    let excess = entries.length - 40;
    const removable = entries
      .filter(entry => !keep.has(entry.key))
      .sort((first, second) => first.at - second.at);
    for (const entry of removable) {
      if (excess <= 0) return;
      await deleteCachedImage(entry.key);
      excess -= 1;
    }
  } catch {
    // Leave the cache as-is.
  }
}

async function loadWallpaperUnlocked() {
  if (state.wallpaper !== 'random') return;
  const item = await takeQueueItem();
  if (item) {
    await displayQueueItem(item);
    ensureQueuePending(state.source).catch(() => {});
    return;
  }
  if (state.wallpaperSourceUrl) {
    await displayQueueItem({seq: state.cursorSeq, url: state.wallpaperSourceUrl, kind: state.wallpaperKind});
    return;
  }
  const queue = await readQueue();
  const last = queue.displayed[queue.displayed.length - 1];
  if (last) {
    await displayQueueItem(last);
    return;
  }
  const allowed = state.source === 'wallhaven'
    ? await hasWallhavenPermission()
    : state.source === 'qianqian'
      ? await hasQianqianPermission()
      : state.source === 'bing'
        ? await hasBingPermission()
        : true;
  toast(allowed ? '背景图获取失败，请检查网络' : '请在扩展管理页重新加载扩展，以启用该图源权限');
}

async function stepWallpaper(delta) {
  if (state.wallpaper !== 'random') return;
  const target = await withWallpaperLock(async () => {
    const queue = await readQueue();
    return delta < 0
      ? lastDisplayedBelow(queue.displayed, state.cursorSeq)
      : nextDisplayedAbove(queue.displayed, state.cursorSeq);
  });
  if (target) {
    await displayQueueItem(target);
    return;
  }
  if (delta > 0) {
    const item = await takeQueueItem();
    if (item) {
      await displayQueueItem(item);
      ensureQueuePending(state.source).catch(() => {});
    }
  }
}


async function toggleWallpaper() {
  if (state.wallpaper === 'random') {
    state.wallpaper = 'none';
    state.wallpaperUrl = '';
    exitImmersive();
    applyWallpaper();
    toast('已关闭背景图');
    try {
      await storageSet({wallpaperMode: 'none'});
    } catch {
      // The page still looks right for this tab.
    }
    return;
  }

  state.wallpaper = 'random';
  applyWallpaper();
  toast('已开启背景图');
  try {
    await storageSet({wallpaperMode: 'random'});
  } catch {
    await loadWallpaper();
    return;
  }
}

async function handleLock() {
  state.lockedId = state.currentId;
  try {
    await storageSet({lockedFolderId: state.lockedId});
    updateLockButton();
    const name = state.currentId === ROOT_ID ? ROOT_TITLE : (state.trail.at(-1)?.title || '当前文件夹');
    toast('已锁定：' + name);
  } catch {
    toast('锁定保存失败，请重试');
  }
}

function scheduleRefresh() {
  window.clearTimeout(refreshTimer);
  refreshTimer = window.setTimeout(() => {
    safeRefresh();
  }, 120);
}

function bindBookmarkEvents() {
  const bookmarks = chrome.bookmarks;
  bookmarks.onCreated?.addListener(scheduleRefresh);
  bookmarks.onChanged?.addListener(scheduleRefresh);
  bookmarks.onMoved?.addListener(scheduleRefresh);
  bookmarks.onChildrenReordered?.addListener(scheduleRefresh);
  bookmarks.onImportEnded?.addListener(scheduleRefresh);

  bookmarks.onRemoved?.addListener((id, info) => {
    if (state.lockedId === id) {
      state.lockedId = null;
      storageSet({lockedFolderId: null}).catch(() => {});
    }
    if (id === state.currentId || state.trail.some(node => node.id === id)) {
      const parentId = info?.parentId;
      const parentIsRoot = !parentId || parentId === '0' || isRootFolderId(parentId, state.roots);
      state.currentId = parentIsRoot ? ROOT_ID : parentId;
      state.trail = [];
    }
    scheduleRefresh();
  });
}

async function startFolder() {
  if (typeof state.lockedId !== 'string' || state.lockedId === ROOT_ID) return ROOT_ID;
  return (await folderExists(state.lockedId)) ? state.lockedId : ROOT_ID;
}

async function bootstrap() {
  try {
    const stored = await storageGet({lockedFolderId: null, theme: 'system', savedGroups: [], wallpaperMode: 'none', wallpaperSource: 'bing', favoriteTag: '', surfaceOpacity: 0.82});
    state.lockedId = typeof stored.lockedFolderId === 'string' ? stored.lockedFolderId : null;
    state.groups = normalizeGroups(stored.savedGroups);
    state.wallpaper = stored.wallpaperMode === 'random' ? 'random' : 'none';
    const queue = await readQueue();
    state.source = queue.source;
    state.favoriteTag = queue.favoriteTag || (typeof stored.favoriteTag === 'string' ? stored.favoriteTag : '');
    applySurfaceOpacity(typeof stored.surfaceOpacity === 'number' ? stored.surfaceOpacity : 0.82);
    applySourceButtons();
    refreshFavoriteState();
    refreshTagOptions().catch(() => {});
    await setTheme(stored.theme, {persist: false});
    applyWallpaper();
    state.currentId = await startFolder();
    await refresh();
    renderGroups();
    document.body.dataset.ready = 'true';
    if (state.wallpaper === 'random') loadWallpaper();
    if (state.source === 'wallhaven' && !(await hasWallhavenPermission())) {
      toast('Wallhaven 需要重新加载扩展后才能使用');
    }
    if (state.source === 'qianqian' && !(await hasQianqianPermission())) {
      toast('千千壁纸需要重新加载扩展后才能使用');
    }
  } catch (error) {
    document.body.dataset.ready = 'true';
    showError(error);
  }
}

lockBtn.addEventListener('click', handleLock);
themeBtn.addEventListener('click', () => {
  const next = THEME_ORDER[(THEME_ORDER.indexOf(state.theme) + 1) % THEME_ORDER.length];
  setTheme(next).catch(() => toast('主题设置保存失败'));
});
wallpaperBtn.addEventListener('click', toggleWallpaper);
favoriteBtn.addEventListener('click', () => toggleFavorite());
manageFavoritesBtn.addEventListener('click', () => {
  openFavorites().catch(() => toast('收藏列表加载失败'));
});
favoritesClose.addEventListener('click', closeFavorites);
favoritesModal.addEventListener('click', event => {
  if (event.target === favoritesModal) closeFavorites();
});
favoriteTagRow.addEventListener('click', event => {
  const button = event.target.closest('.favorite-tag');
  if (!button) return;
  state.favoriteFilter = button.dataset.tag || '';
  renderFavorites().catch(() => {});
});
favoritesGrid.addEventListener('change', event => {
  const input = event.target.closest('input[data-role="tags"]');
  if (!input) return;
  const url = input.closest('.favorite-card')?.dataset.url;
  if (!url) return;
  writeFavoriteTags(url, parseTags(input.value))
    .then(() => Promise.all([renderFavorites(), refreshTagOptions()]))
    .catch(() => toast('标签保存失败'));
});
favoritesGrid.addEventListener('click', event => {
  const chip = event.target.closest('button.favorite-chip');
  if (chip) {
    const card = chip.closest('.favorite-card');
    const url = card?.dataset.url;
    if (url) {
      const selected = [...card.querySelectorAll('.favorite-card-tags .favorite-chip')].map(node => node.dataset.tag);
      const tag = chip.dataset.tag;
      const next = selected.includes(tag) ? selected.filter(item => item !== tag) : [...selected, tag];
      writeFavoriteTags(url, next)
        .then(() => Promise.all([renderFavorites(), refreshTagOptions()]))
        .catch(() => toast('标签保存失败'));
    }
    return;
  }
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const url = event.target.closest('.favorite-card')?.dataset.url;
  if (!url) return;
  if (button.dataset.action === 'delete') {
    deleteFavorite(url)
      .then(() => Promise.all([renderFavorites(), refreshTagOptions(), refreshFavoriteState()]))
      .catch(() => toast('删除失败'));
    return;
  }
  applyStoredWallpaper(url, event.target.closest('.favorite-card')?.dataset.kind === 'video' ? 'video' : 'image')
    .then(() => {
      state.deck = {at: Date.now(), source: 'favorites', month: '', seed: '', page: 0, urls: [url], index: 0, currentUrl: url};
      closeFavorites();
    })
    .catch(() => toast('切换失败'));
});
favoriteTagSelect.addEventListener('change', () => {
  state.favoriteTag = favoriteTagSelect.value;
  storageSet({favoriteTag: state.favoriteTag}).catch(() => toast('标签筛选保存失败'));
  withWallpaperLock(async () => {
    const queue = await readQueue();
    queue.favoriteTag = state.favoriteTag;
    await saveQueue(queue);
  }).catch(() => {});
  if (state.source === 'favorites') {
    state.deck = null;
    loadWallpaper();
  }
});
wallpaperPrev.addEventListener('click', () => stepWallpaper(-1));
wallpaperNext.addEventListener('click', () => stepWallpaper(1));

opacityBtn.addEventListener('click', event => {
  event.stopPropagation();
  setOpacityPanel(opacityPanel.hidden);
});
sourceRow.addEventListener('click', event => {
  const button = event.target.closest('.source-btn');
  if (!button) return;
  setWallpaperSource(button.dataset.source).catch(() => toast('图源切换失败'));
});
opacityPanel.addEventListener('click', event => event.stopPropagation());
bindImmersive(immersiveZone, 'zone');
bindLowerHide(wallpaperPrev, 'leftLower');
bindLowerHide(wallpaperNext, 'rightLower');
document.documentElement.addEventListener('mouseleave', exitImmersive);
window.addEventListener('blur', exitImmersive);
document.addEventListener('click', () => {
  if (!opacityPanel.hidden) setOpacityPanel(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    if (!opacityPanel.hidden) setOpacityPanel(false);
    if (!favoritesModal.hidden) closeFavorites();
    exitImmersive();
  }
});

let opacitySaveTimer;
opacityRange.addEventListener('input', () => {
  const opacity = applySurfaceOpacity(Number(opacityRange.value) / 100);
  window.clearTimeout(opacitySaveTimer);
  opacitySaveTimer = window.setTimeout(() => {
    storageSet({surfaceOpacity: opacity}).catch(() => {});
  }, 200);
});
opacityRange.addEventListener('change', () => {
  window.clearTimeout(opacitySaveTimer);
  storageSet({surfaceOpacity: state.surfaceOpacity}).catch(() => {});
});

window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (state.theme === 'system') applyTheme();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.savedGroups) {
    state.groups = normalizeGroups(changes.savedGroups.newValue);
    renderGroups();
  }
  if (changes.wallpaperMode) {
    state.wallpaper = changes.wallpaperMode.newValue === 'random' ? 'random' : 'none';
    state.wallpaperUrl = '';
    exitImmersive();
    applyWallpaper();
    if (state.wallpaper === 'random') loadWallpaper();
  }
  if (changes.surfaceOpacity) {
    applySurfaceOpacity(changes.surfaceOpacity.newValue);
  }
  if (changes.wallpaperSource) {
    state.source = WALLPAPER_SOURCES.includes(changes.wallpaperSource.newValue)
      ? changes.wallpaperSource.newValue
      : 'bing';
    applySourceButtons();
  }
});

bindBookmarkEvents();
bootstrap();
