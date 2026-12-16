"use strict";

/* ==========================================================================
   SUPABASE-BACKED STATE
   ========================================================================== */

let activeAccount = null;
let gameHistory = [];
let houseBalance = 0;
let settings = { ...DEFAULT_SETTINGS };

let moneyRequests = [];
let appliedRequestIds = new Set();
let myCards = [];
let cardBets = {};
let otherCards = new Set();
let otherPlayerCards = [];
let drawnNumbers = [];
let drawnSet = new Set();
let otherPlayerPickTimers = [];
let deviceBlockedOnStartup = false;

/* COUNTDOWN & GAME STATE */
let countdownSeconds = Number(settings.countdown) || GAME_CONFIG.countdownSeconds;

let countdownInterval = null;
let drawInterval = null;
let nextGameTimeout = null;
let gameRunning = false;
let winnerFound = false;
let activePool = 0;
let activeUserPool = 0;
let activeOtherPool = 0;
let soundEnabled = AUDIO_CONFIG.soundEnabledDefault;
let moneyRequestType = "deposit";
let previousGame = null;
let currentWinner = null;

/* ==========================================================================
   TELEGRAM IDENTITY HELPERS
   ========================================================================== */

function getTelegramUserData() {
  const tg = window.Telegram && window.Telegram.WebApp;
  if (!tg) return null;

  try {
    if (typeof tg.ready === "function") tg.ready();
    if (typeof tg.expand === "function") tg.expand();
  } catch (err) {
    console.warn("Telegram WebApp initialization warning:", err);
  }

  const user = tg.initDataUnsafe && tg.initDataUnsafe.user;
  if (!user || !user.id) return null;

  const telegramId = String(user.id).trim();
  const uniqueId = `TG-${telegramId}`;
  const rawName = String(user.username || user.first_name || `tg_${telegramId}`).trim();
  const sanitized = rawName.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 20);
  const username = sanitized.length >= 3 ? sanitized : `tg_${telegramId}`;

  return {
    telegramId,
    uniqueId,
    username,
    accountKey: uniqueId.toLowerCase(),
    initData: tg.initData || ""
  };
}

/* ==========================================================================
   GRADUAL OTHER-PLAYER CARD SELECTION & PLAYER TAKEOVER
   ========================================================================== */

function clearOtherPlayerPickTimers() {
  if (!Array.isArray(otherPlayerPickTimers)) {
    otherPlayerPickTimers = [];
    return;
  }
  otherPlayerPickTimers.forEach(id => clearTimeout(id));
  otherPlayerPickTimers = [];
}

function recalculatePools() {
  activeUserPool = Object.values(cardBets || {}).reduce((sum, b) => sum + (Number(b) || 0), 0);
  activeOtherPool = (Array.isArray(otherPlayerCards) ? otherPlayerCards : []).reduce(
    (sum, item) => sum + (Number(item.bet ?? settings.otherPlayerBet ?? GAME_CONFIG.otherPlayerBet) || 0),
    0
  );
  activePool = activeUserPool + activeOtherPool;
}

function getAvailableCardNumbersForOtherPlayer() {
  const taken = new Set([
    ...(Array.isArray(myCards) ? myCards.map(c => Number(c.number ?? c)) : []),
    ...(otherCards instanceof Set ? [...otherCards] : [])
  ]);
  const pool = [];
  for (let i = 1; i <= TOTAL_CARDS; i++) {
    if (!taken.has(i)) pool.push(i);
  }
  return pool;
}

function pickSingleOtherPlayerCard(betAmount = null) {
  if (gameRunning || winnerFound) return false;

  const available = getAvailableCardNumbersForOtherPlayer();
  if (available.length === 0) return false;

  const chosenNum = available[Math.floor(Math.random() * available.length)];
  const bet = Math.max(1, Number(betAmount ?? settings.otherPlayerBet ?? GAME_CONFIG.otherPlayerBet) || 10);

  otherCards.add(chosenNum);
  otherPlayerCards.push({ number: chosenNum, bet });
  recalculatePools();

  if (typeof renderBoard === "function") renderBoard();
  if (typeof updateStats === "function") updateStats();
  return true;
}

