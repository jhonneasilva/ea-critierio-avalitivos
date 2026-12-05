/**
 * Feriados automáticos: integra os dados online da BrasilAPI (via /api/holidays/:year)
 * com fallback local instantâneo para Nacionais (BR) + Estadual (SP) + Municipal (Guarujá).
 */

const onlineHolidaysCache = new Map();
const onlineHolidaySources = new Map();

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatIsoDate(year, month, day) {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function addDaysToDate(year, month, day, offsetDays) {
  const dt = new Date(Date.UTC(year, month - 1, day + offsetDays));
  return formatIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/**
 * Algoritmo de Meeus/Jones/Butcher para calcular o Domingo de Páscoa.
 */
export function getEasterDate(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { year, month, day };
}

export function setOnlineHolidaysForYear(year, list, source = 'brasilapi-online') {
  const y = Number(year);
  if (Array.isArray(list) && list.length > 0) {
    onlineHolidaysCache.set(y, list);
    onlineHolidaySources.set(y, source);
  }
}

export function getHolidaySource(year) {
  return onlineHolidaySources.get(Number(year)) || 'calculo-local';
}

export function hasOnlineHolidays(year) {
  return onlineHolidaysCache.has(Number(year));
}

/**
 * Retorna os feriados do ano informado (usa a fonte online BrasilAPI quando carregada,
 * ou fallback local imediato com Nacionais + SP + Guarujá).
 */
export function getBrazilianHolidays(year) {
  const y = Number(year) || new Date().getFullYear();
  if (onlineHolidaysCache.has(y)) {
    return onlineHolidaysCache.get(y);
  }

  const easter = getEasterDate(y);

  const list = [
    // Nacionais fixos
    { date: formatIsoDate(y, 1, 1), name: 'Confraternização Universal', scope: 'nacional' },
    { date: formatIsoDate(y, 4, 21), name: 'Tiradentes', scope: 'nacional' },
    { date: formatIsoDate(y, 5, 1), name: 'Dia do Trabalho', scope: 'nacional' },
    { date: formatIsoDate(y, 9, 7), name: 'Independência do Brasil', scope: 'nacional' },
    { date: formatIsoDate(y, 10, 12), name: 'Nossa Senhora Aparecida', scope: 'nacional' },
    { date: formatIsoDate(y, 11, 2), name: 'Finados', scope: 'nacional' },
    { date: formatIsoDate(y, 11, 15), name: 'Proclamação da República', scope: 'nacional' },
    { date: formatIsoDate(y, 11, 20), name: 'Dia da Consciência Negra', scope: 'nacional' },
    { date: formatIsoDate(y, 12, 25), name: 'Natal', scope: 'nacional' },

    // Móveis (baseados na Páscoa)
    {
      date: addDaysToDate(easter.year, easter.month, easter.day, -48),
      name: 'Carnaval (Segunda-feira)',
      scope: 'nacional',
    },
    {
      date: addDaysToDate(easter.year, easter.month, easter.day, -47),
      name: 'Carnaval (Terça-feira)',
      scope: 'nacional',
    },
    {
      date: addDaysToDate(easter.year, easter.month, easter.day, -2),
      name: 'Sexta-feira Santa',
      scope: 'nacional',
    },
    {
      date: addDaysToDate(easter.year, easter.month, easter.day, 60),
      name: 'Corpus Christi',
      scope: 'nacional',
    },

    // Estadual SP
    {
      date: formatIsoDate(y, 7, 9),
      name: 'Revolução Constitucionalista (SP)',
      scope: 'estadual',
    },

    // Municipal oficial de Guarujá - SP (Lei nº 315/1967)
    {
      date: formatIsoDate(y, 1, 15),
      name: 'Santo Amaro (Padroeiro de Guarujá)',
      scope: 'municipal',
    },
  ];

  return list.sort((a, b) => a.date.localeCompare(b.date));
}

export function getHolidayMap(year) {
  const map = new Map();
  for (const h of getBrazilianHolidays(year)) {
    map.set(h.date, h);
  }
  return map;
}
