/* =============================================
   FitTrack — Main Script
   Pure vanilla JS · No frameworks
   ============================================= */

'use strict';

/* ── Constants & Config ───────────────────────── */
const STORAGE_KEY  = 'fittrack_entries';
const SETTINGS_KEY = 'fittrack_settings';
const MEASURE_KEY   = 'fittrack_measurements';
const SCORE_THRESH  = 70; // % needed to maintain streak
const TODAY         = new Date().toISOString().split('T')[0];

/* ── State ────────────────────────────────────── */
let entries    = [];
let settings   = { calorieGoal: 2200, proteinGoal: 160, weightUnit: 'kg', reminderTime: '21:00' };
let measurements = [];
let weightChart = null;
let waistChart  = null;
let editingDate = null;       // null = new entry, date string = editing existing
let deferredInstallPrompt = null;
let chartMode   = 'sundays';  // 'all' | 'sundays'
let heatmapDate = new Date(); // For heatmap navigation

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
  cbWater:        document.getElementById('cbWater'),
  cbProteinGoal:  document.getElementById('cbProteinGoal'),
  inSleepHours:   document.getElementById('inSleepHours'),
  inNotes:        document.getElementById('inNotes'),
  workoutHabit:   document.getElementById('workoutHabit'),

  inCalories:     document.getElementById('inCalories'),
  inProtein:      document.getElementById('inProtein'),
  inWeight:       document.getElementById('inWeight'),
  calProgress:    document.getElementById('calProgress'),
  proProgress:    document.getElementById('proProgress'),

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

  // Sections
  weeklySummary:  document.getElementById('weeklySummarySection'),
  heatmapGrid:    document.getElementById('heatmapGrid'),
  heatmapMonth:   document.getElementById('heatmapMonthLabel'),

  // Measurements
  inWaist:        document.getElementById('inWaist'),
  inChest:        document.getElementById('inChest'),
  inHips:         document.getElementById('inHips'),
  waistChartCanvas: document.getElementById('waistChart'),

  // Modals
  clearModal:     document.getElementById('clearModal'),
  deleteModal:    document.getElementById('deleteModal'),
  settingsModal:  document.getElementById('settingsModal'),
  importModal:    document.getElementById('importModal'),
  
  // Settings Inputs
  setCalorieGoal: document.getElementById('setCalorieGoal'),
  setProteinGoal: document.getElementById('setProteinGoal'),
  reminderTime:   document.getElementById('reminderTime'),

  // Buttons
  settingsBtn:    document.getElementById('settingsBtn'),
  saveSettingsBtn: document.getElementById('saveSettingsBtn'),
  exportBtn:      document.getElementById('exportBtn'),
  importBtn:      document.getElementById('importBtn'),
  importFile:     document.getElementById('importFile'),

  // Toast
  toast:          document.getElementById('toast'),
};

/* =============================================
   DATA HELPERS
   ============================================= */

/** Load everything from localStorage */
function loadAllData() {
  try {
    const rawEntries = localStorage.getItem(STORAGE_KEY);
    entries = rawEntries ? JSON.parse(rawEntries) : [];

    const rawSettings = localStorage.getItem(SETTINGS_KEY);
    if (rawSettings) settings = { ...settings, ...JSON.parse(rawSettings) };

    const rawMeasures = localStorage.getItem(MEASURE_KEY);
    measurements = rawMeasures ? JSON.parse(rawMeasures) : [];
  } catch (e) {
    console.error('Failed to load data:', e);
  }
}

/** Save entries to localStorage */
function saveEntries() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
}

/** Save settings to localStorage */
function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

/** Save measurements to localStorage */
function saveMeasurements() {
  localStorage.setItem(MEASURE_KEY, JSON.stringify(measurements));
}

/* =============================================
   UNIT CONVERSION
   ============================================= */

const KG_TO_LBS = 2.20462;

function formatWeight(kg) {
  if (kg === null || kg === undefined) return null;
  const val = settings.weightUnit === 'lbs' ? kg * KG_TO_LBS : kg;
  return Number(val.toFixed(1));
}

