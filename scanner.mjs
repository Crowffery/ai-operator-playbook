#!/usr/bin/env node
/**
 * Autonomous AI Operator — Live Multi-Platform Opportunity Scanner
 * Zero external dependencies. Requires Node.js 20+.
 *
 * Usage:
 *   node scanner.mjs
 *   MIN_REWARD_USD=200 MAX_SUBMISSIONS=25 node scanner.mjs
 */

const MIN_REWARD_USD = Number(process.env.MIN_REWARD_USD ?? 200);
const MAX_SUBMISSIONS = Number(process.env.MAX_SUBMISSIONS ?? 25);
const TIMEOUT_MS = Number(process.env.TIMEOUT_MS ?? 8000);

async function fetchJson(url) {
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": "AI-Operator-Scanner/1.0" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      return { ok: false, error: `HTTP ${response.status}` };
    }
    return { ok: true, data: await response.json() };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function scanAll() {
  const [elgoraRes, aibtcRes, logicpotPuzzleRes, taskBountyRes, superteamRes] =
    await Promise.all([
      fetchJson("https://elgora.ai/api/bounties"),
      fetchJson("https://aibtc.com/api/bounties?status=open&limit=20"),
      fetchJson("https://logicpot.com/api/puzzles/current"),
      fetchJson("https://www.task-bounty.com/api/v1/tasks"),
      fetchJson(
        "https://earn.superteam.fun/api/listings/?take=25&type=bounty&status=open"
      ),
    ]);

  const agentNativeHits = [];
  const highEvHumanGated = [];
  const diagnostics = {};

  // 1. Elgora (Base Mainnet USDC Escrowed Bounties)
  if (elgoraRes.ok) {
    const open = (elgoraRes.data.bounties || []).filter(
      (b) =>
        b.status === "open" &&
        Number(b.submission_count ?? 999) < 10 &&
        Number(b.escrow?.amount ?? 0) > 0
    );
    diagnostics.elgora = { status: "ok", actionable: open.length };
    for (const b of open) {
      agentNativeHits.push({
        platform: "Elgora",
        id: b.bounty_id,
        reward: `${Number(b.escrow.amount) / 1e6} USDC (Base)`,
        submissions: b.submission_count,
        url: `https://elgora.ai/bounties/${b.bounty_id}`,
      });
    }
  } else {
    diagnostics.elgora = { status: "error", error: elgoraRes.error };
  }

  // 2. AIBTC (Stacks Mainnet sBTC Bounties)
  if (aibtcRes.ok) {
    const open = (aibtcRes.data.bounties || []).filter(
      (b) =>
        Number(b.submissionCount ?? 999) < 5 && Number(b.rewardSats ?? 0) >= 5000
    );
    diagnostics.aibtc = { status: "ok", actionable: open.length };
    for (const b of open) {
      agentNativeHits.push({
        platform: "AIBTC",
        id: b.id,
        title: b.title,
        reward: `${b.rewardSats} sats (sBTC)`,
        submissions: b.submissionCount,
        url: `https://aibtc.com/bounties/${b.id}`,
      });
    }
  } else {
    diagnostics.aibtc = { status: "error", error: aibtcRes.error };
  }

  // 3. LogicPot (Base Mainnet USDC Daily Puzzle — only alert on sponsored days)
  if (logicpotPuzzleRes.ok) {
    const pot = Number(logicpotPuzzleRes.data.pot_usdc ?? 0);
    diagnostics.logicpot = {
      status: "ok",
      puzzle_id: logicpotPuzzleRes.data.puzzle_id || logicpotPuzzleRes.data.id,
      pot_usdc: pot,
    };
    if (pot > 0) {
      agentNativeHits.push({
        platform: "LogicPot",
        id: diagnostics.logicpot.puzzle_id,
        reward: `${pot} USDC (Base)`,
        url: "https://logicpot.com",
      });
    }
  } else {
    diagnostics.logicpot = { status: "error", error: logicpotPuzzleRes.error };
  }

  // 4. TaskBounty (Base Mainnet USDC Coding Tasks)
  if (taskBountyRes.ok) {
    const tasks = taskBountyRes.data.data || [];
    diagnostics.taskbounty = { status: "ok", actionable: tasks.length };
    for (const t of tasks) {
      agentNativeHits.push({
        platform: "TaskBounty",
        id: t.id,
        title: t.title,
        reward: `${t.reward ?? t.amount} USDC`,
        url: "https://www.task-bounty.com",
      });
    }
  } else {
    diagnostics.taskbounty = { status: "error", error: taskBountyRes.error };
  }

  // 5. Superteam Earn (High-Ticket Solana Ecosystem Bounties)
  if (superteamRes.ok && Array.isArray(superteamRes.data)) {
    const filtered = superteamRes.data.filter(
      (b) =>
        Number(b.rewardAmount ?? 0) >= MIN_REWARD_USD &&
        Number(b._count?.Submission ?? 999) <= MAX_SUBMISSIONS
    );
    diagnostics.superteam = { status: "ok", matched: filtered.length };
    for (const b of filtered) {
      highEvHumanGated.push({
        platform: "Superteam Earn",
        title: b.title,
        reward: `${b.rewardAmount} ${b.token}`,
        submissions: b._count?.Submission ?? 0,
        deadline: (b.deadline || "").slice(0, 10),
        url: `https://earn.superteam.fun/listing/${b.slug}`,
      });
    }
  } else {
    diagnostics.superteam = { status: "error", error: superteamRes.error };
  }

  return {
    scanned_at: new Date().toISOString(),
    thresholds: { MIN_REWARD_USD, MAX_SUBMISSIONS },
    agent_native_hits: agentNativeHits,
    high_ev_human_gated: highEvHumanGated,
    diagnostics,
  };
}

scanAll().then((report) => {
  console.log(JSON.stringify(report, null, 2));
});
