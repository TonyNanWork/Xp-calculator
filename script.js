"use strict";

(function () {
  if (typeof XP_TABLE !== "object") {
    console.error("XP_TABLE is missing. Make sure xp-data.js is loaded before script.js.");
    return;
  }

  const STORAGE_KEY = "seriesXpPlannerState";
  const XP_ENTRIES = Object.entries(XP_TABLE).map(([level, xp]) => [Number(level), Number(xp)]);
  const XP_MAP = new Map(XP_ENTRIES);
  const LEVELS = XP_ENTRIES.map(([level]) => level);
  const MIN_LEVEL = Math.min(...LEVELS);
  const MAX_LEVEL = Math.max(...LEVELS);
  const numberFormatter = new Intl.NumberFormat("en-US");

  const DOM = {
    currentLevel: document.getElementById("current-level"),
    targetLevel: document.getElementById("target-level"),
    currentXp: document.getElementById("current-xp"),
    xpHint: document.getElementById("xp-hint"),
    xpNeeded: document.getElementById("xp-needed"),
    levelsRemaining: document.getElementById("levels-remaining"),
    ccWins: document.getElementById("cc-wins"),
    ccDetail: document.getElementById("cc-detail"),
    frontlineWins: document.getElementById("frontline-wins"),
    frontlineDetail: document.getElementById("frontline-detail"),
    validationMessage: document.getElementById("validation-message"),
    storageStatus: document.getElementById("storage-status"),
  };

  const MATCH_TYPES = {
    "cc-win": { xp: 900 },
    "cc-loss": { xp: 700 },
    "frontline-first": { xp: 1500 },
    "frontline-second": { xp: 1250 },
    "frontline-third": { xp: 1000 },
    "rival-wings-win": { xp: 1250 },
    "rival-wings-loss": { xp: 750 },
  };

  const state = {
    isRestoringState: false,
    lastHashState: "",
    storageHealthy: detectLocalStorage(),
  };

  init();

  function init() {
    populateLevelOptions(DOM.currentLevel);
    populateLevelOptions(DOM.targetLevel);
    wireMatchButtons();

    const savedState = loadState();
    updateStorageStatus();

    state.isRestoringState = true;
    if (savedState) {
      applyStateToInputs(savedState);
    } else {
      DOM.currentLevel.value = "10";
      DOM.targetLevel.value = "30";
      DOM.currentXp.value = "0";
    }
    state.isRestoringState = false;

    enforceXpBounds();
    updateTargetOptions();
    handleStateChange();

    DOM.currentLevel.addEventListener("change", handleStateChange);
    DOM.targetLevel.addEventListener("change", handleStateChange);
    DOM.currentXp.addEventListener("input", handleStateChange);
  }

  function wireMatchButtons() {
    Object.entries(MATCH_TYPES).forEach(([id, config]) => {
      const button = document.getElementById(id);
      if (button) {
        button.addEventListener("click", () => applyMatchReward(config.xp));
      }
    });
  }

  function populateLevelOptions(selectEl) {
    selectEl.innerHTML = "";
    for (let level = MIN_LEVEL; level <= MAX_LEVEL; level += 1) {
      const option = document.createElement("option");
      option.value = String(level);
      option.textContent = `Level ${level}`;
      selectEl.appendChild(option);
    }
  }

  function getXpToNext(level) {
    return XP_MAP.get(level + 1) ?? 0;
  }

  function formatNumber(value) {
    return numberFormatter.format(Math.max(0, Math.round(value)));
  }

  function enforceXpBounds() {
    const currentLevel = Number(DOM.currentLevel.value);
    const xpToNext = getXpToNext(currentLevel);
    const maxXp = Math.max(0, xpToNext);
    DOM.currentXp.max = maxXp;

    if (maxXp === 0) {
      DOM.currentXp.value = "0";
      DOM.currentXp.disabled = true;
    } else {
      DOM.currentXp.disabled = false;
      const currentValue = Number(DOM.currentXp.value) || 0;
      if (currentValue > maxXp) {
        DOM.currentXp.value = String(maxXp);
      } else if (currentValue < 0) {
        DOM.currentXp.value = "0";
      }
    }

    DOM.xpHint.textContent =
      maxXp > 0
        ? `Out of ${formatNumber(maxXp)} XP to reach level ${Math.min(MAX_LEVEL, currentLevel + 1)}.`
        : "At the level cap.";
  }

  function updateTargetOptions() {
    const currentLevel = Number(DOM.currentLevel.value);
    const hasHigherLevel = currentLevel < MAX_LEVEL;
    Array.from(DOM.targetLevel.options).forEach((option) => {
      const level = Number(option.value);
      option.disabled = hasHigherLevel ? level <= currentLevel : level < MAX_LEVEL;
    });

    if (hasHigherLevel && Number(DOM.targetLevel.value) <= currentLevel) {
      DOM.targetLevel.value = String(currentLevel + 1);
    } else if (!hasHigherLevel) {
      DOM.targetLevel.value = String(MAX_LEVEL);
    }

    const needsHigherTarget = Number(DOM.targetLevel.value) <= currentLevel;
    if (!hasHigherLevel) {
      showValidation("You are already at the Series cap (Level 30).");
    } else if (needsHigherTarget) {
      showValidation("Target level must be higher than the current level.");
    } else {
      hideValidation();
    }
  }

  function showValidation(message) {
    if (!DOM.validationMessage) {
      return;
    }
    DOM.validationMessage.hidden = false;
    DOM.validationMessage.textContent = message;
  }

  function hideValidation() {
    if (!DOM.validationMessage) {
      return;
    }
    DOM.validationMessage.hidden = true;
    DOM.validationMessage.textContent = "";
  }

  function calculateXpNeeded(currentLevel, targetLevel, currentXp) {
    if (targetLevel <= currentLevel) {
      return 0;
    }

    let remaining = Math.max(0, getXpToNext(currentLevel) - currentXp);
    for (let level = currentLevel + 1; level < targetLevel; level += 1) {
      remaining += getXpToNext(level);
    }
    return remaining;
  }

  function simulateMatches(matchXp) {
    const currentLevel = Number(DOM.currentLevel.value);
    const targetLevel = Number(DOM.targetLevel.value);
    let level = currentLevel;
    let xpProgress = Number(DOM.currentXp.value) || 0;
    let wins = 0;

    if (matchXp <= 0) {
      return { wins: Infinity };
    }

    if (level >= targetLevel) {
      return { wins: 0, levelReached: level, progressLeft: xpProgress };
    }

    const maxIterations = 5000;
    while (level < targetLevel && wins < maxIterations && level < MAX_LEVEL) {
      const xpNeeded = getXpToNext(level);
      if (xpNeeded <= 0) {
        break;
      }

      xpProgress += matchXp;
      wins += 1;

      let xpThreshold = xpNeeded;
      while (level < targetLevel && xpThreshold > 0 && xpProgress >= xpThreshold) {
        xpProgress -= xpThreshold;
        level += 1;
        xpThreshold = getXpToNext(level);
      }
    }

    if (wins >= maxIterations && level < targetLevel) {
      return { wins: Infinity };
    }

    return {
      wins,
      levelReached: Math.min(level, targetLevel),
      progressLeft: xpProgress,
    };
  }

  function describeSimulation(simResult) {
    const targetLevel = Number(DOM.targetLevel.value);

    if (!simResult || simResult.wins === Infinity) {
      return "Not enough information to project those wins.";
    }

    if (simResult.levelReached >= targetLevel) {
      const xpNeeded = getXpToNext(targetLevel);
      const percent = xpNeeded > 0 ? Math.round((simResult.progressLeft / xpNeeded) * 100) : 0;
      return percent > 0
        ? `Ends at level ${targetLevel} with ~${formatNumber(simResult.progressLeft)} XP (${percent}% of the level).`
        : `Reaches level ${targetLevel}.`;
    }

    return `Stops at level ${simResult.levelReached} with ~${formatNumber(simResult.progressLeft)} XP.`;
  }

  function updateResults() {
    enforceXpBounds();
    updateTargetOptions();

    const currentLevel = Number(DOM.currentLevel.value);
    const targetLevel = Number(DOM.targetLevel.value);
    const currentXp = Number(DOM.currentXp.value) || 0;

    const xpRemaining = calculateXpNeeded(currentLevel, targetLevel, currentXp);
    DOM.xpNeeded.textContent = `${formatNumber(xpRemaining)} EXP`;

    if (currentLevel >= targetLevel) {
      DOM.levelsRemaining.textContent =
        targetLevel >= MAX_LEVEL ? "At the level cap." : "Already at or above target.";
    } else {
      const levelsToGo = targetLevel - currentLevel;
      DOM.levelsRemaining.textContent = `${levelsToGo} level${levelsToGo > 1 ? "s" : ""} to go.`;
    }

    const ccSim = simulateMatches(MATCH_TYPES["cc-win"].xp);
    DOM.ccWins.textContent =
      ccSim && ccSim.wins !== Infinity ? `${ccSim.wins} win${ccSim.wins === 1 ? "" : "s"}` : "—";
    DOM.ccDetail.textContent = describeSimulation(ccSim);

    const frontlineSim = simulateMatches(MATCH_TYPES["frontline-first"].xp);
    DOM.frontlineWins.textContent =
      frontlineSim && frontlineSim.wins !== Infinity
        ? `${frontlineSim.wins} win${frontlineSim.wins === 1 ? "" : "s"}`
        : "—";
    DOM.frontlineDetail.textContent = describeSimulation(frontlineSim);

    const atLevelCap = currentLevel >= MAX_LEVEL;
    Object.keys(MATCH_TYPES).forEach((id) => {
      const button = document.getElementById(id);
      if (button) {
        button.disabled = atLevelCap;
      }
    });
  }

  function saveState() {
    if (state.isRestoringState) {
      return;
    }

    const payload = {
      currentLevel: Number(DOM.currentLevel.value),
      targetLevel: Number(DOM.targetLevel.value),
      currentXp: Number(DOM.currentXp.value) || 0,
    };

    persistState(payload);
  }

  function persistState(payload) {
    persistToLocalStorage(payload);
    persistToHash(payload);
  }

  function persistToLocalStorage(payload) {
    if (!state.storageHealthy) {
      return;
    }

    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      state.storageHealthy = true;
      updateStorageStatus();
    } catch {
      state.storageHealthy = false;
      updateStorageStatus();
    }
  }

  function persistToHash(payload) {
    try {
      const encoded = encodeURIComponent(JSON.stringify(payload));
      if (encoded === state.lastHashState) {
        return;
      }

      state.lastHashState = encoded;
      const baseUrl = window.location.href.split("#")[0];
      const newHash = `state=${encoded}`;
      if (window.history && window.history.replaceState) {
        window.history.replaceState(null, "", `${baseUrl}#${newHash}`);
      } else {
        window.location.hash = newHash;
      }
    } catch {
      // ignore hash persistence issues
    }
  }

  function loadState() {
    const fromLocal = readLocalStorage();
    if (fromLocal) {
      persistToHash(fromLocal);
      return fromLocal;
    }

    const fromHash = readHashState();
    if (fromHash) {
      persistToLocalStorage(fromHash);
      return fromHash;
    }

    return null;
  }

  function readLocalStorage() {
    if (!state.storageHealthy) {
      return null;
    }

    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return null;
      }
      return validateState(JSON.parse(raw));
    } catch {
      state.storageHealthy = false;
      updateStorageStatus();
      return null;
    }
  }

  function readHashState() {
    try {
      const match = window.location.hash.match(/state=([^&]+)/);
      if (!match || !match[1]) {
        return null;
      }

      state.lastHashState = match[1];
      return validateState(JSON.parse(decodeURIComponent(match[1])));
    } catch {
      return null;
    }
  }

  function validateState(candidate) {
    if (
      typeof candidate === "object" &&
      candidate !== null &&
      Number.isFinite(candidate.currentLevel) &&
      Number.isFinite(candidate.targetLevel) &&
      Number.isFinite(candidate.currentXp)
    ) {
      return candidate;
    }
    return null;
  }

  function detectLocalStorage() {
    try {
      const testKey = "__series_xp_test__";
      window.localStorage.setItem(testKey, "1");
      window.localStorage.removeItem(testKey);
      return true;
    } catch {
      return false;
    }
  }

  function updateStorageStatus() {
    if (!DOM.storageStatus) {
      return;
    }

    if (state.storageHealthy) {
      DOM.storageStatus.textContent = "Progress auto-saves in this browser.";
    } else {
      DOM.storageStatus.textContent =
        "Local storage is unavailable—progress stays in this tab's URL.";
    }
  }

  function handleStateChange() {
    updateResults();
    saveState();
  }

  function applyMatchReward(matchXp) {
    let level = Number(DOM.currentLevel.value);
    let xpProgress = Number(DOM.currentXp.value) || 0;

    if (level >= MAX_LEVEL) {
      return;
    }

    let xpNeeded = getXpToNext(level);
    if (xpNeeded <= 0) {
      return;
    }

    xpProgress += Math.max(1, Math.round(matchXp));

    while (level < MAX_LEVEL && xpProgress >= xpNeeded && xpNeeded > 0) {
      xpProgress -= xpNeeded;
      level += 1;
      xpNeeded = getXpToNext(level);
    }

    if (level >= MAX_LEVEL) {
      level = MAX_LEVEL;
      xpProgress = 0;
    }

    DOM.currentLevel.value = String(level);
    DOM.currentXp.value = String(Math.max(0, Math.round(xpProgress)));
    handleStateChange();
  }

  function applyStateToInputs(savedState) {
    const safeLevel = Math.min(Math.max(MIN_LEVEL, Math.round(savedState.currentLevel)), MAX_LEVEL);
    DOM.currentLevel.value = String(safeLevel);
    const safeTarget = Math.min(Math.max(safeLevel + 1, Math.round(savedState.targetLevel)), MAX_LEVEL);
    DOM.targetLevel.value = String(safeTarget);
    DOM.currentXp.value = String(Math.max(0, Math.round(savedState.currentXp)));
  }
})();
