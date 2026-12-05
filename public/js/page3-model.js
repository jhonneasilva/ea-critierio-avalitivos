import {
  ensurePage2,
  formatEntryDateText,
  formatCoordCellValue,
  normalizeSubjectKey,
} from './page2-model.js';

export const BLOCK_TYPES = ['AV.1', 'AV.2', 'REDAÇÃO', 'PRODUTIVIDADE'];

export const AV2_STANDARD_CRITERIA_FUND1 = `AVALIAÇÃO IMPRESSA:

Execução da avaliação em sala de aula, sem consulta ao material didático, a correção considerará o desempenho do aluno de acordo com sua fase de alfabetização, observando a compreensão das propostas, as tentativas de resposta, os acertos e erros.
1. A avaliação será composta por 10 questões. (1,0 cada)`;

export const AV2_STANDARD_CRITERIA_DEFAULT = `AVALIAÇÃO IMPRESSA:

Execução da avaliação em sala de aula, sem consulta ao material didático, a correção considerará o desempenho do aluno, observando a compreensão das propostas, as tentativas de resposta, os acertos e erros.
1. A avaliação será composta por 10 questões. (1,0 cada)`;

export const RECOVERY_FOOTER_UNICA =
  'RECUPERAÇÃO ÚNICA CONTEMPLA O CONTEÚDO DA AV1 E AV2';

export const RECOVERY_FOOTER_CONTINUA =
  'AS ATIVIDADES DE RECUPERAÇÃO ACONTECERÃO DURANTE AS AULAS';

export function getAv2StandardCriteria(segment = '') {
  const seg = String(segment || '').toUpperCase();
  if (seg.includes('FUNDAMENTAL I') && !seg.includes('FUNDAMENTAL II')) {
    return AV2_STANDARD_CRITERIA_FUND1;
  }
  return AV2_STANDARD_CRITERIA_DEFAULT;
}

export function createSimpleId(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

export function createBlock(type, segment = '') {
  const isAv2 = type === 'AV.2';
  const isAv1 = type === 'AV.1';
  const defaultVal = isAv1 || isAv2 ? '10,0' : type === 'REDAÇÃO' ? '10,0' : '7,0';

  const items = [
    {
      id: createSimpleId('itm'),
      dateText: '',
      value: defaultVal,
      content: '',
      criteria: isAv2 ? getAv2StandardCriteria(segment) : '',
    },
  ];

  // Produtividade por padrão já costuma vir dividida (ex: 7,0 + 3,0) se quiser facilitar, mas 1 linha + botão "+ Dividir nota" é super limpo!
  return {
    id: createSimpleId('blk'),
    type,
    items,
  };
}

export function createSubjectPagePreset(subject, presetType = 'base', segment = '') {
  if (presetType === 'continua') {
    return {
      id: createSimpleId('sp'),
      subject,
      recoveryType: 'continua',
      blocks: [
        {
          id: createSimpleId('blk'),
          type: 'PRODUTIVIDADE',
          items: [
            { id: createSimpleId('itm'), dateText: '', value: '10,0', content: '', criteria: '' },
            { id: createSimpleId('itm'), dateText: '', value: '7,0', content: '', criteria: '' },
            { id: createSimpleId('itm'), dateText: '', value: '3,0', content: '', criteria: '' },
          ],
        },
      ],
      updatedBy: null,
      updatedByName: '',
      updatedAt: null,
    };
  }

  return {
    id: createSimpleId('sp'),
    subject,
    recoveryType: 'unica',
    blocks: [
      createBlock('AV.1', segment),
      createBlock('AV.2', segment),
      {
        id: createSimpleId('blk'),
        type: 'PRODUTIVIDADE',
        items: [
          { id: createSimpleId('itm'), dateText: '', value: '7,0', content: '', criteria: '' },
          { id: createSimpleId('itm'), dateText: '', value: '3,0', content: '', criteria: '' },
        ],
      },
    ],
    updatedBy: null,
    updatedByName: '',
    updatedAt: null,
  };
}

export function createDefaultSubjectPages(segment = '') {
  return [
    createSubjectPagePreset('Língua Portuguesa', 'base', segment),
    createSubjectPagePreset('Geografia', 'base', segment),
    createSubjectPagePreset('História', 'base', segment),
    createSubjectPagePreset('Ciências', 'base', segment),
    createSubjectPagePreset('Matemática', 'base', segment),
    createSubjectPagePreset('Língua Inglesa', 'continua', segment),
    createSubjectPagePreset('Arte', 'continua', segment),
    createSubjectPagePreset('Ensino Religioso', 'continua', segment),
    createSubjectPagePreset('Educação Física', 'continua', segment),
  ];
}

export function ensureSubjectPages(doc) {
  if (!Array.isArray(doc.subjectPages)) {
    doc.subjectPages = [];
  }
  return doc.subjectPages;
}

/**
 * Puxa automaticamente da Página 2 a(s) data(s) da AV.1, AV.2 ou REC. de uma disciplina.
 */
export function resolvePage2DateForSubject(doc, subject, blockType) {
  const p2 = ensurePage2(doc);
  const key = normalizeSubjectKey(subject);

  if (blockType === 'AV.1') {
    const found = (p2.av1 || []).find((a) => normalizeSubjectKey(a.subject) === key);
    if (!found || !Array.isArray(found.entries) || found.entries.length === 0) return '';
    return found.entries
      .map((entry) => {
        const d = formatEntryDateText(entry);
        const s = (entry.series || '').trim();
        if (s && d) return `${s}\n${d}`;
        return s || d;
      })
      .filter(Boolean)
      .join('\n\n');
  }

  if (blockType === 'AV.2') {
    const matchKey = Object.keys(p2.av2 || {}).find((k) => normalizeSubjectKey(k) === key);
    return matchKey ? formatCoordCellValue(p2.av2[matchKey]) : '';
  }

  if (blockType === 'REC') {
    const matchKey = Object.keys(p2.rec || {}).find((k) => normalizeSubjectKey(k) === key);
    return matchKey ? formatCoordCellValue(p2.rec[matchKey]) : '';
  }

  return '';
}
