import { api } from '../api.js';
import {
  escapeHtml,
  renderFullDocumentHtml,
} from '../document-renderer.js';
import { expandClassCodes } from '../class-codes.js';
import { normalizeSubjectKey } from '../page2-model.js';
import { resolvePage2DateForSubject } from '../page3-model.js';

const SPECIALIST_ONLY_FUND1 = ['arte', 'educacao fisica', 'lingua inglesa'];

function findTeachersForSubject(doc, subjectName, teachers) {
  const docClasses = expandClassCodes([doc?.classCode || '']);
  const subjNorm = normalizeSubjectKey(subjectName);
  const isSpecOnly = SPECIALIST_ONLY_FUND1.includes(subjNorm);

  return (teachers || []).filter((t) => {
    const tClasses = expandClassCodes(t.classes || []);
    const classMatches =
      tClasses.includes('*') ||
      docClasses.some((dc) => tClasses.includes(dc));
    if (!classMatches) return false;

    if (t.teacherType === 'especialista') {
      return (t.subjects || []).some((s) => normalizeSubjectKey(s) === subjNorm);
    }
    // Regente: todas as matérias de regência, exceto Arte, Ed. Física e Inglês
    return !isSpecOnly;
  });
}

function isBlockFilledByTeacher(block) {
  if (!block) return false;
  const isAv2 = block.type === 'AV.2';
  if (Array.isArray(block.parts) && block.parts.length > 0) {
    return block.parts.every((p) => {
      const hasContent = String(p.content || '').trim().length > 0;
      const hasCriteria = isAv2 || String(p.criteria || '').trim().length > 0;
      return hasContent && hasCriteria;
    });
  }
  const hasContent = String(block.content || '').trim().length > 0;
  const hasCriteria = isAv2 || String(block.criteria || '').trim().length > 0;
  return hasContent && hasCriteria;
}

function evaluateSubjectStatus(doc, sp, teachers) {
  const blocks = Array.isArray(sp.blocks) ? sp.blocks : [];
  const totalBlocks = blocks.length;
  const filledBlocks = blocks.filter(isBlockFilledByTeacher).length;
  const hasAv1Block = blocks.some((b) => b.type === 'AV.1');
  const av1Date = resolvePage2DateForSubject(doc, sp.subject, 'AV.1');
  const hasAv1Date = Boolean(av1Date && String(av1Date).trim());

  const linkedTeachers = findTeachersForSubject(doc, sp.subject, teachers);

  let status = 'pendente'; // 'completo' | 'parcial' | 'pendente'
  if (
    totalBlocks > 0 &&
    filledBlocks === totalBlocks &&
    (!hasAv1Block || hasAv1Date)
  ) {
    status = 'completo';
  } else if (filledBlocks > 0 || hasAv1Date) {
    status = 'parcial';
  }

  return {
    subject: sp.subject,
    totalBlocks,
    filledBlocks,
    hasAv1Block,
    av1Date,
    hasAv1Date,
    linkedTeachers,
    status,
  };
}

