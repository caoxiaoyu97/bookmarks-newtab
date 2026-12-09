import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import http from 'node:http';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const root = path.resolve(import.meta.dirname, '..');
const extensionPath = path.join(root, 'extension');
const resultsDir = process.env.E2E_RESULTS
  ? path.resolve(process.env.E2E_RESULTS)
  : path.join(root, 'test-results');

const manifest = JSON.parse(await readFile(path.join(extensionPath, 'manifest.json'), 'utf8'));

function extensionIdFromKey(key) {
  const der = Buffer.from(key, 'base64');
  const hex = createHash('sha256').update(der).digest('hex').slice(0, 32);
  return Array.from(hex, char => String.fromCharCode(97 + parseInt(char, 16))).join('');
}

const expectedId = extensionIdFromKey(manifest.key);
let pageUrl = '';
const report = {browser: 'Chrome', steps: [], startedAt: new Date().toISOString()};
const profile = await mkdtemp(path.join(tmpdir(), 'bookmarks-newtab-'));
await mkdir(resultsDir, {recursive: true});

const groupServer = http.createServer((request, response) => {
  response.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
  response.end('<!doctype html><title>Group Test</title><p>group test page</p>');
});
await new Promise(resolve => groupServer.listen(0, '127.0.0.1', resolve));
const groupBase = 'http://127.0.0.1:' + groupServer.address().port + '/';

let context;
const pageErrors = [];

function step(name) {
  report.steps.push(name);
  process.stdout.write('· ' + name + '\n');
}

async function ready(page) {
  await page.waitForSelector('body[data-ready="true"]', {timeout: 15000});
}

async function openNewTab(target) {
  await target.goto(pageUrl);
  await ready(target);
}

async function cardTitles(page) {
  return page.$$eval('#grid .card .card-title', nodes => nodes.map(node => node.textContent.trim()));
}

async function crumbLabels(page) {
  return page.$$eval('.crumbs button, .crumbs .current', nodes => nodes.map(node => node.textContent.trim()));
}

async function waitCrumbs(page, expected) {
  await page.waitForFunction(list => {
    const nodes = [...document.querySelectorAll('.crumbs button, .crumbs .current')];
    return JSON.stringify(nodes.map(node => node.textContent.trim())) === JSON.stringify(list);
  }, expected, {timeout: 5000});
}

async function waitTitles(page, expected) {
  await page.waitForFunction(list => {
    const nodes = [...document.querySelectorAll('#grid .card .card-title')];
    return JSON.stringify(nodes.map(node => node.textContent.trim())) === JSON.stringify(list);
  }, expected, {timeout: 5000});
}

async function readStorage(page, key) {
  return page.evaluate(name => new Promise(resolve => {
    chrome.storage.local.get(name, value => resolve(value[name]));
  }), key);
}

async function tabsExist(page, ids) {
  return page.evaluate(ids => new Promise(resolve => {
    let remaining = ids.length;
    if (!remaining) return resolve(false);
    for (const id of ids) {
      chrome.tabs.get(id, tab => {
        if (chrome.runtime.lastError || !tab) return resolve(false);
        remaining -= 1;
        if (!remaining) resolve(true);
      });
    }
  }), ids);
}

