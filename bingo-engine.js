"use strict";

/* DAILY 600-CARD SEED & BINGO CARD GENERATION */
const cardGridCache = new Map();

function getDailySeedValue(dailyVariation = false) {
  if (!dailyVariation) {
    return 0;
  }

  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const dateStr = `${y}-${m}-${d}`;

  let hash = 2166136261;
  for (let i = 0; i < dateStr.length; i++) {
    hash ^= dateStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 1000000007;
}

function makeCardNumbers(cardNo, dailyVariation = false) {
  const key = `${Number(cardNo)}:${Boolean(dailyVariation)}`;
  if (cardGridCache.has(key)) {
    return cardGridCache.get(key);
  }

  const dailySeed = getDailySeedValue(dailyVariation);
  let seed = ((Number(cardNo) * 7919) + (dailySeed * 104729) + 17) >>> 0;

  function rand(max) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * max);
  }

  const ranges = [[1, 15], [16, 30], [31, 45], [46, 60], [61, 75]];
  const columns = [];

  for (let c = 0; c < 5; c++) {
    const nums = [];
    while (nums.length < 5) {
      const n = ranges[c][0] + rand(15);
      if (!nums.includes(n)) nums.push(n);
    }
    columns.push(nums.sort((a, b) => a - b));
  }

  const rows = [];
  for (let r = 0; r < 5; r++) {
    rows[r] = [];
    for (let c = 0; c < 5; c++) rows[r][c] = columns[c][r];
  }

  rows[2][2] = "FREE";
  cardGridCache.set(key, rows);
  return rows;
}

/* WIN CRITERIA: HORIZONTAL, VERTICAL, DIAGONAL & FOUR CORNERS */
function getWinningCells(cardNo, numbers, dailyVariation = false) {
  const nums = makeCardNumbers(cardNo, dailyVariation);
  const marked = new Set(numbers);
  marked.add("FREE");
  const winSet = new Set();

  for (let r = 0; r < 5; r++) {
    if (nums[r].every(v => marked.has(v))) {
      for (let c = 0; c < 5; c++) winSet.add(`${r},${c}`);
    }
  }

  for (let c = 0; c < 5; c++) {
    if (nums.every(row => marked.has(row[c]))) {
      for (let r = 0; r < 5; r++) winSet.add(`${r},${c}`);
    }
  }

  if ([0, 1, 2, 3, 4].every(i => marked.has(nums[i][i]))) {
    for (let i = 0; i < 5; i++) winSet.add(`${i},${i}`);
  }
  if ([0, 1, 2, 3, 4].every(i => marked.has(nums[i][4 - i]))) {
    for (let i = 0; i < 5; i++) winSet.add(`${i},${4 - i}`);
  }

  const corners = [[0, 0], [0, 4], [4, 0], [4, 4]];
  if (corners.every(([r, c]) => marked.has(nums[r][c]))) {
    for (const [r, c] of corners) winSet.add(`${r},${c}`);
  }

  return winSet;
}

function cardHtml(cardNo, marked = [], highlightWin = false, dailyVariation = false) {
  const nums = makeCardNumbers(cardNo, dailyVariation);
  const winCells = highlightWin ? getWinningCells(cardNo, marked, dailyVariation) : new Set();
  let html = '<table class="bingo"><thead><tr>';

  for (const l of ["B", "I", "N", "G", "O"]) html += `<th>${l}</th>`;
  html += '</tr></thead><tbody>';

  for (let r = 0; r < 5; r++) {
    html += "<tr>";
    for (let c = 0; c < 5; c++) {
      const v = nums[r][c];
      const isFree = v === "FREE";
      const isMarked = isFree || marked.includes(v);
      const isWin = winCells.has(`${r},${c}`);

      const cls = [];
      if (isFree) cls.push("free");
      if (isMarked) cls.push("marked");
      if (isWin) cls.push("win");

      html += `<td class="${cls.join(" ")}">${v}</td>`;
    }
    html += "</tr>";
  }

  return html + "</tbody></table>";
}

function winningCardBlock(cardNo, drawnList, label = "WINNING CARD", dailyVariation = false) {
  if (!cardNo) return "";
  return `
    <div class="winning-card-wrap">
      <h3>${safe(label)} · CARD #${safe(cardNo)}</h3>
      ${cardHtml(Number(cardNo), drawnList || [], true, dailyVariation)}
    </div>
  `;
}