function weightUnitLabel() {
  return settings.weightUnit;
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
  const habits  = ['water', 'sleep', 'proteinGoal'];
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

function updateProgressBars() {
  const cal = parseFloat(dom.inCalories.value) || 0;
  const pro = parseFloat(dom.inProtein.value) || 0;
  
  // Calorie progress
  const calPerc = Math.min((cal / settings.calorieGoal) * 100, 100);
  dom.calProgress.style.width = `${calPerc}%`;
  if (cal >= settings.calorieGoal * 1.15) dom.calProgress.style.background = 'var(--red)';
  else if (cal > settings.calorieGoal) dom.calProgress.style.background = 'var(--orange)';
  else dom.calProgress.style.background = '#22c55e';

  // Protein progress
  const proPerc = Math.min((pro / settings.proteinGoal) * 100, 100);
  dom.proProgress.style.width = `${proPerc}%`;
  dom.proProgress.style.background = proPerc >= 100 ? '#22c55e' : 'var(--blue)';
}

function getCurrentFormScore() {
  const isRest = dom.restToggle.checked;
  const habits = ['cbWater', 'cbProteinGoal'];

  let total     = habits.length + 1; // +1 for sleep
  let completed = habits.filter(id => dom[id].checked).length;
  
  const sleepVal = parseFloat(dom.inSleepHours.value) || 0;
  if (sleepVal >= 7) completed += 1;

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
  dom.cbWorkout.checked = dom.cbWater.checked = dom.cbProteinGoal.checked = false;
  dom.inSleepHours.value = '';
  dom.inCalories.value = dom.inProtein.value = dom.inWeight.value = '';
  dom.inNotes.value = '';

  dom.saveBtn.textContent = '💾  Save Entry';
  dom.cancelEditBtn.style.display = 'none';
  dom.inputDate.disabled  = false;

  applyRestDayUi(false);
  updateScorePreview();
  updateProgressBars();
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
  dom.inSleepHours.value  = entry.sleepHours || '';
  dom.cbProteinGoal.checked = entry.proteinGoal;
  dom.inCalories.value    = entry.calories || '';
  dom.inProtein.value     = entry.protein  || '';
  dom.inWeight.value      = entry.weight   || '';
  dom.inNotes.value       = entry.notes    || '';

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
  const sleepH = dom.inSleepHours.value !== '' ? +dom.inSleepHours.value : null;
  return {
    date:        dom.inputDate.value,
    workout:     dom.cbWorkout.checked,
    water:       dom.cbWater.checked,
    sleepHours:  sleepH,
    sleep:       sleepH >= 7,
    proteinGoal: dom.cbProteinGoal.checked,
    calories:    dom.inCalories.value !== '' ? +dom.inCalories.value : null,
    protein:     dom.inProtein.value  !== '' ? +dom.inProtein.value  : null,
    weight:      dom.inWeight.value   !== '' ? +dom.inWeight.value   : null,
    notes:       dom.inNotes.value,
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
  renderWeeklySummary();
  renderStreaks();
  renderHistoryTable();
  renderWeightChart();
  renderHeatmap(heatmapDate.getFullYear(), heatmapDate.getMonth());
  renderMeasurementsChart();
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
  dom.latestWeight.textContent = latestW !== null ? formatWeight(latestW) : '—';
  dom.latestWeight.closest('.summary-card').classList.toggle('has-data', latestW !== null);

  // Current streak
  const { current } = calcStreaks();
  dom.currentStreak.textContent = current > 0 ? `${current}d` : '—';
  dom.currentStreak.closest('.summary-card').classList.toggle('has-data', current > 0);

  // Unit labels
  document.querySelectorAll('.u-weight').forEach(el => el.textContent = weightUnitLabel());
  dom.inWeight.placeholder = settings.weightUnit === 'lbs' ? '166.4' : '75.5';
}

/** Render streak detail row */
function renderStreaks() {
  const { current, best } = calcStreaks();
  dom.streakCurrent.textContent = current;
  dom.streakBest.textContent    = best;
  // Bottom bar streak
  document.getElementById('bottomStreak').textContent = current;
}

/** Feature 5 — Weekly Summary Card */
function renderWeeklySummary() {
  if (entries.length === 0) {
    dom.weeklySummary.innerHTML = '';
    return;
  }

  // Last 7 days
  const sorted = sortedEntries();
  const last7 = sorted.slice(0, 7);
  
  const avgScore = Math.round(last7.reduce((acc, e) => acc + calcScore(e), 0) / last7.length);
  const workouts = last7.filter(e => e.workout).length;
  
  const weights = last7.filter(e => e.weight != null).map(e => e.weight);
  const avgWeight = weights.length > 0 ? (weights.reduce((acc, w) => acc + w, 0) / weights.length) : null;
  
  const bestDay = last7.reduce((prev, curr) => (calcScore(curr) > calcScore(prev) ? curr : prev), last7[0]);
  const bestScore = calcScore(bestDay);

  dom.weeklySummary.innerHTML = `
    <div class="section-header">
      <h2 class="section-title"><span class="dot"></span>Last 7 Days</h2>
    </div>
    <div class="weekly-summary-card">
      <div class="ws-item">
        <span class="ws-label">Avg Score</span>
        <span class="ws-value" style="color: ${avgScore >= 70 ? 'var(--accent)' : avgScore >= 40 ? 'var(--orange)' : 'var(--red)'}">${avgScore}%</span>
      </div>
      <div class="ws-item">
        <span class="ws-label">Workouts</span>
        <span class="ws-value">${workouts}/7</span>
      </div>
      <div class="ws-item">
        <span class="ws-label">Avg Weight</span>
        <span class="ws-value">${avgWeight ? formatWeight(avgWeight) + weightUnitLabel() : '—'}</span>
      </div>
      <div class="ws-item">
        <span class="ws-label">Best Day</span>
        <span class="ws-value">${bestScore}%</span>
      </div>
    </div>
  `;
}

/** Feature 6 — Monthly Heatmap */
function renderHeatmap(year, month) {
  const firstDay = new Date(year, month, 1).getDay(); // 0=Sun
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthName = new Date(year, month).toLocaleString('en-US', { month: 'long', year: 'numeric' });
  
  dom.heatmapMonth.textContent = monthName;
  dom.heatmapGrid.innerHTML = '';

  // Header days
  ['S','M','T','W','T','F','S'].forEach(d => {
    const el = document.createElement('div');
    el.className = 'heatmap-day-header';
    el.textContent = d;
    el.style.fontSize = '0.6rem';
    el.style.color = 'var(--text-muted)';
    el.style.textAlign = 'center';
    dom.heatmapGrid.appendChild(el);
  });

  // Empty slots for first week
  for (let i = 0; i < firstDay; i++) {
    const el = document.createElement('div');
    el.className = 'heatmap-day empty';
    dom.heatmapGrid.appendChild(el);
  }

  // Days
  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const entry = findEntry(dateStr);
    const score = entry ? calcScore(entry) : null;
    
    const el = document.createElement('div');
    el.className = 'heatmap-day' + (entry ? ' has-data' : '');
    el.textContent = day;
    
    if (score !== null) {
      if (score >= 70) el.style.background = '#22c55e';
      else if (score >= 40) el.style.background = '#eab308';
      else el.style.background = '#ef4444';
      el.style.color = '#000';
    }
    
    dom.heatmapGrid.appendChild(el);
  }
}

/** Feature 10 — Body Measurements */
function renderMeasurementsChart() {
  if (measurements.length < 2) {
    if (waistChart) { waistChart.destroy(); waistChart = null; }
    return;
  }

  const sorted = [...measurements].sort((a, b) => a.date.localeCompare(b.date));
  const labels = sorted.map(m => {
    const d = new Date(m.date + 'T12:00:00');
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  });
  const data = sorted.map(m => m.waist);

  if (waistChart) waistChart.destroy();

  waistChart = new Chart(dom.waistChartCanvas, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: 'Waist (cm)',
        data,
        borderColor: '#b57bee',
        backgroundColor: 'rgba(181, 123, 238, 0.1)',
        borderWidth: 2,
        pointRadius: 3,
        tension: 0.3,
        fill: true
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { display: false },
        y: {
          grid: { color: 'rgba(42, 47, 61, 0.3)' },
          ticks: { color: '#4f5668', font: { size: 9 } }
        }
      }
    }
  });
}

