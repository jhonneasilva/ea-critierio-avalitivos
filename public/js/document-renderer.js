import {
  LEGEND_CATEGORIES,
  LEGEND_MAP,
  WEEKDAY_LETTERS,
  DEFAULT_SUBTITLE_NOTE,
  DEFAULT_FOOTER_MESSAGE,
  buildMonthGrid,
  computeDateStatusMap,
  resolveDisplayedMonths,
} from './calendar-engine.js';
import {
  ensurePage2,
  formatEntryDateText,
  formatCoordCellValue,
} from './page2-model.js';
import {
  RECOVERY_FOOTER_UNICA,
  RECOVERY_FOOTER_CONTINUA,
  getAv2StandardCriteria,
  resolvePage2DateForSubject,
} from './page3-model.js';

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Converte marcação ==destaque== em marca-texto amarelo oficial (#FFFF00) de forma segura.
 */
function renderHighlightedText(rawText) {
  const escaped = escapeHtml(rawText || '');
  return escaped.replace(
    /==(.+?)==/g,
    '<span class="pdf-highlight-yellow-inline">$1</span>'
  );
}

function renderChoiceBadgeSvg(scale = 1) {
  const width = Math.round(170 * scale);
  const height = Math.round(52 * scale);
  return `
    <svg class="ea-choice-svg" width="${width}" height="${height}" viewBox="0 0 220 68" xmlns="http://www.w3.org/2000/svg" aria-label="Uma escolha para a vida">
      <path d="M12 20 L12 10 L22 10" fill="none" stroke="#DCE7F5" stroke-width="2.2" stroke-linecap="square"/>
      <path d="M208 46 L208 56 L198 56" fill="none" stroke="#DCE7F5" stroke-width="2.2" stroke-linecap="square"/>
      <text x="58" y="18" fill="#E8F1FA" font-family="Arial, Helvetica, sans-serif" font-size="11.5" font-weight="600" letter-spacing="0.4">Uma</text>
      <text x="20" y="45" fill="#1AB7EA" font-family="Arial, Helvetica, sans-serif" font-size="33" font-weight="900" letter-spacing="-1">esc</text>
      <circle cx="96" cy="34" r="14.5" fill="#FFD200"/>
      <path d="M89.5 34.2 L94.2 39 L103 28.5" fill="none" stroke="#FFFFFF" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
      <text x="112" y="45" fill="#1AB7EA" font-family="Arial, Helvetica, sans-serif" font-size="33" font-weight="900" letter-spacing="-1">lha</text>
      <text x="58" y="59" fill="#DCE7F5" font-family="Arial, Helvetica, sans-serif" font-size="8.5" font-weight="600" letter-spacing="3.6">PARA A VIDA.</text>
    </svg>
  `;
}

function renderAdventistLogoMarkSvg(size = 34, color = '#FFFFFF') {
  return `
    <svg width="${size}" height="${size}" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path d="M25 8 L40 8 L56 56 L43 56 L38.5 41 L21 41 L16 56 L4 56 Z" fill="${color}"/>
      <polygon points="30.5,20 24.5,33 36.2,33" fill="#0B2256"/>
      <path d="M8 24 L27 24 L24 30 L8 30 Z" fill="${color}" opacity="0.95"/>
      <path d="M5 35 L22 35 L19.5 40.5 L5 40.5 Z" fill="${color}" opacity="0.88"/>
    </svg>
  `;
}

function renderWatermarkSvg() {
  return `
    <svg class="pdf-watermark-svg" viewBox="0 0 220 220" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path d="M86 18 L138 18 L194 202 L149 202 L134 150 L72 150 L54 202 L14 202 Z" fill="none" stroke="#9AA8BC" stroke-width="5"/>
      <polygon points="108,62 84,118 128,118" fill="none" stroke="#9AA8BC" stroke-width="4.5"/>
      <path d="M26 84 L92 84 L82 104 L26 104 Z" fill="none" stroke="#9AA8BC" stroke-width="4"/>
      <path d="M18 122 L76 122 L67 141 L18 141 Z" fill="none" stroke="#9AA8BC" stroke-width="4"/>
    </svg>
  `;
}

function renderHeader(settings) {
  if (settings?.headerImageDataUrl) {
    return `
      <header class="pdf-header pdf-header-custom">
        <img src="${settings.headerImageDataUrl}" alt="Cabeçalho Educação Adventista" class="pdf-banner-img" />
      </header>
    `;
  }

  const assoc = escapeHtml(settings?.associationName || 'ASSOCIAÇÃO PAULISTA SUDESTE');
  const assocLines = assoc.split(/\s+/).filter(Boolean);
  const hashtag = escapeHtml(settings?.campaignHashtag || '#EA130Anos');

  return `
    <header class="pdf-header">
      <div class="pdf-header-glow"></div>
      <div class="pdf-header-inner">
        <div class="pdf-header-left">
          <div class="pdf-ea-brand-row">
            <div class="pdf-ea-logo-group">
              ${renderAdventistLogoMarkSvg(32, '#FFFFFF')}
              <div class="pdf-ea-title">
                <span>Educação</span>
                <span>Adventista</span>
              </div>
            </div>
            <div class="pdf-ea-divider"></div>
            <div class="pdf-ea-assoc">
              ${assocLines.map((word) => `<span>${word}</span>`).join('')}
            </div>
          </div>
          <div class="pdf-ea-hashtag">
            <strong>${hashtag.replace(/Anos$/i, '')}</strong><span>${/Anos$/i.test(hashtag) ? 'Anos' : ''}</span>
          </div>
        </div>
        <div class="pdf-header-right">
          ${renderChoiceBadgeSvg(1)}
        </div>
      </div>
    </header>
  `;
}

function renderFooter(settings) {
  if (settings?.footerImageDataUrl) {
    return `
      <footer class="pdf-footer pdf-footer-custom">
        <img src="${settings.footerImageDataUrl}" alt="Rodapé Colégio Adventista de Guarujá" class="pdf-banner-img" />
      </footer>
    `;
  }

  const schoolName = escapeHtml(settings?.schoolName || 'Colégio Adventista de Guarujá');
  const phone = escapeHtml(settings?.schoolPhone || '(13) 3308-3600');
  const email = escapeHtml(settings?.schoolEmail || 'contato.guaruja@adm.educadventista.org');
  const website = escapeHtml(settings?.schoolWebsite || 'guaruja.educacaoadventista.org.br');
  const address = escapeHtml(
    settings?.schoolAddress ||
      'R. Carmelinda Neves Viêira, 67 - Jardim Três Marias, Guarujá - SP, 11440-420'
  );

  return `
    <footer class="pdf-footer">
      <div class="pdf-footer-glow"></div>
      <div class="pdf-footer-inner">
        <div class="pdf-footer-left">
          <div class="pdf-footer-school">${schoolName}</div>
          <div class="pdf-footer-rule"></div>
          <ul class="pdf-footer-contacts">
            <li>
              <span class="pdf-contact-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="12" height="12"><path fill="#091D4D" d="M6.62 10.79a15.05 15.05 0 006.59 6.59l2.2-2.2a1 1 0 011.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 011 1V20a1 1 0 01-1 1C10.61 21 3 13.39 3 4a1 1 0 011-1h3.5a1 1 0 011 1c0 1.25.2 2.46.57 3.58a1 1 0 01-.24 1.01l-2.21 2.2z"/></svg>
              </span>
              <span>${phone}</span>
            </li>
            <li>
              <span class="pdf-contact-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="12" height="12"><path fill="#091D4D" d="M20 4H4a2 2 0 00-2 2v12a2 2 0 002 2h16a2 2 0 002-2V6a2 2 0 00-2-2zm0 4l-8 5-8-5V6l8 5 8-5v2z"/></svg>
              </span>
              <span>${email}</span>
            </li>
            <li>
              <span class="pdf-contact-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="12" height="12"><path fill="#091D4D" d="M12 2a10 10 0 100 20 10 10 0 000-20zm6.93 9h-3.17a15.3 15.3 0 00-1.38-5.01A8.03 8.03 0 0118.93 11zM12 4.04c.83 1.2 1.48 2.53 1.91 3.96h-3.82c.43-1.43 1.08-2.76 1.91-3.96zM4.26 14A8.26 8.26 0 014 12c0-.68.09-1.35.26-2h3.38c-.08.66-.14 1.32-.14 2s.06 1.34.14 2H4.26zm.81 2h3.17a15.3 15.3 0 001.38 5.01A8.03 8.03 0 015.07 16zm3.17-8H5.07a8.03 8.03 0 014.55-5.01A15.3 15.3 0 008.24 8zM12 19.96c-.83-1.2-1.48-2.53-1.91-3.96h3.82c-.43 1.43-1.08 2.76-1.91 3.96zM14.34 14H9.66c-.09-.66-.16-1.32-.16-2s.07-1.35.16-2h4.68c.09.65.16 1.32.16 2s-.07 1.34-.16 2zm.28 7.01A15.3 15.3 0 0016 16h3.17a8.03 8.03 0 01-4.55 5.01zM16.36 14c.08-.66.14-1.32.14-2s-.06-1.34-.14-2h3.38c.17.65.26 1.32.26 2s-.09 1.35-.26 2h-3.38z"/></svg>
              </span>
              <span>${website}</span>
            </li>
            <li>
              <span class="pdf-contact-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="12" height="12"><path fill="#091D4D" d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 110-5 2.5 2.5 0 010 5z"/></svg>
              </span>
              <span>${address}</span>
            </li>
          </ul>
        </div>
        <div class="pdf-footer-right">
          ${renderChoiceBadgeSvg(0.84)}
        </div>
      </div>
    </footer>
  `;
}

function renderSingleMonthTable(monthSpec, statusMap, autoHolidays, interactive) {
  const grid = buildMonthGrid(monthSpec.year, monthSpec.month);

  const rowsHtml = grid.weeks
    .map((week) => {
      const cellsHtml = week
        .map((cell) => {
          if (!cell) {
            return `<td class="pdf-cal-empty"></td>`;
          }
          const info = statusMap.get(cell.iso);
          const cat = info?.category ? LEGEND_MAP[info.category] : null;
          const styleAttr = cat
            ? `style="background-color:${cat.color};color:${cat.textColor};"`
            : '';
          const autoHol = autoHolidays.get(cell.iso);
          const tooltipParts = [cell.iso.split('-').reverse().join('/')];
          if (cat) tooltipParts.push(cat.label);
          if (autoHol) tooltipParts.push(`Feriado: ${autoHol.name}`);
          if (interactive) tooltipParts.push('Clique para aplicar a cor selecionada');

          const classes = ['pdf-cal-day'];
          if (cat) classes.push(`pdf-cat-${cat.key}`);
          if (interactive) classes.push('pdf-cal-clickable');

          return `<td class="${classes.join(' ')}" ${styleAttr} data-iso="${cell.iso}" title="${escapeHtml(tooltipParts.join(' — '))}">${cell.day}</td>`;
        })
        .join('');
      return `<tr>${cellsHtml}</tr>`;
    })
    .join('');

  return `
    <table class="pdf-cal-table">
      <thead>
        <tr>
          <th colspan="7" class="pdf-cal-month-title">${escapeHtml(grid.title)}</th>
        </tr>
        <tr>
          ${WEEKDAY_LETTERS.map((l) => `<th class="pdf-cal-weekday">${l}</th>`).join('')}
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>
  `;
}

/**
 * Renderiza a Página 1 completa em formato A4 seguindo fielmente o Design System dos PDFs.
 */
export function renderPage1Html(doc, settings = {}, options = {}) {
  const interactive = Boolean(options.interactive);
  const { statusMap, autoHolidays } = computeDateStatusMap(doc);
  const months = resolveDisplayedMonths(doc);

  const mainTitle = escapeHtml(
    doc.title || 'CRITÉRIOS AVALIATIVOS E CRONOGRAMA DAS ATIVIDADES'
  );
  const segment = escapeHtml(doc.segment || 'ENSINO FUNDAMENTAL I');
  const classCode = escapeHtml(doc.classCode || '');
  const line2 = classCode ? `${segment} - ${classCode}` : segment;
  const subtitleNote = escapeHtml(doc.subtitleNote || DEFAULT_SUBTITLE_NOTE);
  const footerMessage = escapeHtml(doc.footerMessage || DEFAULT_FOOTER_MESSAGE);

  const colCount = Math.min(Math.max(months.length, 1), 4);
  const calendarsHtml = months
    .map((m) => renderSingleMonthTable(m, statusMap, autoHolidays, interactive))
    .join('');

  const legendRowsHtml = LEGEND_CATEGORIES.map(
    (item) => `
      <tr>
        <td class="pdf-legend-swatch" style="background-color:${item.color};"></td>
        <td class="pdf-legend-label">${escapeHtml(item.label)}</td>
      </tr>
    `
  ).join('');

  const watermarkHtml = settings?.watermarkImageDataUrl
    ? `<img src="${settings.watermarkImageDataUrl}" alt="" class="pdf-watermark-img" />`
    : renderWatermarkSvg();

  return `
    <article class="pdf-page-a4 ${interactive ? 'pdf-page-interactive' : ''}">
      ${renderHeader(settings)}

      <main class="pdf-body">
        <section class="pdf-title-block">
          <h1 class="pdf-main-title">${mainTitle}</h1>
          <h2 class="pdf-sub-title">${line2}</h2>
          <p class="pdf-notice-line">
            <span class="pdf-highlight-yellow">${subtitleNote}</span>
          </p>
        </section>

        <section class="pdf-calendars-section">
          <div class="pdf-calendars-grid pdf-cols-${colCount}">
            ${calendarsHtml}
          </div>
        </section>

        <section class="pdf-legend-section">
          <div class="pdf-watermark-layer" aria-hidden="true">
            ${watermarkHtml}
          </div>
          <table class="pdf-legend-table">
            <thead>
              <tr>
                <th colspan="2" class="pdf-legend-header">Legendas (importantes):</th>
              </tr>
            </thead>
            <tbody>
              ${legendRowsHtml}
            </tbody>
          </table>
        </section>

        <section class="pdf-message-section">
          <p class="pdf-family-message">${footerMessage}</p>
        </section>
      </main>

      ${renderFooter(settings)}
    </article>
  `;
}

function renderAv1CellHtml(item) {
  const entries = Array.isArray(item?.entries) ? item.entries : [];
  if (entries.length === 0) {
    return `<span class="pdf-org-empty">&nbsp;</span>`;
  }

  return entries
    .map((entry) => {
      const dateStr = formatEntryDateText(entry);
      const series = (entry.series || '').trim();
      if (series && dateStr) {
        return `
          <div class="pdf-org-entry-block">
            <div class="pdf-org-series">${escapeHtml(series)}</div>
            <div class="pdf-org-date">${escapeHtml(dateStr)}</div>
          </div>
        `;
      }
      if (series) {
        return `<div class="pdf-org-entry-block"><div class="pdf-org-series">${escapeHtml(series)}</div></div>`;
      }
      return `<div class="pdf-org-entry-block"><div class="pdf-org-date">${escapeHtml(dateStr)}</div></div>`;
    })
    .join('');
}

/**
 * Renderiza a Página 2 completa em formato A4:
 * - Calendário Organizacional – AV.1 (preenchido pelos professores)
 * - Calendário Organizacional – AV.2 (preenchido pela Coordenação)
 * - Calendário Organizacional – REC. (preenchido pela Coordenação)
 * - Orientações Importantes – Produtividades & Recuperação Única
 */
export function renderPage2Html(doc, settings = {}) {
  const p2 = ensurePage2(doc);
  const av1Cols = Array.isArray(p2.av1) && p2.av1.length > 0
    ? p2.av1
    : p2.columns.map((s) => ({ subject: s, entries: [] }));
  const coordCols = p2.columns || [];

  const av1Count = Math.max(av1Cols.length, 1);
  const coordCount = Math.max(coordCols.length, 1);

  return `
    <article class="pdf-page-a4 pdf-page-2">
      ${renderHeader(settings)}

      <main class="pdf-body pdf-body-p2">
        <!-- TABELA AV.1 -->
        <table class="pdf-org-table ${av1Count > 6 ? 'pdf-org-compact' : ''}">
          <thead>
            <tr>
              <th colspan="${av1Count}" class="pdf-org-banner">Calendário Organizacional – AV.1</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              ${av1Cols
                .map(
                  (col) => `
                <td class="pdf-org-dates-cell">
                  ${renderAv1CellHtml(col)}
                </td>
              `
                )
                .join('')}
            </tr>
            <tr>
              ${av1Cols
                .map(
                  (col) => `
                <td class="pdf-org-subject-cell">${escapeHtml(col.subject)}</td>
              `
                )
                .join('')}
            </tr>
          </tbody>
        </table>

        <!-- TABELA AV.2 -->
        <table class="pdf-org-table ${coordCount > 6 ? 'pdf-org-compact' : ''}">
          <thead>
            <tr>
              <th colspan="${coordCount}" class="pdf-org-banner">Calendário Organizacional – AV.2</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              ${coordCols
                .map(
                  (subj) => `
                <td class="pdf-org-dates-cell pdf-org-single-row">
                  ${escapeHtml(formatCoordCellValue(p2.av2?.[subj])) || '&nbsp;'}
                </td>
              `
                )
                .join('')}
            </tr>
            <tr>
              ${coordCols
                .map(
                  (subj) => `
                <td class="pdf-org-subject-cell">${escapeHtml(subj)}</td>
              `
                )
                .join('')}
            </tr>
          </tbody>
        </table>

        <!-- TABELA REC. -->
        <table class="pdf-org-table ${coordCount > 6 ? 'pdf-org-compact' : ''}">
          <thead>
            <tr>
              <th colspan="${coordCount}" class="pdf-org-banner">Calendário Organizacional – REC.</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              ${coordCols
                .map(
                  (subj) => `
                <td class="pdf-org-dates-cell pdf-org-single-row">
                  ${escapeHtml(formatCoordCellValue(p2.rec?.[subj])) || '&nbsp;'}
                </td>
              `
                )
                .join('')}
            </tr>
            <tr>
              ${coordCols
                .map(
                  (subj) => `
                <td class="pdf-org-subject-cell">${escapeHtml(subj)}</td>
              `
                )
                .join('')}
            </tr>
          </tbody>
        </table>

        <!-- ORIENTAÇÕES PADRÃO -->
        <section class="pdf-orientations-block">
          <div class="pdf-orientation-group">
            <h3 class="pdf-orientation-title">${escapeHtml(p2.productivityTitle)}</h3>
            <p class="pdf-orientation-text">${renderHighlightedText(p2.productivityText)}</p>
          </div>

          <div class="pdf-orientation-group">
            <h3 class="pdf-orientation-title">${escapeHtml(p2.recoveryTitle)}</h3>
            <p class="pdf-orientation-text">${renderHighlightedText(p2.recoveryParagraph1)}</p>
            <p class="pdf-orientation-text">${renderHighlightedText(p2.recoveryParagraph2)}</p>
            <p class="pdf-orientation-text pdf-orientation-list-intro">${renderHighlightedText(p2.recoveryListIntro)}</p>
            <ul class="pdf-orientation-bullets">
              ${(p2.recoveryBullets || [])
                .map((b) => `<li>${renderHighlightedText(b)}</li>`)
                .join('')}
            </ul>
          </div>
        </section>
      </main>

      ${renderFooter(settings)}
    </article>
  `;
}

/**
 * Formata texto estruturado de critério/conteúdo preservando quebras de linha
 * e aplicando recuo automático em itens numerados (1. ..., 2. ...) e marcadores (• / -).
 */
function renderStructuredCriteriaHtml(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return '&nbsp;';

  const lines = text.split(/\r?\n/);
  return lines
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return `<div class="pdf-crit-spacer"></div>`;
      if (/^\d+\.\s+/.test(trimmed)) {
        return `<div class="pdf-crit-numbered">${escapeHtml(trimmed)}</div>`;
      }
      if (/^[•\-*]\s+/.test(trimmed)) {
        return `<div class="pdf-crit-bullet">${escapeHtml(trimmed.replace(/^[\-*]\s+/, '• '))}</div>`;
      }
      return `<div class="pdf-crit-line">${escapeHtml(trimmed)}</div>`;
    })
    .join('');
}

