/**
 * ReadFrog 單字複習教室 — 核心互動與多本字典 SRS 學習引擎
 * 支援 decks/ 專屬目錄多本字典動態載入、各本獨立進度持久化、
 * Web Speech 語音朗讀、單字總覽清單、聽力連播與本地 CSV 即時匯入記憶。
 */

(function () {
  "use strict";

  const STORAGE_KEYS = {
    LEGACY_PROGRESS: "readfrog_vocab09_progress_v1",
    PROGRESS_BY_DECK: "readfrog_progress_by_deck_v2",
    SETTINGS: "readfrog_vocab09_settings_v1",
    CUSTOM_DECKS: "readfrog_custom_decks_v1",
  };

  // 全域字典註冊表（供 decks/*.js 動態呼叫）
  const deckRegistry = {};
  window.registerVocabDeck = function (deckId, meta, records) {
    if (!deckId || !Array.isArray(records)) return;
    deckRegistry[deckId] = {
      id: deckId,
      meta: meta || { id: deckId, name: deckId, totalCount: records.length },
      records: records,
      isCustom: false,
    };
  };

  // 全域狀態管理
  const state = {
    manifest: Array.isArray(window.vocabManifest) ? window.vocabManifest.slice() : [],
    customDecks: {}, // { [deckId]: { id, name, sourceFile, totalCount, records } }
    currentDeckId: "",
    vocab: [],
    deck: [], // 依難度篩選後的字卡陣列
    currentDeckPos: 0,
    isRevealed: false,
    currentView: "flashcard", // 'flashcard' | 'list' | 'audio'
    allProgress: {}, // { [deckId]: { [wordId]: { status, reps, lastRatedAt } } }
    undoStack: [], // 撤銷堆疊
    settings: {
      theme: "light",
      accent: "en-US",
      rate: 1.0,
      autoSpeak: false,
      alwaysReveal: false,
      showTips: true,
      deckLevels: ["A1", "A2", "B1", "B2", "C1", "C2"],
      lastDeckId: "",
    },
    listFilter: {
      query: "",
      level: "ALL",
      status: "ALL",
      pos: "ALL",
      hideDef: false,
    },
    audio: {
      isPlaying: false,
      currentPos: 0,
      playlist: [],
      token: 0,
      timerId: null,
    },
    autoSpeak: {
      token: 0,
      timerId: null,
    },
    voices: [],
  };

  // =========================================================================
  // DOM 元件快取
  // =========================================================================
  const el = {
    deckSelector: document.getElementById("deck-selector"),
    countNew: document.getElementById("count-new"),
    countLearning: document.getElementById("count-learning"),
    countReview: document.getElementById("count-review"),
    srsPill: document.getElementById("srs-counter-pill"),
    viewTabs: document.querySelectorAll(".view-tab"),
    views: {
      flashcard: document.getElementById("view-flashcard"),
      list: document.getElementById("view-list"),
      audio: document.getElementById("view-audio"),
    },

    // 頂部控制
    chkDarkMode: document.getElementById("chk-dark-mode"),
    btnUndo: document.getElementById("btn-undo"),
    btnMenu: document.getElementById("btn-menu"),
    settingsMenu: document.getElementById("settings-menu"),
    selectAccent: document.getElementById("select-accent"),
    rangeRate: document.getElementById("range-rate"),
    rateLabel: document.getElementById("rate-label"),
    chkAutoSpeak: document.getElementById("chk-auto-speak"),
    chkAlwaysReveal: document.getElementById("chk-always-reveal"),
    chkShowTips: document.getElementById("chk-show-tips"),
    btnDeckLevelAll: document.getElementById("btn-deck-level-all"),
    deckLevelCheckboxes: document.querySelectorAll("#deck-level-checkboxes input[type='checkbox']"),
    btnImportCsv: document.getElementById("btn-import-csv"),
    inputCsvFile: document.getElementById("input-csv-file"),
    btnExportDeckJs: document.getElementById("btn-export-deck-js"),
    btnDeleteCustomDeck: document.getElementById("btn-delete-custom-deck"),
    btnExportProgress: document.getElementById("btn-export-progress"),
    btnImportProgress: document.getElementById("btn-import-progress"),
    inputProgressFile: document.getElementById("input-progress-file"),
    btnResetProgress: document.getElementById("btn-reset-progress"),

    // 字卡元素
    cardStatusBadge: document.getElementById("card-status-badge"),
    cardIndexLabel: document.getElementById("card-index-label"),
    fcWord: document.getElementById("fc-word"),
    btnSpeakWord: document.getElementById("btn-speak-word"),
    fcSentence: document.getElementById("fc-sentence"),
    btnSpeakSentence: document.getElementById("btn-speak-sentence"),
    answerPlaceholder: document.getElementById("answer-placeholder"),
    btnRevealInline: document.getElementById("btn-reveal-inline"),
    answerContent: document.getElementById("answer-content"),
    fcPhonetic: document.getElementById("fc-phonetic"),
    fcPos: document.getElementById("fc-pos"),
    fcLevel: document.getElementById("fc-level"),
    fcDefinition: document.getElementById("fc-definition"),
    fcSentenceTrans: document.getElementById("fc-sentence-trans"),
    fcTipsBox: document.getElementById("fc-tips-box"),
    fcTipsList: document.getElementById("fc-tips-list"),

    // 字卡底部按鈕
    btnPrevCard: document.getElementById("btn-prev-card"),
    btnNextCard: document.getElementById("btn-next-card"),
    revealActionWrap: document.getElementById("reveal-action-wrap"),
    btnShowAnswer: document.getElementById("btn-show-answer"),
    ratingActionWrap: document.getElementById("rating-action-wrap"),
    rateBtns: document.querySelectorAll(".rate-btn"),

    // 清單視圖
    listSearch: document.getElementById("list-search"),
    btnClearSearch: document.getElementById("btn-clear-search"),
    listLevelChips: document.querySelectorAll("#list-level-chips .chip"),
    listStatusFilter: document.getElementById("list-status-filter"),
    listPosFilter: document.getElementById("list-pos-filter"),
    listResultCount: document.getElementById("list-result-count"),
    chkListHideDef: document.getElementById("chk-list-hide-def"),
    vocabListContainer: document.getElementById("vocab-list-container"),

    // 聽力連播視圖
    audioIndexBadge: document.getElementById("audio-index-badge"),
    audioLevelBadge: document.getElementById("audio-level-badge"),
    audioWord: document.getElementById("audio-word"),
    audioPhonetic: document.getElementById("audio-phonetic"),
    audioPos: document.getElementById("audio-pos"),
    audioDefinition: document.getElementById("audio-definition"),
    audioSentence: document.getElementById("audio-sentence"),
    audioSentenceTrans: document.getElementById("audio-sentence-trans"),
    audioTipsBox: document.getElementById("audio-tips-box"),
    audioTipsList: document.getElementById("audio-tips-list"),
    audioPulseDot: document.getElementById("audio-pulse-dot"),
    audioStatusText: document.getElementById("audio-status-text"),
    btnAudioPrev: document.getElementById("btn-audio-prev"),
    btnAudioPlay: document.getElementById("btn-audio-play"),
    iconPlay: document.getElementById("icon-play"),
    iconPause: document.getElementById("icon-pause"),
    btnAudioNext: document.getElementById("btn-audio-next"),
    audioModeSelect: document.getElementById("audio-mode-select"),
    audioRepeatSelect: document.getElementById("audio-repeat-select"),
    audioIntervalSelect: document.getElementById("audio-interval-select"),
    audioScopeSelect: document.getElementById("audio-scope-select"),

    toast: document.getElementById("toast"),
  };

  // =========================================================================
  // 工具函式
  // =========================================================================
  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function escapeRegex(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  let toastTimer = null;
  function showToast(message) {
    if (!el.toast) return;
    el.toast.textContent = message;
    el.toast.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toast.classList.add("hidden");
    }, 2400);
  }

  /**
   * 依據「句中詞形」精準高亮或挖空英文例句中的目標字形。
   */
  function formatSentence(sentence, forms, word, maskTarget) {
    const safeSentence = escapeHtml(sentence || "");
    if (!safeSentence) return "";

    let targetTokens = [];
    if (Array.isArray(forms) && forms.length > 0) {
      if (forms.includes("-")) {
        targetTokens.push(forms.join(""));
      } else {
        targetTokens = forms.filter((t) => t && t.trim().length > 0);
      }
    }
    if (targetTokens.length === 0 && word) {
      targetTokens = [word];
    }

    const uniqueTokens = Array.from(new Set(targetTokens)).sort((a, b) => b.length - a.length);
    const patternParts = uniqueTokens.map((tok) => {
      const escaped = escapeRegex(escapeHtml(tok.trim()));
      return `\\b${escaped}\\b`;
    });

    if (patternParts.length === 0) return safeSentence;

    try {
      const regex = new RegExp(`(${patternParts.join("|")})`, "gi");
      return safeSentence.replace(regex, (match) => {
        if (maskTarget) {
          return `<strong class="sentence-highlight">_____</strong>`;
        }
        return `<strong class="sentence-highlight">${match}</strong>`;
      });
    } catch (_) {
      return safeSentence;
    }
  }

  // =========================================================================
  // 本地持久化（localStorage：設定、各本獨立進度、自訂匯入字典）
  // =========================================================================
  function loadState() {
    try {
      const savedSettings = localStorage.getItem(STORAGE_KEYS.SETTINGS);
      if (savedSettings) {
        const parsed = JSON.parse(savedSettings);
        state.settings = Object.assign({}, state.settings, parsed);
      }
    } catch (_) {}

    try {
      const savedAll = localStorage.getItem(STORAGE_KEYS.PROGRESS_BY_DECK);
      if (savedAll) {
        state.allProgress = JSON.parse(savedAll) || {};
      } else {
        // 自動無痛遷移舊版字典09進度
        const legacy = localStorage.getItem(STORAGE_KEYS.LEGACY_PROGRESS);
        if (legacy) {
          const parsedLegacy = JSON.parse(legacy) || {};
          if (Object.keys(parsedLegacy).length > 0) {
            state.allProgress["字典09"] = parsedLegacy;
            saveAllProgress();
          }
        }
      }
    } catch (_) {}

    try {
      const savedCustom = localStorage.getItem(STORAGE_KEYS.CUSTOM_DECKS);
      if (savedCustom) {
        state.customDecks = JSON.parse(savedCustom) || {};
      }
    } catch (_) {}
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(state.settings));
    } catch (_) {}
  }

  function saveAllProgress() {
    try {
      localStorage.setItem(STORAGE_KEYS.PROGRESS_BY_DECK, JSON.stringify(state.allProgress));
    } catch (_) {}
  }

  function saveCustomDecks() {
    try {
      localStorage.setItem(STORAGE_KEYS.CUSTOM_DECKS, JSON.stringify(state.customDecks));
    } catch (err) {
      showToast("瀏覽器儲存空間不足，此次匯入僅在目前分頁生效");
    }
  }

  function getCurrentProgressMap() {
    const id = state.currentDeckId || "字典09";
    if (!state.allProgress[id]) {
      state.allProgress[id] = {};
    }
    return state.allProgress[id];
  }

  function getItemStatus(itemId) {
    const map = getCurrentProgressMap();
    const rec = map[itemId];
    if (!rec || !rec.status) return "new";
    return rec.status;
  }

  // =========================================================================
  // 多本字典動態載入器（支援 decks/*.js + fallback + 瀏覽器自訂字典）
  // =========================================================================
  function getAllDeckOptions() {
    const list = [];
    const seen = new Set();

    state.manifest.forEach((m) => {
      if (!m || !m.id || seen.has(m.id)) return;
      seen.add(m.id);
      list.push({
        id: m.id,
        name: m.name || m.id,
        totalCount: m.totalCount || 0,
        isCustom: false,
      });
    });

    Object.values(state.customDecks).forEach((cd) => {
      if (!cd || !cd.id || seen.has(cd.id)) return;
      seen.add(cd.id);
      list.push({
        id: cd.id,
        name: `${cd.name || cd.id}（已匯入）`,
        totalCount: Array.isArray(cd.records) ? cd.records.length : 0,
        isCustom: true,
      });
    });

    return list;
  }

  function renderDeckSelector() {
    const options = getAllDeckOptions();
    if (!el.deckSelector) return;

    if (options.length === 0) {
      el.deckSelector.innerHTML = `<option value="">尚無字典</option>`;
      return;
    }

    el.deckSelector.innerHTML = options
      .map((opt) => {
        const countLabel = opt.totalCount > 0 ? ` (${opt.totalCount})` : "";
        return `<option value="${escapeHtml(opt.id)}">${escapeHtml(opt.name)}${countLabel}</option>`;
      })
      .join("");

    if (state.currentDeckId) {
      el.deckSelector.value = state.currentDeckId;
    }

    // 判斷目前字典是否為瀏覽器自訂匯入，決定是否顯示移除按鈕
    const isCustomCurrent = Boolean(state.customDecks[state.currentDeckId]);
    if (el.btnDeleteCustomDeck) {
      el.btnDeleteCustomDeck.classList.toggle("hidden", !isCustomCurrent);
    }
  }

  function loadScriptFile(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error(`無法載入 ${src}`));
      document.head.appendChild(script);
    });
  }

  async function loadDeckData(deckId) {
    // 1. 先檢查瀏覽器自訂匯入字典
    if (state.customDecks[deckId] && Array.isArray(state.customDecks[deckId].records)) {
      return state.customDecks[deckId].records;
    }

    // 2. 檢查已載入記憶體的註冊表
    if (deckRegistry[deckId] && Array.isArray(deckRegistry[deckId].records)) {
      return deckRegistry[deckId].records;
    }

    // 3. 依 manifest 動態載入 decks/<name>.js（並提供 fallbackFile 相容舊檔）
    const entry = state.manifest.find((m) => m.id === deckId);
    const candidates = [];
    if (entry && entry.file) candidates.push(entry.file);
    if (entry && entry.fallbackFile) candidates.push(entry.fallbackFile);
    if (candidates.length === 0) candidates.push(`decks/${deckId}.js`, "vocab_data.js");

    for (const src of candidates) {
      try {
        window.vocabData = undefined;
        await loadScriptFile(src);
        if (deckRegistry[deckId] && Array.isArray(deckRegistry[deckId].records)) {
          return deckRegistry[deckId].records;
        }
        // 相容舊版直接定義 window.vocabData 的資料檔
        if (Array.isArray(window.vocabData)) {
          window.registerVocabDeck(deckId, window.vocabMeta || { id: deckId, name: deckId }, window.vocabData);
          return deckRegistry[deckId].records;
        }
      } catch (_) {
        // 嘗試下一個備援路徑
      }
    }

    return [];
  }

  async function switchDeck(deckId, targetItemId) {
    if (!deckId) return;
    stopSpeaking();
    if (state.audio.isPlaying) stopAudioLoop();

    const records = await loadDeckData(deckId);
    if (!records || records.length === 0) {
      showToast(`無法載入字典「${deckId}」，請確認 decks/ 目錄下有對應 .js 檔`);
      return;
    }

    state.currentDeckId = deckId;
    state.vocab = records;
    state.undoStack = [];
    state.settings.lastDeckId = deckId;
    saveSettings();

    document.title = `ReadFrog 單字複習教室 — ${deckId}`;
    renderDeckSelector();
    rebuildDeck(targetItemId);
    populatePosFilter();
    updateSrsCounters();
    updateUndoButton();

    state.isRevealed = state.settings.alwaysReveal;
    if (state.currentView === "list") {
      renderVocabList();
    } else if (state.currentView === "audio") {
      state.audio.currentPos = 0;
      rebuildAudioPlaylist();
    } else {
      renderFlashcard();
      triggerAutoSpeakForCurrentCard();
    }
  }

  // =========================================================================
  // Web Speech API 語音朗讀引擎
  // =========================================================================
  function initVoices() {
    if (!("speechSynthesis" in window)) return;
    const load = () => {
      state.voices = window.speechSynthesis.getVoices() || [];
    };
    load();
    if (typeof window.speechSynthesis.onvoiceschanged !== "undefined") {
      window.speechSynthesis.onvoiceschanged = load;
    }
  }

  function pickVoice(langCode) {
    if (!state.voices || state.voices.length === 0) return null;
    const lower = langCode.toLowerCase();
    const exactMatches = state.voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith(lower));
    if (exactMatches.length > 0) {
      const preferred = exactMatches.find((v) => /natural|google|aria|jenny|guy|sonia|samantha|hsiaochen/i.test(v.name));
      return preferred || exactMatches[0];
    }
    const baseLang = lower.split("-")[0];
    return state.voices.find((v) => v.lang && v.lang.toLowerCase().startsWith(baseLang)) || null;
  }

  function stopSpeaking() {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    document.querySelectorAll(".speaker-btn.speaking").forEach((b) => b.classList.remove("speaking"));
  }

  function cancelAutoSpeak() {
    state.autoSpeak.token++;
    if (state.autoSpeak.timerId) {
      clearTimeout(state.autoSpeak.timerId);
      state.autoSpeak.timerId = null;
    }
  }

  function waitAutoSpeakMs(ms, token) {
    return new Promise((resolve) => {
      state.autoSpeak.timerId = setTimeout(() => {
        state.autoSpeak.timerId = null;
        resolve(state.autoSpeak.token === token);
      }, ms);
    });
  }

  /**
   * 字卡自動朗誦序列：
   * 先延遲 0.5 秒朗讀單字，唸完後再延遲 1 秒朗讀英文例句。
   */
  async function triggerAutoSpeakForCurrentCard() {
    cancelAutoSpeak();
    if (!state.settings.autoSpeak || state.currentView !== "flashcard") return;
    const item = getCurrentCard();
    if (!item) return;

    const myToken = ++state.autoSpeak.token;

    // 1. 先延遲 0.5 秒，再朗讀單字
    const okBeforeWord = await waitAutoSpeakMs(500, myToken);
    if (!okBeforeWord || !state.settings.autoSpeak || state.currentView !== "flashcard") return;
    if (item.word) {
      await speakText(item.word, state.settings.accent, el.btnSpeakWord);
    }

    if (state.autoSpeak.token !== myToken || !state.settings.autoSpeak || state.currentView !== "flashcard") return;

    // 2. 單字唸完後再延遲 1 秒，再朗讀英文例句
    if (item.sentence) {
      const okBeforeSentence = await waitAutoSpeakMs(1000, myToken);
      if (!okBeforeSentence || !state.settings.autoSpeak || state.currentView !== "flashcard") return;
      await speakText(item.sentence, state.settings.accent, el.btnSpeakSentence);
    }
  }

  function speakText(text, langCode, btnElement) {
    return new Promise((resolve) => {
      if (!("speechSynthesis" in window) || !text) {
        resolve();
        return;
      }
      stopSpeaking();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = langCode || state.settings.accent;
      utter.rate = Number(state.settings.rate) || 1.0;

      const voice = pickVoice(utter.lang);
      if (voice) utter.voice = voice;

      if (btnElement) btnElement.classList.add("speaking");

      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        if (btnElement) btnElement.classList.remove("speaking");
        resolve();
      };

      utter.onend = done;
      utter.onerror = done;

      window.speechSynthesis.speak(utter);
    });
  }

  // =========================================================================
  // 牌組管理與 SRS 統計更新
  // =========================================================================
  const ALL_CEFR_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];

  function getSelectedDeckLevels() {
    if (Array.isArray(state.settings.deckLevels) && state.settings.deckLevels.length > 0) {
      return state.settings.deckLevels;
    }
    return ALL_CEFR_LEVELS.slice();
  }

  function syncDeckLevelCheckboxesUI() {
    const selected = new Set(getSelectedDeckLevels());
    el.deckLevelCheckboxes.forEach((chk) => {
      chk.checked = selected.has(chk.value);
    });
  }

  function rebuildDeck(preserveItemId) {
    const selected = new Set(getSelectedDeckLevels());
    state.deck = state.vocab.filter((item) => {
      // 若該詞條無難度標記且全選時保留；否則比對勾選集合
      if (!item.level) return selected.size === ALL_CEFR_LEVELS.length;
      return selected.has(item.level);
    });

    if (state.deck.length === 0) {
      state.deck = state.vocab.slice();
    }

    if (preserveItemId) {
      const foundIdx = state.deck.findIndex((item) => item.id === preserveItemId);
      state.currentDeckPos = foundIdx >= 0 ? foundIdx : 0;
    } else if (state.currentDeckPos >= state.deck.length) {
      state.currentDeckPos = 0;
    }
  }

  function updateSrsCounters() {
    let newCount = 0;
    let learningCount = 0;
    let masteredCount = 0;

    state.vocab.forEach((item) => {
      const st = getItemStatus(item.id);
      if (st === "mastered") masteredCount++;
      else if (st === "learning") learningCount++;
      else newCount++;
    });

    el.countNew.textContent = String(newCount);
    el.countLearning.textContent = String(learningCount);
    el.countReview.textContent = String(masteredCount);
  }

  function updateUndoButton() {
    el.btnUndo.disabled = state.undoStack.length === 0;
  }

  // =========================================================================
  // 視圖 1：字卡渲染與互動
  // =========================================================================
  function getCurrentCard() {
    if (!state.deck || state.deck.length === 0) return null;
    return state.deck[state.currentDeckPos] || null;
  }

  function renderFlashcard() {
    const item = getCurrentCard();
    if (!item) {
      el.fcWord.textContent = "目前沒有可顯示的單字";
      el.fcSentence.textContent = "";
      return;
    }

    const status = getItemStatus(item.id);
    const statusMeta = {
      new: { text: "新詞條", cls: "status-new" },
      learning: { text: "學習中", cls: "status-learning" },
      mastered: { text: "已掌握", cls: "status-mastered" },
    }[status] || { text: "新詞條", cls: "status-new" };

    el.cardStatusBadge.textContent = statusMeta.text;
    el.cardStatusBadge.className = `status-tag ${statusMeta.cls}`;
    el.cardIndexLabel.textContent = `#${item.id} (${state.currentDeckPos + 1} / ${state.deck.length})`;

    el.fcWord.textContent = item.word;
    el.fcSentence.innerHTML = formatSentence(item.sentence, item.forms, item.word, false);

    el.fcPhonetic.textContent = item.phonetic ? `/${item.phonetic}/` : "";
    el.fcPos.textContent = item.pos || "";

    if (item.level) {
      el.fcLevel.textContent = item.level;
      el.fcLevel.className = `cefr-badge cefr-${item.level}`;
      el.fcLevel.classList.remove("hidden");
    } else {
      el.fcLevel.classList.add("hidden");
    }

    el.fcDefinition.textContent = item.definition;
    el.fcSentenceTrans.textContent = item.sentenceTrans || "";

    if (state.settings.showTips && Array.isArray(item.tips) && item.tips.length > 0) {
      el.fcTipsList.innerHTML = item.tips
        .map(
          (t) =>
            `<li><span class="tip-tag">${escapeHtml(t.label)}</span><span>${escapeHtml(t.content)}</span></li>`
        )
        .join("");
      el.fcTipsBox.classList.remove("hidden");
    } else {
      el.fcTipsBox.classList.add("hidden");
    }

    const shouldShowAnswer = state.isRevealed || state.settings.alwaysReveal;
    el.answerPlaceholder.classList.toggle("hidden", shouldShowAnswer);
    el.answerContent.classList.toggle("hidden", !shouldShowAnswer);
    el.revealActionWrap.classList.toggle("hidden", shouldShowAnswer);
    el.ratingActionWrap.classList.toggle("hidden", !shouldShowAnswer);
  }

  function revealAnswer() {
    if (state.isRevealed) return;
    state.isRevealed = true;
    renderFlashcard();
  }

  function moveCard(delta, skipAutoSpeak) {
    if (state.deck.length === 0) return;
    cancelAutoSpeak();
    stopSpeaking();
    state.currentDeckPos = (state.currentDeckPos + delta + state.deck.length) % state.deck.length;
    state.isRevealed = state.settings.alwaysReveal;
    renderFlashcard();

    if (!skipAutoSpeak && state.settings.autoSpeak) {
      triggerAutoSpeakForCurrentCard();
    }
  }

  function rateCurrentCard(rating) {
    const item = getCurrentCard();
    if (!item) return;

    const progressMap = getCurrentProgressMap();
    const prevRecord = progressMap[item.id] ? Object.assign({}, progressMap[item.id]) : null;
    state.undoStack.push({
      itemId: item.id,
      prevRecord,
      prevDeckPos: state.currentDeckPos,
    });
    if (state.undoStack.length > 50) state.undoStack.shift();

    let nextStatus = "learning";
    let toastMsg = "";
    const prevReps = prevRecord ? Number(prevRecord.reps || 0) : 0;
    let nextReps = prevReps;

    if (rating === 1) {
      nextStatus = "learning";
      nextReps = 0;
      toastMsg = "已標記為「重來」，稍後再次複習";
    } else if (rating === 2) {
      nextStatus = "learning";
      nextReps = Math.max(1, prevReps);
      toastMsg = "已標記為「困難」，列入學習中";
    } else if (rating === 3) {
      nextReps = prevReps + 1;
      nextStatus = nextReps >= 2 ? "mastered" : "learning";
      toastMsg = nextStatus === "mastered" ? "已穩健掌握此詞條！" : "已標記為「良好」";
    } else {
      nextStatus = "mastered";
      nextReps = Math.max(2, prevReps + 1);
      toastMsg = "已標記為「簡單／已掌握」";
    }

    progressMap[item.id] = {
      status: nextStatus,
      reps: nextReps,
      lastRatedAt: Date.now(),
    };

    saveAllProgress();
    updateSrsCounters();
    updateUndoButton();
    showToast(toastMsg);

    if (rating === 1 && state.deck.length > 3) {
      const insertPos = Math.min(state.currentDeckPos + 4, state.deck.length);
      state.deck.splice(insertPos, 0, item);
    }

    moveCard(1);
  }

  function undoLastAction() {
    if (state.undoStack.length === 0) return;
    const snap = state.undoStack.pop();
    const progressMap = getCurrentProgressMap();
    if (snap.prevRecord) {
      progressMap[snap.itemId] = snap.prevRecord;
    } else {
      delete progressMap[snap.itemId];
    }

    saveAllProgress();
    rebuildDeck(snap.itemId);
    state.isRevealed = true;
    updateSrsCounters();
    updateUndoButton();
    renderFlashcard();
    showToast("已撤銷上一步評分");
  }

  // =========================================================================
  // 視圖 2：單字總覽清單模式
  // =========================================================================
  function populatePosFilter() {
    const posSet = new Set();
    state.vocab.forEach((item) => {
      if (item.pos) posSet.add(item.pos);
    });
    const sorted = Array.from(posSet).sort();
    el.listPosFilter.innerHTML =
      `<option value="ALL">所有詞性</option>` +
      sorted.map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join("");
  }

  function renderVocabList() {
    const q = state.listFilter.query.trim().toLowerCase();
    const lv = state.listFilter.level;
    const stFilter = state.listFilter.status;
    const posFilter = state.listFilter.pos;

    const filtered = state.vocab.filter((item) => {
      if (lv !== "ALL" && item.level !== lv) return false;
      if (posFilter !== "ALL" && item.pos !== posFilter) return false;
      if (stFilter !== "ALL" && getItemStatus(item.id) !== stFilter) return false;
      if (q) {
        const hay = `${item.word} ${item.definition} ${item.sentence} ${item.sentenceTrans} ${item.tipsRaw || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    el.listResultCount.textContent = `顯示 ${filtered.length} / ${state.vocab.length} 筆詞條`;
    el.vocabListContainer.classList.toggle("blur-masked", state.listFilter.hideDef);

    if (filtered.length === 0) {
      el.vocabListContainer.innerHTML = `<div class="list-item-card" style="text-align:center;color:var(--text-muted);padding:36px;">找不到符合條件的單字，請嘗試調整搜尋關鍵字或篩選條件。</div>`;
      return;
    }

    const html = filtered
      .map((item) => {
        const status = getItemStatus(item.id);
        const statusLabel = status === "mastered" ? "已掌握" : status === "learning" ? "學習中" : "新詞條";
        const statusClass = status === "mastered" ? "status-mastered" : status === "learning" ? "status-learning" : "status-new";

        const tipsHtml =
          Array.isArray(item.tips) && item.tips.length > 0
            ? `<div class="list-tips-preview">${item.tips
                .map((t) => `<div><strong>${escapeHtml(t.label)}：</strong>${escapeHtml(t.content)}</div>`)
                .join("")}</div>`
            : "";

        return `
          <article class="list-item-card" data-id="${item.id}">
            <div class="list-item-top">
              <div class="list-word-group">
                <span class="list-num">#${item.id}</span>
                <span class="list-word">${escapeHtml(item.word)}</span>
                <button type="button" class="speaker-btn speaker-sm list-speak-word" data-id="${item.id}" title="朗讀單字">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
                </button>
                ${item.phonetic ? `<span class="fc-phonetic">/${escapeHtml(item.phonetic)}/</span>` : ""}
                ${item.pos ? `<span class="fc-pos">${escapeHtml(item.pos)}</span>` : ""}
                ${item.level ? `<span class="cefr-badge cefr-${escapeHtml(item.level)}">${escapeHtml(item.level)}</span>` : ""}
              </div>
              <div class="list-actions">
                <span class="status-tag ${statusClass}">${statusLabel}</span>
                <button type="button" class="btn-jump" data-id="${item.id}">前往字卡</button>
              </div>
            </div>
            <div class="list-def">${escapeHtml(item.definition)}</div>
            <div class="list-sent-row">
              <span>${formatSentence(item.sentence, item.forms, item.word, false)}</span>
              <button type="button" class="speaker-btn speaker-sm list-speak-sent" data-id="${item.id}" title="朗讀例句">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
              </button>
            </div>
            ${item.sentenceTrans ? `<div class="list-sent-trans">${escapeHtml(item.sentenceTrans)}</div>` : ""}
            ${tipsHtml}
          </article>
        `;
      })
      .join("");

    el.vocabListContainer.innerHTML = html;
  }

  function jumpToFlashcardById(itemId) {
    const target = state.vocab.find((v) => v.id === itemId);
    if (!target) return;
    const selected = getSelectedDeckLevels();
    if (target.level && !selected.includes(target.level)) {
      state.settings.deckLevels = Array.from(new Set(selected.concat(target.level)));
      syncDeckLevelCheckboxesUI();
      saveSettings();
    }
    rebuildDeck(itemId);
    state.isRevealed = state.settings.alwaysReveal;
    switchView("flashcard");
    renderFlashcard();
  }

  // =========================================================================
  // 視圖 3：聽力連播模式
  // =========================================================================
  function rebuildAudioPlaylist() {
    const scope = el.audioScopeSelect.value;
    state.audio.playlist = state.vocab.filter((item) => {
      if (scope === "ALL") return true;
      if (scope === "unmastered") return getItemStatus(item.id) !== "mastered";
      return item.level === scope;
    });
    if (state.audio.playlist.length === 0) {
      state.audio.playlist = state.vocab.slice();
    }
    if (state.audio.currentPos >= state.audio.playlist.length) {
      state.audio.currentPos = 0;
    }
    renderAudioCard();
  }

  function renderAudioCard() {
    const item = state.audio.playlist[state.audio.currentPos];
    if (!item) return;

    el.audioIndexBadge.textContent = `#${item.id} (${state.audio.currentPos + 1} / ${state.audio.playlist.length})`;
    if (item.level) {
      el.audioLevelBadge.textContent = item.level;
      el.audioLevelBadge.className = `cefr-badge cefr-${item.level}`;
      el.audioLevelBadge.classList.remove("hidden");
    } else {
      el.audioLevelBadge.classList.add("hidden");
    }

    el.audioWord.textContent = item.word;
    el.audioPhonetic.textContent = item.phonetic ? `/${item.phonetic}/` : "";
    el.audioPos.textContent = item.pos || "";
    el.audioDefinition.textContent = item.definition;
    el.audioSentence.innerHTML = formatSentence(item.sentence, item.forms, item.word, false);
    el.audioSentenceTrans.textContent = item.sentenceTrans || "";

    // 同步顯示記憶技巧（字根字首、字源、搭配等），並遵循右上角「顯示記憶技巧」開關
    if (el.audioTipsBox && el.audioTipsList) {
      if (state.settings.showTips && Array.isArray(item.tips) && item.tips.length > 0) {
        el.audioTipsList.innerHTML = item.tips
          .map(
            (t) =>
              `<li><span class="tip-tag">${escapeHtml(t.label)}</span><span>${escapeHtml(t.content)}</span></li>`
          )
          .join("");
        el.audioTipsBox.classList.remove("hidden");
      } else {
        el.audioTipsList.innerHTML = "";
        el.audioTipsBox.classList.add("hidden");
      }
    }
  }

  function delayMs(ms) {
    return new Promise((resolve) => {
      state.audio.timerId = setTimeout(resolve, ms);
    });
  }

  function stopAudioLoop() {
    state.audio.isPlaying = false;
    state.audio.token++;
    clearTimeout(state.audio.timerId);
    stopSpeaking();
    el.iconPlay.classList.remove("hidden");
    el.iconPause.classList.add("hidden");
    el.audioPulseDot.classList.remove("active");
    el.audioStatusText.textContent = "已暫停聽力連播";
  }

  async function runAudioLoop() {
    if (state.audio.playlist.length === 0) return;
    state.audio.isPlaying = true;
    const myToken = ++state.audio.token;

    el.iconPlay.classList.add("hidden");
    el.iconPause.classList.remove("hidden");
    el.audioPulseDot.classList.add("active");

    while (state.audio.isPlaying && state.audio.token === myToken) {
      const item = state.audio.playlist[state.audio.currentPos];
      if (!item) break;
      renderAudioCard();

      const mode = el.audioModeSelect.value;
      const repeatCount = Number(el.audioRepeatSelect.value) || 1;
      const intervalMs = Number(el.audioIntervalSelect.value) || 2000;

      for (let r = 0; r < repeatCount; r++) {
        if (state.audio.token !== myToken) return;
        el.audioStatusText.textContent = `正在朗讀單字（第 ${r + 1}/${repeatCount} 次）...`;
        await speakText(item.word, state.settings.accent);
        if (state.audio.token !== myToken) return;
        if (r < repeatCount - 1) await delayMs(450);
      }

      if (mode === "word_zh_sentence" && item.definition) {
        if (state.audio.token !== myToken) return;
        el.audioStatusText.textContent = "正在朗讀中文釋義...";
        await delayMs(350);
        await speakText(item.definition, "zh-TW");
      }

      if ((mode === "word_sentence" || mode === "word_zh_sentence") && item.sentence) {
        if (state.audio.token !== myToken) return;
        el.audioStatusText.textContent = "正在朗讀英文例句...";
        await delayMs(450);
        await speakText(item.sentence, state.settings.accent);
      }

      if (state.audio.token !== myToken) return;
      el.audioStatusText.textContent = `等待 ${intervalMs / 1000} 秒後切換下一題...`;
      await delayMs(intervalMs);

      if (state.audio.token !== myToken) return;
      state.audio.currentPos = (state.audio.currentPos + 1) % state.audio.playlist.length;
    }
  }

  // =========================================================================
  // 視圖切換與主題套用
  // =========================================================================
  function switchView(viewName) {
    if (state.currentView === "audio" && viewName !== "audio" && state.audio.isPlaying) {
      stopAudioLoop();
    }
    if (viewName !== "flashcard") {
      cancelAutoSpeak();
      stopSpeaking();
    }
    state.currentView = viewName;

    el.viewTabs.forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === viewName);
    });

    Object.entries(el.views).forEach(([key, section]) => {
      section.classList.toggle("hidden", key !== viewName);
    });

    if (viewName === "list") {
      renderVocabList();
    } else if (viewName === "audio") {
      rebuildAudioPlaylist();
    } else {
      renderFlashcard();
      triggerAutoSpeakForCurrentCard();
    }
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    if (el.chkDarkMode) {
      el.chkDarkMode.checked = theme === "dark";
    }
  }

  function syncAutoSpeakUI() {
    el.chkAutoSpeak.checked = Boolean(state.settings.autoSpeak);
  }

  function setAutoSpeak(enabled, showNotify) {
    state.settings.autoSpeak = Boolean(enabled);
    saveSettings();
    syncAutoSpeakUI();
    if (state.settings.autoSpeak) {
      if (showNotify) showToast("已開啟自動朗誦（0.5 秒唸單字 → 1 秒唸例句）");
      if (state.currentView === "flashcard") {
        triggerAutoSpeakForCurrentCard();
      }
    } else {
      cancelAutoSpeak();
      stopSpeaking();
      if (showNotify) showToast("已關閉自動朗誦");
    }
  }

  function syncAlwaysRevealUI() {
    el.chkAlwaysReveal.checked = Boolean(state.settings.alwaysReveal);
  }

  function setAlwaysReveal(enabled, showNotify) {
    state.settings.alwaysReveal = Boolean(enabled);
    state.isRevealed = state.settings.alwaysReveal;
    saveSettings();
    syncAlwaysRevealUI();
    renderFlashcard();
    if (showNotify) {
      showToast(state.settings.alwaysReveal ? "已切換為「答案常開」模式" : "已切換為「遮蔽答案（按 Space 顯示）」模式");
    }
  }

  // =========================================================================
  // 本地 CSV 即時匯入 ＋ 下載標準 decks/*.js 檔
  // =========================================================================
  function parseCsvText(text) {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const next = text[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') {
          field += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ",") {
          row.push(field);
          field = "";
        } else if (ch === "\r" && next === "\n") {
          row.push(field);
          rows.push(row);
          row = [];
          field = "";
          i++;
        } else if (ch === "\n" || ch === "\r") {
          row.push(field);
          rows.push(row);
          row = [];
          field = "";
        } else {
          field += ch;
        }
      }
    }
    if (field.length > 0 || row.length > 0) {
      row.push(field);
      rows.push(row);
    }
    if (rows.length < 2) return [];

    const headers = rows[0].map((h) => h.trim());
    const result = [];
    let id = 0;

    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      if (r.length === 1 && !r[0].trim()) continue;
      const obj = {};
      headers.forEach((h, idx) => {
        obj[h] = (r[idx] || "").trim();
      });
      if (!obj["詞條"]) continue;
      id++;

      let forms = [];
      try {
        const parsedForms = JSON.parse(obj["句中詞形"] || "[]");
        if (Array.isArray(parsedForms)) {
          forms = parsedForms.map((f) => (typeof f === "string" ? f : f && f.text ? String(f.text) : "")).filter(Boolean);
        }
      } catch (_) {}

      const tips = [];
      const rawTips = obj["記憶技巧"] || "";
      rawTips.split(/\r?\n/).forEach((line) => {
        const clean = line.trim();
        if (!clean) return;
        const idxZh = clean.indexOf("：");
        const idxEn = clean.indexOf(":");
        if (idxZh !== -1 && (idxEn === -1 || idxZh < idxEn)) {
          tips.push({ label: clean.slice(0, idxZh).trim(), content: clean.slice(idxZh + 1).trim() });
        } else if (idxEn !== -1) {
          tips.push({ label: clean.slice(0, idxEn).trim(), content: clean.slice(idxEn + 1).trim() });
        } else {
          tips.push({ label: "補充", content: clean });
        }
      });

      let phonetic = (obj["音標"] || "").trim();
      if (phonetic.startsWith("/") && phonetic.endsWith("/") && phonetic.length > 2) {
        phonetic = phonetic.slice(1, -1).trim();
      }

      result.push({
        id,
        word: obj["詞條"],
        phonetic,
        pos: obj["詞性"] || "",
        definition: obj["定義"] || "",
        sentence: obj["句子"] || "",
        forms,
        sentenceTrans: obj["句子翻譯"] || "",
        tips,
        tipsRaw: rawTips,
        level: (obj["難度"] || "").toUpperCase(),
      });
    }
    return result;
  }

  function exportCurrentDeckAsJs() {
    if (!state.currentDeckId || state.vocab.length === 0) return;
    const deckId = state.currentDeckId;
    const meta = {
      id: deckId,
      name: deckId,
      sourceFile: `${deckId}.csv`,
      totalCount: state.vocab.length,
    };
    const jsContent =
      `// 此檔案可放置於 decks/ 目錄下，並由 build_vocab_data.py 或 manifest.js 索引。\n` +
      `window.registerVocabDeck(\n` +
      `  ${JSON.stringify(deckId)},\n` +
      `  ${JSON.stringify(meta, null, 2)},\n` +
      `  ${JSON.stringify(state.vocab, null, 2)}\n` +
      `);\n`;
    const blob = new Blob([jsContent], { type: "application/javascript;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${deckId}.js`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`已下載 ${deckId}.js（可放進 decks/ 資料夾）`);
  }

  // =========================================================================
  // 事件綁定
  // =========================================================================
  function bindEvents() {
    // 切換字典
    if (el.deckSelector) {
      el.deckSelector.addEventListener("change", () => {
        const nextDeckId = el.deckSelector.value;
        if (nextDeckId && nextDeckId !== state.currentDeckId) {
          switchDeck(nextDeckId);
          showToast(`已切換字典：${nextDeckId}`);
        }
      });
    }

    // 視圖切換
    el.viewTabs.forEach((tab) => {
      tab.addEventListener("click", () => switchView(tab.dataset.view));
    });

    el.srsPill.addEventListener("click", () => {
      switchView(state.currentView === "list" ? "flashcard" : "list");
    });

    if (el.chkDarkMode) {
      el.chkDarkMode.addEventListener("change", () => {
        state.settings.theme = el.chkDarkMode.checked ? "dark" : "light";
        applyTheme(state.settings.theme);
        saveSettings();
      });
    }

    el.btnUndo.addEventListener("click", undoLastAction);

    el.btnMenu.addEventListener("click", (e) => {
      e.stopPropagation();
      el.settingsMenu.classList.toggle("hidden");
    });

    // 設定選單內部分頁切換（複習設定 / 資料管理）
    const menuTabs = el.settingsMenu.querySelectorAll(".menu-tab");
    const menuPanels = {
      prefs: document.getElementById("menu-panel-prefs"),
      data: document.getElementById("menu-panel-data"),
    };
    menuTabs.forEach((tab) => {
      tab.addEventListener("click", (e) => {
        e.stopPropagation();
        const target = tab.dataset.menuTab;
        menuTabs.forEach((t) => {
          const isActive = t.dataset.menuTab === target;
          t.classList.toggle("active", isActive);
          t.setAttribute("aria-selected", String(isActive));
        });
        Object.entries(menuPanels).forEach(([key, panel]) => {
          if (panel) panel.classList.toggle("hidden", key !== target);
        });
      });
    });

    document.addEventListener("click", (e) => {
      if (!el.settingsMenu.contains(e.target) && e.target !== el.btnMenu) {
        el.settingsMenu.classList.add("hidden");
      }
    });

    el.selectAccent.addEventListener("change", () => {
      state.settings.accent = el.selectAccent.value;
      saveSettings();
      showToast(`發音口音已切換為 ${state.settings.accent === "en-GB" ? "英式英文" : "美式英文"}`);
    });

    el.rangeRate.addEventListener("input", () => {
      state.settings.rate = Number(el.rangeRate.value);
      el.rateLabel.textContent = `${state.settings.rate.toFixed(1)}x`;
      saveSettings();
    });

    el.chkAutoSpeak.addEventListener("change", () => {
      setAutoSpeak(el.chkAutoSpeak.checked, true);
    });

    el.chkAlwaysReveal.addEventListener("change", () => {
      setAlwaysReveal(el.chkAlwaysReveal.checked, true);
    });

    el.chkShowTips.addEventListener("change", () => {
      state.settings.showTips = el.chkShowTips.checked;
      saveSettings();
      renderFlashcard();
      if (state.currentView === "audio") renderAudioCard();
    });

    // 難度多選 Checkbox 篩選
    el.deckLevelCheckboxes.forEach((chk) => {
      chk.addEventListener("change", () => {
        const checkedLevels = Array.from(el.deckLevelCheckboxes)
          .filter((c) => c.checked)
          .map((c) => c.value);

        if (checkedLevels.length === 0) {
          chk.checked = true;
          showToast("請至少保留一個難度等級");
          return;
        }

        state.settings.deckLevels = checkedLevels;
        saveSettings();
        rebuildDeck();
        state.isRevealed = state.settings.alwaysReveal;
        renderFlashcard();
        const summary =
          checkedLevels.length === ALL_CEFR_LEVELS.length ? "全部" : checkedLevels.join("、");
        showToast(`字卡難度篩選：${summary}`);
      });
    });

    if (el.btnDeckLevelAll) {
      el.btnDeckLevelAll.addEventListener("click", () => {
        state.settings.deckLevels = ALL_CEFR_LEVELS.slice();
        syncDeckLevelCheckboxesUI();
        saveSettings();
        rebuildDeck();
        state.isRevealed = state.settings.alwaysReveal;
        renderFlashcard();
        showToast("字卡難度篩選：全部");
      });
    }

    // 匯入 CSV（自動持久化至 localStorage）
    el.btnImportCsv.addEventListener("click", () => {
      el.settingsMenu.classList.add("hidden");
      el.inputCsvFile.click();
    });

    el.inputCsvFile.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const parsed = parseCsvText(String(reader.result || ""));
        if (parsed.length === 0) {
          showToast("CSV 格式無法辨識或無有效詞條");
          return;
        }
        const baseDeckId = file.name.replace(/\.csv$/i, "").trim() || `自訂字典_${Date.now()}`;
        const existingIds = new Set(getAllDeckOptions().map((o) => o.id));
        const isBuiltInConflict = state.manifest.some((m) => m && m.id === baseDeckId);
        const isCustomConflict = Boolean(state.customDecks[baseDeckId]);

        const getUniqueDeckId = (stem) => {
          let n = 2;
          while (existingIds.has(`${stem}_${n}`) || state.customDecks[`${stem}_${n}`]) {
            n++;
          }
          return `${stem}_${n}`;
        };

        let deckId = baseDeckId;
        if (isBuiltInConflict) {
          // 避免覆蓋內建 decks/*.js 字典，自動加上序號另存
          deckId = getUniqueDeckId(baseDeckId);
        } else if (isCustomConflict) {
          const overwrite = window.confirm(
            `已存在名為「${baseDeckId}」的自訂字典。\n按「確定」覆蓋更新；按「取消」則自動加上序號另存為新字典。`
          );
          if (!overwrite) {
            deckId = getUniqueDeckId(baseDeckId);
          }
        }

        state.customDecks[deckId] = {
          id: deckId,
          name: deckId,
          sourceFile: file.name,
          totalCount: parsed.length,
          records: parsed,
        };
        saveCustomDecks();
        switchDeck(deckId);
        showToast(
          deckId !== baseDeckId
            ? `偵測到同名，已另存為「${deckId}」（共 ${parsed.length} 筆）`
            : `已匯入並記憶「${deckId}」（共 ${parsed.length} 筆）`
        );
      };
      reader.readAsText(file, "utf-8");
      el.inputCsvFile.value = "";
    });

    // 下載目前字典為 decks/*.js
    if (el.btnExportDeckJs) {
      el.btnExportDeckJs.addEventListener("click", () => {
        el.settingsMenu.classList.add("hidden");
        exportCurrentDeckAsJs();
      });
    }

    // 刪除瀏覽器自訂匯入字典
    if (el.btnDeleteCustomDeck) {
      el.btnDeleteCustomDeck.addEventListener("click", () => {
        el.settingsMenu.classList.add("hidden");
        const id = state.currentDeckId;
        if (!state.customDecks[id]) return;
        if (!window.confirm(`確定要從瀏覽器移除自訂字典「${id}」嗎？`)) return;
        delete state.customDecks[id];
        saveCustomDecks();
        const remaining = getAllDeckOptions();
        if (remaining.length > 0) {
          switchDeck(remaining[0].id);
        }
        showToast(`已移除自訂字典「${id}」`);
      });
    }

    // 匯出所有字典進度 JSON
    el.btnExportProgress.addEventListener("click", () => {
      el.settingsMenu.classList.add("hidden");
      const payload = {
        version: 2,
        exportedAt: new Date().toISOString(),
        progressByDeck: state.allProgress,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `readfrog_progress_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("已匯出全部學習進度 JSON 檔");
    });

    // 匯入進度 JSON（相容 v1 單字典與 v2 多字典格式）
    el.btnImportProgress.addEventListener("click", () => {
      el.settingsMenu.classList.add("hidden");
      el.inputProgressFile.click();
    });

    el.inputProgressFile.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result || "{}"));
          if (parsed.progressByDeck && typeof parsed.progressByDeck === "object") {
            state.allProgress = Object.assign({}, state.allProgress, parsed.progressByDeck);
          } else if (parsed.progress && typeof parsed.progress === "object") {
            state.allProgress[state.currentDeckId || "字典09"] = parsed.progress;
          } else {
            throw new Error("invalid");
          }
          saveAllProgress();
          updateSrsCounters();
          renderFlashcard();
          if (state.currentView === "list") renderVocabList();
          showToast("已成功匯入學習進度");
        } catch (_) {
          showToast("進度檔案格式錯誤");
        }
      };
      reader.readAsText(file, "utf-8");
      el.inputProgressFile.value = "";
    });

    // 重設目前字典進度
    el.btnResetProgress.addEventListener("click", () => {
      el.settingsMenu.classList.add("hidden");
      if (!window.confirm(`確定要清除「${state.currentDeckId}」的所有複習紀錄嗎？`)) return;
      state.allProgress[state.currentDeckId] = {};
      state.undoStack = [];
      saveAllProgress();
      updateSrsCounters();
      updateUndoButton();
      renderFlashcard();
      if (state.currentView === "list") renderVocabList();
      showToast(`已重設「${state.currentDeckId}」的複習紀錄`);
    });

    el.btnSpeakWord.addEventListener("click", () => {
      cancelAutoSpeak();
      const item = getCurrentCard();
      if (item) speakText(item.word, state.settings.accent, el.btnSpeakWord);
    });

    el.btnSpeakSentence.addEventListener("click", () => {
      cancelAutoSpeak();
      const item = getCurrentCard();
      if (item) speakText(item.sentence, state.settings.accent, el.btnSpeakSentence);
    });

    el.btnRevealInline.addEventListener("click", revealAnswer);
    el.btnShowAnswer.addEventListener("click", revealAnswer);
    el.btnPrevCard.addEventListener("click", () => moveCard(-1));
    el.btnNextCard.addEventListener("click", () => moveCard(1));

    el.rateBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        rateCurrentCard(Number(btn.dataset.rating));
      });
    });

    // 清單搜尋與篩選
    el.listSearch.addEventListener("input", () => {
      state.listFilter.query = el.listSearch.value;
      el.btnClearSearch.classList.toggle("hidden", !state.listFilter.query);
      renderVocabList();
    });

    el.btnClearSearch.addEventListener("click", () => {
      el.listSearch.value = "";
      state.listFilter.query = "";
      el.btnClearSearch.classList.add("hidden");
      renderVocabList();
    });

    el.listLevelChips.forEach((chip) => {
      chip.addEventListener("click", () => {
        el.listLevelChips.forEach((c) => c.classList.remove("active"));
        chip.classList.add("active");
        state.listFilter.level = chip.dataset.level;
        renderVocabList();
      });
    });

    el.listStatusFilter.addEventListener("change", () => {
      state.listFilter.status = el.listStatusFilter.value;
      renderVocabList();
    });

    el.listPosFilter.addEventListener("change", () => {
      state.listFilter.pos = el.listPosFilter.value;
      renderVocabList();
    });

    el.chkListHideDef.addEventListener("change", () => {
      state.listFilter.hideDef = el.chkListHideDef.checked;
      el.vocabListContainer.classList.toggle("blur-masked", state.listFilter.hideDef);
    });

    el.vocabListContainer.addEventListener("click", (e) => {
      const jumpBtn = e.target.closest(".btn-jump");
      if (jumpBtn) {
        jumpToFlashcardById(Number(jumpBtn.dataset.id));
        return;
      }
      const speakWordBtn = e.target.closest(".list-speak-word");
      if (speakWordBtn) {
        const item = state.vocab.find((v) => v.id === Number(speakWordBtn.dataset.id));
        if (item) speakText(item.word, state.settings.accent, speakWordBtn);
        return;
      }
      const speakSentBtn = e.target.closest(".list-speak-sent");
      if (speakSentBtn) {
        const item = state.vocab.find((v) => v.id === Number(speakSentBtn.dataset.id));
        if (item) speakText(item.sentence, state.settings.accent, speakSentBtn);
      }
    });

    // 聽力連播控制
    el.btnAudioPlay.addEventListener("click", () => {
      if (state.audio.isPlaying) {
        stopAudioLoop();
      } else {
        runAudioLoop();
      }
    });

    el.btnAudioPrev.addEventListener("click", () => {
      if (state.audio.playlist.length === 0) return;
      const wasPlaying = state.audio.isPlaying;
      stopAudioLoop();
      state.audio.currentPos = (state.audio.currentPos - 1 + state.audio.playlist.length) % state.audio.playlist.length;
      renderAudioCard();
      if (wasPlaying) runAudioLoop();
    });

    el.btnAudioNext.addEventListener("click", () => {
      if (state.audio.playlist.length === 0) return;
      const wasPlaying = state.audio.isPlaying;
      stopAudioLoop();
      state.audio.currentPos = (state.audio.currentPos + 1) % state.audio.playlist.length;
      renderAudioCard();
      if (wasPlaying) runAudioLoop();
    });

    el.audioScopeSelect.addEventListener("change", () => {
      const wasPlaying = state.audio.isPlaying;
      if (wasPlaying) stopAudioLoop();
      state.audio.currentPos = 0;
      rebuildAudioPlaylist();
      if (wasPlaying) runAudioLoop();
    });

    // 全域鍵盤快捷鍵
    document.addEventListener("keydown", (e) => {
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undoLastAction();
        return;
      }

      if (state.currentView === "flashcard") {
        if (e.code === "Space") {
          e.preventDefault();
          if (!state.isRevealed && !state.settings.alwaysReveal) {
            revealAnswer();
          } else {
            const item = getCurrentCard();
            if (item) speakText(item.word, state.settings.accent, el.btnSpeakWord);
          }
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          moveCard(-1);
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          moveCard(1);
        } else if (e.key.toLowerCase() === "s") {
          e.preventDefault();
          const item = getCurrentCard();
          if (item) speakText(item.word, state.settings.accent, el.btnSpeakWord);
        } else if (e.key.toLowerCase() === "e") {
          e.preventDefault();
          const item = getCurrentCard();
          if (item) speakText(item.sentence, state.settings.accent, el.btnSpeakSentence);
        } else if (["1", "2", "3", "4"].includes(e.key) && (state.isRevealed || state.settings.alwaysReveal)) {
          e.preventDefault();
          rateCurrentCard(Number(e.key));
        }
      } else if (state.currentView === "audio") {
        if (e.code === "Space") {
          e.preventDefault();
          if (state.audio.isPlaying) stopAudioLoop();
          else runAudioLoop();
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          el.btnAudioPrev.click();
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          el.btnAudioNext.click();
        }
      }
    });
  }

  // =========================================================================
  // 初始化流程
  // =========================================================================
  async function init() {
    loadState();
    initVoices();

    applyTheme(state.settings.theme);
    el.selectAccent.value = state.settings.accent;
    el.rangeRate.value = String(state.settings.rate);
    el.rateLabel.textContent = `${Number(state.settings.rate).toFixed(1)}x`;
    syncAutoSpeakUI();
    syncAlwaysRevealUI();
    el.chkShowTips.checked = state.settings.showTips !== false;
    // 相容遷移舊版單選 deckLevel 設定
    if (!Array.isArray(state.settings.deckLevels) || state.settings.deckLevels.length === 0) {
      if (state.settings.deckLevel && state.settings.deckLevel !== "ALL") {
        state.settings.deckLevels = [state.settings.deckLevel];
      } else {
        state.settings.deckLevels = ALL_CEFR_LEVELS.slice();
      }
    }
    syncDeckLevelCheckboxesUI();

    bindEvents();
    renderDeckSelector();

    // 支援 URL 參數指定字典與編號：?deck=字典09&index=20
    const params = new URLSearchParams(window.location.search);
    const paramDeck = (params.get("deck") || "").trim();
    const paramIndex = Number(params.get("index") || params.get("track") || 0);

    const options = getAllDeckOptions();
    let initialDeckId = "";
    if (paramDeck && options.some((o) => o.id === paramDeck)) {
      initialDeckId = paramDeck;
    } else if (state.settings.lastDeckId && options.some((o) => o.id === state.settings.lastDeckId)) {
      initialDeckId = state.settings.lastDeckId;
    } else if (options.length > 0) {
      initialDeckId = options[0].id;
    }

    if (initialDeckId) {
      await switchDeck(initialDeckId, paramIndex > 0 ? paramIndex : undefined);
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
