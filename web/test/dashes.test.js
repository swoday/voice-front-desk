import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const skipDir = new Set(["node_modules", "dist"]);
const skipExt = new Set([".mp3", ".wav", ".ogg", ".png", ".woff2"]);

function filesIn(dir, out) {
  for (const name of readdirSync(dir)) {
    if (skipDir.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) filesIn(path, out);
    else out.push(path);
  }
}

test("public site files do not use em or en dashes", () => {
  const files = [];
  filesIn(root, outFiles(files));
  const bad = [];
  for (const file of files) {
    if (skipExt.has(file.slice(file.lastIndexOf(".")))) continue;
    const text = readFileSync(file, "utf8");
    if (/[\u2013\u2014]/.test(text)) bad.push(file);
  }
  assert.deepEqual(bad, []);
});

test("public site files do not use banned names", () => {
  const banned = [
    ["C", "A", "I", "C"].join(""),
    ["Math", "Works"].join(""),
    ["Du", "y"].join(""),
    ["Ngu", "yen"].join(""),
  ];
  const joined = ["fo", "rge"].join("");
  const files = [];
  filesIn(root, outFiles(files));
  const bad = [];
  for (const file of files) {
    if (skipExt.has(file.slice(file.lastIndexOf(".")))) continue;
    if (file.endsWith("package-lock.json")) continue;
    const text = readFileSync(file, "utf8");
    if (banned.some((word) => text.includes(word))) bad.push(file);
    if (new RegExp("\\b" + joined + "\\b", "i").test(text)) bad.push(file);
  }
  assert.deepEqual(bad, []);
});

function outFiles(files) {
  return files;
}
