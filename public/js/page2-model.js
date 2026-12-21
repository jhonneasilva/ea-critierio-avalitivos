/**
 * Modelo, regras de permissão (Regente vs Especialista) e formatação da Página 2:
 * Calendários Organizacionais (AV.1, AV.2, REC.) + Orientações Padrão.
 */

export const REGENTE_DEFAULT_SUBJECTS = [
  'Língua Portuguesa',
  'Geografia',
  'História',
  'Ciências',
  'Matemática',
];

export const REGENTE_ALL_SUBJECTS = [
  'Língua Portuguesa',
  'Geografia',
  'História',
  'Ciências',
  'Matemática',
  'Ensino Religioso',
];

export const SPECIALIST_ONLY_FUND1 = [
  'Arte',
  'Educação Física',
  'Língua Inglesa',
];

export const FUNDAMENTAL_SUBJECT_SUGGESTIONS = [
  'Língua Portuguesa',
  'Geografia',
  'História',
  'Ciências',
  'Matemática',
  'Língua Inglesa',
  'Arte',
  'Educação Física',
  'Ensino Religioso',
  'Redação',
];

export const ALL_SUBJECT_SUGGESTIONS = [
  ...FUNDAMENTAL_SUBJECT_SUGGESTIONS,
  'Física',
  'Química',
  'Biologia',
  'Filosofia',
  'Sociologia',
  'Literatura',
];

export function getSubjectSuggestionsForSegment(segment = '') {
  const seg = String(segment || '').toUpperCase();
  if (seg.includes('MÉDIO') || seg.includes('MEDIO')) {
    return ALL_SUBJECT_SUGGESTIONS;
  }
  return FUNDAMENTAL_SUBJECT_SUGGESTIONS;
}

export const DEFAULT_PAGE2_TEXTS = {
  productivityTitle: 'Orientações Importantes – Produtividades:',
  productivityText:
    'Fiquem atentos às datas de entrega das atividades avaliativas que irão compor a nota de produtividade. As atividades entregues na data estipulada poderão valer até 100% da nota atribuída. Após esse prazo, o valor máximo da atividade passa a ser de 70% da nota atribuída, devendo ser entregue na aula subsequente da respectiva disciplina. As atividades de produtividade e as tarefas de casa serão solicitadas por meio da plataforma E-Class. Ressaltamos que essas atividades são extremamente importantes para a composição da média bimestral.',
  recoveryTitle: 'Orientações Importantes – Recuperação Única:',
  recoveryParagraph1:
    'Reforçamos que, em caso de ausência em dias de Avaliações (AV1 e AV2), devidamente justificada por atestado médico ==nominal ao aluno==, o documento deverá ser encaminhado imediatamente ao SOE. Nessas situações, o aluno será avaliado na semana de recuperação, mesmo mediante a apresentação do atestado.',
  recoveryParagraph2:
    '==Após esse período==, caso haja necessidade, o SOE realizará o agendamento da Avaliação Substitutiva.',
  recoveryListIntro:
    'Ressaltamos ainda que o aluno deverá realizar a Recuperação Única ao final do bimestre nos seguintes casos:',
  recoveryBullets: [
    'ausência em AV1 ou AV2;',
    'obtenção de nota inferior a 6,0 em qualquer um dos instrumentos avaliativos (AV1 ou AV2).',
  ],
};