function hasBingo(cardNo, numbers, dailyVariation = false) {
  return getWinningCells(cardNo, numbers, dailyVariation).size > 0;
}

/* CARD VIEWER BY NUMBER */
function populateViewCardSelect() {
  const selectEl = document.getElementById("viewCardSelect");
  if (!selectEl || selectEl.options.length === TOTAL_CARDS) return;

  let optionsHtml = "";
  for (let i = 1; i <= TOTAL_CARDS; i++) {
    optionsHtml += `<option value="${i}">Card #${i}</option>`;
  }
  selectEl.innerHTML = optionsHtml;
}

function openCardViewer(cardNo = null) {
  populateViewCardSelect();

  const mainInput = document.getElementById("cardInput");
  const fallbackNo = Number(cardNo ?? (mainInput && mainInput.value) ?? (myCards[0] || 1));
  const validNo = (Number.isInteger(fallbackNo) && fallbackNo >= 1 && fallbackNo <= TOTAL_CARDS)
    ? fallbackNo
    : 1;

  const numInput = document.getElementById("viewCardNumberInput");
  const selectEl = document.getElementById("viewCardSelect");
  if (numInput) numInput.value = validNo;
  if (selectEl) selectEl.value = String(validNo);

  renderCardViewer();
  openModal("cardViewModal");
}

function stepViewCard(delta) {
  const numInput = document.getElementById("viewCardNumberInput");
  if (!numInput) return;

  let next = (Number(numInput.value) || 1) + Number(delta);
  if (next < 1) next = TOTAL_CARDS;
  if (next > TOTAL_CARDS) next = 1;

  numInput.value = next;
  const selectEl = document.getElementById("viewCardSelect");
  if (selectEl) selectEl.value = String(next);
  renderCardViewer();
}

function syncViewCardFromSelect() {
  const selectEl = document.getElementById("viewCardSelect");
  const numInput = document.getElementById("viewCardNumberInput");
  if (!selectEl || !numInput) return;

  numInput.value = selectEl.value;
  renderCardViewer();
}

function renderCardViewer() {
  const numInput = document.getElementById("viewCardNumberInput");
  const previewEl = document.getElementById("cardViewPreview");
  const statusEl = document.getElementById("cardViewStatus");
  const addBtn = document.getElementById("viewCardAddBtn");
  const selectEl = document.getElementById("viewCardSelect");
  if (!numInput || !previewEl) return;

  const raw = Number(numInput.value);
  if (!Number.isInteger(raw) || raw < 1 || raw > TOTAL_CARDS) {
    previewEl.innerHTML = `<div class="empty">Enter a card number between 1 and ${TOTAL_CARDS}.</div>`;
    if (statusEl) statusEl.textContent = "";
    if (addBtn) addBtn.disabled = true;
    return;
  }

  if (selectEl) selectEl.value = String(raw);

  previewEl.innerHTML = `
    <h3>CARD #${raw}</h3>
    ${cardHtml(raw, drawnNumbers, true)}
  `;

  const alreadyMine = myCards.includes(raw);
  const takenByOther = otherCards.has(raw);
  const canAdd = !gameRunning && !alreadyMine && !takenByOther && myCards.length < MAX_MY_CARDS;

  if (statusEl) {
    if (alreadyMine) statusEl.textContent = "Status: Already in your selected cards.";
    else if (takenByOther) statusEl.textContent = "Status: Currently taken by another player.";
    else if (gameRunning) statusEl.textContent = "Status: Available (game in progress, cannot add right now).";
    else if (myCards.length >= MAX_MY_CARDS) statusEl.textContent = `Status: Available (maximum ${MAX_MY_CARDS} cards reached).`;
    else statusEl.textContent = "Status: Available to select.";
  }

  if (addBtn) {
    addBtn.disabled = !canAdd;
  }
}

function addViewedCard() {
  const numInput = document.getElementById("viewCardNumberInput");
  if (!numInput) return;

  const cardNo = Number(numInput.value);
  addCard(cardNo);
  renderCardViewer();
}

