/* =============================================
   FitTrack — Main Script
   Pure vanilla JS · No frameworks
   ============================================= */

'use strict';

/* ── Constants & Config ───────────────────────── */
const STORAGE_KEY  = 'fittrack_entries';
const SCORE_THRESH = 70; // % needed to maintain streak
const TODAY        = new Date().toISOString().split('T')[0];

/* ── State ────────────────────────────────────── */
let entries    = [];
let weightChart = null;
let editingDate = null;       // null = new entry, date string = editing existing
let deferredInstallPrompt = null;

/* ── DOM References ───────────────────────────── */
const dom = {
  // Header
  headerDate:     document.getElementById('headerDate'),

  // Summary Cards
  todayScore:     document.getElementById('todayScore'),
  latestWeight:   document.getElementById('latestWeight'),
  currentStreak:  document.getElementById('currentStreak'),

  // Streak Badges
  streakCurrent:  document.getElementById('streakCurrent'),
  streakBest:     document.getElementById('streakBest'),

  // Input Form
  inputDate:      document.getElementById('inputDate'),
  restToggle:     document.getElementById('restToggle'),
  restToggleBadge: document.getElementById('restToggleBadge'),
  restRow:        document.getElementById('restRow'),

  cbWorkout:      document.getElementById('cbWorkout'),
  cbStudy:        document.getElementById('cbStudy'),
  cbWater:        document.getElementById('cbWater'),
  cbSleep:        document.getElementById('cbSleep'),
  cbProteinGoal:  document.getElementById('cbProteinGoal'),
  workoutHabit:   document.getElementById('workoutHabit'),

  inCalories:     document.getElementById('inCalories'),
  inProtein:      document.getElementById('inProtein'),
  inWeight:       document.getElementById('inWeight'),

  scorePercent:   document.getElementById('scorePercent'),
  scoreBarFill:   document.getElementById('scoreBarFill'),

  saveBtn:        document.getElementById('saveBtn'),
  cancelEditBtn:  document.getElementById('cancelEditBtn'),

  // History
  historyCount:   document.getElementById('historyCount'),
  historyBody:    document.getElementById('historyBody'),

  // Chart
  chartWrap:      document.getElementById('chartWrap'),
  chartCanvas:    document.getElementById('weightChart'),
  chartEmpty:     document.getElementById('chartEmpty'),

  // Bottom bar
  bottomStreak:   document.getElementById('bottomStreak'),

  // Modals
  clearModal:     document.getElementById('clearModal'),
  deleteModal:    document.getElementById('deleteModal'),
  confirmDelete:  document.getElementById('confirmDelete'),
  clearAllBtn:    document.getElementById('clearAllBtn'),

  // Install
  installBanner:  document.getElementById('installBanner'),
  installBtn:     document.getElementById('installBtn'),

  // Toast
  toast:          document.getElementById('toast'),
};

/* =============================================
   DATA HELPERS
   ============================================= */

/** Load entries from localStorage */
function loadEntries() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    entries = raw ? JSON.parse(raw) : [];
  } catch (e) {
    console.error('Failed to load entries:', e);
    entries = [];
  }
}

/** Save entries to localStorage */
function saveEntries() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch (e) {
    console.error('Failed to save entries:', e);
    showToast('Storage error — data may not be saved', 'error');
  }
}

/** Find entry by date string */
function findEntry(date) {
  return entries.find(e => e.date === date) || null;
}

/** Sort entries descending (newest first) */
function sortedEntries() {
  return [...entries].sort((a, b) => b.date.localeCompare(a.date));
}

/* =============================================
   SCORE & STREAK LOGIC
   ============================================= */

/**
 * Calculate habit score for a single entry.
 * If restDay = true → workout is excluded from total.
 * @param {Object} entry
 * @returns {number} 0-100
 */
function calcScore(entry) {
  const habits  = ['study', 'water', 'sleep', 'proteinGoal'];
  let total     = habits.length;
  let completed = habits.filter(h => entry[h]).length;

  if (!entry.restDay) {
    total     += 1;
    completed += entry.workout ? 1 : 0;
  }

  return total > 0 ? Math.round((completed / total) * 100) : 0;
}

