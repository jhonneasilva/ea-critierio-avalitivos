import { api } from '../api.js';
import { escapeHtml } from '../document-renderer.js';
import { formatIsoToBr } from '../calendar-engine.js';

export function renderDocumentsListView(
  container,
  { documents, onCreateNew, onEdit, onPreviewPrint, onRefresh, showToast }
) {
  let filterBimester = 'all';
  let filterYear = 'all';
  let searchQuery = '';

  const years = [...new Set(documents.map((d) => Number(d.year)).filter(Boolean))].sort(
    (a, b) => b - a
  );

  function render() {
    const filtered = documents.filter((doc) => {
      if (filterBimester !== 'all' && Number(doc.bimester) !== Number(filterBimester)) {
        return false;
      }
      if (filterYear !== 'all' && Number(doc.year) !== Number(filterYear)) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${doc.segment} ${doc.classCode} ${doc.title} ${doc.year}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    container.innerHTML = `
      <div class="page-container">
        <div class="page-header-row">
          <div>
            <h1 class="page-title">Critérios Avaliativos e Cronograma — Documentos Completos</h1>
            <p class="page-subtitle">
              Prepare o esqueleto completo: Página 1 (Calendários), Página 2 (AV.2 / REC.) e Páginas 3+ (Disciplinas, Blocos e Valores).
            </p>
          </div>
          <button type="button" class="btn btn-primary" id="btn-new-skeleton">
            + Novo Documento Completo
          </button>
        </div>

        <div class="toolbar-card">
          <div class="toolbar-filters">
            <input
              type="search"
              id="filter-search"
              class="input-control"
              placeholder="Buscar turma ou segmento (ex: EFUND01, Fundamental II)..."
              value="${escapeHtml(searchQuery)}"
            />
            <select id="filter-year" class="input-control input-sm">
              <option value="all">Todos os anos</option>
              ${years
                .map(
                  (y) =>
                    `<option value="${y}" ${String(filterYear) === String(y) ? 'selected' : ''}>${y}</option>`
                )
                .join('')}
            </select>
            <select id="filter-bimester" class="input-control input-sm">
              <option value="all">Todos os bimestres</option>
              ${[1, 2, 3, 4]
                .map(
                  (b) =>
                    `<option value="${b}" ${String(filterBimester) === String(b) ? 'selected' : ''}>${b}º Bimestre</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="toolbar-count">${filtered.length} documento(s)</div>
        </div>

        ${
          filtered.length === 0
            ? `
          <div class="empty-state">
            <h3>Nenhum esqueleto encontrado</h3>
            <p>Clique em <strong>+ Novo Esqueleto (Página 1)</strong> para criar o cronograma de um bimestre.</p>
          </div>
        `
            : `
          <div class="doc-cards-grid">
            ${filtered
              .map((doc) => {
                const startBr = formatIsoToBr(doc.dates?.bimesterStart) || '—';
                const endBr = formatIsoToBr(doc.dates?.bimesterEnd) || '—';
                const av1Br = doc.dates?.av1Start
                  ? `${formatIsoToBr(doc.dates.av1Start)} a ${formatIsoToBr(doc.dates.av1End || doc.dates.av1Start)}`
                  : '—';
                const av2Br = doc.dates?.av2Start
                  ? `${formatIsoToBr(doc.dates.av2Start)} a ${formatIsoToBr(doc.dates.av2End || doc.dates.av2Start)}`
                  : '—';
                const isPub = doc.status === 'publicado';

                return `
                  <div class="doc-card" data-id="${escapeHtml(doc.id)}">
                    <div class="doc-card-top">
                      <span class="badge badge-bimester">${doc.bimester}º Bimestre • ${doc.year}</span>
                      <span class="badge ${isPub ? 'badge-success' : 'badge-draft'}">
                        ${isPub ? 'Publicado' : 'Rascunho'}
                      </span>
                    </div>

                    <h3 class="doc-card-title">${escapeHtml(doc.segment || 'ENSINO FUNDAMENTAL')}</h3>
                    <div class="doc-card-code">${escapeHtml(doc.classCode || 'Turma não informada')}</div>

                    <dl class="doc-meta-list">
                      <div><dt>Bimestre:</dt><dd>${startBr} até ${endBr}</dd></div>
                      <div><dt>Semana AV1:</dt><dd>${av1Br}</dd></div>
                      <div><dt>Semana AV2:</dt><dd>${av2Br}</dd></div>
                    </dl>

                    <div class="doc-card-actions">
                      <button type="button" class="btn btn-primary btn-sm" data-action="edit">
                        Editar Esqueleto
                      </button>
                      <button type="button" class="btn btn-secondary btn-sm" data-action="print">
                        Ver / PDF
                      </button>
                      <button type="button" class="btn btn-ghost btn-sm" data-action="duplicate" title="Duplicar calendário para outra turma">
                        Duplicar
                      </button>
                      <button type="button" class="btn btn-danger-ghost btn-sm" data-action="delete" title="Excluir">
                        Excluir
                      </button>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        `
        }
      </div>
    `;

    container.querySelector('#btn-new-skeleton').addEventListener('click', onCreateNew);

    container.querySelector('#filter-search').addEventListener('input', (e) => {
      searchQuery = e.target.value;
      render();
      const el = container.querySelector('#filter-search');
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });

    container.querySelector('#filter-year').addEventListener('change', (e) => {
      filterYear = e.target.value;
      render();
    });

    container.querySelector('#filter-bimester').addEventListener('change', (e) => {
      filterBimester = e.target.value;
      render();
    });

    container.querySelectorAll('.doc-card').forEach((card) => {
      const docId = card.dataset.id;
      const doc = documents.find((d) => d.id === docId);

      card.querySelector('[data-action="edit"]').addEventListener('click', () => onEdit(doc));
      card.querySelector('[data-action="print"]').addEventListener('click', () => onPreviewPrint(doc));

      card.querySelector('[data-action="duplicate"]').addEventListener('click', async () => {
        const nextCode = window.prompt(
          'Informe o código da nova turma para duplicar este calendário (ex: EFUND09MA/MB):',
          doc.classCode
        );
        if (!nextCode || !nextCode.trim()) return;
        try {
          const res = await api.duplicateDocument(doc.id, { classCode: nextCode.trim() });
          showToast(`Esqueleto duplicado para "${res.document.classCode}".`, 'success');
          await onRefresh();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });

      card.querySelector('[data-action="delete"]').addEventListener('click', async () => {
        const ok = window.confirm(
          `Deseja realmente excluir o esqueleto "${doc.segment} - ${doc.classCode}" (${doc.bimester}º Bimestre/${doc.year})?`
        );
        if (!ok) return;
        try {
          await api.deleteDocument(doc.id);
          showToast('Esqueleto excluído com sucesso.', 'success');
          await onRefresh();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  }

  render();
}
