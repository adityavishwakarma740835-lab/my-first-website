/**
 * ==============================================================================
 * Challenge Tracker — Complete Application Logic
 * ==============================================================================
 * 
 * Features implemented:
 * 1. Single Page Application navigation (Create Screen vs. Dashboard Screen).
 * 2. Robust LocalStorage persistence with validation, versioning, and error handling.
 * 3. Exact date calculation (local calendar dates, leap-year safe, timezone-safe).
 * 4. Day-by-day interactive tracker with past/today/future states.
 * 5. Strict completion rules: future days cannot be completed ahead of time.
 * 6. Dynamic statistics calculation: completed days, remaining days, progress %.
 * 7. Genuine consecutive-day streak calculation (both Current Streak and Longest Streak).
 * 8. Safe destructive actions (Reset and New Challenge) with custom accessible modal dialogs.
 * 9. Challenge completion celebration modal when 100% days are completed.
 * 10. Client-side PDF progress report generation using jsPDF & jsPDF-AutoTable.
 * 11. Toast notifications system for immediate user feedback.
 */

'use strict';

// ==============================================================================
// 1. CONSTANTS & CONFIGURATION
// ==============================================================================
const STORAGE_KEY = 'challengeTrackerData';
const DATA_VERSION = 1;
const MAX_NAME_LENGTH = 80;
const MIN_DAYS = 1;
const MAX_DAYS = 365;

// ==============================================================================
// 2. APPLICATION STATE
// ==============================================================================
/**
 * Single source of truth for active challenge in memory.
 * Structure:
 * {
 *   id: string,
 *   name: string,
 *   totalDays: number,
 *   startDate: 'YYYY-MM-DD',
 *   endDate: 'YYYY-MM-DD',
 *   createdAt: string (ISO),
 *   days: [
 *     { dayNumber: 1, date: 'YYYY-MM-DD', completed: boolean }
 *   ]
 * }
 */
let currentChallenge = null;

// Track if user is in middle of creating a replacement challenge
let isCreatingReplacement = false;

// Track if completion modal was already dismissed for this completion cycle
let completionModalDismissed = false;

// Modal promise resolver
let modalResolveFn = null;

// ==============================================================================
// 3. DATE UTILITIES (Local Calendar Timezone-Safe)
// ==============================================================================

/**
 * Returns today's date formatted as 'YYYY-MM-DD' using local browser time.
 * We avoid toISOString() because it returns UTC, which could be yesterday or tomorrow!
 */
function getTodayString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Parses a 'YYYY-MM-DD' string into a local Date object set to midday (12:00:00).
 * Setting the time to midday prevents daylight saving time shifts from flipping the day.
 */
function parseLocalDate(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return new Date();
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return new Date();
  return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
}

/**
 * Adds N calendar days to a 'YYYY-MM-DD' date string and returns a new 'YYYY-MM-DD' string.
 */
