import { api } from '../api.js';
import {
  getBrazilianHolidays,
  setOnlineHolidaysForYear,
  getHolidaySource,
  hasOnlineHolidays,
} from '../holidays.js';
import {
  LEGEND_CATEGORIES,
  MONTH_NAMES_PT,
  DEFAULT_SUBTITLE_NOTE,
  DEFAULT_FOOTER_MESSAGE,
  getDefaultMonthsForBimester,
  getDefaultDatesForBimester,
  resolveDisplayedMonths,
  computeDateStatusMap,
  formatIsoToBr,
} from '../calendar-engine.js';
import {
  DEFAULT_PAGE2_TEXTS,
  createDefaultPage2,
  ensurePage2,
  formatEntryDateText,
  getSubjectSuggestionsForSegment,
  normalizeSubjectKey,
} from '../page2-model.js';
import {
  BLOCK_TYPES,
  createBlock,
  createSimpleId,
  createSubjectPagePreset,
  createDefaultSubjectPages,
  ensureSubjectPages,
  getAv2StandardCriteria,
  resolvePage2DateForSubject,
} from '../page3-model.js';
import {
  escapeHtml,
  renderPage1Html,
  renderPage2Html,
  renderSubjectPageHtml,
  renderFullDocumentHtml,
} from '../document-renderer.js';
import {
  GRADE_CATALOG,
  TURNO_CODES,
  getSegmentForPrefix,
  expandClassCodes,
  buildGroupedClassCode,
  parseGroupedClassCode,
  doesProfessorMatchDocumentClass,
} from '../class-codes.js';

const SEGMENT_PRESETS = [
  'ENSINO FUNDAMENTAL I',
  'ENSINO FUNDAMENTAL II',
  'ENSINO MÉDIO',
];

function getGradesForSegment(segment) {
  return GRADE_CATALOG.filter((g) => g.segment === segment);
}

/**
 * Formata o valor da nota durante a digitação:
 * - "10" ou "100" -> "10,0" (máximo permitido: 10,0)
 * - "75" -> "7,5", "30" -> "3,0"
 * - "7" -> "7" (ao sair do campo vira "7,0")
 */
function formatGradeOnInput(raw) {
  let clean = String(raw || '').replace(/\./g, ',').replace(/[^\d,]/g, '');
  if (!clean) return '';

  if (clean.includes(',')) {
    const [intRaw, ...rest] = clean.split(',');
    const decRaw = rest.join('').replace(/,/g, '');
    const intDigits = intRaw.slice(0, 2);
    const intNum = intDigits === '' ? 0 : Number(intDigits);
    if (intNum >= 10) return '10,0';
    const decDigit = decRaw.slice(0, 1);
    return decDigit !== '' ? `${intNum},${decDigit}` : `${intNum},`;
  }

  // Apenas dígitos sem vírgula
  if (clean.length === 1) return clean;
  if (clean.startsWith('10')) return '10,0';
  const d1 = clean[0];
  const d2 = clean[1];
  return `${d1},${d2}`;
}

function finalizeGradeOnBlur(raw) {
  const formatted = formatGradeOnInput(raw);
  if (!formatted) return '0,0';
  let num = Number(formatted.replace(',', '.'));
  if (!Number.isFinite(num) || num < 0) num = 0;
  if (num > 10) num = 10;
  return num.toFixed(1).replace('.', ',');
}

export function createBlankDocument() {
  const year = new Date().getFullYear();
  return {
    id: null,
    title: 'CRITÉRIOS AVALIATIVOS E CRONOGRAMA DAS ATIVIDADES',
    segment: 'ENSINO FUNDAMENTAL I',
    classCode: 'EFUND01MA/TA/TB',
    year,
    bimester: 1,
    months: getDefaultMonthsForBimester(year, 1),
    subtitleNote: DEFAULT_SUBTITLE_NOTE,
    footerMessage: DEFAULT_FOOTER_MESSAGE,
    dates: {
      bimesterStart: '',
      bimesterEnd: '',
      av1Start: '',
      av1End: '',
      av2Start: '',
      av2End: '',
      recStart: '',
      recEnd: '',
      resultDates: [],
      substitutiveDates: [],
      extraHolidays: [],
      ignoredAutoHolidays: [],
    },
    manualOverrides: {},
    page2: createDefaultPage2(),
    subjectPages: createDefaultSubjectPages('ENSINO FUNDAMENTAL I'),
    releaseMode: 'auto',
    allowedProfessorIds: [],
    status: 'rascunho',
  };
}

