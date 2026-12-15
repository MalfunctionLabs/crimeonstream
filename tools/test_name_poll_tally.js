#!/usr/bin/env node
/** Tie-break tests for world naming poll close logic. */
const assert = require("assert");
const { decideWinner } = require("../js/name-poll-tally.js");

function testMostVotesWins() {
  const votes = {
    a: { choice: "san-veyra", at: "2026-12-15T10:00:00-07:00" },
    b: { choice: "san-veyra", at: "2026-12-15T11:00:00-07:00" },
    c: { choice: "redhaven", at: "2026-12-15T12:00:00-07:00" },
  };
  const out = decideWinner(votes, ["san-veyra", "redhaven"]);
  assert.strictEqual(out.result, "san-veyra");
  assert.strictEqual(out.status, "decided");
  assert.strictEqual(out.tally["san-veyra"], 2);
}

function testExactTieFirstToFinalCountWins() {
  // Both end at 2. Redhaven hits 2 first (20:00), San Veyra hits 2 later (21:00).
  const votes = {
    a: { choice: "redhaven", at: "2026-12-15T18:00:00-07:00" },
    b: { choice: "san-veyra", at: "2026-12-15T18:30:00-07:00" },
    c: { choice: "redhaven", at: "2026-12-15T20:00:00-07:00" }, // redhaven → 2
    d: { choice: "san-veyra", at: "2026-12-15T21:00:00-07:00" }, // san-veyra → 2 later
  };
  const out = decideWinner(votes, ["san-veyra", "redhaven", "calder-bay"]);
  assert.strictEqual(out.tally["redhaven"], 2);
  assert.strictEqual(out.tally["san-veyra"], 2);
  assert.strictEqual(out.result, "redhaven", "tie → first to reach final count");
  assert.strictEqual(out.tieBreak, "reached_final_count_first");
}

function testVoteChangeMovesTimestamp() {
  // a starts on redhaven, switches to san-veyra late — san-veyra reaches 2 after redhaven did.
  const votes = {
    a: { choice: "san-veyra", at: "2026-12-15T22:00:00-07:00" }, // changed
    b: { choice: "redhaven", at: "2026-12-15T18:00:00-07:00" },
    c: { choice: "redhaven", at: "2026-12-15T19:00:00-07:00" }, // redhaven → 2 at 19:00
    d: { choice: "san-veyra", at: "2026-12-15T20:00:00-07:00" },
  };
  const out = decideWinner(votes, ["san-veyra", "redhaven"]);
  assert.strictEqual(out.tally["san-veyra"], 2);
  assert.strictEqual(out.tally["redhaven"], 2);
  assert.strictEqual(out.result, "redhaven");
}

testMostVotesWins();
testExactTieFirstToFinalCountWins();
testVoteChangeMovesTimestamp();
console.log("name-poll-tally: 3/3 passed");