/**
 * Calculate current and best streak.
 * Streak = consecutive days with score ≥ SCORE_THRESH.
 * @returns {{ current: number, best: number }}
 */
function calcStreaks() {
  if (entries.length === 0) return { current: 0, best: 0 };

  // Get all dates with their scores, sorted ascending
  const scored = [...entries]
    .map(e => ({ date: e.date, score: calcScore(e) }))
    .sort((a, b) => a.date.localeCompare(b.date));

  let best    = 0;
  let current = 0;
  let streak  = 0;
  let prevDate = null;

  for (const { date, score } of scored) {
    if (score >= SCORE_THRESH) {
      if (prevDate) {
        // Check if consecutive day
        const prev = new Date(prevDate);
        const curr = new Date(date);
        const diff = (curr - prev) / (1000 * 60 * 60 * 24);
        streak = diff === 1 ? streak + 1 : 1;
      } else {
        streak = 1;
      }
      best = Math.max(best, streak);
    } else {
      streak = 0;
    }
    prevDate = date;
  }

  // Current streak: check if last entry is today or yesterday
  const lastDate   = scored[scored.length - 1]?.date;
  const lastScore  = scored[scored.length - 1]?.score ?? 0;
  const daysDiff   = daysBetween(lastDate, TODAY);

  current = (lastScore >= SCORE_THRESH && daysDiff <= 1) ? streak : 0;

  return { current, best };
}

/** Days between two date strings (dateA to dateB) */
function daysBetween(a, b) {
  return Math.abs((new Date(b) - new Date(a)) / (1000 * 60 * 60 * 24));
}

/* =============================================
   LIVE SCORE PREVIEW
   ============================================= */

function updateScorePreview() {
  const score = getCurrentFormScore();
  dom.scorePercent.textContent = `${score}%`;
  dom.scoreBarFill.style.width = `${score}%`;
}

function getCurrentFormScore() {
  const isRest = dom.restToggle.checked;
  const habits = ['cbStudy', 'cbWater', 'cbSleep', 'cbProteinGoal'];

  let total     = habits.length;
  let completed = habits.filter(id => dom[id].checked).length;

  if (!isRest) {
    total     += 1;
    completed += dom.cbWorkout.checked ? 1 : 0;
  }

  return total > 0 ? Math.round((completed / total) * 100) : 0;
}

/* =============================================
   FORM OPERATIONS
   ============================================= */

/** Reset form to defaults for a new entry */
function resetForm() {
  editingDate = null;
  dom.inputDate.value    = TODAY;
  dom.restToggle.checked = false;
  dom.cbWorkout.checked = dom.cbStudy.checked = dom.cbWater.checked
    = dom.cbSleep.checked = dom.cbProteinGoal.checked = false;
  dom.inCalories.value = dom.inProtein.value = dom.inWeight.value = '';

  dom.saveBtn.textContent = '💾  Save Entry';
  dom.cancelEditBtn.style.display = 'none';
  dom.inputDate.disabled  = false;

  applyRestDayUi(false);
  updateScorePreview();
}

