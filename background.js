const DEFAULTS = {
  enabled: true,
  minutes: 3,
  keepPinned: false,
  keepAudible: false,
  keepOffline: true,
  sites: []
};
const KEEP = "keep";

const getSettings = () => browser.storage.local.get(DEFAULTS);

function hostOf(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.hostname : "";
  } catch {
    return "";
  }
}

// Отметка хранится в сессии вкладки и переживает перезапуск Firefox
const isKept = async (id) => (await browser.sessions.getTabValue(id, KEEP)) === true;

async function setKept(id, value) {
  if (value) await browser.sessions.setTabValue(id, KEEP, true);
  else await browser.sessions.removeTabValue(id, KEEP);
}

// Временная защита: "hour" на час, "session" до перезапуска, null снимает защиту.
const HOUR = 3600000;
const sessionList = async () => (await browser.storage.session.get({ temp: [] })).temp;

async function tempState(id) {
  if ((await sessionList()).includes(id)) return "до перезапуска";
  const until = await browser.sessions.getTabValue(id, "until");
  if (until > Date.now()) return `ещё ${Math.ceil((until - Date.now()) / 60000)} мин`;
  return null;
}

async function setTemp(id, mode) {
  const list = (await sessionList()).filter((x) => x !== id);
  if (mode === "session") list.push(id);
  await browser.storage.session.set({ temp: list });
  if (mode === "hour") await browser.sessions.setTabValue(id, "until", Date.now() + HOUR);
  else await browser.sessions.removeTabValue(id, "until");
}

async function discardTab(id) {
  await browser.tabs.discard(id);
  return (await browser.tabs.get(id)).discarded;
}

// Причина пропуска вкладки. Если причины нет, вкладку можно выгрузить.
async function protection(tab, s) {
  if (tab.active) return "открыта сейчас";
  if (await isKept(tab.id)) return "отмечена вами";
  const temp = await tempState(tab.id);
  if (temp) return "защищена " + temp;
  if (s.sites.includes(hostOf(tab.url))) return "сайт в списке";
  if (s.keepPinned && tab.pinned) return "закреплена";
  if (s.keepAudible && tab.audible) return "играет звук";
  return null;
}

// ignoreTimer = true для кнопки «Выгрузить сейчас»
async function sweep(ignoreTimer = false) {
  const s = await getSettings();
  // Без сети выгруженную страницу будет нечем загрузить обратно
  if (!ignoreTimer && s.keepOffline && !navigator.onLine) return;
  const limit = Date.now() - s.minutes * 60000;
  let done = 0;
  let failed = 0;
  let error = "";
  const skipped = {};
  for (const tab of await browser.tabs.query({ discarded: false })) {
    if (!ignoreTimer && tab.lastAccessed > limit) continue;
    try {
      const reason = await protection(tab, s);
      if (reason) {
        skipped[reason] = (skipped[reason] || 0) + 1;
        continue;
      }
      // Firefox может отказать без ошибки, поэтому результат перепроверяется
      if (await discardTab(tab.id)) done++;
      else failed++;
    } catch (e) {
      failed++;
      error = e.message;
      console.warn("Не удалось выгрузить вкладку", tab.id, e);
    }
  }
  return { done, failed, skipped, error };
}

browser.alarms.create("sweep", { periodInMinutes: 1 });
browser.alarms.onAlarm.addListener(async () => {
  if ((await getSettings()).enabled) await sweep();
});

browser.runtime.onMessage.addListener((msg) => {
  if (msg.type === "list") {
    return (async () => {
      const s = await getSettings();
      const tabs = await browser.tabs.query({ currentWindow: true });
      return Promise.all(tabs.map(async (t) => ({
        id: t.id,
        title: t.title || t.url,
        host: hostOf(t.url),
        discarded: t.discarded,
        pinned: t.pinned,
        audible: t.audible,
        kept: await isKept(t.id),
        temp: await tempState(t.id),
        reason: await protection(t, s)
      })));
    })();
  }
  if (msg.type === "temp") return setTemp(msg.id, msg.mode);
  if (msg.type === "keep") return setKept(msg.id, msg.value);
  if (msg.type === "sweep") return sweep(true);
});

// Счётчик спящих вкладок на значке (по всем окнам)
async function updateBadge() {
  const n = (await browser.tabs.query({ discarded: true })).length;
  await browser.action.setBadgeText({ text: n ? String(n) : "" });
}

browser.action.setBadgeBackgroundColor({ color: "#0f8a74" });
browser.tabs.onUpdated.addListener(updateBadge, { properties: ["discarded"] });
browser.tabs.onCreated.addListener(updateBadge);
// В момент события закрытая вкладка ещё может быть в списке
browser.tabs.onRemoved.addListener(() => setTimeout(updateBadge, 200));
browser.runtime.onStartup.addListener(updateBadge);
updateBadge();

// Ручная выгрузка одной вкладки: защита здесь не действует, это прямая команда
async function unloadOne(tab) {
  if (tab.active) {
    // Открытую вкладку выгрузить нельзя, поэтому сначала переключаемся
    const others = (await browser.tabs.query({ windowId: tab.windowId }))
      .filter((t) => t.id !== tab.id && !t.hidden)
      .sort((a, b) => a.discarded - b.discarded || b.lastAccessed - a.lastAccessed);
    if (others.length) await browser.tabs.update(others[0].id, { active: true });
    else await browser.tabs.create({ windowId: tab.windowId });
  }
  await discardTab(tab.id);
  await updateBadge();
}

// Пункты в меню по правому клику на вкладке
browser.runtime.onInstalled.addListener(async () => {
  await browser.menus.removeAll();
  browser.menus.create({
    id: "unload",
    title: "Выгрузить эту вкладку",
    contexts: ["tab"]
  });
  for (const [id, title] of [
    ["hour", "Не выгружать 1 час"],
    ["session", "Не выгружать до перезапуска"],
    ["off", "Снять временную защиту"]
  ]) {
    browser.menus.create({ id, title, contexts: ["tab"] });
  }
  browser.menus.create({
    id: "keep",
    type: "checkbox",
    title: "Не выгружать эту вкладку",
    contexts: ["tab"]
  });
});

browser.menus.onShown.addListener(async (info, tab) => {
  if (!info.contexts.includes("tab")) return;
  await browser.menus.update("keep", { checked: await isKept(tab.id) });
  browser.menus.refresh();
});

browser.menus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "unload") return unloadOne(tab);
  if (["hour", "session", "off"].includes(info.menuItemId)) return setTemp(tab.id, info.menuItemId);
  if (info.menuItemId === "keep") return setKept(tab.id, info.checked);
});