function addDays(dateStr, n) {
  const date = parseLocalDate(dateStr);
  date.setDate(date.getDate() + n);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Formats 'YYYY-MM-DD' as 'DD Mon YYYY' (e.g. '08 Oct 2026').
 */
function formatDateDisplay(dateStr) {
  if (!dateStr) return '—';
  const date = parseLocalDate(dateStr);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const d = String(date.getDate()).padStart(2, '0');
  const m = months[date.getMonth()];
  const y = date.getFullYear();
  return `${d} ${m} ${y}`;
}

/**
 * Validates whether a string is a valid 'YYYY-MM-DD' calendar date.
 */
function isValidDateString(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return false;
  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const y = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  const d = parseInt(match[3], 10);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const date = new Date(y, m - 1, d, 12, 0, 0);
  return date.getFullYear() === y && (date.getMonth() + 1) === m && date.getDate() === d;
}

// ==============================================================================
// 4. LOCALSTORAGE MANAGEMENT & VALIDATION
// ==============================================================================

/**
 * Checks if browser LocalStorage is available and writable.
 */
function isLocalStorageAvailable() {
  try {
    const testKey = '__storage_test__';
    localStorage.setItem(testKey, testKey);
    localStorage.removeItem(testKey);
    return true;
  } catch (err) {
    return false;
  }
}

/**
 * Validates the loaded challenge object structure and data integrity.
 */
function validateChallengeData(data) {
  if (!data || typeof data !== 'object') return false;
  if (data.version !== DATA_VERSION) return false;
  
  const ch = data.challenge;
  if (!ch || typeof ch !== 'object') return false;
  if (typeof ch.id !== 'string' || !ch.id) return false;
  if (typeof ch.name !== 'string' || !ch.name.trim() || ch.name.length > MAX_NAME_LENGTH) return false;
  if (!Number.isInteger(ch.totalDays) || ch.totalDays < MIN_DAYS || ch.totalDays > MAX_DAYS) return false;
  if (!isValidDateString(ch.startDate) || !isValidDateString(ch.endDate)) return false;
  
  if (!Array.isArray(ch.days) || ch.days.length !== ch.totalDays) return false;
  
  for (let i = 0; i < ch.days.length; i++) {
    const day = ch.days[i];
    if (!day || typeof day !== 'object') return false;
    if (day.dayNumber !== i + 1) return false;
    if (!isValidDateString(day.date)) return false;
    if (typeof day.completed !== 'boolean') return false;
  }

  return true;
}

/**
 * Saves the current challenge to LocalStorage.
 * Returns true on success, false on failure.
 */
function saveChallenge(challenge) {
  if (!isLocalStorageAvailable()) {
    showToast('Browser storage is restricted. Changes could not be saved permanently.', 'error');
    return false;
  }

  try {
    const payload = {
      version: DATA_VERSION,
      challenge: challenge
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch (err) {
    console.error('LocalStorage write error:', err);
    showToast('Failed to save data. Browser storage quota may be exceeded.', 'error');
    return false;
  }
}

/**
 * Loads and validates challenge data from LocalStorage.
 * Returns true if valid challenge exists, false otherwise.
 */
function loadChallenge() {
  if (!isLocalStorageAvailable()) return false;

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;

    const parsed = JSON.parse(raw);
    if (validateChallengeData(parsed)) {
      currentChallenge = parsed.challenge;
      return true;
    } else {
      console.warn('Saved challenge data is invalid or corrupt.');
      showToast('Existing saved data was corrupted and could not be loaded.', 'error');
      return false;
    }
  } catch (err) {
    console.error('LocalStorage read error:', err);
    showToast('Error reading saved challenge data.', 'error');
    return false;
  }
}

// ==============================================================================
// 5. CHALLENGE GENERATION
// ==============================================================================

/**
 * Dynamically generates the array of day objects for the challenge schedule.
 * Formula: Day 1 = startDate; Day N = startDate + (N - 1) days.
 */
function generateDays(startDate, totalDays) {
  const days = [];
  for (let i = 0; i < totalDays; i++) {
    days.push({
      dayNumber: i + 1,
      date: addDays(startDate, i),
      completed: false
    });
  }
  return days;
}

// ==============================================================================
// 6. STATISTICS & STREAK CALCULATIONS (Pure Functions)
// ==============================================================================

/**
 * Returns the count of days marked as completed.
 */
function calculateCompletedDays(days) {
  if (!Array.isArray(days)) return 0;
  return days.filter(d => d.completed === true).length;
}

/**
 * Returns remaining days: totalDays - completedDays.
 */
function calculateRemainingDays(totalDays, completedDays) {
  return Math.max(0, totalDays - completedDays);
}

/**
 * Calculates raw progress percentage: (completed / total) * 100.
 */
function calculateProgress(completedDays, totalDays) {
  if (totalDays <= 0) return 0;
  return (completedDays / totalDays) * 100;
}

/**
 * Calculates the Longest Consecutive Completed Day Streak in the entire challenge history.
 *
 * Rules:
 * - Iterates days chronologically (Day 1 to Day N).
 * - When day is completed: increments running count.
 * - When day is incomplete: resets running count to 0.
 * - Records maximum streak seen.
 */
function calculateLongestStreak(days) {
  if (!Array.isArray(days) || days.length === 0) return 0;
  
  let maxStreak = 0;
  let currentRun = 0;

  for (let i = 0; i < days.length; i++) {
    if (days[i].completed) {
      currentRun++;
      if (currentRun > maxStreak) {
        maxStreak = currentRun;
      }
    } else {
      currentRun = 0;
    }
  }

  return maxStreak;
}

/**
 * Calculates the Current Consecutive-Day Streak ending on the latest completed day.
 *
 * Explicit rules enforced:
 * 1. If today < startDate (challenge hasn't started yet): current streak = 0.
 * 2. If today > endDate (challenge ended before today): current streak = 0.
 * 3. Find today's scheduled day in the days list.
 * 4. If today is NOT completed: current streak = 0.
 * 5. If today IS completed: count backward consecutively from today through prior days.
 * 6. If today is completed but yesterday is incomplete: current streak = 1.
 * 7. If today is not in the schedule: current streak = 0.
 */
function calculateCurrentStreak(days, startDate, endDate) {
  if (!Array.isArray(days) || days.length === 0) return 0;

  const today = getTodayString();

  // Rule 1: If today is before challenge start date, streak is 0
  if (today < startDate) return 0;

  // Rule 2: If challenge ended before today, challenge is no longer active, streak is 0
  if (today > endDate) return 0;

  // Find index of today's day record
  const todayIndex = days.findIndex(d => d.date === today);

  // If today is not part of challenge schedule, streak is 0
  if (todayIndex === -1) return 0;

  // Rule 4: If today's day has arrived but is incomplete, current streak is 0
  if (!days[todayIndex].completed) {
    return 0;
  }

  // Rule 5: Today is completed. Count backward from today consecutively
  let streak = 0;
  for (let i = todayIndex; i >= 0; i--) {
    if (days[i].completed) {
      streak++;
    } else {
      // Streak sequence is broken
      break;
    }
  }

  return streak;
}

/**
 * Returns motivational text based on progress percentage.
 */
function getMotivationalMessage(progressRounded, isCompleted) {
  if (isCompleted) {
    return '🎉 Congratulations! You have completed your challenge!';
  }
  if (progressRounded === 0) {
    return 'Every journey starts with one step. Complete Day 1 to begin!';
  }
  if (progressRounded <= 25) {
    return 'Great start! Keep building your daily consistency.';
  }
  if (progressRounded <= 50) {
    return "You're building real momentum. Stay committed!";
  }
  if (progressRounded <= 75) {
    return 'Over halfway there! Your dedication is paying off.';
  }
  return 'Almost there! The finish line is within sight!';
}

/**
 * Determines overall challenge status label.
 */
function getChallengeStatus(completedDays, totalDays, startDate) {
  if (completedDays === totalDays && totalDays > 0) {
    return { text: 'Completed', className: 'completed' };
  }
  const today = getTodayString();
  if (today < startDate) {
    return { text: 'Not Started', className: 'not-started' };
  }
  return { text: 'In Progress', className: 'in-progress' };
}

/**
 * Unified statistics calculation function.
 * Single source of truth for all derived figures.
 */
function calculateAllStats(challenge) {
  const totalDays = challenge.totalDays;
  const completedDays = calculateCompletedDays(challenge.days);
  const remainingDays = calculateRemainingDays(totalDays, completedDays);
  const progressPercent = calculateProgress(completedDays, totalDays);
  const progressRounded = Math.min(100, Math.round(progressPercent));
  const longestStreak = calculateLongestStreak(challenge.days);
  const currentStreak = calculateCurrentStreak(challenge.days, challenge.startDate, challenge.endDate);
  const isChallengeCompleted = completedDays === totalDays && totalDays > 0;
  const status = getChallengeStatus(completedDays, totalDays, challenge.startDate);
  const motivationalMessage = getMotivationalMessage(progressRounded, isChallengeCompleted);

  return {
    totalDays,
    completedDays,
    remainingDays,
    progressPercent,
    progressRounded,
    longestStreak,
    currentStreak,
    isChallengeCompleted,
    status,
    motivationalMessage
  };
}

// ==============================================================================
// 7. UI RENDERING & VIEW MANAGEMENT
// ==============================================================================

/**
 * Switches the active screen view.
 */
function showScreen(screenId) {
  document.querySelectorAll('.screen').forEach(el => el.classList.remove('active'));
  const target = document.getElementById(screenId);
  if (target) {
    target.classList.add('active');
  }
}

/**
 * Updates the calculated End Date preview on the create screen form.
 */
function updateEndDatePreview() {
  const startDateInput = document.getElementById('start-date');
  const durationInput = document.getElementById('challenge-duration');
  const displayEl = document.getElementById('end-date-display');

  const startDate = startDateInput.value;
  const duration = parseInt(durationInput.value, 10);

  if (startDate && isValidDateString(startDate) && !isNaN(duration) && duration >= MIN_DAYS && duration <= MAX_DAYS) {
    // End date = Start date + duration - 1 calendar day
    const endDate = addDays(startDate, duration - 1);
    displayEl.textContent = formatDateDisplay(endDate);
  } else {
    displayEl.textContent = '—';
  }
}

/**
 * Prepares and renders the Create Challenge screen.
 */
function renderCreateScreen() {
  showScreen('create-screen');

  const form = document.getElementById('create-form');
  const nameInput = document.getElementById('challenge-name');
  const durationInput = document.getElementById('challenge-duration');
  const startDateInput = document.getElementById('start-date');
  const charCount = document.getElementById('name-char-count');

  // If not creating a replacement, reset fields
  if (!isCreatingReplacement) {
    form.reset();
    startDateInput.value = getTodayString();
    charCount.textContent = `0 / ${MAX_NAME_LENGTH}`;
  } else {
    // Keep start date as today by default
    if (!startDateInput.value) {
      startDateInput.value = getTodayString();
    }
  }

  hideFormError();
  updateEndDatePreview();
}

/**
 * Renders the full Dashboard workspace.
 */
function renderDashboard() {
  if (!currentChallenge) {
    renderCreateScreen();
    return;
  }

  showScreen('dashboard-screen');

  const stats = calculateAllStats(currentChallenge);

  // 1. Header Information
  document.getElementById('challenge-title').textContent = currentChallenge.name;

  const durationMeta = document.querySelector('#meta-duration .meta-value');
  if (durationMeta) durationMeta.textContent = `${currentChallenge.totalDays} Days`;

  const datesMeta = document.querySelector('#meta-dates .meta-value');
  if (datesMeta) {
    datesMeta.textContent = `${formatDateDisplay(currentChallenge.startDate)} — ${formatDateDisplay(currentChallenge.endDate)}`;
  }

  const statusBadge = document.getElementById('challenge-status');
  if (statusBadge) {
    statusBadge.textContent = stats.status.text;
    statusBadge.className = `status-badge ${stats.status.className}`;
  }

  // 2. Statistics Cards
  document.getElementById('stat-completed-value').textContent = `${stats.completedDays} / ${stats.totalDays}`;
  document.getElementById('stat-remaining-value').textContent = `${stats.remainingDays}`;
  document.getElementById('stat-progress-value').textContent = `${stats.progressRounded}%`;
  document.getElementById('stat-current-streak-value').textContent = `${stats.currentStreak} ${stats.currentStreak === 1 ? 'day' : 'days'}`;
  document.getElementById('stat-longest-streak-value').textContent = `${stats.longestStreak} ${stats.longestStreak === 1 ? 'day' : 'days'}`;

  // 3. Progress Section
  const progressFill = document.getElementById('progress-fill');
  if (progressFill) {
    progressFill.style.width = `${stats.progressRounded}%`;
  }
  const progressBar = document.querySelector('.progress-bar');
  if (progressBar) {
    progressBar.setAttribute('aria-valuenow', stats.progressRounded);
  }
  document.getElementById('progress-text').textContent = `${stats.completedDays} / ${stats.totalDays} days completed (${stats.progressRounded}%)`;
  document.getElementById('progress-message').textContent = stats.motivationalMessage;

  // 4. Day-by-Day Tracker Grid
  renderDayGrid();

  // 5. Completion Celebration Handling
  if (stats.isChallengeCompleted && !completionModalDismissed) {
    showCompletionOverlay(stats);
  } else if (!stats.isChallengeCompleted) {
    // If a day was unchecked, reset completion modal dismissal flag
    completionModalDismissed = false;
    hideCompletionOverlay();
  }
}

/**
 * Builds and renders the grid of day items in the Day-by-Day Tracker.
 */
function renderDayGrid() {
  const container = document.getElementById('day-grid');
  if (!container || !currentChallenge) return;

  container.innerHTML = '';
  const today = getTodayString();

  currentChallenge.days.forEach((day, index) => {
    const isToday = day.date === today;
    const isFuture = day.date > today;
    const isCompleted = day.completed === true;

    const item = document.createElement('div');
    item.className = 'day-item';
    item.setAttribute('role', 'listitem');
    item.dataset.index = index;

    if (isCompleted) item.classList.add('completed');
    if (isToday) item.classList.add('today');
    if (isFuture) item.classList.add('future');

    // Day Number
    const numEl = document.createElement('div');
    numEl.className = 'day-number';
    numEl.textContent = `Day ${day.dayNumber}`;
    item.appendChild(numEl);

    // Calendar Date
    const dateEl = document.createElement('div');
    dateEl.className = 'day-date';
    dateEl.textContent = formatDateDisplay(day.date);
    item.appendChild(dateEl);

    // Interactive Toggle Button
    const toggleBtn = document.createElement('button');
    toggleBtn.className = 'day-toggle';
    toggleBtn.type = 'button';
    toggleBtn.setAttribute('aria-label', `Mark Day ${day.dayNumber} (${formatDateDisplay(day.date)}) as ${isCompleted ? 'incomplete' : 'completed'}`);
    toggleBtn.setAttribute('aria-pressed', isCompleted ? 'true' : 'false');

    if (isFuture) {
      toggleBtn.disabled = true;
      toggleBtn.title = 'Future days cannot be marked complete until their scheduled date arrives.';
    }

    const checkIcon = document.createElement('span');
    checkIcon.className = 'check-icon';
    checkIcon.setAttribute('aria-hidden', 'true');
    checkIcon.textContent = '✓';
    toggleBtn.appendChild(checkIcon);

    toggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      handleDayToggle(index);
    });

    item.appendChild(toggleBtn);

    // Status Label
    const statusEl = document.createElement('div');
    statusEl.className = 'day-status';
    if (isCompleted) {
      statusEl.textContent = 'Completed';
    } else if (isFuture) {
      statusEl.textContent = 'Upcoming';
    } else if (isToday) {
      statusEl.textContent = 'Due Today';
    } else {
      statusEl.textContent = 'Incomplete';
    }
    item.appendChild(statusEl);

    container.appendChild(item);
  });
}

