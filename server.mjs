import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createDatabaseManager } from './db.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

const DEFAULT_FOOTER_TEXT =
  'Prezadas famílias, com o objetivo de garantir transparência, organização e acompanhamento do processo de ensino-aprendizagem, informamos abaixo o cronograma de avaliações e atividades avaliativas referentes ao bimestre. Este comunicado é elaborado pela equipe pedagógica e professores responsáveis, podendo sofrer ajustes, os quais serão previamente comunicados pelo E-Class (plataforma oficial do colégio).';

const DEFAULT_SUBTITLE_NOTE =
  'Calendário sujeito a alterações, que serão sempre informadas na plataforma do E-class.';

const REGENTE_DEFAULT_SUBJECTS = [
  'Língua Portuguesa',
  'Geografia',
  'História',
  'Ciências',
  'Matemática',
];

const REGENTE_ALL_SUBJECTS = [
  'Língua Portuguesa',
  'Geografia',
  'História',
  'Ciências',
  'Matemática',
  'Ensino Religioso',
];

const SPECIALIST_ONLY_FUND1 = [
  'Arte',
  'Educação Física',
  'Língua Inglesa',
];

const AV2_STANDARD_CRITERIA_FUND1 = `AVALIAÇÃO IMPRESSA:

Execução da avaliação em sala de aula, sem consulta ao material didático, a correção considerará o desempenho do aluno de acordo com sua fase de alfabetização, observando a compreensão das propostas, as tentativas de resposta, os acertos e erros.
1. A avaliação será composta por 10 questões. (1,0 cada)`;

const AV2_STANDARD_CRITERIA_DEFAULT = `AVALIAÇÃO IMPRESSA:

Execução da avaliação em sala de aula, sem consulta ao material didático, a correção considerará o desempenho do aluno, observando a compreensão das propostas, as tentativas de resposta, os acertos e erros.
1. A avaliação será composta por 10 questões. (1,0 cada)`;

function getAv2StandardCriteria(segment = '') {
  const seg = String(segment || '').toUpperCase();
  if (seg.includes('FUNDAMENTAL I') && !seg.includes('FUNDAMENTAL II')) {
    return AV2_STANDARD_CRITERIA_FUND1;
  }
  return AV2_STANDARD_CRITERIA_DEFAULT;
}

function createDefaultSubjectPages(segment = 'ENSINO FUNDAMENTAL I', prefillDemo = false) {
  const av2Text = getAv2StandardCriteria(segment);
  const makeBase = (subject) => ({
    id: createId('sp'),
    subject,
    recoveryType: 'unica',
    blocks: [
      {
        id: createId('blk'),
        type: 'AV.1',
        items: [{ id: createId('itm'), dateText: '', value: '10,0', content: '', criteria: '' }],
      },
      {
        id: createId('blk'),
        type: 'AV.2',
        items: [{ id: createId('itm'), dateText: '', value: '10,0', content: '', criteria: av2Text }],
      },
      {
        id: createId('blk'),
        type: 'PRODUTIVIDADE',
        items: [
          { id: createId('itm'), dateText: '', value: '7,0', content: '', criteria: '' },
          { id: createId('itm'), dateText: '', value: '3,0', content: '', criteria: '' },
        ],
      },
    ],
    updatedBy: null,
    updatedByName: '',
    updatedAt: null,
  });

  const makeContinua = (subject) => ({
    id: createId('sp'),
    subject,
    recoveryType: 'continua',
    blocks: [
      {
        id: createId('blk'),
        type: 'PRODUTIVIDADE',
        items: [
          { id: createId('itm'), dateText: '', value: '10,0', content: '', criteria: '' },
          { id: createId('itm'), dateText: '', value: '7,0', content: '', criteria: '' },
          { id: createId('itm'), dateText: '', value: '3,0', content: '', criteria: '' },
        ],
      },
    ],
    updatedBy: null,
    updatedByName: '',
    updatedAt: null,
  });

  const pages = [
    makeBase('Língua Portuguesa'),
    makeBase('Geografia'),
    makeBase('História'),
    makeBase('Ciências'),
    makeBase('Matemática'),
    makeContinua('Língua Inglesa'),
    makeContinua('Arte'),
    makeContinua('Ensino Religioso'),
    makeContinua('Educação Física'),
  ];

  if (prefillDemo) {
    const lp = pages[0];
    lp.blocks[0].items[0].content =
      'É Brincando que se aprende\nSílaba inicial e sílaba final, consoante e vogal, números de sílabas e quantidade de letras';
    lp.blocks[0].items[0].criteria =
      'ESCONDE-ESCONDE DE PALAVRAS:\n\nEm sala de aula os alunos serão agrupados de acordo com as cores dos cartões e deverão organizar as palavras para formar frases, colocando-as na sequência correta até compor um texto. Após a organização, realizarão a leitura.\n1. Formação de frases e organização do texto. (5,0)\n2. Leitura e cópia do texto no caderno. (5,0)';
    lp.blocks[1].items[0].content =
      'Capítulo 11 - Pique Esconde de Palavras\nCapítulo 12 - Brincadeiras e Histórias\nPalavras dentro de uma palavra, consoante e vogal, separação de sílabas, rima e ch e x\nPáginas 20 a 46';
    lp.blocks[2].items[0].dateText = '01/12';
    lp.blocks[2].items[0].content = 'Projeto Leitura - Ler é uma aventura\nFichas 31, 32, 33, 34, 35, 36 e 37';
    lp.blocks[2].items[0].criteria =
      'PREENCHIMENTO E ENTREGA DAS FICHAS:\n\nO projeto é desenvolvido ao longo do bimestre. As fichas devem ser preenchidas com coerência, considerando a fase de alfabetização do aluno.\n1. Em classe. (3,5)\n2. Em casa. (3,5)';
    lp.blocks[2].items[1].dateText = '18/11';
    lp.blocks[2].items[1].content = 'Livro didático e caderno';
    lp.blocks[2].items[1].criteria =
      'EXECUÇÃO E ENTREGA DAS TAREFAS DIÁRIAS:\n\nSerão avaliadas a execução das atividades em classe e em casa, considerando participação, organização e cumprimento dos prazos.\n1. Em classe. (1,5)\n2. Em casa. (1,5)';
  }

  return pages;
}