export function renderSkeletonEditorView(
  container,
  { document: initialDoc, settings, onBack, onSaved, showToast, autoPrint = false }
) {
  const doc = structuredClone(initialDoc || createBlankDocument());
  if (!doc.dates) doc.dates = {};
  doc.dates.resultDates = Array.isArray(doc.dates.resultDates) ? doc.dates.resultDates : [];
  doc.dates.substitutiveDates = Array.isArray(doc.dates.substitutiveDates)
    ? doc.dates.substitutiveDates
    : [];
  doc.dates.extraHolidays = Array.isArray(doc.dates.extraHolidays) ? doc.dates.extraHolidays : [];
  doc.dates.ignoredAutoHolidays = Array.isArray(doc.dates.ignoredAutoHolidays)
    ? doc.dates.ignoredAutoHolidays
    : [];
  if (!doc.manualOverrides) doc.manualOverrides = {};
  if (!doc.releaseMode) doc.releaseMode = 'auto';
  if (!Array.isArray(doc.allowedProfessorIds)) doc.allowedProfessorIds = [];
  doc.months = resolveDisplayedMonths(doc);
  ensurePage2(doc);
  ensureSubjectPages(doc);

  let activeStep = autoPrint ? 'all' : 'page1'; // 'page1' | 'page2' | 'page3' | 'all'
  let subStepP1 = 1; // 1..6
  let subStepP2 = 1; // 1..5
  let subStepP3 = 1; // 1..2
  let activeSubjectPageId = doc.subjectPages[0]?.id || null;
  let activeBrush = null;
  let previewZoom = 0.82;
  let textsUnlockedP1 = false;
  let textsUnlockedP2 = false;
  let isSaving = false;
  let syncingHolidays = false;
  let allProfessors = [];

  const P1_STEPS = [
    'Bimestre e Turmas',
    'Meses',
    'Datas Avaliativas',
    'Feriados e Recessos',
    'Ajuste Manual',
    'Dizeres',
  ];

  const P2_STEPS = [
    'Disciplinas AV.2/REC.',
    'Datas AV.2',
    'Datas REC.',
    'Status AV.1',
    'Orientações Padrão',
  ];

  const P3_STEPS = [
    'Escolher Disciplina',
    'Estrutura e Valores',
  ];

  function renderSubStepNav(current, labels) {
    return `
      <div class="substep-nav-card">
        <div class="substep-nav-meta">
          <span class="substep-counter">Passo ${current} de ${labels.length}</span>
          <strong class="substep-current-name">${escapeHtml(labels[current - 1] || '')}</strong>
        </div>
        <div class="substep-dots-row">
          ${labels
            .map(
              (lbl, idx) => `
            <button
              type="button"
              class="substep-dot ${current === idx + 1 ? 'active' : idx + 1 < current ? 'done' : ''}"
              data-substep="${idx + 1}"
              title="${escapeHtml(lbl)}"
            >
              ${idx + 1}
            </button>
          `
            )
            .join('')}
        </div>
      </div>
    `;
  }

  function renderSubStepFooter({ current, total, finishId, finishLabel, backStepId, backStepLabel }) {
    const prevBtn =
      current > 1
        ? `<button type="button" class="btn btn-outline" id="btn-sub-prev">← Anterior</button>`
        : backStepId
          ? `<button type="button" class="btn btn-outline" id="${backStepId}">${escapeHtml(backStepLabel)}</button>`
          : `<span></span>`;

    const nextBtn =
      current < total
        ? `<button type="button" class="btn btn-primary" id="btn-sub-next">Próximo →</button>`
        : `<button type="button" class="btn btn-primary" id="${finishId}">${escapeHtml(finishLabel)}</button>`;

    return `
      <div class="step-footer-cta step-footer-pair">
        ${prevBtn}
        ${nextBtn}
      </div>
    `;
  }

  async function loadProfessorsForRelease() {
    try {
      const res = await api.listUsers();
      allProfessors = (res.users || []).filter((u) => u.role === 'professor' && u.active);
      if (activeStep === 'page1' || activeStep === 'all') {
        renderFull();
      }
    } catch {
      // ignora silenciosamente se não puder listar
    }
  }

  function getMatchedProfessors() {
    return allProfessors.filter((p) =>
      doesProfessorMatchDocumentClass(p.classes || [], doc.classCode || '')
    );
  }

  async function ensureOnlineHolidaysForDisplayedYears(forceRefresh = false) {
    const years = [...new Set([Number(doc.year), ...doc.months.map((m) => Number(m.year))])];
    const toFetch = forceRefresh
      ? years
      : years.filter((y) => !hasOnlineHolidays(y));
    if (toFetch.length === 0) return;

    syncingHolidays = true;
    try {
      for (const y of toFetch) {
        const res = await api.getHolidays(y, forceRefresh);
        if (res?.holidays) {
          setOnlineHolidaysForYear(y, res.holidays, res.source);
        }
      }
      if (forceRefresh) {
        showToast(`Feriados de ${doc.year} sincronizados com sucesso!`, 'success');
      }
    } catch {
      if (forceRefresh) {
        showToast('Sem conexão com BrasilAPI; usando cálculo local de feriados.', 'info');
      }
    } finally {
      syncingHolidays = false;
      renderFull();
    }
  }

  function getRelevantAutoHolidays() {
    const years = new Set([Number(doc.year), ...doc.months.map((m) => Number(m.year))]);
    const monthKeys = new Set(
      doc.months.map((m) => `${m.year}-${String(m.month).padStart(2, '0')}`)
    );
    const list = [];
    for (const y of years) {
      for (const h of getBrazilianHolidays(y)) {
        if (monthKeys.has(h.date.slice(0, 7))) {
          list.push(h);
        }
      }
    }
    return list.sort((a, b) => a.date.localeCompare(b.date));
  }

  function getRangeWeekdaysFromPage1(categoryKey) {
    const { statusMap } = computeDateStatusMap(doc);
    const list = [];
    for (const [iso, info] of statusMap.entries()) {
      if (info.category === categoryKey) list.push(iso);
    }
    return list.sort();
  }

  function updatePreviewOnly() {
    const previewEl = container.querySelector('#a4-live-preview');
    if (!previewEl) return;

    if (activeStep === 'page1') {
      previewEl.innerHTML = renderPage1Html(doc, settings, {
        interactive: Boolean(activeBrush),
      });
    } else if (activeStep === 'page2') {
      previewEl.innerHTML = renderPage2Html(doc, settings);
    } else if (activeStep === 'page3') {
      const sp =
        doc.subjectPages.find((s) => s.id === activeSubjectPageId) ||
        doc.subjectPages[0] ||
        null;
      previewEl.innerHTML = sp
        ? renderSubjectPageHtml(doc, sp, settings)
        : `<div class="empty-state"><h3>Nenhuma disciplina adicionada</h3><p>Adicione uma disciplina no painel à esquerda.</p></div>`;
    } else {
      previewEl.innerHTML = renderFullDocumentHtml(doc, settings, {
        interactive: false,
      });
    }

    previewEl.querySelectorAll('.pdf-page-a4').forEach((sheet) => {
      sheet.style.zoom = String(previewZoom);
    });

    if (activeStep === 'page1') {
      bindPreviewClicks();
    }
  }

  function bindPreviewClicks() {
    if (!activeBrush) return;
    const previewEl = container.querySelector('#a4-live-preview');
    if (!previewEl) return;
    previewEl.querySelectorAll('.pdf-cal-day[data-iso]').forEach((cell) => {
      cell.addEventListener('click', () => {
        const iso = cell.dataset.iso;
        if (!iso) return;
        if (doc.manualOverrides[iso] === activeBrush) {
          delete doc.manualOverrides[iso];
        } else {
          doc.manualOverrides[iso] = activeBrush;
        }
        updatePreviewOnly();
        updateManualCountBadge();
      });
    });
  }

  function updateManualCountBadge() {
    const badge = container.querySelector('#manual-overrides-count');
    if (!badge) return;
    const count = Object.keys(doc.manualOverrides || {}).length;
    badge.textContent = count > 0 ? `${count} ajuste(s) manual(is)` : 'Nenhum ajuste manual';
  }

  function renderChips(list, fieldKey) {
    if (!list.length) {
      return `<span class="muted-small">Nenhuma data adicionada</span>`;
    }
    return list
      .map(
        (iso) => `
      <span class="date-chip">
        ${formatIsoToBr(iso)}
        <button type="button" class="date-chip-remove" data-field="${fieldKey}" data-iso="${iso}" title="Remover">&times;</button>
      </span>
    `
      )
      .join('');
  }

  async function saveDocument(silent = false) {
    if (!doc.classCode.trim()) {
      showToast('Informe o código da turma/série (ex: EFUND01MA/TA/TB).', 'error');
      activeStep = 'page1';
      renderFull();
      container.querySelector('#field-class-code')?.focus();
      return false;
    }

    isSaving = true;
    const saveBtn = container.querySelector('#btn-editor-save');
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = 'Salvando...';
    }

    try {
      let res;
      if (doc.id) {
        res = await api.updateDocument(doc.id, doc);
      } else {
        res = await api.createDocument(doc);
        doc.id = res.document.id;
      }
      if (!silent) {
        showToast('Esqueleto salvo com sucesso (Páginas 1 e 2)!', 'success');
      }
      await onSaved(res.document);
      return true;
    } catch (err) {
      showToast(err.message || 'Erro ao salvar esqueleto.', 'error');
      return false;
    } finally {
      isSaving = false;
      const btn = container.querySelector('#btn-editor-save');
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Salvar Esqueleto';
      }
    }
  }

  function renderPage1Sidebar() {
    const autoHolidays = getRelevantAutoHolidays();
    const ignoredSet = new Set(doc.dates.ignoredAutoHolidays || []);
    const manualCount = Object.keys(doc.manualOverrides || {}).length;
    const currentSegment = SEGMENT_PRESETS.includes(doc.segment)
      ? doc.segment
      : SEGMENT_PRESETS[0];
    const filteredGrades = getGradesForSegment(currentSegment);
    const parsedClass = parseGroupedClassCode(doc.classCode);
    const sourceLabel =
      getHolidaySource(doc.year) === 'brasilapi-online'
        ? 'BrasilAPI (Online)'
        : getHolidaySource(doc.year) === 'cache-brasilapi'
          ? 'BrasilAPI (Cache)'
          : 'Cálculo Local';

    return `
      ${renderSubStepNav(subStepP1, P1_STEPS)}

      ${
        subStepP1 === 1
          ? `
      <!-- BLOCO 1: IDENTIFICAÇÃO E BIMESTRE -->
      <section class="panel-section">
        <h3 class="panel-heading">1. Bimestre e Identificação</h3>
        <div class="form-group">
          <label>Ano Letivo</label>
          <input type="number" id="field-year" min="2024" max="2035" value="${doc.year}" />
        </div>

        <div class="form-group">
          <label>Bimestre</label>
          <div class="choice-boxes-row choice-cols-4" role="radiogroup" aria-label="Bimestre">
            ${[1, 2, 3, 4]
              .map((b) => {
                const checked = Number(doc.bimester) === b;
                return `
                  <label class="choice-box ${checked ? 'selected' : ''}">
                    <input type="checkbox" class="chk-bimester" value="${b}" ${checked ? 'checked' : ''} />
                    <span>${b}º Bim</span>
                  </label>
                `;
              })
              .join('')}
          </div>
        </div>

        <div class="form-group">
          <label>Segmento</label>
          <select id="field-segment-preset">
            ${SEGMENT_PRESETS.map(
              (s) => `<option value="${s}" ${currentSegment === s ? 'selected' : ''}>${s}</option>`
            ).join('')}
          </select>
        </div>

        <div class="form-group">
          <label>Definir turmas</label>
          <div class="class-builder-box">
            <select id="builder-grade-prefix" class="input-control">
              ${filteredGrades
                .map(
                  (g) =>
                    `<option value="${g.prefix}" ${parsedClass.prefix === g.prefix ? 'selected' : ''}>${escapeHtml(g.label)} — ${g.prefix}</option>`
                )
                .join('')}
            </select>
            <div class="turno-checks-row">
              ${TURNO_CODES.map((t) => {
                const checked = parsedClass.turnos.includes(t);
                return `
                  <label class="turno-check-pill">
                    <input type="checkbox" class="chk-builder-turno" value="${t}" ${checked ? 'checked' : ''} />
                    <span>${t}</span>
                  </label>
                `;
              }).join('')}
            </div>
          </div>
        </div>

        <div class="form-group">
          <label>Código da Turma no Título</label>
          <input
            type="text"
            id="field-class-code"
            value="${escapeHtml(doc.classCode)}"
            placeholder="Ex: EFUND01MA/TA/TB"
          />
        </div>

        <div class="form-group">
          <label>Status do Esqueleto</label>
          <div class="choice-boxes-row choice-cols-2" role="radiogroup" aria-label="Status do Esqueleto">
            <label class="choice-box ${doc.status !== 'publicado' ? 'selected' : ''}">
              <input type="checkbox" class="chk-doc-status" value="rascunho" ${doc.status !== 'publicado' ? 'checked' : ''} />
              <span>Rascunho (TI e Coordenação)</span>
            </label>
            <label class="choice-box ${doc.status === 'publicado' ? 'selected' : ''}">
              <input type="checkbox" class="chk-doc-status" value="publicado" ${doc.status === 'publicado' ? 'checked' : ''} />
              <span>Publicado (Professores)</span>
            </label>
          </div>
        </div>
      </section>
      `
          : ''
      }

      ${
        subStepP1 === 2
          ? `
      <!-- BLOCO 2: MESES NO CALENDÁRIO -->
      <section class="panel-section">
        <div class="panel-heading-row">
          <h3 class="panel-heading">2. Meses do Calendário</h3>
          ${
            doc.months.length < 4
              ? `<button type="button" class="btn btn-ghost btn-xs" id="btn-add-month">+ Mês</button>`
              : ''
          }
        </div>
        <div class="months-selector-list">
          ${doc.months
            .map(
              (m, idx) => `
            <div class="month-selector-row" data-idx="${idx}">
              <select class="month-select-m" data-idx="${idx}">
                ${MONTH_NAMES_PT.map(
                  (name, mi) =>
                    `<option value="${mi + 1}" ${m.month === mi + 1 ? 'selected' : ''}>${name}</option>`
                ).join('')}
              </select>
              <input type="number" class="month-select-y" data-idx="${idx}" value="${m.year}" min="2024" max="2035" />
              ${
                doc.months.length > 1
                  ? `<button type="button" class="btn-icon-remove" data-remove-month="${idx}" title="Remover mês">&times;</button>`
                  : ''
              }
            </div>
          `
            )
            .join('')}
        </div>
      </section>
      `
          : ''
      }

      ${
        subStepP1 === 3
          ? `
      <!-- BLOCO 3: DATAS DO CRONOGRAMA -->
      <section class="panel-section">
        <h3 class="panel-heading">3. Datas do Bimestre e Avaliações</h3>

        <div class="date-block">
          <div class="date-block-title">
            <span class="swatch-dot" style="background:#8080D8;"></span>
            Início e término do bimestre
          </div>
          <div class="grid-2">
            <div class="form-group">
              <label>Início</label>
              <input type="date" id="date-bim-start" value="${escapeHtml(doc.dates.bimesterStart || '')}" />
            </div>
            <div class="form-group">
              <label>Término</label>
              <input type="date" id="date-bim-end" value="${escapeHtml(doc.dates.bimesterEnd || '')}" />
            </div>
          </div>
        </div>

        <div class="date-block">
          <div class="date-block-title">
            <span class="swatch-dot" style="background:#A8D08D;"></span>
            Semana de AV1 (atividades em sala de aula)
          </div>
          <div class="grid-2">
            <div class="form-group">
              <label>De</label>
              <input type="date" id="date-av1-start" value="${escapeHtml(doc.dates.av1Start || '')}" />
            </div>
            <div class="form-group">
              <label>Até</label>
              <input type="date" id="date-av1-end" value="${escapeHtml(doc.dates.av1End || '')}" />
            </div>
          </div>
        </div>

        <div class="date-block">
          <div class="date-block-title">
            <span class="swatch-dot" style="background:#FFC000;"></span>
            Semana de AV2
          </div>
          <div class="grid-2">
            <div class="form-group">
              <label>De</label>
              <input type="date" id="date-av2-start" value="${escapeHtml(doc.dates.av2Start || '')}" />
            </div>
            <div class="form-group">
              <label>Até</label>
              <input type="date" id="date-av2-end" value="${escapeHtml(doc.dates.av2End || '')}" />
            </div>
          </div>
        </div>

        <div class="date-block">
          <div class="date-block-title">
            <span class="swatch-dot" style="background:#F8CBAD;"></span>
            Semana de Recuperação Única
          </div>
          <div class="grid-2">
            <div class="form-group">
              <label>De</label>
              <input type="date" id="date-rec-start" value="${escapeHtml(doc.dates.recStart || '')}" />
            </div>
            <div class="form-group">
              <label>Até</label>
              <input type="date" id="date-rec-end" value="${escapeHtml(doc.dates.recEnd || '')}" />
            </div>
          </div>
          <small class="help-text">Fins de semana e feriados são pulados automaticamente.</small>
        </div>

        <div class="date-block">
          <div class="date-block-title">
            <span class="swatch-dot" style="background:#FFFF00;"></span>
            Divulgação Resultado Final
          </div>
          <div class="add-date-row">
            <input type="date" id="input-add-result" />
            <button type="button" class="btn btn-outline btn-xs" id="btn-add-result">Adicionar</button>
          </div>
          <div class="date-chips-wrap" id="chips-resultDates">
            ${renderChips(doc.dates.resultDates, 'resultDates')}
          </div>
        </div>

        <div class="date-block">
          <div class="date-block-title">
            <span class="swatch-dot" style="background:#D56FD5;"></span>
            Provas Substitutivas (agendamento SOE)
          </div>
          <div class="add-date-row">
            <input type="date" id="input-add-sub" />
            <button type="button" class="btn btn-outline btn-xs" id="btn-add-sub">Adicionar</button>
          </div>
          <div class="date-chips-wrap" id="chips-substitutiveDates">
            ${renderChips(doc.dates.substitutiveDates, 'substitutiveDates')}
          </div>
        </div>
      </section>
      `
          : ''
      }

      ${
        subStepP1 === 4
          ? `
      <!-- BLOCO 4: FERIADOS AUTOMÁTICOS ONLINE + RECESSOS -->
      <section class="panel-section">
        <div class="panel-heading-row">
          <h3 class="panel-heading">4. Feriados (${doc.year}) & Recessos</h3>
          <button type="button" class="btn btn-outline btn-xs" id="btn-sync-holidays" ${syncingHolidays ? 'disabled' : ''}>
            ${syncingHolidays ? 'Buscando...' : 'Sincronizar Online'}
          </button>
        </div>
        <p class="help-text">
          Fonte: <strong>${sourceLabel}</strong> + Estadual SP (09/07) + Guarujá (15/01).
        </p>
        <div class="holidays-auto-list">
          ${
            autoHolidays.length === 0
              ? `<div class="muted-small">Nenhum feriado oficial nos meses selecionados.</div>`
              : autoHolidays
                  .map((h) => {
                    const checked = !ignoredSet.has(h.date);
                    return `
                  <label class="holiday-check-item">
                    <input type="checkbox" class="chk-auto-holiday" value="${h.date}" ${checked ? 'checked' : ''} />
                    <span>
                      <strong>${formatIsoToBr(h.date)}</strong> — ${escapeHtml(h.name)}
                    </span>
                  </label>
                `;
                  })
                  .join('')
          }
        </div>

        <div class="date-block" style="margin-top:10px;">
          <div class="date-block-title">
            <span class="swatch-dot" style="background:#FF0000;"></span>
            Adicionar Recesso ou Emenda Escolar
          </div>
          <div class="add-date-row">
            <input type="date" id="input-add-holiday" />
            <button type="button" class="btn btn-outline btn-xs" id="btn-add-holiday">Adicionar</button>
          </div>
          <div class="date-chips-wrap" id="chips-extraHolidays">
            ${renderChips(doc.dates.extraHolidays, 'extraHolidays')}
          </div>
        </div>
      </section>
      `
          : ''
      }

      ${
        subStepP1 === 5
          ? `
      <!-- BLOCO 5: PINCEL MANUAL -->
      <section class="panel-section">
        <div class="panel-heading-row">
          <h3 class="panel-heading">5. Ajuste Manual (Clique no Dia)</h3>
          <button type="button" class="btn btn-ghost btn-xs" id="btn-clear-overrides">Limpar</button>
        </div>
        <div class="brush-palette">
          <button type="button" class="brush-btn ${activeBrush === null ? 'active' : ''}" data-brush="">
            Desativado
          </button>
          ${LEGEND_CATEGORIES.map(
            (cat) => `
            <button
              type="button"
              class="brush-btn ${activeBrush === cat.key ? 'active' : ''}"
              data-brush="${cat.key}"
              title="${escapeHtml(cat.label)}"
            >
              <span class="swatch-dot" style="background:${cat.color};"></span>
              <span>${escapeHtml(cat.label.split('(')[0].trim())}</span>
            </button>
          `
          ).join('')}
          <button type="button" class="brush-btn ${activeBrush === 'clear' ? 'active' : ''}" data-brush="clear">
            <span class="swatch-dot" style="background:#E8ECEF;"></span>
            <span>Apagar dia</span>
          </button>
        </div>
        <div class="muted-small" id="manual-overrides-count" style="margin-top:6px;">
          ${manualCount > 0 ? `${manualCount} ajuste(s) manual(is)` : 'Nenhum ajuste manual'}
        </div>
      </section>
      `
          : ''
      }

      ${
        subStepP1 === 6
          ? `
      <!-- BLOCO 6: DIZERES PÁGINA 1 -->
      <section class="panel-section">
        <div class="panel-heading-row">
          <h3 class="panel-heading">6. Dizeres da Página 1</h3>
          <button type="button" class="btn btn-ghost btn-xs" id="btn-toggle-texts-p1">
            ${textsUnlockedP1 ? 'Travar' : 'Destravar'}
          </button>
        </div>
        <div class="form-group">
          <label>Aviso em destaque amarelo</label>
          <input
            type="text"
            id="field-subtitle-note"
            value="${escapeHtml(doc.subtitleNote || DEFAULT_SUBTITLE_NOTE)}"
            ${textsUnlockedP1 ? '' : 'disabled'}
          />
        </div>
        <div class="form-group">
          <label>Dizeres após a legenda (famílias)</label>
          <textarea
            id="field-footer-message"
            rows="4"
            ${textsUnlockedP1 ? '' : 'disabled'}
          >${escapeHtml(doc.footerMessage || DEFAULT_FOOTER_MESSAGE)}</textarea>
        </div>
        ${
          textsUnlockedP1
            ? `<button type="button" class="btn btn-ghost btn-xs" id="btn-restore-texts-p1">Restaurar textos originais</button>`
            : ''
        }
      </section>
      `
          : ''
      }

      ${renderSubStepFooter({
        current: subStepP1,
        total: P1_STEPS.length,
        finishId: 'btn-goto-page2',
        finishLabel: 'Datas das Avaliações →',
      })}
    `;
  }

  function renderPage2Sidebar() {
    const p2 = ensurePage2(doc);

    return `
      ${renderSubStepNav(subStepP2, P2_STEPS)}

      ${
        subStepP2 === 1
          ? `
      <!-- BLOCO 1: DISCIPLINAS DAS TABELAS AV2 / REC -->
      <section class="panel-section">
        <h3 class="panel-heading">1. Disciplinas da AV.2 e REC.</h3>
        <p class="help-text">
          Defina as disciplinas que compõem os calendários de <strong>AV.2</strong> e <strong>REC.</strong>.
          (Padrão: Língua Portuguesa, Geografia, História, Ciências e Matemática).
        </p>

        <div class="subject-chips-list">
          ${p2.columns
            .map(
              (col, idx) => `
            <span class="subject-pill">
              ${escapeHtml(col)}
              ${
                p2.columns.length > 1
                  ? `<button type="button" class="date-chip-remove" data-remove-p2-col="${idx}" title="Remover disciplina">&times;</button>`
                  : ''
              }
            </span>
          `
            )
            .join('')}
        </div>

        <div class="add-date-row" style="margin-top:8px;">
          <select id="select-add-p2-col" class="input-control">
            <option value="">-- Selecione uma disciplina para adicionar --</option>
            ${getSubjectSuggestionsForSegment(doc.segment)
              .filter((s) => !p2.columns.some((c) => normalizeSubjectKey(c) === normalizeSubjectKey(s)))
              .map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`)
              .join('')}
          </select>
          <button type="button" class="btn btn-outline btn-xs" id="btn-add-p2-col">+ Matéria</button>
        </div>
      </section>
      `
          : ''
      }

      ${
        subStepP2 === 2
          ? `
      <!-- BLOCO 2: AV.2 (COORDENAÇÃO) -->
      <section class="panel-section">
        <div class="panel-heading-row">
          <h3 class="panel-heading">2. Calendário Organizacional – AV.2</h3>
          <button type="button" class="btn btn-outline btn-xs" id="btn-autofill-av2" title="Puxa os dias úteis da Semana de AV2 da Página 1">
            Puxar da Pág. 1
          </button>
        </div>
        <p class="help-text">
          Definido pela Coordenação: selecione apenas a data de cada disciplina.
        </p>

        <div class="coord-schedule-list">
          ${p2.columns
            .map((subj) => {
              const cell = p2.av2[subj] || { date: '', customText: '' };
              return `
              <div class="coord-schedule-row">
                <label class="coord-subj-label">${escapeHtml(subj)}</label>
                <div class="coord-date-inputs">
                  <input
                    type="date"
                    class="input-av2-date"
                    data-subject="${escapeHtml(subj)}"
                    value="${escapeHtml(cell.date || '')}"
                  />
                  <input
                    type="text"
                    class="input-av2-text"
                    data-subject="${escapeHtml(subj)}"
                    value="${escapeHtml(cell.customText || '')}"
                    placeholder="Ou texto livre (ex: 19/11 e 20/11)"
                  />
                </div>
              </div>
            `;
            })
            .join('')}
        </div>
      </section>
      `
          : ''
      }

      ${
        subStepP2 === 3
          ? `
      <!-- BLOCO 3: REC. (COORDENAÇÃO) -->
      <section class="panel-section">
        <div class="panel-heading-row">
          <h3 class="panel-heading">3. Calendário Organizacional – REC.</h3>
          <button type="button" class="btn btn-outline btn-xs" id="btn-autofill-rec" title="Puxa os dias úteis da Semana de Recuperação da Página 1">
            Puxar da Pág. 1
          </button>
        </div>
        <p class="help-text">
          Definido pela Coordenação: selecione a data de Recuperação Única de cada disciplina.
        </p>

        <div class="coord-schedule-list">
          ${p2.columns
            .map((subj) => {
              const cell = p2.rec[subj] || { date: '', customText: '' };
              return `
              <div class="coord-schedule-row">
                <label class="coord-subj-label">${escapeHtml(subj)}</label>
                <div class="coord-date-inputs">
                  <input
                    type="date"
                    class="input-rec-date"
                    data-subject="${escapeHtml(subj)}"
                    value="${escapeHtml(cell.date || '')}"
                  />
                  <input
                    type="text"
                    class="input-rec-text"
                    data-subject="${escapeHtml(subj)}"
                    value="${escapeHtml(cell.customText || '')}"
                    placeholder="Ou texto livre"
                  />
                </div>
              </div>
            `;
            })
            .join('')}
        </div>
      </section>
      `
          : ''
      }

      ${
        subStepP2 === 4
          ? `
      <!-- BLOCO 4: STATUS DA AV.1 (PROFESSORES) -->
      <section class="panel-section">
        <h3 class="panel-heading">4. Calendário Organizacional – AV.1 (Professores)</h3>
        <p class="help-text">
          A AV.1 é preenchida pelos <strong>Professores</strong> (Regentes ou Especialistas) após a publicação do esqueleto.
          Abaixo está o status atual de preenchimento:
        </p>
        <div class="av1-status-summary">
          ${(p2.av1 || [])
            .map((item) => {
              const hasEntries = Array.isArray(item.entries) && item.entries.length > 0;
              const previewTxt = hasEntries
                ? item.entries
                    .map((e) => `${e.series ? `${e.series}: ` : ''}${formatEntryDateText(e)}`)
                    .join(' | ')
                : 'Aguardando professor';
              return `
              <div class="av1-status-item">
                <div>
                  <strong>${escapeHtml(item.subject)}</strong>
                  <div class="muted-small">${escapeHtml(previewTxt)}</div>
                </div>
                <span class="badge ${hasEntries ? 'badge-success' : 'badge-draft'}">
                  ${hasEntries ? 'Preenchido' : 'Pendente'}
                </span>
              </div>
            `;
            })
            .join('')}
        </div>
      </section>
      `
          : ''
      }

      ${
        subStepP2 === 5
          ? `
      <!-- BLOCO 5: TEXTOS PADRÃO DA PÁGINA 2 -->
      <section class="panel-section">
        <div class="panel-heading-row">
          <h3 class="panel-heading">5. Orientações Padrão (Página 2)</h3>
          <button type="button" class="btn btn-ghost btn-xs" id="btn-toggle-texts-p2">
            ${textsUnlockedP2 ? 'Travar' : 'Destravar'}
          </button>
        </div>
        <p class="help-text">
          Use <code>==texto==</code> para manter o marca-texto amarelo oficial.
        </p>

        <div class="form-group">
          <label>Produtividades</label>
          <textarea id="p2-prod-text" rows="4" ${textsUnlockedP2 ? '' : 'disabled'}>${escapeHtml(p2.productivityText)}</textarea>
        </div>
        <div class="form-group">
          <label>Recuperação Única (Parágrafo 1)</label>
          <textarea id="p2-rec-p1" rows="3" ${textsUnlockedP2 ? '' : 'disabled'}>${escapeHtml(p2.recoveryParagraph1)}</textarea>
        </div>
        <div class="form-group">
          <label>Recuperação Única (Parágrafo 2)</label>
          <textarea id="p2-rec-p2" rows="2" ${textsUnlockedP2 ? '' : 'disabled'}>${escapeHtml(p2.recoveryParagraph2)}</textarea>
        </div>
        <div class="form-group">
          <label>Tópicos de Recuperação (1 por linha)</label>
          <textarea id="p2-rec-bullets" rows="2" ${textsUnlockedP2 ? '' : 'disabled'}>${escapeHtml((p2.recoveryBullets || []).join('\n'))}</textarea>
        </div>
        ${
          textsUnlockedP2
            ? `<button type="button" class="btn btn-ghost btn-xs" id="btn-restore-texts-p2">Restaurar textos originais do PDF</button>`
            : ''
        }
      </section>
      `
          : ''
      }

      ${renderSubStepFooter({
        current: subStepP2,
        total: P2_STEPS.length,
        backStepId: 'btn-back-page1',
        backStepLabel: '← Calendário',
        finishId: 'btn-goto-page3',
        finishLabel: 'Ir para Disciplinas →',
      })}
    `;
  }

  function renderPage3Sidebar() {
    const pages = ensureSubjectPages(doc);
    let currentSp = pages.find((s) => s.id === activeSubjectPageId) || pages[0] || null;
    if (currentSp) activeSubjectPageId = currentSp.id;

    const availableToAdd = getSubjectSuggestionsForSegment(doc.segment).filter(
      (s) => !pages.some((p) => normalizeSubjectKey(p.subject) === normalizeSubjectKey(s))
    );

    return `
      ${renderSubStepNav(subStepP3, P3_STEPS)}

      ${
        subStepP3 === 1
          ? `
      <section class="panel-section">
        <h3 class="panel-heading">1. Disciplinas do Documento (${pages.length})</h3>
        <p class="help-text">
          Escolha a disciplina na caixa abaixo para montar os blocos (<strong>AV.1, AV.2, PRODUTIVIDADE, REDAÇÃO</strong>) e definir os <strong>valores</strong> (máx. 10,0).
        </p>

        <div class="form-group">
          <label>Disciplina Selecionada</label>
          <div class="add-date-row">
            <select id="select-current-sp" class="input-control">
              ${pages
                .map(
                  (sp, idx) =>
                    `<option value="${escapeHtml(sp.id)}" ${currentSp?.id === sp.id ? 'selected' : ''}>${idx + 1}. ${escapeHtml(sp.subject)} (${(sp.blocks || []).length} bloco(s))</option>`
                )
                .join('')}
            </select>
            ${
              currentSp
                ? `<button type="button" class="btn btn-danger-ghost btn-xs" id="btn-remove-current-sp" title="Remover disciplina selecionada">Remover</button>`
                : ''
            }
          </div>
        </div>

        ${
          availableToAdd.length > 0
            ? `
          <div class="form-group" style="margin-bottom:0;">
            <label>Adicionar nova disciplina</label>
            <div class="add-date-row">
              <select id="select-add-sp-subject" class="input-control">
                <option value="">-- Selecione para adicionar --</option>
                ${availableToAdd
                  .map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`)
                  .join('')}
              </select>
              <button type="button" class="btn btn-outline btn-xs" id="btn-add-sp-subject">+ Disciplina</button>
            </div>
          </div>
        `
            : `<div class="muted-small">Todas as disciplinas do segmento já estão no documento.</div>`
        }
      </section>
      `
          : ''
      }

      ${
        subStepP3 === 2 && currentSp
          ? `
        <section class="panel-section">
          <div class="panel-heading-row">
            <h3 class="panel-heading">2. Estrutura — ${escapeHtml(currentSp.subject)}</h3>
          </div>

          <div class="inline-helper-row">
            <button type="button" class="btn btn-ghost btn-xs" id="btn-preset-base">Modelo Base (AV1/AV2/Prod)</button>
            <button type="button" class="btn btn-ghost btn-xs" id="btn-preset-continua">Modelo Contínua (Prod)</button>
          </div>

          <div class="form-group">
            <label>Blocos na coluna vertical azul (clique para ativar/desativar):</label>
            <div class="block-add-buttons">
              ${BLOCK_TYPES.map((t) => {
                const active = (currentSp.blocks || []).some((b) => b.type === t);
                return `
                  <button
                    type="button"
                    class="block-toggle-btn ${active ? 'selected' : ''}"
                    data-toggle-block="${escapeHtml(t)}"
                    aria-pressed="${active ? 'true' : 'false'}"
                  >
                    <span class="block-toggle-check">${active ? '✓' : '+'}</span>
                    <span>${escapeHtml(t)}</span>
                  </button>
                `;
              }).join('')}
            </div>
          </div>

          <div class="form-group">
            <label>Rodapé de Recuperação da Disciplina</label>
            <select id="select-sp-recovery">
              <option value="unica" ${currentSp.recoveryType !== 'continua' ? 'selected' : ''}>
                Recuperação Única (puxa data REC. da Pág. 2: ${escapeHtml(resolvePage2DateForSubject(doc, currentSp.subject, 'REC') || 'vazio')})
              </option>
              <option value="continua" ${currentSp.recoveryType === 'continua' ? 'selected' : ''}>
                CONTÍNUA — As atividades de recuperação acontecerão durante as aulas
              </option>
            </select>
          </div>

          <div class="sp-blocks-editor">
            ${(currentSp.blocks || [])
              .map((blk, bIdx) => {
                const isAv1 = blk.type === 'AV.1';
                const isAv2 = blk.type === 'AV.2';
                const autoDate = isAv1
                  ? resolvePage2DateForSubject(doc, currentSp.subject, 'AV.1')
                  : isAv2
                    ? resolvePage2DateForSubject(doc, currentSp.subject, 'AV.2')
                    : '';

                return `
                  <div class="sp-block-card" data-blk-idx="${bIdx}">
                    <div class="sp-block-head">
                      <span class="badge badge-bimester">${escapeHtml(blk.type)}</span>
                      <div class="header-actions-group">
                        ${
                          !isAv1 && !isAv2
                            ? `<button type="button" class="btn btn-outline btn-xs" data-split-block="${bIdx}" title="Dividir nota em mais de uma atividade">+ Dividir Nota</button>`
                            : ''
                        }
                        <button type="button" class="btn-icon-remove" data-remove-block="${bIdx}" title="Remover bloco">&times;</button>
                      </div>
                    </div>

                    ${
                      isAv1 || isAv2
                        ? `<div class="muted-small" style="margin-bottom:6px;">
                             Data puxada da Página 2 (${blk.type}): <strong>${escapeHtml(autoDate.replace(/\n+/g, ' / ') || 'Ainda não preenchida na Pág. 2')}</strong>
                           </div>`
                        : `<div class="muted-small" style="margin-bottom:6px;">
                             Datas, objeto e critério serão preenchidos pelo professor; você define os <strong>valores</strong> abaixo.
                           </div>`
                    }

                    ${(blk.items || [])
                      .map(
                        (itm, iIdx) => `
                      <div class="sp-item-row">
                        <div class="sp-item-top">
                          <label>
                            ${blk.items.length > 1 ? `Atividade ${iIdx + 1} — ` : ''}Valor (Coordenação):
                          </label>
                          <div class="header-actions-group">
                            <input
                              type="text"
                              class="inp-sp-value"
                              data-blk="${bIdx}"
                              data-itm="${iIdx}"
                              value="${escapeHtml(itm.value || '')}"
                              placeholder="10,0"
                            />
                            ${
                              blk.items.length > 1
                                ? `<button type="button" class="btn-icon-remove" data-remove-item="${bIdx}:${iIdx}" title="Remover linha">&times;</button>`
                                : ''
                            }
                          </div>
                        </div>

                        ${
                          isAv2
                            ? `<div class="muted-small">Critério AV.2: <strong>Texto padrão oficial travado para professores</strong>.</div>`
                            : ''
                        }

                        <details class="sp-item-details">
                          <summary>Revisar / editar texto do professor</summary>
                          ${
                            !isAv1 && !isAv2
                              ? `<div class="form-group" style="margin-top:6px;">
                                   <label>Data (Produtividade/Redação)</label>
                                   <input type="text" class="inp-sp-date" data-blk="${bIdx}" data-itm="${iIdx}" value="${escapeHtml(itm.dateText || '')}" placeholder="Ex: 18/11 ou 19/10 a 02/12" />
                                 </div>`
                              : ''
                          }
                          <div class="form-group" style="margin-top:6px;">
                            <label>Objeto de Conhecimento (Conteúdo)</label>
                            <textarea rows="2" class="inp-sp-content" data-blk="${bIdx}" data-itm="${iIdx}">${escapeHtml(itm.content || '')}</textarea>
                          </div>
                          <div class="form-group" style="margin-bottom:0;">
                            <label>Critério de Correção ${isAv2 ? '(Padrão AV.2)' : ''}</label>
                            <textarea rows="3" class="inp-sp-criteria" data-blk="${bIdx}" data-itm="${iIdx}">${escapeHtml(isAv2 ? itm.criteria || getAv2StandardCriteria(doc.segment) : itm.criteria || '')}</textarea>
                          </div>
                        </details>
                      </div>
                    `
                      )
                      .join('')}
                  </div>
                `;
              })
              .join('')}
          </div>
        </section>
      `
          : ''
      }

      ${renderSubStepFooter({
        current: subStepP3,
        total: P3_STEPS.length,
        backStepId: 'btn-back-page2',
        backStepLabel: '← Datas das Avaliações',
        finishId: 'btn-goto-all-from-p3',
        finishLabel: 'Visualizar →',
      })}
    `;
  }

  function renderFullDocSidebar() {
    const p2 = ensurePage2(doc);
    const av2Filled = p2.columns.filter((c) => p2.av2?.[c]?.date || p2.av2?.[c]?.customText).length;
    const recFilled = p2.columns.filter((c) => p2.rec?.[c]?.date || p2.rec?.[c]?.customText).length;
    const av1Filled = (p2.av1 || []).filter((c) => c.entries?.length > 0).length;

    return `
      <section class="panel-section">
        <h3 class="panel-heading">Resumo do Esqueleto</h3>
        <div class="summary-checklist">
          <div class="summary-row">
            <span>Turma / Segmento</span>
            <strong>${escapeHtml(doc.classCode || '—')}</strong>
          </div>
          <div class="summary-row">
            <span>Bimestre / Ano</span>
            <strong>${doc.bimester}º Bimestre / ${doc.year}</strong>
          </div>
          <div class="summary-row">
            <span>AV.2 (Coordenação)</span>
            <strong>${av2Filled}/${p2.columns.length} disciplina(s)</strong>
          </div>
          <div class="summary-row">
            <span>REC. (Coordenação)</span>
            <strong>${recFilled}/${p2.columns.length} disciplina(s)</strong>
          </div>
          <div class="summary-row">
            <span>AV.1 (Professores)</span>
            <strong>${av1Filled}/${(p2.av1 || []).length} preenchida(s)</strong>
          </div>
          <div class="summary-row">
            <span>Páginas de Disciplinas</span>
            <strong>${(doc.subjectPages || []).length} disciplina(s)</strong>
          </div>
        </div>
      </section>

      <section class="panel-section">
        <h3 class="panel-heading">Liberação e Acesso dos Professores</h3>
        <p class="help-text">
          O final do título (<code>${escapeHtml(doc.classCode || '—')}</code> → <code>${escapeHtml(expandClassCodes(doc.classCode).join(', ') || '—')}</code>)
          define automaticamente quais professores cadastrados pelo TI podem editar este documento.
        </p>

        <div class="form-group">
          <label>Quem pode acessar e editar este esqueleto?</label>
          <select id="field-release-mode">
            <option value="auto" ${doc.releaseMode !== 'manual' ? 'selected' : ''}>
              Automático pela Nomenclatura da Turma (${getMatchedProfessors().length} professor(es))
            </option>
            <option value="manual" ${doc.releaseMode === 'manual' ? 'selected' : ''}>
              Escolher Professores Manualmente (${(doc.allowedProfessorIds || []).length} selecionado(s))
            </option>
          </select>
        </div>

        ${
          doc.releaseMode === 'manual'
            ? `
          <div class="release-prof-list">
            ${
              allProfessors.length === 0
                ? `<div class="muted-small">Nenhum professor cadastrado ainda.</div>`
                : allProfessors
                    .map((p) => {
                      const checked = (doc.allowedProfessorIds || []).includes(p.id);
                      return `
                    <label class="release-prof-item">
                      <input type="checkbox" class="chk-release-prof" value="${escapeHtml(p.id)}" ${checked ? 'checked' : ''} />
                      <div>
                        <strong>${escapeHtml(p.name)}</strong>
                        <div class="muted-small">
                          ${p.teacherType === 'especialista' ? 'Especialista' : 'Regente'} •
                          ${escapeHtml((p.subjects || []).join(', ') || 'Regência')} •
                          Turmas: <code>${escapeHtml((p.classes || []).join(', ') || '—')}</code>
                        </div>
                      </div>
                    </label>
                  `;
                    })
                    .join('')
            }
          </div>
        `
            : `
          <div class="release-prof-list">
            ${
              getMatchedProfessors().length === 0
                ? `<div class="empty-mini-box">
                     Nenhum professor cadastrado pelo TI possui a turma <code>${escapeHtml(doc.classCode || '—')}</code> ainda.<br/>
                     Peça ao TI para vincular a turma ou troque para <strong>Escolher Professores Manualmente</strong>.
                   </div>`
                : getMatchedProfessors()
                    .map(
                      (p) => `
                  <div class="release-prof-item release-prof-auto">
                    <div>
                      <strong>${escapeHtml(p.name)}</strong>
                      <div class="muted-small">
                        ${p.teacherType === 'especialista' ? 'Especialista' : 'Regente'} •
                        ${escapeHtml((p.subjects || []).join(', ') || 'Regência')} •
                        Turmas: <code>${escapeHtml((p.classes || []).join(', '))}</code>
                      </div>
                    </div>
                  </div>
                `
                    )
                    .join('')
            }
          </div>
        `
        }

        <div class="form-group" style="margin-top:12px;">
          <label>Status do Esqueleto</label>
          <div class="choice-boxes-row choice-cols-2" role="radiogroup" aria-label="Status do Esqueleto">
            <label class="choice-box ${doc.status !== 'publicado' ? 'selected' : ''}">
              <input type="checkbox" class="chk-doc-status-final" value="rascunho" ${doc.status !== 'publicado' ? 'checked' : ''} />
              <span>Rascunho (TI e Coordenação)</span>
            </label>
            <label class="choice-box ${doc.status === 'publicado' ? 'selected' : ''}">
              <input type="checkbox" class="chk-doc-status-final" value="publicado" ${doc.status === 'publicado' ? 'checked' : ''} />
              <span>Publicado (Professores)</span>
            </label>
          </div>
        </div>

        <div class="stack-form" style="gap:8px;margin-top:12px;">
          <button type="button" class="btn btn-primary btn-block" id="btn-save-and-publish">
            Salvar e Publicar para Professores
          </button>
          <button type="button" class="btn btn-secondary btn-block" id="btn-print-full-side">
            Imprimir / Salvar PDF Completo
          </button>
          <div class="step-footer-pair">
            <button type="button" class="btn btn-outline btn-sm" id="btn-edit-p1-again">Calendário</button>
            <button type="button" class="btn btn-outline btn-sm" id="btn-edit-p2-again">Datas das Avaliações</button>
          </div>
          <button type="button" class="btn btn-outline btn-sm btn-block" id="btn-edit-p3-again">
            Disciplinas
          </button>
        </div>
      </section>
    `;
  }

  let lastRenderedStep = null;

  function renderFull() {
    const sameStep = lastRenderedStep === activeStep;
    const prevSidebarScroll = sameStep
      ? container.querySelector('.editor-sidebar')?.scrollTop || 0
      : 0;
    const prevPreviewScroll = sameStep
      ? container.querySelector('.editor-preview-pane')?.scrollTop || 0
      : 0;
    lastRenderedStep = activeStep;

    container.innerHTML = `
      <div class="editor-topbar no-print">
        <div class="editor-topbar-left">
          <button type="button" class="btn btn-ghost btn-sm" id="btn-editor-back">
            ← Voltar
          </button>
          <div class="editor-stepper" role="tablist">
            <button type="button" class="step-pill ${activeStep === 'page1' ? 'active' : ''}" data-step="page1">
              <span class="step-num">1</span> Calendário
            </button>
            <span class="step-arrow">→</span>
            <button type="button" class="step-pill ${activeStep === 'page2' ? 'active' : ''}" data-step="page2">
              <span class="step-num">2</span> Datas das Avaliações
            </button>
            <span class="step-arrow">→</span>
            <button type="button" class="step-pill ${activeStep === 'page3' ? 'active' : ''}" data-step="page3">
              <span class="step-num">3</span> Disciplinas
            </button>
            <span class="step-arrow">→</span>
            <button type="button" class="step-pill ${activeStep === 'all' ? 'active' : ''}" data-step="all">
              <span class="step-num">4</span> Visualizar
            </button>
          </div>
        </div>
        <div class="editor-topbar-actions">
          <div class="zoom-group">
            <button type="button" class="btn btn-ghost btn-xs ${previewZoom === 0.7 ? 'active-zoom' : ''}" data-zoom="0.7">70%</button>
            <button type="button" class="btn btn-ghost btn-xs ${previewZoom === 0.82 ? 'active-zoom' : ''}" data-zoom="0.82">82%</button>
            <button type="button" class="btn btn-ghost btn-xs ${previewZoom === 1 ? 'active-zoom' : ''}" data-zoom="1">100%</button>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="btn-editor-print">
            Imprimir / PDF A4
          </button>
          <button type="button" class="btn btn-primary btn-sm" id="btn-editor-save" ${isSaving ? 'disabled' : ''}>
            ${isSaving ? 'Salvando...' : 'Salvar Esqueleto'}
          </button>
        </div>
      </div>

      <div class="editor-layout">
        <aside class="editor-sidebar no-print">
          ${activeStep === 'page1' ? renderPage1Sidebar() : ''}
          ${activeStep === 'page2' ? renderPage2Sidebar() : ''}
          ${activeStep === 'page3' ? renderPage3Sidebar() : ''}
          ${activeStep === 'all' ? renderFullDocSidebar() : ''}
        </aside>

        <section class="editor-preview-pane">
          <div class="preview-status-strip no-print">
            <span>
              ${
                activeStep === 'page1'
                  ? 'Pré-visualização A4 — Página 1 (Calendários e Legenda)'
                  : activeStep === 'page2'
                    ? 'Pré-visualização A4 — Página 2 (Calendário Organizacional AV.1, AV.2, REC. e Orientações)'
                    : activeStep === 'page3'
                      ? 'Pré-visualização A4 — Página da Disciplina selecionada'
                      : `Documento Completo — Pág. 1 + Pág. 2 + ${(doc.subjectPages || []).length} Disciplina(s)`
              }
            </span>
            ${
              activeStep === 'page1' && activeBrush
                ? `<span class="badge badge-warning">Modo Pincel Ativo: clique nos dias do calendário</span>`
                : `<span>${escapeHtml(doc.segment)} ${doc.classCode ? `— ${escapeHtml(doc.classCode)}` : ''}</span>`
            }
          </div>
          <div class="pdf-sheet-wrapper" id="a4-live-preview"></div>
        </section>
      </div>
    `;

    updatePreviewOnly();
    bindTopbarEvents();
    if (activeStep === 'page1') bindPage1Events();
    if (activeStep === 'page2') bindPage2Events();
    if (activeStep === 'page3') bindPage3Events();
    if (activeStep === 'all') bindFullDocEvents();

    if (sameStep) {
      const sb = container.querySelector('.editor-sidebar');
      const pp = container.querySelector('.editor-preview-pane');
      if (sb) sb.scrollTop = prevSidebarScroll;
      if (pp) pp.scrollTop = prevPreviewScroll;
    }
  }

  function bindTopbarEvents() {
    container.querySelector('#btn-editor-back').addEventListener('click', onBack);

    container.querySelectorAll('[data-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeStep = btn.dataset.step;
        activeBrush = null;
        renderFull();
      });
    });

    container.querySelectorAll('[data-zoom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        previewZoom = Number(btn.dataset.zoom);
        container.querySelectorAll('[data-zoom]').forEach((b) => b.classList.remove('active-zoom'));
        btn.classList.add('active-zoom');
        container.querySelectorAll('.pdf-page-a4').forEach((sheet) => {
          sheet.style.zoom = String(previewZoom);
        });
      });
    });

    container.querySelector('#btn-editor-print').addEventListener('click', () => {
      if (activeStep !== 'all') {
        activeStep = 'all';
        renderFull();
        setTimeout(() => window.print(), 120);
      } else {
        window.print();
      }
    });

    container.querySelector('#btn-editor-save').addEventListener('click', () => {
      saveDocument(false);
    });

    container.querySelectorAll('.substep-dot').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = Number(btn.dataset.substep) || 1;
        if (activeStep === 'page1') subStepP1 = target;
        if (activeStep === 'page2') subStepP2 = target;
        if (activeStep === 'page3') subStepP3 = target;
        renderFull();
      });
    });

    container.querySelector('#btn-sub-prev')?.addEventListener('click', () => {
      if (activeStep === 'page1' && subStepP1 > 1) subStepP1 -= 1;
      if (activeStep === 'page2' && subStepP2 > 1) subStepP2 -= 1;
      if (activeStep === 'page3' && subStepP3 > 1) subStepP3 -= 1;
      renderFull();
    });

    container.querySelector('#btn-sub-next')?.addEventListener('click', () => {
      if (activeStep === 'page1' && subStepP1 < P1_STEPS.length) subStepP1 += 1;
      if (activeStep === 'page2' && subStepP2 < P2_STEPS.length) subStepP2 += 1;
      if (activeStep === 'page3' && subStepP3 < P3_STEPS.length) subStepP3 += 1;
      renderFull();
    });
  }

  function bindPage1Events() {
    container.querySelector('#btn-goto-page2')?.addEventListener('click', async () => {
      if (doc.classCode.trim()) {
        await saveDocument(true);
      }
      activeStep = 'page2';
      subStepP2 = 1;
      activeBrush = null;
      renderFull();
      showToast('Agora preencha as datas de AV.2 e REC. na Página 2.', 'info');
    });

    container.querySelector('#field-year')?.addEventListener('change', (e) => {
      const nextYear = Number(e.target.value) || new Date().getFullYear();
      doc.year = nextYear;
      doc.months = getDefaultMonthsForBimester(doc.year, doc.bimester);
      renderFull();
      ensureOnlineHolidaysForDisplayedYears(false);
    });

    container.querySelectorAll('.chk-bimester').forEach((chk) => {
      chk.addEventListener('change', () => {
        doc.bimester = Number(chk.value) || 1;
        doc.months = getDefaultMonthsForBimester(doc.year, doc.bimester);
        renderFull();
      });
    });

    function applyClassBuilder() {
      const prefix = container.querySelector('#builder-grade-prefix')?.value || '';
      const turnos = [...container.querySelectorAll('.chk-builder-turno:checked')].map(
        (c) => c.value
      );
      if (!prefix) return;
      doc.classCode = buildGroupedClassCode(prefix, turnos.length ? turnos : ['MA']);
      renderFull();
    }

    container.querySelector('#builder-grade-prefix')?.addEventListener('change', applyClassBuilder);
    container.querySelectorAll('.chk-builder-turno').forEach((chk) => {
      chk.addEventListener('change', applyClassBuilder);
    });

    container.querySelector('#field-segment-preset')?.addEventListener('change', (e) => {
      doc.segment = e.target.value;
      const validGrades = getGradesForSegment(doc.segment);
      const parsed = parseGroupedClassCode(doc.classCode);
      const stillValid = validGrades.some((g) => g.prefix === parsed.prefix);
      if (!stillValid && validGrades.length > 0) {
        const turnos = parsed.turnos.length > 0 ? parsed.turnos : ['MA'];
        doc.classCode = buildGroupedClassCode(validGrades[0].prefix, turnos);
      }
      renderFull();
    });

    container.querySelector('#field-class-code')?.addEventListener('input', (e) => {
      doc.classCode = e.target.value.toUpperCase();
      updatePreviewOnly();
    });

    container.querySelectorAll('.chk-doc-status').forEach((chk) => {
      chk.addEventListener('change', () => {
        doc.status = chk.value;
        renderFull();
      });
    });

    container.querySelector('#btn-add-month')?.addEventListener('click', () => {
      if (doc.months.length >= 4) return;
      const last = doc.months[doc.months.length - 1] || { year: doc.year, month: 1 };
      let nextM = last.month + 1;
      let nextY = last.year;
      if (nextM > 12) {
        nextM = 1;
        nextY += 1;
      }
      doc.months.push({ year: nextY, month: nextM });
      renderFull();
      ensureOnlineHolidaysForDisplayedYears(false);
    });

    container.querySelectorAll('.month-select-m').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        const idx = Number(sel.dataset.idx);
        doc.months[idx].month = Number(e.target.value);
        renderFull();
      });
    });

    container.querySelectorAll('.month-select-y').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const idx = Number(inp.dataset.idx);
        doc.months[idx].year = Number(e.target.value) || doc.year;
        renderFull();
        ensureOnlineHolidaysForDisplayedYears(false);
      });
    });

    container.querySelectorAll('[data-remove-month]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.removeMonth);
        if (doc.months.length <= 1) return;
        doc.months.splice(idx, 1);
        renderFull();
      });
    });

    const dateBindings = [
      ['#date-bim-start', 'bimesterStart'],
      ['#date-bim-end', 'bimesterEnd'],
      ['#date-av1-start', 'av1Start'],
      ['#date-av1-end', 'av1End'],
      ['#date-av2-start', 'av2Start'],
      ['#date-av2-end', 'av2End'],
      ['#date-rec-start', 'recStart'],
      ['#date-rec-end', 'recEnd'],
    ];

    for (const [selector, key] of dateBindings) {
      container.querySelector(selector)?.addEventListener('change', (e) => {
        doc.dates[key] = e.target.value;
        updatePreviewOnly();
      });
    }

    function bindAddDate(inputSel, btnSel, fieldKey) {
      const inp = container.querySelector(inputSel);
      const btn = container.querySelector(btnSel);
      if (!inp || !btn) return;
      btn.addEventListener('click', () => {
        const val = inp.value;
        if (!val) return;
        if (!doc.dates[fieldKey].includes(val)) {
          doc.dates[fieldKey].push(val);
          doc.dates[fieldKey].sort();
        }
        inp.value = '';
        renderFull();
      });
    }

    bindAddDate('#input-add-result', '#btn-add-result', 'resultDates');
    bindAddDate('#input-add-sub', '#btn-add-sub', 'substitutiveDates');
    bindAddDate('#input-add-holiday', '#btn-add-holiday', 'extraHolidays');

    container.querySelectorAll('.date-chip-remove[data-field]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const field = btn.dataset.field;
        const iso = btn.dataset.iso;
        doc.dates[field] = (doc.dates[field] || []).filter((d) => d !== iso);
        renderFull();
      });
    });

    container.querySelector('#btn-sync-holidays')?.addEventListener('click', () => {
      ensureOnlineHolidaysForDisplayedYears(true);
    });

    container.querySelectorAll('.chk-auto-holiday').forEach((chk) => {
      chk.addEventListener('change', () => {
        const iso = chk.value;
        const set = new Set(doc.dates.ignoredAutoHolidays || []);
        if (chk.checked) set.delete(iso);
        else set.add(iso);
        doc.dates.ignoredAutoHolidays = [...set];
        updatePreviewOnly();
      });
    });

    container.querySelectorAll('.brush-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeBrush = btn.dataset.brush || null;
        renderFull();
      });
    });

    container.querySelector('#btn-clear-overrides')?.addEventListener('click', () => {
      doc.manualOverrides = {};
      renderFull();
      showToast('Ajustes manuais removidos.', 'info');
    });

    container.querySelector('#btn-toggle-texts-p1')?.addEventListener('click', () => {
      textsUnlockedP1 = !textsUnlockedP1;
      renderFull();
    });

    container.querySelector('#field-subtitle-note')?.addEventListener('input', (e) => {
      doc.subtitleNote = e.target.value;
      updatePreviewOnly();
    });

    container.querySelector('#field-footer-message')?.addEventListener('input', (e) => {
      doc.footerMessage = e.target.value;
      updatePreviewOnly();
    });

    container.querySelector('#btn-restore-texts-p1')?.addEventListener('click', () => {
      doc.subtitleNote = DEFAULT_SUBTITLE_NOTE;
      doc.footerMessage = DEFAULT_FOOTER_MESSAGE;
      renderFull();
      showToast('Dizeres da Página 1 restaurados.', 'info');
    });
  }

  function bindPage2Events() {
    const p2 = ensurePage2(doc);

    container.querySelector('#btn-add-p2-col')?.addEventListener('click', () => {
      const sel = container.querySelector('#select-add-p2-col');
      const name = (sel?.value || '').trim();
      if (!name) return;
      if (p2.columns.some((c) => normalizeSubjectKey(c) === normalizeSubjectKey(name))) {
        showToast('Essa disciplina já está na tabela.', 'error');
        return;
      }
      p2.columns.push(name);
      p2.av2[name] = { date: '', customText: '' };
      p2.rec[name] = { date: '', customText: '' };
      if (!p2.av1.some((a) => normalizeSubjectKey(a.subject) === normalizeSubjectKey(name))) {
        p2.av1.push({ subject: name, entries: [] });
      }
      renderFull();
    });

    container.querySelectorAll('[data-remove-p2-col]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.removeP2Col);
        const [removed] = p2.columns.splice(idx, 1);
        if (removed) {
          delete p2.av2[removed];
          delete p2.rec[removed];
          // Remove da AV1 apenas se ainda estiver vazia
          const av1Idx = p2.av1.findIndex(
            (a) =>
              normalizeSubjectKey(a.subject) === normalizeSubjectKey(removed) &&
              (!a.entries || a.entries.length === 0)
          );
          if (av1Idx !== -1) p2.av1.splice(av1Idx, 1);
        }
        renderFull();
      });
    });

    // Puxar datas da Semana de AV2 e REC definidas na Página 1
    container.querySelector('#btn-autofill-av2')?.addEventListener('click', () => {
      const days = getRangeWeekdaysFromPage1('av2');
      if (days.length === 0) {
        showToast('Defina primeiro a Semana de AV2 na Página 1.', 'error');
        return;
      }
      p2.columns.forEach((subj, i) => {
        if (days[i]) {
          p2.av2[subj] = { date: days[i], customText: '' };
        }
      });
      renderFull();
      showToast('Datas de AV.2 preenchidas a partir da Página 1!', 'success');
    });

    container.querySelector('#btn-autofill-rec')?.addEventListener('click', () => {
      const days = getRangeWeekdaysFromPage1('rec');
      if (days.length === 0) {
        showToast('Defina primeiro a Semana de Recuperação Única na Página 1.', 'error');
        return;
      }
      p2.columns.forEach((subj, i) => {
        if (days[i]) {
          p2.rec[subj] = { date: days[i], customText: '' };
        }
      });
      renderFull();
      showToast('Datas de REC. preenchidas a partir da Página 1!', 'success');
    });

    container.querySelectorAll('.input-av2-date').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const subj = inp.dataset.subject;
        if (!p2.av2[subj]) p2.av2[subj] = { date: '', customText: '' };
        p2.av2[subj].date = e.target.value;
        updatePreviewOnly();
      });
    });

    container.querySelectorAll('.input-av2-text').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        const subj = inp.dataset.subject;
        if (!p2.av2[subj]) p2.av2[subj] = { date: '', customText: '' };
        p2.av2[subj].customText = e.target.value;
        updatePreviewOnly();
      });
    });

    container.querySelectorAll('.input-rec-date').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const subj = inp.dataset.subject;
        if (!p2.rec[subj]) p2.rec[subj] = { date: '', customText: '' };
        p2.rec[subj].date = e.target.value;
        updatePreviewOnly();
      });
    });

    container.querySelectorAll('.input-rec-text').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        const subj = inp.dataset.subject;
        if (!p2.rec[subj]) p2.rec[subj] = { date: '', customText: '' };
        p2.rec[subj].customText = e.target.value;
        updatePreviewOnly();
      });
    });

    container.querySelector('#btn-toggle-texts-p2')?.addEventListener('click', () => {
      textsUnlockedP2 = !textsUnlockedP2;
      renderFull();
    });

    container.querySelector('#p2-prod-text')?.addEventListener('input', (e) => {
      p2.productivityText = e.target.value;
      updatePreviewOnly();
    });

    container.querySelector('#p2-rec-p1')?.addEventListener('input', (e) => {
      p2.recoveryParagraph1 = e.target.value;
      updatePreviewOnly();
    });

    container.querySelector('#p2-rec-p2')?.addEventListener('input', (e) => {
      p2.recoveryParagraph2 = e.target.value;
      updatePreviewOnly();
    });

    container.querySelector('#p2-rec-bullets')?.addEventListener('input', (e) => {
      p2.recoveryBullets = e.target.value
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      updatePreviewOnly();
    });

    container.querySelector('#btn-restore-texts-p2')?.addEventListener('click', () => {
      Object.assign(p2, structuredClone(DEFAULT_PAGE2_TEXTS));
      renderFull();
      showToast('Orientações padrão da Página 2 restauradas.', 'info');
    });

    container.querySelector('#btn-back-page1')?.addEventListener('click', () => {
      activeStep = 'page1';
      subStepP1 = P1_STEPS.length;
      renderFull();
    });

    container.querySelector('#btn-goto-page3')?.addEventListener('click', async () => {
      if (doc.classCode.trim()) {
        await saveDocument(true);
      }
      activeStep = 'page3';
      subStepP3 = 1;
      renderFull();
      showToast('Configure os blocos e os valores de cada disciplina.', 'info');
    });
  }

  function bindPage3Events() {
    const pages = ensureSubjectPages(doc);
    const currentSp = pages.find((s) => s.id === activeSubjectPageId) || pages[0] || null;

    container.querySelector('#select-current-sp')?.addEventListener('change', (e) => {
      activeSubjectPageId = e.target.value;
      renderFull();
    });

    container.querySelector('#btn-remove-current-sp')?.addEventListener('click', () => {
      if (!currentSp) return;
      const ok = window.confirm(
        `Remover a página da disciplina "${currentSp.subject}" deste documento?`
      );
      if (!ok) return;
      doc.subjectPages = pages.filter((s) => s.id !== currentSp.id);
      activeSubjectPageId = doc.subjectPages[0]?.id || null;
      renderFull();
    });

    container.querySelector('#btn-add-sp-subject')?.addEventListener('click', () => {
      const sel = container.querySelector('#select-add-sp-subject');
      const name = (sel?.value || '').trim();
      if (!name) return;
      if (pages.some((s) => normalizeSubjectKey(s.subject) === normalizeSubjectKey(name))) {
        showToast('Esta disciplina já possui página no documento.', 'error');
        return;
      }
      const sp = createSubjectPagePreset(name, 'base', doc.segment);
      pages.push(sp);
      activeSubjectPageId = sp.id;
      renderFull();
    });

    if (currentSp) {
      container.querySelector('#btn-preset-base')?.addEventListener('click', () => {
        const fresh = createSubjectPagePreset(currentSp.subject, 'base', doc.segment);
        currentSp.recoveryType = fresh.recoveryType;
        currentSp.blocks = fresh.blocks;
        renderFull();
      });

      container.querySelector('#btn-preset-continua')?.addEventListener('click', () => {
        const fresh = createSubjectPagePreset(currentSp.subject, 'continua', doc.segment);
        currentSp.recoveryType = fresh.recoveryType;
        currentSp.blocks = fresh.blocks;
        renderFull();
      });

      container.querySelector('#select-sp-recovery')?.addEventListener('change', (e) => {
        currentSp.recoveryType = e.target.value;
        updatePreviewOnly();
      });

      container.querySelectorAll('[data-toggle-block]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const type = btn.dataset.toggleBlock;
          const existingIdx = currentSp.blocks.findIndex((b) => b.type === type);
          if (existingIdx !== -1) {
            currentSp.blocks.splice(existingIdx, 1);
          } else {
            currentSp.blocks.push(createBlock(type, doc.segment));
            currentSp.blocks.sort(
              (a, b) => BLOCK_TYPES.indexOf(a.type) - BLOCK_TYPES.indexOf(b.type)
            );
          }
          renderFull();
        });
      });

      container.querySelectorAll('[data-remove-block]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const bIdx = Number(btn.dataset.removeBlock);
          currentSp.blocks.splice(bIdx, 1);
          renderFull();
        });
      });

      container.querySelectorAll('[data-split-block]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const bIdx = Number(btn.dataset.splitBlock);
          const blk = currentSp.blocks[bIdx];
          if (!blk) return;
          blk.items.push({
            id: createSimpleId('itm'),
            dateText: '',
            value: '3,0',
            content: '',
            criteria: '',
          });
          renderFull();
        });
      });

      container.querySelectorAll('[data-remove-item]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const [bIdx, iIdx] = btn.dataset.removeItem.split(':').map(Number);
          const blk = currentSp.blocks[bIdx];
          if (!blk || blk.items.length <= 1) return;
          blk.items.splice(iIdx, 1);
          renderFull();
        });
      });

      container.querySelectorAll('.inp-sp-value').forEach((inp) => {
        inp.addEventListener('input', (e) => {
          const b = Number(inp.dataset.blk);
          const i = Number(inp.dataset.itm);
          const formatted = formatGradeOnInput(e.target.value);
          inp.value = formatted;
          currentSp.blocks[b].items[i].value = formatted;
          updatePreviewOnly();
        });
        inp.addEventListener('blur', (e) => {
          const b = Number(inp.dataset.blk);
          const i = Number(inp.dataset.itm);
          const finalized = finalizeGradeOnBlur(e.target.value);
          inp.value = finalized;
          currentSp.blocks[b].items[i].value = finalized;
          updatePreviewOnly();
        });
      });

      container.querySelectorAll('.inp-sp-date').forEach((inp) => {
        inp.addEventListener('input', (e) => {
          const b = Number(inp.dataset.blk);
          const i = Number(inp.dataset.itm);
          currentSp.blocks[b].items[i].dateText = e.target.value;
          updatePreviewOnly();
        });
      });

      container.querySelectorAll('.inp-sp-content').forEach((inp) => {
        inp.addEventListener('input', (e) => {
          const b = Number(inp.dataset.blk);
          const i = Number(inp.dataset.itm);
          currentSp.blocks[b].items[i].content = e.target.value;
          updatePreviewOnly();
        });
      });

      container.querySelectorAll('.inp-sp-criteria').forEach((inp) => {
        inp.addEventListener('input', (e) => {
          const b = Number(inp.dataset.blk);
          const i = Number(inp.dataset.itm);
          currentSp.blocks[b].items[i].criteria = e.target.value;
          updatePreviewOnly();
        });
      });
    }

    container.querySelector('#btn-back-page2')?.addEventListener('click', () => {
      activeStep = 'page2';
      subStepP2 = P2_STEPS.length;
      renderFull();
    });

    container.querySelector('#btn-goto-all-from-p3')?.addEventListener('click', async () => {
      if (doc.classCode.trim()) {
        await saveDocument(true);
      }
      activeStep = 'all';
      renderFull();
    });
  }

  function bindFullDocEvents() {
    container.querySelector('#field-release-mode')?.addEventListener('change', (e) => {
      doc.releaseMode = e.target.value;
      if (doc.releaseMode === 'manual' && doc.allowedProfessorIds.length === 0) {
        doc.allowedProfessorIds = getMatchedProfessors().map((p) => p.id);
      }
      renderFull();
    });

    container.querySelectorAll('.chk-release-prof').forEach((chk) => {
      chk.addEventListener('change', () => {
        const set = new Set(doc.allowedProfessorIds || []);
        if (chk.checked) set.add(chk.value);
        else set.delete(chk.value);
        doc.allowedProfessorIds = [...set];
      });
    });

    container.querySelectorAll('.chk-doc-status-final').forEach((chk) => {
      chk.addEventListener('change', () => {
        doc.status = chk.value;
        renderFull();
      });
    });

    container.querySelector('#btn-save-and-publish')?.addEventListener('click', async () => {
      doc.status = 'publicado';
      const ok = await saveDocument(false);
      if (ok) renderFull();
    });

    container.querySelector('#btn-print-full-side')?.addEventListener('click', () => {
      window.print();
    });

    container.querySelector('#btn-edit-p1-again')?.addEventListener('click', () => {
      activeStep = 'page1';
      renderFull();
    });

    container.querySelector('#btn-edit-p2-again')?.addEventListener('click', () => {
      activeStep = 'page2';
      renderFull();
    });

    container.querySelector('#btn-edit-p3-again')?.addEventListener('click', () => {
      activeStep = 'page3';
      renderFull();
    });
  }

  renderFull();
  ensureOnlineHolidaysForDisplayedYears(false);
  loadProfessorsForRelease();

  if (autoPrint) {
    setTimeout(() => window.print(), 300);
  }
}