/** Populate form with an existing entry for editing */
function populateForm(entry) {
  editingDate             = entry.date;
  dom.inputDate.value     = entry.date;
  dom.inputDate.disabled  = true; // Can't change the date while editing
  dom.restToggle.checked  = entry.restDay;
  dom.cbWorkout.checked   = entry.workout;
  dom.cbStudy.checked     = entry.study;
  dom.cbWater.checked     = entry.water;
  dom.cbSleep.checked     = entry.sleep;
  dom.cbProteinGoal.checked = entry.proteinGoal;
  dom.inCalories.value    = entry.calories || '';
  dom.inProtein.value     = entry.protein  || '';
  dom.inWeight.value      = entry.weight   || '';

  dom.saveBtn.textContent = '✏️  Update Entry';
  dom.cancelEditBtn.style.display = 'flex';

  applyRestDayUi(entry.restDay);
  updateScorePreview();

  // Scroll to form
  document.getElementById('inputSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** Apply rest day visual state */
function applyRestDayUi(isRest) {
  dom.restRow.classList.toggle('active', isRest);
  dom.workoutHabit.classList.toggle('workout-disabled', isRest);
  dom.restToggleBadge.textContent = isRest ? 'YES' : 'NO';
  dom.restToggleBadge.classList.toggle('on', isRest);
  if (isRest) dom.cbWorkout.checked = false;
}

/** Validate form inputs — returns true if valid */
function validateForm() {
  const date = dom.inputDate.value;
  if (!date) { showToast('⚠️ Please select a date', 'error'); return false; }

  const calories = dom.inCalories.value;
  const protein  = dom.inProtein.value;
  const weight   = dom.inWeight.value;

  if (calories !== '' && (isNaN(calories) || +calories < 0 || +calories > 15000)) {
    showToast('⚠️ Calories must be 0–15,000', 'error'); return false;
  }
  if (protein !== '' && (isNaN(protein) || +protein < 0 || +protein > 1000)) {
    showToast('⚠️ Protein must be 0–1,000 g', 'error'); return false;
  }
  if (weight !== '' && (isNaN(weight) || +weight < 20 || +weight > 400)) {
    showToast('⚠️ Weight must be 20–400 kg', 'error'); return false;
  }
  return true;
}

/** Build entry object from current form values */
function buildEntry() {
  return {
    date:        dom.inputDate.value,
    workout:     dom.cbWorkout.checked,
    study:       dom.cbStudy.checked,
    water:       dom.cbWater.checked,
    sleep:       dom.cbSleep.checked,
    proteinGoal: dom.cbProteinGoal.checked,
    calories:    dom.inCalories.value !== '' ? +dom.inCalories.value : null,
    protein:     dom.inProtein.value  !== '' ? +dom.inProtein.value  : null,
    weight:      dom.inWeight.value   !== '' ? +dom.inWeight.value   : null,
    restDay:     dom.restToggle.checked,
  };
}

/** Save or update entry */
function handleSave() {
  if (!validateForm()) return;

  const entry = buildEntry();
  const idx   = entries.findIndex(e => e.date === entry.date);

  if (idx > -1) {
    entries[idx] = entry;
    showToast('✅ Entry updated!', 'success');
  } else {
    entries.push(entry);
    showToast('✅ Entry saved!', 'success');
  }

  saveEntries();
  resetForm();
  renderAll();
}

/* =============================================
   DELETE OPERATIONS
   ============================================= */

let pendingDeleteDate = null;

function promptDelete(date) {
  pendingDeleteDate = date;
  openModal('deleteModal');
}

function confirmDeleteEntry() {
  if (!pendingDeleteDate) return;
  entries = entries.filter(e => e.date !== pendingDeleteDate);
  saveEntries();
  pendingDeleteDate = null;
  closeModal('deleteModal');
  if (editingDate) resetForm();
  renderAll();
  showToast('🗑️ Entry deleted', 'info');
}

function promptClearAll() {
  openModal('clearModal');
}

function confirmClearAll() {
  entries = [];
  saveEntries();
  closeModal('clearModal');
  resetForm();
  renderAll();
  showToast('🗑️ All data cleared', 'info');
}

/* =============================================
   RENDER FUNCTIONS
   ============================================= */

/** Main render — updates all UI sections */
function renderAll() {
  renderSummaryCards();
  renderStreaks();
  renderHistoryTable();
  renderWeightChart();
}

/** Update the 3 top summary cards */
function renderSummaryCards() {
  // Today's score
  const todayEntry = findEntry(TODAY);
  const score      = todayEntry ? calcScore(todayEntry) : null;
  dom.todayScore.textContent  = score !== null ? `${score}%` : '—';
  dom.todayScore.closest('.summary-card').classList.toggle('has-data', score !== null);

  // Latest weight
  const withWeight = sortedEntries().filter(e => e.weight != null);
  const latestW    = withWeight[0]?.weight ?? null;
  dom.latestWeight.textContent = latestW !== null ? `${latestW}` : '—';
  dom.latestWeight.closest('.summary-card').classList.toggle('has-data', latestW !== null);

  // Current streak
  const { current } = calcStreaks();
  dom.currentStreak.textContent = current > 0 ? `${current}d` : '—';
  dom.currentStreak.closest('.summary-card').classList.toggle('has-data', current > 0);

  // Bottom bar streak
  dom.bottomStreak.textContent = current;
}

/** Render streak detail row */
function renderStreaks() {
  const { current, best } = calcStreaks();
  dom.streakCurrent.textContent = current;
  dom.streakBest.textContent    = best;
}

/** Render the history table */
function renderHistoryTable() {
  const sorted = sortedEntries();
  dom.historyCount.textContent = `${sorted.length} entr${sorted.length !== 1 ? 'ies' : 'y'}`;

  if (sorted.length === 0) {
    dom.historyBody.innerHTML = `
      <tr><td colspan="10">
        <div class="empty-history">
          <span class="eh-icon">📋</span>
          <span class="eh-text">No entries yet. Log your first day above!</span>
        </div>
      </td></tr>`;
    return;
  }

  dom.historyBody.innerHTML = sorted.map(entry => {
    const score = calcScore(entry);
    const scoreClass = score >= 70 ? 'high' : score >= 40 ? 'mid' : 'low';
    const isToday = entry.date === TODAY;

    const dateObj = new Date(entry.date + 'T12:00:00');
    const dateMain = dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const dateSub  = dateObj.toLocaleDateString('en-US', { weekday: 'short', year: 'numeric' });

    const habits = [
      { key: 'workout',     icon: '🏋️', skip: entry.restDay },
      { key: 'study',       icon: '📚' },
      { key: 'water',       icon: '💧' },
      { key: 'sleep',       icon: '😴' },
      { key: 'proteinGoal', icon: '🥩' },
    ];

    const habitCells = habits.map(h => {
      if (h.skip) return `<td><span class="habit-dot" title="Rest Day">😴</span></td>`;
      return `<td><span class="habit-dot" title="${h.key}">${entry[h.key] ? h.icon : '—'}</span></td>`;
    }).join('');

    return `
      <tr class="${isToday ? 'today-row' : ''}" data-date="${entry.date}">
        <td>
          <div class="date-cell">
            <span class="d-main">${dateMain}${isToday ? ' 📍' : ''}</span>
            <span class="d-sub">${dateSub}</span>
          </div>
        </td>
        <td><span class="score-badge ${scoreClass}">${score}%</span></td>
        ${habitCells}
        <td>
          ${entry.restDay
            ? '<span class="rest-pill">🌙 REST</span>'
            : '<span class="val-pill">—</span>'
          }
        </td>
        <td><span class="val-pill">${entry.calories != null ? entry.calories : '—'}</span></td>
        <td><span class="val-pill">${entry.protein  != null ? entry.protein + 'g' : '—'}</span></td>
        <td><span class="val-pill">${entry.weight   != null ? entry.weight + 'kg' : '—'}</span></td>
        <td>
          <div class="action-btns">
            <button class="btn btn-icon btn-edit" onclick="handleEdit('${entry.date}')" title="Edit">✏️</button>
            <button class="btn btn-icon btn-del"  onclick="promptDelete('${entry.date}')" title="Delete">🗑️</button>
          </div>
        </td>
      </tr>`;
  }).join('');
}

/** Render weight chart using Chart.js */
function renderWeightChart() {
  const withWeight = sortedEntries()
    .filter(e => e.weight != null)
    .reverse(); // ascending by date

  if (withWeight.length < 2) {
    dom.chartWrap.style.display  = 'none';
    dom.chartEmpty.style.display = 'flex';
    if (weightChart) { weightChart.destroy(); weightChart = null; }
    return;
  }

  dom.chartWrap.style.display  = 'block';
  dom.chartEmpty.style.display = 'none';

  const labels = withWeight.map(e => {
    const d = new Date(e.date + 'T12:00:00');
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  });
  const data = withWeight.map(e => e.weight);

  if (weightChart) weightChart.destroy();

  weightChart = new Chart(dom.chartCanvas, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: 'Weight (kg)',
        data,
        borderColor: '#4da6ff',
        backgroundColor: 'rgba(77, 166, 255, 0.08)',
        borderWidth: 2.5,
        pointBackgroundColor: '#4da6ff',
        pointBorderColor: '#0d0f14',
        pointBorderWidth: 2,
        pointRadius: 5,
        pointHoverRadius: 7,
        tension: 0.45,
        fill: true,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'nearest', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#161920',
          borderColor: '#2a2f3d',
          borderWidth: 1,
          titleColor: '#8b93a8',
          bodyColor: '#f0f2f5',
          bodyFont: { family: 'DM Sans', weight: '600', size: 14 },
          padding: 10,
          callbacks: {
            label: ctx => ` ${ctx.parsed.y} kg`,
          }
        }
      },
      scales: {
        x: {
          grid:  { color: 'rgba(42, 47, 61, 0.5)', drawBorder: false },
          ticks: { color: '#4f5668', font: { family: 'DM Sans', size: 10 }, maxRotation: 0 },
          border: { display: false }
        },
        y: {
          grid:  { color: 'rgba(42, 47, 61, 0.5)', drawBorder: false },
          ticks: {
            color: '#4f5668',
            font: { family: 'DM Sans', size: 10 },
            callback: v => `${v}kg`,
            maxTicksLimit: 5,
          },
          border: { display: false }
        }
      }
    }
  });
}

