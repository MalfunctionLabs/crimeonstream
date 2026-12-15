/* World naming poll close / tie-break (UserSubmit 2026-12-14).
   Most votes wins. Exact tie → the tied name that reached its final count first
   (each vote/change carries `at` ISO timestamp). */
(function (root) {
  function decideWinner(votes, eligibleIds) {
    const allow = eligibleIds && eligibleIds.length ? new Set(eligibleIds) : null;
    const counts = {};
    const reachedAt = {}; // choice -> earliest time this choice hit its final count

    // Replay votes in time order so "reached final count first" is well-defined.
    const events = Object.keys(votes || {}).map((account) => {
      const v = votes[account] || {};
      return {
        account,
        choice: v.choice,
        at: Date.parse(v.at || 0) || 0,
      };
    });
    events.sort((a, b) => a.at - b.at || String(a.account).localeCompare(String(b.account)));

    const current = {}; // account -> choice
    events.forEach((ev) => {
      if (!ev.choice) return;
      if (allow && !allow.has(ev.choice)) return;
      const prev = current[ev.account];
      if (prev) {
        counts[prev] = (counts[prev] || 0) - 1;
      }
      current[ev.account] = ev.choice;
      counts[ev.choice] = (counts[ev.choice] || 0) + 1;
      const n = counts[ev.choice];
      // Record when this choice first reached each successive count; final compare uses last.
      reachedAt[ev.choice + "#" + n] = ev.at;
    });

    const ids = Object.keys(counts).filter((id) => (counts[id] || 0) > 0);
    if (!ids.length) return { status: "no_votes", result: null, tally: counts };

    let top = Math.max.apply(null, ids.map((id) => counts[id]));
    let leaders = ids.filter((id) => counts[id] === top);
    if (leaders.length === 1) {
      return { status: "decided", result: leaders[0], tally: counts, top: top };
    }

    // Exact tie: who reached `top` first?
    leaders.sort((a, b) => {
      const ta = reachedAt[a + "#" + top] || Number.MAX_SAFE_INTEGER;
      const tb = reachedAt[b + "#" + top] || Number.MAX_SAFE_INTEGER;
      if (ta !== tb) return ta - tb;
      return a.localeCompare(b);
    });
    return {
      status: "decided",
      result: leaders[0],
      tally: counts,
      top: top,
      tieBreak: "reached_final_count_first",
      tied: leaders,
    };
  }

  root.CosNamePollTally = { decideWinner };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { decideWinner };
  }
})(typeof window !== "undefined" ? window : globalThis);