// ==============================================================================
// 8. DAY COMPLETION TOGGLE HANDLER
// ==============================================================================

/**
 * Toggles a day between completed and incomplete.
 * Enforces date policy and persists state immediately.
 */
function handleDayToggle(index) {
  if (!currentChallenge || !currentChallenge.days[index]) return;

  const day = currentChallenge.days[index];
  const today = getTodayString();

  // Completion Policy: cannot complete future days ahead of time
  if (day.date > today) {
    showToast(`Day ${day.dayNumber} is scheduled for ${formatDateDisplay(day.date)}. You can complete it when that date arrives!`, 'info');
    return;
  }

  // Toggle state
  const newState = !day.completed;
  day.completed = newState;

  // Persist to LocalStorage
  const saved = saveChallenge(currentChallenge);
  if (!saved) {
    // Rollback state if storage failed
    day.completed = !newState;
    showToast('Failed to save day completion. Please check browser storage.', 'error');
    return;
  }

  // Feedback Toast
  if (newState) {
    showToast(`Day ${day.dayNumber} marked as completed!`, 'success', 2200);
  } else {
    showToast(`Day ${day.dayNumber} marked as incomplete.`, 'info', 2200);
  }

  // Immediately refresh dashboard UI
  renderDashboard();
}

// ==============================================================================
// 9. FORM VALIDATION & CHALLENGE CREATION
// ==============================================================================

