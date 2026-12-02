const MAX_GROUPS = 30;
const MAX_TABS_PER_GROUP = 200;
const SAVE_DEBOUNCE_MS = 350;

function isSupportedUrl(url) {
  try {
    const protocol = new URL(url).protocol;
    return protocol === 'http:' || protocol === 'https:' || protocol === 'file:';
  } catch {
    return false;
  }
}

async function captureGroup(groupId) {
  let group;
  try {
    group = await chrome.tabGroups.get(groupId);
  } catch {
    return;
  }
  const title = (group.title ?? '').trim();
  if (!title) return;

  let tabs = [];
  try {
    tabs = await chrome.tabs.query({groupId});
  } catch {
    return;
  }
  const items = tabs
    .filter(tab => tab.url && isSupportedUrl(tab.url))
    .slice(0, MAX_TABS_PER_GROUP)
    .map(tab => ({title: tab.title || '', url: tab.url}));
  if (!items.length) return;

  const stored = await chrome.storage.local.get('savedGroups');
  const groups = Array.isArray(stored.savedGroups) ? stored.savedGroups : [];
  const next = groups.filter(entry => entry && entry.title !== title);
  next.unshift({title, color: group.color || 'blue', tabs: items, updatedAt: Date.now()});
  await chrome.storage.local.set({savedGroups: next.slice(0, MAX_GROUPS)});
}

let saveTimer;
function scheduleCapture() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    let groups = [];
    try {
      groups = await chrome.tabGroups.query({});
    } catch {
      return;
    }
    for (const group of groups) {
      if ((group.title ?? '').trim()) await captureGroup(group.id);
    }
  }, SAVE_DEBOUNCE_MS);
}

chrome.runtime.onInstalled.addListener(scheduleCapture);
chrome.runtime.onStartup.addListener(scheduleCapture);
chrome.tabGroups.onCreated.addListener(scheduleCapture);
chrome.tabGroups.onUpdated.addListener(scheduleCapture);
chrome.tabs.onCreated.addListener(scheduleCapture);
chrome.tabs.onUpdated.addListener(scheduleCapture);
chrome.tabs.onRemoved.addListener(scheduleCapture);
chrome.tabs.onAttached.addListener(scheduleCapture);
chrome.tabs.onDetached.addListener(scheduleCapture);

chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({url: chrome.runtime.getURL('newtab.html')});
});