/* =============================================
   UI HELPERS
   ============================================= */

/** Show toast notification */
function showToast(message, type = 'success') {
  dom.toast.textContent  = message;
  dom.toast.className    = `toast ${type}`;
  dom.toast.classList.add('show');
  setTimeout(() => dom.toast.classList.remove('show'), 3000);
}

/** Open a modal by its id */
function openModal(id) {
  document.getElementById(id).classList.add('open');
}

/** Close a modal by its id */
function closeModal(id) {
  document.getElementById(id).classList.remove('open');
}

/** Format today's date for header */
function renderHeaderDate() {
  const now = new Date();
  dom.headerDate.textContent = now.toLocaleDateString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'
  });
}

/* =============================================
   EDIT HANDLER (global for inline onclick)
   ============================================= */
window.handleEdit = function(date) {
  const entry = findEntry(date);
  if (entry) populateForm(entry);
};

window.promptDelete = promptDelete;

/* =============================================
   EVENT LISTENERS
   ============================================= */

function initEvents() {
  // Rest day toggle
  dom.restToggle.addEventListener('change', () => {
    applyRestDayUi(dom.restToggle.checked);
    updateScorePreview();
  });

  // Checkbox changes → live score preview
  ['cbWorkout','cbStudy','cbWater','cbSleep','cbProteinGoal'].forEach(id => {
    dom[id].addEventListener('change', updateScorePreview);
  });

  // Save
  dom.saveBtn.addEventListener('click', handleSave);

  // Cancel edit
  dom.cancelEditBtn.addEventListener('click', resetForm);

  // Clear all
  dom.clearAllBtn.addEventListener('click', promptClearAll);
  document.getElementById('confirmClear').addEventListener('click', confirmClearAll);
  document.getElementById('cancelClear').addEventListener('click', () => closeModal('clearModal'));

  // Delete
  dom.confirmDelete.addEventListener('click', confirmDeleteEntry);
  document.getElementById('cancelDelete').addEventListener('click', () => closeModal('deleteModal'));

  // Close modals on overlay click
  document.querySelectorAll('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', e => {
      if (e.target === overlay) overlay.classList.remove('open');
    });
  });

  // PWA install
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredInstallPrompt = e;
    dom.installBanner.classList.add('visible');
  });

  dom.installBtn.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    if (outcome === 'accepted') {
      dom.installBanner.classList.remove('visible');
      showToast('🎉 App installed!', 'success');
    }
    deferredInstallPrompt = null;
  });

  // Number input — prevent e / + / -
  document.querySelectorAll('input[type="number"]').forEach(el => {
    el.addEventListener('keydown', e => {
      if (['e','E','+','-'].includes(e.key)) e.preventDefault();
    });
  });
}

/* =============================================
   PWA — SERVICE WORKER REGISTRATION
   ============================================= */

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('./service-worker.js')
        .then(reg => console.log('[SW] Registered:', reg.scope))
        .catch(err => console.warn('[SW] Registration failed:', err));
    });
  }
}

/* =============================================
   INITIALISATION
   ============================================= */

function init() {
  loadEntries();
  registerServiceWorker();
  renderHeaderDate();
  resetForm();
  renderAll();
  initEvents();

  // Auto-scroll to today's entry if it exists
  setTimeout(() => {
    const todayRow = document.querySelector('tr[data-date="' + TODAY + '"]');
    if (todayRow) {
      todayRow.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, 600);
}

document.addEventListener('DOMContentLoaded', init);
