import './style.css';
import data from './data/itinerary.json';

const STORAGE_LANG_KEY = 'madrid_navidad_lang';
const STORAGE_CHECKLIST_KEY = 'madrid_navidad_checklist';

function safeStorageGet(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota / private mode errors
  }
}

function getLocalDateKey() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function loadInitialLang() {
  const saved = safeStorageGet(STORAGE_LANG_KEY);
  return saved === 'es' || saved === 'ru' ? saved : 'ru';
}

function loadChecklistState() {
  const raw = safeStorageGet(STORAGE_CHECKLIST_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function t(value, lang) {
  if (typeof value === 'string') return value;
  if (!value) return '';
  return value[lang] ?? value.ru ?? '';
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildMapsUrl(query) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

const todayDateKey = getLocalDateKey();
const isTodayInTrip = data.days.some((d) => d.date === todayDateKey);

const state = {
  lang: loadInitialLang(),
  selectedDate: isTodayInTrip ? todayDateKey : data.days[0].date,
  checklist: loadChecklistState(),
  modalOpen: false,
  openAccordions: {
    transport: false,
    phrases: false,
    checklist: false,
  },
};

let lastModalTrigger = null;

function syncDocumentMeta() {
  document.documentElement.lang = state.lang;
  document.title = t(data.meta.pageTitle, state.lang);
}

function pauseAllAudio(exceptEl = null) {
  const audios = document.querySelectorAll('audio');
  audios.forEach((audio) => {
    if (audio !== exceptEl && !audio.paused) {
      audio.pause();
    }
  });
}

function renderHeader() {
  const { lang } = state;
  return `
    <header class="app-header">
      <div class="header-inner">
        <div class="brand">
          <img
            class="brand-mark"
            src="./icons/icon.svg"
            alt=""
            width="36"
            height="36"
            aria-hidden="true"
          />
          <h1 class="brand-title">${escapeHtml(t(data.meta.appTitle, lang))}</h1>
        </div>
        <div class="header-actions">
          <button
            type="button"
            class="icon-btn"
            data-action="open-modal"
            aria-label="${escapeHtml(t(data.ui.visualGuideAria, lang))}"
            title="${escapeHtml(t(data.ui.visualGuideAria, lang))}"
          >🗺️</button>
          <div class="lang-switch" role="group" aria-label="Language">
            <button
              type="button"
              class="lang-btn ${lang === 'ru' ? 'is-active' : ''}"
              data-action="set-lang"
              data-lang="ru"
              aria-pressed="${lang === 'ru'}"
            >RU</button>
            <button
              type="button"
              class="lang-btn ${lang === 'es' ? 'is-active' : ''}"
              data-action="set-lang"
              data-lang="es"
              aria-pressed="${lang === 'es'}"
            >ES</button>
          </div>
        </div>
      </div>
    </header>
  `;
}

function renderDaysNav() {
  const { lang, selectedDate } = state;
  const tabsHtml = data.days
    .map((day) => {
      const isActive = day.date === selectedDate;
      const isToday = day.date === todayDateKey;
      const classes = [
        'day-tab',
        isActive ? 'is-active' : '',
        isToday ? 'is-today' : '',
      ]
        .filter(Boolean)
        .join(' ');
      return `
        <button
          type="button"
          class="${classes}"
          data-action="select-day"
          data-date="${escapeHtml(day.date)}"
          aria-pressed="${isActive}"
          aria-label="${escapeHtml(t(day.dateFull, lang))}"
        >
          ${isToday ? '<span class="day-tab-dot" aria-hidden="true"></span>' : ''}
          <span class="day-tab-short">${escapeHtml(t(day.dayShort, lang))}</span>
          <span class="day-tab-num">${escapeHtml(day.dayNum)}</span>
        </button>
      `;
    })
    .join('');

  return `
    <nav class="days-nav" aria-label="${escapeHtml(t(data.ui.daysNavAria, lang))}">
      ${tabsHtml}
    </nav>
  `;
}

function renderDayContent() {
  const { lang, selectedDate } = state;
  const day = data.days.find((d) => d.date === selectedDate) || data.days[0];
  const isToday = day.date === todayDateKey;

  const stopsHtml = day.stops
    .map((stop) => {
      const timeText = t(stop.time, lang);
      const alertHtml = stop.alert
        ? `
          <div class="stop-alert" role="note">
            <span class="stop-alert-label">${escapeHtml(t(data.ui.alertLabel, lang))}</span>
            <p class="stop-alert-text">${escapeHtml(t(stop.alert, lang))}</p>
          </div>
        `
        : '';

      const audioHtml = stop.audio
        ? `
          <div class="audio-card">
            <div class="audio-header">
              <span class="audio-badge">🎧 ${escapeHtml(t(data.ui.audioLabel, lang))}</span>
              <span class="audio-title">${escapeHtml(t(stop.audio.title, lang))}</span>
            </div>
            <audio
              class="audio-player"
              controls
              preload="metadata"
              src="${escapeHtml(stop.audio.src)}"
            ></audio>
            <p class="audio-error" hidden>${escapeHtml(t(data.ui.audioError, lang))}</p>
          </div>
        `
        : '';

      const mapsHtml =
        stop.mapsLinks && stop.mapsLinks.length > 0
          ? `
            <div class="maps-group">
              ${stop.mapsLinks
                .map(
                  (link) => `
                    <a
                      class="map-btn"
                      href="${escapeHtml(buildMapsUrl(link.query))}"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <span aria-hidden="true">📍</span>
                      <span>${escapeHtml(t(link.label, lang))}</span>
                    </a>
                  `
                )
                .join('')}
            </div>
          `
          : '';

      return `
        <article class="stop-card">
          ${timeText ? `<div class="stop-time">🕒 ${escapeHtml(timeText)}</div>` : ''}
          <h3 class="stop-title">${escapeHtml(t(stop.title, lang))}</h3>
          <p class="stop-desc">${escapeHtml(t(stop.description, lang))}</p>
          ${alertHtml}
          ${audioHtml}
          ${mapsHtml}
        </article>
      `;
    })
    .join('');

  return `
    <section class="day-hero" aria-live="polite">
      <div class="day-hero-meta">
        <span class="day-date-label">${escapeHtml(t(day.dateFull, lang))}</span>
        ${
          isToday
            ? `<span class="today-badge">★ ${escapeHtml(t(data.ui.todayBadge, lang))}</span>`
            : ''
        }
      </div>
      <h2 class="day-title">${escapeHtml(t(day.title, lang))}</h2>
      <div class="day-logistics">
        <div class="logistics-row">
          <span class="logistics-icon" aria-hidden="true">🚌</span>
          <div class="logistics-body">
            <span class="logistics-label">${escapeHtml(t(data.ui.transportLabel, lang))}:</span>
            <span>${escapeHtml(t(day.transport, lang))}</span>
          </div>
        </div>
        <div class="logistics-row">
          <span class="logistics-icon" aria-hidden="true">🧥</span>
          <div class="logistics-body">
            <div>
              <span class="logistics-label">${escapeHtml(t(data.ui.clothingLabel, lang))}:</span>
              <span>${escapeHtml(t(day.clothing, lang))}</span>
            </div>
            ${
              day.extraCold
                ? `<div class="extra-cold-badge">❄️ ${escapeHtml(t(data.ui.extraColdBadge, lang))}</div>`
                : ''
            }
          </div>
        </div>
      </div>
    </section>
    <div class="stops-list">
      ${stopsHtml}
    </div>
  `;
}

function renderUsefulSection() {
  const { lang, checklist, openAccordions } = state;
  const totalItems = data.checklist.items.length;
  const checkedCount = data.checklist.items.filter((item) => Boolean(checklist[item.id])).length;

  const transportCardsHtml = data.transportGuide.cards
    .map(
      (card) => `
        <div class="transport-card ${card.color === 'red' ? 'is-red' : ''}">
          <span class="transport-badge">${escapeHtml(t(card.badge, lang))}</span>
          <p>${escapeHtml(t(card.text, lang))}</p>
        </div>
      `
    )
    .join('');

  const phrasesHtml = data.phrases.items
    .map(
      (item) => `
        <li class="phrase-item">
          <div class="phrase-es">${escapeHtml(item.es)}</div>
          <div class="phrase-pron">${escapeHtml(item.pronunciation)}</div>
          <div class="phrase-ru">${escapeHtml(item.ru)}</div>
        </li>
      `
    )
    .join('');

  const checklistHtml = data.checklist.items
    .map((item) => {
      const isChecked = Boolean(checklist[item.id]);
      return `
        <li>
          <label class="checklist-label ${isChecked ? 'is-checked' : ''}">
            <input
              type="checkbox"
              class="checklist-checkbox"
              data-checklist-id="${escapeHtml(item.id)}"
              ${isChecked ? 'checked' : ''}
            />
            <span class="checklist-text">${escapeHtml(t(item.text, lang))}</span>
          </label>
        </li>
      `;
    })
    .join('');

  return `
    <section class="useful-section" aria-label="${escapeHtml(t(data.ui.usefulHeading, lang))}">
      <h2 class="section-heading">${escapeHtml(t(data.ui.usefulHeading, lang))}</h2>
      <div class="accordion-list">
        <details class="accordion" data-accordion="transport" ${openAccordions.transport ? 'open' : ''}>
          <summary class="accordion-summary">
            <span>${escapeHtml(t(data.transportGuide.title, lang))}</span>
            <span class="accordion-summary-right">
              <span class="accordion-chevron" aria-hidden="true"></span>
            </span>
          </summary>
          <div class="accordion-body">
            <p class="transport-intro">${escapeHtml(t(data.transportGuide.intro, lang))}</p>
            <div class="transport-cards">${transportCardsHtml}</div>
            <p class="transport-note">${escapeHtml(t(data.transportGuide.note, lang))}</p>
          </div>
        </details>

        <details class="accordion" data-accordion="phrases" ${openAccordions.phrases ? 'open' : ''}>
          <summary class="accordion-summary">
            <span>${escapeHtml(t(data.phrases.title, lang))}</span>
            <span class="accordion-summary-right">
              <span class="accordion-chevron" aria-hidden="true"></span>
            </span>
          </summary>
          <div class="accordion-body">
            <ul class="phrases-list">${phrasesHtml}</ul>
          </div>
        </details>

        <details class="accordion" data-accordion="checklist" ${openAccordions.checklist ? 'open' : ''}>
          <summary class="accordion-summary">
            <span>${escapeHtml(t(data.checklist.title, lang))}</span>
            <span class="accordion-summary-right">
              <span class="checklist-counter">${checkedCount} / ${totalItems}</span>
              <span class="accordion-chevron" aria-hidden="true"></span>
            </span>
          </summary>
          <div class="accordion-body">
            <ul class="checklist">${checklistHtml}</ul>
          </div>
        </details>
      </div>
    </section>
  `;
}

function renderModal() {
  const { lang, modalOpen } = state;
  return `
    <div
      class="modal-backdrop"
      id="infographic-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
      ${modalOpen ? '' : 'hidden'}
    >
      <div class="modal-dialog">
        <div class="modal-header">
          <h2 class="modal-title" id="modal-title">${escapeHtml(t(data.infographic.title, lang))}</h2>
          <button
            type="button"
            class="modal-close"
            data-action="close-modal"
            aria-label="${escapeHtml(t(data.ui.closeModal, lang))}"
          >✕</button>
        </div>
        <div class="modal-body">
          <img
            class="modal-img"
            src="${escapeHtml(data.infographic.src)}"
            alt="${escapeHtml(t(data.infographic.title, lang))}"
          />
        </div>
        <div class="modal-footer">
          <a
            class="modal-full-link"
            href="${escapeHtml(data.infographic.src)}"
            target="_blank"
            rel="noopener"
          >🔍 ${escapeHtml(t(data.ui.openFullSize, lang))}</a>
        </div>
      </div>
    </div>
  `;
}

function bindAudioHandlers(root) {
  const audioEls = root.querySelectorAll('audio.audio-player');
  audioEls.forEach((audioEl) => {
    audioEl.addEventListener('play', () => {
      pauseAllAudio(audioEl);
    });

    audioEl.addEventListener('error', () => {
      const errEl = audioEl.parentElement?.querySelector('.audio-error');
      if (errEl) {
        errEl.hidden = false;
      }
    });
  });
}

function bindAccordionState(root) {
  const accordions = root.querySelectorAll('details[data-accordion]');
  accordions.forEach((detailsEl) => {
    detailsEl.addEventListener('toggle', () => {
      const key = detailsEl.dataset.accordion;
      if (key) {
        state.openAccordions[key] = detailsEl.open;
      }
    });
  });
}

function openModal(triggerEl) {
  lastModalTrigger = triggerEl || null;
  state.modalOpen = true;
  document.body.classList.add('modal-open');
  const modal = document.getElementById('infographic-modal');
  if (modal) {
    modal.hidden = false;
    const closeBtn = modal.querySelector('[data-action="close-modal"]');
    if (closeBtn) closeBtn.focus();
  }
}

function closeModal() {
  if (!state.modalOpen) return;
  state.modalOpen = false;
  document.body.classList.remove('modal-open');
  const modal = document.getElementById('infographic-modal');
  if (modal) {
    modal.hidden = true;
  }
  if (lastModalTrigger && typeof lastModalTrigger.focus === 'function') {
    lastModalTrigger.focus();
  }
}

function scrollActiveTabIntoView(behavior = 'smooth') {
  const activeTab = document.querySelector('.day-tab.is-active');
  if (activeTab && typeof activeTab.scrollIntoView === 'function') {
    activeTab.scrollIntoView({
      behavior,
      inline: 'center',
      block: 'nearest',
    });
  }
}

function render(options = { scrollTab: false }) {
  pauseAllAudio();
  syncDocumentMeta();

  const app = document.getElementById('app');
  app.innerHTML = `
    ${renderHeader()}
    <main class="app-main">
      ${renderDaysNav()}
      <button
        type="button"
        class="visual-guide-btn"
        data-action="open-modal"
      >${escapeHtml(t(data.ui.visualGuideBtn, state.lang))}</button>
      ${renderDayContent()}
      ${renderUsefulSection()}
      <footer class="app-footer">${escapeHtml(t(data.meta.subtitle, state.lang))}</footer>
    </main>
    ${renderModal()}
  `;

  bindAudioHandlers(app);
  bindAccordionState(app);

  if (state.modalOpen) {
    document.body.classList.add('modal-open');
  }

  if (options.scrollTab) {
    requestAnimationFrame(() => scrollActiveTabIntoView('smooth'));
  }
}

const appRoot = document.getElementById('app');

appRoot.addEventListener('click', (event) => {
  const modalBackdrop = event.target.closest('#infographic-modal');
  if (modalBackdrop && event.target === modalBackdrop) {
    closeModal();
    return;
  }

  const target = event.target.closest('[data-action]');
  if (!target) return;

  const action = target.dataset.action;

  if (action === 'set-lang') {
    const nextLang = target.dataset.lang;
    if ((nextLang === 'ru' || nextLang === 'es') && nextLang !== state.lang) {
      state.lang = nextLang;
      safeStorageSet(STORAGE_LANG_KEY, nextLang);
      render({ scrollTab: false });
    }
  } else if (action === 'select-day') {
    const nextDate = target.dataset.date;
    if (nextDate && nextDate !== state.selectedDate) {
      state.selectedDate = nextDate;
      render({ scrollTab: true });
    }
  } else if (action === 'open-modal') {
    openModal(target);
  } else if (action === 'close-modal') {
    closeModal();
  }
});

appRoot.addEventListener('change', (event) => {
  const checkbox = event.target.closest('.checklist-checkbox');
  if (!checkbox) return;

  const id = checkbox.dataset.checklistId;
  if (!id) return;

  state.checklist[id] = checkbox.checked;
  safeStorageSet(STORAGE_CHECKLIST_KEY, JSON.stringify(state.checklist));

  const label = checkbox.closest('.checklist-label');
  if (label) {
    label.classList.toggle('is-checked', checkbox.checked);
  }

  const counter = appRoot.querySelector('.checklist-counter');
  if (counter) {
    const total = data.checklist.items.length;
    const done = data.checklist.items.filter((item) => Boolean(state.checklist[item.id])).length;
    counter.textContent = `${done} / ${total}`;
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.modalOpen) {
    closeModal();
  }
});

render({ scrollTab: isTodayInTrip });