function showFormError(message) {
  const errEl = document.getElementById('form-error');
  if (errEl) {
    errEl.textContent = message;
    errEl.classList.add('visible');
  }
}

function hideFormError() {
  const errEl = document.getElementById('form-error');
  if (errEl) {
    errEl.textContent = '';
    errEl.classList.remove('visible');
  }
}

/**
 * Handles Create Challenge form submission.
 */
function handleCreateChallenge(event) {
  event.preventDefault();
  hideFormError();

  const nameInput = document.getElementById('challenge-name');
  const durationInput = document.getElementById('challenge-duration');
  const startDateInput = document.getElementById('start-date');

  const rawName = nameInput.value;
  const trimmedName = rawName.trim();
  const rawDuration = durationInput.value;
  const duration = Number(rawDuration);
  const startDate = startDateInput.value;

  // 1. Validate Challenge Name
  if (!trimmedName) {
    showFormError('Please enter a challenge name.');
    nameInput.focus();
    return;
  }

  if (trimmedName.length > MAX_NAME_LENGTH) {
    showFormError(`Challenge name cannot exceed ${MAX_NAME_LENGTH} characters.`);
    nameInput.focus();
    return;
  }

  // 2. Validate Challenge Duration
  if (!rawDuration || isNaN(duration) || !Number.isInteger(duration)) {
    showFormError('Please enter a valid whole number of days.');
    durationInput.focus();
    return;
  }

  if (duration < MIN_DAYS || duration > MAX_DAYS) {
    showFormError(`Challenge duration must be between ${MIN_DAYS} and ${MAX_DAYS} days.`);
    durationInput.focus();
    return;
  }

  // 3. Validate Start Date
  if (!startDate || !isValidDateString(startDate)) {
    showFormError('Please select a valid start date.');
    startDateInput.focus();
    return;
  }

  // Calculate End Date: Start Date + duration - 1 day
  const endDate = addDays(startDate, duration - 1);

  // Generate Day records
  const days = generateDays(startDate, duration);

  const newChallenge = {
    id: `ch_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
    name: trimmedName,
    totalDays: duration,
    startDate: startDate,
    endDate: endDate,
    createdAt: new Date().toISOString(),
    days: days
  };

  // Persist new challenge
  const saved = saveChallenge(newChallenge);
  if (!saved) {
    showFormError('Failed to save challenge to browser storage. Please try again.');
    return;
  }

  // Successful creation
  currentChallenge = newChallenge;
  isCreatingReplacement = false;
  completionModalDismissed = false;

  showToast(`Challenge "${trimmedName}" started successfully!`, 'success');
  renderDashboard();
}

// ==============================================================================
// 10. NEW CHALLENGE & RESET ACTIONS (With Modal Confirmation)
// ==============================================================================

/**
 * Custom Promise-based confirmation modal dialog.
 */
function showModal({ title, message, confirmText = 'Confirm', confirmClass = 'btn-danger' }) {
  return new Promise((resolve) => {
    modalResolveFn = resolve;

    document.getElementById('modal-title').textContent = title;
    document.getElementById('modal-message').textContent = message;

    const confirmBtn = document.getElementById('modal-confirm-btn');
    confirmBtn.textContent = confirmText;
    confirmBtn.className = `btn ${confirmClass}`;

    const overlay = document.getElementById('modal-overlay');
    overlay.classList.add('active');

    // Focus confirm button for keyboard accessibility
    confirmBtn.focus();
  });
}

function closeModal(result) {
  const overlay = document.getElementById('modal-overlay');
  overlay.classList.remove('active');
  if (typeof modalResolveFn === 'function') {
    modalResolveFn(result);
    modalResolveFn = null;
  }
}

/**
 * Handles "New Challenge" button click.
 * Preserves existing challenge until user successfully completes creation form.
 */
async function handleNewChallenge() {
  if (currentChallenge) {
    const confirmed = await showModal({
      title: 'Start a New Challenge?',
      message: 'Creating a new challenge will replace your currently active challenge and its progress. Your existing local progress will be lost. Would you like to proceed?',
      confirmText: 'Continue to New Challenge',
      confirmClass: 'btn-primary'
    });

    if (!confirmed) {
      return; // User cancelled
    }
  }

  isCreatingReplacement = true;
  renderCreateScreen();
}

/**
 * Handles "Reset Challenge" button click.
 * Clears completion states while preserving challenge structure, name, and dates.
 */
async function handleReset() {
  if (!currentChallenge) return;

  const confirmed = await showModal({
    title: 'Reset Challenge Progress?',
    message: 'Are you sure you want to reset this challenge? All completed days and streak records will be cleared back to zero. This action cannot be undone.',
    confirmText: 'Reset Progress',
    confirmClass: 'btn-danger'
  });

  if (!confirmed) return;

  // Reset all days to incomplete
  currentChallenge.days.forEach(day => {
    day.completed = false;
  });

  completionModalDismissed = false;

  const saved = saveChallenge(currentChallenge);
  if (!saved) {
    showToast('Failed to save reset challenge to browser storage.', 'error');
    return;
  }

  showToast('Challenge progress has been reset.', 'info');
  renderDashboard();
}

// ==============================================================================
// 11. COMPLETION OVERLAY
// ==============================================================================

function showCompletionOverlay(stats) {
  const summaryEl = document.getElementById('completion-summary');
  summaryEl.textContent = `You have completed all ${currentChallenge.totalDays} days of "${currentChallenge.name}"! Outstanding consistency!`;

  const statsContainer = document.getElementById('completion-stats-container');
  statsContainer.innerHTML = `
    <div class="completion-stat-item">
      <div class="stat-value">${currentChallenge.totalDays} / ${currentChallenge.totalDays}</div>
      <div class="stat-label">Days Completed</div>
    </div>
    <div class="completion-stat-item">
      <div class="stat-value">100%</div>
      <div class="stat-label">Final Progress</div>
    </div>
    <div class="completion-stat-item">
      <div class="stat-value">${stats.longestStreak} days</div>
      <div class="stat-label">Best Streak</div>
    </div>
    <div class="completion-stat-item">
      <div class="stat-value">${formatDateDisplay(currentChallenge.startDate)}</div>
      <div class="stat-label">Start Date</div>
    </div>
  `;

  document.getElementById('completion-overlay').classList.add('active');
}

function hideCompletionOverlay() {
  document.getElementById('completion-overlay').classList.remove('active');
  completionModalDismissed = true;
}

// ==============================================================================
// 12. PDF PROGRESS REPORT GENERATION (jsPDF + jsPDF-AutoTable)
// ==============================================================================

/**
 * Generates and triggers browser download of an official PDF Progress Report.
 * Uses jsPDF library with jsPDF-AutoTable for table pagination.
 * Includes fallback table renderer if AutoTable plugin is absent.
 */
function generatePDFReport() {
  if (!currentChallenge) {
    showToast('No active challenge to export.', 'error');
    return;
  }

  // Verify jsPDF library availability
  if (typeof window.jspdf === 'undefined' || typeof window.jspdf.jsPDF === 'undefined') {
    showToast('PDF generation library is unavailable. Please check your network connection and refresh.', 'error', 6000);
    return;
  }

  try {
    const { jsPDF } = window.jspdf;
    // Standard A4 portrait in millimeters
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4'
    });

    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 18;
    const contentWidth = pageWidth - (margin * 2);
    let y = margin;

    const stats = calculateAllStats(currentChallenge);
    const todayStr = getTodayString();

    // -------------------------------------------------------------
    // Header Banner
    // -------------------------------------------------------------
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(22);
    doc.setTextColor(79, 70, 229); // Primary Indigo
    doc.text('Challenge Tracker', margin, y);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(100, 116, 139);
    doc.text(`Generated on ${formatDateDisplay(todayStr)}`, pageWidth - margin, y, { align: 'right' });
    y += 7;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(30, 41, 59);
    doc.text('Official Progress Report', margin, y);
    y += 4;

    // Divider Line
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.6);
    doc.line(margin, y, pageWidth - margin, y);
    y += 7;

    // -------------------------------------------------------------
    // Challenge Summary Box
    // -------------------------------------------------------------
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(margin, y, contentWidth, 36, 2, 2, 'F');
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, y, contentWidth, 36, 2, 2, 'S');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(30, 41, 59);
    doc.text(currentChallenge.name, margin + 5, y + 8);

    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);

    // Left Column
    doc.setFont('helvetica', 'bold');
    doc.text('Duration:', margin + 5, y + 16);
    doc.setFont('helvetica', 'normal');
    doc.text(`${currentChallenge.totalDays} Days`, margin + 26, y + 16);

    doc.setFont('helvetica', 'bold');
    doc.text('Start Date:', margin + 5, y + 23);
    doc.setFont('helvetica', 'normal');
    doc.text(formatDateDisplay(currentChallenge.startDate), margin + 26, y + 23);

    doc.setFont('helvetica', 'bold');
    doc.text('End Date:', margin + 5, y + 30);
    doc.setFont('helvetica', 'normal');
    doc.text(formatDateDisplay(currentChallenge.endDate), margin + 26, y + 30);

    // Right Column
    const col2X = margin + (contentWidth / 2);
    doc.setFont('helvetica', 'bold');
    doc.text('Status:', col2X, y + 16);
    doc.setFont('helvetica', 'normal');
    doc.text(stats.status.text, col2X + 28, y + 16);

    doc.setFont('helvetica', 'bold');
    doc.text('Current Streak:', col2X, y + 23);
    doc.setFont('helvetica', 'normal');
    doc.text(`${stats.currentStreak} Days`, col2X + 28, y + 23);

    doc.setFont('helvetica', 'bold');
    doc.text('Longest Streak:', col2X, y + 30);
    doc.setFont('helvetica', 'normal');
    doc.text(`${stats.longestStreak} Days`, col2X + 28, y + 30);

    y += 42;

    // -------------------------------------------------------------
    // Visual Progress Bar & Summary Stats
    // -------------------------------------------------------------
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(30, 41, 59);
    doc.text('Progress Overview', margin, y);
    doc.setFont('helvetica', 'normal');
    doc.text(`${stats.completedDays} of ${stats.totalDays} days completed (${stats.progressRounded}%)`, pageWidth - margin, y, { align: 'right' });
    y += 4;

    // Progress Bar Track
    const barHeight = 7;
    doc.setFillColor(226, 232, 240);
    doc.roundedRect(margin, y, contentWidth, barHeight, 2, 2, 'F');

    // Progress Bar Fill
    const fillWidth = Math.max(0, Math.min(contentWidth, (stats.progressPercent / 100) * contentWidth));
    if (fillWidth > 0) {
      doc.setFillColor(79, 70, 229);
      doc.roundedRect(margin, y, fillWidth, barHeight, 2, 2, 'F');
    }
    y += barHeight + 6;

    // -------------------------------------------------------------
    // Day-by-Day Record Table
    // -------------------------------------------------------------
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(30, 41, 59);
    doc.text('Day-by-Day Completion Log', margin, y);
    y += 4;

    const tableData = currentChallenge.days.map(d => [
      `Day ${d.dayNumber}`,
      formatDateDisplay(d.date),
      d.completed ? 'Completed' : (d.date > todayStr ? 'Upcoming' : 'Incomplete')
    ]);

    // Use AutoTable plugin if loaded
    if (typeof doc.autoTable === 'function') {
      doc.autoTable({
        startY: y,
        head: [['Day', 'Scheduled Date', 'Status']],
        body: tableData,
        margin: { left: margin, right: margin, bottom: 18 },
        styles: {
          font: 'helvetica',
          fontSize: 8.5,
          cellPadding: 2.8,
          lineColor: [226, 232, 240],
          lineWidth: 0.2
        },
        headStyles: {
          fillColor: [79, 70, 229],
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 9
        },
        alternateRowStyles: {
          fillColor: [248, 250, 252]
        },
        didParseCell: (data) => {
          if (data.section === 'body' && data.column.index === 2) {
            if (data.cell.raw === 'Completed') {
              data.cell.styles.textColor = [22, 163, 74]; // Green
              data.cell.styles.fontStyle = 'bold';
            } else if (data.cell.raw === 'Upcoming') {
              data.cell.styles.textColor = [148, 163, 184]; // Gray
            } else {
              data.cell.styles.textColor = [220, 38, 38]; // Red
            }
          }
        },
        didDrawPage: () => {
          // Footer rendered on every page
          const totalPages = doc.internal.getNumberOfPages();
          const currentPage = doc.internal.getCurrentPageInfo().pageNumber;
          doc.setFontSize(8);
          doc.setTextColor(148, 163, 184);
          doc.text(
            `Generated by Challenge Tracker | Page ${currentPage} of ${totalPages}`,
            pageWidth / 2,
            pageHeight - 8,
            { align: 'center' }
          );
        }
      });
    } else {
      // Fallback manual table renderer
      renderManualTable(doc, tableData, margin, y, contentWidth, pageHeight, pageWidth);
    }

    // -------------------------------------------------------------
    // Filename Sanitization & Download
    // -------------------------------------------------------------
    const safeName = currentChallenge.name
      .replace(/[^a-zA-Z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .substring(0, 40) || 'Challenge';

    const filename = `challenge-report-${safeName}-${currentChallenge.startDate}.pdf`;
    doc.save(filename);

    showToast(`PDF report "${filename}" downloaded. You can save it to the reports/ folder.`, 'success', 5000);
  } catch (err) {
    console.error('PDF export error:', err);
    showToast('Failed to generate PDF report. Check console for details.', 'error');
  }
}

/**
 * Fallback table renderer if AutoTable CDN plugin fails to load.
 */
function renderManualTable(doc, tableData, margin, startY, contentWidth, pageHeight, pageWidth) {
  let curY = startY;
  const rowHeight = 6;
  const col1W = 28;
  const col2W = 45;

  // Header
  doc.setFillColor(79, 70, 229);
  doc.rect(margin, curY, contentWidth, rowHeight + 1, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text('Day', margin + 3, curY + 4.5);
  doc.text('Scheduled Date', margin + col1W + 3, curY + 4.5);
  doc.text('Status', margin + col1W + col2W + 3, curY + 4.5);
  curY += rowHeight + 2;

  // Rows
  tableData.forEach((row, i) => {
    if (curY > pageHeight - 20) {
      doc.addPage();
      curY = margin;
      // Header repeated on new page
      doc.setFillColor(79, 70, 229);
      doc.rect(margin, curY, contentWidth, rowHeight + 1, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(255, 255, 255);
      doc.text('Day', margin + 3, curY + 4.5);
      doc.text('Scheduled Date', margin + col1W + 3, curY + 4.5);
      doc.text('Status', margin + col1W + col2W + 3, curY + 4.5);
      curY += rowHeight + 2;
    }

    if (i % 2 === 0) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, curY - 1, contentWidth, rowHeight, 'F');
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text(row[0], margin + 3, curY + 3.5);
    doc.text(row[1], margin + col1W + 3, curY + 3.5);

    if (row[2] === 'Completed') {
      doc.setTextColor(22, 163, 74);
      doc.setFont('helvetica', 'bold');
    } else if (row[2] === 'Upcoming') {
      doc.setTextColor(148, 163, 184);
    } else {
      doc.setTextColor(220, 38, 38);
    }
    doc.text(row[2], margin + col1W + col2W + 3, curY + 3.5);

    curY += rowHeight;
  });

  // Footer for each page
  const totalPages = doc.internal.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Generated by Challenge Tracker | Page ${p} of ${totalPages}`,
      pageWidth / 2,
      pageHeight - 8,
      { align: 'center' }
    );
  }
}

