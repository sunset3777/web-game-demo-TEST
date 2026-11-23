// 因果對照表的防漏測試，以及作廢因果的存檔清理。
// 執行期查不到種類時仍預設「恩」（免得舊存檔壞掉），所以漏列不會報錯；改由這裡在測試時抓出來。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { karmaData } from "../src/data/karma.js";
import { save } from "../src/systems/save.js";
import { state } from "../src/systems/state.js";

const sourceDir = fileURLToPath(new URL("../src", import.meta.url));
function listSourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) return listSourceFiles(fullPath);
    return /\.(js|jsx)$/.test(entry.name) ? [fullPath] : [];
  });
}

test("程式裡每一個寫死的 addKarma id 都在 data/karma.js 的對照表上（沒有自己給種類的才需要）", () => {
  const missing = [];
  for (const file of listSourceFiles(sourceDir)) {
    const source = fs.readFileSync(file, "utf8");
    // addKarma("id", "文字", "輕重") 或 addKarma("id", "文字", "輕重", "種類")；只檢查第一個參數是寫死字串、而且沒給種類的呼叫
    for (const match of source.matchAll(/addKarma\(\s*"([^"]+)"\s*,\s*(?:"[^"]*"|`[^`]*`)\s*,\s*"[^"]*"\s*(,\s*"[^"]*"\s*)?\)/g)) {
      const [, id, explicitKind] = match;
      if (!explicitKind && !karmaData.kindById[id]) missing.push(`${path.relative(sourceDir, file)}：${id}`);
    }
  }
  assert.deepEqual(missing, [], "這些因果沒在 data/karma.js 列出種類（會被當成「恩」）：\n" + missing.join("\n"));
});

test("作廢的因果不會再被記，也不會跟對照表重複", () => {
  for (const file of listSourceFiles(sourceDir)) {
    const source = fs.readFileSync(file, "utf8");
    for (const retiredId of karmaData.retiredIds) {
      assert.ok(!source.includes(`addKarma("${retiredId}"`), `${path.relative(sourceDir, file)} 還在記作廢的因果「${retiredId}」`);
    }
  }
  for (const retiredId of karmaData.retiredIds) assert.equal(karmaData.kindById[retiredId], undefined, `${retiredId} 不該還在對照表上`);
});

test("舊存檔載入時移除作廢的因果「斬妖狼」（了結與否都移除），其他因果不動；重複載入結果一樣", () => {
  const oldSave = state.create("舊檔修士");
  oldSave.karma = [
    { id: "斬妖狼", text: "斬一頭妖狼", weight: "小", born: 3, done: false },
    { id: "救山道老者", text: "於山道救一老者", weight: "中", born: 5, done: false },
    { id: "斬妖狼", text: "斬一頭妖狼", weight: "小", born: 9, done: true, ending: "淡去" }
  ];
  const loaded = save.migrate(JSON.parse(JSON.stringify(oldSave)));
  assert.deepEqual(loaded.karma.map(entry => entry.id), ["救山道老者"]);
  assert.equal(loaded.karma[0].kind, "恩");
  const loadedAgain = save.migrate(JSON.parse(JSON.stringify(loaded)));
  assert.deepEqual(loadedAgain.karma, loaded.karma, "冪等：再載入一次不會再改");
});
