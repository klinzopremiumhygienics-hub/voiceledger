(() => {
  "use strict";

  // ===== Constants =====
  const STORAGE_KEY_TX = "voiceledger.transactions.v1";
  const STORAGE_KEY_LANG = "voiceledger.language.v1";
  const LANG_NAMES = { kn: "Kannada", te: "Telugu", hi: "Hindi", en: "English" };
  const OP_CATEGORIES = ["Rent", "Utilities", "Transport", "Marketing", "Labor", "Misc"];

  // ===== State =====
  let transactions = loadTransactions();
  let currentLanguage = localStorage.getItem(STORAGE_KEY_LANG) || "en";
  let mediaRecorder = null;
  let audioChunks = [];
  let isRecording = false;
  let pendingCategorization = null; // holds categorize() result while review sheet is open
  let dashboardRange = "today";
  let pieChart = null;

  // ===== Persistence helpers =====
  function loadTransactions() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_TX);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function saveTransactions() {
    localStorage.setItem(STORAGE_KEY_TX, JSON.stringify(transactions));
  }

  function todayISO() {
    return new Date().toISOString().slice(0, 10);
  }

  function formatCurrency(n) {
    const sign = n < 0 ? "-" : "";
    const abs = Math.abs(Math.round(n));
    return `${sign}₹${abs.toLocaleString("en-IN")}`;
  }

  // ===== DOM refs =====
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  const micBtn = $("#mic-btn");
  const micHint = $("#mic-hint");
  const confirmSheet = $("#confirm-sheet");
  const confirmText = $("#confirm-text");
  const confirmLabel = $("#confirm-label");
  const reviewSheet = $("#review-sheet");
  const toastEl = $("#toast");

  // ===== Navigation =====
  function switchView(name) {
    $$(".view").forEach((v) => (v.hidden = v.dataset.view !== name));
    $$(".nav-btn").forEach((b) => b.classList.toggle("is-active", b.dataset.view === name));
    if (name === "dashboard") renderDashboard();
    if (name === "log") renderLog();
    if (name === "ledger") renderLedger();
  }

  $$(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
  });

  // ===== Toast =====
  let toastTimer = null;
  function showToast(message, isError = false) {
    toastEl.textContent = message;
    toastEl.hidden = false;
    toastEl.classList.toggle("is-error", isError);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 3200);
  }

  // ===== Language toggle =====
  function setLanguage(lang) {
    currentLanguage = lang;
    localStorage.setItem(STORAGE_KEY_LANG, lang);
    $$(".lang-pill").forEach((p) => p.classList.toggle("is-active", p.dataset.lang === lang));
  }

  $$(".lang-pill").forEach((pill) => {
    pill.addEventListener("click", () => setLanguage(pill.dataset.lang));
  });
  setLanguage(currentLanguage);

  // ===== Recording =====
  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioChunks = [];
      const mimeType = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : (MediaRecorder.isTypeSupported("audio/mp4") ? "audio/mp4" : "");
      mediaRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);

      mediaRecorder.addEventListener("dataavailable", (e) => {
        if (e.data.size > 0) audioChunks.push(e.data);
      });
      mediaRecorder.addEventListener("stop", () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunks, { type: mediaRecorder.mimeType || "audio/webm" });
        handleRecordingComplete(blob);
      });

      mediaRecorder.start();
      isRecording = true;
      micBtn.classList.add("is-recording");
      micBtn.setAttribute("aria-label", "Stop recording");
      micHint.textContent = "Recording… tap to stop";
    } catch (err) {
      console.error(err);
      showToast("Microphone access denied or unavailable.", true);
    }
  }

  function stopRecording() {
    if (mediaRecorder && isRecording) {
      mediaRecorder.stop();
      isRecording = false;
      micBtn.classList.remove("is-recording");
      micBtn.classList.add("is-busy");
      micBtn.setAttribute("aria-label", "Start recording");
      micHint.textContent = "Transcribing…";
    }
  }

  micBtn.addEventListener("click", () => {
    if (isRecording) stopRecording();
    else startRecording();
  });

  async function handleRecordingComplete(blob) {
    try {
      const form = new FormData();
      const ext = blob.type.includes("mp4") ? "m4a" : "webm";
      form.append("audio", blob, `clip.${ext}`);
      form.append("language", currentLanguage);

      const res = await fetch("/api/transcribe", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Transcription failed");

      confirmLabel.textContent = `Confirm what you said (${LANG_NAMES[currentLanguage]})`;
      confirmText.value = data.text || "";
      confirmSheet.hidden = false;
      confirmText.focus();
    } catch (err) {
      console.error(err);
      showToast(err.message || "Transcription failed. Please try again.", true);
    } finally {
      micBtn.classList.remove("is-busy");
      micHint.textContent = "Tap to record a transaction";
    }
  }

  // ===== Confirm sheet =====
  $("#confirm-cancel").addEventListener("click", () => {
    confirmSheet.hidden = true;
    confirmText.value = "";
  });

  $("#confirm-save").addEventListener("click", async () => {
    const text = confirmText.value.trim();
    if (!text) {
      showToast("Please enter or confirm the transcription first.", true);
      return;
    }
    const saveBtn = $("#confirm-save");
    saveBtn.disabled = true;
    saveBtn.textContent = "Categorizing…";
    try {
      const res = await fetch("/api/categorize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, language: currentLanguage, date: todayISO() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Categorization failed");

      pendingCategorization = { ...data, description: data.description || text.slice(0, 80) };
      confirmSheet.hidden = true;
      openReviewSheet(pendingCategorization);
    } catch (err) {
      console.error(err);
      showToast(err.message || "Categorization failed. Please try again.", true);
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = "Confirm & categorize";
    }
  });

  // ===== Review sheet =====
  function openReviewSheet(data) {
    $("#rev-column").value = data.column;
    $("#rev-subtype").value = data.subType || "Raw Materials / COGS";
    $("#rev-opcat").value = data.operatingCategory || "Misc";
    $("#rev-amount").value = data.amount ?? "";
    $("#rev-date").value = data.date || todayISO();
    $("#rev-desc").value = data.description || "";
    updateReviewVisibility();
    reviewSheet.hidden = false;
  }

  function updateReviewVisibility() {
    const column = $("#rev-column").value;
    const subType = $("#rev-subtype").value;
    $("#rev-subtype-wrap").style.display = column === "Expense" ? "flex" : "none";
    $("#rev-opcat-wrap").style.display = column === "Expense" && subType === "Operating Expense" ? "flex" : "none";
  }

  $("#rev-column").addEventListener("change", updateReviewVisibility);
  $("#rev-subtype").addEventListener("change", updateReviewVisibility);

  $("#review-cancel").addEventListener("click", () => {
    reviewSheet.hidden = true;
    pendingCategorization = null;
  });

  $("#review-save").addEventListener("click", () => {
    const column = $("#rev-column").value;
    const amount = parseFloat($("#rev-amount").value);
    if (!Number.isFinite(amount) || amount < 0) {
      showToast("Please enter a valid amount.", true);
      return;
    }
    const tx = {
      id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      date: $("#rev-date").value || todayISO(),
      column,
      subType: column === "Expense" ? $("#rev-subtype").value : null,
      operatingCategory: column === "Expense" && $("#rev-subtype").value === "Operating Expense" ? $("#rev-opcat").value : null,
      amount,
      description: $("#rev-desc").value.trim() || "Untitled entry",
      language: currentLanguage,
      isCommissionNegative: column === "Commission" ? Boolean(pendingCategorization?.isCommissionNegative) : null,
      createdAt: new Date().toISOString(),
    };
    transactions.push(tx);
    saveTransactions();
    reviewSheet.hidden = true;
    pendingCategorization = null;
    confirmText.value = "";
    showToast("Entry saved.");
  });

  // ===== Dashboard =====
  function startOfWeek(d) {
    const date = new Date(d);
    const day = date.getDay(); // 0 = Sunday
    const diff = (day === 0 ? 6 : day - 1); // Monday as start of week
    date.setDate(date.getDate() - diff);
    date.setHours(0, 0, 0, 0);
    return date;
  }

  function getRangeBounds() {
    const now = new Date();
    if (dashboardRange === "today") {
      const iso = todayISO();
      return [iso, iso];
    }
    if (dashboardRange === "week") {
      const start = startOfWeek(now);
      return [start.toISOString().slice(0, 10), todayISO()];
    }
    if (dashboardRange === "month") {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      return [start.toISOString().slice(0, 10), todayISO()];
    }
    // custom
    const from = $("#range-from").value || todayISO();
    const to = $("#range-to").value || todayISO();
    return [from, to];
  }

  function txInRange(tx, from, to) {
    return tx.date >= from && tx.date <= to;
  }

  function computeMetrics(txList) {
    let income = 0, cogs = 0, taxes = 0, opex = 0, commissionNet = 0;
    const opexByCategory = {};
    const expenseBySubtype = { "Raw Materials / COGS": 0, "Taxes": 0, "Operating Expense": 0 };

    for (const tx of txList) {
      if (tx.column === "Income") {
        income += tx.amount;
      } else if (tx.column === "Commission") {
        commissionNet += tx.isCommissionNegative ? -tx.amount : tx.amount;
      } else if (tx.column === "Expense") {
        if (tx.subType === "Raw Materials / COGS") cogs += tx.amount;
        else if (tx.subType === "Taxes") taxes += tx.amount;
        else if (tx.subType === "Operating Expense") {
          opex += tx.amount;
          const cat = tx.operatingCategory || "Misc";
          opexByCategory[cat] = (opexByCategory[cat] || 0) + tx.amount;
        }
        expenseBySubtype[tx.subType] = (expenseBySubtype[tx.subType] || 0) + tx.amount;
      }
    }

    const grossProfit = income - cogs;
    const netProfit = grossProfit - opex - taxes + commissionNet;
    const totalExpenses = cogs + taxes + opex;

    return { income, cogs, taxes, opex, commissionNet, opexByCategory, expenseBySubtype, grossProfit, netProfit, totalExpenses };
  }

  $$(".range-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      dashboardRange = pill.dataset.range;
      $$(".range-pill").forEach((p) => p.classList.toggle("is-active", p === pill));
      $("#custom-range").hidden = dashboardRange !== "custom";
      renderDashboard();
    });
  });
  $("#range-from").addEventListener("change", renderDashboard);
  $("#range-to").addEventListener("change", renderDashboard);

  function animateNumber(el, target, formatter) {
    const start = 0;
    const duration = 500;
    const startTime = performance.now();
    function tick(now) {
      const progress = Math.min((now - startTime) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      const value = start + (target - start) * eased;
      el.textContent = formatter(value);
      if (progress < 1) requestAnimationFrame(tick);
      else el.textContent = formatter(target);
    }
    requestAnimationFrame(tick);
  }

  function renderDashboard() {
    const [from, to] = getRangeBounds();
    const inRange = transactions.filter((tx) => txInRange(tx, from, to));
    const m = computeMetrics(inRange);

    const plLabel = $("#pl-label");
    const netEl = $("#net-profit-number");
    plLabel.textContent = m.netProfit >= 0 ? "Profit" : "Loss";
    netEl.classList.toggle("is-loss", m.netProfit < 0);
    animateNumber(netEl, m.netProfit, formatCurrency);

    animateNumber($("#stat-income"), m.income, formatCurrency);
    animateNumber($("#stat-commission"), m.commissionNet, formatCurrency);
    animateNumber($("#stat-gross"), m.grossProfit, formatCurrency);
    animateNumber($("#stat-expenses"), m.totalExpenses, formatCurrency);

    renderPieChart(m.expenseBySubtype);
  }

  function renderPieChart(expenseBySubtype) {
    const labels = Object.keys(expenseBySubtype).filter((k) => expenseBySubtype[k] > 0);
    const data = labels.map((k) => expenseBySubtype[k]);
    const canvas = $("#expense-pie");
    const emptyNote = $("#pie-empty");

    if (labels.length === 0) {
      canvas.style.display = "none";
      emptyNote.hidden = false;
      if (pieChart) { pieChart.destroy(); pieChart = null; }
      return;
    }
    canvas.style.display = "block";
    emptyNote.hidden = true;

    const colors = { "Raw Materials / COGS": "#00E6A0", "Taxes": "#E8B84B", "Operating Expense": "#B892FF" };

    if (pieChart) pieChart.destroy();
    pieChart = new Chart(canvas.getContext("2d"), {
      type: "doughnut",
      data: {
        labels,
        datasets: [{ data, backgroundColor: labels.map((l) => colors[l] || "#8D9096"), borderWidth: 0 }],
      },
      options: {
        plugins: {
          legend: { position: "bottom", labels: { color: "#F2F3F0", font: { family: "Inter", size: 12 }, padding: 14 } },
        },
        cutout: "62%",
      },
    });
  }

  // ===== Transaction Log =====
  $("#log-from").addEventListener("change", renderLog);
  $("#log-to").addEventListener("change", renderLog);
  $("#log-column-filter").addEventListener("change", () => {
    $("#log-subtype-filter").disabled = $("#log-column-filter").value !== "Expense";
    renderLog();
  });
  $("#log-subtype-filter").addEventListener("change", renderLog);

  function renderLog() {
    const from = $("#log-from").value;
    const to = $("#log-to").value;
    const column = $("#log-column-filter").value;
    const subType = $("#log-subtype-filter").value;

    let list = [...transactions];
    if (from) list = list.filter((tx) => tx.date >= from);
    if (to) list = list.filter((tx) => tx.date <= to);
    if (column) list = list.filter((tx) => tx.column === column);
    if (subType) list = list.filter((tx) => tx.subType === subType);
    list.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt.localeCompare(a.createdAt)));

    const container = $("#tx-list");
    const emptyNote = $("#log-empty");
    container.innerHTML = "";

    if (list.length === 0) {
      emptyNote.hidden = false;
      return;
    }
    emptyNote.hidden = true;

    for (const tx of list) {
      const row = document.createElement("div");
      row.className = "tx-row";
      const amountClass = tx.column === "Income" ? "is-income" : tx.column === "Expense" ? "is-expense" : "is-commission";
      const sign = tx.column === "Expense" ? "-" : (tx.column === "Commission" && tx.isCommissionNegative ? "-" : "+");
      const tagText = tx.column === "Expense" ? `${tx.subType}${tx.operatingCategory ? " · " + tx.operatingCategory : ""}` : tx.column;

      row.innerHTML = `
        <div class="tx-main">
          <span class="tx-desc">${escapeHtml(tx.description)}</span>
          <span class="tx-meta">${tx.date} · ${LANG_NAMES[tx.language] || tx.language}</span>
          <span class="tag">${escapeHtml(tagText)}</span>
        </div>
        <span class="tx-amount ${amountClass}">${sign}${formatCurrency(tx.amount)}</span>
      `;
      container.appendChild(row);
    }
  }

  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
  }

  // ===== Ledger =====
  function renderLedger() {
    const m = computeMetrics(transactions);
    const container = $("#ledger-body");
    container.innerHTML = "";

    container.appendChild(ledgerGroup("Income", m.income));
    container.appendChild(ledgerGroup("Commission", m.commissionNet));

    const expenseGroup = ledgerGroup("Expense", m.totalExpenses);
    const subWrap = document.createElement("div");
    subWrap.innerHTML = `
      <div class="ledger-sub"><span>Raw Materials / COGS</span><strong>${formatCurrency(m.cogs)}</strong></div>
      <div class="ledger-sub"><span>Taxes</span><strong>${formatCurrency(m.taxes)}</strong></div>
      <div class="ledger-sub"><span>Operating Expense</span><strong>${formatCurrency(m.opex)}</strong></div>
    `;
    expenseGroup.appendChild(subWrap);
    container.appendChild(expenseGroup);
  }

  function ledgerGroup(title, total) {
    const div = document.createElement("div");
    div.className = "ledger-group";
    const header = document.createElement("div");
    header.className = "ledger-group-title";
    header.innerHTML = `<span>${title}</span><span class="ledger-group-total">${formatCurrency(total)}</span>`;
    div.appendChild(header);
    return div;
  }

  // ===== Init =====
  switchView("home");
})();