function handleSaveMeasurements() {
  const waist = parseFloat(dom.inWaist.value);
  const chest = parseFloat(dom.inChest.value);
  const hips  = parseFloat(dom.inHips.value);

  if (isNaN(waist)) { showToast('⚠️ Please enter waist', 'error'); return; }

  measurements.push({
    date: TODAY,
    waist,
    chest: chest || null,
    hips: hips || null
  });

  saveMeasurements();
  renderMeasurementsChart();
  showToast('📏 Measurements logged!', 'success');
  dom.inWaist.value = dom.inChest.value = dom.inHips.value = '';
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
      { key: 'water',       icon: '💧' },
      { key: 'sleep',       icon: '😴' },
      { key: 'proteinGoal', icon: '🥩' },
    ];

    const habitCells = habits.map(h => {
      if (h.skip) return `<td><span class="habit-dot" title="Rest Day">😴</span></td>`;
      const val = entry[h.key];
      let display = '—';
      if (h.key === 'sleep') {
        display = entry.sleepHours ? `${entry.sleepHours}h` : '—';
      } else {
        display = val ? h.icon : '—';
      }
      return `<td><span class="habit-dot" title="${h.key}">${display}</span></td>`;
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
        <td><span class="val-pill">${entry.weight   != null ? formatWeight(entry.weight) : '—'}</span></td>
        <td><span class="val-pill" title="${entry.notes || ''}">${entry.notes ? entry.notes.substring(0, 15) + (entry.notes.length > 15 ? '...' : '') : '—'}</span></td>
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
  let filtered = entries.filter(e => e.weight != null);

  if (chartMode === 'sundays') {
    filtered = filtered.filter(e => {
      const d = new Date(e.date + 'T12:00:00');
      return d.getDay() === 0;
    });
  }

  filtered.sort((a, b) => a.date.localeCompare(b.date));

  if (filtered.length < 2) {
    dom.chartWrap.style.display  = 'none';
    dom.chartEmpty.style.display = 'flex';
    if (weightChart) { weightChart.destroy(); weightChart = null; }
    return;
  }

  dom.chartWrap.style.display  = 'block';
  dom.chartEmpty.style.display = 'none';

  const labels = filtered.map(e => {
    const d = new Date(e.date + 'T12:00:00');
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  });
  const data = filtered.map(e => formatWeight(e.weight));

  if (weightChart) weightChart.destroy();

  weightChart = new Chart(dom.chartCanvas, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: `Weight (${weightUnitLabel()})`,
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
        spanGaps: false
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
            label: ctx => ` ${ctx.parsed.y} ${weightUnitLabel()}`,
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
            callback: v => `${v}${weightUnitLabel()}`,
            maxTicksLimit: 5,
          },
          border: { display: false }
        }
      }
    }
  });
}

