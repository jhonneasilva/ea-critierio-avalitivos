import { formatIsoDate, getHolidayMap } from './holidays.js';

export const MONTH_NAMES_PT = [
  'JANEIRO',
  'FEVEREIRO',
  'MARÇO',
  'ABRIL',
  'MAIO',
  'JUNHO',
  'JULHO',
  'AGOSTO',
  'SETEMBRO',
  'OUTUBRO',
  'NOVEMBRO',
  'DEZEMBRO',
];

export const WEEKDAY_LETTERS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

/**
 * Cores oficiais EXATAS da legenda e dos calendários conforme os PDFs do Colégio Adventista de Guarujá.
 */
export const LEGEND_CATEGORIES = [
  {
    key: 'bimester_bounds',
    label: 'Início e término do bimestre',
    color: '#8080D8',
    textColor: '#000000',
  },
  {
    key: 'holiday',
    label: 'Recesso ou feriado',
    color: '#FF0000',
    textColor: '#000000',
  },
  {
    key: 'av1',
    label: 'Semana de AV1 (atividades em sala de aula)',
    color: '#A8D08D',
    textColor: '#000000',
  },
  {
    key: 'av2',
    label: 'Semana de AV2',
    color: '#FFC000',
    textColor: '#000000',
  },
  {
    key: 'rec',
    label: 'Semana de Recuperação Única',
    color: '#F8CBAD',
    textColor: '#000000',
  },
  {
    key: 'result',
    label: 'Divulgação Resultado Final',
    color: '#FFFF00',
    textColor: '#000000',
  },
  {
    key: 'substitutive',
    label: 'Provas Substitutivas (agendamento SOE)',
    color: '#D56FD5',
    textColor: '#000000',
  },
];

export const LEGEND_MAP = Object.fromEntries(
  LEGEND_CATEGORIES.map((c) => [c.key, c])
);

export const DEFAULT_SUBTITLE_NOTE =
  'Calendário sujeito a alterações, que serão sempre informadas na plataforma do E-class.';

export const DEFAULT_FOOTER_MESSAGE =
  'Prezadas famílias, com o objetivo de garantir transparência, organização e acompanhamento do processo de ensino-aprendizagem, informamos abaixo o cronograma de avaliações e atividades avaliativas referentes ao bimestre. Este comunicado é elaborado pela equipe pedagógica e professores responsáveis, podendo sofrer ajustes, os quais serão previamente comunicados pelo E-Class (plataforma oficial do colégio).';

export const BIMESTER_DEFAULT_MONTHS = {
  1: [2, 3, 4],
  2: [5, 6, 7],
  3: [8, 9, 10],
  4: [10, 11, 12],
};

export function getDefaultMonthsForBimester(year, bimester) {
  const y = Number(year) || new Date().getFullYear();
  const months = BIMESTER_DEFAULT_MONTHS[Number(bimester)] || [2, 3, 4];
  return months.map((m) => ({ year: y, month: m }));
}

export function getDefaultDatesForBimester(year, bimester) {
  const y = Number(year) || new Date().getFullYear();
  const b = Number(bimester);
  if (b === 1) {
    return {
      bimesterStart: `${y}-02-02`,
      bimesterEnd: `${y}-04-17`,
      av1Start: `${y}-03-02`,
      av1End: `${y}-03-06`,
      av2Start: `${y}-03-30`,
      av2End: `${y}-04-03`,
      recStart: `${y}-04-13`,
      recEnd: `${y}-04-17`,
      resultDates: [`${y}-04-24`],
      substitutiveDates: [`${y}-04-20`],
      extraHolidays: [],
      ignoredAutoHolidays: [],
    };
  }
  if (b === 2) {
    return {
      bimesterStart: `${y}-04-22`,
      bimesterEnd: `${y}-07-03`,
      av1Start: `${y}-05-18`,
      av1End: `${y}-05-22`,
      av2Start: `${y}-06-15`,
      av2End: `${y}-06-19`,
      recStart: `${y}-06-29`,
      recEnd: `${y}-07-03`,
      resultDates: [`${y}-07-06`],
      substitutiveDates: [`${y}-07-02`],
      extraHolidays: [],
      ignoredAutoHolidays: [],
    };
  }
  if (b === 3) {
    return {
      bimesterStart: `${y}-08-03`,
      bimesterEnd: `${y}-10-02`,
      av1Start: `${y}-08-24`,
      av1End: `${y}-08-28`,
      av2Start: `${y}-09-14`,
      av2End: `${y}-09-18`,
      recStart: `${y}-09-28`,
      recEnd: `${y}-10-02`,
      resultDates: [`${y}-10-05`],
      substitutiveDates: [`${y}-10-01`],
      extraHolidays: [],
      ignoredAutoHolidays: [],
    };
  }
  return {
    bimesterStart: `${y}-10-05`,
    bimesterEnd: `${y}-12-11`,
    av1Start: `${y}-10-22`,
    av1End: `${y}-10-28`,
    av2Start: `${y}-11-19`,
    av2End: `${y}-11-26`,
    recStart: `${y}-12-01`,
    recEnd: `${y}-12-07`,
    resultDates: [`${y}-12-14`],
    substitutiveDates: [`${y}-12-08`],
    extraHolidays: [`${y}-10-13`],
    ignoredAutoHolidays: [],
  };
}

function parseIsoDateParts(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m, d };
}

