"use strict";

/* OTHER GAME UI & INITIALIZATION */
function formatWinnerLabel(record) {
  if (!record) return "None";
  if (record.username) return record.username;
  if (record.winnerType === "other" || record.winnerType === "simulated") return "Other player";
  return record.winnerType || "None";
}

function formatRecordDate(dateValue) {
  if (!dateValue) return "Unknown date";
  const parsed = new Date(dateValue);
  return Number.isNaN(parsed.getTime()) ? "Unknown date" : parsed.toLocaleString();
}

function syncSoundButton() {
  const btn = document.getElementById("soundButton");
  if (btn) {
    btn.textContent = "SOUND: " + (soundEnabled ? "ON" : "OFF");
    btn.setAttribute("aria-pressed", String(Boolean(soundEnabled)));
  }
}

function toggleSound() {
  soundEnabled = !soundEnabled;
  if (soundEnabled) {
    if (typeof unlockMobileAudioAndSpeech === "function") {
      unlockMobileAudioAndSpeech();
    }
  } else if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
  syncSoundButton();
}

function openBettingInfo() {
  const detailsEl = document.getElementById("historyDetails");
  const titleEl = document.getElementById("historyModalTitle");
  if (!detailsEl) return;

  if (titleEl) titleEl.textContent = "BETTING & PAYOUT INFO";
  detailsEl.innerHTML = `
    <div class="history-item">
      <p>Your selected card bets are collected when the game begins.</p>
      <p>The configured prize percentage is paid to the winner, and the remaining share goes to the house.</p>
      <p class="muted">Virtual BIRR only — no real-money wagering.</p>
    </div>`;
  openModal("historyModal");
}

function renderGameRecordItem(record, { includePoolAndHouse = false } = {}) {
  const drawn = Array.isArray(record.drawnNumbers) ? record.drawnNumbers : [];
  const financialLines = includePoolAndHouse
    ? `
      Total pool: ${formatCurrency(record.totalPool)}<br>
      House share: ${formatCurrency(record.houseCut)}<br>
    `
    : "";

  return `
    <div class="history-item">
      <strong>GAME #${safe(record.gameNumber)}</strong><br>
      Date: ${safe(formatRecordDate(record.date))}<br>
      Winner: ${safe(formatWinnerLabel(record))}<br>
      Winning card: ${record.winnerCard ? "#" + safe(record.winnerCard) : "None"}<br>
      ${financialLines}
      Prize: ${formatCurrency(record.prize)}
      ${winningCardBlock(record.winnerCard, drawn, "WINNING CARD")}
      <div class="muted" style="margin-top:6px">
        Numbers (${drawn.length}): ${safe(drawn.map(formatBingoBall).join(", "))}
      </div>
    </div>`;
}

async function showPreviousGame() {
  const historyListEl = document.getElementById("historyDetails");
  const titleEl = document.getElementById("historyModalTitle");
  if (!historyListEl) return;

  if (titleEl) titleEl.textContent = "PREVIOUS GAME";
  await loadGameHistoryFromSupabase(5);
  const latest =
    previousGame || (Array.isArray(gameHistory) && gameHistory.length ? gameHistory[0] : null);

  historyListEl.innerHTML = latest
    ? renderGameRecordItem(latest, { includePoolAndHouse: true })
    : '<div class="empty">No previous game completed yet.</div>';

  openModal("historyModal");
}

async function showHistory() {
  const historyListEl = document.getElementById("historyDetails");
  const titleEl = document.getElementById("historyModalTitle");
  if (!historyListEl) return;

  if (titleEl) titleEl.textContent = "GAME HISTORY";
  await loadGameHistoryFromSupabase(10);

  if (!Array.isArray(gameHistory) || !gameHistory.length) {
    historyListEl.innerHTML = '<div class="empty">No completed games yet.</div>';
  } else {
    historyListEl.innerHTML = gameHistory
      .slice(0, 10)
      .map(g => renderGameRecordItem(g, { includePoolAndHouse: false }))
      .join("");
  }

  openModal("historyModal");
}

/* INITIALIZE THE GAME */
async function initialize() {
  applyTheme(currentTheme);
  refreshSpeechVoices();
  syncSoundButton();

  const connected = await verifySupabaseConnection();
  if (!connected) {
    stopLobby();
    const statusEl = document.getElementById("gameStatus");
    const countEl = document.getElementById("countdown");
    if (statusEl) statusEl.textContent = "DB OFFLINE";
    if (countEl) countEl.textContent = "--";
    return;
  }

  gameNumber = await loadGameNumber();
  const gameNumberEl = document.getElementById("gameNumber");
  if (gameNumberEl) gameNumberEl.textContent = gameNumber;

  await loadGameHistoryFromSupabase(20);

  const authResult = await ensureTelegramAccountAutoLogin();
  const u = authResult.ok ? authResult.user : null;

  updateAccountUI();
  renderBoard();
  renderMyCards();
  updateStats();

  if (u && typeof loadRemoteRequests === "function") {
    try {
      await loadRemoteRequests(u.username);
      if (typeof syncApprovedRequests === "function") {
        await syncApprovedRequests();
      }
    } catch (err) {
      console.error("Failed to load remote requests:", err);
    }
  }

  if (u) {
    beginLobby();
  } else {
    stopLobby();
    const statusEl = document.getElementById("gameStatus");
    const countEl = document.getElementById("countdown");
    if (statusEl) statusEl.textContent = authResult.reason === "suspended" ? "SUSPENDED" : "TELEGRAM ONLY";
    if (countEl) countEl.textContent = "--";
    showNotice(
      authResult.reason === "suspended"
        ? "This Telegram account is suspended."
        : "Open this Mini App inside Telegram to play.",
      6000
    );
  }
}

/* RUN AFTER ALL HTML ELEMENTS EXIST */
document.addEventListener("DOMContentLoaded", initialize);