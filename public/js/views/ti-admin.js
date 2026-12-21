import { api } from '../api.js';
import { escapeHtml } from '../document-renderer.js';
import { formatIsoToBr } from '../calendar-engine.js';
import { setOnlineHolidaysForYear } from '../holidays.js';
import {
  REGENTE_ALL_SUBJECTS,
  SPECIALIST_ONLY_FUND1,
  FUNDAMENTAL_SUBJECT_SUGGESTIONS,
  ALL_SUBJECT_SUGGESTIONS,
} from '../page2-model.js';
import {
  GRADE_CATALOG,
  TURNO_CODES,
  expandClassCodes,
} from '../class-codes.js';

const ROLE_LABELS = {
  ti: 'Suporte TI',
  coordenacao: 'Coordenação',
  auxiliar: 'Auxiliar Administrativo',
  professor: 'Professor',
};

function createLocalId(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

function formatClassCodeFriendly(code) {
  const clean = String(code || '').toUpperCase().trim();
  const m = clean.match(/^(EFUND|EMED)(0[1-9])(MA|MB|TA|TB)$/);
  if (!m) return clean;
  const num = Number(m[2]);
  const turno = m[3];
  if (m[1] === 'EFUND') {
    return `${num}º Ano - ${turno} (${clean})`;
  }
  return `${num}ª Série EM - ${turno} (${clean})`;
}

function levelFromClassCode(code) {
  const c = String(code || '').toUpperCase();
  if (/^EFUND0[1-5]/.test(c)) return 'Ensino Fundamental - 1º a 5º Anos';
  if (/^EFUND0[6-9]/.test(c)) return 'Ensino Fundamental - 6º a 9º Anos';
  if (/^EMED0[1-3]/.test(c)) return 'Ensino Médio - 1ª a 3ª Séries';
  return 'Ensino Fundamental - 1º a 5º Anos';
}

function getUserFunctionSummaryLines(u) {
  if (u.role === 'ti') return ['Suporte TI / Administrador'];
  if (u.role === 'coordenacao') return ['Coordenação Pedagógica'];
  if (u.role === 'auxiliar') return ['Auxiliar Administrativo'];

  const lines = [];
  if (Array.isArray(u.functions) && u.functions.length > 0) {
    for (const f of u.functions) {
      if (f.active === false) continue;
      if (f.level && !lines.includes(f.level)) lines.push(f.level);
      else if (f.roleLabel && !lines.includes(f.roleLabel)) lines.push(f.roleLabel);
    }
  }
  if (lines.length === 0) {
    const codes = expandClassCodes(u.classes || []);
    for (const c of codes) {
      const label = /^EFUND0[1-5]/.test(c)
        ? 'Ensino Fundamental I'
        : /^EFUND0[6-9]/.test(c)
          ? 'Ensino Fundamental II'
          : /^EMED0[1-3]/.test(c)
            ? 'Ensino Médio'
            : null;
      if (label && !lines.includes(label)) lines.push(label);
    }
  }
  if (lines.length === 0) {
    lines.push(u.teacherType === 'especialista' ? 'Especialista' : 'Ensino Fundamental I');
  }
  return lines;
}

function formatDateIsoToBrShort(isoStr) {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '—';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function parseSpreadsheetText(rawText) {
  const lines = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];

  const firstLine = lines[0];
  let sep = ',';
  if (firstLine.includes('\t')) sep = '\t';
  else if (firstLine.includes(';')) sep = ';';

  const splitLine = (line) => {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === sep && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const matrix = lines.map(splitLine);
  const headerCandidate = matrix[0].map((c) =>
    c
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
  );

  const hasHeader = headerCandidate.some((h) =>
    [
      'nome',
      'professor',
      'login',
      'username',
      'usuario',
      'email',
      'e-mail',
      'senha',
      'password',
      'tipo',
      'serie',
      'series',
      'turma',
      'turmas',
    ].includes(h)
  );

  let colIdx = {
    name: -1,
    login: -1,
    email: -1,
    password: -1,
    teacherType: -1,
    subjects: -1,
    classes: -1,
  };

  let startIndex = 0;
  if (hasHeader) {
    startIndex = 1;
    headerCandidate.forEach((h, idx) => {
      if (['nome', 'professor', 'nome completo', 'nome do professor'].includes(h))
        colIdx.name = idx;
      else if (['login', 'username', 'usuario', 'user'].includes(h)) colIdx.login = idx;
      else if (['email', 'e-mail'].includes(h)) colIdx.email = idx;
      else if (['senha', 'password', 'senha inicial'].includes(h)) colIdx.password = idx;
      else if (
        ['tipo', 'categoria', 'funcao', 'atuacao', 'regente/especialista', 'regente ou especialista'].includes(h)
      )
        colIdx.teacherType = idx;
      else if (['disciplinas', 'disciplina', 'materias', 'materia'].includes(h))
        colIdx.subjects = idx;
      else if (['turmas', 'turma', 'series', 'serie', 'serie/turma', 'codigo turma', 'nomenclatura'].includes(h))
        colIdx.classes = idx;
    });
    if (colIdx.login === -1 && colIdx.email >= 0) colIdx.login = colIdx.email;
  } else {
    const sample = matrix[0];
    if (sample.length === 1) {
      colIdx.login = 0;
    } else if (sample.length === 2) {
      const col0LooksLikeLogin = !sample[0].includes(' ') || sample[0].includes('@');
      if (col0LooksLikeLogin) {
        colIdx.login = 0;
        colIdx.password = 1;
      } else {
        colIdx.name = 0;
        colIdx.login = 1;
      }
    } else {
      colIdx.name = 0;
      colIdx.login = 1;
      colIdx.password = 2;
      if (sample.length >= 4) colIdx.teacherType = 3;
      if (sample.length >= 5) colIdx.subjects = 4;
      if (sample.length >= 6) colIdx.classes = 5;
    }
  }

  const rows = [];
  for (let i = startIndex; i < matrix.length; i += 1) {
    const cols = matrix[i];
    const login = colIdx.login >= 0 ? cols[colIdx.login] || '' : '';
    const name = colIdx.name >= 0 ? cols[colIdx.name] || '' : login;
    const email = colIdx.email >= 0 ? cols[colIdx.email] || '' : '';
    const password = colIdx.password >= 0 ? cols[colIdx.password] || '' : '';
    const teacherType = colIdx.teacherType >= 0 ? cols[colIdx.teacherType] || '' : '';
    const subjects = colIdx.subjects >= 0 ? cols[colIdx.subjects] || '' : '';
    const classes = colIdx.classes >= 0 ? cols[colIdx.classes] || '' : '';
    if (!login && !name) continue;
    rows.push({
      name: name || login,
      login: login.trim(),
      email: email.trim(),
      password: password.trim(),
      teacherType: teacherType.trim(),
      subjects,
      classes,
      role: 'professor',
    });
  }
  return rows;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function renderAdminView(
  container,
  { currentUser, settings, onSettingsUpdated, showToast }
) {
  const isTI = currentUser.role === 'ti';
  const defaultEntity = settings.schoolName || 'Colégio Adventista de Guarujá';

  // Estado principal da view HUB Usuários
  let viewMode = 'list'; // 'list' | 'edit' | 'create'
  let users = [];
  let loadingUsers = true;
  let storageMode = '';

  // Filtros da listagem (padrão Print 1)
  let filterEntity = defaultEntity;
  let filterRole = 'all'; // 'all' | 'professor' | 'coordenacao' | 'ti'
  let filterTeacherType = 'all'; // 'all' | 'regente' | 'especialista'
  let filterPassStatus = 'all'; // 'all' | 'pending' | 'custom'
  let filterActive = 'active'; // 'active' | 'inactive' | 'all'
  let filterLevel = 'all'; // 'all' | 'fund1' | 'fund2' | 'emed'
  let searchInputVal = '';
  let appliedSearch = '';
  let currentPage = 1;
  const PAGE_SIZE = 15;
  let selectedIds = new Set();
  let actionsMenuOpen = false;

  // Estado da tela de Edição / Criação (Prints 3 e 4)
  let editDraft = null;
  let editAssignmentYear = new Date().getFullYear();

  // Modais auxiliares acessados pelo menu "Ações" ou botões do card
  let activeModal = null; // null | 'import' | 'default-pass' | 'holidays' | 'branding' | 'add-function' | 'add-assignment'
  let batchText = '';
  let batchPreview = [];
  let batchUpdateExisting = true;
  let holidayYear = new Date().getFullYear();
  let holidayData = null;
  let loadingHolidays = false;
  let auxAsgGrades = ['EFUND01'];

  async function loadHealth() {
    try {
      const h = await api.health();
      storageMode = h.storage || '';
      render();
    } catch {
      // ignora
    }
  }

  async function loadUsers() {
    loadingUsers = true;
    render();
    try {
      const res = await api.listUsers();
      users = res.users || [];
      if (editDraft?.id) {
        const refreshed = users.find((u) => u.id === editDraft.id);
        if (refreshed) editDraft = structuredClone(refreshed);
      }
    } catch (err) {
      showToast(err.message || 'Erro ao carregar usuários.', 'error');
    } finally {
      loadingUsers = false;
      render();
    }
  }

  async function loadHolidaysData(forceRefresh = false) {
    loadingHolidays = true;
    render();
    try {
      const res = await api.getHolidays(holidayYear, forceRefresh);
      holidayData = res;
      if (res?.holidays) {
        setOnlineHolidaysForYear(holidayYear, res.holidays, res.source);
      }
      if (forceRefresh) {
        showToast(`Feriados de ${holidayYear} sincronizados (${res.source})!`, 'success');
      }
    } catch (err) {
      showToast(err.message || 'Erro ao carregar feriados.', 'error');
    } finally {
      loadingHolidays = false;
      render();
    }
  }

  function getFilteredUsers() {
    return users.filter((u) => {
      if (filterEntity && filterEntity !== 'all') {
        if ((u.entity || defaultEntity) !== filterEntity) return false;
      }
      if (filterRole !== 'all' && u.role !== filterRole) return false;
      if (filterTeacherType !== 'all') {
        if (u.role !== 'professor') return false;
        if ((u.teacherType || 'regente') !== filterTeacherType) return false;
      }
      if (filterPassStatus === 'pending' && !u.mustChangePassword) return false;
      if (filterPassStatus === 'custom' && u.mustChangePassword) return false;
      if (filterActive === 'active' && !u.active) return false;
      if (filterActive === 'inactive' && u.active) return false;
      if (filterLevel !== 'all') {
        const lines = getUserFunctionSummaryLines(u).join(' ').toLowerCase();
        const codes = (u.classes || []).join(' ').toUpperCase();
        if (filterLevel === 'fund1' && !lines.includes('fundamental i') && !/EFUND0[1-5]/.test(codes))
          return false;
        if (filterLevel === 'fund2' && !lines.includes('fundamental ii') && !/EFUND0[6-9]/.test(codes))
          return false;
        if (filterLevel === 'emed' && !lines.includes('médio') && !/EMED0[1-3]/.test(codes))
          return false;
      }
      if (appliedSearch.trim()) {
        const q = appliedSearch.toLowerCase();
        const hay = [
          u.name,
          u.firstName,
          u.lastName,
          u.email,
          u.login,
          u.cpf,
          ...(u.subjects || []),
          ...(u.classes || []),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function openCreateUserScreen() {
    editDraft = {
      id: null,
      firstName: '',
      lastName: '',
      name: '',
      login: '',
      email: '',
      cpf: '',
      birthDate: '',
      phone: '',
      entity: defaultEntity,
      role: 'professor',
      teacherType: 'regente',
      active: true,
      mustChangePassword: true,
      password: '',
      subjects: [...REGENTE_ALL_SUBJECTS],
      classes: [],
      functions: [
        {
          id: createLocalId('fn'),
          unit: defaultEntity,
          roleLabel: 'Professor(a) Regente - (Ensino Fundamental I)',
          level: 'Ensino Fundamental I',
          active: true,
          authorized: true,
        },
      ],
      assignments: [],
      updatedAt: new Date().toISOString(),
    };
    viewMode = 'create';
    actionsMenuOpen = false;
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openEditUserScreen(u) {
    editDraft = structuredClone(u);
    if (!Array.isArray(editDraft.functions)) editDraft.functions = [];
    if (!Array.isArray(editDraft.assignments)) editDraft.assignments = [];
    viewMode = 'edit';
    actionsMenuOpen = false;
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function exportFilteredCsv(list) {
    const header = 'Nome;Username;Email;Entidade;Grupo;Tipo;Disciplinas;Turmas;Status';
    const lines = list.map((u) =>
      [
        u.name,
        u.login,
        u.email || '',
        u.entity || defaultEntity,
        ROLE_LABELS[u.role] || u.role,
        u.role === 'professor' ? (u.teacherType || 'regente') : '',
        (u.subjects || []).join(', '),
        (u.classes || []).join(', '),
        u.active ? 'Ativo' : 'Inativo',
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(';')
    );
    const csv = [header, ...lines].join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `usuarios-cag-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`${list.length} usuário(s) exportado(s) para CSV.`, 'success');
  }

  function render() {
    if (viewMode === 'edit' || viewMode === 'create') {
      renderEditView();
    } else {
      renderListView();
    }
  }

  // =========================================================================
  // TELA 1: LISTAGEM DE USUÁRIOS (PRINTS 1 e 2)
  // =========================================================================
  function renderListView() {
    const filtered = getFilteredUsers();
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (currentPage > totalPages) currentPage = totalPages;
    const startIdx = (currentPage - 1) * PAGE_SIZE;
    const pageItems = filtered.slice(startIdx, startIdx + PAGE_SIZE);
    const allOnPageSelected =
      pageItems.length > 0 && pageItems.every((u) => selectedIds.has(u.id));

    const activeChips = [];
    if (filterEntity && filterEntity !== 'all') {
      activeChips.push({ key: 'entity', label: filterEntity });
    }
    if (filterRole !== 'all') {
      activeChips.push({ key: 'role', label: ROLE_LABELS[filterRole] || filterRole });
    }
    if (filterTeacherType !== 'all') {
      activeChips.push({
        key: 'teacherType',
        label: filterTeacherType === 'regente' ? 'Regente' : 'Especialista',
      });
    }
    if (filterPassStatus !== 'all') {
      activeChips.push({
        key: 'passStatus',
        label: filterPassStatus === 'pending' ? 'Troca pendente' : 'Senha personalizada',
      });
    }
    if (filterActive !== 'all') {
      activeChips.push({
        key: 'active',
        label: filterActive === 'active' ? 'Ativos' : 'Inativos',
      });
    }
    if (filterLevel !== 'all') {
      const mapLvl = {
        fund1: 'Ensino Fundamental I',
        fund2: 'Ensino Fundamental II',
        emed: 'Ensino Médio',
      };
      activeChips.push({ key: 'level', label: mapLvl[filterLevel] });
    }
    if (appliedSearch.trim()) {
      activeChips.push({ key: 'search', label: `Busca: "${appliedSearch.trim()}"` });
    }

    container.innerHTML = `
      <div class="hub-page">
        <!-- CARD 1: SUBHEADER / BREADCRUMB -->
        <div class="hub-card hub-subheader">
          <div class="hub-subheader-left">
            <span class="hub-subheader-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="#3699FF"><path d="M12 12a5 5 0 100-10 5 5 0 000 10zm0 2c-4.42 0-8 2.24-8 5v1h16v-1c0-2.76-3.58-5-8-5z"/></svg>
            </span>
            <h1 class="hub-subheader-title">Usuários</h1>
            <span class="hub-count-badge">${filtered.length}</span>
            <span class="hub-subheader-sep"></span>
            <span class="hub-breadcrumb">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#3699FF" stroke-width="2"><path d="M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1v-9.5z"/></svg>
              <span>- Listagem</span>
            </span>
          </div>
          <div class="hub-subheader-right">
            ${
              storageMode === 'postgres'
                ? `<span class="hub-pill-tag hub-pill-green">PostgreSQL (Nuvem)</span>`
                : storageMode === 'local-json'
                  ? `<span class="hub-pill-tag hub-pill-yellow">Banco Local</span>`
                  : ''
            }
          </div>
        </div>

        <!-- CARD 2: FILTROS (2 LINHAS) -->
        <div class="hub-card hub-filters-card">
          <div class="hub-filters-row-1">
            <select id="f-entity" class="hub-select">
              <option value="${escapeHtml(defaultEntity)}" ${filterEntity === defaultEntity ? 'selected' : ''}>${escapeHtml(defaultEntity)}</option>
              <option value="all" ${filterEntity === 'all' ? 'selected' : ''}>Todas as entidades</option>
            </select>

            <select id="f-role" class="hub-select">
              <option value="all" ${filterRole === 'all' ? 'selected' : ''}>Todos os grupos</option>
              <option value="professor" ${filterRole === 'professor' ? 'selected' : ''}>Professor</option>
              <option value="coordenacao" ${filterRole === 'coordenacao' ? 'selected' : ''}>Coordenação</option>
              <option value="auxiliar" ${filterRole === 'auxiliar' ? 'selected' : ''}>Auxiliar Administrativo</option>
              <option value="ti" ${filterRole === 'ti' ? 'selected' : ''}>Suporte TI</option>
            </select>

            <select id="f-teacher-type" class="hub-select">
              <option value="all" ${filterTeacherType === 'all' ? 'selected' : ''}>Todos (Regente / Especialista)</option>
              <option value="regente" ${filterTeacherType === 'regente' ? 'selected' : ''}>Regente</option>
              <option value="especialista" ${filterTeacherType === 'especialista' ? 'selected' : ''}>Especialista</option>
            </select>

            <select id="f-pass-status" class="hub-select">
              <option value="all" ${filterPassStatus === 'all' ? 'selected' : ''}>Todos status de senha</option>
              <option value="pending" ${filterPassStatus === 'pending' ? 'selected' : ''}>Troca pendente (1º acesso)</option>
              <option value="custom" ${filterPassStatus === 'custom' ? 'selected' : ''}>Senha personalizada</option>
            </select>

            <select id="f-active" class="hub-select">
              <option value="active" ${filterActive === 'active' ? 'selected' : ''}>Ativos</option>
              <option value="inactive" ${filterActive === 'inactive' ? 'selected' : ''}>Inativos</option>
              <option value="all" ${filterActive === 'all' ? 'selected' : ''}>Todos</option>
            </select>
          </div>

          <form id="hub-search-form" class="hub-filters-row-2">
            <input
              type="text"
              id="f-search"
              class="hub-input hub-search-wide"
              placeholder="Pesquise por nome, e-mail, username, disciplina ou turma"
              value="${escapeHtml(searchInputVal)}"
            />

            <select id="f-level" class="hub-select">
              <option value="all" ${filterLevel === 'all' ? 'selected' : ''}>Todos os níveis</option>
              <option value="fund1" ${filterLevel === 'fund1' ? 'selected' : ''}>Ensino Fundamental I</option>
              <option value="fund2" ${filterLevel === 'fund2' ? 'selected' : ''}>Ensino Fundamental II</option>
              <option value="emed" ${filterLevel === 'emed' ? 'selected' : ''}>Ensino Médio</option>
            </select>

            <button type="submit" class="hub-btn hub-btn-blue">Buscar</button>
          </form>
        </div>

        <!-- CARD 3: TABELA + CHIPS + EXPORTAR + AÇÕES -->
        <div class="hub-card hub-table-card">
          <div class="hub-table-toolbar">
            <div class="hub-chips-bar">
              ${activeChips
                .map(
                  (c) => `
                <span class="hub-filter-chip">
                  <span>${escapeHtml(c.label)}</span>
                  <button type="button" class="hub-chip-x" data-clear-chip="${c.key}" title="Remover filtro">&times;</button>
                </span>
              `
                )
                .join('')}
              ${
                activeChips.length > 0
                  ? `<button type="button" class="hub-btn-clear-filters" id="btn-clear-all-filters">Limpar filtros</button>`
                  : ''
              }
            </div>

            <div class="hub-toolbar-actions">
              <button type="button" class="hub-btn hub-btn-teal" id="btn-hub-export">Exportar</button>

              <div class="hub-dropdown-wrap">
                <button type="button" class="hub-btn hub-btn-lavender" id="btn-hub-actions">
                  Ações ${selectedIds.size > 0 ? `(${selectedIds.size})` : ''} ▾
                </button>
                ${
                  actionsMenuOpen
                    ? `
                  <div class="hub-dropdown-menu" id="hub-actions-menu">
                    ${
                      isTI
                        ? `
                      <button type="button" class="hub-dd-item" data-dd="create-user">+ Novo Usuário</button>
                      <button type="button" class="hub-dd-item" data-dd="import">Importar Planilha Google / CSV</button>
                      <div class="hub-dd-divider"></div>
                    `
                        : ''
                    }
                    <button type="button" class="hub-dd-item" data-dd="default-pass">Senha Padrão do Sistema</button>
                    <button type="button" class="hub-dd-item" data-dd="holidays">Feriados Online & Recessos</button>
                    <button type="button" class="hub-dd-item" data-dd="branding">Cabeçalho, Rodapé e Marca d'água</button>
                    ${
                      isTI
                        ? `<button type="button" class="hub-dd-item" data-dd="backup">Baixar Backup (.json)</button>`
                        : ''
                    }
                    ${
                      isTI && selectedIds.size > 0
                        ? `
                      <div class="hub-dd-divider"></div>
                      <div class="hub-dd-header">Em lote (${selectedIds.size} selecionado(s))</div>
                      <button type="button" class="hub-dd-item" data-dd="bulk-reset">Redefinir senha p/ padrão</button>
                      <button type="button" class="hub-dd-item" data-dd="bulk-force">Forçar troca de senha</button>
                      <button type="button" class="hub-dd-item" data-dd="bulk-activate">Ativar selecionados</button>
                      <button type="button" class="hub-dd-item hub-dd-danger" data-dd="bulk-deactivate">Desativar selecionados</button>
                    `
                        : ''
                    }
                  </div>
                `
                    : ''
                }
              </div>
            </div>
          </div>

          <div class="hub-table-wrap">
            <table class="hub-table">
              <thead>
                <tr>
                  <th style="width:44px;text-align:center;">
                    <input type="checkbox" class="hub-checkbox" id="chk-select-all" ${allOnPageSelected ? 'checked' : ''} />
                  </th>
                  <th>Nome</th>
                  <th>Username</th>
                  <th>Entidade</th>
                  <th>Função</th>
                  <th>Grupo</th>
                  <th style="width:110px;text-align:center;">Ação</th>
                </tr>
              </thead>
              <tbody>
                ${
                  loadingUsers
                    ? `<tr><td colspan="7" class="hub-empty-cell">Carregando usuários...</td></tr>`
                    : pageItems.length === 0
                      ? `<tr><td colspan="7" class="hub-empty-cell">Nenhum usuário encontrado para os filtros aplicados.</td></tr>`
                      : pageItems
                          .map((u) => {
                            const fnLines = getUserFunctionSummaryLines(u);
                            const isChecked = selectedIds.has(u.id);
                            return `
                          <tr class="${!u.active ? 'hub-row-inactive' : ''}" data-uid="${escapeHtml(u.id)}">
                            <td style="text-align:center;">
                              <input type="checkbox" class="hub-checkbox chk-row-user" value="${escapeHtml(u.id)}" ${isChecked ? 'checked' : ''} />
                            </td>
                            <td>
                              <button type="button" class="hub-name-link" data-open-edit="${escapeHtml(u.id)}">
                                ${escapeHtml(u.name)}
                              </button>
                              <div class="hub-sub-email">
                                ${escapeHtml(u.email || (u.classes?.length ? u.classes.join(', ') : 'Sem e-mail cadastrado'))}
                              </div>
                            </td>
                            <td>
                              <div class="hub-username-cell">
                                <span>${escapeHtml(u.login)}</span>
                                ${
                                  u.mustChangePassword
                                    ? `<span class="hub-status-dot-warn" title="Troca de senha pendente no 1º acesso">!</span>`
                                    : `<span class="hub-check-green" title="Acesso ativo e senha definida">✓</span>`
                                }
                              </div>
                            </td>
                            <td>
                              <span class="hub-entity-link">${escapeHtml(u.entity || defaultEntity)}</span>
                            </td>
                            <td>
                              <div class="hub-fn-stack">
                                ${fnLines.map((line) => `<div>${escapeHtml(line)}</div>`).join('')}
                              </div>
                            </td>
                            <td>
                              <span class="hub-group-text">${escapeHtml(ROLE_LABELS[u.role] || u.role)}</span>
                            </td>
                            <td>
                              <div class="hub-action-btns">
                                <button
                                  type="button"
                                  class="hub-icon-btn hub-icon-edit"
                                  data-open-edit="${escapeHtml(u.id)}"
                                  title="${isTI ? 'Editar usuário' : 'Visualizar / gerenciar senha'}"
                                >
                                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                                </button>
                                ${
                                  isTI
                                    ? `<button
                                         type="button"
                                         class="hub-icon-btn hub-icon-reset"
                                         data-impersonate="${escapeHtml(u.id)}"
                                         title="Acessar sistema com o perfil deste usuário (sem senha)"
                                       >
                                         <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h4a2 2 0 012 2v14a2 2 0 01-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg>
                                       </button>`
                                    : `<button
                                         type="button"
                                         class="hub-icon-btn hub-icon-reset"
                                         data-quick-reset="${escapeHtml(u.id)}"
                                         title="Redefinir senha para a senha padrão (${escapeHtml(settings.defaultPassword || '')})"
                                       >
                                         <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h4a2 2 0 012 2v14a2 2 0 01-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg>
                                       </button>`
                                }
                              </div>
                            </td>
                          </tr>
                        `;
                          })
                          .join('')
                }
              </tbody>
            </table>
          </div>

          <!-- PAGINAÇÃO (PRINT 2) -->
          <div class="hub-pagination">
            <button type="button" class="hub-page-btn" data-page="1" ${currentPage <= 1 ? 'disabled' : ''}>«</button>
            <button type="button" class="hub-page-btn" data-page="${Math.max(1, currentPage - 1)}" ${currentPage <= 1 ? 'disabled' : ''}>‹</button>
            ${Array.from({ length: totalPages }, (_, i) => i + 1)
              .map(
                (p) =>
                  `<button type="button" class="hub-page-btn ${p === currentPage ? 'active' : ''}" data-page="${p}">${p}</button>`
              )
              .join('')}
            <button type="button" class="hub-page-btn" data-page="${Math.min(totalPages, currentPage + 1)}" ${currentPage >= totalPages ? 'disabled' : ''}>›</button>
            <button type="button" class="hub-page-btn" data-page="${totalPages}" ${currentPage >= totalPages ? 'disabled' : ''}>»</button>
          </div>
        </div>

        ${renderAuxiliaryModals()}
      </div>
    `;

    bindListEvents(filtered);
    bindAuxiliaryModals();
  }

  function bindListEvents(filtered) {
    container.querySelector('#f-entity')?.addEventListener('change', (e) => {
      filterEntity = e.target.value;
      currentPage = 1;
      render();
    });
    container.querySelector('#f-role')?.addEventListener('change', (e) => {
      filterRole = e.target.value;
      currentPage = 1;
      render();
    });
    container.querySelector('#f-teacher-type')?.addEventListener('change', (e) => {
      filterTeacherType = e.target.value;
      currentPage = 1;
      render();
    });
    container.querySelector('#f-pass-status')?.addEventListener('change', (e) => {
      filterPassStatus = e.target.value;
      currentPage = 1;
      render();
    });
    container.querySelector('#f-active')?.addEventListener('change', (e) => {
      filterActive = e.target.value;
      currentPage = 1;
      render();
    });
    container.querySelector('#f-level')?.addEventListener('change', (e) => {
      filterLevel = e.target.value;
      currentPage = 1;
      render();
    });
    container.querySelector('#f-search')?.addEventListener('input', (e) => {
      searchInputVal = e.target.value;
    });
    container.querySelector('#hub-search-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      appliedSearch = searchInputVal;
      currentPage = 1;
      render();
    });

    container.querySelectorAll('[data-clear-chip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.clearChip;
        if (key === 'entity') filterEntity = 'all';
        if (key === 'role') filterRole = 'all';
        if (key === 'teacherType') filterTeacherType = 'all';
        if (key === 'passStatus') filterPassStatus = 'all';
        if (key === 'active') filterActive = 'all';
        if (key === 'level') filterLevel = 'all';
        if (key === 'search') {
          searchInputVal = '';
          appliedSearch = '';
        }
        currentPage = 1;
        render();
      });
    });

    container.querySelector('#btn-clear-all-filters')?.addEventListener('click', () => {
      filterEntity = 'all';
      filterRole = 'all';
      filterTeacherType = 'all';
      filterPassStatus = 'all';
      filterActive = 'all';
      filterLevel = 'all';
      searchInputVal = '';
      appliedSearch = '';
      currentPage = 1;
      render();
    });

    container.querySelector('#btn-hub-export')?.addEventListener('click', () => {
      exportFilteredCsv(filtered);
    });

    container.querySelector('#btn-hub-actions')?.addEventListener('click', (e) => {
      e.stopPropagation();
      actionsMenuOpen = !actionsMenuOpen;
      render();
    });

    if (actionsMenuOpen) {
      const closeOutside = (e) => {
        if (!e.target.closest('.hub-dropdown-wrap')) {
          actionsMenuOpen = false;
          document.removeEventListener('click', closeOutside);
          render();
        }
      };
      setTimeout(() => document.addEventListener('click', closeOutside), 0);
    }

    container.querySelectorAll('[data-dd]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const act = btn.dataset.dd;
        actionsMenuOpen = false;
        if (act === 'create-user') {
          openCreateUserScreen();
          return;
        }
        if (act === 'import') {
          activeModal = 'import';
          render();
          return;
        }
        if (act === 'default-pass') {
          activeModal = 'default-pass';
          render();
          return;
        }
        if (act === 'holidays') {
          activeModal = 'holidays';
          if (!holidayData) await loadHolidaysData(false);
          else render();
          return;
        }
        if (act === 'branding') {
          activeModal = 'branding';
          render();
          return;
        }
        if (act === 'backup') {
          try {
            const res = await api.getBackup();
            const blob = new Blob([JSON.stringify(res, null, 2)], {
              type: 'application/json;charset=utf-8',
            });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `backup-criterios-avaliativos-${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
            URL.revokeObjectURL(url);
            showToast('Backup baixado com sucesso!', 'success');
          } catch (err) {
            showToast(err.message, 'error');
          }
          render();
          return;
        }
        if (act.startsWith('bulk-')) {
          const map = {
            'bulk-reset': 'reset-password',
            'bulk-force': 'force-change',
            'bulk-activate': 'activate',
            'bulk-deactivate': 'deactivate',
          };
          const ok = window.confirm(
            `Aplicar esta ação em lote nos ${selectedIds.size} usuário(s) selecionado(s)?`
          );
          if (!ok) {
            render();
            return;
          }
          try {
            const res = await api.bulkUserAction([...selectedIds], map[act]);
            users = res.users || users;
            selectedIds.clear();
            showToast(`Ação aplicada em ${res.count} usuário(s)!`, 'success');
          } catch (err) {
            showToast(err.message, 'error');
          }
          render();
        }
      });
    });

    container.querySelector('#chk-select-all')?.addEventListener('change', (e) => {
      const startIdx = (currentPage - 1) * PAGE_SIZE;
      const pageItems = filtered.slice(startIdx, startIdx + PAGE_SIZE);
      if (e.target.checked) {
        pageItems.forEach((u) => selectedIds.add(u.id));
      } else {
        pageItems.forEach((u) => selectedIds.delete(u.id));
      }
      render();
    });

    container.querySelectorAll('.chk-row-user').forEach((chk) => {
      chk.addEventListener('change', () => {
        if (chk.checked) selectedIds.add(chk.value);
        else selectedIds.delete(chk.value);
        render();
      });
    });

    container.querySelectorAll('[data-open-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const u = users.find((x) => x.id === btn.dataset.openEdit);
        if (u) openEditUserScreen(u);
      });
    });

    container.querySelectorAll('[data-impersonate]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const u = users.find((x) => x.id === btn.dataset.impersonate);
        if (!u) return;
        try {
          await api.impersonateUser(u.id);
          window.dispatchEvent(new CustomEvent('cag-session-changed'));
        } catch (err) {
          showToast(err.message || 'Erro ao acessar como usuário.', 'error');
        }
      });
    });

    container.querySelectorAll('[data-quick-reset]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const u = users.find((x) => x.id === btn.dataset.quickReset);
        if (!u) return;
        const ok = window.confirm(
          `Redefinir a senha de "${u.name}" (${u.login}) para a Senha Padrão (${settings.defaultPassword})?\nNo próximo acesso será solicitada uma nova senha pessoal.`
        );
        if (!ok) return;
        try {
          await api.resetUserPassword(u.id);
          showToast(`Senha de ${u.login} redefinida para a senha padrão!`, 'success');
          await loadUsers();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    container.querySelectorAll('[data-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        currentPage = Number(btn.dataset.page) || 1;
        render();
      });
    });
  }

  // =========================================================================
  // TELA 2: EDIÇÃO / CADASTRO DE USUÁRIO (PRINTS 3 e 4)
  // =========================================================================
  function renderEditView() {
    const u = editDraft;
    const isNew = viewMode === 'create';
    const visibleAssignments = (u.assignments || []).filter(
      (a) => Number(a.year || editAssignmentYear) === Number(editAssignmentYear)
    );

    container.innerHTML = `
      <div class="hub-page">
        <!-- CARD 1: SUBHEADER / BREADCRUMB -->
        <div class="hub-card hub-subheader">
          <div class="hub-subheader-left">
            <span class="hub-subheader-icon">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="#3699FF"><path d="M12 12a5 5 0 100-10 5 5 0 000 10zm0 2c-4.42 0-8 2.24-8 5v1h16v-1c0-2.76-3.58-5-8-5z"/></svg>
            </span>
            <h1 class="hub-subheader-title">Usuários</h1>
            <span class="hub-subheader-sep"></span>
            <span class="hub-breadcrumb">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#3699FF" stroke-width="2"><path d="M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1v-9.5z"/></svg>
              <button type="button" class="hub-breadcrumb-link" id="btn-bc-list">- Listagem</button>
              <span>- ${isNew ? 'Novo Usuário' : 'Edição'}</span>
            </span>
          </div>
        </div>

        <!-- CARD 2: DADOS PESSOAIS (PRINT 3) -->
        <div class="hub-card hub-personal-card">
          <div class="hub-card-top-bar">
            <div class="hub-card-title-group">
              <h2>Dados pessoais</h2>
              <span class="hub-mail-icon" title="Notificação de credenciais">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="#F64E60"><path d="M20 4H4a2 2 0 00-2 2v12a2 2 0 002 2h16a2 2 0 002-2V6a2 2 0 00-2-2zm0 4l-8 5-8-5V6l8 5 8-5v2z"/></svg>
              </span>
            </div>

            ${
              !isNew
                ? `
              <div class="hub-personal-actions">
                <span class="hub-pill-muted">Última alteração: ${formatDateIsoToBrShort(u.updatedAt)}</span>
                <button type="button" class="hub-pill-btn hub-pill-purple" id="btn-edit-force-change">
                  Forçar alteração
                </button>
                <button type="button" class="hub-pill-btn hub-pill-amber" id="btn-edit-reset-pass">
                  Redefinir Senha
                </button>
                ${
                  isTI && u.id !== currentUser.id
                    ? `<button type="button" class="hub-pill-btn hub-pill-pink" id="btn-edit-delete-user">
                         Excluir Usuário
                       </button>`
                    : ''
                }
                <button type="button" class="hub-square-teal" id="btn-edit-refresh" title="Recarregar dados">↻</button>
                ${
                  isTI
                    ? `<button type="button" class="hub-square-teal" id="btn-edit-impersonate" title="Acessar sistema com o perfil deste usuário (sem senha)">
                         <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h4a2 2 0 012 2v14a2 2 0 01-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg>
                       </button>`
                    : ''
                }
                <button type="button" class="hub-square-teal" id="btn-edit-back-icon" title="Voltar para a listagem">←</button>
              </div>
            `
                : ''
            }
          </div>

          <form id="hub-personal-form" class="hub-personal-grid">
            <div class="hub-photo-col">
              <label class="hub-field-label">Foto</label>
              <div class="hub-photo-box">
                <svg width="64" height="64" viewBox="0 0 24 24" fill="#FFFFFF" opacity="0.85"><path d="M12 12a4.5 4.5 0 100-9 4.5 4.5 0 000 9zm0 2c-4.42 0-8 2.24-8 5v1h16v-1c0-2.76-3.58-5-8-5z"/></svg>
              </div>
            </div>

            <div class="hub-fields-col">
              <!-- Linha 1: Ativo + CPF + Grupo + Tipo Docente -->
              <div class="hub-form-row hub-row-4">
                <div class="hub-field hub-field-switch">
                  <label class="hub-field-label">Ativo</label>
                  <label class="hub-switch">
                    <input type="checkbox" id="ed-active" ${u.active !== false ? 'checked' : ''} ${!isTI ? 'disabled' : ''} />
                    <span class="hub-slider"></span>
                  </label>
                </div>

                <div class="hub-field">
                  <label class="hub-field-label">CPF</label>
                  <input type="text" id="ed-cpf" class="hub-input hub-input-soft" value="${escapeHtml(u.cpf || '')}" placeholder="000.000.000-00" ${!isTI ? 'disabled' : ''} />
                </div>

                <div class="hub-field">
                  <label class="hub-field-label">Grupo de Acesso*</label>
                  <select id="ed-role" class="hub-select" ${!isTI ? 'disabled' : ''}>
                    <option value="professor" ${u.role === 'professor' ? 'selected' : ''}>Professor</option>
                    <option value="coordenacao" ${u.role === 'coordenacao' ? 'selected' : ''}>Coordenação</option>
                    <option value="auxiliar" ${u.role === 'auxiliar' ? 'selected' : ''}>Auxiliar Administrativo</option>
                    <option value="ti" ${u.role === 'ti' ? 'selected' : ''}>Suporte TI</option>
                  </select>
                </div>

                <div class="hub-field" id="ed-teacher-type-box" ${u.role !== 'professor' ? 'style="visibility:hidden;"' : ''}>
                  <label class="hub-field-label">Tipo Docente*</label>
                  <select id="ed-teacher-type" class="hub-select" ${!isTI ? 'disabled' : ''}>
                    <option value="regente" ${u.teacherType !== 'especialista' ? 'selected' : ''}>Regente</option>
                    <option value="especialista" ${u.teacherType === 'especialista' ? 'selected' : ''}>Especialista</option>
                  </select>
                </div>
              </div>

              <!-- Linha 2: Nome + Sobrenome + Username -->
              <div class="hub-form-row hub-row-3">
                <div class="hub-field">
                  <label class="hub-field-label">Nome*</label>
                  <input type="text" id="ed-firstname" class="hub-input hub-input-soft" value="${escapeHtml(u.firstName || '')}" required ${!isTI ? 'disabled' : ''} />
                </div>

                <div class="hub-field">
                  <label class="hub-field-label">Sobrenome*</label>
                  <input type="text" id="ed-lastname" class="hub-input hub-input-soft" value="${escapeHtml(u.lastName || '')}" ${!isTI ? 'disabled' : ''} />
                </div>

                <div class="hub-field">
                  <label class="hub-field-label">Username*</label>
                  <div class="hub-username-group">
                    <span class="hub-username-icon">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#5E6278" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-3.5 3.6-6 8-6s8 2.5 8 6"/></svg>
                    </span>
                    <input type="text" id="ed-login" class="hub-username-input" value="${escapeHtml(u.login || '')}" placeholder="nome.sobrenome" required ${!isTI ? 'disabled' : ''} />
                    <span class="hub-username-check">✓</span>
                    <span class="hub-username-suffix">@eaportal.org</span>
                  </div>
                </div>
              </div>

              <!-- Linha 3: E-mail + Data de nascimento + Celular -->
              <div class="hub-form-row hub-row-email">
                <div class="hub-field">
                  <label class="hub-field-label">E-mail</label>
                  <input type="email" id="ed-email" class="hub-input" value="${escapeHtml(u.email || '')}" placeholder="professor@email.com" ${!isTI ? 'disabled' : ''} />
                </div>

                <div class="hub-field">
                  <label class="hub-field-label">Data de nascimento</label>
                  <input type="date" id="ed-birth" class="hub-input hub-input-soft" value="${escapeHtml(u.birthDate || '')}" ${!isTI ? 'disabled' : ''} />
                </div>

                <div class="hub-field">
                  <label class="hub-field-label">Celular</label>
                  <input type="text" id="ed-phone" class="hub-input" value="${escapeHtml(u.phone || '')}" placeholder="(13) 99999-9999" ${!isTI ? 'disabled' : ''} />
                </div>
              </div>

              <!-- Linha 4: Troca obrigatória / Senha inicial -->
              <div class="hub-form-row hub-row-2">
                <div class="hub-field hub-field-switch">
                  <label class="hub-field-label">Troca obrigatória de senha no próximo login</label>
                  <label class="hub-switch">
                    <input type="checkbox" id="ed-must-change" ${u.mustChangePassword ? 'checked' : ''} ${!isTI ? 'disabled' : ''} />
                    <span class="hub-slider"></span>
                  </label>
                </div>

                ${
                  isNew
                    ? `
                  <div class="hub-field">
                    <label class="hub-field-label">Senha Inicial (deixe vazio para usar padrão: ${escapeHtml(settings.defaultPassword || '')})</label>
                    <input type="text" id="ed-password" class="hub-input" value="${escapeHtml(u.password || '')}" placeholder="Padrão: ${escapeHtml(settings.defaultPassword || '')}" />
                  </div>
                `
                    : `<div></div>`
                }
              </div>

              <div class="hub-form-footer">
                <button type="button" class="hub-btn-cancel" id="btn-ed-cancel">Cancelar</button>
                ${
                  isTI
                    ? `<button type="submit" class="hub-btn hub-btn-teal" id="btn-ed-save">Salvar</button>`
                    : ''
                }
              </div>
            </div>
          </form>
        </div>

        <!-- CARD 3: FUNÇÕES (PRINT 4 — TOPO) -->
        <div class="hub-card hub-section-card">
          <div class="hub-section-header">
            <h2>Funções</h2>
            ${
              isTI
                ? `<button type="button" class="hub-btn hub-btn-blue hub-btn-sm" id="btn-add-function">Adicionar</button>`
                : ''
            }
          </div>

          <div class="hub-table-wrap">
            <table class="hub-clean-table">
              <thead>
                <tr>
                  <th>Unidade</th>
                  <th>Função</th>
                  <th style="width:110px;text-align:center;">Status</th>
                  <th style="width:120px;text-align:center;">Autorizado</th>
                  <th style="width:80px;text-align:center;">Ação</th>
                </tr>
              </thead>
              <tbody>
                ${
                  (u.functions || []).length === 0
                    ? `<tr><td colspan="5" class="hub-empty-cell">Nenhuma função adicionada.</td></tr>`
                    : (u.functions || [])
                        .map(
                          (fn, idx) => `
                      <tr>
                        <td>${escapeHtml(fn.unit || defaultEntity)}</td>
                        <td>${escapeHtml(fn.roleLabel)}</td>
                        <td style="text-align:center;">
                          <label class="hub-switch">
                            <input type="checkbox" class="chk-fn-status" data-idx="${idx}" ${fn.active !== false ? 'checked' : ''} ${!isTI ? 'disabled' : ''} />
                            <span class="hub-slider"></span>
                          </label>
                        </td>
                        <td style="text-align:center;">
                          <label class="hub-switch">
                            <input type="checkbox" class="chk-fn-auth" data-idx="${idx}" ${fn.authorized !== false ? 'checked' : ''} ${!isTI ? 'disabled' : ''} />
                            <span class="hub-slider"></span>
                          </label>
                        </td>
                        <td style="text-align:center;">
                          ${
                            isTI
                              ? `<button type="button" class="hub-trash-btn" data-remove-fn="${idx}" title="Remover função">
                                   <svg width="14" height="14" viewBox="0 0 24 24" fill="#F64E60"><path d="M6 19a2 2 0 002 2h8a2 2 0 002-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
                                 </button>`
                              : '—'
                          }
                        </td>
                      </tr>
                    `
                        )
                        .join('')
                }
              </tbody>
            </table>
          </div>
        </div>

        <!-- CARD 4: PROFESSOR — TURMAS E DISCIPLINAS POR ANO (PRINT 4 — BASE) -->
        ${
          u.role === 'professor'
            ? `
          <div class="hub-card hub-section-card">
            <div class="hub-section-header">
              <h2>Professor</h2>
              <div class="hub-section-controls">
                <select id="sel-asg-year" class="hub-select hub-select-compact">
                  ${[2025, 2026, 2027, 2028]
                    .map(
                      (y) =>
                        `<option value="${y}" ${Number(editAssignmentYear) === y ? 'selected' : ''}>${y}</option>`
                    )
                    .join('')}
                </select>
                ${
                  isTI
                    ? `<button type="button" class="hub-btn hub-btn-blue hub-btn-sm" id="btn-add-assignment">Adicionar</button>`
                    : ''
                }
              </div>
            </div>

            <div class="hub-table-wrap">
              <table class="hub-clean-table">
                <thead>
                  <tr>
                    <th>Unidade</th>
                    <th>Nível</th>
                    <th>Turma</th>
                    <th>Disciplina</th>
                    <th style="width:100px;text-align:center;">Status</th>
                    <th style="width:80px;text-align:center;">Ação</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    visibleAssignments.length === 0
                      ? `<tr><td colspan="6" class="hub-empty-cell">Nenhuma turma vinculada para ${editAssignmentYear}. Clique em <strong>Adicionar</strong> para vincular séries/turmas (EFUND01MA..EMED03TB).</td></tr>`
                      : visibleAssignments
                          .map((asg) => {
                            const realIdx = u.assignments.indexOf(asg);
                            return `
                          <tr>
                            <td>${escapeHtml(asg.unit || defaultEntity)}</td>
                            <td>${escapeHtml(asg.level || levelFromClassCode(asg.classCode))}</td>
                            <td>${escapeHtml(formatClassCodeFriendly(asg.classCode))}</td>
                            <td>${escapeHtml(asg.subject)}</td>
                            <td style="text-align:center;">
                              <label class="hub-switch">
                                <input type="checkbox" class="chk-asg-status" data-idx="${realIdx}" ${asg.active !== false ? 'checked' : ''} ${!isTI ? 'disabled' : ''} />
                                <span class="hub-slider"></span>
                              </label>
                            </td>
                            <td style="text-align:center;">
                              ${
                                isTI
                                  ? `<button type="button" class="hub-trash-btn" data-remove-asg="${realIdx}" title="Remover vínculo">
                                       <svg width="14" height="14" viewBox="0 0 24 24" fill="#F64E60"><path d="M6 19a2 2 0 002 2h8a2 2 0 002-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>
                                     </button>`
                                  : '—'
                              }
                            </td>
                          </tr>
                        `;
                          })
                          .join('')
                  }
                </tbody>
              </table>
            </div>
          </div>
        `
            : ''
        }

        ${renderAuxiliaryModals()}
      </div>
    `;

    bindEditEvents();
    bindAuxiliaryModals();
  }

  async function saveEditDraft(silent = false) {
    const u = editDraft;
    if (!u.firstName?.trim() && !u.name?.trim()) {
      showToast('Informe o nome do usuário.', 'error');
      return false;
    }
    if (!u.login?.trim()) {
      showToast('Informe o username (login).', 'error');
      return false;
    }

    const payload = {
      firstName: u.firstName.trim(),
      lastName: (u.lastName || '').trim(),
      name: `${u.firstName.trim()} ${(u.lastName || '').trim()}`.trim(),
      login: u.login.trim(),
      email: (u.email || '').trim(),
      cpf: (u.cpf || '').trim(),
      birthDate: (u.birthDate || '').trim(),
      phone: (u.phone || '').trim(),
      entity: u.entity || defaultEntity,
      role: u.role,
      teacherType: u.role === 'professor' ? u.teacherType || 'regente' : null,
      active: u.active !== false,
      mustChangePassword: Boolean(u.mustChangePassword),
      functions: u.functions || [],
      assignments: u.role === 'professor' ? u.assignments || [] : [],
      password: u.password || '',
    };

    try {
      let res;
      if (viewMode === 'create' || !u.id) {
        res = await api.createUser(payload);
        editDraft = structuredClone(res.user);
        viewMode = 'edit';
        if (!silent) showToast('Usuário criado com sucesso!', 'success');
      } else {
        res = await api.updateUser(u.id, payload);
        editDraft = structuredClone(res.user);
        if (!silent) showToast('Dados salvos com sucesso!', 'success');
      }
      await loadUsers();
      return true;
    } catch (err) {
      showToast(err.message || 'Erro ao salvar usuário.', 'error');
      return false;
    }
  }

  function bindEditEvents() {
    const u = editDraft;
    const goBackToList = () => {
      viewMode = 'list';
      editDraft = null;
      render();
    };

    container.querySelector('#btn-bc-list')?.addEventListener('click', goBackToList);
    container.querySelector('#btn-ed-cancel')?.addEventListener('click', goBackToList);
    container.querySelector('#btn-edit-back-icon')?.addEventListener('click', goBackToList);

    container.querySelector('#btn-edit-refresh')?.addEventListener('click', async () => {
      await loadUsers();
      showToast('Dados atualizados.', 'info');
    });

    container.querySelector('#btn-edit-impersonate')?.addEventListener('click', async () => {
      try {
        await api.impersonateUser(u.id);
        window.dispatchEvent(new CustomEvent('cag-session-changed'));
      } catch (err) {
        showToast(err.message || 'Erro ao acessar como usuário.', 'error');
      }
    });

    container.querySelector('#btn-edit-force-change')?.addEventListener('click', async () => {
      try {
        await api.forcePasswordChange(u.id);
        showToast(`Troca de senha obrigatória ativada para ${u.login}!`, 'success');
        await loadUsers();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    container.querySelector('#btn-edit-reset-pass')?.addEventListener('click', async () => {
      const ok = window.confirm(
        `Redefinir a senha de "${u.name}" para a Senha Padrão (${settings.defaultPassword})?`
      );
      if (!ok) return;
      try {
        await api.resetUserPassword(u.id);
        showToast(`Senha redefinida para "${settings.defaultPassword}"!`, 'success');
        await loadUsers();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    container.querySelector('#btn-edit-delete-user')?.addEventListener('click', async () => {
      const ok = window.confirm(`Excluir permanentemente o usuário "${u.name}" (${u.login})?`);
      if (!ok) return;
      try {
        await api.deleteUser(u.id);
        showToast('Usuário excluído com sucesso.', 'success');
        viewMode = 'list';
        editDraft = null;
        await loadUsers();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Bind dos campos de dados pessoais
    container.querySelector('#ed-active')?.addEventListener('change', (e) => {
      u.active = e.target.checked;
    });
    container.querySelector('#ed-cpf')?.addEventListener('input', (e) => {
      u.cpf = e.target.value;
    });
    container.querySelector('#ed-role')?.addEventListener('change', (e) => {
      u.role = e.target.value;
      if (u.role === 'professor' && !u.teacherType) u.teacherType = 'regente';
      render();
    });
    container.querySelector('#ed-teacher-type')?.addEventListener('change', (e) => {
      u.teacherType = e.target.value;
    });
    container.querySelector('#ed-firstname')?.addEventListener('input', (e) => {
      u.firstName = e.target.value;
    });
    container.querySelector('#ed-lastname')?.addEventListener('input', (e) => {
      u.lastName = e.target.value;
    });
    container.querySelector('#ed-login')?.addEventListener('input', (e) => {
      u.login = e.target.value;
    });
    container.querySelector('#ed-email')?.addEventListener('input', (e) => {
      u.email = e.target.value;
    });
    container.querySelector('#ed-birth')?.addEventListener('change', (e) => {
      u.birthDate = e.target.value;
    });
    container.querySelector('#ed-phone')?.addEventListener('input', (e) => {
      u.phone = e.target.value;
    });
    container.querySelector('#ed-must-change')?.addEventListener('change', (e) => {
      u.mustChangePassword = e.target.checked;
    });
    container.querySelector('#ed-password')?.addEventListener('input', (e) => {
      u.password = e.target.value;
    });

    container.querySelector('#hub-personal-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      await saveEditDraft(false);
    });

    // Funções
    container.querySelector('#btn-add-function')?.addEventListener('click', () => {
      activeModal = 'add-function';
      render();
    });

    container.querySelectorAll('.chk-fn-status').forEach((chk) => {
      chk.addEventListener('change', async () => {
        u.functions[Number(chk.dataset.idx)].active = chk.checked;
        if (u.id) await saveEditDraft(true);
      });
    });

    container.querySelectorAll('.chk-fn-auth').forEach((chk) => {
      chk.addEventListener('change', async () => {
        u.functions[Number(chk.dataset.idx)].authorized = chk.checked;
        if (u.id) await saveEditDraft(true);
      });
    });

    container.querySelectorAll('[data-remove-fn]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        u.functions.splice(Number(btn.dataset.removeFn), 1);
        if (u.id) await saveEditDraft(true);
        else render();
      });
    });

    // Professor (Assignments)
    container.querySelector('#sel-asg-year')?.addEventListener('change', (e) => {
      editAssignmentYear = Number(e.target.value) || new Date().getFullYear();
      render();
    });

    container.querySelector('#btn-add-assignment')?.addEventListener('click', () => {
      auxAsgGrades = ['EFUND01'];
      activeModal = 'add-assignment';
      render();
    });

    container.querySelectorAll('.chk-asg-status').forEach((chk) => {
      chk.addEventListener('change', async () => {
        u.assignments[Number(chk.dataset.idx)].active = chk.checked;
        if (u.id) await saveEditDraft(true);
      });
    });

    container.querySelectorAll('[data-remove-asg]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        u.assignments.splice(Number(btn.dataset.removeAsg), 1);
        if (u.id) await saveEditDraft(true);
        else render();
      });
    });
  }

  // =========================================================================
  // MODAIS AUXILIARES (IMPORTAÇÃO, SENHA PADRÃO, FERIADOS, BRANDING, FUNÇÃO, TURMA)
  // =========================================================================
  function renderAuxiliaryModals() {
    if (!activeModal) return '';

    if (activeModal === 'add-function') {
      const fnOptions =
        editDraft?.role === 'ti'
          ? [['Suporte TI - Administrador Geral|Administração', 'Suporte TI - Administrador Geral']]
          : editDraft?.role === 'coordenacao'
            ? [['Coordenação Pedagógica|Coordenação', 'Coordenação Pedagógica']]
            : editDraft?.role === 'auxiliar'
              ? [['Auxiliar Administrativo|Administração / Fiscalização', 'Auxiliar Administrativo']]
            : editDraft?.teacherType === 'especialista'
              ? [
                  ['Professor(a) Especialista - (Ensino Fundamental I)|Ensino Fundamental I', 'Professor(a) Especialista - (Ensino Fundamental I)'],
                  ['Professor(a) Especialista - (Ensino Fundamental II)|Ensino Fundamental II', 'Professor(a) Especialista - (Ensino Fundamental II)'],
                  ['Professor(a) Especialista - (Ensino Médio)|Ensino Médio', 'Professor(a) Especialista - (Ensino Médio)'],
                ]
              : [
                  ['Professor(a) Regente - (Ensino Fundamental I)|Ensino Fundamental I', 'Professor(a) Regente - (Ensino Fundamental I)'],
                ];

      return `
        <div class="modal-backdrop" id="aux-modal-bg">
          <div class="modal-card">
            <div class="modal-header">
              <h3>Adicionar Função</h3>
              <button type="button" class="btn-icon-remove" data-close-aux>&times;</button>
            </div>
            <form id="form-aux-fn" class="stack-form">
              <div class="form-group">
                <label>Unidade</label>
                <input type="text" id="aux-fn-unit" value="${escapeHtml(defaultEntity)}" required />
              </div>
              <div class="form-group">
                <label>Função / Nível</label>
                <select id="aux-fn-preset" class="hub-select">
                  ${fnOptions
                    .map(([val, label]) => `<option value="${escapeHtml(val)}">${escapeHtml(label)}</option>`)
                    .join('')}
                </select>
              </div>
              <div class="form-actions-row">
                <button type="button" class="hub-btn-cancel" data-close-aux>Cancelar</button>
                <button type="submit" class="hub-btn hub-btn-blue hub-btn-sm">Adicionar</button>
              </div>
            </form>
          </div>
        </div>
      `;
    }

    if (activeModal === 'add-assignment') {
      const isRegente = editDraft?.teacherType !== 'especialista';
      const availableGrades = isRegente
        ? GRADE_CATALOG.filter((g) => /^EFUND0[1-5]$/.test(g.prefix))
        : GRADE_CATALOG;

      const validPrefixes = new Set(availableGrades.map((g) => g.prefix));
      auxAsgGrades = auxAsgGrades.filter((p) => validPrefixes.has(p));
      if (auxAsgGrades.length === 0 && availableGrades.length > 0) {
        auxAsgGrades = [availableGrades[0].prefix];
      }

      const allOnlyFund1 =
        auxAsgGrades.length > 0 && auxAsgGrades.every((p) => /^EFUND0[1-5]$/.test(p));
      const hasEmed = auxAsgGrades.some((p) => /^EMED0[1-3]$/.test(p));

      const specialistSubjectPool = allOnlyFund1
        ? SPECIALIST_ONLY_FUND1
        : hasEmed
          ? ALL_SUBJECT_SUGGESTIONS
          : FUNDAMENTAL_SUBJECT_SUGGESTIONS;

      return `
        <div class="modal-backdrop" id="aux-modal-bg">
          <div class="modal-card modal-card-wide">
            <div class="modal-header">
              <h3>Vincular Turma(s) e Disciplina (${editAssignmentYear})</h3>
              <button type="button" class="btn-icon-remove" data-close-aux>&times;</button>
            </div>
            <form id="form-aux-asg" class="stack-form">
              <div class="form-group">
                <div class="panel-heading-row" style="margin-bottom:6px;">
                  <label style="margin:0;">
                    Séries (marque uma ou várias)
                    ${isRegente ? ' — Regente: 1º ao 5º Ano' : ''}
                  </label>
                  <div class="header-actions-group">
                    <button type="button" class="btn btn-outline btn-xs" data-quick-grades="fund1">1º–5º</button>
                    ${
                      !isRegente
                        ? `
                      <button type="button" class="btn btn-outline btn-xs" data-quick-grades="fund2">6º–9º</button>
                      <button type="button" class="btn btn-outline btn-xs" data-quick-grades="emed">Ens. Médio</button>
                    `
                        : ''
                    }
                  </div>
                </div>
                <div class="subject-picker-grid">
                  ${availableGrades
                    .map(
                      (g) => `
                    <label class="subject-check-pill">
                      <input type="checkbox" class="chk-aux-grade" value="${g.prefix}" ${auxAsgGrades.includes(g.prefix) ? 'checked' : ''} />
                      <span>${escapeHtml(g.label)} (${g.prefix})</span>
                    </label>
                  `
                    )
                    .join('')}
                </div>
              </div>

              <div class="form-group">
                <label>Turnos / Turmas (marque um ou mais)</label>
                <div class="turno-checks-row">
                  ${TURNO_CODES.map(
                    (t, idx) => `
                    <label class="turno-check-pill">
                      <input type="checkbox" class="chk-aux-turno" value="${t}" ${idx === 0 ? 'checked' : ''} />
                      <span>${t}</span>
                    </label>
                  `
                  ).join('')}
                </div>
              </div>

              ${
                isRegente
                  ? `
                <div class="info-banner" style="margin:6px 0 12px;">
                  <strong>Regente (1º ao 5º Ano):</strong> inclui automaticamente <strong>Língua Portuguesa, Geografia, História, Ciências, Matemática e Ensino Religioso</strong> (excluindo Arte, Educação Física e Língua Inglesa).
                </div>
              `
                  : `
                <div class="form-group">
                  <label>
                    Disciplina(s) do Especialista
                    ${allOnlyFund1 ? ' <span class="muted-small">(1º ao 5º: somente Arte, Educação Física ou Língua Inglesa)</span>' : ''}
                  </label>
                  <div class="subject-picker-grid">
                    ${specialistSubjectPool
                      .map(
                        (s) => `
                      <label class="subject-check-pill ${SPECIALIST_ONLY_FUND1.includes(s) ? 'pill-specialist' : ''}">
                        <input type="checkbox" class="chk-aux-subj" value="${escapeHtml(s)}" ${(editDraft?.subjects || []).includes(s) ? 'checked' : ''} />
                        <span>${escapeHtml(s)}</span>
                      </label>
                    `
                      )
                      .join('')}
                  </div>
                </div>
              `
              }

              <div class="form-actions-row">
                <button type="button" class="hub-btn-cancel" data-close-aux>Cancelar</button>
                <button type="submit" class="hub-btn hub-btn-blue hub-btn-sm">Vincular Turma(s)</button>
              </div>
            </form>
          </div>
        </div>
      `;
    }

    if (activeModal === 'import') {
      return `
        <div class="modal-backdrop" id="aux-modal-bg">
          <div class="modal-card modal-card-xl">
            <div class="modal-header">
              <h3>Importar Professores em Lote (Google Planilhas / CSV)</h3>
              <button type="button" class="btn-icon-remove" data-close-aux>&times;</button>
            </div>
            <div class="nomenclature-guide-box">
              <strong>Padrão de Nomenclatura das Séries/Turmas:</strong>
              <div class="nomenclature-examples">
                <span><strong>Fund. I (1º–5º):</strong> <code>EFUND01MA</code>, <code>EFUND01MA/TA/TB</code> ... <code>EFUND05TB</code> (Regente inclui Ensino Religioso)</span>
                <span><strong>Fund. II (6º–9º):</strong> <code>EFUND06MA</code>, <code>EFUND06MB</code> ... <code>EFUND09MA/MB</code></span>
                <span><strong>Ensino Médio:</strong> <code>EMED01MA</code>, <code>EMED01MA/MB</code>, <code>EMED02MA</code>, <code>EMED03MA</code></span>
              </div>
            </div>
            <div class="card-header-flex">
              <input type="file" id="input-csv-file" accept=".csv,.txt,.tsv" />
              <button type="button" class="hub-btn hub-btn-teal hub-btn-sm" id="btn-download-csv-template">
                Baixar Modelo CSV Padrão
              </button>
            </div>
            <div class="form-group">
              <label>Ou cole diretamente da Planilha Google (Nome, Login, Senha, Tipo, Disciplinas, Série, E-mail):</label>
              <textarea
                id="textarea-batch-paste"
                rows="6"
                placeholder="Nome&#9;Login&#9;Senha&#9;Tipo&#9;Disciplinas&#9;Série&#10;Ana Paula&#9;ana.paula&#9;&#9;regente&#9;&#9;EFUND01MA&#10;Carlos Eduardo&#9;carlos.eduardo&#9;&#9;especialista&#9;História&#9;EFUND09MA/MB"
              >${escapeHtml(batchText)}</textarea>
            </div>
            <div class="inline-helper-row" style="justify-content:space-between;">
              <label class="checkbox-inline">
                <input type="checkbox" id="chk-update-existing" ${batchUpdateExisting ? 'checked' : ''} />
                Atualizar se o username já existir
              </label>
              <div class="header-actions-group">
                <button type="button" class="btn btn-secondary btn-sm" id="btn-preview-batch">Analisar (${batchPreview.length})</button>
                <button type="button" class="hub-btn hub-btn-blue hub-btn-sm" id="btn-confirm-batch" ${batchPreview.length === 0 ? 'disabled' : ''}>Confirmar Importação</button>
              </div>
            </div>
            ${
              batchPreview.length > 0
                ? `
              <div class="table-scroll" style="max-height:220px;margin-top:10px;">
                <table class="data-table">
                  <thead><tr><th>#</th><th>Nome</th><th>Username</th><th>Tipo</th><th>Disciplinas</th><th>Turmas</th></tr></thead>
                  <tbody>
                    ${batchPreview
                      .slice(0, 60)
                      .map(
                        (r, i) => `
                      <tr>
                        <td>${i + 1}</td>
                        <td>${escapeHtml(r.name)}</td>
                        <td><code>${escapeHtml(r.login)}</code></td>
                        <td>${escapeHtml(r.teacherType || 'auto')}</td>
                        <td>${escapeHtml(r.subjects || 'Padrão Regente')}</td>
                        <td><code>${escapeHtml(expandClassCodes(r.classes).join(', ') || '—')}</code></td>
                      </tr>
                    `
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
            `
                : ''
            }
          </div>
        </div>
      `;
    }

    if (activeModal === 'default-pass') {
      const pendingCount = users.filter((u) => u.role === 'professor' && u.mustChangePassword).length;
      return `
        <div class="modal-backdrop" id="aux-modal-bg">
          <div class="modal-card">
            <div class="modal-header">
              <h3>Senha Padrão do Sistema</h3>
              <button type="button" class="btn-icon-remove" data-close-aux>&times;</button>
            </div>
            <div class="highlight-info-box">
              <span>Senha padrão atual:</span>
              <strong class="mono-big">${escapeHtml(settings.defaultPassword || '—')}</strong>
            </div>
            <form id="form-default-password" class="stack-form">
              <div class="form-group">
                <label>Nova Senha Padrão (mínimo 4 caracteres)</label>
                <input type="text" id="input-new-default-pass" minlength="4" value="${escapeHtml(settings.defaultPassword || '')}" required />
              </div>
              <label class="checkbox-inline">
                <input type="checkbox" id="chk-apply-pending" checked />
                Atualizar também os ${pendingCount} professor(es) com troca pendente
              </label>
              <div class="form-actions-row">
                <button type="button" class="hub-btn-cancel" data-close-aux>Cancelar</button>
                <button type="submit" class="hub-btn hub-btn-teal hub-btn-sm">Salvar Senha Padrão</button>
              </div>
            </form>
          </div>
        </div>
      `;
    }

    if (activeModal === 'holidays') {
      const holidays = holidayData?.holidays || [];
      const recesses = holidayData?.schoolRecesses || [];
      const src = holidayData?.source || '—';
      return `
        <div class="modal-backdrop" id="aux-modal-bg">
          <div class="modal-card modal-card-xl">
            <div class="modal-header">
              <h3>Feriados Online (BrasilAPI) & Recessos Escolares (${holidayYear})</h3>
              <button type="button" class="btn-icon-remove" data-close-aux>&times;</button>
            </div>
            <div class="card-header-flex">
              <span class="muted-small">Fonte: <strong>${escapeHtml(src)}</strong> • Nacionais + SP (09/07) + Guarujá (15/01)</span>
              <div class="header-actions-group">
                <input type="number" id="holiday-year-input" class="hub-input" style="width:92px;" value="${holidayYear}" min="2024" max="2035" />
                <button type="button" class="hub-btn hub-btn-blue hub-btn-sm" id="btn-refresh-brasilapi" ${loadingHolidays ? 'disabled' : ''}>
                  ${loadingHolidays ? 'Sincronizando...' : 'Sincronizar Online'}
                </button>
              </div>
            </div>
            <div class="grid-2" style="gap:16px;">
              <div>
                <h4 style="margin:0 0 8px;">Recessos Anuais do Colégio</h4>
                <form id="form-add-recess" class="stack-form">
                  <div class="form-group"><label>Data</label><input type="date" id="recess-date" required /></div>
                  <div class="form-group"><label>Descrição</label><input type="text" id="recess-name" placeholder="Ex: Emenda Dia das Crianças" required /></div>
                  <button type="submit" class="hub-btn hub-btn-teal hub-btn-sm">+ Adicionar Recesso</button>
                </form>
                <ul class="recess-list" style="margin-top:10px;">
                  ${recesses
                    .map(
                      (r, i) => `<li><span><strong>${formatIsoToBr(r.date)}</strong> — ${escapeHtml(r.name)}</span><button type="button" class="btn-icon-remove" data-remove-recess="${i}">&times;</button></li>`
                    )
                    .join('')}
                </ul>
              </div>
              <div class="table-scroll" style="max-height:290px;">
                <table class="data-table">
                  <thead><tr><th>Data</th><th>Feriado</th><th>Tipo</th></tr></thead>
                  <tbody>
                    ${holidays
                      .map(
                        (h) => `<tr><td><strong>${formatIsoToBr(h.date)}</strong></td><td>${escapeHtml(h.name)}</td><td>${escapeHtml(h.scope)}</td></tr>`
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    if (activeModal === 'branding') {
      return `
        <div class="modal-backdrop" id="aux-modal-bg">
          <div class="modal-card modal-card-xl">
            <div class="modal-header">
              <h3>Cabeçalho, Rodapé e Marca d'água dos PDFs</h3>
              <button type="button" class="btn-icon-remove" data-close-aux>&times;</button>
            </div>
            <form id="form-branding" class="stack-form">
              <div class="grid-2">
                <div class="form-group"><label>Nome do Colégio</label><input type="text" id="brand-school" value="${escapeHtml(settings.schoolName || '')}" /></div>
                <div class="form-group"><label>Telefone</label><input type="text" id="brand-phone" value="${escapeHtml(settings.schoolPhone || '')}" /></div>
                <div class="form-group"><label>E-mail</label><input type="text" id="brand-email" value="${escapeHtml(settings.schoolEmail || '')}" /></div>
                <div class="form-group"><label>Site</label><input type="text" id="brand-site" value="${escapeHtml(settings.schoolWebsite || '')}" /></div>
              </div>
              <div class="form-group"><label>Endereço</label><input type="text" id="brand-address" value="${escapeHtml(settings.schoolAddress || '')}" /></div>
              <div class="branding-uploads-grid">
                <div class="upload-box">
                  <label>Cabeçalho Oficial (PNG/JPG)</label>
                  <input type="file" id="upload-header-img" accept="image/*" />
                  ${settings.headerImageDataUrl ? `<button type="button" class="btn btn-ghost btn-xs" data-clear-img="headerImageDataUrl">Restaurar padrão</button>` : `<span class="muted-small">Arte vetorial padrão ativa</span>`}
                </div>
                <div class="upload-box">
                  <label>Rodapé Oficial (PNG/JPG)</label>
                  <input type="file" id="upload-footer-img" accept="image/*" />
                  ${settings.footerImageDataUrl ? `<button type="button" class="btn btn-ghost btn-xs" data-clear-img="footerImageDataUrl">Restaurar padrão</button>` : `<span class="muted-small">Arte vetorial padrão ativa</span>`}
                </div>
                <div class="upload-box">
                  <label>Marca d'água (PNG)</label>
                  <input type="file" id="upload-watermark-img" accept="image/*" />
                  ${settings.watermarkImageDataUrl ? `<button type="button" class="btn btn-ghost btn-xs" data-clear-img="watermarkImageDataUrl">Restaurar padrão</button>` : `<span class="muted-small">Símbolo padrão ativo</span>`}
                </div>
              </div>
              <div class="form-actions-row">
                <button type="button" class="hub-btn-cancel" data-close-aux>Fechar</button>
                <button type="submit" class="hub-btn hub-btn-teal hub-btn-sm">Salvar Identidade Visual</button>
              </div>
            </form>
          </div>
        </div>
      `;
    }

    return '';
  }

  function bindAuxiliaryModals() {
    if (!activeModal) return;

    const closeModal = () => {
      activeModal = null;
      render();
    };
    container.querySelectorAll('[data-close-aux]').forEach((b) => b.addEventListener('click', closeModal));
    container.querySelector('#aux-modal-bg')?.addEventListener('click', (e) => {
      if (e.target.id === 'aux-modal-bg') closeModal();
    });

    if (activeModal === 'add-function') {
      container.querySelector('#form-aux-fn')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const unit = container.querySelector('#aux-fn-unit').value.trim() || defaultEntity;
        const [roleLabel, level] = container.querySelector('#aux-fn-preset').value.split('|');
        editDraft.functions.push({
          id: createLocalId('fn'),
          unit,
          roleLabel,
          level,
          active: true,
          authorized: true,
        });
        activeModal = null;
        if (editDraft.id) await saveEditDraft(true);
        else render();
      });
    }

    if (activeModal === 'add-assignment') {
      container.querySelectorAll('.chk-aux-grade').forEach((chk) => {
        chk.addEventListener('change', () => {
          auxAsgGrades = [...container.querySelectorAll('.chk-aux-grade:checked')].map(
            (c) => c.value
          );
          render();
        });
      });

      container.querySelectorAll('[data-quick-grades]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const group = btn.dataset.quickGrades;
          const picks =
            group === 'fund1'
              ? ['EFUND01', 'EFUND02', 'EFUND03', 'EFUND04', 'EFUND05']
              : group === 'fund2'
                ? ['EFUND06', 'EFUND07', 'EFUND08', 'EFUND09']
                : ['EMED01', 'EMED02', 'EMED03'];
          auxAsgGrades = picks;
          render();
        });
      });

      container.querySelector('#form-aux-asg')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const prefixes = [...container.querySelectorAll('.chk-aux-grade:checked')].map(
          (c) => c.value
        );
        if (prefixes.length === 0) {
          showToast('Marque pelo menos uma série.', 'error');
          return;
        }
        const turnos = [...container.querySelectorAll('.chk-aux-turno:checked')].map((c) => c.value);
        if (turnos.length === 0) {
          showToast('Marque pelo menos um turno (MA, MB, TA ou TB).', 'error');
          return;
        }
        const isRegente = editDraft.teacherType !== 'especialista';
        const subjs = isRegente
          ? ['Regente (Port, Geo, Hist, Ciên, Mat, Ens. Rel.)']
          : [...container.querySelectorAll('.chk-aux-subj:checked')].map((c) => c.value);

        if (!isRegente && subjs.length === 0) {
          showToast('Marque pelo menos uma disciplina do especialista.', 'error');
          return;
        }

        for (const prefix of prefixes) {
          for (const t of turnos) {
            const code = `${prefix}${t}`;
            for (const subj of subjs) {
              const exists = editDraft.assignments.some(
                (a) =>
                  Number(a.year) === Number(editAssignmentYear) &&
                  a.classCode === code &&
                  a.subject === subj
              );
              if (!exists) {
                editDraft.assignments.push({
                  id: createLocalId('asg'),
                  year: Number(editAssignmentYear),
                  unit: editDraft.entity || defaultEntity,
                  level: levelFromClassCode(code),
                  classCode: code,
                  subject: subj,
                  active: true,
                });
              }
            }
          }
        }

        activeModal = null;
        if (editDraft.id) await saveEditDraft(false);
        else render();
      });
    }

    if (activeModal === 'import') {
      container.querySelector('#btn-download-csv-template')?.addEventListener('click', () => {
        const csv = [
          'Nome;Login;Senha;Tipo;Disciplinas;Série;Email',
          `Prof. Regente 1º MA;prof.regente1ma;${settings.defaultPassword || 'Cag@2026'};regente;;EFUND01MA;regente1@escola.org`,
          'Prof. Especialista História;prof.hist9;;especialista;História;EFUND09MA/MB;historia@escola.org',
          'Prof. Especialista Arte;prof.arte;;especialista;Arte;EFUND01MA/TA/TB, EFUND09MA/MB;arte@escola.org',
          'Prof. Especialista Física;prof.fisica;;especialista;Física;EMED01MA/MB, EMED02MA;fisica@escola.org',
        ].join('\n');
        const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'modelo-planilha-professores-cag.csv';
        a.click();
        URL.revokeObjectURL(url);
      });

      container.querySelector('#input-csv-file')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        batchText = await file.text();
        batchPreview = parseSpreadsheetText(batchText);
        render();
      });

      container.querySelector('#textarea-batch-paste')?.addEventListener('input', (e) => {
        batchText = e.target.value;
      });

      container.querySelector('#chk-update-existing')?.addEventListener('change', (e) => {
        batchUpdateExisting = e.target.checked;
      });

      container.querySelector('#btn-preview-batch')?.addEventListener('click', () => {
        batchPreview = parseSpreadsheetText(batchText);
        if (batchPreview.length === 0) showToast('Nenhuma linha válida encontrada.', 'error');
        render();
      });

      container.querySelector('#btn-confirm-batch')?.addEventListener('click', async () => {
        if (batchPreview.length === 0) return;
        try {
          const res = await api.importUsers(batchPreview, batchUpdateExisting);
          const s = res.summary;
          showToast(
            `Importação concluída: ${s.created} criado(s), ${s.updated} atualizado(s), ${s.skipped} ignorado(s).`,
            'success'
          );
          batchText = '';
          batchPreview = [];
          users = res.users || users;
          activeModal = null;
          render();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }

    if (activeModal === 'default-pass') {
      container.querySelector('#form-default-password')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const val = container.querySelector('#input-new-default-pass').value.trim();
        const applyPending = container.querySelector('#chk-apply-pending').checked;
        try {
          const res = await api.updateDefaultPassword(val, applyPending);
          settings.defaultPassword = res.defaultPassword;
          onSettingsUpdated({ ...settings });
          showToast(`Senha padrão atualizada para "${res.defaultPassword}"!`, 'success');
          activeModal = null;
          render();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }

    if (activeModal === 'holidays') {
      container.querySelector('#holiday-year-input')?.addEventListener('change', (e) => {
        holidayYear = Number(e.target.value) || new Date().getFullYear();
        loadHolidaysData(false);
      });
      container.querySelector('#btn-refresh-brasilapi')?.addEventListener('click', () => {
        loadHolidaysData(true);
      });
      container.querySelector('#form-add-recess')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const date = container.querySelector('#recess-date').value;
        const name = container.querySelector('#recess-name').value.trim();
        if (!date || !name) return;
        const next = [...(holidayData?.schoolRecesses || []).filter((r) => r.date !== date), { date, name }];
        try {
          holidayData = await api.saveSchoolRecesses(holidayYear, next);
          setOnlineHolidaysForYear(holidayYear, holidayData.holidays, holidayData.source);
          showToast('Recesso anual salvo!', 'success');
          render();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
      container.querySelectorAll('[data-remove-recess]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const next = [...(holidayData?.schoolRecesses || [])];
          next.splice(Number(btn.dataset.removeRecess), 1);
          try {
            holidayData = await api.saveSchoolRecesses(holidayYear, next);
            setOnlineHolidaysForYear(holidayYear, holidayData.holidays, holidayData.source);
            render();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      });
    }

    if (activeModal === 'branding') {
      const imgDraft = {
        headerImageDataUrl: settings.headerImageDataUrl || '',
        footerImageDataUrl: settings.footerImageDataUrl || '',
        watermarkImageDataUrl: settings.watermarkImageDataUrl || '',
      };
      const bindImg = (sel, key) => {
        container.querySelector(sel)?.addEventListener('change', async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          imgDraft[key] = await readFileAsDataUrl(f);
          showToast('Imagem carregada. Clique em Salvar.', 'info');
        });
      };
      bindImg('#upload-header-img', 'headerImageDataUrl');
      bindImg('#upload-footer-img', 'footerImageDataUrl');
      bindImg('#upload-watermark-img', 'watermarkImageDataUrl');

      container.querySelectorAll('[data-clear-img]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            const res = await api.updateBranding({ [btn.dataset.clearImg]: '' });
            Object.assign(settings, res.settings);
            onSettingsUpdated({ ...settings });
            showToast('Padrão restaurado.', 'success');
            render();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      });

      container.querySelector('#form-branding')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const res = await api.updateBranding({
            schoolName: container.querySelector('#brand-school').value.trim(),
            schoolPhone: container.querySelector('#brand-phone').value.trim(),
            schoolEmail: container.querySelector('#brand-email').value.trim(),
            schoolWebsite: container.querySelector('#brand-site').value.trim(),
            schoolAddress: container.querySelector('#brand-address').value.trim(),
            ...imgDraft,
          });
          Object.assign(settings, res.settings);
          onSettingsUpdated({ ...settings });
          showToast('Identidade visual salva!', 'success');
          activeModal = null;
          render();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }
  }

  loadUsers();
  loadHealth();
}