function expandWeekdayRange(startIso, endIso, holidaySet) {
  const start = parseIsoDateParts(startIso);
  const end = parseIsoDateParts(endIso || startIso);
  if (!start || !end) return [];

  const result = [];
  const cur = new Date(Date.UTC(start.y, start.m - 1, start.d));
  const limit = new Date(Date.UTC(end.y, end.m - 1, end.d));

  let guard = 0;
  while (cur <= limit && guard < 120) {
    guard += 1;
    const dow = cur.getUTCDay();
    const iso = formatIsoDate(
      cur.getUTCFullYear(),
      cur.getUTCMonth() + 1,
      cur.getUTCDate()
    );
    // Dias úteis (Seg-Sex) que não sejam feriados/recessos
    if (dow !== 0 && dow !== 6 && !holidaySet.has(iso)) {
      result.push(iso);
    }
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return result;
}

/**
 * Calcula automaticamente quais meses devem ser exibidos com base no bimestre
 * e nas datas preenchidas (garante no mínimo os 3 meses do bimestre).
 */
export function resolveDisplayedMonths(doc) {
  if (Array.isArray(doc.months) && doc.months.length > 0) {
    return doc.months;
  }
  return getDefaultMonthsForBimester(doc.year, doc.bimester);
}

/**
 * Constrói o mapa completo de status/cor por data ISO ('YYYY-MM-DD') para um documento.
 * Retorna Map<isoDate, { category: string|null, holidayName?: string, source: string }>
 */
export function computeDateStatusMap(doc) {
  const year = Number(doc.year) || new Date().getFullYear();
  const months = resolveDisplayedMonths(doc);
  const yearsInView = new Set([year, ...months.map((m) => m.year)]);

  // Feriados automáticos de todos os anos visíveis
  const autoHolidays = new Map();
  for (const y of yearsInView) {
    for (const [iso, h] of getHolidayMap(y)) {
      autoHolidays.set(iso, h);
    }
  }

  const dates = doc.dates || {};
  const ignoredSet = new Set(dates.ignoredAutoHolidays || []);
  const extraHolidaysSet = new Set(dates.extraHolidays || []);

  // Conjunto final de feriados/recessos ativos
  const activeHolidaySet = new Set();
  const statusMap = new Map();

  for (const [iso, h] of autoHolidays.entries()) {
    if (!ignoredSet.has(iso)) {
      activeHolidaySet.add(iso);
      statusMap.set(iso, {
        category: 'holiday',
        holidayName: `${h.name} (${h.scope})`,
        source: 'auto-holiday',
      });
    }
  }

  for (const iso of extraHolidaysSet) {
    if (parseIsoDateParts(iso)) {
      activeHolidaySet.add(iso);
      statusMap.set(iso, {
        category: 'holiday',
        holidayName: 'Recesso / Emenda escolar',
        source: 'extra-holiday',
      });
    }
  }

  // Semanas avaliativas (pulando fins de semana e feriados automaticamente)
  for (const iso of expandWeekdayRange(dates.av1Start, dates.av1End, activeHolidaySet)) {
    statusMap.set(iso, { category: 'av1', source: 'range' });
  }

  for (const iso of expandWeekdayRange(dates.av2Start, dates.av2End, activeHolidaySet)) {
    statusMap.set(iso, { category: 'av2', source: 'range' });
  }

  for (const iso of expandWeekdayRange(dates.recStart, dates.recEnd, activeHolidaySet)) {
    statusMap.set(iso, { category: 'rec', source: 'range' });
  }

  // Provas Substitutivas (agendamento SOE)
  for (const iso of dates.substitutiveDates || []) {
    if (parseIsoDateParts(iso)) {
      statusMap.set(iso, { category: 'substitutive', source: 'date' });
    }
  }

  // Divulgação Resultado Final
  for (const iso of dates.resultDates || []) {
    if (parseIsoDateParts(iso)) {
      statusMap.set(iso, { category: 'result', source: 'date' });
    }
  }

  // Início e término do bimestre
  if (parseIsoDateParts(dates.bimesterStart)) {
    statusMap.set(dates.bimesterStart, {
      category: 'bimester_bounds',
      source: 'bimester-start',
    });
  }
  if (parseIsoDateParts(dates.bimesterEnd)) {
    statusMap.set(dates.bimesterEnd, {
      category: 'bimester_bounds',
      source: 'bimester-end',
    });
  }

  // Ajustes manuais clicados pela coordenação no calendário (prioridade máxima)
  const overrides = doc.manualOverrides || {};
  for (const [iso, cat] of Object.entries(overrides)) {
    if (!parseIsoDateParts(iso)) continue;
    if (cat === 'clear') {
      statusMap.delete(iso);
    } else if (LEGEND_MAP[cat]) {
      statusMap.set(iso, {
        category: cat,
        holidayName: autoHolidays.get(iso)?.name,
        source: 'manual',
      });
    }
  }

  return { statusMap, autoHolidays };
}

/**
 * Gera a matriz de semanas (sempre 5 ou 6 linhas de 7 células) de um mês específico.
 */
export function buildMonthGrid(year, month) {
  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const weeks = [];
  let currentWeek = new Array(7).fill(null);

  for (let day = 1; day <= daysInMonth; day += 1) {
    const pos = (firstDow + day - 1) % 7;
    currentWeek[pos] = {
      day,
      iso: formatIsoDate(year, month, day),
    };
    if (pos === 6 || day === daysInMonth) {
      weeks.push(currentWeek);
      currentWeek = new Array(7).fill(null);
    }
  }

  // Garante altura uniforme (6 linhas quando outros meses têm 6 ou manter natural como no PDF)
  return {
    year,
    month,
    title: `${MONTH_NAMES_PT[month - 1]} / ${year}`,
    weeks,
  };
}

export function formatIsoToBr(iso) {
  const p = parseIsoDateParts(iso);
  if (!p) return '';
  return `${String(p.d).padStart(2, '0')}/${String(p.m).padStart(2, '0')}/${p.y}`;
}