/* CARD SELECTION */
function addCard(number = null) {
  const user = getAccount();
  if (!user) {
    openAccount();
    return;
  }

  if (gameRunning) {
    showNotice("You cannot change cards while a game is running.");
    return;
  }

  const inputEl = document.getElementById("cardInput");
  const n = Number(number ?? (inputEl ? inputEl.value : 0));

  if (!Number.isInteger(n) || n < 1 || n > TOTAL_CARDS) {
    showNotice(`Enter a card number from 1 to ${TOTAL_CARDS}.`);
    return;
  }

  if (myCards.includes(n)) {
    showNotice(`Card #${n} is already selected.`);
    return;
  }

  if (myCards.length >= MAX_MY_CARDS) {
    showNotice(`Maximum ${MAX_MY_CARDS} cards allowed.`);
    return;
  }

  if (otherCards.has(n)) {
    showNotice(`Card #${n} is currently taken by another player.`);
    return;
  }

  myCards.push(n);
  cardBets[n] = Number(settings.bet) || GAME_CONFIG.defaultCardBet;
  if (inputEl && number === null) inputEl.value = "";

  renderBoard();
  renderMyCards();
  updateStats();
}

function removeCard(n) {
  if (gameRunning) return;

  myCards = myCards.filter(x => x !== n);
  delete cardBets[n];

  renderBoard();
  renderMyCards();
  updateStats();
}

function removeLastCard() {
  if (myCards.length) removeCard(myCards[myCards.length - 1]);
}

function renderBoard() {
  const board = document.getElementById("board");
  if (!board) return;

  if (board.children.length !== TOTAL_CARDS) {
    let html = "";
    for (let i = 1; i <= TOTAL_CARDS; i++) {
      html += `<button type="button" class="tile" data-card-no="${i}" onclick="addCard(${i})">${i}</button>`;
    }
    board.innerHTML = html;
  }

  const tiles = board.children;
  for (let i = 0; i < TOTAL_CARDS; i++) {
    const cardNo = i + 1;
    const tile = tiles[i];
    if (!tile) continue;
    const selected = myCards.includes(cardNo);
    const takenByOther = otherCards.has(cardNo);

    tile.classList.toggle("selected", selected);
    tile.classList.toggle("other-selected", !selected && takenByOther);
    tile.disabled = Boolean(takenByOther || gameRunning);
  }

  const statusEl = document.getElementById("boardStatus");
  if (statusEl) {
    statusEl.textContent = `${Math.max(0, TOTAL_CARDS - otherCards.size)} available`;
  }
}

function renderMyCards() {
  const box = document.getElementById("myCards");
  if (!box) return;

  const slots = [];
  for (let i = 0; i < MAX_MY_CARDS; i++) {
    const n = myCards[i];
    if (n !== undefined) {
      const currentBet = cardBets[n] ?? settings.bet ?? GAME_CONFIG.defaultCardBet;
      slots.push(`
        <div class="card-box">
          <div class="card-top">
            <strong>CARD #${n}</strong>
            <button type="button" class="remove" onclick="removeCard(${n})" aria-label="Remove card ${n}">×</button>
          </div>
          ${cardHtml(n, drawnNumbers)}
          <div class="bet-row">
            <label for="betInput_${n}">BET</label>
            <input id="betInput_${n}" type="number" min="1" step="1" value="${currentBet}"
              ${gameRunning ? "disabled" : ""}
              oninput="previewCardBet(${n}, this.value)"
              onchange="setCardBet(${n}, this.value)">
          </div>
        </div>
      `);
    } else {
      slots.push(`
        <div class="card-box empty-slot">
          <span>SLOT ${i + 1} · EMPTY</span>
        </div>
      `);
    }
  }

  box.innerHTML = slots.join("");

  const total = myCards.reduce((s, n) => s + Number(cardBets[n] || 0), 0);
  const betTotalEl = document.getElementById("betTotal");
  if (betTotalEl) {
    betTotalEl.textContent = "Bet: " + formatCurrency(total);
  }
}

function previewCardBet(n, value) {
  const amount = Math.floor(Number(value));
  if (!Number.isSafeInteger(amount) || amount < 1) return;
  cardBets[n] = amount;

  const total = myCards.reduce((s, cardId) => s + Number(cardBets[cardId] || 0), 0);
  const betTotalEl = document.getElementById("betTotal");
  if (betTotalEl) {
    betTotalEl.textContent = "Bet: " + formatCurrency(total);
  }
  updateStats();
}

function setCardBet(n, value) {
  const amount = Math.floor(Number(value));
  if (!Number.isSafeInteger(amount) || amount < 1) {
    showNotice("Enter a valid bet of at least 1 BIRR.");
    cardBets[n] = Number(settings.bet) || GAME_CONFIG.defaultCardBet;
    renderMyCards();
    updateStats();
    return;
  }

  cardBets[n] = amount;
  renderMyCards();
  updateStats();
}