export function normalizeSubjectKey(str) {
  return String(str || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function createDefaultPage2() {
  const cols = [...REGENTE_DEFAULT_SUBJECTS];
  return {
    columns: cols,
    av1: cols.map((subject) => ({
      subject,
      entries: [],
      updatedBy: null,
      updatedByName: '',
      updatedAt: null,
    })),
    av2: Object.fromEntries(cols.map((s) => [s, { date: '', customText: '' }])),
    rec: Object.fromEntries(cols.map((s) => [s, { date: '', customText: '' }])),
    ...structuredClone(DEFAULT_PAGE2_TEXTS),
  };
}

export function ensurePage2(doc) {
  if (!doc.page2 || typeof doc.page2 !== 'object') {
    doc.page2 = createDefaultPage2();
    return doc.page2;
  }
  const p2 = doc.page2;
  if (!Array.isArray(p2.columns) || p2.columns.length === 0) {
    p2.columns = [...REGENTE_DEFAULT_SUBJECTS];
  }
  if (!Array.isArray(p2.av1)) {
    p2.av1 = p2.columns.map((subject) => ({ subject, entries: [] }));
  }
  if (!p2.av2 || typeof p2.av2 !== 'object') p2.av2 = {};
  if (!p2.rec || typeof p2.rec !== 'object') p2.rec = {};
  for (const col of p2.columns) {
    if (!p2.av2[col]) p2.av2[col] = { date: '', customText: '' };
    if (!p2.rec[col]) p2.rec[col] = { date: '', customText: '' };
  }
  p2.productivityTitle = p2.productivityTitle || DEFAULT_PAGE2_TEXTS.productivityTitle;
  p2.productivityText = p2.productivityText || DEFAULT_PAGE2_TEXTS.productivityText;
  p2.recoveryTitle = p2.recoveryTitle || DEFAULT_PAGE2_TEXTS.recoveryTitle;
  p2.recoveryParagraph1 = p2.recoveryParagraph1 || DEFAULT_PAGE2_TEXTS.recoveryParagraph1;
  p2.recoveryParagraph2 = p2.recoveryParagraph2 || DEFAULT_PAGE2_TEXTS.recoveryParagraph2;
  p2.recoveryListIntro = p2.recoveryListIntro || DEFAULT_PAGE2_TEXTS.recoveryListIntro;
  if (!Array.isArray(p2.recoveryBullets) || p2.recoveryBullets.length === 0) {
    p2.recoveryBullets = [...DEFAULT_PAGE2_TEXTS.recoveryBullets];
  }
  return p2;
}

export function formatIsoToDayMonth(iso) {
  if (!iso) return '';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(iso);
  return `${m[3]}/${m[2]}`;
}

/**
 * Formata uma lista de datas ISO conforme o padrão dos PDFs:
 * 1 data: "22/10"
 * 2 datas: "22/10 e 27/10"
 * 3+ datas: "22/10, 23/10, 26/10"
 */
export function formatDateListShort(dates) {
  const clean = (dates || []).map(formatIsoToDayMonth).filter(Boolean);
  if (clean.length === 0) return '';
  if (clean.length === 1) return clean[0];
  if (clean.length === 2) return `${clean[0]} e ${clean[1]}`;
  return clean.join(', ');
}

export function formatEntryDateText(entry) {
  if (!entry) return '';
  if (entry.mode === 'text' && entry.customText) {
    return entry.customText;
  }
  if (entry.mode === 'range') {
    const s = formatIsoToDayMonth(entry.startDate);
    const e = formatIsoToDayMonth(entry.endDate);
    if (s && e && s !== e) return `${s} a ${e}`;
    return s || e || '';
  }
  if (Array.isArray(entry.dates) && entry.dates.length > 0) {
    return formatDateListShort(entry.dates);
  }
  return entry.customText || '';
}

export function formatCoordCellValue(cellObj) {
  if (!cellObj) return '';
  if (typeof cellObj === 'string') return cellObj;
  if (cellObj.customText && cellObj.customText.trim()) return cellObj.customText.trim();
  if (cellObj.date) return formatIsoToDayMonth(cellObj.date);
  return '';
}

/**
 * Retorna a lista de disciplinas que o usuário logado tem permissão de editar na AV.1.
 */
export function getAllowedSubjectsForUser(user) {
  if (!user) return [];
  if (user.role === 'ti' || user.role === 'coordenacao') {
    return [...ALL_SUBJECT_SUGGESTIONS];
  }
  if (user.role !== 'professor') return [];

  const specialistOnlyNorm = SPECIALIST_ONLY_FUND1.map(normalizeSubjectKey);

  if (user.teacherType === 'especialista') {
    return Array.isArray(user.subjects) ? user.subjects.filter(Boolean) : [];
  }

  // Regente (1º ao 5º ano): sempre tem acesso a todas as disciplinas de regência
  // (+ eventuais extras definidas pelo TI), excluindo Arte, Educação Física e Língua Inglesa
  const merged = [...REGENTE_ALL_SUBJECTS];
  for (const s of user.subjects || []) {
    if (s && !merged.some((m) => normalizeSubjectKey(m) === normalizeSubjectKey(s))) {
      merged.push(s);
    }
  }
  return merged.filter((s) => !specialistOnlyNorm.includes(normalizeSubjectKey(s)));
}

export function canUserEditSubject(user, subjectName) {
  if (!user || !subjectName) return false;
  if (user.role === 'ti' || user.role === 'coordenacao') return true;
  if (user.role !== 'professor') return false;
  const allowed = getAllowedSubjectsForUser(user).map(normalizeSubjectKey);
  return allowed.includes(normalizeSubjectKey(subjectName));
}