function scheduleGradualOtherPlayerCardPicks(count, windowMs = GAME_CONFIG.otherPlayerPickWindowMs, betAmount = null) {
  clearOtherPlayerPickTimers();

  const totalToPick = Math.max(0, Math.floor(Number(count) || 0));
  const durationMs = Math.max(1000, Number(windowMs) || 40000);
  if (totalToPick === 0) return;

  const stepMs = durationMs / totalToPick;

  for (let i = 0; i < totalToPick; i++) {
    const jitter = (Math.random() - 0.5) * Math.min(stepMs * 0.5, 900);
    const delay = Math.max(250, Math.min(durationMs - 150, Math.round((i + 0.5) * stepMs + jitter)));

    const timerId = setTimeout(() => {
      otherPlayerPickTimers = otherPlayerPickTimers.filter(t => t !== timerId);
      pickSingleOtherPlayerCard(betAmount);
    }, delay);

    otherPlayerPickTimers.push(timerId);
  }
}

function claimCardForCurrentPlayer(cardNumber, betAmount = null) {
  const num = Number(cardNumber);
  if (!Number.isInteger(num) || num < 1 || num > TOTAL_CARDS) {
    return { ok: false, reason: "invalid_card" };
  }
  if (gameRunning || winnerFound) {
    return { ok: false, reason: "game_in_progress" };
  }

  const alreadyMine = myCards.some(c => Number(c.number ?? c) === num);
  if (alreadyMine) {
    return { ok: false, reason: "already_selected" };
  }

  if (myCards.length >= MAX_MY_CARDS) {
    if (typeof showNotice === "function") {
      showNotice(`You can select up to ${MAX_MY_CARDS} cards per game.`);
    }
    return { ok: false, reason: "max_cards_reached" };
  }

  if (otherCards instanceof Set && otherCards.has(num)) {
    otherCards.delete(num);
    otherPlayerCards = otherPlayerCards.filter(item => Number(item.number) !== num);
  }

  const bet = Math.max(
    1,
    Number(betAmount ?? settings.bet ?? GAME_CONFIG.defaultCardBet) || 10
  );

  myCards.push({ number: num, bet });
  cardBets[num] = bet;
  recalculatePools();

  if (typeof renderBoard === "function") renderBoard();
  if (typeof renderMyCards === "function") renderMyCards();
  if (typeof updateStats === "function") updateStats();

  return { ok: true, cardNumber: num, bet };
}

/* GAME NUMBER & HISTORY (SUPABASE) */
function calculateGameNumber() {
  return Math.max(1, Math.floor((Date.now() - GAME_CONFIG.gameEpochUtc) / GAME_CONFIG.gameIntervalMs) + 1);
}

async function loadGameNumber() {
  const fallbackNumber = calculateGameNumber();
  if (!db) return fallbackNumber;

  try {
    const { data, error } = await db
      .from(TABLES.games)
      .select("game_number")
      .order("game_number", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      console.warn("Supabase game number lookup failed:", error.message);
      return fallbackNumber;
    }

    const latestNum = Number(data?.game_number);
    if (Number.isSafeInteger(latestNum) && latestNum >= 1) {
      return Math.max(latestNum + 1, fallbackNumber);
    }
    return fallbackNumber;
  } catch (err) {
    console.warn("Unexpected error loading game number from Supabase:", err);
    return fallbackNumber;
  }
}

let gameNumber = calculateGameNumber();

async function loadGameHistoryFromSupabase(limit = 20) {
  if (!db) {
    gameHistory = [];
    previousGame = null;
    return gameHistory;
  }

  try {
    const { data, error } = await db
      .from(TABLES.games)
      .select("*")
      .order("game_number", { ascending: false })
      .limit(limit);

    if (error) {
      console.warn("Supabase game history load failed:", error.message);
      return gameHistory;
    }

    gameHistory = (data || []).map(row => ({
      gameNumber: Number(row.game_number),
      drawnNumbers: Array.isArray(row.drawn_numbers) ? row.drawn_numbers : [],
      winnerType: row.winner_type || "none",
      winnerCard: row.winner_card ?? null,
      totalPool: Number(row.total_pool) || 0,
      prize: Number(row.prize) || 0,
      houseCut: Number(row.house_cut) || 0,
      date: row.created_at || row.date || null,
      username: row.winner_username || null
    }));

    previousGame = gameHistory[0] || null;
    return gameHistory;
  } catch (err) {
    console.warn("Unexpected error loading game history:", err);
    return gameHistory;
  }
}