function createDefaultPage2(prefillDemo = false) {
  const cols = [...REGENTE_DEFAULT_SUBJECTS];
  const base = {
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

  if (prefillDemo) {
    base.av1 = [
      {
        subject: 'Língua Portuguesa',
        entries: [{ series: '', mode: 'dates', dates: ['2026-10-22'] }],
        updatedBy: 'usr_prof_demo',
        updatedByName: 'Prof. Regente Demonstração',
        updatedAt: new Date().toISOString(),
      },
      {
        subject: 'Geografia',
        entries: [{ series: '', mode: 'dates', dates: ['2026-10-23'] }],
        updatedBy: 'usr_prof_demo',
        updatedByName: 'Prof. Regente Demonstração',
        updatedAt: new Date().toISOString(),
      },
      {
        subject: 'História',
        entries: [{ series: '', mode: 'dates', dates: ['2026-10-26'] }],
        updatedBy: 'usr_prof_demo',
        updatedByName: 'Prof. Regente Demonstração',
        updatedAt: new Date().toISOString(),
      },
      {
        subject: 'Ciências',
        entries: [{ series: '', mode: 'dates', dates: ['2026-10-27'] }],
        updatedBy: 'usr_prof_demo',
        updatedByName: 'Prof. Regente Demonstração',
        updatedAt: new Date().toISOString(),
      },
      {
        subject: 'Matemática',
        entries: [{ series: '', mode: 'dates', dates: ['2026-10-28'] }],
        updatedBy: 'usr_prof_demo',
        updatedByName: 'Prof. Regente Demonstração',
        updatedAt: new Date().toISOString(),
      },
    ];
    base.av2 = {
      'Língua Portuguesa': { date: '2026-11-19', customText: '' },
      Geografia: { date: '2026-11-23', customText: '' },
      História: { date: '2026-11-24', customText: '' },
      Ciências: { date: '2026-11-25', customText: '' },
      Matemática: { date: '2026-11-26', customText: '' },
    };
    base.rec = {
      'Língua Portuguesa': { date: '2026-12-01', customText: '' },
      Geografia: { date: '2026-12-02', customText: '' },
      História: { date: '2026-12-03', customText: '' },
      Ciências: { date: '2026-12-04', customText: '' },
      Matemática: { date: '2026-12-07', customText: '' },
    };
  }

  return base;
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, originalHex] = storedHash.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

function createId(prefix = 'id') {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function normalizeText(str) {
  return String(str || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function normalizeTeacherType(val, role) {
  if (role !== 'professor') return null;
  const n = normalizeText(val);
  if (n.includes('espec')) return 'especialista';
  if (n.includes('regen')) return 'regente';
  return 'regente';
}

function levelFromClassCode(code) {
  const c = String(code || '').toUpperCase();
  if (/^EFUND0[1-5]/.test(c)) return 'Ensino Fundamental - 1º a 5º Anos';
  if (/^EFUND0[6-9]/.test(c)) return 'Ensino Fundamental - 6º a 9º Anos';
  if (/^EMED0[1-3]/.test(c)) return 'Ensino Médio - 1ª a 3ª Séries';
  return 'Ensino Fundamental - 1º a 5º Anos';
}

function shortLevelFromClassCode(code) {
  const c = String(code || '').toUpperCase();
  if (/^EFUND0[1-5]/.test(c)) return 'Ensino Fundamental I';
  if (/^EFUND0[6-9]/.test(c)) return 'Ensino Fundamental II';
  if (/^EMED0[1-3]/.test(c)) return 'Ensino Médio';
  return 'Ensino Fundamental I';
}

function splitFullName(fullName) {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { firstName: parts[0] || '', lastName: '' };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

function buildDefaultFunctionsForUser(u, unitName = 'Colégio Adventista de Guarujá') {
  if (u.role === 'ti') {
    return [
      {
        id: createId('fn'),
        unit: unitName,
        roleLabel: 'Suporte TI - Administrador Geral',
        level: 'Administração',
        active: true,
        authorized: true,
      },
    ];
  }
  if (u.role === 'coordenacao') {
    return [
      {
        id: createId('fn'),
        unit: unitName,
        roleLabel: 'Coordenação Pedagógica',
        level: 'Coordenação',
        active: true,
        authorized: true,
      },
    ];
  }
  if (u.role === 'auxiliar') {
    return [
      {
        id: createId('fn'),
        unit: unitName,
        roleLabel: 'Auxiliar Administrativo',
        level: 'Administração / Fiscalização',
        active: true,
        authorized: true,
      },
    ];
  }
  const codes = expandClassCodes(u.classes || []);
  const levels = [...new Set(codes.map(shortLevelFromClassCode))];
  if (levels.length === 0) {
    levels.push(u.teacherType === 'especialista' ? 'Ensino Fundamental II' : 'Ensino Fundamental I');
  }
  const typeTag = u.teacherType === 'especialista' ? 'Especialista' : 'Regente';
  return levels.map((lvl) => ({
    id: createId('fn'),
    unit: unitName,
    roleLabel: `Professor(a) ${typeTag} - (${lvl})`,
    level: lvl,
    active: true,
    authorized: true,
  }));
}

function buildDefaultAssignmentsForUser(u, unitName = 'Colégio Adventista de Guarujá') {
  if (u.role !== 'professor') return [];
  const codes = expandClassCodes(u.classes || []).filter((c) => c !== '*');
  const subjs =
    u.teacherType === 'regente'
      ? ['Regente (Port, Geo, Hist, Ciên, Mat, Ens. Rel.)']
      : (u.subjects || []).length > 0
        ? u.subjects
        : ['Geral'];
  const year = new Date().getFullYear();
  const list = [];
  for (const code of codes) {
    for (const subj of subjs) {
      list.push({
        id: createId('asg'),
        year,
        unit: unitName,
        level: levelFromClassCode(code),
        classCode: code,
        subject: subj,
        active: true,
      });
    }
  }
  return list;
}

function syncClassesAndSubjectsFromAssignments(user) {
  if (user.role !== 'professor' || !Array.isArray(user.assignments)) return;
  const activeAsgs = user.assignments.filter((a) => a && a.active !== false);
  const classCodes = [...new Set(activeAsgs.flatMap((a) => expandClassCodes(a.classCode)))];
  user.classes = classCodes;

  if (user.teacherType === 'regente') {
    const extra = activeAsgs
      .map((a) => a.subject)
      .filter(
        (s) =>
          s &&
          !s.toLowerCase().startsWith('regente') &&
          !SPECIALIST_ONLY_FUND1.map(normalizeText).includes(normalizeText(s))
      );
    const merged = [...REGENTE_ALL_SUBJECTS];
    for (const s of extra) {
      if (!merged.some((m) => normalizeText(m) === normalizeText(s))) merged.push(s);
    }
    user.subjects = merged;
  } else {
    const specSubjs = [
      ...new Set(
        activeAsgs
          .map((a) => String(a.subject || '').trim())
          .filter((s) => s && !s.toLowerCase().startsWith('regente'))
      ),
    ];
    if (specSubjs.length > 0) {
      user.subjects = specSubjs;
    }
  }
}

function ensureMigrations(db) {
  let changed = false;
  if (!db.holidaysCache || typeof db.holidaysCache !== 'object') {
    db.holidaysCache = {};
    changed = true;
  }
  if (!db.schoolRecesses || typeof db.schoolRecesses !== 'object') {
    db.schoolRecesses = {
      2026: [{ date: '2026-10-13', name: 'Recesso Escolar (Emenda)' }],
    };
    changed = true;
  }
  const schoolName = db.settings?.schoolName || 'Colégio Adventista de Guarujá';
  for (const u of db.users || []) {
    if (u.role === 'professor' && !u.teacherType) {
      u.teacherType = 'regente';
      changed = true;
    }
    if (u.role === 'professor' && u.teacherType === 'regente') {
      const currentSubjs = Array.isArray(u.subjects) ? u.subjects : [];
      const missingRegente = REGENTE_ALL_SUBJECTS.filter(
        (s) => !currentSubjs.some((cs) => normalizeText(cs) === normalizeText(s))
      );
      if (missingRegente.length > 0) {
        u.subjects = [...currentSubjs, ...missingRegente];
        changed = true;
      }
    }
    if (u.firstName === undefined) {
      const { firstName, lastName } = splitFullName(u.name);
      u.firstName = firstName;
      u.lastName = lastName;
      changed = true;
    }
    if (u.email === undefined) {
      u.email = '';
      changed = true;
    }
    if (u.cpf === undefined) {
      u.cpf = '';
      changed = true;
    }
    if (u.birthDate === undefined) {
      u.birthDate = '';
      changed = true;
    }
    if (u.phone === undefined) {
      u.phone = '';
      changed = true;
    }
    if (!u.entity) {
      u.entity = schoolName;
      changed = true;
    }
    if (!Array.isArray(u.functions)) {
      u.functions = buildDefaultFunctionsForUser(u, u.entity);
      changed = true;
    }
    if (!Array.isArray(u.assignments)) {
      u.assignments = buildDefaultAssignmentsForUser(u, u.entity);
      changed = true;
    }
  }
  if (!(db.users || []).some((u) => u.login === 'prof.historia')) {
    const now = new Date().toISOString();
    db.users.push({
      id: 'usr_prof_esp_demo',
      name: 'Prof. Especialista História (6º ao EM)',
      login: 'prof.historia',
      role: 'professor',
      teacherType: 'especialista',
      passwordHash: hashPassword(db.settings?.defaultPassword || 'Cag@2026'),
      mustChangePassword: true,
      active: true,
      subjects: ['História'],
      classes: ['EFUND09MA/MB'],
      createdAt: now,
      updatedAt: now,
    });
    changed = true;
  }
  for (const d of db.documents || []) {
    if (!d.page2) {
      d.page2 = createDefaultPage2(d.id === 'doc_modelo_4bim_2026');
      changed = true;
    }
    if (!Array.isArray(d.subjectPages)) {
      d.subjectPages = createDefaultSubjectPages(
        d.segment || 'ENSINO FUNDAMENTAL I',
        d.id === 'doc_modelo_4bim_2026'
      );
      changed = true;
    }
    if (!d.releaseMode) {
      d.releaseMode = 'auto';
      changed = true;
    }
    if (!Array.isArray(d.allowedProfessorIds)) {
      d.allowedProfessorIds = [];
      changed = true;
    }
  }
  return changed;
}

function createInitialDb() {
  const defaultPassword = 'Cag@2026';
  const now = new Date().toISOString();
  return {
      sessionSecret: crypto.randomBytes(32).toString('hex'),
      holidaysCache: {},
      schoolRecesses: {
        2026: [{ date: '2026-10-13', name: 'Recesso Escolar (Emenda)' }],
      },
      settings: {
        defaultPassword,
        schoolName: 'Colégio Adventista de Guarujá',
        schoolPhone: '(13) 3308-3600',
        schoolEmail: 'contato.guaruja@adm.educadventista.org',
        schoolWebsite: 'guaruja.educacaoadventista.org.br',
        schoolAddress:
          'R. Carmelinda Neves Viêira, 67 - Jardim Três Marias, Guarujá - SP, 11440-420',
        campaignHashtag: '#EA130Anos',
        associationName: 'ASSOCIAÇÃO PAULISTA SUDESTE',
        headerImageDataUrl: '',
        footerImageDataUrl: '',
        watermarkImageDataUrl: '',
      },
      users: [
        {
          id: 'usr_ti_admin',
          name: 'Suporte TI - Administração',
          login: 'ti.guaruja',
          role: 'ti',
          teacherType: null,
          passwordHash: hashPassword('TI@2026'),
          mustChangePassword: false,
          active: true,
          subjects: [],
          classes: [],
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'usr_coord_main',
          name: 'Coordenação Pedagógica',
          login: 'coordenacao.guaruja',
          role: 'coordenacao',
          teacherType: null,
          passwordHash: hashPassword('Coord@2026'),
          mustChangePassword: false,
          active: true,
          subjects: [],
          classes: [],
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'usr_prof_demo',
          name: 'Prof. Regente (1º Ano)',
          login: 'prof.teste',
          role: 'professor',
          teacherType: 'regente',
          passwordHash: hashPassword(defaultPassword),
          mustChangePassword: true,
          active: true,
          subjects: [...REGENTE_ALL_SUBJECTS],
          classes: ['EFUND01MA', 'EFUND01TA', 'EFUND01TB'],
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'usr_prof_esp_demo',
          name: 'Prof. Especialista História (6º ao EM)',
          login: 'prof.historia',
          role: 'professor',
          teacherType: 'especialista',
          passwordHash: hashPassword(defaultPassword),
          mustChangePassword: true,
          active: true,
          subjects: ['História'],
          classes: ['EFUND09MA/MB'],
          createdAt: now,
          updatedAt: now,
        },
      ],
      documents: [
        {
          id: 'doc_modelo_4bim_2026',
          title: 'CRITÉRIOS AVALIATIVOS E CRONOGRAMA DAS ATIVIDADES',
          segment: 'ENSINO FUNDAMENTAL I',
          classCode: 'EFUND01MA/TA/TB',
          year: 2026,
          bimester: 4,
          months: [
            { year: 2026, month: 10 },
            { year: 2026, month: 11 },
            { year: 2026, month: 12 },
          ],
          subtitleNote: DEFAULT_SUBTITLE_NOTE,
          footerMessage: DEFAULT_FOOTER_TEXT,
          dates: {
            bimesterStart: '2026-10-05',
            bimesterEnd: '2026-12-11',
            av1Start: '2026-10-22',
            av1End: '2026-10-28',
            av2Start: '2026-11-19',
            av2End: '2026-11-26',
            recStart: '2026-12-01',
            recEnd: '2026-12-07',
            resultDates: ['2026-12-14'],
            substitutiveDates: ['2026-12-08'],
            extraHolidays: ['2026-10-13'],
            ignoredAutoHolidays: [],
          },
          manualOverrides: {},
          page2: createDefaultPage2(true),
          subjectPages: createDefaultSubjectPages('ENSINO FUNDAMENTAL I', true),
          status: 'publicado',
          createdBy: 'usr_coord_main',
          createdByName: 'Coordenação Pedagógica',
          createdAt: now,
          updatedAt: now,
        },
      ],
    };
}

const dbManager = createDatabaseManager({
  dataDir: DATA_DIR,
  createInitialDb,
  runMigrations: ensureMigrations,
});

function readDb() {
  return dbManager.getDb();
}

function saveDb(db) {
  return dbManager.saveDb(db);
}

// --- MOTOR DE FERIADOS (ONLINE BRASILAPI + CACHE + FALLBACK + SP/GUARUJÁ) ---
function pad2(n) {
  return String(n).padStart(2, '0');
}

function getEasterDate(year) {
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

function addDaysIso(year, month, day, offset) {
  const dt = new Date(Date.UTC(year, month - 1, day + offset));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

function computeLocalNationalHolidays(year) {
  const y = Number(year);
  const easter = getEasterDate(y);
  return [
    { date: `${y}-01-01`, name: 'Confraternização Universal', scope: 'nacional' },
    { date: addDaysIso(y, easter.month, easter.day, -48), name: 'Carnaval (Segunda-feira)', scope: 'nacional' },
    { date: addDaysIso(y, easter.month, easter.day, -47), name: 'Carnaval (Terça-feira)', scope: 'nacional' },
    { date: addDaysIso(y, easter.month, easter.day, -2), name: 'Sexta-feira Santa', scope: 'nacional' },
    { date: `${y}-04-21`, name: 'Tiradentes', scope: 'nacional' },
    { date: `${y}-05-01`, name: 'Dia do Trabalho', scope: 'nacional' },
    { date: addDaysIso(y, easter.month, easter.day, 60), name: 'Corpus Christi', scope: 'nacional' },
    { date: `${y}-09-07`, name: 'Independência do Brasil', scope: 'nacional' },
    { date: `${y}-10-12`, name: 'Nossa Senhora Aparecida', scope: 'nacional' },
    { date: `${y}-11-02`, name: 'Finados', scope: 'nacional' },
    { date: `${y}-11-15`, name: 'Proclamação da República', scope: 'nacional' },
    { date: `${y}-11-20`, name: 'Dia da Consciência Negra', scope: 'nacional' },
    { date: `${y}-12-25`, name: 'Natal', scope: 'nacional' },
  ];
}

function getRegionalHolidaysSpGuaruja(year) {
  const y = Number(year);
  return [
    { date: `${y}-01-15`, name: 'Santo Amaro (Padroeiro de Guarujá)', scope: 'municipal' },
    { date: `${y}-07-09`, name: 'Revolução Constitucionalista (SP)', scope: 'estadual' },
  ];
}

function mergeHolidayLists(national, regional, schoolRecesses = []) {
  const byDate = new Map();
  for (const h of [...national, ...regional, ...schoolRecesses]) {
    if (!h?.date) continue;
    if (!byDate.has(h.date)) {
      byDate.set(h.date, h);
    }
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

async function fetchHolidaysForYear(year, db, forceRefresh = false) {
  const y = Number(year);
  if (!Number.isInteger(y) || y < 1900 || y > 2199) {
    throw new Error('Ano inválido.');
  }

  const cacheKey = String(y);
  let cached = db.holidaysCache?.[cacheKey];
  const now = Date.now();
  const maxAgeMs = 1000 * 60 * 60 * 24 * 30; // 30 dias

  let national = null;
  let source = 'cache-brasilapi';

  if (cached && !forceRefresh && now - (cached.fetchedAt || 0) < maxAgeMs) {
    national = cached.national;
    source = cached.source || 'cache-brasilapi';
  } else {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const resp = await fetch(`https://brasilapi.com.br/api/feriados/v1/${y}`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      clearTimeout(timeout);

      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data) && data.length > 0) {
          // BrasilAPI retorna Terça de Carnaval e Páscoa; garantimos também Segunda de Carnaval (comum no calendário escolar)
          const easter = getEasterDate(y);
          const carnivalMon = addDaysIso(y, easter.month, easter.day, -48);
          const list = data
            .filter((item) => item.name !== 'Páscoa') // Páscoa é sempre domingo
            .map((item) => ({
              date: item.date,
              name: item.name,
              scope: 'nacional',
            }));
          if (!list.some((x) => x.date === carnivalMon)) {
            list.push({
              date: carnivalMon,
              name: 'Carnaval (Segunda-feira)',
              scope: 'nacional',
            });
          }
          national = list;
          source = 'brasilapi-online';
          db.holidaysCache[cacheKey] = {
            fetchedAt: now,
            source,
            national,
          };
          saveDb(db);
        }
      }
    } catch {
      // Fallback silencioso para cache antigo ou cálculo local
    }

    if (!national) {
      if (cached?.national?.length) {
        national = cached.national;
        source = 'cache-offline';
      } else {
        national = computeLocalNationalHolidays(y);
        source = 'calculo-local';
      }
    }
  }

  const regional = getRegionalHolidaysSpGuaruja(y);
  const school = (db.schoolRecesses?.[cacheKey] || []).map((r) => ({
    date: r.date,
    name: r.name || 'Recesso Escolar',
    scope: 'escolar',
  }));

  return {
    year: y,
    source,
    holidays: mergeHolidayLists(national, regional, school),
    schoolRecesses: db.schoolRecesses?.[cacheKey] || [],
  };
}

// --- SESSÃO & AUTH ---
function signSession(userId, secret, extra = {}) {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, iat: Date.now(), ...extra })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifySession(token, secret) {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expected = crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'));
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    cookies[key] = decodeURIComponent(val);
  }
  return cookies;
}

function getSessionContext(req, db) {
  const cookies = parseCookies(req);
  const token = cookies.cag_session;
  const data = verifySession(token, db.sessionSecret);
  if (!data?.uid) return { user: null, impersonatedBy: null };
  const user = db.users.find((u) => u.id === data.uid && u.active) || null;
  if (!user) return { user: null, impersonatedBy: null };
  const impersonatedBy = data.impersonatedBy
    ? db.users.find((u) => u.id === data.impersonatedBy && u.active && u.role === 'ti') || null
    : null;
  return { user, impersonatedBy };
}

function sanitizeUser(u) {
  const { firstName, lastName } = splitFullName(u.name);
  return {
    id: u.id,
    name: u.name,
    firstName: u.firstName !== undefined ? u.firstName : firstName,
    lastName: u.lastName !== undefined ? u.lastName : lastName,
    login: u.login,
    email: u.email || '',
    cpf: u.cpf || '',
    birthDate: u.birthDate || '',
    phone: u.phone || '',
    entity: u.entity || 'Colégio Adventista de Guarujá',
    role: u.role,
    teacherType: u.teacherType || (u.role === 'professor' ? 'regente' : null),
    mustChangePassword: Boolean(u.mustChangePassword),
    active: Boolean(u.active),
    subjects: u.subjects || [],
    classes: u.classes || [],
    functions: Array.isArray(u.functions) ? u.functions : [],
    assignments: Array.isArray(u.assignments) ? u.assignments : [],
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf-8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function normalizeLogin(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/@eaportal\.org$/i, '');
}

function parseListField(val) {
  if (Array.isArray(val)) return val.map((v) => String(v).trim()).filter(Boolean);
  if (typeof val === 'string') {
    return val
      .split(/[,;|]/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

const TURNO_CODES = ['MA', 'MB', 'TA', 'TB'];

function expandClassCodes(input) {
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

    const groupedMatch = clean.match(/^([A-Z]+\d{1,2})([A-Z]{2}(?:\/[A-Z]{2})+)$/);
    if (groupedMatch) {
      const prefix = groupedMatch[1];
      const suffixes = groupedMatch[2].split('/').filter(Boolean);
      for (const sfx of suffixes) result.add(`${prefix}${sfx}`);
      continue;
    }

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

    if (/^(EFUND0[1-9]|EMED0[1-3])$/.test(clean)) {
      for (const t of TURNO_CODES) result.add(`${clean}${t}`);
      continue;
    }

    result.add(clean);
  }

  return [...result];
}

function canProfessorAccessDocument(user, doc) {
  if (isManager(user)) return true;
  if (!user || user.role !== 'professor') return false;
  if (!doc || doc.status !== 'publicado') return false;

  // Se a Coordenação escolheu liberação manual específica para este documento
  if (doc.releaseMode === 'manual') {
    const allowedIds = Array.isArray(doc.allowedProfessorIds) ? doc.allowedProfessorIds : [];
    return allowedIds.includes(user.id);
  }

  // Modo automático padrão: valida pela nomenclatura de turma (ex: EFUND01MA dentro de EFUND01MA/TA/TB)
  const profCodes = expandClassCodes(user.classes || []);
  if (profCodes.includes('*')) return true;
  if (profCodes.length === 0) return false;

  const docCodes = expandClassCodes(doc.classCode || '');
  if (docCodes.length === 0) return false;

  const docSet = new Set(docCodes);
  return profCodes.some((c) => docSet.has(c));
}

function isManager(user) {
  return user && (user.role === 'ti' || user.role === 'coordenacao');
}

function canProfessorEditSubject(user, subjectName) {
  if (isManager(user)) return true;
  if (user.role !== 'professor') return false;
  const target = normalizeText(subjectName);
  if (!target) return false;

  const specialistOnlyNorm = SPECIALIST_ONLY_FUND1.map(normalizeText);
  const userSubjectsNorm = (user.subjects || []).map(normalizeText);

  if (user.teacherType === 'especialista') {
    if (userSubjectsNorm.length === 0) return false;
    return userSubjectsNorm.includes(target);
  }

  // Regente (1º ao 5º ano): pode editar todas as matérias de regência (+ extras do perfil),
  // EXCETO Arte, Educação Física e Língua Inglesa (exclusivas de especialistas no 1º ao 5º)
  if (specialistOnlyNorm.includes(target)) {
    return false;
  }
  const allowedRegente = new Set([
    ...REGENTE_ALL_SUBJECTS.map(normalizeText),
    ...userSubjectsNorm,
  ]);
  return allowedRegente.has(target);
}

/**
 * Filtra o documento conforme as regras rigorosas de privacidade:
 * - TI e Coordenação veem todas as disciplinas.
 * - Professor Especialista vê APENAS a(s) sua(s) disciplina(s).
 * - Professor Regente vê APENAS suas disciplinas de regência (sem Arte, Ed. Física e Inglês).
 */
function filterDocumentForUser(doc, user) {
  if (!doc || isManager(user) || user?.role === 'auxiliar') return doc;
  const copy = structuredClone(doc);
  copy.subjectPages = (copy.subjectPages || []).filter((sp) =>
    canProfessorEditSubject(user, sp.subject)
  );
  return copy;
}

function serveStatic(req, res, pathname) {
  let relPath = pathname === '/' ? '/index.html' : pathname;
  relPath = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
  let filePath = path.join(PUBLIC_DIR, relPath);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(PUBLIC_DIR, 'index.html');
  }

  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const noCacheExts = new Set(['.html', '.js', '.mjs', '.css']);
  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': noCacheExts.has(ext)
      ? 'no-store, no-cache, must-revalidate'
      : 'public, max-age=300',
  });
  fs.createReadStream(filePath).pipe(res);
}

async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;
  const method = req.method;

  if (pathname === '/api/health' && method === 'GET') {
    return sendJson(res, 200, {
      ok: true,
      storage: dbManager.getStorageMode(),
    });
  }

  const db = readDb();

  // --- AUTH ---
  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = await readJsonBody(req);
    const login = normalizeLogin(body.login);
    const password = String(body.password || '');

    if (!login || !password) {
      return sendJson(res, 400, { error: 'Informe o login e a senha.' });
    }

    const user = db.users.find((u) => normalizeLogin(u.login) === login);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return sendJson(res, 401, { error: 'Login ou senha inválidos.' });
    }
    if (!user.active) {
      return sendJson(res, 403, { error: 'Usuário desativado. Procure o Suporte TI.' });
    }

    const token = signSession(user.id, db.sessionSecret);
    const isHttps = req.headers['x-forwarded-proto'] === 'https';
    const cookie = `cag_session=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax${isHttps ? '; Secure' : ''}; Max-Age=${60 * 60 * 12}`;
    return sendJson(
      res,
      200,
      { user: sanitizeUser(user) },
      { 'Set-Cookie': cookie }
    );
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    const isHttps = req.headers['x-forwarded-proto'] === 'https';
    return sendJson(
      res,
      200,
      { ok: true },
      { 'Set-Cookie': `cag_session=; HttpOnly; Path=/; SameSite=Lax${isHttps ? '; Secure' : ''}; Max-Age=0` }
    );
  }

  const { user: currentUser, impersonatedBy } = getSessionContext(req, db);

  if (pathname === '/api/auth/me' && method === 'GET') {
    if (!currentUser) return sendJson(res, 401, { error: 'Não autenticado.' });
    return sendJson(res, 200, {
      user: sanitizeUser(currentUser),
      impersonatedBy: impersonatedBy
        ? { id: impersonatedBy.id, name: impersonatedBy.name, login: impersonatedBy.login }
        : null,
      settings: {
        ...db.settings,
        defaultPassword: isManager(currentUser) ? db.settings.defaultPassword : undefined,
      },
    });
  }

  if (!currentUser) {
    return sendJson(res, 401, { error: 'Sessão expirada ou não autenticado.' });
  }

  const impMatch = pathname.match(/^\/api\/auth\/impersonate\/([^/]+)$/);
  if (impMatch && method === 'POST') {
    const actor = impersonatedBy || currentUser;
    if (actor.role !== 'ti') {
      return sendJson(res, 403, {
        error: 'Apenas o Suporte TI pode acessar com o perfil de outro usuário.',
      });
    }
    const target = db.users.find((u) => u.id === impMatch[1]);
    if (!target) return sendJson(res, 404, { error: 'Usuário não encontrado.' });
    if (!target.active) {
      return sendJson(res, 400, { error: 'Este usuário está desativado.' });
    }

    const token = signSession(target.id, db.sessionSecret, {
      impersonatedBy: target.id === actor.id ? undefined : actor.id,
    });
    const isHttps = req.headers['x-forwarded-proto'] === 'https';
    const cookie = `cag_session=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax${isHttps ? '; Secure' : ''}; Max-Age=${60 * 60 * 12}`;
    return sendJson(
      res,
      200,
      { user: sanitizeUser(target) },
      { 'Set-Cookie': cookie }
    );
  }

  if (pathname === '/api/auth/stop-impersonate' && method === 'POST') {
    if (!impersonatedBy) {
      return sendJson(res, 400, { error: 'Você não está em modo de acesso direto.' });
    }
    const token = signSession(impersonatedBy.id, db.sessionSecret);
    const isHttps = req.headers['x-forwarded-proto'] === 'https';
    const cookie = `cag_session=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax${isHttps ? '; Secure' : ''}; Max-Age=${60 * 60 * 12}`;
    return sendJson(
      res,
      200,
      { user: sanitizeUser(impersonatedBy) },
      { 'Set-Cookie': cookie }
    );
  }

  if (pathname === '/api/auth/change-password' && method === 'POST') {
    const body = await readJsonBody(req);
    const currentPassword = String(body.currentPassword || '');
    const newPassword = String(body.newPassword || '');

    if (newPassword.length < 6) {
      return sendJson(res, 400, {
        error: 'A nova senha deve ter pelo menos 6 caracteres.',
      });
    }

    const target = db.users.find((u) => u.id === currentUser.id);
    if (!target.mustChangePassword) {
      if (!verifyPassword(currentPassword, target.passwordHash)) {
        return sendJson(res, 400, { error: 'Senha atual incorreta.' });
      }
    }

    if (
      target.role === 'professor' &&
      newPassword === db.settings.defaultPassword
    ) {
      return sendJson(res, 400, {
        error: 'Escolha uma senha diferente da senha padrão do sistema.',
      });
    }

    target.passwordHash = hashPassword(newPassword);
    target.mustChangePassword = false;
    target.updatedAt = new Date().toISOString();
    saveDb(db);

    return sendJson(res, 200, {
      ok: true,
      user: sanitizeUser(target),
    });
  }

  if (currentUser.mustChangePassword && !impersonatedBy) {
    return sendJson(res, 403, {
      error: 'É obrigatório alterar sua senha no primeiro acesso.',
      code: 'PASSWORD_CHANGE_REQUIRED',
    });
  }

  // --- FERIADOS ONLINE (BRASILAPI + SP + GUARUJÁ + RECESSOS ESCOLARES) ---
  const holidayMatch = pathname.match(/^\/api\/holidays\/(\d{4})$/);
  if (holidayMatch && method === 'GET') {
    const year = Number(holidayMatch[1]);
    const refresh = urlObj.searchParams.get('refresh') === '1';
    const result = await fetchHolidaysForYear(year, db, refresh);
    return sendJson(res, 200, result);
  }

  const recessMatch = pathname.match(/^\/api\/holidays\/(\d{4})\/recesses$/);
  if (recessMatch && method === 'PUT') {
    if (!isManager(currentUser)) {
      return sendJson(res, 403, { error: 'Sem permissão para gerenciar recessos anuais.' });
    }
    const year = String(recessMatch[1]);
    const body = await readJsonBody(req);
    const items = Array.isArray(body.recesses)
      ? body.recesses
          .filter((r) => r && /^\d{4}-\d{2}-\d{2}$/.test(String(r.date || '')))
          .map((r) => ({
            date: String(r.date),
            name: String(r.name || 'Recesso Escolar').trim(),
          }))
      : [];
    db.schoolRecesses[year] = items;
    saveDb(db);
    const refreshed = await fetchHolidaysForYear(Number(year), db, false);
    return sendJson(res, 200, refreshed);
  }

  if (pathname === '/api/admin/backup' && method === 'GET') {
    if (currentUser.role !== 'ti') {
      return sendJson(res, 403, { error: 'Apenas o Suporte TI pode exportar backup completo.' });
    }
    const { sessionSecret, ...safeBackup } = db;
    return sendJson(res, 200, {
      exportedAt: new Date().toISOString(),
      storage: dbManager.getStorageMode(),
      data: safeBackup,
    });
  }

  // --- SETTINGS ---
  if (pathname === '/api/settings' && method === 'GET') {
    return sendJson(res, 200, {
      settings: {
        ...db.settings,
        defaultPassword: isManager(currentUser) ? db.settings.defaultPassword : undefined,
      },
    });
  }

  if (pathname === '/api/settings/default-password' && method === 'PUT') {
    if (!isManager(currentUser)) {
      return sendJson(res, 403, {
        error: 'Apenas Coordenação e Suporte TI podem alterar a senha padrão.',
      });
    }
    const body = await readJsonBody(req);
    const newDefault = String(body.defaultPassword || '').trim();
    const applyToPending = Boolean(body.applyToPendingProfessors);

    if (newDefault.length < 4) {
      return sendJson(res, 400, {
        error: 'A senha padrão deve ter pelo menos 4 caracteres.',
      });
    }

    db.settings.defaultPassword = newDefault;
    let updatedCount = 0;

    if (applyToPending) {
      for (const u of db.users) {
        if (u.role === 'professor' && u.mustChangePassword) {
          u.passwordHash = hashPassword(newDefault);
          u.updatedAt = new Date().toISOString();
          updatedCount += 1;
        }
      }
    }

    saveDb(db);
    return sendJson(res, 200, {
      ok: true,
      defaultPassword: db.settings.defaultPassword,
      updatedPendingProfessors: updatedCount,
    });
  }

  if (pathname === '/api/settings/branding' && method === 'PUT') {
    if (!isManager(currentUser)) {
      return sendJson(res, 403, { error: 'Sem permissão para alterar identidade visual.' });
    }
    const body = await readJsonBody(req);
    const allowedFields = [
      'schoolName',
      'schoolPhone',
      'schoolEmail',
      'schoolWebsite',
      'schoolAddress',
      'campaignHashtag',
      'associationName',
      'headerImageDataUrl',
      'footerImageDataUrl',
      'watermarkImageDataUrl',
    ];
    for (const field of allowedFields) {
      if (typeof body[field] === 'string') {
        db.settings[field] = body[field];
      }
    }
    saveDb(db);
    return sendJson(res, 200, { ok: true, settings: db.settings });
  }

  // --- FISCAL: LISTA SOMENTE LEITURA DE PROFESSORES (PARA AUXILIAR / GESTÃO) ---
  if (pathname === '/api/fiscal/teachers' && method === 'GET') {
    if (!['ti', 'coordenacao', 'auxiliar'].includes(currentUser.role)) {
      return sendJson(res, 403, { error: 'Sem permissão para acessar painel fiscal.' });
    }
    const teachers = db.users
      .filter((u) => u.role === 'professor' && u.active !== false)
      .map((u) => ({
        id: u.id,
        name: u.name,
        login: u.login,
        teacherType: u.teacherType || 'regente',
        classes: Array.isArray(u.classes) ? u.classes : [],
        subjects: Array.isArray(u.subjects) ? u.subjects : [],
      }));
    return sendJson(res, 200, { teachers });
  }

  // --- USERS ---
  if (pathname === '/api/users' && method === 'GET') {
    if (!isManager(currentUser)) {
      return sendJson(res, 403, { error: 'Sem permissão para listar usuários.' });
    }
    return sendJson(res, 200, {
      users: db.users.map(sanitizeUser),
    });
  }

  if (pathname === '/api/users' && method === 'POST') {
    if (currentUser.role !== 'ti') {
      return sendJson(res, 403, {
        error: 'Apenas o Suporte TI pode cadastrar novos usuários no sistema.',
      });
    }
    const body = await readJsonBody(req);
    const firstName = String(body.firstName || '').trim();
    const lastName = String(body.lastName || '').trim();
    const name = String(body.name || `${firstName} ${lastName}`).trim();
    const login = normalizeLogin(body.login);
    const role = ['ti', 'coordenacao', 'auxiliar', 'professor'].includes(body.role)
      ? body.role
      : 'professor';
    const teacherType = normalizeTeacherType(body.teacherType, role);
    const rawPassword = String(body.password || '').trim() || db.settings.defaultPassword;

    if (!name || !login) {
      return sendJson(res, 400, { error: 'Nome e username (login) são obrigatórios.' });
    }
    if (db.users.some((u) => normalizeLogin(u.login) === login)) {
      return sendJson(res, 409, { error: `Já existe um usuário com o login "${login}".` });
    }

    let subjects = parseListField(body.subjects);
    if (role === 'professor' && teacherType === 'regente') {
      const merged = [...REGENTE_ALL_SUBJECTS];
      for (const s of subjects) {
        if (!merged.some((m) => normalizeText(m) === normalizeText(s))) {
          merged.push(s);
        }
      }
      subjects = merged.filter(
        (s) => !SPECIALIST_ONLY_FUND1.map(normalizeText).includes(normalizeText(s))
      );
    }

    const now = new Date().toISOString();
    const mustChange =
      role === 'professor'
        ? body.mustChangePassword !== false
        : Boolean(body.mustChangePassword);

    const parsedSplit = splitFullName(name);
    const entity = String(body.entity || db.settings.schoolName || 'Colégio Adventista de Guarujá').trim();
    const newUser = {
      id: createId('usr'),
      name,
      firstName: firstName || parsedSplit.firstName,
      lastName: lastName || parsedSplit.lastName,
      login,
      email: String(body.email || '').trim(),
      cpf: String(body.cpf || '').trim(),
      birthDate: String(body.birthDate || '').trim(),
      phone: String(body.phone || '').trim(),
      entity,
      role,
      teacherType,
      passwordHash: hashPassword(rawPassword),
      mustChangePassword: mustChange,
      active: body.active !== false,
      subjects,
      classes: expandClassCodes(body.classes),
      functions: Array.isArray(body.functions) ? body.functions : null,
      assignments: Array.isArray(body.assignments) ? body.assignments : null,
      createdAt: now,
      updatedAt: now,
    };

    if (!newUser.functions) {
      newUser.functions = buildDefaultFunctionsForUser(newUser, entity);
    }
    if (!newUser.assignments) {
      newUser.assignments = buildDefaultAssignmentsForUser(newUser, entity);
    } else if (newUser.assignments.length > 0) {
      syncClassesAndSubjectsFromAssignments(newUser);
    }

    db.users.push(newUser);
    saveDb(db);
    return sendJson(res, 201, { user: sanitizeUser(newUser) });
  }

  if (pathname === '/api/users/import' && method === 'POST') {
    if (currentUser.role !== 'ti') {
      return sendJson(res, 403, {
        error: 'Apenas o Suporte TI pode importar professores em lote.',
      });
    }
    const body = await readJsonBody(req);
    const rows = Array.isArray(body.rows) ? body.rows : [];
    const updateExisting = Boolean(body.updateExisting);

    if (rows.length === 0) {
      return sendJson(res, 400, { error: 'Nenhuma linha válida para importar.' });
    }

    const now = new Date().toISOString();
    let created = 0;
    let updated = 0;
    let skipped = 0;
    const errors = [];

    rows.forEach((row, index) => {
      const login = normalizeLogin(row.login);
      const name = String(row.name || '').trim() || login;
      const password = String(row.password || '').trim() || db.settings.defaultPassword;
      const role = ['ti', 'coordenacao', 'auxiliar', 'professor'].includes(row.role)
        ? row.role
        : 'professor';
      let subjects = parseListField(row.subjects);
      let teacherType = normalizeTeacherType(row.teacherType, role);

      // Se importou sem especificar tipo, mas colocou disciplina típica de especialista (Arte, Ed. Física, Inglês) -> especialista!
      if (role === 'professor' && !row.teacherType && subjects.length > 0) {
        const hasOnlySpecialistSubjects = subjects.every((s) =>
          SPECIALIST_ONLY_FUND1.map(normalizeText).includes(normalizeText(s))
        );
        if (hasOnlySpecialistSubjects) teacherType = 'especialista';
      }
      if (role === 'professor' && teacherType === 'regente') {
        const merged = [...REGENTE_ALL_SUBJECTS];
        for (const s of subjects) {
          if (!merged.some((m) => normalizeText(m) === normalizeText(s))) {
            merged.push(s);
          }
        }
        subjects = merged.filter(
          (s) => !SPECIALIST_ONLY_FUND1.map(normalizeText).includes(normalizeText(s))
        );
      }

      if (!login) {
        errors.push(`Linha ${index + 1}: login vazio.`);
        skipped += 1;
        return;
      }

      const existing = db.users.find((u) => normalizeLogin(u.login) === login);
      if (existing) {
        if (!updateExisting) {
          skipped += 1;
          return;
        }
        existing.name = name || existing.name;
        if (existing.role === 'professor') {
          existing.teacherType = teacherType;
        }
        if (subjects.length) existing.subjects = subjects;
        const parsedClasses = expandClassCodes(row.classes);
        if (parsedClasses.length) {
          existing.classes = parsedClasses;
          existing.assignments = buildDefaultAssignmentsForUser(existing, existing.entity);
          existing.functions = buildDefaultFunctionsForUser(existing, existing.entity);
        }
        if (row.email) existing.email = String(row.email).trim();
        if (String(row.password || '').trim()) {
          existing.passwordHash = hashPassword(password);
          if (existing.role === 'professor') {
            existing.mustChangePassword = true;
          }
        }
        existing.updatedAt = now;
        updated += 1;
      } else {
        const parsedSplit = splitFullName(name);
        const entity = db.settings.schoolName || 'Colégio Adventista de Guarujá';
        const createdUser = {
          id: createId('usr'),
          name,
          firstName: parsedSplit.firstName,
          lastName: parsedSplit.lastName,
          login,
          email: String(row.email || '').trim(),
          cpf: String(row.cpf || '').trim(),
          birthDate: '',
          phone: '',
          entity,
          role,
          teacherType,
          passwordHash: hashPassword(password),
          mustChangePassword: role === 'professor',
          active: true,
          subjects,
          classes: expandClassCodes(row.classes),
          functions: [],
          assignments: [],
          createdAt: now,
          updatedAt: now,
        };
        createdUser.functions = buildDefaultFunctionsForUser(createdUser, entity);
        createdUser.assignments = buildDefaultAssignmentsForUser(createdUser, entity);
        db.users.push(createdUser);
        created += 1;
      }
    });

    saveDb(db);
    return sendJson(res, 200, {
      ok: true,
      summary: { created, updated, skipped, errors },
      users: db.users.map(sanitizeUser),
    });
  }

  if (pathname === '/api/users/bulk-action' && method === 'POST') {
    if (currentUser.role !== 'ti') {
      return sendJson(res, 403, { error: 'Apenas o Suporte TI pode executar ações em lote.' });
    }
    const body = await readJsonBody(req);
    const ids = Array.isArray(body.ids) ? body.ids : [];
    const action = String(body.action || '');
    const now = new Date().toISOString();
    let count = 0;

    for (const id of ids) {
      const target = db.users.find((u) => u.id === id);
      if (!target) continue;
      if (action === 'reset-password') {
        target.passwordHash = hashPassword(db.settings.defaultPassword);
        target.mustChangePassword = target.role === 'professor';
        target.updatedAt = now;
        count += 1;
      } else if (action === 'force-change') {
        target.mustChangePassword = true;
        target.updatedAt = now;
        count += 1;
      } else if (action === 'activate') {
        target.active = true;
        target.updatedAt = now;
        count += 1;
      } else if (action === 'deactivate' && target.id !== currentUser.id) {
        target.active = false;
        target.updatedAt = now;
        count += 1;
      }
    }

    saveDb(db);
    return sendJson(res, 200, { ok: true, count, users: db.users.map(sanitizeUser) });
  }

  const userForceMatch = pathname.match(/^\/api\/users\/([^/]+)\/force-password-change$/);
  if (userForceMatch && method === 'POST') {
    if (!isManager(currentUser)) {
      return sendJson(res, 403, { error: 'Sem permissão para forçar alteração de senha.' });
    }
    const target = db.users.find((u) => u.id === userForceMatch[1]);
    if (!target) return sendJson(res, 404, { error: 'Usuário não encontrado.' });
    target.mustChangePassword = true;
    target.updatedAt = new Date().toISOString();
    saveDb(db);
    return sendJson(res, 200, { ok: true, user: sanitizeUser(target) });
  }

  const userResetMatch = pathname.match(/^\/api\/users\/([^/]+)\/reset-password$/);
  if (userResetMatch && method === 'POST') {
    if (!isManager(currentUser)) {
      return sendJson(res, 403, { error: 'Sem permissão para redefinir senhas.' });
    }
    const targetId = userResetMatch[1];
    const target = db.users.find((u) => u.id === targetId);
    if (!target) return sendJson(res, 404, { error: 'Usuário não encontrado.' });
    if (currentUser.role === 'coordenacao' && target.role === 'ti') {
      return sendJson(res, 403, {
        error: 'A coordenação não pode redefinir a senha do Suporte TI.',
      });
    }

    const body = await readJsonBody(req);
    const nextPassword =
      String(body.customPassword || '').trim() || db.settings.defaultPassword;

    target.passwordHash = hashPassword(nextPassword);
    target.mustChangePassword = target.role === 'professor' ? true : Boolean(body.forceChange);
    target.updatedAt = new Date().toISOString();
    saveDb(db);

    return sendJson(res, 200, {
      ok: true,
      user: sanitizeUser(target),
      appliedPassword: nextPassword,
    });
  }

  const userIdMatch = pathname.match(/^\/api\/users\/([^/]+)$/);
  if (userIdMatch && method === 'PUT') {
    if (currentUser.role !== 'ti') {
      return sendJson(res, 403, { error: 'Apenas o Suporte TI pode editar usuários.' });
    }
    const target = db.users.find((u) => u.id === userIdMatch[1]);
    if (!target) return sendJson(res, 404, { error: 'Usuário não encontrado.' });

    const body = await readJsonBody(req);
    if (typeof body.firstName === 'string' || typeof body.lastName === 'string') {
      target.firstName = String(body.firstName ?? target.firstName ?? '').trim();
      target.lastName = String(body.lastName ?? target.lastName ?? '').trim();
      target.name = `${target.firstName} ${target.lastName}`.trim() || target.name;
    } else if (typeof body.name === 'string' && body.name.trim()) {
      target.name = body.name.trim();
      const s = splitFullName(target.name);
      target.firstName = s.firstName;
      target.lastName = s.lastName;
    }
    if (typeof body.email === 'string') target.email = body.email.trim();
    if (typeof body.cpf === 'string') target.cpf = body.cpf.trim();
    if (typeof body.birthDate === 'string') target.birthDate = body.birthDate.trim();
    if (typeof body.phone === 'string') target.phone = body.phone.trim();
    if (typeof body.entity === 'string' && body.entity.trim()) target.entity = body.entity.trim();
    if (typeof body.mustChangePassword === 'boolean') {
      target.mustChangePassword = body.mustChangePassword;
    }
    if (typeof body.login === 'string' && body.login.trim()) {
      const normalized = normalizeLogin(body.login);
      if (
        normalized !== normalizeLogin(target.login) &&
        db.users.some((u) => normalizeLogin(u.login) === normalized)
      ) {
        return sendJson(res, 409, { error: `O login "${normalized}" já está em uso.` });
      }
      target.login = normalized;
    }
    if (['ti', 'coordenacao', 'auxiliar', 'professor'].includes(body.role)) {
      if (target.id === currentUser.id && body.role !== 'ti') {
        return sendJson(res, 400, {
          error: 'Você não pode remover seu próprio perfil de Suporte TI.',
        });
      }
      target.role = body.role;
    }
    if (target.role === 'professor') {
      if (body.teacherType !== undefined) {
        target.teacherType = normalizeTeacherType(body.teacherType, 'professor');
      }
    } else {
      target.teacherType = null;
    }
    if (typeof body.active === 'boolean') {
      if (target.id === currentUser.id && !body.active) {
        return sendJson(res, 400, { error: 'Você não pode desativar sua própria conta.' });
      }
      target.active = body.active;
    }
    if (Array.isArray(body.functions)) {
      target.functions = body.functions;
    }
    if (Array.isArray(body.assignments)) {
      target.assignments = body.assignments;
      syncClassesAndSubjectsFromAssignments(target);
    } else {
      if (body.subjects !== undefined) target.subjects = parseListField(body.subjects);
      if (body.classes !== undefined) target.classes = expandClassCodes(body.classes);
    }
    target.updatedAt = new Date().toISOString();
    saveDb(db);

    return sendJson(res, 200, { user: sanitizeUser(target) });
  }

  if (userIdMatch && method === 'DELETE') {
    if (currentUser.role !== 'ti') {
      return sendJson(res, 403, { error: 'Apenas o Suporte TI pode excluir usuários.' });
    }
    const targetId = userIdMatch[1];
    if (targetId === currentUser.id) {
      return sendJson(res, 400, { error: 'Você não pode excluir seu próprio usuário.' });
    }
    const idx = db.users.findIndex((u) => u.id === targetId);
    if (idx === -1) return sendJson(res, 404, { error: 'Usuário não encontrado.' });
    db.users.splice(idx, 1);
    saveDb(db);
    return sendJson(res, 200, { ok: true });
  }

  // --- DOCUMENTS (ESQUELETOS PÁG 1 + PÁG 2 + PÁGINAS DE DISCIPLINAS) ---
  if (pathname === '/api/documents' && method === 'GET') {
    let docs = [...db.documents];
    if (currentUser.role === 'professor') {
      docs = docs
        .filter((d) => canProfessorAccessDocument(currentUser, d))
        .map((d) => filterDocumentForUser(d, currentUser));
    }
    docs.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    return sendJson(res, 200, { documents: docs });
  }

  if (pathname === '/api/documents' && method === 'POST') {
    if (!isManager(currentUser)) {
      return sendJson(res, 403, {
        error: 'Apenas Coordenação e Suporte TI podem criar esqueletos de documentos.',
      });
    }
    const body = await readJsonBody(req);
    const now = new Date().toISOString();
    const segment = String(body.segment || 'ENSINO FUNDAMENTAL I').trim();
    const doc = {
      id: createId('doc'),
      title: String(body.title || 'CRITÉRIOS AVALIATIVOS E CRONOGRAMA DAS ATIVIDADES').trim(),
      segment,
      classCode: String(body.classCode || '').trim().toUpperCase(),
      year: Number(body.year) || new Date().getFullYear(),
      bimester: Number(body.bimester) || 1,
      months: Array.isArray(body.months) ? body.months : [],
      subtitleNote:
        typeof body.subtitleNote === 'string' && body.subtitleNote.trim()
          ? body.subtitleNote.trim()
          : DEFAULT_SUBTITLE_NOTE,
      footerMessage:
        typeof body.footerMessage === 'string' && body.footerMessage.trim()
          ? body.footerMessage.trim()
          : DEFAULT_FOOTER_TEXT,
      dates: body.dates || {},
      manualOverrides: body.manualOverrides || {},
      page2: body.page2 || createDefaultPage2(false),
      subjectPages: Array.isArray(body.subjectPages)
        ? body.subjectPages
        : createDefaultSubjectPages(segment, false),
      releaseMode: body.releaseMode === 'manual' ? 'manual' : 'auto',
      allowedProfessorIds: Array.isArray(body.allowedProfessorIds)
        ? body.allowedProfessorIds.map(String)
        : [],
      status: body.status === 'publicado' ? 'publicado' : 'rascunho',
      createdBy: currentUser.id,
      createdByName: currentUser.name,
      createdAt: now,
      updatedAt: now,
    };

    db.documents.push(doc);
    saveDb(db);
    return sendJson(res, 201, { document: doc });
  }

  const docDupMatch = pathname.match(/^\/api\/documents\/([^/]+)\/duplicate$/);
  if (docDupMatch && method === 'POST') {
    if (!isManager(currentUser)) {
      return sendJson(res, 403, { error: 'Sem permissão para duplicar documento.' });
    }
    const source = db.documents.find((d) => d.id === docDupMatch[1]);
    if (!source) return sendJson(res, 404, { error: 'Documento não encontrado.' });

    const body = await readJsonBody(req);
    const now = new Date().toISOString();
    const copy = structuredClone(source);
    copy.id = createId('doc');
    copy.classCode = String(body.classCode || `${source.classCode} (Cópia)`).trim();
    if (body.segment) copy.segment = String(body.segment).trim();
    if (copy.page2 && Array.isArray(copy.page2.av1)) {
      copy.page2.av1 = (copy.page2.columns || REGENTE_DEFAULT_SUBJECTS).map((subject) => ({
        subject,
        entries: [],
        updatedBy: null,
        updatedByName: '',
        updatedAt: null,
      }));
    }
    // Mantém a estrutura de blocos e valores definidos pela coordenação, limpando o conteúdo dos professores
    if (Array.isArray(copy.subjectPages)) {
      const av2Std = getAv2StandardCriteria(copy.segment);
      copy.subjectPages = copy.subjectPages.map((sp) => ({
        ...sp,
        id: createId('sp'),
        blocks: (sp.blocks || []).map((blk) => ({
          ...blk,
          id: createId('blk'),
          items: (blk.items || []).map((itm) => ({
            ...itm,
            id: createId('itm'),
            dateText: '',
            content: '',
            criteria: blk.type === 'AV.2' ? av2Std : '',
          })),
        })),
        updatedBy: null,
        updatedByName: '',
        updatedAt: null,
      }));
    }
    copy.status = 'rascunho';
    copy.createdBy = currentUser.id;
    copy.createdByName = currentUser.name;
    copy.createdAt = now;
    copy.updatedAt = now;

    db.documents.push(copy);
    saveDb(db);
    return sendJson(res, 201, { document: copy });
  }

  // Professor (ou Coordenação/TI) salva o conteúdo e critérios da SUA disciplina (Páginas 3+)
  const docSubjectPageMatch = pathname.match(/^\/api\/documents\/([^/]+)\/subject-page$/);
  if (docSubjectPageMatch && method === 'PUT') {
    const doc = db.documents.find((d) => d.id === docSubjectPageMatch[1]);
    if (!doc) return sendJson(res, 404, { error: 'Documento não encontrado.' });
    if (currentUser.role === 'professor' && !canProfessorAccessDocument(currentUser, doc)) {
      return sendJson(res, 403, {
        error: 'Este documento não está liberado para sua série/turma.',
      });
    }

    const body = await readJsonBody(req);
    const subject = String(body.subject || '').trim();
    if (!subject) {
      return sendJson(res, 400, { error: 'Informe a disciplina.' });
    }
    if (!canProfessorEditSubject(currentUser, subject)) {
      return sendJson(res, 403, {
        error: `Você não tem permissão para visualizar ou editar a disciplina "${subject}".`,
      });
    }

    if (!Array.isArray(doc.subjectPages)) {
      doc.subjectPages = createDefaultSubjectPages(doc.segment, false);
    }

    const page = doc.subjectPages.find(
      (sp) => normalizeText(sp.subject) === normalizeText(subject)
    );
    if (!page) {
      return sendJson(res, 404, {
        error: `A disciplina "${subject}" ainda não foi adicionada ao esqueleto pela Coordenação.`,
      });
    }

    const incomingBlocks = Array.isArray(body.blocks) ? body.blocks : [];
    const av2Standard = getAv2StandardCriteria(doc.segment);

    // Atualiza mantendo 100% travados os blocos, valores e critério padrão de AV.2 definidos pela Coordenação
    page.blocks = (page.blocks || []).map((existingBlk, bIdx) => {
      const incBlk =
        incomingBlocks.find((b) => b.id && b.id === existingBlk.id) ||
        incomingBlocks[bIdx] ||
        {};
      const incItems = Array.isArray(incBlk.items) ? incBlk.items : [];

      return {
        ...existingBlk,
        items: (existingBlk.items || []).map((existingItm, iIdx) => {
          const incItm =
            incItems.find((it) => it.id && it.id === existingItm.id) ||
            incItems[iIdx] ||
            {};

          const isAv1 = existingBlk.type === 'AV.1';
          const isAv2 = existingBlk.type === 'AV.2';

          return {
            ...existingItm,
            // Valor é sempre da coordenação (nunca alterado por professor)
            value: existingItm.value,
            // Datas de AV.1 e AV.2 vêm da Página 2; Produtividade e Redação são digitadas pelo professor
            dateText:
              isAv1 || isAv2
                ? existingItm.dateText || ''
                : String(incItm.dateText ?? existingItm.dateText ?? '').trim(),
            // Objeto de conhecimento (conteúdo) o professor digita em todos os blocos
            content: String(incItm.content ?? existingItm.content ?? ''),
            // Critério de correção: na AV.2 é sempre texto padrão (travado para professor); nos demais o professor digita
            criteria: isAv2
              ? existingItm.criteria || av2Standard
              : String(incItm.criteria ?? existingItm.criteria ?? ''),
          };
        }),
      };
    });

    const now = new Date().toISOString();
    page.updatedBy = currentUser.id;
    page.updatedByName = currentUser.name;
    page.updatedAt = now;
    doc.updatedAt = now;
    saveDb(db);

    return sendJson(res, 200, {
      document: filterDocumentForUser(doc, currentUser),
    });
  }

  // Professor (ou Coordenação/TI) salva uma matéria no Calendário Organizacional AV.1
  const docAv1Match = pathname.match(/^\/api\/documents\/([^/]+)\/av1$/);
  if (docAv1Match && method === 'PUT') {
    const doc = db.documents.find((d) => d.id === docAv1Match[1]);
    if (!doc) return sendJson(res, 404, { error: 'Documento não encontrado.' });
    if (currentUser.role === 'professor' && !canProfessorAccessDocument(currentUser, doc)) {
      return sendJson(res, 403, {
        error: 'Este documento não está liberado para sua série/turma.',
      });
    }

    const body = await readJsonBody(req);
    const subject = String(body.subject || '').trim();
    const action = body.action === 'remove' ? 'remove' : 'upsert';

    if (!subject) {
      return sendJson(res, 400, { error: 'Informe o nome da disciplina.' });
    }
    if (!canProfessorEditSubject(currentUser, subject)) {
      return sendJson(res, 403, {
        error: `Seu perfil (${currentUser.teacherType === 'especialista' ? 'Especialista' : 'Regente'}) não tem permissão para alterar a disciplina "${subject}".`,
      });
    }

    if (!doc.page2) doc.page2 = createDefaultPage2(false);
    if (!Array.isArray(doc.page2.av1)) doc.page2.av1 = [];

    const idx = doc.page2.av1.findIndex(
      (item) => normalizeText(item.subject) === normalizeText(subject)
    );

    const now = new Date().toISOString();

    if (action === 'remove') {
      if (idx !== -1) {
        // Se a matéria faz parte das colunas padrão do AV2/REC, apenas limpa as datas; senão remove a coluna da AV1
        const isBaseCol = (doc.page2.columns || []).some(
          (c) => normalizeText(c) === normalizeText(subject)
        );
        if (isBaseCol) {
          doc.page2.av1[idx] = {
            subject: doc.page2.av1[idx].subject,
            entries: [],
            updatedBy: currentUser.id,
            updatedByName: currentUser.name,
            updatedAt: now,
          };
        } else {
          doc.page2.av1.splice(idx, 1);
        }
      }
    } else {
      const entries = Array.isArray(body.entries)
        ? body.entries
            .map((e) => ({
              series: String(e?.series || '').trim(),
              mode: e?.mode === 'range' ? 'range' : e?.mode === 'text' ? 'text' : 'dates',
              dates: Array.isArray(e?.dates)
                ? e.dates.map((d) => String(d).trim()).filter(Boolean)
                : [],
              startDate: String(e?.startDate || '').trim(),
              endDate: String(e?.endDate || '').trim(),
              customText: String(e?.customText || '').trim(),
            }))
            .filter(
              (e) =>
                e.dates.length > 0 ||
                e.startDate ||
                e.customText ||
                e.series
            )
        : [];

      const record = {
        subject,
        entries,
        updatedBy: currentUser.id,
        updatedByName: currentUser.name,
        updatedAt: now,
      };

      if (idx !== -1) {
        doc.page2.av1[idx] = record;
      } else {
        doc.page2.av1.push(record);
      }
    }

    doc.updatedAt = now;
    saveDb(db);
    return sendJson(res, 200, { document: filterDocumentForUser(doc, currentUser) });
  }

  const docIdMatch = pathname.match(/^\/api\/documents\/([^/]+)$/);
  if (docIdMatch && method === 'GET') {
    const doc = db.documents.find((d) => d.id === docIdMatch[1]);
    if (!doc) return sendJson(res, 404, { error: 'Documento não encontrado.' });
    if (currentUser.role === 'professor' && !canProfessorAccessDocument(currentUser, doc)) {
      return sendJson(res, 403, {
        error: 'Este documento não está liberado para sua série/turma.',
      });
    }
    return sendJson(res, 200, { document: filterDocumentForUser(doc, currentUser) });
  }

  if (docIdMatch && method === 'PUT') {
    if (!isManager(currentUser)) {
      return sendJson(res, 403, {
        error: 'Apenas Coordenação e Suporte TI podem editar o esqueleto.',
      });
    }
    const doc = db.documents.find((d) => d.id === docIdMatch[1]);
    if (!doc) return sendJson(res, 404, { error: 'Documento não encontrado.' });

    const body = await readJsonBody(req);
    const updatable = [
      'title',
      'segment',
      'classCode',
      'year',
      'bimester',
      'months',
      'subtitleNote',
      'footerMessage',
      'dates',
      'manualOverrides',
      'page2',
      'subjectPages',
      'releaseMode',
      'allowedProfessorIds',
      'status',
    ];
    for (const key of updatable) {
      if (body[key] !== undefined) {
        doc[key] = body[key];
      }
    }
    doc.updatedAt = new Date().toISOString();
    saveDb(db);
    return sendJson(res, 200, { document: doc });
  }

  if (docIdMatch && method === 'DELETE') {
    if (!isManager(currentUser)) {
      return sendJson(res, 403, { error: 'Sem permissão para excluir documento.' });
    }
    const idx = db.documents.findIndex((d) => d.id === docIdMatch[1]);
    if (idx === -1) return sendJson(res, 404, { error: 'Documento não encontrado.' });
    db.documents.splice(idx, 1);
    saveDb(db);
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { error: 'Rota não encontrada.' });
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (urlObj.pathname.startsWith('/api/')) {
      await handleApi(req, res, urlObj);
      return;
    }
    serveStatic(req, res, urlObj.pathname);
  } catch (err) {
    if (err?.message === 'PAYLOAD_TOO_LARGE') {
      return sendJson(res, 413, { error: 'Arquivo ou dados muito grandes (máx. 8MB).' });
    }
    if (err?.message === 'INVALID_JSON') {
      return sendJson(res, 400, { error: 'Formato JSON inválido.' });
    }
    console.error('[server error]', err);
    return sendJson(res, 500, { error: 'Erro interno no servidor.' });
  }
});

await dbManager.init();
server.listen(PORT, HOST, () => {
  console.log(
    `Sistema Critérios Avaliativos rodando em http://${HOST}:${PORT} [storage: ${dbManager.getStorageMode()}]`
  );
});