try {
  context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.BOOKMARKS_NEWTAB_CHROME || CHROME,
    headless: process.env.HEADED !== '1',
    ignoreDefaultArgs: ['--disable-extensions'],
    args: [
      '--enable-unsafe-extension-debugging',
      '--no-first-run',
      '--no-default-browser-check'
    ]
  });

  // Chrome 137+ removed --load-extension for branded builds. The supported
  // path is the Extensions.loadUnpacked CDP command behind the debug flag.
  const cdp = await context.browser().newBrowserCDPSession();
  const loaded = await cdp.send('Extensions.loadUnpacked', {path: extensionPath});
  await cdp.detach();
  const extensionId = loaded.id;
  pageUrl = 'chrome-extension://' + extensionId + '/newtab.html';
  report.extensionId = extensionId;
  report.expectedId = expectedId;
  assert.equal(extensionId, expectedId, 'manifest key 应产出固定扩展 ID');
  if (!context.serviceWorkers().length) {
    await context.waitForEvent('serviceworker', {timeout: 5000}).catch(() => {});
  }
  step('通过 CDP 加载扩展，ID 与 manifest key 一致');

  const page = await context.newPage();
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => {
    if (message.type() === 'error' && !/Failed to load resource|favicon/i.test(message.text())) {
      pageErrors.push(message.text());
    }
  });

  await openNewTab(page);
  assert.equal(await page.evaluate(() => Boolean(document.getElementById('backBtn'))), false);
  step('扩展加载并替换新标签页');

  const nativeTab = await context.newPage();
  await nativeTab.goto('chrome://newtab/');
  await ready(nativeTab);
  assert.equal(new URL(nativeTab.url()).protocol, 'chrome-extension:');
  assert.equal(new URL(nativeTab.url()).pathname, '/newtab.html');
  await nativeTab.close();
  step('chrome://newtab 已被扩展接管');

  const seeded = await page.evaluate(async () => {
    const call = (fn, ...args) => new Promise((resolve, reject) => {
      fn(...args, result => {
        if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
        else resolve(result);
      });
    });
    const tree = await call(chrome.bookmarks.getTree);
    const bar = tree[0].children.find(node => node.folderType === 'bookmarks-bar') || tree[0].children[0];
    const other = tree[0].children.find(node => node.folderType === 'other') || tree[0].children[1];
    const dev = await call(chrome.bookmarks.create, {parentId: bar.id, title: '开发工具'});
    const ai = await call(chrome.bookmarks.create, {parentId: dev.id, title: 'AI 工具'});
    await call(chrome.bookmarks.create, {parentId: ai.id, title: 'Codex', url: 'https://chatgpt.com/'});
    await call(chrome.bookmarks.create, {parentId: ai.id, title: '模型平台', url: 'https://platform.openai.com/'});
    await call(chrome.bookmarks.create, {parentId: dev.id, title: 'GitHub', url: 'https://github.com/'});
    await call(chrome.bookmarks.create, {parentId: bar.id, title: 'Example', url: 'https://example.com/'});
    const reading = await call(chrome.bookmarks.create, {parentId: other.id, title: '稍后阅读'});
    await call(chrome.bookmarks.create, {parentId: reading.id, title: 'MDN', url: 'https://developer.mozilla.org/'});
    const emptyFolder = await call(chrome.bookmarks.create, {parentId: bar.id, title: '空文件夹'});
    return {bar: bar.id, other: other.id, dev: dev.id, ai: ai.id, reading: reading.id, empty: emptyFolder.id};
  });
  step('写入测试收藏夹结构');

  await page.reload();
  await ready(page);
  assert.deepEqual(
    await cardTitles(page),
    ['开发工具', 'Example', '空文件夹', '稍后阅读'],
    '根目录应按收藏夹顺序展示全部内容'
  );
  assert.deepEqual(await crumbLabels(page), ['全部收藏夹']);
  await page.waitForFunction(() => {
    const card = [...document.querySelectorAll('#grid .card')]
      .find(node => node.querySelector('.card-title')?.textContent.trim() === 'Example');
    return Boolean(card?.querySelector('.letter'));
  });
  assert.equal(
    (await page.locator('#grid .card').filter({hasText: 'Example'}).locator('.letter').textContent()).trim(),
    'E'
  );
  await page.screenshot({path: path.join(resultsDir, 'root-light.png'), fullPage: true});
  step('根目录展示文件夹与网址，默认图标降级为字母');

  await page.getByRole('button', {name: '打开文件夹 开发工具'}).click();
  await waitCrumbs(page, ['全部收藏夹', '开发工具']);
  assert.deepEqual(await crumbLabels(page), ['全部收藏夹', '开发工具']);
  await waitTitles(page, ['AI 工具', 'GitHub']);
  assert.deepEqual(await cardTitles(page), ['AI 工具', 'GitHub']);
  await page.screenshot({path: path.join(resultsDir, 'folder-light.png'), fullPage: true});
  step('文件夹下钻与面包屑');

  await page.click('#lockBtn');
  await page.waitForFunction(() => document.querySelector('#lockText')?.textContent.trim() === '已锁定');
  assert.equal((await page.textContent('#lockText')).trim(), '已锁定');
  assert.equal(await readStorage(page, 'lockedFolderId'), seeded.dev);
  step('锁定当前文件夹并写入 storage');

  const second = await context.newPage();
  await openNewTab(second);
  assert.equal(await second.evaluate(() => Boolean(document.getElementById('backBtn'))), false);
  await page.close();
  await waitCrumbs(second, ['全部收藏夹', '开发工具']);
  assert.deepEqual(await crumbLabels(second), ['全部收藏夹', '开发工具']);
  assert.deepEqual(await cardTitles(second), ['AI 工具', 'GitHub']);
  step('新标签页直接进入锁定层级');

  await second.evaluate(({id, parentId}) => new Promise((resolve, reject) => {
    chrome.bookmarks.move(id, {parentId}, () => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve();
    });
  }), {id: seeded.dev, parentId: seeded.other});
  await second.reload();
  await ready(second);
  await waitCrumbs(second, ['全部收藏夹', '开发工具']);
  assert.deepEqual(await cardTitles(second), ['AI 工具', 'GitHub']);
  step('锁定文件夹移动到其他根目录后仍然有效');

  await second.getByRole('button', {name: '打开文件夹 AI 工具'}).click();
  await waitCrumbs(second, ['全部收藏夹', '开发工具', 'AI 工具']);
  assert.deepEqual(await crumbLabels(second), ['全部收藏夹', '开发工具', 'AI 工具']);
  await waitTitles(second, ['Codex', '模型平台']);
  assert.deepEqual(await cardTitles(second), ['Codex', '模型平台']);
  step('锁定后继续导航不受限制');

  await second.evaluate(() => {
    window.__contextMenu = {seen: 0, prevented: 0};
    document.addEventListener('contextmenu', event => {
      window.__contextMenu.seen += 1;
      if (event.defaultPrevented) window.__contextMenu.prevented += 1;
    });
  });
  await second.mouse.click(640, 420, {button: 'right'});
  await second.waitForTimeout(200);
  assert.deepEqual(await crumbLabels(second), ['全部收藏夹', '开发工具', 'AI 工具']);
  assert.deepEqual(await second.evaluate(() => window.__contextMenu), {seen: 1, prevented: 0});
  await second.mouse.move(680, 420);
  await second.mouse.down({button: 'right'});
  await second.mouse.move(560, 424, {steps: 8});
  assert.equal(await second.locator('#gestureHint').evaluate(node => node.classList.contains('show')), true);
  await second.screenshot({path: path.join(resultsDir, 'gesture-hint.png')});
  await second.mouse.up({button: 'right'});
  await waitCrumbs(second, ['全部收藏夹', '开发工具']);
  assert.equal(await second.locator('#gestureHint').evaluate(node => node.classList.contains('show')), false);
  assert.deepEqual(await second.evaluate(() => window.__contextMenu), {seen: 2, prevented: 1});
  step('右键向左划返回上一级，普通右键不触发');

  await second.getByRole('button', {name: '全部收藏夹', exact: true}).click();
  await waitCrumbs(second, ['全部收藏夹']);
  assert.deepEqual(await crumbLabels(second), ['全部收藏夹']);
  step('点击面包屑逐级返回');

  await second.click('#lockBtn');
  await second.waitForFunction(() => document.querySelector('#lockText')?.textContent.trim() === '已锁定');
  assert.equal(await readStorage(second, 'lockedFolderId'), '');
  await second.reload();
  await ready(second);
  assert.deepEqual(await crumbLabels(second), ['全部收藏夹']);
  assert.equal((await second.textContent('#lockText')).trim(), '已锁定');
  step('锁定根目录并恢复默认入口');

  await second.evaluate(parentId => new Promise((resolve, reject) => {
    chrome.bookmarks.create({parentId, title: '实时新增', url: 'https://example.org/'}, result => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve(result.id);
    });
  }), seeded.bar);
  await second.waitForFunction(() => {
    return Array.from(document.querySelectorAll('#grid .card-title'))
      .some(node => node.textContent.trim() === '实时新增');
  }, null, {timeout: 5000});
  step('收藏夹变更后页面实时刷新');

  await second.getByRole('button', {name: '打开文件夹 空文件夹'}).click();
  await second.waitForFunction(() => !document.querySelector('#empty')?.hidden);
  assert.equal(await second.locator('#empty').isVisible(), true);
  assert.equal((await second.textContent('#emptyTitle')).trim(), '这个文件夹还是空的');
  await second.getByRole('button', {name: '全部收藏夹', exact: true}).click();
  step('空文件夹显示空状态');

  const temporary = await second.evaluate(parentId => new Promise((resolve, reject) => {
    chrome.bookmarks.create({parentId, title: '临时目录'}, result => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve(result.id);
    });
  }), seeded.bar);
  await second.waitForFunction(() => {
    return [...document.querySelectorAll('#grid .card-title')]
      .some(node => node.textContent.trim() === '临时目录');
  });
  await second.getByRole('button', {name: '打开文件夹 临时目录'}).click();
  await waitCrumbs(second, ['全部收藏夹', '临时目录']);
  await second.evaluate(id => new Promise((resolve, reject) => {
    chrome.bookmarks.removeTree(id, () => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve();
    });
  }), temporary);
  await waitCrumbs(second, ['全部收藏夹']);
  step('删除当前所在文件夹时立即上跳，无需刷新');

  await second.getByRole('button', {name: '打开文件夹 开发工具'}).click();
  await waitCrumbs(second, ['全部收藏夹', '开发工具']);
  await second.click('#lockBtn');
  await second.waitForFunction(() => document.querySelector('#lockText')?.textContent.trim() === '已锁定');
  assert.equal(await readStorage(second, 'lockedFolderId'), seeded.dev);
  await second.evaluate(id => new Promise((resolve, reject) => {
    chrome.bookmarks.removeTree(id, () => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve();
    });
  }), seeded.dev);
  await waitCrumbs(second, ['全部收藏夹']);
  await second.waitForFunction(() => new Promise(resolve => {
    chrome.storage.local.get('lockedFolderId', value => resolve(value.lockedFolderId === null));
  }));
  await second.reload();
  await ready(second);
  assert.deepEqual(await crumbLabels(second), ['全部收藏夹']);
  assert.equal(await readStorage(second, 'lockedFolderId'), null);
  assert.equal((await second.textContent('#lockText')).trim(), '锁定当前层级');
  step('删除锁定文件夹后回退根目录并清除锁定');

  await second.click('#themeBtn');
  assert.equal(await second.getAttribute('html', 'data-theme-mode'), 'light');
  assert.equal(await readStorage(second, 'theme'), 'light');
  await second.reload();
  await ready(second);
  assert.equal(await second.getAttribute('html', 'data-theme'), 'light');
  await second.click('#themeBtn');
  assert.equal(await second.getAttribute('html', 'data-theme-mode'), 'dark');
  assert.equal(await second.getAttribute('html', 'data-theme'), 'dark');
  await second.screenshot({path: path.join(resultsDir, 'root-dark.png'), fullPage: true});
  step('主题切换与持久化');

  await second.click('#themeBtn');
  assert.equal(await second.getAttribute('html', 'data-theme-mode'), 'system');
  step('主题回到跟随系统');

  await second.click('#opacityBtn');
  await second.waitForSelector('#opacityPanel:not([hidden])');
  await second.evaluate(() => {
    const range = document.getElementById('opacityRange');
    range.value = '50';
    range.dispatchEvent(new Event('input', {bubbles: true}));
  });
  await second.waitForFunction(() => {
    return getComputedStyle(document.documentElement).getPropertyValue('--surface-alpha').trim() === '50%';
  });
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.equal(await readStorage(second, 'surfaceOpacity'), 0.5);
  await second.reload();
  await ready(second);
  assert.equal(await second.evaluate(() => {
    return getComputedStyle(document.documentElement).getPropertyValue('--surface-alpha').trim();
  }), '50%');
  step('界面透明度调节与持久化');

  for (const open of context.pages()) {
    if (open !== second) await open.close();
  }
  await second.route('https://cn.bing.com/HPImageArchive.aspx**', route => {
    const offset = new URL(route.request().url()).searchParams.get('idx');
    const images = offset === '8'
      ? [{url: '/w2.jpg'}, {url: '/w3.jpg'}]
      : [{url: '/w1.jpg'}];
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({images})
    });
  });
  for (const name of ['w1', 'w2', 'w3']) {
    await second.route('https://cn.bing.com/' + name + '.jpg', route => route.fulfill({
      status: 200,
      contentType: 'image/jpeg',
      path: path.join(root, 'docs/preview.jpg')
    }));
  }
  await second.route('https://bing.npanuhin.me/CN-zh.*.json', route => {
    const match = new URL(route.request().url()).pathname.match(/CN-zh\.(\d{4})\.(\d{2})\.json$/);
    let images = [];
    if (match) {
      const now = new Date();
      const current = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
      const previousDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const previous = previousDate.getFullYear() + '-' + String(previousDate.getMonth() + 1).padStart(2, '0');
      const month = match[1] + '-' + match[2];
      if (month === current) {
        images = [
          {date: current + '-02', url: 'https://bing.npanuhin.me/CN/zh/w1.jpg'},
          {date: current + '-01', url: 'https://bing.npanuhin.me/CN/zh/w2.jpg'}
        ];
      } else if (month === previous) {
        images = [{date: previous + '-15', url: 'https://bing.npanuhin.me/CN/zh/w3.jpg'}];
      }
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(images)
    });
  });
  for (const name of ['w1', 'w2', 'w3']) {
    await second.route('https://bing.npanuhin.me/CN/zh/' + name + '.jpg', route => route.fulfill({
      status: 200,
      contentType: 'image/jpeg',
      path: path.join(root, 'docs/preview.jpg')
    }));
  }
  await second.click('#wallpaperBtn');
  await second.waitForFunction(() => document.documentElement.dataset.wallpaper === 'true');
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.equal(await second.locator('#wallpaperPrev').isVisible(), true);
  assert.equal(await second.locator('#wallpaperNext').isVisible(), true);
  const firstWallpaper = (await second.evaluate(() => document.documentElement.dataset.wallpaperSrc)).replace(/^url\("|"\)$/g, '');
  assert.match(firstWallpaper, /w[123]\.jpg/);
  assert.equal(await readStorage(second, 'wallpaperMode'), 'random');

  await second.waitForFunction(() => new Promise(resolve => {
    const request = indexedDB.open('bookmarks-newtab-images');
    request.onsuccess = () => {
      try {
        const all = request.result.transaction('wallpaper', 'readonly').objectStore('wallpaper').getAllKeys();
        all.onsuccess = () => resolve(all.result.length >= 1);
        all.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    };
    request.onerror = () => resolve(false);
  }), null, {timeout: 20000});

  await second.reload();
  await ready(second);
  await second.waitForFunction(() => document.documentElement.dataset.wallpaper === 'true');
  await new Promise(resolve => setTimeout(resolve, 300));
  const secondWallpaper = (await second.evaluate(() => document.documentElement.dataset.wallpaperSrc)).replace(/^url\("|"\)$/g, '');
  assert.notEqual(secondWallpaper, firstWallpaper);
  assert.match(secondWallpaper, /w[123]\.jpg/);
  const secondCss = await second.evaluate(() => document.getElementById('wallpaper').style.getPropertyValue('--wallpaper-image'));
  assert.match(secondCss, /^url\("blob:/);
  const cachedAfterUse = await second.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('bookmarks-newtab-images');
    request.onsuccess = () => {
      const all = request.result.transaction('wallpaper', 'readonly').objectStore('wallpaper').getAllKeys();
      all.onsuccess = () => resolve(all.result);
      all.onerror = () => reject(all.error);
    };
    request.onerror = () => reject(request.error);
  }));
  assert.ok(cachedAfterUse.some(key => /w2\.jpg$/.test(key)));
  assert.ok(cachedAfterUse.length <= 12);

  await second.reload();
  await ready(second);
  await second.waitForFunction(() => document.documentElement.dataset.wallpaper === 'true');
  await new Promise(resolve => setTimeout(resolve, 2000));
  const thirdWallpaper = (await second.evaluate(() => document.documentElement.dataset.wallpaperSrc)).replace(/^url\("|"\)$/g, '');
  assert.ok(![firstWallpaper, secondWallpaper].includes(thirdWallpaper));

  await second.reload();
  await ready(second);
  await second.waitForFunction(() => document.documentElement.dataset.wallpaper === 'true');
  await new Promise(resolve => setTimeout(resolve, 300));
  const noRepeatWallpaper = (await second.evaluate(() => document.documentElement.dataset.wallpaperSrc)).replace(/^url\("|"\)$/g, '');
  assert.equal(noRepeatWallpaper, thirdWallpaper);

  await second.mouse.move(400, 680);
  await second.waitForFunction(() => document.documentElement.dataset.immersive === 'true');
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.equal(await second.evaluate(() => getComputedStyle(document.getElementById('app')).opacity), '0');
  await second.mouse.move(640, 240);
  await second.waitForFunction(() => document.documentElement.dataset.immersive !== 'true');
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.equal(await second.evaluate(() => getComputedStyle(document.getElementById('app')).opacity), '1');

  const beforeCorner = (await second.evaluate(() => document.documentElement.dataset.wallpaperSrc)).replace(/^url\("|"\)$/g, '');
  await second.mouse.move(20, 600);
  await second.waitForFunction(() => document.documentElement.dataset.immersive === 'true');
  await second.mouse.click(20, 600);
  await second.waitForFunction(previous => {
    const current = document.documentElement.dataset.wallpaperSrc;
    return current !== previous;
  }, beforeCorner, {timeout: 5000});
  const afterCorner = (await second.evaluate(() => document.documentElement.dataset.wallpaperSrc)).replace(/^url\("|"\)$/g, '');
  assert.notEqual(afterCorner, beforeCorner);
  await second.mouse.move(640, 240);
  await second.waitForFunction(() => document.documentElement.dataset.immersive !== 'true');
  step('底部弧形区隐藏界面与左右切换');

  assert.equal(await second.evaluate(url => new Promise(resolve => {
    const image = new Image();
    image.onload = () => resolve(true);
    image.onerror = () => resolve(false);
    image.src = url;
  }), thirdWallpaper), true);
  await second.screenshot({path: path.join(resultsDir, 'wallpaper.png'), fullPage: true});
  await second.click('#wallpaperBtn');
  await second.waitForFunction(() => document.documentElement.dataset.wallpaper !== 'true');
  assert.equal(await readStorage(second, 'wallpaperMode'), 'none');
  step('背景图顺序播放、上一张/下一张、关闭');

  const makeJpeg = (width, height, color) => second.evaluate(({w, h, fill}) => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const context = canvas.getContext('2d');
    const gradient = context.createLinearGradient(0, 0, w, h);
    gradient.addColorStop(0, fill);
    gradient.addColorStop(1, '#ffffff');
    context.fillStyle = gradient;
    context.fillRect(0, 0, w, h);
    return canvas.toDataURL('image/jpeg', 0.7).split(',')[1];
  }, {w: width, h: height, fill: color}).then(data => Buffer.from(data, 'base64'));
  const bigJpeg = await makeJpeg(1920, 1080, '#2266cc');

  const qianqianPayload = (image, video) => JSON.stringify([
    {format: 2, cover: 3, staticCover: 3},
    {format: 4, previewVideo: 5, staticCover: 3},
    'picture',
    'https://duoduowallpaper.fp.ps.netease.com/file/' + image,
    'video',
    'https://duoduowallpaper.fp.ps.netease.com/file/' + video
  ]);
  await second.route('https://qianqian.163.com/recommend/default/hot*', route => {
    const page = Number(new URL(route.request().url()).searchParams.get('page') || 1);
    const payload = page === 1 ? qianqianPayload('q1', 'q2') : qianqianPayload('q3', 'q4');
    const html = '<html><body><script type="application/json" id="__NUXT_DATA__">'
      + payload + '</script></body></html>';
    return route.fulfill({status: 200, contentType: 'text/html', body: html});
  });
  for (const name of ['q1', 'q3']) {
    await second.route('https://duoduowallpaper.fp.ps.netease.com/file/' + name, route => route.fulfill({
      status: 200,
      contentType: 'image/jpeg',
      body: bigJpeg
    }));
  }
  for (const name of ['q2', 'q4']) {
    await second.route('https://duoduowallpaper.fp.ps.netease.com/file/' + name, route => route.fulfill({
      status: 200,
      contentType: 'video/mp4',
      body: Buffer.from([0, 0, 0, 16, 102, 116, 121, 112])
    }));
  }

  await second.route('https://wallhaven.cc/api/v1/search**', route => {
    const page = Number(new URL(route.request().url()).searchParams.get('page') || 1);
    const names = page === 1 ? ['h1', 'h2'] : ['h3', 'h4'];
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        meta: {seed: 'seed1', last_page: 3, current_page: page},
        data: names.map(name => ({id: name, path: 'https://w.wallhaven.cc/full/' + name + '.jpg'}))
      })
    });
  });
  for (const name of ['h1', 'h2', 'h3', 'h4']) {
    await second.route('https://w.wallhaven.cc/full/' + name + '.jpg', route => route.fulfill({
      status: 200,
      contentType: 'image/jpeg',
      path: path.join(root, 'docs/preview.jpg')
    }));
  }

  await second.click('#wallpaperBtn');
  await second.waitForFunction(() => document.documentElement.dataset.wallpaper === 'true');
  await second.click('#opacityBtn');
  await second.click('.source-btn[data-source="wallhaven"]');
  await second.waitForFunction(() => (document.documentElement.dataset.wallpaperSrc || '').startsWith('https://w.wallhaven.cc/'), null, {timeout: 15000});
  const whFirst = await second.evaluate(() => document.documentElement.dataset.wallpaperSrc);
  assert.match(whFirst, /wallhaven\.cc\/full\/h[1-4]\.jpg$/);
  await second.click('#wallpaperNext');
  await second.waitForFunction(previous => document.documentElement.dataset.wallpaperSrc !== previous, whFirst, {timeout: 8000});
  const whSecond = await second.evaluate(() => document.documentElement.dataset.wallpaperSrc);
  assert.notEqual(whSecond, whFirst);
  step('切换 Wallhaven 图源并翻页');

  await second.click('#favoriteBtn');
  await second.waitForFunction(() => document.getElementById('favoriteBtn').dataset.active === 'true');
  await second.click('#opacityBtn');
  await second.click('.source-btn[data-source="favorites"]');
  await second.waitForFunction(() => document.documentElement.dataset.wallpaper === 'true'
    && /wallhaven\.cc\/full\/h[1-4]\.jpg$/.test(document.documentElement.dataset.wallpaperSrc || ''), null, {timeout: 15000});
  await second.reload();
  await ready(second);
  await second.waitForFunction(() => document.documentElement.dataset.wallpaper === 'true'
    && /wallhaven\.cc\/full\/h[1-4]\.jpg$/.test(document.documentElement.dataset.wallpaperSrc || ''), null, {timeout: 15000});
  const favoriteCss = await second.evaluate(() => document.getElementById('wallpaper').style.getPropertyValue('--wallpaper-image'));
  assert.match(favoriteCss, /^url\("blob:/);
  step('收藏当前背景并在收藏图源里持久化');

  await second.click('#opacityBtn');
  await second.click('#manageFavoritesBtn');
  await second.waitForFunction(() => document.getElementById('favoritesModal').hidden === false, null, {timeout: 8000});
  await second.waitForFunction(() => document.querySelectorAll('.favorite-card').length === 1, null, {timeout: 8000});
  await second.evaluate(() => {
    const input = document.querySelector('.favorite-card input[data-role="tags"]');
    input.value = '风景, 测试';
    input.dispatchEvent(new Event('change', {bubbles: true}));
  });
  await second.waitForFunction(() => document.querySelectorAll('.favorite-card-tags .favorite-chip').length === 2, null, {timeout: 8000});
  const tagLabels = await second.evaluate(() => [...document.querySelectorAll('.favorite-tag')].map(node => node.textContent));
  assert.ok(tagLabels.includes('风景') && tagLabels.includes('测试'));
  await second.click('.favorite-tag[data-tag="__untagged__"]');
  await second.waitForFunction(() => document.querySelectorAll('.favorite-card').length === 0, null, {timeout: 8000});
  await second.click('.favorite-tag[data-tag=""]');
  await second.waitForFunction(() => document.querySelectorAll('.favorite-card').length === 1, null, {timeout: 8000});
  await second.click('#favoritesClose');
  await second.waitForFunction(() => document.getElementById('favoritesModal').hidden === true, null, {timeout: 8000});
  await second.click('#opacityBtn');
  await second.click('.source-btn[data-source="wallhaven"]');
  await second.waitForFunction(() => (document.documentElement.dataset.wallpaperSrc || '').startsWith('https://w.wallhaven.cc/'), null, {timeout: 15000});
  await second.click('#favoriteBtn');
  await second.waitForFunction(() => document.getElementById('favoriteBtn').dataset.active === 'true', null, {timeout: 8000});
  await second.click('#opacityBtn');
  await second.click('#manageFavoritesBtn');
  await second.waitForFunction(() => document.querySelectorAll('.favorite-card').length === 2, null, {timeout: 8000});
  await second.click('.favorite-card[data-tags=""] .favorite-card-suggest .favorite-chip[data-tag="风景"]');
  await second.waitForFunction(() => document.querySelectorAll('.favorite-card[data-tags="风景"]').length === 1, null, {timeout: 8000});
  await second.click('.favorite-card[data-tags="风景,测试"] .favorite-card-tags .favorite-chip[data-tag="测试"]');
  await second.waitForFunction(() => document.querySelectorAll('.favorite-card[data-tags="风景,测试"]').length === 0, null, {timeout: 8000});
  await second.click('#favoritesClose');
  await second.reload();
  await ready(second);
  await second.click('#opacityBtn');
  await second.waitForFunction(() => [...document.querySelectorAll('#favoriteTagSelect option')].map(option => option.value).includes('风景'), null, {timeout: 8000});
  step('收藏管理：打标签与按标签筛选');

  await second.click('.source-btn[data-source="qianqian"]');
  await second.waitForFunction(() => (document.documentElement.dataset.wallpaperSrc || '').includes('duoduowallpaper'), null, {timeout: 15000});
  await second.waitForTimeout(600);
  const qqFirst = await second.evaluate(() => document.documentElement.dataset.wallpaperSrc);
  assert.ok(/\/q[1-4]$/.test(qqFirst));
  let videoSeen = await second.evaluate(() => document.documentElement.dataset.wallpaperVideo === 'true');
  for (let attempt = 0; attempt < 2 && !videoSeen; attempt += 1) {
    await second.click('#wallpaperNext');
    await second.waitForTimeout(800);
    videoSeen = await second.evaluate(() => document.documentElement.dataset.wallpaperVideo === 'true');
  }
  assert.equal(videoSeen, true);
  const qqVideoSrc = await second.evaluate(() => document.getElementById('wallpaperVideo').getAttribute('src'));
  assert.ok(/\/q[24]$/.test(qqVideoSrc));
  await second.click('#wallpaperPrev');
  await second.waitForFunction(() => document.documentElement.dataset.wallpaperVideo === 'false', null, {timeout: 8000});
  const qqBackSrc = await second.evaluate(() => document.documentElement.dataset.wallpaperSrc);
  assert.ok(/\/q[13]$/.test(qqBackSrc));
  step('千千静态原图与动态视频');

  await second.click('#wallpaperNext');
  await second.waitForFunction(() => document.documentElement.dataset.wallpaperVideo === 'true', null, {timeout: 10000});
  await second.click('#favoriteBtn');
  await second.waitForFunction(() => document.getElementById('favoriteBtn').dataset.active === 'true', null, {timeout: 10000});
  await second.click('#opacityBtn');
  await second.click('.source-btn[data-source="favorites"]');
  await second.waitForTimeout(800);
  let favoriteVideoSeen = await second.evaluate(() => document.documentElement.dataset.wallpaperVideo === 'true');
  for (let attempt = 0; attempt < 2 && !favoriteVideoSeen; attempt += 1) {
    await second.click('#wallpaperNext');
    await second.waitForTimeout(800);
    favoriteVideoSeen = await second.evaluate(() => document.documentElement.dataset.wallpaperVideo === 'true');
  }
  assert.equal(favoriteVideoSeen, true);
  const favoriteVideoSrc = await second.evaluate(() => document.getElementById('wallpaperVideo').getAttribute('src'));
  assert.match(favoriteVideoSrc, /^blob:/);
  step('动态壁纸可收藏并播放');

  const createdGroup = await second.evaluate(async base => {
    const call = (fn, ...args) => new Promise((resolve, reject) => {
      fn(...args, result => {
        if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
        else resolve(result);
      });
    });
    const first = await call(chrome.tabs.create, {url: base + 'a', active: false});
    const secondTab = await call(chrome.tabs.create, {url: base + 'b', active: false});
    const groupId = await call(chrome.tabs.group, {tabIds: [first.id, secondTab.id]});
    await call(chrome.tabGroups.update, groupId, {title: 'AI监控', color: 'blue'});
    return {ids: [first.id, secondTab.id]};
  }, groupBase);
  await second.waitForFunction(() => new Promise(resolve => {
    chrome.storage.local.get('savedGroups', value => {
      resolve(Array.isArray(value.savedGroups) && value.savedGroups.some(group => group.title === 'AI监控'));
    });
  }), null, {timeout: 5000});
  step('打开过的命名标签组自动记录');

  await second.reload();
  await ready(second);
  await second.waitForSelector('#groups:not([hidden])');
  assert.equal((await second.textContent('#groups .group-name')).trim(), 'AI监控');
  await second.screenshot({path: path.join(resultsDir, 'groups.png'), fullPage: true});

  await second.evaluate(ids => new Promise((resolve, reject) => {
    chrome.tabs.remove(ids, () => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve();
    });
  }), createdGroup.ids);
  await second.reload();
  await ready(second);
  assert.equal(await second.locator('#groups').isVisible(), true);
  step('标签组关闭后磁贴仍然保留');

  const windowsBefore = await second.evaluate(() => new Promise(resolve => {
    chrome.windows.getAll({}, windows => resolve(windows.length));
  }));
  await second.getByRole('button', {name: '打开标签组 AI监控'}).click();
  await second.waitForFunction(() => new Promise(resolve => {
    chrome.storage.local.get('groupTabs', value => {
      resolve(Array.isArray(value.groupTabs?.['AI监控']) && value.groupTabs['AI监控'].length === 2);
    });
  }), null, {timeout: 5000});
  const groupTabIds = await second.evaluate(() => new Promise(resolve => {
    chrome.storage.local.get('groupTabs', value => resolve(value.groupTabs['AI监控']));
  }));
  assert.equal(await tabsExist(second, groupTabIds), true);
  assert.equal(await second.evaluate(() => new Promise(resolve => {
    chrome.windows.getAll({}, windows => resolve(windows.length));
  })), windowsBefore);

  await second.bringToFront();
  await second.getByRole('button', {name: '打开标签组 AI监控'}).click();
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.deepEqual(await second.evaluate(() => new Promise(resolve => {
    chrome.storage.local.get('groupTabs', value => resolve(value.groupTabs['AI监控']));
  })), groupTabIds);
  step('点击磁贴在当前窗口打开，重复点击不重复开');

  await second.evaluate(ids => new Promise(resolve => {
    chrome.tabs.remove(ids, () => resolve());
  }), groupTabIds);
  await second.bringToFront();
  await second.reload();
  await ready(second);
  await second.getByRole('button', {name: '移除标签组 AI监控'}).click();
  await second.waitForSelector('#groups', {state: 'hidden'});
  step('移除标签组磁贴');

  assert.deepEqual(pageErrors, [], '页面不应有脚本错误');
  report.ok = true;
  report.finishedAt = new Date().toISOString();
  await writeFile(path.join(resultsDir, 'e2e.json'), JSON.stringify(report, null, 2));
  process.stdout.write('\nE2E 通过：' + report.steps.length + ' 个场景\n');
} catch (error) {
  report.ok = false;
  report.error = error?.stack || String(error);
  report.pageErrors = pageErrors;
  await writeFile(path.join(resultsDir, 'e2e.json'), JSON.stringify(report, null, 2));
  process.stderr.write('\nE2E 失败：' + (error?.message || error) + '\n');
  process.exitCode = 1;
} finally {
  await context?.close();
  await new Promise(resolve => groupServer.close(resolve));
  await rm(profile, {recursive: true, force: true}).catch(() => {});
}