/* =============================================
   SETTINGS & UTILS
   ============================================= */

function openSettings() {
  dom.setCalorieGoal.value = settings.calorieGoal;
  dom.setProteinGoal.value = settings.proteinGoal;
  dom.reminderTime.value   = settings.reminderTime;
  document.querySelector(`input[name="weightUnit"][value="${settings.weightUnit}"]`).checked = true;
  openModal('settingsModal');
}

function saveSettingsUI() {
  settings.calorieGoal = parseInt(dom.setCalorieGoal.value) || 2200;
  settings.proteinGoal = parseInt(dom.setProteinGoal.value) || 160;
  settings.reminderTime = dom.reminderTime.value || '21:00';
  settings.weightUnit   = document.querySelector('input[name="weightUnit"]:checked').value;
  
  saveSettings();
  closeModal('settingsModal');
  renderAll();
  showToast('⚙️ Settings saved!', 'success');
}

/** Feature 8 — Export / Import */
function exportEntries() {
  const data = JSON.stringify(entries, null, 2);
  const blob = new Blob([data], { type: 'application/json' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href     = url;
  a.download = `fittrack-backup-${TODAY}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('📤 Backup downloaded!', 'success');
}

let importedData = [];

function handleImportClick() {
  dom.importFile.click();
}

function handleFileImport(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (event) => {
    try {
      importedData = JSON.parse(event.target.result);
      document.getElementById('importCount').textContent = importedData.length;
      openModal('importModal');
    } catch (err) {
      showToast('⚠️ Invalid JSON file', 'error');
    }
  };
  reader.readAsText(file);
}

function finalizeImport(mode) {
  if (mode === 'replace') {
    entries = importedData;
  } else {
    // Merge: deduplicate by date, keeping imported on conflict
    const entryMap = new Map();
    entries.forEach(e => entryMap.set(e.date, e));
    importedData.forEach(e => entryMap.set(e.date, e));
    entries = Array.from(entryMap.values());
  }
  saveEntries();
  closeModal('importModal');
  renderAll();
  showToast('📥 Import successful!', 'success');
}

/** Feature 9 — Push Notification Reminder */
async function checkReminders() {
  if (!('Notification' in window)) return;
  
  const [h, m] = settings.reminderTime.split(':').map(Number);
  const now = new Date();
  
  // Only check if it's past the reminder time
  const reminderTimeToday = new Date();
  reminderTimeToday.setHours(h, m, 0, 0);

  if (now >= reminderTimeToday) {
    const todayEntry = findEntry(TODAY);
    if (!todayEntry) {
      const permission = await Notification.requestPermission();
      if (permission === 'granted') {
        new Notification('FitTrack Reminder', {
          body: "You haven't logged today's progress yet!",
          icon: '/icons/icon-192.png'
        });
      }
    }
  }
}

// Check every minute
setInterval(checkReminders, 60000);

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
  ['cbWorkout','cbWater','cbProteinGoal'].forEach(id => {
    dom[id].addEventListener('change', updateScorePreview);
  });

  // Numeric changes → progress bars & score
  ['inCalories', 'inProtein'].forEach(id => {
    dom[id].addEventListener('input', updateProgressBars);
  });
  dom.inSleepHours.addEventListener('input', updateScorePreview);

  // Settings
  dom.settingsBtn.addEventListener('click', openSettings);
  dom.saveSettingsBtn.addEventListener('click', saveSettingsUI);
  document.getElementById('closeSettings').addEventListener('click', () => closeModal('settingsModal'));

  // Import / Export
  dom.exportBtn.addEventListener('click', exportEntries);
  dom.importBtn.addEventListener('click', handleImportClick);
  dom.importFile.addEventListener('change', handleFileImport);
  document.getElementById('mergeImportBtn').addEventListener('click', () => finalizeImport('merge'));
  document.getElementById('replaceImportBtn').addEventListener('click', () => finalizeImport('replace'));
  document.getElementById('cancelImport').addEventListener('click', () => closeModal('importModal'));

  // Heatmap Nav
  document.getElementById('prevMonth').addEventListener('click', () => {
    heatmapDate.setMonth(heatmapDate.getMonth() - 1);
    renderHeatmap(heatmapDate.getFullYear(), heatmapDate.getMonth());
  });
  document.getElementById('nextMonth').addEventListener('click', () => {
    heatmapDate.setMonth(heatmapDate.getMonth() + 1);
    renderHeatmap(heatmapDate.getFullYear(), heatmapDate.getMonth());
  });

  // Chart Tabs
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      chartMode = btn.dataset.mode;
      renderWeightChart();
    });
  });

  // Measurements Collapsible
  document.getElementById('measurementsTrigger').addEventListener('click', () => {
    document.getElementById('measurementsTrigger').classList.toggle('active');
    document.getElementById('measurementsContent').classList.toggle('show');
    if (document.getElementById('measurementsContent').classList.contains('show')) {
      renderMeasurementsChart();
    }
  });

  // Save Measurements
  document.getElementById('saveMeasurementsBtn').addEventListener('click', handleSaveMeasurements);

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
  loadAllData();
  registerServiceWorker();
  renderHeaderDate();
  resetForm();
  renderAll();
  initEvents();
  checkReminders();

  // Auto-scroll to today's entry if it exists
  setTimeout(() => {
    const todayRow = document.querySelector('tr[data-date="' + TODAY + '"]');
    if (todayRow) {
      todayRow.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, 600);
}

document.addEventListener('DOMContentLoaded', init);
