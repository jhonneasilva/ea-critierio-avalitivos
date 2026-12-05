import { api } from '../api.js';
import {
  escapeHtml,
  renderPage1Html,
  renderPage2Html,
  renderSubjectPageHtml,
  renderFullDocumentHtml,
} from '../document-renderer.js';
import {
  ensurePage2,
  getAllowedSubjectsForUser,
  normalizeSubjectKey,
  formatIsoToDayMonth,
} from '../page2-model.js';
import {
  getAv2StandardCriteria,
  resolvePage2DateForSubject,
} from '../page3-model.js';

export function renderTeacherView(
  container,
  { user, documents, settings, onOpenChangePass, onDocumentUpdated, showToast }
) {
  let selectedId = documents[0]?.id || null;
  let activeView = 'av1'; // 'av1' | 'criteria' | 'page1' | 'full'
  let previewZoom = 0.78;
  let activeSubject = '';
  let draftEntries = [];
  let activeCriteriaSubject = '';
  let draftBlocks = [];
  let isSaving = false;

  const allowedSubjects = getAllowedSubjectsForUser(user);

  function getSelectedDoc() {
    return documents.find((d) => d.id === selectedId) || documents[0] || null;
  }

  function getMySubjectPages(doc) {
    if (!doc || !Array.isArray(doc.subjectPages)) return [];
    const allowedNorm = allowedSubjects.map(normalizeSubjectKey);
    return doc.subjectPages.filter((sp) =>
      allowedNorm.includes(normalizeSubjectKey(sp.subject))
    );
  }

  function loadDraftForAv1(doc, subj) {
    if (!doc || !subj) {
      draftEntries = [];
      return;
    }
    const p2 = ensurePage2(doc);
    const existing = (p2.av1 || []).find(
      (item) => normalizeSubjectKey(item.subject) === normalizeSubjectKey(subj)
    );
    draftEntries =
      existing && Array.isArray(existing.entries) && existing.entries.length > 0
        ? structuredClone(existing.entries)
        : [];
  }

  function loadDraftForCriteria(doc, subj) {
    const pages = getMySubjectPages(doc);
    const sp = pages.find(
      (p) => normalizeSubjectKey(p.subject) === normalizeSubjectKey(subj)
    );
    draftBlocks = sp && Array.isArray(sp.blocks) ? structuredClone(sp.blocks) : [];
  }

  function ensureActiveSelections(doc) {
    if (!doc) {
      activeSubject = '';
      draftEntries = [];
      activeCriteriaSubject = '';
      draftBlocks = [];
      return;
    }

    if (
      !activeSubject ||
      !allowedSubjects.some((s) => normalizeSubjectKey(s) === normalizeSubjectKey(activeSubject))
    ) {
      activeSubject = allowedSubjects[0] || '';
      loadDraftForAv1(doc, activeSubject);
    }

    const myPages = getMySubjectPages(doc);
    if (
      !activeCriteriaSubject ||
      !myPages.some((p) => normalizeSubjectKey(p.subject) === normalizeSubjectKey(activeCriteriaSubject))
    ) {
      activeCriteriaSubject = myPages[0]?.subject || '';
      loadDraftForCriteria(doc, activeCriteriaSubject);
    }
  }

  function buildPreviewDocWithDraft(doc) {
    if (!doc) return null;
    const copy = structuredClone(doc);
    const p2 = ensurePage2(copy);

    if (activeView === 'av1' && activeSubject) {
      const idx = p2.av1.findIndex(
        (item) => normalizeSubjectKey(item.subject) === normalizeSubjectKey(activeSubject)
      );
      const cleanEntries = draftEntries.filter(
        (e) =>
          (e.dates && e.dates.length > 0) ||
          e.startDate ||
          e.customText ||
          e.series
      );
      if (idx !== -1) {
        p2.av1[idx] = { ...p2.av1[idx], entries: cleanEntries };
      } else if (cleanEntries.length > 0) {
        p2.av1.push({ subject: activeSubject, entries: cleanEntries });
      }
    }

    if (activeView === 'criteria' && activeCriteriaSubject && Array.isArray(copy.subjectPages)) {
      const spIdx = copy.subjectPages.findIndex(
        (sp) => normalizeSubjectKey(sp.subject) === normalizeSubjectKey(activeCriteriaSubject)
      );
      if (spIdx !== -1) {
        copy.subjectPages[spIdx] = {
          ...copy.subjectPages[spIdx],
          blocks: structuredClone(draftBlocks),
        };
      }
    }

    return copy;
  }

  function updatePreviewOnly() {
    const previewEl = container.querySelector('#teacher-a4-preview');
    const doc = getSelectedDoc();
    if (!previewEl || !doc) return;

    const previewDoc = buildPreviewDocWithDraft(doc);

    if (activeView === 'page1') {
      previewEl.innerHTML = renderPage1Html(previewDoc, settings, { interactive: false });
    } else if (activeView === 'av1') {
      previewEl.innerHTML = renderPage2Html(previewDoc, settings);
    } else if (activeView === 'criteria') {
      const sp = (previewDoc.subjectPages || []).find(
        (p) => normalizeSubjectKey(p.subject) === normalizeSubjectKey(activeCriteriaSubject)
      );
      previewEl.innerHTML = sp
        ? renderSubjectPageHtml(previewDoc, sp, settings)
        : `<div class="empty-state"><h3>Nenhuma disciplina atribuída neste documento</h3><p>Aguarde a Coordenação adicionar sua disciplina ao esqueleto.</p></div>`;
    } else {
      previewEl.innerHTML = renderFullDocumentHtml(previewDoc, settings, { interactive: false });
    }

    previewEl.querySelectorAll('.pdf-page-a4').forEach((sheet) => {
      sheet.style.zoom = String(previewZoom);
    });
  }

  function renderAv1EditorPanel(doc) {
    const p2 = ensurePage2(doc);
    const isRegente = user.teacherType !== 'especialista';
    const isAlreadyInTable = (p2.av1 || []).some(
      (a) => normalizeSubjectKey(a.subject) === normalizeSubjectKey(activeSubject)
    );

    return `
      <aside class="editor-sidebar teacher-av1-panel no-print">
        <section class="panel-section">
          <div class="panel-heading-row">
            <h3 class="panel-heading">Seu Perfil Docente</h3>
            <span class="badge-mini ${isRegente ? 'mini-reg' : 'mini-esp'}">
              ${isRegente ? 'Regente (1º ao 5º)' : 'Especialista'}
            </span>
          </div>
          <p class="help-text">
            ${
              isRegente
                ? 'Você preenche as suas matérias de regência (Arte, Educação Física e Língua Inglesa são preenchidas pelos especialistas).'
                : 'Você visualiza e preenche exclusivamente a(s) sua(s) disciplina(s) de especialista definida(s) pelo TI.'
            }
          </p>
          ${
            allowedSubjects.length === 0
              ? `<div class="form-error">Nenhuma disciplina vinculada ao seu perfil. Procure o Suporte TI.</div>`
              : `
            <div class="form-group">
              <label>Matéria para preencher na AV.1</label>
              <select id="teacher-subject-select">
                ${allowedSubjects
                  .map(
                    (s) =>
                      `<option value="${escapeHtml(s)}" ${normalizeSubjectKey(s) === normalizeSubjectKey(activeSubject) ? 'selected' : ''}>${escapeHtml(s)}</option>`
                  )
                  .join('')}
              </select>
            </div>
            ${
              !isAlreadyInTable && activeSubject
                ? `<div class="info-banner" style="margin-bottom:8px;padding:8px 10px;font-size:12px;">
                     <strong>${escapeHtml(activeSubject)}</strong> será adicionada à tabela AV.1 ao salvar.
                   </div>`
                : ''
            }
          `
          }
        </section>

        ${
          allowedSubjects.length > 0 && activeSubject
            ? `
          <section class="panel-section">
            <h3 class="panel-heading">Datas e Séries — ${escapeHtml(activeSubject)}</h3>
            <p class="help-text">
              As datas salvas aqui na Página 2 (AV.1) são puxadas automaticamente para a sua tabela de critérios!
            </p>

            <div class="av1-quick-buttons">
              <button type="button" class="btn btn-outline btn-xs" id="btn-av1-add-dates">
                + Adicionar Data(s)
              </button>
              <button type="button" class="btn btn-outline btn-xs" id="btn-av1-add-range">
                + Intervalo (De / Até)
              </button>
              <button type="button" class="btn btn-secondary btn-xs" id="btn-av1-add-series">
                + Bloco com Série (ex: 9º MB)
              </button>
            </div>

            <div class="av1-entries-list">
              ${
                draftEntries.length === 0
                  ? `<div class="empty-mini-box">
                       Nenhuma data lançada para <strong>${escapeHtml(activeSubject)}</strong>.<br/>
                       Clique em um dos botões acima para começar.
                     </div>`
                  : draftEntries
                      .map(
                        (entry, idx) => `
                    <div class="av1-entry-card" data-entry-idx="${idx}">
                      <div class="av1-entry-head">
                        <strong>Bloco ${idx + 1} ${entry.series ? `— ${escapeHtml(entry.series)}` : ''}</strong>
                        <button type="button" class="btn-icon-remove" data-remove-entry="${idx}" title="Remover bloco">&times;</button>
                      </div>

                      <div class="form-group" style="margin-bottom:8px;">
                        <label>Série / Turma (opcional)</label>
                        <input
                          type="text"
                          class="inp-entry-series"
                          data-idx="${idx}"
                          value="${escapeHtml(entry.series || '')}"
                          placeholder="Ex: 9º MB, 9º MA, 1º TA..."
                        />
                      </div>

                      <div class="form-group" style="margin-bottom:8px;">
                        <label>Formato das Datas</label>
                        <select class="sel-entry-mode" data-idx="${idx}">
                          <option value="dates" ${entry.mode !== 'range' ? 'selected' : ''}>Data(s) específica(s)</option>
                          <option value="range" ${entry.mode === 'range' ? 'selected' : ''}>Intervalo contínuo (De / Até)</option>
                        </select>
                      </div>

                      ${
                        entry.mode === 'range'
                          ? `
                        <div class="grid-2">
                          <div class="form-group" style="margin-bottom:0;">
                            <label>De</label>
                            <input type="date" class="inp-entry-start" data-idx="${idx}" value="${escapeHtml(entry.startDate || '')}" />
                          </div>
                          <div class="form-group" style="margin-bottom:0;">
                            <label>Até</label>
                            <input type="date" class="inp-entry-end" data-idx="${idx}" value="${escapeHtml(entry.endDate || '')}" />
                          </div>
                        </div>
                      `
                          : `
                        <div class="add-date-row">
                          <input type="date" class="inp-entry-add-date" data-idx="${idx}" />
                          <button type="button" class="btn btn-outline btn-xs btn-entry-add-date" data-idx="${idx}">+ Data</button>
                        </div>
                        <div class="date-chips-wrap">
                          ${
                            (entry.dates || []).length === 0
                              ? `<span class="muted-small">Escolha uma data e clique em "+ Data"</span>`
                              : (entry.dates || [])
                                  .map(
                                    (d, di) => `
                                  <span class="date-chip">
                                    ${formatIsoToDayMonth(d)}
                                    <button type="button" class="date-chip-remove" data-remove-date-entry="${idx}" data-date-idx="${di}">&times;</button>
                                  </span>
                                `
                                  )
                                  .join('')
                          }
                        </div>
                      `
                      }
                    </div>
                  `
                      )
                      .join('')
              }
            </div>

            <div class="step-footer-cta" style="margin-top:14px;">
              <button type="button" class="btn btn-primary btn-block" id="btn-save-av1" ${isSaving ? 'disabled' : ''}>
                ${isSaving ? 'Salvando...' : `Salvar AV.1 — ${escapeHtml(activeSubject)}`}
              </button>
              <button type="button" class="btn btn-secondary btn-sm btn-block" id="btn-go-my-criteria" style="margin-top:6px;">
                Ir para Critérios de ${escapeHtml(activeSubject)} →
              </button>
              <button type="button" class="btn btn-danger-ghost btn-xs btn-block" id="btn-clear-av1" style="margin-top:4px;">
                Limpar datas de ${escapeHtml(activeSubject)}
              </button>
            </div>
          </section>
        `
            : ''
        }
      </aside>
    `;
  }

  function renderCriteriaEditorPanel(doc) {
    const myPages = getMySubjectPages(doc);
    const currentSp = myPages.find(
      (p) => normalizeSubjectKey(p.subject) === normalizeSubjectKey(activeCriteriaSubject)
    );
    const av2Standard = getAv2StandardCriteria(doc.segment);

    return `
      <aside class="editor-sidebar teacher-av1-panel no-print">
        <section class="panel-section">
          <div class="panel-heading-row">
            <h3 class="panel-heading">Minhas Disciplinas (${myPages.length})</h3>
            <span class="badge-mini ${user.teacherType === 'especialista' ? 'mini-esp' : 'mini-reg'}">
              ${user.teacherType === 'especialista' ? 'Especialista' : 'Regente'}
            </span>
          </div>
          <p class="help-text">
            Por privacidade, você visualiza e edita <strong>somente a(s) sua(s) disciplina(s)</strong>.
            Os blocos, valores e o texto padrão da AV.2 são definidos pela Coordenação.
          </p>

          ${
            myPages.length === 0
              ? `<div class="empty-mini-box">
                   Nenhuma página de critérios para suas disciplinas foi configurada pela Coordenação neste documento ainda.
                 </div>`
              : `
            <div class="form-group" style="margin-bottom:0;">
              <label>Escolha sua disciplina</label>
              <select id="teacher-criteria-subject-select">
                ${myPages
                  .map(
                    (p) =>
                      `<option value="${escapeHtml(p.subject)}" ${normalizeSubjectKey(p.subject) === normalizeSubjectKey(activeCriteriaSubject) ? 'selected' : ''}>${escapeHtml(p.subject)}</option>`
                  )
                  .join('')}
              </select>
            </div>
          `
          }
        </section>

        ${
          currentSp
            ? `
          <section class="panel-section">
            <h3 class="panel-heading">Preencher — ${escapeHtml(currentSp.subject)}</h3>

            <div class="sp-blocks-editor">
              ${draftBlocks
                .map((blk, bIdx) => {
                  const isAv1 = blk.type === 'AV.1';
                  const isAv2 = blk.type === 'AV.2';
                  const autoDate = isAv1
                    ? resolvePage2DateForSubject(doc, currentSp.subject, 'AV.1')
                    : isAv2
                      ? resolvePage2DateForSubject(doc, currentSp.subject, 'AV.2')
                      : '';

                  return `
                    <div class="sp-block-card">
                      <div class="sp-block-head">
                        <span class="badge badge-bimester">${escapeHtml(blk.type)}</span>
                        ${
                          isAv1 || isAv2
                            ? `<span class="muted-small">Data da Pág. 2: <strong>${escapeHtml(autoDate.replace(/\n+/g, ' / ') || 'Não definida')}</strong></span>`
                            : `<span class="muted-small">${blk.items.length} atividade(s)</span>`
                        }
                      </div>

                      ${(blk.items || [])
                        .map(
                          (itm, iIdx) => `
                        <div class="sp-item-row">
                          <div class="sp-item-top">
                            <strong>${blk.items.length > 1 ? `Atividade ${iIdx + 1}` : blk.type}</strong>
                            <span class="badge badge-warning" title="Valor definido pela Coordenação">
                              Valor: ${escapeHtml(itm.value || '—')}
                            </span>
                          </div>

                          ${
                            !isAv1 && !isAv2
                              ? `
                            <div class="form-group" style="margin-top:8px;">
                              <label>Data da Atividade</label>
                              <div class="coord-date-inputs">
                                <input
                                  type="date"
                                  class="inp-prof-pick-date"
                                  data-blk="${bIdx}"
                                  data-itm="${iIdx}"
                                  title="Escolher data para inserir como DD/MM"
                                />
                                <input
                                  type="text"
                                  class="inp-prof-date-text"
                                  data-blk="${bIdx}"
                                  data-itm="${iIdx}"
                                  value="${escapeHtml(itm.dateText || '')}"
                                  placeholder="Ex: 18/11 ou 16/11 (1º TB)"
                                />
                              </div>
                            </div>
                          `
                              : ''
                          }

                          <div class="form-group" style="margin-top:8px;">
                            <label>Objeto de Conhecimento (Conteúdo)</label>
                            <textarea
                              rows="3"
                              class="inp-prof-content"
                              data-blk="${bIdx}"
                              data-itm="${iIdx}"
                              placeholder="Digite capítulos, páginas e conteúdos estudados..."
                            >${escapeHtml(itm.content || '')}</textarea>
                          </div>

                          <div class="form-group" style="margin-bottom:0;">
                            <label>
                              Critério de Correção
                              ${isAv2 ? '<span class="badge badge-draft" style="margin-left:4px;">Texto Padrão AV.2 (Fixo)</span>' : ''}
                            </label>
                            <textarea
                              rows="${isAv2 ? 4 : 5}"
                              class="inp-prof-criteria"
                              data-blk="${bIdx}"
                              data-itm="${iIdx}"
                              placeholder="Descreva a proposta e os critérios numerados (ex: 1. ... (5,0))"
                              ${isAv2 ? 'disabled' : ''}
                            >${escapeHtml(isAv2 ? itm.criteria || av2Standard : itm.criteria || '')}</textarea>
                          </div>
                        </div>
                      `
                        )
                        .join('')}
                    </div>
                  `;
                })
                .join('')}
            </div>

            <div class="muted-small" style="margin-top:10px;">
              Rodapé: <strong>${
                currentSp.recoveryType === 'continua'
                  ? 'CONTÍNUA — As atividades de recuperação acontecerão durante as aulas'
                  : `${resolvePage2DateForSubject(doc, currentSp.subject, 'REC') || 'Data REC. da Pág. 2'} — RECUPERAÇÃO ÚNICA CONTEMPLA O CONTEÚDO DA AV1 E AV2`
              }</strong>
            </div>

            <div class="step-footer-cta" style="margin-top:14px;">
              <button type="button" class="btn btn-primary btn-block" id="btn-save-criteria" ${isSaving ? 'disabled' : ''}>
                ${isSaving ? 'Salvando...' : `Salvar Critérios — ${escapeHtml(currentSp.subject)}`}
              </button>
            </div>
          </section>
        `
            : ''
        }
      </aside>
    `;
  }

  function render() {
    const selectedDoc = getSelectedDoc();
    ensureActiveSelections(selectedDoc);

    const isSplit = activeView === 'av1' || activeView === 'criteria';

    container.innerHTML = `
      <div class="page-container">
        <div class="page-header-row no-print">
          <div>
            <h1 class="page-title">Área do Professor — AV.1 e Critérios Avaliativos</h1>
            <p class="page-subtitle">
              Olá, <strong>${escapeHtml(user.name)}</strong>
              • Turmas vinculadas pelo TI: <code>${escapeHtml((user.classes || []).join(', ') || 'Nenhuma turma vinculada')}</code>
            </p>
          </div>
          <div class="header-actions-group">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-prof-change-pass">
              Alterar Minha Senha
            </button>
            ${
              selectedDoc
                ? `<button type="button" class="btn btn-primary btn-sm" id="btn-prof-print">Imprimir / PDF (Minhas Páginas)</button>`
                : ''
            }
          </div>
        </div>

        ${
          documents.length === 0
            ? `
          <div class="empty-state">
            <h3>Nenhum cronograma liberado para suas turmas ainda</h3>
            <p>
              Suas turmas vinculadas são: <strong>${escapeHtml((user.classes || []).join(', ') || 'nenhuma')}</strong>.<br/>
              Assim que a Coordenação publicar o esqueleto da sua série/turma, ele aparecerá automaticamente aqui.
            </p>
          </div>
        `
            : `
          <div class="teacher-doc-bar no-print">
            <div class="teacher-doc-selector">
              <label for="teacher-doc-select">Turma:</label>
              <select id="teacher-doc-select" class="input-control">
                ${documents
                  .map(
                    (d) => `
                  <option value="${escapeHtml(d.id)}" ${selectedDoc?.id === d.id ? 'selected' : ''}>
                    ${d.bimester}º Bimestre ${d.year} — ${escapeHtml(d.segment)} (${escapeHtml(d.classCode)})
                  </option>
                `
                  )
                  .join('')}
              </select>
            </div>

            <div class="editor-stepper">
              <button type="button" class="step-pill ${activeView === 'av1' ? 'active' : ''}" data-tview="av1">
                1. AV.1 (Pág. 2)
              </button>
              <button type="button" class="step-pill ${activeView === 'criteria' ? 'active' : ''}" data-tview="criteria">
                2. Critérios (Minhas Matérias)
              </button>
              <button type="button" class="step-pill ${activeView === 'page1' ? 'active' : ''}" data-tview="page1">
                Pág. 1
              </button>
              <button type="button" class="step-pill ${activeView === 'full' ? 'active' : ''}" data-tview="full">
                Visualizar PDF
              </button>
            </div>
          </div>

          <div class="${isSplit ? 'editor-layout teacher-split-layout' : ''}">
            ${activeView === 'av1' && selectedDoc ? renderAv1EditorPanel(selectedDoc) : ''}
            ${activeView === 'criteria' && selectedDoc ? renderCriteriaEditorPanel(selectedDoc) : ''}

            <section class="editor-preview-pane">
              <div class="preview-status-strip no-print">
                <span>
                  ${
                    activeView === 'av1'
                      ? 'Pré-visualização ao vivo — Página 2 (Calendário Organizacional)'
                      : activeView === 'criteria'
                        ? `Pré-visualização ao vivo — ${escapeHtml(activeCriteriaSubject || 'Critérios da Disciplina')}`
                        : activeView === 'page1'
                          ? 'Página 1 — Calendários e Legenda oficial (Coordenação)'
                          : 'Pré-visualização PDF — Pág. 1 + Pág. 2 + Somente suas disciplinas'
                  }
                </span>
                <div class="zoom-group">
                  <button type="button" class="btn btn-ghost btn-xs ${previewZoom === 0.7 ? 'active-zoom' : ''}" data-tzoom="0.7">70%</button>
                  <button type="button" class="btn btn-ghost btn-xs ${previewZoom === 0.78 ? 'active-zoom' : ''}" data-tzoom="0.78">78%</button>
                  <button type="button" class="btn btn-ghost btn-xs ${previewZoom === 1 ? 'active-zoom' : ''}" data-tzoom="1">100%</button>
                </div>
              </div>
              <div class="pdf-sheet-wrapper" id="teacher-a4-preview"></div>
            </section>
          </div>
        `
        }
      </div>
    `;

    updatePreviewOnly();
    bindEvents();
  }

  function bindEvents() {
    const selectedDoc = getSelectedDoc();

    container.querySelector('#btn-prof-change-pass')?.addEventListener('click', onOpenChangePass);

    container.querySelector('#btn-prof-print')?.addEventListener('click', () => {
      if (activeView !== 'full') {
        activeView = 'full';
        render();
        setTimeout(() => window.print(), 140);
      } else {
        window.print();
      }
    });

    container.querySelector('#teacher-doc-select')?.addEventListener('change', (e) => {
      selectedId = e.target.value;
      const nextDoc = getSelectedDoc();
      loadDraftForAv1(nextDoc, activeSubject);
      activeCriteriaSubject = '';
      ensureActiveSelections(nextDoc);
      render();
    });

    container.querySelectorAll('[data-tview]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeView = btn.dataset.tview;
        if (activeView === 'criteria' && selectedDoc) {
          loadDraftForCriteria(selectedDoc, activeCriteriaSubject);
        }
        render();
      });
    });

    container.querySelectorAll('[data-tzoom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        previewZoom = Number(btn.dataset.tzoom);
        render();
      });
    });

    if (activeView === 'av1' && selectedDoc) {
      bindAv1Events(selectedDoc);
    } else if (activeView === 'criteria' && selectedDoc) {
      bindCriteriaEvents(selectedDoc);
    }
  }

  function bindAv1Events(selectedDoc) {
    container.querySelector('#teacher-subject-select')?.addEventListener('change', (e) => {
      activeSubject = e.target.value;
      loadDraftForAv1(selectedDoc, activeSubject);
      render();
    });

    container.querySelector('#btn-go-my-criteria')?.addEventListener('click', () => {
      const myPages = getMySubjectPages(selectedDoc);
      const match = myPages.find(
        (p) => normalizeSubjectKey(p.subject) === normalizeSubjectKey(activeSubject)
      );
      if (match) activeCriteriaSubject = match.subject;
      loadDraftForCriteria(selectedDoc, activeCriteriaSubject);
      activeView = 'criteria';
      render();
    });

    container.querySelector('#btn-av1-add-dates')?.addEventListener('click', () => {
      draftEntries.push({ series: '', mode: 'dates', dates: [], startDate: '', endDate: '' });
      render();
    });

    container.querySelector('#btn-av1-add-range')?.addEventListener('click', () => {
      draftEntries.push({
        series: '',
        mode: 'range',
        dates: [],
        startDate: selectedDoc.dates?.av1Start || '',
        endDate: selectedDoc.dates?.av1End || '',
      });
      render();
    });

    container.querySelector('#btn-av1-add-series')?.addEventListener('click', () => {
      draftEntries.push({ series: '9º MB', mode: 'dates', dates: [], startDate: '', endDate: '' });
      render();
    });

    container.querySelectorAll('[data-remove-entry]').forEach((btn) => {
      btn.addEventListener('click', () => {
        draftEntries.splice(Number(btn.dataset.removeEntry), 1);
        render();
      });
    });

    container.querySelectorAll('.inp-entry-series').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        draftEntries[Number(inp.dataset.idx)].series = e.target.value;
        updatePreviewOnly();
      });
    });

    container.querySelectorAll('.sel-entry-mode').forEach((sel) => {
      sel.addEventListener('change', (e) => {
        draftEntries[Number(sel.dataset.idx)].mode = e.target.value;
        render();
      });
    });

    container.querySelectorAll('.inp-entry-start').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        draftEntries[Number(inp.dataset.idx)].startDate = e.target.value;
        updatePreviewOnly();
      });
    });

    container.querySelectorAll('.inp-entry-end').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        draftEntries[Number(inp.dataset.idx)].endDate = e.target.value;
        updatePreviewOnly();
      });
    });

    container.querySelectorAll('.btn-entry-add-date').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.idx);
        const inp = container.querySelector(`.inp-entry-add-date[data-idx="${idx}"]`);
        const val = inp?.value;
        if (!val) return;
        if (!Array.isArray(draftEntries[idx].dates)) draftEntries[idx].dates = [];
        if (!draftEntries[idx].dates.includes(val)) {
          draftEntries[idx].dates.push(val);
          draftEntries[idx].dates.sort();
        }
        render();
      });
    });

    container.querySelectorAll('[data-remove-date-entry]').forEach((btn) => {
      btn.addEventListener('click', () => {
        draftEntries[Number(btn.dataset.removeDateEntry)].dates.splice(
          Number(btn.dataset.dateIdx),
          1
        );
        render();
      });
    });

    container.querySelector('#btn-save-av1')?.addEventListener('click', async () => {
      isSaving = true;
      render();
      try {
        const res = await api.saveDocumentAv1(selectedDoc.id, {
          subject: activeSubject,
          entries: draftEntries,
        });
        const idx = documents.findIndex((d) => d.id === selectedDoc.id);
        if (idx !== -1) documents[idx] = res.document;
        if (onDocumentUpdated) onDocumentUpdated(res.document);
        showToast(`AV.1 de "${activeSubject}" salva com sucesso!`, 'success');
      } catch (err) {
        showToast(err.message || 'Erro ao salvar AV.1.', 'error');
      } finally {
        isSaving = false;
        render();
      }
    });

    container.querySelector('#btn-clear-av1')?.addEventListener('click', async () => {
      const ok = window.confirm(`Limpar todas as datas de AV.1 de "${activeSubject}"?`);
      if (!ok) return;
      try {
        const res = await api.saveDocumentAv1(selectedDoc.id, {
          subject: activeSubject,
          action: 'remove',
        });
        const idx = documents.findIndex((d) => d.id === selectedDoc.id);
        if (idx !== -1) documents[idx] = res.document;
        draftEntries = [];
        if (onDocumentUpdated) onDocumentUpdated(res.document);
        showToast(`Datas de "${activeSubject}" removidas.`, 'info');
        render();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  function bindCriteriaEvents(selectedDoc) {
    container
      .querySelector('#teacher-criteria-subject-select')
      ?.addEventListener('change', (e) => {
        activeCriteriaSubject = e.target.value;
        loadDraftForCriteria(selectedDoc, activeCriteriaSubject);
        render();
      });

    container.querySelectorAll('.inp-prof-pick-date').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const b = Number(inp.dataset.blk);
        const i = Number(inp.dataset.itm);
        const formatted = formatIsoToDayMonth(e.target.value);
        if (!formatted) return;
        const currentVal = (draftBlocks[b].items[i].dateText || '').trim();
        draftBlocks[b].items[i].dateText = currentVal
          ? `${currentVal}\n${formatted}`
          : formatted;
        const txtInput = container.querySelector(
          `.inp-prof-date-text[data-blk="${b}"][data-itm="${i}"]`
        );
        if (txtInput) txtInput.value = draftBlocks[b].items[i].dateText;
        e.target.value = '';
        updatePreviewOnly();
      });
    });

    container.querySelectorAll('.inp-prof-date-text').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        const b = Number(inp.dataset.blk);
        const i = Number(inp.dataset.itm);
        draftBlocks[b].items[i].dateText = e.target.value;
        updatePreviewOnly();
      });
    });

    container.querySelectorAll('.inp-prof-content').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        const b = Number(inp.dataset.blk);
        const i = Number(inp.dataset.itm);
        draftBlocks[b].items[i].content = e.target.value;
        updatePreviewOnly();
      });
    });

    container.querySelectorAll('.inp-prof-criteria').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        const b = Number(inp.dataset.blk);
        const i = Number(inp.dataset.itm);
        draftBlocks[b].items[i].criteria = e.target.value;
        updatePreviewOnly();
      });
    });

    container.querySelector('#btn-save-criteria')?.addEventListener('click', async () => {
      isSaving = true;
      render();
      try {
        const res = await api.saveSubjectPage(selectedDoc.id, {
          subject: activeCriteriaSubject,
          blocks: draftBlocks,
        });
        const idx = documents.findIndex((d) => d.id === selectedDoc.id);
        if (idx !== -1) documents[idx] = res.document;
        if (onDocumentUpdated) onDocumentUpdated(res.document);
        loadDraftForCriteria(res.document, activeCriteriaSubject);
        showToast(`Critérios de "${activeCriteriaSubject}" salvos com sucesso!`, 'success');
      } catch (err) {
        showToast(err.message || 'Erro ao salvar critérios.', 'error');
      } finally {
        isSaving = false;
        render();
      }
    });
  }

  render();
}