function updateStats() {
  const totalOtherCards = otherPlayerCards.length;

  const myCardCountEl = document.getElementById("myCardCount");
  if (myCardCountEl) {
    myCardCountEl.textContent = `${myCards.length} / ${MAX_MY_CARDS}`;
  }

  const playerCountEl = document.getElementById("playerCount");
  if (playerCountEl) {
    playerCountEl.textContent = totalOtherCards + 1;
  }

  const payoutLabelEl = document.getElementById("payoutStatLabel");
  if (payoutLabelEl && typeof UI_CONFIG !== "undefined") {
    payoutLabelEl.textContent = UI_CONFIG.payoutStatLabel;
  }

  const payoutEl = document.getElementById("payoutDisplay");
  if (payoutEl) {
    const userBets = myCards.reduce((sum, cardNo) => sum + Number(cardBets[cardNo] || 0), 0);
    const otherBets = totalOtherCards * (Number(settings.otherPlayerBet) || 0);
    const estPool = userBets + otherBets;
    const winPct = Number(settings.winnerPercent) || GAME_CONFIG.winnerPercent;
    const estPayout = Math.floor((estPool * winPct) / 100);
    payoutEl.textContent = formatCurrency(estPayout);
  }
}

/* OTHER PLAYERS */
let otherJoinInterval = null;
let targetOtherPlayers = 0;

function stopOtherPlayers() {
  clearInterval(otherJoinInterval);
  otherJoinInterval = null;
}

function getRandomOtherPlayerCount() {
  const minPlayers = Math.max(0, Number(GAME_CONFIG.otherPlayersMin) || 0);
  const maxPlayers = Math.max(minPlayers, getDynamicOtherPlayersMax());
  const randomCount = Math.floor(Math.random() * (maxPlayers - minPlayers + 1)) + minPlayers;
  const maxAllowed = Math.max(0, TOTAL_CARDS - myCards.length);
  return Math.min(randomCount, maxAllowed);
}

function getAvailableOtherCards() {
  const available = [];
  for (let i = 1; i <= TOTAL_CARDS; i++) {
    if (!myCards.includes(i) && !otherCards.has(i)) {
      available.push(i);
    }
  }
  for (let i = available.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [available[i], available[j]] = [available[j], available[i]];
  }
  return available;
}

function startOtherPlayers() {
  stopOtherPlayers();
  otherCards.clear();
  otherPlayerCards = [];

  targetOtherPlayers = getRandomOtherPlayerCount();
  const pool = getAvailableOtherCards();

  renderBoard();
  updateStats();

  if (targetOtherPlayers === 0) return;

  const stepMs = 450;

  otherJoinInterval = setInterval(() => {
    if (gameRunning) {
      stopOtherPlayers();
      return;
    }

    const remaining = targetOtherPlayers - otherPlayerCards.length;
    if (remaining <= 0 || pool.length === 0) {
      stopOtherPlayers();
      return;
    }

    const batchSize = (remaining >= 2 && Math.random() < 0.35) ? 2 : 1;
    let added = 0;

    while (added < batchSize && otherPlayerCards.length < targetOtherPlayers && pool.length > 0) {
      const candidate = pool.pop();
      if (candidate !== undefined && !myCards.includes(candidate) && !otherCards.has(candidate)) {
        otherCards.add(candidate);
        otherPlayerCards.push(candidate);
        added++;
      }
    }

    renderBoard();
    updateStats();

    if (otherPlayerCards.length >= targetOtherPlayers || pool.length === 0) {
      stopOtherPlayers();
    }
  }, stepMs);
}

/* COUNTDOWN AND GAME CONTROL */
function stopLobby() {
  stopOtherPlayers();
  clearInterval(countdownInterval);
  clearInterval(drawInterval);
  clearTimeout(nextGameTimeout);

  countdownInterval = null;
  drawInterval = null;
  nextGameTimeout = null;
}

