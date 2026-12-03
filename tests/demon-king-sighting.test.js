// 遠遠望見妖王（11/23 定）的規則測試：跟撞見同一次擲骰分段、一次遊歷最多一次、第二次以後只有一行、
// 不給線索、「見過妖王」旗標不跨世、見過之後撞見時徵兆多一句。數值都從 numbers.js 讀。
import { test } from "node:test";
import assert from "node:assert/strict";
import { installMemoryStorage } from "./helpers/memoryStorage.js";
import { withSeededRandom } from "./helpers/seededRandom.js";
import { createGame } from "../src/game/controller.js";
import { marks } from "../src/data/marks.js";
import { numbers } from "../src/data/numbers.js";
import { eventsData } from "../src/data/events.js";
import { travel } from "../src/systems/travel.js";
import { events } from "../src/systems/events.js";
import { state } from "../src/systems/state.js";

const demonKing = numbers.risk.遊歷.demonKing;

function startCultivatingLife(name = "遠望測試") {
  installMemoryStorage();
  return withSeededRandom(11, () => {
    const game = createGame(() => {});
    game.newLife(name); game.chooseAim(marks.aims[0].id); game.takeTest(); game.chooseAwakening(0);
    game.s.notice = null; game.s.queue = []; game.s.current = null;
    return game;
  });
}
const encounterChanceOf = gameState => numbers.risk.遊歷.deadly[Math.min(gameState.realmIndex, numbers.risk.遊歷.deadly.length - 1)];
// 跑一季遊歷：第一個亂數（妖王那一次擲骰）用指定值，之後的亂數都給 0.999（不觸發其他遇險、秘境、被劫）
function travelOneSeason(gameState, firstRoll, trip = {}) {
  const originalRandom = Math.random;
  let isFirst = true;
  Math.random = () => { if (isFirst) { isFirst = false; return firstRoll; } return 0.999; };
  try {
    const out = [];
    const bonuses = state.bonuses(gameState);
    const result = travel.runTravelSeason(gameState, out, bonuses, 1, trip);
    return { result, out };
  } finally { Math.random = originalRandom; }
}
const queuedIds = gameState => gameState.queue.map(item => item.id);

test("同一次擲骰分段：[0, 撞見率) 撞見、[撞見率, 1.7×撞見率) 遠望，其餘都沒有，兩者互斥", () => {
  const game = startCultivatingLife();
  const encounterChance = encounterChanceOf(game.s);
  const sightingEnd = encounterChance * (1 + demonKing.sightingMultiplier);
  const cases = [
    [0, "撞見"], [encounterChance * 0.999, "撞見"],
    [encounterChance, "遠望"], [sightingEnd * 0.999, "遠望"],
    [sightingEnd, "沒有"], [0.5, "沒有"]
  ];
  for (const [roll, expected] of cases) {
    game.s.queue = []; delete game.s.flags.見過妖王;
    const { result } = travelOneSeason(game.s, roll);
    const ids = queuedIds(game.s);
    const actual = result.hasSensedDemonKing ? "撞見" : ids.includes("遠望妖王") ? "遠望" : "沒有";
    assert.equal(actual, expected, `擲出 ${roll}`);
    assert.ok(!(ids.includes("妖王徵兆") && ids.includes("遠望妖王")), "撞見和遠望不會同時發生");
  }
});

test("遠望不中斷遊歷，一次遊歷最多一次；新的一次遊歷才可能再望見", () => {
  const game = startCultivatingLife();
  const sightingRoll = encounterChanceOf(game.s) * 1.2;
  const trip = {};
  const first = travelOneSeason(game.s, sightingRoll, trip);
  assert.equal(first.result.hasSensedDemonKing, undefined, "遠望不會讓遊歷停下來");
  assert.equal(first.result.died, false);
  assert.deepEqual(queuedIds(game.s), ["遠望妖王"]);
  // 同一次遊歷的下一季又擲到遠望那一段：不再有任何遠望（連短句也沒有）
  const second = travelOneSeason(game.s, sightingRoll, trip);
  assert.deepEqual(queuedIds(game.s), ["遠望妖王"]);
  assert.ok(!second.out.includes(eventsData.demonKingSighting.repeatLine));
  // 新的一次遊歷：已經見過，只多一行
  const nextTrip = travelOneSeason(game.s, sightingRoll, {});
  assert.ok(nextTrip.out.includes(eventsData.demonKingSighting.repeatLine));
  assert.deepEqual(queuedIds(game.s), ["遠望妖王"], "第二次以後沒有事件、沒有選項");
});

test("第一次遠望的事件：開頭＋固定一句徵兆、三個選項只推穩躁；不給線索、不記因果、不寫筆記", () => {
  const game = startCultivatingLife();
  const gameState = game.s;
  travelOneSeason(gameState, encounterChanceOf(gameState) * 1.2);
  const event = events.find("遠望妖王");
  const text = events.text(gameState, event);
  assert.ok(text.startsWith(eventsData.demonKingSighting.opening));
  assert.ok(eventsData.demonKingSighting.signs.some(sign => text.endsWith(sign)));
  assert.equal(events.text(gameState, event), text, "重繪時徵兆那句不會換");
  const before = { clues: travel.countDemonKingClues(gameState), karma: gameState.karma.length, notes: gameState.notes.length, injury: gameState.injury };
  const temperShiftOf = label => {
    gameState.tend.穩躁 = 0;
    const optionIndex = events.choices(gameState, event).findIndex(option => option.label === label);
    events.resolve(gameState, event, optionIndex);
    return gameState.tend.穩躁;
  };
  assert.equal(temperShiftOf("伏低身子，看到牠走遠"), -5);
  assert.equal(temperShiftOf("立刻轉身下山"), 0);
  assert.equal(temperShiftOf("想再靠近一點看清楚"), 5);
  assert.equal(travel.countDemonKingClues(gameState), before.clues, "不算妖王線索");
  assert.equal(gameState.karma.length, before.karma, "不記因果");
  assert.equal(gameState.notes.length, before.notes, "不寫筆記");
  assert.equal(gameState.injury, before.injury, "不受傷");
  assert.ok(!gameState.queue.some(item => item.id === "妖王徵兆"), "不會接到冒險一探");
});

test("見過妖王之後真的撞見：徵兆前多一句；旗標只在這一世", () => {
  const game = startCultivatingLife("前一世");
  const omenEvent = events.find("妖王徵兆");
  assert.ok(!events.text(game.s, omenEvent).startsWith(eventsData.demonKingSighting.omenPrefix));
  travelOneSeason(game.s, encounterChanceOf(game.s) * 1.2);
  assert.equal(game.s.flags.見過妖王, true);
  assert.ok(events.text(game.s, omenEvent).startsWith(eventsData.demonKingSighting.omenPrefix));
  game.retire(); game.ui.picks = []; game.bequeath();
  const nextLife = startCultivatingLife("下一世");
  assert.equal(nextLife.s.flags.見過妖王, undefined, "新的一世旗標從空的開始");
});
