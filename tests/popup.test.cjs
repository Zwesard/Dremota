const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

class Element {
  constructor(tag) {
    this.tag = tag;
    this.children = [];
    this.attributes = {};
    this.dataset = {};
    this.value = "";
  }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this.attributes[name] = value; }
}

async function setup() {
  const html = read("popup.html");
  const ids = new Map([...html.matchAll(/\bid="([^"]+)"/g)]
    .map((match) => [match[1], new Element(match[1])]));
  const filters = ["all", "awake", "asleep", "protected"].map((filter) => {
    const element = new Element("button");
    element.dataset.filter = filter;
    return element;
  });
  const tabs = [
    { id: 1, title: "Очень длинное название вкладки", host: "example.org", kept: true, discarded: false },
    { id: 2, title: "Новости", host: "news.example", discarded: true }
  ];
  let settings = { enabled: true, minutes: 3, keepPinned: false, keepAudible: false, keepOffline: true, sites: [] };
  const browser = {
    storage: { local: {
      get: async () => ({ ...settings }),
      set: async (values) => { settings = { ...settings, ...values }; }
    } },
    runtime: {
      getManifest: () => ({ version: "1.19" }),
      sendMessage: async (message) => {
        if (message.type === "list") return tabs.map((tab) => ({ ...tab }));
        const tab = tabs.find((item) => item.id === message.id);
        if (message.type === "keep" && tab) tab.kept = message.value;
        if (message.type === "temp" && tab) tab.temp = message.mode === "hour" ? "ещё 60 мин" : null;
        if (message.type === "sweep") return { done: 0, failed: 0, skipped: {} };
      }
    }
  };
  const document = {
    getElementById(id) { assert.ok(ids.has(id), "Missing element: " + id); return ids.get(id); },
    createElement: (tag) => new Element(tag),
    createElementNS: (_, tag) => new Element(tag),
    querySelectorAll: () => filters
  };
  const context = vm.createContext({ document, browser, setTimeout, clearTimeout });
  await vm.runInContext(read("popup.js"), context);
  return { ids, filters, tabs, getSettings: () => settings };
}

test("обзор, поиск и фильтры", async () => {
  const { ids, filters } = await setup();
  assert.equal(ids.get("total").textContent, 2);
  assert.equal(ids.get("asleep").textContent, 1);
  filters[2].onclick();
  assert.equal(ids.get("tabs").children.length, 1);
  filters[3].onclick();
  assert.equal(ids.get("tabs").children.length, 1);
  filters[0].onclick();
  ids.get("search").value = "новости";
  ids.get("search").oninput();
  assert.equal(ids.get("tabs").children.length, 1);
});

test("действия остаются доступны под названием", async () => {
  const { ids, tabs } = await setup();
  const row = ids.get("tabs").children[0];
  assert.equal(row.children.length, 2);
  const [title, bottom] = row.children[1].children;
  assert.equal(title.className, "tab-title");
  assert.equal(bottom.className, "tab-bottom");
  assert.equal(bottom.children[1].className, "tab-actions");
  row.children[0].checked = false;
  await row.children[0].onchange();
  assert.equal(tabs[0].kept, false);
});

test("компактная ширина и сжатие длинных строк", () => {
  const css = read("popup.css");
  assert.match(css, /body\s*\{[^}]*\bwidth:\s*300px\s*;/);
  assert.doesNotMatch(css, /html\s*\{[^}]*\bwidth\s*:/);
  assert.match(read("popup.html"), /^<!DOCTYPE html>/i);
  assert.doesNotMatch(css, /100vw/);
  assert.match(css, /repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /\.tab-title\s*\{[^}]*text-overflow:\s*ellipsis/);
  assert.match(css, /grid-template-columns:\s*16px\s+minmax\(0,\s*1fr\)/);
});