function beginLobby() {
  stopLobby();

  const statusEl = document.getElementById("gameStatus");
  const countEl = document.getElementById("countdown");
  const labelEl = document.getElementById("countLabel");
  const ballEl = document.getElementById("currentBall");
  const currentLabelEl = document.getElementById("currentLabel");

  if (!getAccount()) {
    if (statusEl) statusEl.textContent = "TELEGRAM ONLY";
    if (countEl) countEl.textContent = "--";
    return;
  }

  drawnNumbers = [];
  drawnSet.clear();

  if (ballEl) ballEl.textContent = "--";
  if (currentLabelEl) currentLabelEl.textContent = "Waiting for game";

  resetDrawnNumbersDisplay();

  gameRunning = false;
  winnerFound = false;

  countdownSeconds = Number(settings.countdown) || GAME_CONFIG.countdownSeconds;

  if (statusEl) statusEl.textContent = "WAITING";
  if (labelEl) labelEl.textContent = "NEXT GAME IN";
  if (countEl) countEl.textContent = countdownSeconds;

  renderMyCards();
  renderBoard();
  startOtherPlayers();

  countdownInterval = setInterval(startCountdown, 1000);
}

function resetDrawnNumbersDisplay() {
  const container = document.getElementById("drawnNumbers");
  const countEl = document.getElementById("drawCount");
  const mirrorEl = document.getElementById("drawCountMirror");

  if (container) {
    container.innerHTML = '<span class="muted">Numbers will appear here.</span>';
  }
  if (countEl) countEl.textContent = "0 / 75";
  if (mirrorEl) mirrorEl.textContent = "0 / 75";
}

function drawnNumbersElement() {
  resetDrawnNumbersDisplay();
}

function startCountdown() {
  if (!getAccount()) {
    stopLobby();
    return;
  }

  countdownSeconds--;
  const countEl = document.getElementById("countdown");
  if (countEl) countEl.textContent = Math.max(0, countdownSeconds);

  if (countdownSeconds <= 0) {
    clearInterval(countdownInterval);
    countdownInterval = null;
    beginGame();
  }
}

async function beginGame() {
  if (gameRunning) return;

  const user = getAccount();
  if (!user) {
    openAccount();
    return;
  }

  stopOtherPlayers();

  const totalBet = myCards.reduce((s, n) => s + Number(cardBets[n] || 0), 0);
  const spendableBalance = getAvailableBalance(user);
  const statusEl = document.getElementById("gameStatus");
  const countEl = document.getElementById("countdown");
  const labelEl = document.getElementById("countLabel");
  const ballEl = document.getElementById("currentBall");
  const currentLabelEl = document.getElementById("currentLabel");

  if (totalBet > spendableBalance) {
    showNotice("Insufficient available balance for selected bets (pending withdrawals are locked).");
    if (statusEl) statusEl.textContent = "INSUFFICIENT BALANCE";
    if (countEl) countEl.textContent = "--";
    nextGameTimeout = setTimeout(() => beginLobby(), 3000);
    return;
  }

  gameRunning = true;
  winnerFound = false;

  drawnNumbers = [];
  drawnSet.clear();

  activeUserPool = totalBet;
  activeOtherPool = otherPlayerCards.length * (Number(settings.otherPlayerBet) || 0);
  activePool = activeUserPool + activeOtherPool;

  if (totalBet > 0) {
    user.balance = Number(user.balance || 0) - totalBet;
    addCumulativeBetAmount(totalBet, user);
    addTransaction(user, "GAME BET", -totalBet, "Bets for game " + gameNumber);
  }

  if (myCards.length > 0) {
    recordUserGamePlayed(user);
    await processPendingReferralBonus(user);
  }

  await syncUserWithSupabase(user);
  updateAccountUI();

  if (statusEl) statusEl.textContent = "GAME RUNNING";
  if (labelEl) labelEl.textContent = "GAME IN PROGRESS";
  if (countEl) countEl.textContent = "LIVE";

  if (ballEl) ballEl.textContent = "--";
  if (currentLabelEl) currentLabelEl.textContent = "Waiting for first number";

  resetDrawnNumbersDisplay();
  renderMyCards();

  drawInterval = setInterval(
    drawNumber,
    Math.max(500, Number(settings.drawInterval) || GAME_CONFIG.drawIntervalMs)
  );
}

