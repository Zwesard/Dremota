const $ = (id) => document.getElementById(id);
const DEFAULTS = {
  enabled: true, minutes: 3, keepPinned: false,
  keepAudible: false, keepOffline: true, sites: []
};
let tabs = [];
let settings = { ...DEFAULTS };
let filter = "all";
let refreshId = 0;
let clearTimer;

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(ns, "use");
  use.setAttribute("href", "#i-" + name);
  svg.append(use);
  return svg;
}

function message(text) {
  $("status").textContent = text;
  $("status").hidden = !text;
}

async function perform(action) {
  try {
    await action();
  } catch (error) {
    message("Ошибка: " + (error.message || String(error)));
  }
}

function protectionReason(tab) {
  if (tab.kept) return "Отмечена вами";
  if (tab.temp) return "Защита: " + tab.temp;
  if (tab.host && settings.sites.includes(tab.host)) return "Сайт в списке";
  if (settings.keepPinned && tab.pinned) return "Закреплена";
  if (settings.keepAudible && tab.audible) return "Играет звук";
  return "";
}

function renderTabs() {
  const query = $("search").value.trim().toLocaleLowerCase("ru");
  const found = tabs.filter((tab) => {
    const matchesText = ((tab.title || "") + " " + tab.host)
      .toLocaleLowerCase("ru").includes(query);
    const matchesFilter = filter === "all" ||
      (filter === "awake" && !tab.discarded) ||
      (filter === "asleep" && tab.discarded) ||
      (filter === "protected" && Boolean(protectionReason(tab)));
    return matchesText && matchesFilter;
  });

  $("tabs").replaceChildren(...found.map((tab) => {
    const keep = el("input", {
      type: "checkbox", checked: tab.kept, title: "Не выгружать эту вкладку"
    });
    keep.setAttribute("aria-label", "Не выгружать: " + tab.title);
    keep.onchange = () => perform(async () => {
      await browser.runtime.sendMessage({ type: "keep", id: tab.id, value: keep.checked });
      await refresh();
    });

    const reason = protectionReason(tab);
    const active = tab.reason === "открыта сейчас";
    const state = tab.discarded ? "Спит" : active ? "Активна" : "Не спит";
    const badge = el("span", {
      className: "state" + (tab.discarded ? " sleep" : active ? " neutral" : ""),
      textContent: state,
      title: reason || (active ? "Открыта сейчас" : "Ожидает выгрузки")
    });
    const meta = el("div", { className: "tab-meta" }, badge);
    if (reason || tab.host) {
      const description = reason || tab.host;
      meta.append(el("span", { className: "tab-host", textContent: description, title: description }));
    }
    const info = el("div", { className: "tab-info" },
      el("span", { className: "tab-title", textContent: tab.title, title: tab.title }));

    const actions = el("div", { className: "tab-actions" });
    const tempLabel = tab.temp ? "Снять временную защиту" : "Не выгружать 1 час";
    const temp = el("button", {
      type: "button", title: tempLabel, ariaLabel: tempLabel + ": " + tab.title
    });
    if (tab.temp) temp.textContent = "Снять";
    else temp.append(icon("clock"));
    temp.onclick = () => perform(async () => {
      await browser.runtime.sendMessage({
        type: "temp", id: tab.id, mode: tab.temp ? "off" : "hour"
      });
      await refresh();
    });
    actions.append(temp);
    if (tab.host && !settings.sites.includes(tab.host)) {
      const site = el("button", {
        type: "button", title: "Защитить сайт " + tab.host,
        ariaLabel: "Защитить сайт " + tab.host
      }, icon("site"));
      site.onclick = () => perform(() => saveSites([...settings.sites, tab.host]));
      actions.append(site);
    }
    info.append(el("div", { className: "tab-bottom" }, meta, actions));
    return el("li", { className: "tab-row" }, keep, info);
  }));
  $("empty").hidden = found.length > 0;
  $("count").textContent = query || filter !== "all"
    ? "Показано " + found.length + " из " + tabs.length
    : tabs.length + " в окне";
}

function renderSites() {
  $("siteCount").textContent = settings.sites.length;
  $("clearSites").hidden = !settings.sites.length;
  $("sites").replaceChildren(...settings.sites.map((host) => {
    const remove = el("button", { type: "button", textContent: "Убрать" });
    remove.onclick = () => perform(() => saveSites(settings.sites.filter((h) => h !== host)));
    return el("li", { className: "site-row" }, el("span", { textContent: host }), remove);
  }));
}

async function saveSites(sites) {
  await browser.storage.local.set({ sites: [...new Set(sites)] });
  await refresh();
}

async function refresh() {
  const id = ++refreshId;
  const [nextSettings, nextTabs] = await Promise.all([
    browser.storage.local.get(DEFAULTS),
    browser.runtime.sendMessage({ type: "list" })
  ]);
  if (id !== refreshId) return;
  settings = nextSettings;
  tabs = nextTabs;
  const asleep = tabs.filter((tab) => tab.discarded).length;
  $("total").textContent = tabs.length;
  $("awake").textContent = tabs.length - asleep;
  $("asleep").textContent = asleep;
  renderTabs();
  renderSites();
}

async function init() {
  const initial = await browser.storage.local.get(DEFAULTS);
  for (const key of ["enabled", "keepPinned", "keepAudible", "keepOffline"]) {
    $(key).checked = initial[key];
    $(key).onchange = () => perform(async () => {
      await browser.storage.local.set({ [key]: $(key).checked });
      await refresh();
    });
  }
  $("minutes").value = initial.minutes;
  $("minutes").onchange = () => perform(async () => {
    const value = Math.min(1440, Math.max(1, Math.round(+$("minutes").value) || DEFAULTS.minutes));
    $("minutes").value = value;
    await browser.storage.local.set({ minutes: value });
  });
  $("version").textContent = "Версия " + browser.runtime.getManifest().version;
  $("search").oninput = renderTabs;
  for (const button of document.querySelectorAll("[data-filter]")) {
    button.onclick = () => {
      filter = button.dataset.filter;
      for (const item of document.querySelectorAll("[data-filter]")) {
        item.setAttribute("aria-pressed", String(item === button));
      }
      renderTabs();
    };
  }
  $("clearSites").onclick = () => perform(async () => {
    const button = $("clearSites");
    if (button.textContent !== "Точно очистить?") {
      button.textContent = "Точно очистить?";
      clearTimeout(clearTimer);
      clearTimer = setTimeout(() => { button.textContent = "Очистить список"; }, 4000);
      return;
    }
    clearTimeout(clearTimer);
    button.textContent = "Очистить список";
    await saveSites([]);
  });
  $("sweep").onclick = () => perform(async () => {
    const button = $("sweep");
    button.disabled = true;
    message("Выгружаю…");
    try {
      const result = await browser.runtime.sendMessage({ type: "sweep" });
      await refresh();
      const skipped = Object.entries(result.skipped).map(([reason, n]) => reason + ": " + n).join(", ");
      message("Выгружено: " + result.done + ". Отказов: " + result.failed +
        (skipped ? ". Пропущено — " + skipped : "") +
        (result.error ? ". " + result.error : ""));
    } finally {
      button.disabled = false;
    }
  });
  await refresh();
}

perform(init);