/**
 * Renderiza uma Página de Disciplina (Páginas 3+) fiel ao padrão visual dos PDFs:
 * - Banner azul #0070C0 com nome da disciplina em branco negrito
 * - Cabeçalho amarelo-ouro #FFC000 (DATA | VALOR | OBJETO DE CONHECIMENTO | CRITÉRIO DE CORREÇÃO)
 * - Primeira coluna vertical inclinada (-90°) em azul #0070C0 (AV.1, AV.2, REDAÇÃO, PRODUTIVIDADE)
 * - Células em azul-claro #8EAADB com texto preto negrito
 * - Rodapé azul #0070C0 com data da REC. puxada da Página 2 + texto padrão fixo
 */
export function renderSubjectPageHtml(doc, subjectPage, settings = {}) {
  const blocks = Array.isArray(subjectPage?.blocks) ? subjectPage.blocks : [];
  const av2Default = getAv2StandardCriteria(doc.segment);

  const bodyRowsHtml = blocks
    .map((blk) => {
      const items = Array.isArray(blk.items) && blk.items.length > 0
        ? blk.items
        : [{ id: 'empty', dateText: '', value: '', content: '', criteria: '' }];

      return items
        .map((itm, idx) => {
          const isAv1 = blk.type === 'AV.1';
          const isAv2 = blk.type === 'AV.2';

          const displayDate = isAv1
            ? resolvePage2DateForSubject(doc, subjectPage.subject, 'AV.1')
            : isAv2
              ? resolvePage2DateForSubject(doc, subjectPage.subject, 'AV.2')
              : itm.dateText || '';

          const displayCriteria = isAv2
            ? itm.criteria || av2Default
            : itm.criteria || '';

          const verticalLabelCell =
            idx === 0
              ? `<td rowspan="${items.length}" class="pdf-disc-vlabel-cell"><div class="pdf-disc-vlabel">${escapeHtml(blk.type)}</div></td>`
              : '';

          return `
            <tr class="pdf-disc-row">
              ${verticalLabelCell}
              <td class="pdf-disc-date-cell">${escapeHtml(displayDate).replace(/\n/g, '<br/>') || '&nbsp;'}</td>
              <td class="pdf-disc-val-cell">${escapeHtml(itm.value || '') || '&nbsp;'}</td>
              <td class="pdf-disc-content-cell">${renderStructuredCriteriaHtml(itm.content)}</td>
              <td class="pdf-disc-criteria-cell">${renderStructuredCriteriaHtml(displayCriteria)}</td>
            </tr>
          `;
        })
        .join('');
    })
    .join('');

  const isContinua = subjectPage?.recoveryType === 'continua';
  const recDate = isContinua
    ? 'CONTÍNUA'
    : resolvePage2DateForSubject(doc, subjectPage?.subject, 'REC') || '—';
  const recFooterText = isContinua ? RECOVERY_FOOTER_CONTINUA : RECOVERY_FOOTER_UNICA;

  return `
    <article class="pdf-page-a4 pdf-page-discipline">
      ${renderHeader(settings)}

      <main class="pdf-body pdf-body-disc">
        <table class="pdf-disc-table">
          <colgroup>
            <col class="col-vlabel" />
            <col class="col-date" />
            <col class="col-val" />
            <col class="col-content" />
            <col class="col-criteria" />
          </colgroup>
          <thead>
            <tr>
              <th colspan="5" class="pdf-disc-title-banner">${escapeHtml((subjectPage?.subject || '').toUpperCase())}</th>
            </tr>
            <tr>
              <th colspan="2" class="pdf-disc-col-header">DATA</th>
              <th class="pdf-disc-col-header">VALOR</th>
              <th class="pdf-disc-col-header">OBJETO DE CONHECIMENTO (CONTEÚDO)</th>
              <th class="pdf-disc-col-header">CRITÉRIO DE CORREÇÃO</th>
            </tr>
          </thead>
          <tbody>
            ${
              bodyRowsHtml ||
              `<tr><td colspan="5" class="pdf-disc-empty-row">Nenhum bloco configurado pela Coordenação.</td></tr>`
            }
            <tr class="pdf-disc-rec-row">
              <td colspan="2" class="pdf-disc-rec-date">${escapeHtml(recDate)}</td>
              <td colspan="3" class="pdf-disc-rec-text">${escapeHtml(recFooterText)}</td>
            </tr>
          </tbody>
        </table>
      </main>

      ${renderFooter(settings)}
    </article>
  `;
}

/**
 * Renderiza o documento completo (Página 1 + Página 2 + Páginas de Disciplinas).
 */
export function renderFullDocumentHtml(doc, settings = {}, options = {}) {
  const subjectPages = Array.isArray(doc.subjectPages) ? doc.subjectPages : [];
  const includeSubjects = options.includeSubjects !== false;

  return `
    <div class="pdf-pages-stack">
      ${renderPage1Html(doc, settings, options)}
      ${renderPage2Html(doc, settings)}
      ${
        includeSubjects
          ? subjectPages.map((sp) => renderSubjectPageHtml(doc, sp, settings)).join('')
          : ''
      }
    </div>
  `;
}