function drawNumber() {
  if (!gameRunning || drawnNumbers.length >= 75) return;

  let n;
  do {
    n = Math.floor(Math.random() * 75) + 1;
  } while (drawnSet.has(n));

  drawnSet.add(n);
  drawnNumbers.push(n);

  const formattedBall = formatBingoBall(n);
  const ballEl = document.getElementById("currentBall");
  const currentLabelEl = document.getElementById("currentLabel");
  const countEl = document.getElementById("drawCount");
  const mirrorEl = document.getElementById("drawCountMirror");
  const drawnContainer = document.getElementById("drawnNumbers");

  if (ballEl) ballEl.textContent = formattedBall;
  if (currentLabelEl) currentLabelEl.textContent = "Called " + formattedBall;
  playBallDrawSound();
  speakBingoBall(n);

  if (countEl) countEl.textContent = drawnNumbers.length + " / 75";
  if (mirrorEl) mirrorEl.textContent = drawnNumbers.length + " / 75";

  if (drawnContainer) {
    drawnContainer.innerHTML = drawnNumbers.map((v, i) =>
      `<span class="ball ${i === drawnNumbers.length - 1 ? "latest" : ""}">${formatBingoBall(v)}</span>`
    ).join("");
    drawnContainer.scrollLeft = drawnContainer.scrollWidth;
  }

  renderMyCards();

  const userWinners = myCards.filter(card => hasBingo(card, drawnNumbers));
  const otherWinners = otherPlayerCards.filter(card => hasBingo(card, drawnNumbers));
  const allWinners = [
    ...userWinners.map(card => ({ type: "user", card })),
    ...otherWinners.map(card => ({ type: "other", card }))
  ];

  if (allWinners.length > 0) {
    const picked = allWinners[Math.floor(Math.random() * allWinners.length)];
    finishGame(picked);
    return;
  }

  if (drawnNumbers.length >= 75) {
    finishGame({ type: "none", card: null });
  }
}

/* SETTLEMENT */
async function finishGame(winner) {
  if (!gameRunning || winnerFound) return;

  winnerFound = true;
  gameRunning = false;
  clearInterval(drawInterval);
  drawInterval = null;

  currentWinner = winner;

  const total = activePool;
  const prize = Math.floor(total * (Number(settings.winnerPercent) || GAME_CONFIG.winnerPercent) / 100);
  const houseCut = total - prize;

  houseBalance += houseCut;

  const user = getAccount();
  const record = {
    gameNumber,
    drawnNumbers: [...drawnNumbers],
    winnerType: winner.type,
    winnerCard: winner.card,
    totalPool: total,
    prize,
    houseCut,
    date: new Date().toISOString(),
    username: winner.type === "user" ? user?.username : null
  };

  if (winner.type === "user" && user) {
    user.balance = Number(user.balance || 0) + prize;
    addTransaction(user, "GAME WIN", prize, "Won game " + gameNumber);
  }

  if (user) {
    await syncUserWithSupabase(user);
  }

  await saveGameRecordToSupabase(record);
  await loadGameHistoryFromSupabase(20);

  updateAccountUI();
  renderMyCards();

  const statusEl = document.getElementById("gameStatus");
  const labelEl = document.getElementById("countLabel");
  const countEl = document.getElementById("countdown");
  const detailsEl = document.getElementById("winnerDetails");

  if (statusEl) statusEl.textContent = "GAME FINISHED";
  if (labelEl) labelEl.textContent = "GAME COMPLETE";
  if (countEl) countEl.textContent = "DONE";

  const winnerTitle = winner.type === "user"
    ? "YOU WON!"
    : (winner.type === "other" || winner.type === "simulated")
      ? "OTHER PLAYER WON"
      : "NO WINNER";

  if (detailsEl) {
    detailsEl.innerHTML = `
    <div class="winner-card">
      <p><strong>${safe(winnerTitle)}</strong></p>
      <p>Game number: ${safe(record.gameNumber)}</p>
      <p>Winning card: ${record.winnerCard ? "#" + safe(record.winnerCard) : "None"}</p>
      <p>Total pool: ${formatCurrency(total)}</p>
      <p>Prize: ${formatCurrency(prize)}</p>
      <p>House share: ${formatCurrency(houseCut)}</p>
    </div>
    ${winningCardBlock(winner.card, record.drawnNumbers, "WINNING CARD")}
    <p>Numbers drawn (${record.drawnNumbers.length}): ${safe(record.drawnNumbers.map(formatBingoBall).join(", "))}</p>`;
  }

  openModal("winnerModal");

  gameNumber++;
  const gameNumberEl = document.getElementById("gameNumber");
  if (gameNumberEl) gameNumberEl.textContent = gameNumber;

  myCards = [];
  cardBets = {};

  otherCards.clear();
  otherPlayerCards = [];

  renderMyCards();
  renderBoard();
  updateStats();

  nextGameTimeout = setTimeout(() => {
    closeModal("winnerModal");
    beginLobby();
  }, Number(settings.nextGameDelay) || GAME_CONFIG.nextGameDelayMs);
}