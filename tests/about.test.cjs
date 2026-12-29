const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

class Element {
  constructor() { this.children = []; this.textContent = ""; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this[name] = value; }
}

test("настройки перенесены, список сайтов остаётся в окне", () => {
  const popup = read("popup.html");
  const about = read("about.html");
  for (const id of ["minutes", "keepPinned", "keepAudible", "keepOffline"]) {
    assert.doesNotMatch(popup, new RegExp('id="' + id + '"'));
    assert.match(about, new RegExp('id="' + id + '"'));
  }
  assert.match(popup, /id="sites"/);
  assert.doesNotMatch(about, /id="sites"/);
  assert.match(popup, /href="about.html"[^>]*>О расширении и настройках/);
});

test("настройки страницы сохраняются", async () => {
  const elements = new Map([...read("about.html").matchAll(/\bid="([^"]+)"/g)]
    .map(match => [match[1], new Element()]));
  let settings = { enabled: true, minutes: 3, keepPinned: false, keepAudible: false,
    keepOffline: true, sites: ["example.org"] };
  const browser = {
    runtime: { getManifest: () => ({ version: "1.22" }) },
    storage: {
      local: {
        get: async () => ({ ...settings }),
        set: async values => { settings = { ...settings, ...values }; }
      }
    }
  };
  const document = {
    getElementById: id => elements.get(id),
    createElement: () => new Element()
  };
  await vm.runInNewContext(read("about.js"), { browser, document, setTimeout, clearTimeout });
  elements.get("minutes").value = 12;
  elements.get("minutes").onchange();
  assert.equal(settings.minutes, 12);
  assert.deepEqual(settings.sites, ["example.org"]);
});
