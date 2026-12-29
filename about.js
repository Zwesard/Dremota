const defaults = { enabled: true, minutes: 3, keepPinned: false, keepAudible: false, keepOffline: true };
const checks = ["enabled", "keepPinned", "keepAudible", "keepOffline"];
const byId = id => document.getElementById(id);

function showStatus(text) {
  byId("status").textContent = text;
}
async function save(values) {
  try {
    await browser.storage.local.set(values);
    showStatus("Сохранено.");
  } catch {
    showStatus("Не удалось сохранить настройки.");
  }
}
async function init() {
  try {
    const settings = await browser.storage.local.get(defaults);
    byId("version").textContent = "Версия " + browser.runtime.getManifest().version;
    byId("minutes").value = settings.minutes;
    byId("minutes").onchange = () => {
      const minutes = Math.min(1440, Math.max(1, Math.round(Number(byId("minutes").value)) || defaults.minutes));
      byId("minutes").value = minutes;
      save({ minutes });
    };
    for (const key of checks) {
      byId(key).checked = settings[key];
      byId(key).onchange = () => save({ [key]: byId(key).checked });
    }
  } catch {
    showStatus("Не удалось загрузить настройки.");
  }
}
init();
