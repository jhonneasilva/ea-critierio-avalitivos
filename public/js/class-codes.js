/**
 * Padrão oficial de nomenclatura de séries e turmas — Colégio Adventista de Guarujá
 * Exemplos: EFUND01MA, EFUND01MA/TA/TB, EFUND06MB, EFUND09MA/MB, EMED01MA, EMED03MA/MB
 */

export const TURNO_CODES = ['MA', 'MB', 'TA', 'TB'];

export const GRADE_CATALOG = [
  { prefix: 'EFUND01', label: '1º Ano (Fund. I)', segment: 'ENSINO FUNDAMENTAL I' },
  { prefix: 'EFUND02', label: '2º Ano (Fund. I)', segment: 'ENSINO FUNDAMENTAL I' },
  { prefix: 'EFUND03', label: '3º Ano (Fund. I)', segment: 'ENSINO FUNDAMENTAL I' },
  { prefix: 'EFUND04', label: '4º Ano (Fund. I)', segment: 'ENSINO FUNDAMENTAL I' },
  { prefix: 'EFUND05', label: '5º Ano (Fund. I)', segment: 'ENSINO FUNDAMENTAL I' },
  { prefix: 'EFUND06', label: '6º Ano (Fund. II)', segment: 'ENSINO FUNDAMENTAL II' },
  { prefix: 'EFUND07', label: '7º Ano (Fund. II)', segment: 'ENSINO FUNDAMENTAL II' },
  { prefix: 'EFUND08', label: '8º Ano (Fund. II)', segment: 'ENSINO FUNDAMENTAL II' },
  { prefix: 'EFUND09', label: '9º Ano (Fund. II)', segment: 'ENSINO FUNDAMENTAL II' },
  { prefix: 'EMED01', label: '1ª Série (Ens. Médio)', segment: 'ENSINO MÉDIO' },
  { prefix: 'EMED02', label: '2ª Série (Ens. Médio)', segment: 'ENSINO MÉDIO' },
  { prefix: 'EMED03', label: '3ª Série (Ens. Médio)', segment: 'ENSINO MÉDIO' },
];

export const ALL_STANDARD_CLASS_CODES = GRADE_CATALOG.flatMap((g) =>
  TURNO_CODES.map((t) => `${g.prefix}${t}`)
);

export function getSegmentForPrefix(prefix) {
  const found = GRADE_CATALOG.find((g) => g.prefix === String(prefix || '').toUpperCase());
  return found ? found.segment : '';
}

/**
 * Expande códigos agrupados ou listas de turmas para códigos individuais padronizados.
 * Exemplos:
 *  "EFUND01MA/TA/TB"        -> ["EFUND01MA", "EFUND01TA", "EFUND01TB"]
 *  "EFUND09MA/MB"           -> ["EFUND09MA", "EFUND09MB"]
 *  "EMED01MA, EMED02MA/MB"  -> ["EMED01MA", "EMED02MA", "EMED02MB"]
 *  "EFUND06"                -> ["EFUND06MA", "EFUND06MB", "EFUND06TA", "EFUND06TB"]
 *  "TODAS" ou "*"           -> ["*"]
 */
export function expandClassCodes(input) {
  const rawList = Array.isArray(input)
    ? input
    : String(input || '')
        .split(/[,;|\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);

  const result = new Set();

  for (const rawItem of rawList) {
    const clean = String(rawItem || '')
      .toUpperCase()
      .replace(/\s+/g, '')
      .trim();
    if (!clean) continue;

    if (clean === '*' || clean === 'TODAS' || clean === 'ALL') {
      result.add('*');
      continue;
    }

    // Padrão agrupado: PREFIXO + SUFIXO1 / SUFIXO2 / ...
    // Ex: EFUND01MA/TA/TB ou EMED01MA/MB
    const groupedMatch = clean.match(/^([A-Z]+\d{1,2})([A-Z]{2}(?:\/[A-Z]{2})+)$/);
    if (groupedMatch) {
      const prefix = groupedMatch[1];
      const suffixes = groupedMatch[2].split('/').filter(Boolean);
      for (const sfx of suffixes) {
        result.add(`${prefix}${sfx}`);
      }
      continue;
    }

    // Padrão separado por barra com códigos completos: EFUND09MA/EFUND09MB
    if (clean.includes('/')) {
      const parts = clean.split('/').filter(Boolean);
      let lastPrefix = '';
      for (const part of parts) {
        const fullMatch = part.match(/^([A-Z]+\d{1,2})([A-Z]{2})$/);
        if (fullMatch) {
          lastPrefix = fullMatch[1];
          result.add(part);
        } else if (lastPrefix && /^[A-Z]{2}$/.test(part)) {
          result.add(`${lastPrefix}${part}`);
        } else {
          result.add(part);
        }
      }
      continue;
    }

    // Apenas prefixo da série sem turno (ex: EFUND06 ou EMED01) -> expande todos os turnos (MA, MB, TA, TB)
    if (/^(EFUND0[1-9]|EMED0[1-3])$/.test(clean)) {
      for (const t of TURNO_CODES) {
        result.add(`${clean}${t}`);
      }
      continue;
    }

    result.add(clean);
  }

  return [...result];
}

/**
 * Monta o código agrupado padrão para o título do documento:
 * prefix="EFUND01", turnos=["MA","TA","TB"] -> "EFUND01MA/TA/TB"
 */
export function buildGroupedClassCode(prefix, turnos) {
  const cleanPrefix = String(prefix || '').toUpperCase().trim();
  const cleanTurnos = (turnos || [])
    .map((t) => String(t).toUpperCase().trim())
    .filter((t) => TURNO_CODES.includes(t));
  if (!cleanPrefix) return '';
  if (cleanTurnos.length === 0) return cleanPrefix;
  return `${cleanPrefix}${cleanTurnos.join('/')}`;
}

/**
 * Tenta decompor um código de documento (ex: "EFUND09MA/MB") em { prefix, turnos }.
 */
export function parseGroupedClassCode(code) {
  const expanded = expandClassCodes(code);
  if (expanded.length === 0) return { prefix: '', turnos: [] };

  const prefixes = new Set();
  const turnos = [];
  for (const item of expanded) {
    const m = item.match(/^(EFUND0[1-9]|EMED0[1-3])(MA|MB|TA|TB)$/);
    if (m) {
      prefixes.add(m[1]);
      if (!turnos.includes(m[2])) turnos.push(m[2]);
    }
  }
  if (prefixes.size === 1) {
    return { prefix: [...prefixes][0], turnos };
  }
  return { prefix: '', turnos: [] };
}

/**
 * Verifica se um professor tem interseção de turma com um documento.
 */
export function doesProfessorMatchDocumentClass(professorClasses, docClassCode) {
  const profCodes = expandClassCodes(professorClasses);
  if (profCodes.includes('*')) return true;
  if (profCodes.length === 0) return false;

  const docCodes = expandClassCodes(docClassCode);
  if (docCodes.length === 0) return false;

  const docSet = new Set(docCodes);
  return profCodes.some((code) => docSet.has(code));
}