export function renderAuxiliarView(
  container,
  { documents, settings, onRefresh, showToast }
) {
  let activeMode = 'fiscal'; // 'fiscal' | 'viewer'
  let selectedDocId = documents[0]?.id || null;
  let previewZoom = 0.78;
  let filterBimester = 'all';
  let filterStatus = 'all'; // 'all' | 'pending' | 'complete'
  let searchTerm = '';
  let teachers = [];
  let teachersLoaded = false;

  function getSelectedDoc() {
    return documents.find((d) => d.id === selectedDocId) || documents[0] || null;
  }

  async function loadTeachersIfNeeded() {
    if (teachersLoaded) return;
    teachersLoaded = true;
    try {
      const res = await api.listFiscalTeachers();
      teachers = Array.isArray(res.teachers) ? res.teachers : [];
      render();
    } catch (err) {
      showToast?.(err.message || 'Erro ao carregar lista de professores.', 'error');
    }
  }

  function renderFiscalPanel() {
    const q = searchTerm.trim().toLowerCase();

    const evaluatedDocs = documents
      .filter((d) => filterBimester === 'all' || String(d.bimester) === filterBimester)
      .map((doc) => {
        const pages = Array.isArray(doc.subjectPages) ? doc.subjectPages : [];
        const rows = pages.map((sp) => evaluateSubjectStatus(doc, sp, teachers));
        const completeCount = rows.filter((r) => r.status === 'completo').length;
        const pendingCount = rows.length - completeCount;
        return { doc, rows, completeCount, pendingCount };
      })
      .filter((item) => {
        if (filterStatus === 'pending' && item.pendingCount === 0) return false;
        if (filterStatus === 'complete' && item.pendingCount > 0) return false;
        if (!q) return true;
        const docText = `${item.doc.bimester} ${item.doc.year} ${item.doc.segment} ${item.doc.classCode}`.toLowerCase();
        if (docText.includes(q)) return true;
        return item.rows.some(
          (r) =>
            r.subject.toLowerCase().includes(q) ||
            r.linkedTeachers.some((t) => t.name.toLowerCase().includes(q))
        );
      });

    let totalSubjects = 0;
    let totalComplete = 0;
    let totalPending = 0;
    evaluatedDocs.forEach((item) => {
      totalSubjects += item.rows.length;
      totalComplete += item.completeCount;
      totalPending += item.pendingCount;
    });

    return `
      <div class="fiscal-filters-bar no-print">
        <input
          type="search"
          id="fiscal-search"
          class="input-control"
          placeholder="Buscar por turma, disciplina ou professor..."
          value="${escapeHtml(searchTerm)}"
        />
        <select id="fiscal-bimester" class="input-control">
          <option value="all" ${filterBimester === 'all' ? 'selected' : ''}>Todos os bimestres</option>
          <option value="1" ${filterBimester === '1' ? 'selected' : ''}>1º Bimestre</option>
          <option value="2" ${filterBimester === '2' ? 'selected' : ''}>2º Bimestre</option>
          <option value="3" ${filterBimester === '3' ? 'selected' : ''}>3º Bimestre</option>
          <option value="4" ${filterBimester === '4' ? 'selected' : ''}>4º Bimestre</option>
        </select>
        <select id="fiscal-status" class="input-control">
          <option value="all" ${filterStatus === 'all' ? 'selected' : ''}>Todas as situações</option>
          <option value="pending" ${filterStatus === 'pending' ? 'selected' : ''}>Com pendências</option>
          <option value="complete" ${filterStatus === 'complete' ? 'selected' : ''}>100% preenchidos</option>
        </select>
      </div>

      <div class="fiscal-kpi-grid no-print">
        <div class="fiscal-kpi-card">
          <span class="fiscal-kpi-label">Turmas / Documentos</span>
          <strong class="fiscal-kpi-value">${evaluatedDocs.length}</strong>
        </div>
        <div class="fiscal-kpi-card">
          <span class="fiscal-kpi-label">Disciplinas Avaliadas</span>
          <strong class="fiscal-kpi-value">${totalSubjects}</strong>
        </div>
        <div class="fiscal-kpi-card fiscal-kpi-ok">
          <span class="fiscal-kpi-label">Critérios Completos</span>
          <strong class="fiscal-kpi-value">${totalComplete}</strong>
        </div>
        <div class="fiscal-kpi-card fiscal-kpi-warn">
          <span class="fiscal-kpi-label">Pendentes / Parciais</span>
          <strong class="fiscal-kpi-value">${totalPending}</strong>
        </div>
      </div>

      ${
        evaluatedDocs.length === 0
          ? `
        <div class="empty-state">
          <h3>Nenhum cronograma encontrado</h3>
          <p>Não há documentos correspondentes aos filtros atuais.</p>
        </div>
      `
          : evaluatedDocs
              .map(
                ({ doc, rows, completeCount, pendingCount }) => `
            <div class="fiscal-doc-card">
              <div class="fiscal-doc-header">
                <div>
                  <div class="fiscal-doc-title-row">
                    <h3>${doc.bimester}º Bimestre ${doc.year} — ${escapeHtml(doc.segment)} (${escapeHtml(doc.classCode)})</h3>
                    <span class="status-badge ${doc.status === 'published' ? 'status-published' : 'status-draft'}">
                      ${doc.status === 'published' ? 'Publicado' : 'Rascunho'}
                    </span>
                  </div>
                  <p class="fiscal-doc-sub">
                    <strong>${completeCount}</strong> de <strong>${rows.length}</strong> disciplina(s) com critérios completos
                    ${pendingCount > 0 ? `• <span class="fiscal-text-warn">${pendingCount} pendente(s)</span>` : '• <span class="fiscal-text-ok">Tudo em dia</span>'}
                  </p>
                </div>
                <div class="fiscal-doc-actions">
                  <button type="button" class="btn btn-outline btn-sm" data-view-doc="${escapeHtml(doc.id)}">
                    Visualizar Completo
                  </button>
                  <button type="button" class="btn btn-primary btn-sm" data-print-doc="${escapeHtml(doc.id)}">
                    Imprimir / PDF
                  </button>
                </div>
              </div>

              ${
                rows.length === 0
                  ? `<p class="fiscal-empty-subjects">Nenhuma disciplina adicionada pela Coordenação neste esqueleto ainda.</p>`
                  : `
                <div class="fiscal-table-wrap">
                  <table class="fiscal-table">
                    <thead>
                      <tr>
                        <th>Disciplina</th>
                        <th>Professor(es) Responsável(is)</th>
                        <th>Data AV.1 (Pág. 2)</th>
                        <th>Critérios e Conteúdos</th>
                        <th>Situação</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${rows
                        .map((r) => {
                          const teacherLabel =
                            r.linkedTeachers.length > 0
                              ? r.linkedTeachers.map((t) => escapeHtml(t.name)).join(', ')
                              : '<span class="fiscal-muted">Não vinculado</span>';
                          const av1Badge = !r.hasAv1Block
                            ? '<span class="fiscal-muted">N/A</span>'
                            : r.hasAv1Date
                              ? `<span class="fiscal-pill fiscal-pill-ok">${escapeHtml(r.av1Date)}</span>`
                              : `<span class="fiscal-pill fiscal-pill-danger">Pendente</span>`;
                          const statusBadge =
                            r.status === 'completo'
                              ? '<span class="fiscal-pill fiscal-pill-ok">Completo</span>'
                              : r.status === 'parcial'
                                ? '<span class="fiscal-pill fiscal-pill-warn">Parcial</span>'
                                : '<span class="fiscal-pill fiscal-pill-danger">Pendente</span>';
                          return `
                            <tr>
                              <td><strong>${escapeHtml(r.subject)}</strong></td>
                              <td>${teacherLabel}</td>
                              <td>${av1Badge}</td>
                              <td>${r.filledBlocks} / ${r.totalBlocks} bloco(s)</td>
                              <td>${statusBadge}</td>
                            </tr>
                          `;
                        })
                        .join('')}
                    </tbody>
                  </table>
                </div>
              `
              }
            </div>
          `
              )
              .join('')
      }
    `;
  }

  function renderFullViewer() {
    const selectedDoc = getSelectedDoc();
    if (!selectedDoc) {
      return `
        <div class="empty-state">
          <h3>Nenhum documento disponível</h3>
          <p>Aguarde a Coordenação criar o cronograma para visualizar.</p>
        </div>
      `;
    }

    return `
      <div class="teacher-doc-bar no-print">
        <div class="teacher-doc-selector">
          <label for="aux-doc-select">Documento:</label>
          <select id="aux-doc-select" class="input-control">
            ${documents
              .map(
                (d) => `
              <option value="${escapeHtml(d.id)}" ${selectedDoc.id === d.id ? 'selected' : ''}>
                ${d.bimester}º Bimestre ${d.year} — ${escapeHtml(d.segment)} (${escapeHtml(d.classCode)})
              </option>
            `
              )
              .join('')}
          </select>
        </div>

        <div class="zoom-group">
          <button type="button" class="btn btn-ghost btn-xs ${previewZoom === 0.7 ? 'active-zoom' : ''}" data-azoom="0.7">70%</button>
          <button type="button" class="btn btn-ghost btn-xs ${previewZoom === 0.78 ? 'active-zoom' : ''}" data-azoom="0.78">78%</button>
          <button type="button" class="btn btn-ghost btn-xs ${previewZoom === 1 ? 'active-zoom' : ''}" data-azoom="1">100%</button>
          <button type="button" class="btn btn-primary btn-sm" id="btn-aux-print">Imprimir / Salvar PDF</button>
        </div>
      </div>

      <section class="editor-preview-pane">
        <div class="preview-status-strip no-print">
          <span>Documento Completo — Pág. 1 + Pág. 2 + ${(selectedDoc.subjectPages || []).length} Disciplina(s) (Somente leitura)</span>
        </div>
        <div class="pdf-sheet-wrapper" id="aux-a4-preview">
          ${renderFullDocumentHtml(selectedDoc, settings, { interactive: false })}
        </div>
      </section>
    `;
  }

  function render() {
    container.innerHTML = `
      <div class="view-container">
        <div class="page-header no-print">
          <div>
            <h2>Painel Fiscal — Auxiliar Administrativo</h2>
            <p class="subtitle">
              Acompanhe se os professores preencheram os critérios avaliativos e visualize/imprima os documentos completos.
            </p>
          </div>
          <div class="header-actions">
            <div class="editor-stepper">
              <button type="button" class="step-pill ${activeMode === 'fiscal' ? 'active' : ''}" data-amode="fiscal">
                Painel de Acompanhamento
              </button>
              <button type="button" class="step-pill ${activeMode === 'viewer' ? 'active' : ''}" data-amode="viewer">
                Visualizar / Imprimir Documento
              </button>
            </div>
            <button type="button" class="btn btn-outline" id="btn-aux-refresh">Atualizar</button>
          </div>
        </div>

        ${activeMode === 'fiscal' ? renderFiscalPanel() : renderFullViewer()}
      </div>
    `;

    container.querySelectorAll('#aux-a4-preview .pdf-page-a4').forEach((sheet) => {
      sheet.style.zoom = String(previewZoom);
    });

    bindEvents();
  }

  function bindEvents() {
    container.querySelectorAll('[data-amode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeMode = btn.dataset.amode;
        render();
      });
    });

    container.querySelector('#btn-aux-refresh')?.addEventListener('click', async () => {
      teachersLoaded = false;
      await onRefresh?.();
      await loadTeachersIfNeeded();
    });

    container.querySelector('#fiscal-search')?.addEventListener('input', (e) => {
      searchTerm = e.target.value;
      render();
      const input = container.querySelector('#fiscal-search');
      if (input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    });

    container.querySelector('#fiscal-bimester')?.addEventListener('change', (e) => {
      filterBimester = e.target.value;
      render();
    });

    container.querySelector('#fiscal-status')?.addEventListener('change', (e) => {
      filterStatus = e.target.value;
      render();
    });

    container.querySelectorAll('[data-view-doc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedDocId = btn.dataset.viewDoc;
        activeMode = 'viewer';
        render();
      });
    });

    container.querySelectorAll('[data-print-doc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedDocId = btn.dataset.printDoc;
        activeMode = 'viewer';
        render();
        setTimeout(() => window.print(), 140);
      });
    });

    container.querySelector('#aux-doc-select')?.addEventListener('change', (e) => {
      selectedDocId = e.target.value;
      render();
    });

    container.querySelectorAll('[data-azoom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        previewZoom = Number(btn.dataset.azoom);
        render();
      });
    });

    container.querySelector('#btn-aux-print')?.addEventListener('click', () => {
      window.print();
    });
  }

  render();
  loadTeachersIfNeeded();
}