async function saveGameRecordToSupabase(record) {
  if (!db) return false;

  try {
    const { error } = await db
      .from(TABLES.games)
      .insert([{
        game_number: record.gameNumber,
        drawn_numbers: record.drawnNumbers,
        winner_type: record.winnerType,
        winner_card: record.winnerCard,
        total_pool: record.totalPool,
        prize: record.prize,
        house_cut: record.houseCut,
        winner_username: record.username
      }]);

    if (error) {
      console.warn("Supabase game record insert failed:", error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn("Unexpected error saving game record:", err);
    return false;
  }
}

function getAccount() {
  return activeAccount;
}

function addTransaction(user, type, amount, description) {
  if (!user) return;
  if (!Array.isArray(user.transactions)) user.transactions = [];
  user.transactions.unshift({
    type,
    amount: Number(amount),
    description,
    date: new Date().toISOString()
  });
  user.transactions = user.transactions.slice(0, 300);
}

/* ==========================================================================
   ACTIVE USER (AT LEAST 5 GAMES IN LAST 24 HOURS)
   ========================================================================== */

function getRecentGameTimestamps(user, nowMs = Date.now()) {
  const cutoff = nowMs - ACTIVE_USER_WINDOW_MS;
  const rawList = Array.isArray(user?.recentGameTimestamps) ? user.recentGameTimestamps : [];

  return rawList
    .map(ts => (typeof ts === "number" ? ts : new Date(ts).getTime()))
    .filter(ms => Number.isFinite(ms) && ms >= cutoff && ms <= nowMs + 60000);
}

function getActiveGamesLast24h(user, nowMs = Date.now()) {
  return getRecentGameTimestamps(user, nowMs).length;
}

function isUserActive(user, nowMs = Date.now()) {
  return getActiveGamesLast24h(user, nowMs) >= ACTIVE_USER_MIN_GAMES;
}

function recordUserGamePlayed(user, playedAtMs = Date.now()) {
  if (!user) return { activeGames24h: 0, isActiveUser: false };

  const timestamps = getRecentGameTimestamps(user, playedAtMs);
  timestamps.push(playedAtMs);

  user.recentGameTimestamps = timestamps;
  user.gamesPlayed = (Number(user.gamesPlayed) || 0) + 1;
  user.activeGames24h = timestamps.length;
  user.isActiveUser = timestamps.length >= ACTIVE_USER_MIN_GAMES;

  return {
    activeGames24h: user.activeGames24h,
    isActiveUser: user.isActiveUser
  };
}

/* ==========================================================================
   CUMULATIVE BETS & DYNAMIC MAX PLAYERS
   ========================================================================== */

function getCumulativeBetAmount(user = getAccount()) {
  if (!user) return 0;
  return Math.max(0, Number(user.totalBetAmount) || 0);
}

function addCumulativeBetAmount(amount, user = getAccount()) {
  const added = Math.max(0, Number(amount) || 0);
  if (!user || added <= 0) return getCumulativeBetAmount(user);

  const nextTotal = getCumulativeBetAmount(user) + added;
  user.totalBetAmount = nextTotal;
  return nextTotal;
}

function getDynamicOtherPlayersMax(user = getAccount()) {
  const baseMax = Number(GAME_CONFIG.otherPlayersMax) || 30;
  const totalBet = getCumulativeBetAmount(user);

  if (totalBet > 1000) {
    return Math.max(baseMax, 150);
  }
  if (totalBet > 300) {
    return Math.max(baseMax, 60);
  }
  return baseMax;
}

/* ==========================================================================
   TELEGRAM UNIQUE ID, REFERRAL BONUS PAID & SUPABASE ACCOUNT SYNC
   ========================================================================== */

function generateUniquePlayerId() {
  const tg = getTelegramUserData();
  if (tg?.uniqueId) {
    return tg.uniqueId;
  }
  throw new Error("Telegram account is required to determine the unique player ID.");
}

function normalizeUserRecord(user, fallbackUsername = "") {
  const tg = getTelegramUserData();
  const telegramId = String(user?.telegramId || tg?.telegramId || "").trim() || null;
  const uniqueId = tg?.uniqueId
    || (telegramId ? `TG-${telegramId}` : String(user?.uniqueId || "").trim().toUpperCase())
    || null;

  const username = String(user?.username || tg?.username || fallbackUsername || "").trim();
  const referredBy = user?.referredBy ? String(user.referredBy).trim().toUpperCase() : null;
  const recentGameTimestamps = getRecentGameTimestamps(user);
  const activeGames24h = recentGameTimestamps.length;
  const isActiveUser = activeGames24h >= ACTIVE_USER_MIN_GAMES;
  const referralBonusPaid = Boolean(
    user?.referralBonusPaid ?? user?.referralRewardClaimed ?? !referredBy
  );
  const appliedIds = Array.isArray(user?.appliedRequestIds)
    ? Array.from(new Set(user.appliedRequestIds.map(String)))
    : [];

  return {
    accountKey: uniqueId ? uniqueId.toLowerCase() : username.toLowerCase(),
    telegramId,
    username,
    uniqueId,
    referredBy,
    referralBonusPaid,
    referralBonusPaidAt: user?.referralBonusPaidAt || null,
    referralRewardClaimed: referralBonusPaid,
    gamesPlayed: Math.max(0, Number(user?.gamesPlayed) || 0),
    totalBetAmount: Math.max(0, Number(user?.totalBetAmount) || 0),
    balance: Math.max(0, Number(user?.balance ?? STARTING_BALANCE) || 0),
    recentGameTimestamps,
    activeGames24h,
    isActiveUser,
    passwordHash: user?.passwordHash || "",
    deviceId: user?.deviceId || null,
    suspended: Boolean(user?.suspended),
    transactions: Array.isArray(user?.transactions) ? user.transactions : [],
    appliedRequestIds: appliedIds
  };
}

function mapRemoteRowToLocalUser(row, existing = {}) {
  const referredBy = row.referred_by ? String(row.referred_by).trim().toUpperCase() : null;
  const remoteTimestamps = Array.isArray(row.recent_game_timestamps) ? row.recent_game_timestamps : [];
  const referralBonusPaid = Boolean(
    row.referral_bonus_paid ??
    row.referral_reward_claimed ??
    !referredBy
  );
  const remoteApplied = Array.isArray(row.applied_request_ids) ? row.applied_request_ids : [];
  const existingApplied = Array.isArray(existing.appliedRequestIds) ? existing.appliedRequestIds : [];
  const mergedApplied = Array.from(new Set([...remoteApplied, ...existingApplied].map(String)));

  return normalizeUserRecord({
    telegramId: row.telegram_id ?? existing.telegramId ?? null,
    username: row.username ?? existing.username,
    uniqueId: row.unique_id ?? existing.uniqueId,
    referredBy,
    referralBonusPaid,
    referralRewardClaimed: referralBonusPaid,
    gamesPlayed: Number(row.games_played) || 0,
    totalBetAmount: Number(row.total_bet_amount) || 0,
    balance: row.balance !== undefined && row.balance !== null
      ? Number(row.balance)
      : STARTING_BALANCE,
    recentGameTimestamps: remoteTimestamps,
    passwordHash: row.password_hash || "",
    deviceId: row.device_id || null,
    suspended: Boolean(row.suspended),
    transactions: Array.isArray(row.transactions) ? row.transactions : (existing.transactions || []),
    appliedRequestIds: mergedApplied
  });
}

async function fetchUserFromSupabase(uniqueId) {
  if (!db || !uniqueId) return null;
  const cleanId = String(uniqueId).trim().toUpperCase();

  const { data, error } = await db
    .from(TABLES.users)
    .select("*")
    .eq("unique_id", cleanId)
    .maybeSingle();

  if (error) {
    throw error;
  }
  return data ? mapRemoteRowToLocalUser(data, activeAccount || {}) : null;
}

async function syncUserWithSupabase(userRecord) {
  const normalized = normalizeUserRecord(userRecord);
  if (!normalized.uniqueId && !normalized.username) return null;

  if (!db) {
    activeAccount = normalized;
    return normalized;
  }

  try {
    let existingRow = null;

    if (normalized.uniqueId) {
      const { data, error } = await db
        .from(TABLES.users)
        .select("*")
        .eq("unique_id", normalized.uniqueId)
        .maybeSingle();

      if (error) {
        console.warn("Supabase account lookup by unique_id failed:", error.message);
        return activeAccount || normalized;
      }
      existingRow = data;
    }

    if (!existingRow) {
      const { data: inserted, error: insertError } = await db
        .from(TABLES.users)
        .insert([{
          telegram_id: normalized.telegramId,
          username: normalized.username,
          unique_id: normalized.uniqueId,
          referred_by: normalized.referredBy,
          referral_bonus_paid: normalized.referralBonusPaid,
          referral_reward_claimed: normalized.referralBonusPaid,
          games_played: normalized.gamesPlayed,
          total_bet_amount: normalized.totalBetAmount,
          balance: normalized.balance,
          is_active_user: normalized.isActiveUser,
          active_games_24h: normalized.activeGames24h,
          recent_game_timestamps: normalized.recentGameTimestamps,
          password_hash: normalized.passwordHash,
          device_id: normalized.deviceId,
          suspended: normalized.suspended,
          transactions: normalized.transactions,
          applied_request_ids: normalized.appliedRequestIds
        }])
        .select("*")
        .maybeSingle();

      if (insertError) {
        console.warn("Supabase account insert failed:", insertError.message);
        return activeAccount || normalized;
      }

      const synced = inserted ? mapRemoteRowToLocalUser(inserted, normalized) : normalized;
      if (activeAccount && activeAccount.uniqueId === synced.uniqueId) {
        activeAccount = synced;
      }
      return synced;
    }

    const updates = {
      username: normalized.username || existingRow.username,
      referred_by: existingRow.referred_by || normalized.referredBy,
      referral_bonus_paid: normalized.referralBonusPaid,
      referral_reward_claimed: normalized.referralBonusPaid,
      games_played: normalized.gamesPlayed,
      total_bet_amount: normalized.totalBetAmount,
      balance: normalized.balance,
      is_active_user: normalized.isActiveUser,
      active_games_24h: normalized.activeGames24h,
      recent_game_timestamps: normalized.recentGameTimestamps,
      transactions: normalized.transactions,
      applied_request_ids: normalized.appliedRequestIds
    };

    const { data: updated, error: updateError } = await db
      .from(TABLES.users)
      .update(updates)
      .eq("unique_id", existingRow.unique_id)
      .select("*")
      .maybeSingle();

    if (updateError) {
      console.warn("Supabase account update failed:", updateError.message);
    }

    const finalUser = updated ? mapRemoteRowToLocalUser(updated, normalized) : normalized;
    if (activeAccount && activeAccount.uniqueId === finalUser.uniqueId) {
      activeAccount = finalUser;
    }
    return finalUser;
  } catch (err) {
    console.warn("Unexpected error syncing user with Supabase:", err);
    return activeAccount || normalized;
  }
}

async function processPendingReferralBonus(user) {
  if (!user || !user.referredBy || user.referralBonusPaid) return false;
  if ((Number(user.gamesPlayed) || 0) < REFERRAL_GAMES_REQUIRED) return false;
  if (!db) return false;

  const refCode = String(user.referredBy || "").trim().toUpperCase();
  if (!refCode || refCode === String(user.uniqueId || "").trim().toUpperCase()) {
    return false;
  }

  try {
    const { data: refRow, error } = await db
      .from(TABLES.users)
      .select("*")
      .eq("unique_id", refCode)
      .maybeSingle();

    if (error || !refRow) {
      console.warn("Supabase referrer lookup failed or not found:", error?.message || refCode);
      return false;
    }

    const newReferrerBalance = Number(refRow.balance || 0) + REFERRAL_BONUS;
    const refTxs = Array.isArray(refRow.transactions) ? [...refRow.transactions] : [];
    refTxs.unshift({
      type: "REFERRAL REWARD",
      amount: REFERRAL_BONUS,
      description: `Bonus for ${user.username} completing ${REFERRAL_GAMES_REQUIRED} games`,
      date: new Date().toISOString()
    });

    const { error: updateErr } = await db
      .from(TABLES.users)
      .update({
        balance: newReferrerBalance,
        transactions: refTxs.slice(0, 300)
      })
      .eq("unique_id", refCode);

    if (updateErr) {
      console.warn("Failed to save referral bonus to Supabase:", updateErr.message);
      return false;
    }

    user.referralBonusPaid = true;
    user.referralRewardClaimed = true;
    user.referralBonusPaidAt = new Date().toISOString();

    await syncUserWithSupabase(user);
    updateAccountUI();
    showNotice(`Referral bonus (${formatCurrency(REFERRAL_BONUS)}) paid to ${refCode}.`, 4000);
    return true;
  } catch (err) {
    console.warn("Unexpected error processing referral bonus in Supabase:", err);
    return false;
  }
}

function updateHeaderReference(refValue = null) {
  const refEl = document.getElementById("headerRefNumber");
  if (!refEl) return;

  if (refValue !== null && String(refValue).trim() !== "") {
    refEl.textContent = String(refValue).trim().toUpperCase();
    return;
  }

  const tg = getTelegramUserData();
  if (tg?.uniqueId) {
    refEl.textContent = tg.uniqueId;
    return;
  }

  const user = getAccount();
  refEl.textContent = user?.uniqueId ? String(user.uniqueId).toUpperCase() : "NONE";
}

/* ==========================================================================
   RGB BACKGROUND THEME
   ========================================================================== */

let currentTheme = { ...DEFAULT_THEME };

function clampRgb(val) {
  return Math.max(0, Math.min(255, Math.round(Number(val) || 0)));
}

function applyTheme(theme) {
  const r = clampRgb(theme.red);
  const g = clampRgb(theme.green);
  const b = clampRgb(theme.blue);
  const bgColor = `rgb(${r},${g},${b})`;
  const panelR = clampRgb(r + 14);
  const panelG = clampRgb(g + 16);
  const panelB = clampRgb(b + 24);
  const panel2R = clampRgb(r + 24);
  const panel2G = clampRgb(g + 28);
  const panel2B = clampRgb(b + 40);
  const luminance = (r * 0.299 + g * 0.587 + b * 0.114);
  const isLightBg = luminance > 145;
  const textColor = isLightBg ? "#0c1322" : "#f1f5ff";
  const mutedColor = isLightBg ? "#334155" : "#91a0bb";

  document.documentElement.style.setProperty("--bg", bgColor);
  document.documentElement.style.setProperty("--panel", `rgb(${panelR},${panelG},${panelB})`);
  document.documentElement.style.setProperty("--panel2", `rgb(${panel2R},${panel2G},${panel2B})`);
  document.documentElement.style.setProperty("--text", textColor);
  document.documentElement.style.setProperty("--muted", mutedColor);

  currentTheme = { red: r, green: g, blue: b };
}

function openTheme() {
  openModal("themeModal");
  const rEl = document.getElementById("redSlider");
  const gEl = document.getElementById("greenSlider");
  const bEl = document.getElementById("blueSlider");
  if (rEl) rEl.value = currentTheme.red;
  if (gEl) gEl.value = currentTheme.green;
  if (bEl) bEl.value = currentTheme.blue;
  updateThemePreview();
}

function updateThemePreview() {
  const rEl = document.getElementById("redSlider");
  const gEl = document.getElementById("greenSlider");
  const bEl = document.getElementById("blueSlider");
  if (!rEl || !gEl || !bEl) return;

  const r = clampRgb(rEl.value);
  const g = clampRgb(gEl.value);
  const b = clampRgb(bEl.value);
  const color = `rgb(${r},${g},${b})`;

  document.getElementById("redValue").textContent = r;
  document.getElementById("greenValue").textContent = g;
  document.getElementById("blueValue").textContent = b;
  document.getElementById("rgbValue").textContent = `RGB (${r}, ${g}, ${b})`;
  const previewEl = document.getElementById("themePreview");
  previewEl.style.background = color;
  previewEl.style.color = (r * 0.299 + g * 0.587 + b * 0.114) > 145 ? "#0c1322" : "#f1f5ff";
}

function saveTheme() {
  const theme = {
    red: clampRgb(document.getElementById("redSlider").value),
    green: clampRgb(document.getElementById("greenSlider").value),
    blue: clampRgb(document.getElementById("blueSlider").value)
  };
  applyTheme(theme);
  closeModal("themeModal");
}

function resetTheme() {
  applyTheme(DEFAULT_THEME);
  openTheme();
}

/* ==========================================================================
   WALLET BALANCE HELPERS & ACCOUNT UI
   ========================================================================== */

function getPendingWithdrawals(username) {
  const target = String(username || "").toLowerCase();
  if (!target) return 0;

  return moneyRequests
    .filter(r =>
      String(r.username || "").toLowerCase() === target &&
      r.type === "withdraw" &&
      r.status === "pending"
    )
    .reduce((sum, r) => sum + Math.max(0, Number(r.amount || 0)), 0);
}

function getAvailableBalance(user = getAccount()) {
  if (!user) return 0;
  const bal = Math.max(0, Number(user.balance || 0));
  const reserved = getPendingWithdrawals(user.username);
  return Math.max(0, bal - reserved);
}

function updateAccountUI() {
  const u = getAccount();
  const userNameEl = document.getElementById("userName");
  const balanceEl = document.getElementById("balanceDisplay");

  if (userNameEl) {
    userNameEl.textContent = u ? u.username : "Guest";
  }
  if (balanceEl) {
    balanceEl.textContent = u ? formatCurrency(getAvailableBalance(u)) : formatCurrency(0);
  }
  updateHeaderReference();
  if (typeof updateStats === "function") updateStats();
}

async function hashPassword(password) {
  const bytes = new TextEncoder().encode(password);
  if (crypto?.subtle) {
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(hash))
      .map(x => x.toString(16).padStart(2, "0")).join("");
  }
  return "demo-" + btoa(unescape(encodeURIComponent(password)));
}

function renderAccountDetails() {
  const user = getAccount();
  if (!user) return;

  const bal = Number(user.balance || 0);
  const reserved = getPendingWithdrawals(user.username);
  const available = getAvailableBalance(user);
  const totalBet = getCumulativeBetAmount(user);
  const maxOpp = getDynamicOtherPlayersMax(user);
  const activeGames = getActiveGamesLast24h(user);
  const activeFlag = isUserActive(user);

  const walletEl = document.getElementById("walletBalance");
  const reservedEl = document.getElementById("reservedBalance");
  const availEl = document.getElementById("availableBalance");
  const totalBetEl = document.getElementById("totalBetStat");
  const maxOppEl = document.getElementById("maxOpponentsStat");
  const activeStatusEl = document.getElementById("activeUserStatus");
  const reqHistEl = document.getElementById("myRequestHistory");
  const txHistEl = document.getElementById("myAccountTransactions");

  if (walletEl) walletEl.textContent = formatCurrency(bal);
  if (reservedEl) reservedEl.textContent = formatCurrency(reserved);
  if (availEl) availEl.textContent = formatCurrency(available);
  if (totalBetEl) totalBetEl.textContent = formatCurrency(totalBet);
  if (maxOppEl) maxOppEl.textContent = String(maxOpp);
  if (activeStatusEl) {
    activeStatusEl.textContent = `${activeFlag ? "ACTIVE" : "INACTIVE"} (${activeGames}/${ACTIVE_USER_MIN_GAMES} games in 24h)`;
    activeStatusEl.className = activeFlag ? "positive" : "muted";
  }

  if (reqHistEl) {
    const myReqs = moneyRequests.filter(
      r => String(r.username || "").toLowerCase() === String(user.username || "").toLowerCase()
    );
    reqHistEl.innerHTML = myReqs.length
      ? myReqs.slice(0, 15).map(r => `
        <div class="request-card">
          <h4>${safe(String(r.type || "").toUpperCase())} · ${formatCurrency(r.amount)}</h4>
          <p>Status: <strong class="status-${safe(r.status)}">${safe(String(r.status || "").toUpperCase())}</strong></p>
          ${r.note ? `<p>Ref: ${safe(r.note)}</p>` : ""}
        </div>
      `).join("")
      : '<div class="empty">No wallet requests yet.</div>';
  }

  if (txHistEl) {
    const txs = Array.isArray(user.transactions) ? user.transactions : [];
    txHistEl.innerHTML = txs.length
      ? txs.slice(0, 20).map(t => {
        const amt = Number(t.amount || 0);
        const sign = amt > 0 ? "+" : "";
        const cls = amt >= 0 ? "positive" : "negative";
        return `
          <div class="request-card">
            <h4>${safe(t.type)} · <span class="${cls}">${sign}${formatCurrency(amt)}</span></h4>
            <p>${safe(t.description || "")}</p>
            <p class="muted">${safe(formatRecordDate(t.date))}</p>
          </div>
        `;
      }).join("")
      : '<div class="empty">No transactions yet.</div>';
  }
}