// ==============================================================================
// 13. TOAST NOTIFICATIONS SYSTEM
// ==============================================================================

function showToast(message, type = 'info', duration = 3200) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.setAttribute('role', 'status');

  const textSpan = document.createElement('span');
  textSpan.textContent = message;
  toast.appendChild(textSpan);

  const closeBtn = document.createElement('button');
  closeBtn.className = 'toast-close';
  closeBtn.setAttribute('aria-label', 'Close notification');
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', () => removeToast(toast));
  toast.appendChild(closeBtn);

  container.appendChild(toast);

  // Trigger animation reflow
  requestAnimationFrame(() => {
    toast.classList.add('show');
  });

  const timer = setTimeout(() => {
    removeToast(toast);
  }, duration);

  toast._timer = timer;
}

function removeToast(toast) {
  if (toast._timer) clearTimeout(toast._timer);
  toast.classList.remove('show');
  setTimeout(() => {
    if (toast.parentNode) {
      toast.parentNode.removeChild(toast);
    }
  }, 350);
}

// ==============================================================================
// 14. EVENT LISTENERS INITIALIZATION
// ==============================================================================

function setupEventListeners() {
  // 1. Create Challenge Form
  const form = document.getElementById('create-form');
  if (form) {
    form.addEventListener('submit', handleCreateChallenge);
  }

  // Character counter
  const nameInput = document.getElementById('challenge-name');
  const charCount = document.getElementById('name-char-count');
  if (nameInput && charCount) {
    nameInput.addEventListener('input', () => {
      charCount.textContent = `${nameInput.value.length} / ${MAX_NAME_LENGTH}`;
      hideFormError();
    });
  }

  // End Date preview on inputs
  const durationInput = document.getElementById('challenge-duration');
  const startDateInput = document.getElementById('start-date');
  if (durationInput) {
    durationInput.addEventListener('input', () => {
      hideFormError();
      updateEndDatePreview();
    });
  }
  if (startDateInput) {
    startDateInput.addEventListener('input', () => {
      hideFormError();
      updateEndDatePreview();
    });
  }

  // 2. Dashboard Header Action Buttons
  const newBtn = document.getElementById('new-challenge-btn');
  if (newBtn) newBtn.addEventListener('click', handleNewChallenge);

  const resetBtn = document.getElementById('reset-btn');
  if (resetBtn) resetBtn.addEventListener('click', handleReset);

  const exportPdfBtn = document.getElementById('export-pdf-btn');
  if (exportPdfBtn) exportPdfBtn.addEventListener('click', generatePDFReport);

  // 3. Custom Modal Buttons
  const modalCancelBtn = document.getElementById('modal-cancel-btn');
  if (modalCancelBtn) {
    modalCancelBtn.addEventListener('click', () => closeModal(false));
  }

  const modalConfirmBtn = document.getElementById('modal-confirm-btn');
  if (modalConfirmBtn) {
    modalConfirmBtn.addEventListener('click', () => closeModal(true));
  }

  const modalOverlay = document.getElementById('modal-overlay');
  if (modalOverlay) {
    modalOverlay.addEventListener('click', (e) => {
      if (e.target === modalOverlay) closeModal(false);
    });
  }

  // 4. Completion Celebration Modal Buttons
  const compExportBtn = document.getElementById('completion-export-btn');
  if (compExportBtn) compExportBtn.addEventListener('click', generatePDFReport);

  const compNewBtn = document.getElementById('completion-new-btn');
  if (compNewBtn) {
    compNewBtn.addEventListener('click', () => {
      hideCompletionOverlay();
      handleNewChallenge();
    });
  }

  const compCloseBtn = document.getElementById('completion-close-btn');
  if (compCloseBtn) compCloseBtn.addEventListener('click', hideCompletionOverlay);

  const compOverlay = document.getElementById('completion-overlay');
  if (compOverlay) {
    compOverlay.addEventListener('click', (e) => {
      if (e.target === compOverlay) hideCompletionOverlay();
    });
  }

  // 5. Global Keyboard Shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const modalEl = document.getElementById('modal-overlay');
      if (modalEl && modalEl.classList.contains('active')) {
        closeModal(false);
        return;
      }
      const compEl = document.getElementById('completion-overlay');
      if (compEl && compEl.classList.contains('active')) {
        hideCompletionOverlay();
        return;
      }
    }
  });
}

// ==============================================================================
// 15. APPLICATION BOOTSTRAP
// ==============================================================================

function initApp() {
  setupEventListeners();

  // Load existing challenge or present creation screen
  const hasExisting = loadChallenge();
  if (hasExisting && currentChallenge) {
    renderDashboard();
  } else {
    renderCreateScreen();
  }
}

// Start application when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}
