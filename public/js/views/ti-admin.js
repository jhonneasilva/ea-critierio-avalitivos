import { api } from '../api.js';
import { escapeHtml } from '../document-renderer.js';
import { formatIsoToBr } from '../calendar-engine.js';
import { setOnlineHolidaysForYear } from '../holidays.js';
import {
  REGENTE_ALL_SUBJECTS,
  SPECIALIST_ONLY_FUND1,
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
  professor: 'Professor',
};

const TEACHER_TYPE_LABELS = {
  regente: 'Regente (1º ao 5º)',
  especialista: 'Especialista',
};

/**
 * Faz o parse flexível de conteúdo colado do Google Planilhas (TSV) ou CSV (, ou ;).
 * Aceita colunas: Nome, Login, Senha, Tipo (regente/especialista), Disciplinas, Turmas.
 */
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
      else if (['login', 'usuario', 'user', 'email', 'e-mail'].includes(h)) colIdx.login = idx;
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
    const password = colIdx.password >= 0 ? cols[colIdx.password] || '' : '';
    const teacherType = colIdx.teacherType >= 0 ? cols[colIdx.teacherType] || '' : '';
    const subjects = colIdx.subjects >= 0 ? cols[colIdx.subjects] || '' : '';
    const classes = colIdx.classes >= 0 ? cols[colIdx.classes] || '' : '';
    if (!login && !name) continue;
    rows.push({
      name: name || login,
      login: login.trim(),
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
  let activeTab = 'users'; // 'users' | 'import' | 'default-pass' | 'holidays' | 'branding'
  let users = [];
  let loadingUsers = true;
  let batchText = '';
  let batchPreview = [];
  let batchUpdateExisting = true;
  let searchFilter = '';

  // Estado da aba de Feriados Online & Recessos
  let holidayYear = new Date().getFullYear();
  let holidayData = null;
  let loadingHolidays = false;

  // Modal de edição de usuário (TI)
  let editingUser = null;
  let storageMode = '';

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
    } catch (err) {
      showToast(err.message || 'Erro ao carregar usuários.', 'error');
    } finally {
      loadingUsers = false;
      render();
    }
  }

  async function loadHolidaysTab(forceRefresh = false) {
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

  function render() {
    const filteredUsers = users.filter((u) => {
      if (!searchFilter.trim()) return true;
      const q = searchFilter.toLowerCase();
      return (
        u.name.toLowerCase().includes(q) ||
        u.login.toLowerCase().includes(q) ||
        (ROLE_LABELS[u.role] || '').toLowerCase().includes(q) ||
        (u.subjects || []).join(' ').toLowerCase().includes(q) ||
        (u.classes || []).join(' ').toLowerCase().includes(q)
      );
    });

    container.innerHTML = `
      <div class="page-container">
        <div class="page-header-row">
          <div>
            <h1 class="page-title">
              ${isTI ? 'Administração do Sistema — Suporte TI' : 'Gestão de Senha Padrão, Feriados & Professores'}
            </h1>
            <p class="page-subtitle">
              ${
                isTI
                  ? 'Cadastre professores (Regentes 1º–5º ou Especialistas 6º–EM / Arte, Ed. Física e Inglês), importe planilhas, gerencie feriados e identidade visual.'
                  : 'Altere a senha padrão do sistema, gerencie feriados/recessos anuais e redefina senhas de professores.'
              }
            </p>
          </div>
          ${
            isTI
              ? `
            <div class="header-actions-group">
              ${
                storageMode === 'postgres'
                  ? `<span class="badge badge-success">Banco: PostgreSQL (Nuvem)</span>`
                  : storageMode === 'local-json'
                    ? `<span class="badge badge-warning">Banco: Local (db.json)</span>`
                    : ''
              }
              <button type="button" class="btn btn-outline btn-sm" id="btn-download-backup">
                Baixar Backup (.json)
              </button>
            </div>
          `
              : ''
          }
        </div>

        <div class="tabs-bar">
          <button type="button" class="tab-btn ${activeTab === 'users' ? 'active' : ''}" data-tab="users">
            Usuários & Professores (${users.length})
          </button>
          ${
            isTI
              ? `
            <button type="button" class="tab-btn ${activeTab === 'import' ? 'active' : ''}" data-tab="import">
              Importar Planilha Google / CSV
            </button>
          `
              : ''
          }
          <button type="button" class="tab-btn ${activeTab === 'default-pass' ? 'active' : ''}" data-tab="default-pass">
            Senha Padrão do Sistema
          </button>
          <button type="button" class="tab-btn ${activeTab === 'holidays' ? 'active' : ''}" data-tab="holidays">
            Feriados Online & Recessos
          </button>
          <button type="button" class="tab-btn ${activeTab === 'branding' ? 'active' : ''}" data-tab="branding">
            Cabeçalho, Rodapé e Marca d'água
          </button>
        </div>

        <div class="tab-panel">
          ${activeTab === 'users' ? renderUsersTab(filteredUsers) : ''}
          ${activeTab === 'import' && isTI ? renderImportTab() : ''}
          ${activeTab === 'default-pass' ? renderDefaultPassTab() : ''}
          ${activeTab === 'holidays' ? renderHolidaysTab() : ''}
          ${activeTab === 'branding' ? renderBrandingTab() : ''}
        </div>

        ${editingUser ? renderEditUserModal(editingUser) : ''}
      </div>
    `;

    container.querySelector('#btn-download-backup')?.addEventListener('click', async () => {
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
        showToast(err.message || 'Erro ao gerar backup.', 'error');
      }
    });

    container.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab;
        if (activeTab === 'holidays' && !holidayData) {
          loadHolidaysTab(false);
        } else {
          render();
        }
      });
    });

    if (activeTab === 'users') bindUsersTab();
    if (activeTab === 'import' && isTI) bindImportTab();
    if (activeTab === 'default-pass') bindDefaultPassTab();
    if (activeTab === 'holidays') bindHolidaysTab();
    if (activeTab === 'branding') bindBrandingTab();
    if (editingUser) bindEditUserModal();
  }

  function renderUsersTab(filteredUsers) {
    return `
      <div class="admin-grid">
        ${
          isTI
            ? `
          <div class="card">
            <h3>Cadastrar Novo Usuário</h3>
            <p class="help-text">
              Para professores, defina se é <strong>Regente (1º ao 5º Ano)</strong> ou <strong>Especialista</strong>
              (6º ao 3º EM, além de <strong>Arte, Educação Física e Língua Inglesa</strong> no 1º ao 5º).
            </p>
            <form id="form-create-user" class="stack-form">
              <div class="form-group">
                <label>Nome Completo</label>
                <input type="text" id="new-user-name" placeholder="Ex: Maria Aparecida Silva" required />
              </div>
              <div class="grid-2">
                <div class="form-group">
                  <label>Login (padrão da escola)</label>
                  <input type="text" id="new-user-login" placeholder="ex: maria.silva" required />
                </div>
                <div class="form-group">
                  <label>Perfil de Acesso</label>
                  <select id="new-user-role">
                    <option value="professor">Professor</option>
                    <option value="coordenacao">Coordenação</option>
                    <option value="ti">Suporte TI (Admin)</option>
                  </select>
                </div>
              </div>

              <div id="professor-extra-fields">
                <div class="form-group">
                  <label>Tipo de Professor</label>
                  <select id="new-user-teacher-type">
                    <option value="regente">Regente (1º ao 5º Ano — matérias da série)</option>
                    <option value="especialista">Especialista (6º ao 3º EM / Arte, Ed. Física e Inglês)</option>
                  </select>
                </div>

                <div class="form-group">
                  <label id="lbl-new-subjects">Disciplinas (clique para marcar/desmarcar ou digite)</label>
                  <div class="subject-picker-grid" id="new-subjects-picker">
                    ${ALL_SUBJECT_SUGGESTIONS.map((s) => {
                      const isRegDef = REGENTE_ALL_SUBJECTS.includes(s);
                      const isSpecOnly = SPECIALIST_ONLY_FUND1.includes(s);
                      return `
                        <label class="subject-check-pill ${isSpecOnly ? 'pill-specialist' : ''}">
                          <input type="checkbox" class="chk-new-subj" value="${escapeHtml(s)}" ${isRegDef ? 'checked' : ''} />
                          <span>${escapeHtml(s)}</span>
                        </label>
                      `;
                    }).join('')}
                  </div>
                  <input
                    type="text"
                    id="new-user-subjects-custom"
                    placeholder="Outra disciplina (opcional, separada por vírgula)"
                    style="margin-top:6px;"
                  />
                </div>

                <div class="form-group">
                  <label>Séries / Turmas no padrão oficial (EFUND01MA..EMED03TB)</label>
                  <div class="class-builder-row">
                    <select id="new-grade-select" class="input-control">
                      ${GRADE_CATALOG.map(
                        (g) => `<option value="${g.prefix}">${escapeHtml(g.label)} (${g.prefix})</option>`
                      ).join('')}
                    </select>
                    <div class="turno-btn-group">
                      ${TURNO_CODES.map(
                        (t) => `<button type="button" class="btn btn-outline btn-xs" data-add-new-turno="${t}">+${t}</button>`
                      ).join('')}
                      <button type="button" class="btn btn-secondary btn-xs" id="btn-add-new-all-turnos">+Todos</button>
                    </div>
                  </div>
                  <input
                    type="text"
                    id="new-user-classes"
                    placeholder="Ex: EFUND01MA, EFUND01TA ou EFUND09MA/MB ou EMED01MA"
                    style="margin-top:6px;"
                  />
                  <small class="help-text" style="margin-top:3px;margin-bottom:0;">
                    Define exatamente quais esqueletos este professor poderá visualizar e editar.
                  </small>
                </div>
              </div>

              <div class="form-group">
                <label>Senha Inicial (vazio = senha padrão: ${escapeHtml(settings.defaultPassword || '')})</label>
                <input type="text" id="new-user-pass" placeholder="Deixe vazio para usar a senha padrão" />
              </div>

              <button type="submit" class="btn btn-primary">Cadastrar Usuário</button>
            </form>
          </div>
        `
            : ''
        }

        <div class="card ${isTI ? '' : 'card-full'}">
          <div class="card-header-flex">
            <h3>Lista de Usuários Cadastrados</h3>
            <input
              type="search"
              id="users-search"
              class="input-control input-sm"
              placeholder="Buscar nome, login, matéria ou turma..."
              value="${escapeHtml(searchFilter)}"
            />
          </div>

          ${
            loadingUsers
              ? `<p class="muted-small">Carregando usuários...</p>`
              : `
            <div class="table-scroll">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Nome / Atuação</th>
                    <th>Login</th>
                    <th>Perfil</th>
                    <th>Status Senha</th>
                    <th>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  ${filteredUsers
                    .map(
                      (u) => `
                    <tr data-user-id="${escapeHtml(u.id)}">
                      <td>
                        <strong>${escapeHtml(u.name)}</strong>
                        ${
                          u.role === 'professor'
                            ? `<div class="muted-small">
                                 <span class="badge-mini ${u.teacherType === 'especialista' ? 'mini-esp' : 'mini-reg'}">
                                   ${TEACHER_TYPE_LABELS[u.teacherType] || 'Regente'}
                                 </span>
                                 ${u.subjects?.length ? ` • ${escapeHtml(u.subjects.join(', '))}` : ''}
                                 ${u.classes?.length ? ` • Turmas: ${escapeHtml(u.classes.join(', '))}` : ''}
                               </div>`
                            : ''
                        }
                      </td>
                      <td><code>${escapeHtml(u.login)}</code></td>
                      <td><span class="badge badge-role-${u.role}">${ROLE_LABELS[u.role] || u.role}</span></td>
                      <td>
                        ${
                          u.mustChangePassword
                            ? `<span class="badge badge-warning">Troca pendente</span>`
                            : `<span class="badge badge-success">Personalizada</span>`
                        }
                      </td>
                      <td>
                        <div class="table-actions">
                          ${
                            isTI
                              ? `<button type="button" class="btn btn-secondary btn-xs" data-action="edit-user">Editar</button>`
                              : ''
                          }
                          ${
                            isTI || u.role !== 'ti'
                              ? `<button type="button" class="btn btn-outline btn-xs" data-action="reset-pass" title="Voltar para a senha padrão do sistema">Resetar Senha</button>`
                              : ''
                          }
                          ${
                            isTI && u.id !== currentUser.id
                              ? `<button type="button" class="btn btn-danger-ghost btn-xs" data-action="delete-user">Excluir</button>`
                              : ''
                          }
                        </div>
                      </td>
                    </tr>
                  `
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          `
          }
        </div>
      </div>
    `;
  }

  function renderEditUserModal(u) {
    const selectedSet = new Set(u.subjects || []);
    const extraCustom = (u.subjects || []).filter((s) => !ALL_SUBJECT_SUGGESTIONS.includes(s));

    return `
      <div class="modal-backdrop" id="edit-user-backdrop">
        <div class="modal-card modal-card-wide">
          <div class="modal-header">
            <h3>Editar Usuário — ${escapeHtml(u.login)}</h3>
            <button type="button" class="btn-icon-remove" id="btn-close-edit-user">&times;</button>
          </div>
          <form id="form-edit-user" class="stack-form">
            <div class="grid-2">
              <div class="form-group">
                <label>Nome Completo</label>
                <input type="text" id="edit-user-name" value="${escapeHtml(u.name)}" required />
              </div>
              <div class="form-group">
                <label>Login</label>
                <input type="text" id="edit-user-login" value="${escapeHtml(u.login)}" required />
              </div>
            </div>
            <div class="grid-2">
              <div class="form-group">
                <label>Perfil</label>
                <select id="edit-user-role">
                  <option value="professor" ${u.role === 'professor' ? 'selected' : ''}>Professor</option>
                  <option value="coordenacao" ${u.role === 'coordenacao' ? 'selected' : ''}>Coordenação</option>
                  <option value="ti" ${u.role === 'ti' ? 'selected' : ''}>Suporte TI (Admin)</option>
                </select>
              </div>
              <div class="form-group" id="edit-teacher-type-wrap" ${u.role !== 'professor' ? 'style="display:none;"' : ''}>
                <label>Tipo de Professor</label>
                <select id="edit-user-teacher-type">
                  <option value="regente" ${u.teacherType !== 'especialista' ? 'selected' : ''}>Regente (1º ao 5º Ano)</option>
                  <option value="especialista" ${u.teacherType === 'especialista' ? 'selected' : ''}>Especialista (6º ao EM / Arte, Ed. Física e Inglês)</option>
                </select>
              </div>
            </div>

            <div id="edit-prof-fields" ${u.role !== 'professor' ? 'style="display:none;"' : ''}>
              <div class="form-group">
                <label>Disciplinas Permitidas</label>
                <div class="subject-picker-grid">
                  ${ALL_SUBJECT_SUGGESTIONS.map(
                    (s) => `
                    <label class="subject-check-pill ${SPECIALIST_ONLY_FUND1.includes(s) ? 'pill-specialist' : ''}">
                      <input type="checkbox" class="chk-edit-subj" value="${escapeHtml(s)}" ${selectedSet.has(s) ? 'checked' : ''} />
                      <span>${escapeHtml(s)}</span>
                    </label>
                  `
                  ).join('')}
                </div>
                <input
                  type="text"
                  id="edit-user-subjects-custom"
                  value="${escapeHtml(extraCustom.join(', '))}"
                  placeholder="Outras disciplinas (separadas por vírgula)"
                  style="margin-top:6px;"
                />
              </div>
              <div class="form-group">
                <label>Séries / Turmas (Padrão: EFUND01MA..EFUND09TB, EMED01MA..EMED03TB)</label>
                <div class="class-builder-row">
                  <select id="edit-grade-select" class="input-control">
                    ${GRADE_CATALOG.map(
                      (g) => `<option value="${g.prefix}">${escapeHtml(g.label)} (${g.prefix})</option>`
                    ).join('')}
                  </select>
                  <div class="turno-btn-group">
                    ${TURNO_CODES.map(
                      (t) => `<button type="button" class="btn btn-outline btn-xs" data-add-edit-turno="${t}">+${t}</button>`
                    ).join('')}
                    <button type="button" class="btn btn-secondary btn-xs" id="btn-add-edit-all-turnos">+Todos</button>
                  </div>
                </div>
                <input
                  type="text"
                  id="edit-user-classes"
                  value="${escapeHtml((u.classes || []).join(', '))}"
                  placeholder="Ex: EFUND01MA, EFUND09MA/MB, EMED01MA"
                  style="margin-top:6px;"
                />
              </div>
            </div>

            <div class="form-actions-row">
              <button type="button" class="btn btn-ghost" id="btn-cancel-edit-user">Cancelar</button>
              <button type="submit" class="btn btn-primary">Salvar Alterações</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  function bindEditUserModal() {
    const close = () => {
      editingUser = null;
      render();
    };
    container.querySelector('#btn-close-edit-user').addEventListener('click', close);
    container.querySelector('#btn-cancel-edit-user').addEventListener('click', close);
    container.querySelector('#edit-user-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'edit-user-backdrop') close();
    });

    const roleSel = container.querySelector('#edit-user-role');
    const typeWrap = container.querySelector('#edit-teacher-type-wrap');
    const profFields = container.querySelector('#edit-prof-fields');
    const typeSel = container.querySelector('#edit-user-teacher-type');

    roleSel.addEventListener('change', () => {
      const isProf = roleSel.value === 'professor';
      typeWrap.style.display = isProf ? '' : 'none';
      profFields.style.display = isProf ? '' : 'none';
    });

    typeSel.addEventListener('change', () => {
      if (typeSel.value === 'regente') {
        container.querySelectorAll('.chk-edit-subj').forEach((chk) => {
          chk.checked = REGENTE_ALL_SUBJECTS.includes(chk.value);
        });
      }
    });

    function appendClassCodesToInput(inputEl, newCodes) {
      const current = expandClassCodes(inputEl.value);
      const merged = [...new Set([...current, ...newCodes])];
      inputEl.value = merged.join(', ');
    }

    container.querySelectorAll('[data-add-edit-turno]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const prefix = container.querySelector('#edit-grade-select').value;
        const inp = container.querySelector('#edit-user-classes');
        appendClassCodesToInput(inp, [`${prefix}${btn.dataset.addEditTurno}`]);
      });
    });

    container.querySelector('#btn-add-edit-all-turnos')?.addEventListener('click', () => {
      const prefix = container.querySelector('#edit-grade-select').value;
      const inp = container.querySelector('#edit-user-classes');
      appendClassCodesToInput(
        inp,
        TURNO_CODES.map((t) => `${prefix}${t}`)
      );
    });

    container.querySelector('#form-edit-user').addEventListener('submit', async (e) => {
      e.preventDefault();
      const checkedSubjs = [...container.querySelectorAll('.chk-edit-subj:checked')].map(
        (c) => c.value
      );
      const customSubjs = container
        .querySelector('#edit-user-subjects-custom')
        .value.split(/[,;|]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const allSubjs = [...new Set([...checkedSubjs, ...customSubjs])];

      try {
        await api.updateUser(editingUser.id, {
          name: container.querySelector('#edit-user-name').value.trim(),
          login: container.querySelector('#edit-user-login').value.trim(),
          role: roleSel.value,
          teacherType: roleSel.value === 'professor' ? typeSel.value : null,
          subjects: roleSel.value === 'professor' ? allSubjs : [],
          classes: roleSel.value === 'professor' ? container.querySelector('#edit-user-classes').value : [],
        });
        showToast('Usuário atualizado com sucesso!', 'success');
        editingUser = null;
        await loadUsers();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  function bindUsersTab() {
    container.querySelector('#users-search')?.addEventListener('input', (e) => {
      searchFilter = e.target.value;
      render();
      const inp = container.querySelector('#users-search');
      inp.focus();
      inp.setSelectionRange(inp.value.length, inp.value.length);
    });

    const roleSel = container.querySelector('#new-user-role');
    const profExtra = container.querySelector('#professor-extra-fields');
    const teacherTypeSel = container.querySelector('#new-user-teacher-type');

    roleSel?.addEventListener('change', () => {
      profExtra.style.display = roleSel.value === 'professor' ? '' : 'none';
    });

    teacherTypeSel?.addEventListener('change', () => {
      const isRegente = teacherTypeSel.value === 'regente';
      container.querySelectorAll('.chk-new-subj').forEach((chk) => {
        chk.checked = isRegente ? REGENTE_ALL_SUBJECTS.includes(chk.value) : false;
      });
    });

    function appendNewClassCodes(codes) {
      const inp = container.querySelector('#new-user-classes');
      if (!inp) return;
      const current = expandClassCodes(inp.value);
      inp.value = [...new Set([...current, ...codes])].join(', ');
    }

    container.querySelectorAll('[data-add-new-turno]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const prefix = container.querySelector('#new-grade-select').value;
        appendNewClassCodes([`${prefix}${btn.dataset.addNewTurno}`]);
      });
    });

    container.querySelector('#btn-add-new-all-turnos')?.addEventListener('click', () => {
      const prefix = container.querySelector('#new-grade-select').value;
      appendNewClassCodes(TURNO_CODES.map((t) => `${prefix}${t}`));
    });

    container.querySelector('#form-create-user')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const role = roleSel.value;
      const teacherType = role === 'professor' ? teacherTypeSel.value : null;
      const checkedSubjs = [...container.querySelectorAll('.chk-new-subj:checked')].map(
        (c) => c.value
      );
      const customSubjs = (container.querySelector('#new-user-subjects-custom')?.value || '')
        .split(/[,;|]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const allSubjs = [...new Set([...checkedSubjs, ...customSubjs])];

      if (role === 'professor' && teacherType === 'especialista' && allSubjs.length === 0) {
        showToast('Para professor Especialista, marque pelo menos uma disciplina.', 'error');
        return;
      }

      try {
        await api.createUser({
          name: container.querySelector('#new-user-name').value.trim(),
          login: container.querySelector('#new-user-login').value.trim(),
          role,
          teacherType,
          password: container.querySelector('#new-user-pass').value.trim(),
          subjects: role === 'professor' ? allSubjs : [],
          classes: role === 'professor' ? container.querySelector('#new-user-classes').value : '',
        });
        showToast('Usuário cadastrado com sucesso!', 'success');
        await loadUsers();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    container.querySelectorAll('[data-action="edit-user"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.closest('tr').dataset.userId;
        editingUser = users.find((x) => x.id === id) || null;
        render();
      });
    });

    container.querySelectorAll('[data-action="reset-pass"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.closest('tr').dataset.userId;
        const u = users.find((x) => x.id === id);
        const ok = window.confirm(
          `Redefinir a senha de "${u.name}" (${u.login}) para a Senha Padrão (${settings.defaultPassword})?\nNo próximo acesso, será solicitada a troca de senha.`
        );
        if (!ok) return;
        try {
          await api.resetUserPassword(id);
          showToast(`Senha de ${u.login} redefinida para a senha padrão.`, 'success');
          await loadUsers();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    container.querySelectorAll('[data-action="delete-user"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.closest('tr').dataset.userId;
        const u = users.find((x) => x.id === id);
        const ok = window.confirm(`Excluir permanentemente o usuário "${u.name}" (${u.login})?`);
        if (!ok) return;
        try {
          await api.deleteUser(id);
          showToast('Usuário excluído.', 'success');
          await loadUsers();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  }

  function renderImportTab() {
    return `
      <div class="card">
        <div class="card-header-flex">
          <div>
            <h3>Importação em Lote de Professores (Google Planilhas / CSV)</h3>
            <p class="help-text">
              Copie direto do Google Planilhas (<code>Ctrl+C</code> / <code>Ctrl+V</code>) ou envie um arquivo <code>.csv</code>.
              Colunas padrão: <strong>Nome, Login, Senha, Tipo (regente ou especialista), Disciplinas, Série/Turmas</strong>.
              Se a senha ficar vazia, aplica automaticamente a senha padrão <code>${escapeHtml(settings.defaultPassword || '')}</code>.
            </p>
          </div>
          <button type="button" class="btn btn-outline btn-sm" id="btn-download-csv-template">
            Baixar Modelo CSV Padrão
          </button>
        </div>

        <div class="nomenclature-guide-box">
          <strong>Padrão Oficial de Nomenclatura das Turmas (define qual esqueleto cada professor pode editar):</strong>
          <div class="nomenclature-examples">
            <span><strong>Fund. I (1º–5º):</strong> <code>EFUND01MA</code>, <code>EFUND01TA</code>, <code>EFUND01MA/TA/TB</code> ... <code>EFUND05MB</code></span>
            <span><strong>Fund. II (6º–9º):</strong> <code>EFUND06MA</code>, <code>EFUND06MB</code> ... <code>EFUND09MA/MB</code></span>
            <span><strong>Ensino Médio (1ª–3ª):</strong> <code>EMED01MA</code>, <code>EMED01MA/MB</code>, <code>EMED02MA</code>, <code>EMED03MA</code></span>
            <span><strong>Turnos:</strong> <code>MA</code>, <code>MB</code>, <code>TA</code>, <code>TB</code> (use <code>/</code> ou vírgula para várias turmas)</span>
          </div>
        </div>

        <div class="import-drop-row">
          <div class="form-group">
            <label>Opção A — Enviar arquivo .CSV (Google Planilhas → Arquivo → Fazer download → CSV)</label>
            <input type="file" id="input-csv-file" accept=".csv,.txt,.tsv" />
          </div>
        </div>

        <div class="form-group">
          <label>Opção B — Colar diretamente da Planilha Google</label>
          <textarea
            id="textarea-batch-paste"
            rows="7"
            placeholder="Nome&#9;Login&#9;Senha&#9;Tipo&#9;Disciplinas&#9;Série&#10;Ana Paula Souza&#9;ana.souza&#9;&#9;regente&#9;&#9;EFUND01MA&#10;Carlos Eduardo&#9;carlos.eduardo&#9;&#9;especialista&#9;História&#9;EFUND09MA/MB&#10;Juliana Lima&#9;juliana.lima&#9;&#9;especialista&#9;Arte&#9;EFUND01MA/TA/TB, EFUND06MB&#10;Marcos Silva&#9;marcos.silva&#9;&#9;especialista&#9;Física&#9;EMED01MA/MB, EMED02MA"
          >${escapeHtml(batchText)}</textarea>
        </div>

        <div class="inline-helper-row" style="justify-content:space-between;">
          <label class="checkbox-inline">
            <input type="checkbox" id="chk-update-existing" ${batchUpdateExisting ? 'checked' : ''} />
            Atualizar dados/senha se o login já existir
          </label>
          <div class="header-actions-group">
            <button type="button" class="btn btn-secondary btn-sm" id="btn-preview-batch">
              Analisar Dados (${batchPreview.length} linha(s))
            </button>
            <button
              type="button"
              class="btn btn-primary btn-sm"
              id="btn-confirm-batch"
              ${batchPreview.length === 0 ? 'disabled' : ''}
            >
              Confirmar Importação em Lote
            </button>
          </div>
        </div>

        ${
          batchPreview.length > 0
            ? `
          <div class="table-scroll" style="margin-top:16px;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Nome</th>
                  <th>Login</th>
                  <th>Tipo</th>
                  <th>Senha Inicial</th>
                  <th>Disciplinas</th>
                  <th>Turmas</th>
                </tr>
              </thead>
              <tbody>
                ${batchPreview
                  .slice(0, 100)
                  .map(
                    (row, i) => `
                  <tr>
                    <td>${i + 1}</td>
                    <td>${escapeHtml(row.name)}</td>
                    <td><code>${escapeHtml(row.login)}</code></td>
                    <td>${escapeHtml(row.teacherType || 'auto')}</td>
                    <td>${
                      row.password
                        ? `<code>${escapeHtml(row.password)}</code>`
                        : `<span class="muted-small">Padrão (${escapeHtml(settings.defaultPassword || '')})</span>`
                    }</td>
                    <td>${escapeHtml(row.subjects || 'Padrão Regente')}</td>
                    <td><code>${escapeHtml(expandClassCodes(row.classes).join(', ') || '—')}</code></td>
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
    `;
  }

  function bindImportTab() {
    container.querySelector('#btn-download-csv-template').addEventListener('click', () => {
      const csv = [
        'Nome;Login;Senha;Tipo;Disciplinas;Série',
        `Prof. Regente 1º MA;prof.regente1ma;${settings.defaultPassword || 'Cag@2026'};regente;;EFUND01MA`,
        'Prof. Regente 1º TA/TB;prof.regente1ta;;regente;;EFUND01TA/TB',
        'Prof. Especialista História 9º;prof.hist9;;especialista;História;EFUND09MA/MB',
        'Prof. Especialista Arte;prof.arte;;especialista;Arte;EFUND01MA/TA/TB, EFUND06MB, EFUND09MA/MB',
        'Prof. Especialista Física EM;prof.fisica;;especialista;Física;EMED01MA/MB, EMED02MA, EMED03MA',
      ].join('\n');
      const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'modelo-planilha-professores-cag.csv';
      a.click();
      URL.revokeObjectURL(url);
    });

    container.querySelector('#input-csv-file').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      batchText = await file.text();
      batchPreview = parseSpreadsheetText(batchText);
      render();
      showToast(`${batchPreview.length} linha(s) lida(s) do arquivo.`, 'info');
    });

    container.querySelector('#textarea-batch-paste').addEventListener('input', (e) => {
      batchText = e.target.value;
    });

    container.querySelector('#chk-update-existing').addEventListener('change', (e) => {
      batchUpdateExisting = e.target.checked;
    });

    container.querySelector('#btn-preview-batch').addEventListener('click', () => {
      batchPreview = parseSpreadsheetText(batchText);
      if (batchPreview.length === 0) {
        showToast('Nenhuma linha válida encontrada. Verifique o formato.', 'error');
      }
      render();
    });

    container.querySelector('#btn-confirm-batch').addEventListener('click', async () => {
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
        activeTab = 'users';
        render();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  function renderDefaultPassTab() {
    const pendingCount = users.filter((u) => u.role === 'professor' && u.mustChangePassword).length;
    return `
      <div class="card card-narrow">
        <h3>Senha Padrão do Sistema</h3>
        <p class="help-text">
          Tanto a <strong>Coordenação</strong> quanto o <strong>Suporte TI</strong> podem alterar a senha padrão utilizada
          para novos professores cadastrados ou quando uma senha é resetada.
        </p>

        <div class="highlight-info-box">
          <span>Senha padrão atual:</span>
          <strong class="mono-big">${escapeHtml(settings.defaultPassword || '—')}</strong>
        </div>

        <form id="form-default-password" class="stack-form">
          <div class="form-group">
            <label>Nova Senha Padrão (mínimo 4 caracteres)</label>
            <input
              type="text"
              id="input-new-default-pass"
              minlength="4"
              value="${escapeHtml(settings.defaultPassword || '')}"
              required
            />
          </div>

          <label class="checkbox-inline">
            <input type="checkbox" id="chk-apply-pending" checked />
            Atualizar também os ${pendingCount} professor(es) que ainda não fizeram o 1º acesso
          </label>

          <button type="submit" class="btn btn-primary">Salvar Nova Senha Padrão</button>
        </form>
      </div>
    `;
  }

  function bindDefaultPassTab() {
    container.querySelector('#form-default-password').addEventListener('submit', async (e) => {
      e.preventDefault();
      const val = container.querySelector('#input-new-default-pass').value.trim();
      const applyPending = container.querySelector('#chk-apply-pending').checked;
      try {
        const res = await api.updateDefaultPassword(val, applyPending);
        settings.defaultPassword = res.defaultPassword;
        onSettingsUpdated({ ...settings });
        showToast(
          `Senha padrão atualizada para "${res.defaultPassword}"! (${res.updatedPendingProfessors} pendente(s) atualizado(s))`,
          'success'
        );
        render();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  function renderHolidaysTab() {
    const holidays = holidayData?.holidays || [];
    const recesses = holidayData?.schoolRecesses || [];
    const src = holidayData?.source || '—';

    return `
      <div class="admin-grid">
        <div class="card">
          <h3>Recessos Escolares do Ano (${holidayYear})</h3>
          <p class="help-text">
            Cadastre emendas ou recessos oficiais do colégio (ex.: 13/10) uma única vez aqui — todos os
            esqueletos de ${holidayYear} puxarão automaticamente!
          </p>
          <form id="form-add-recess" class="stack-form">
            <div class="form-group">
              <label>Data do Recesso / Emenda</label>
              <input type="date" id="recess-date" required />
            </div>
            <div class="form-group">
              <label>Descrição</label>
              <input type="text" id="recess-name" placeholder="Ex: Emenda Dia das Crianças / Recesso" required />
            </div>
            <button type="submit" class="btn btn-primary btn-sm">+ Adicionar Recesso Anual</button>
          </form>

          <div style="margin-top:16px;">
            <strong class="muted-small">Recessos cadastrados em ${holidayYear}:</strong>
            ${
              recesses.length === 0
                ? `<p class="muted-small">Nenhum recesso escolar cadastrado para ${holidayYear}.</p>`
                : `<ul class="recess-list">
                    ${recesses
                      .map(
                        (r, i) => `
                      <li>
                        <span><strong>${formatIsoToBr(r.date)}</strong> — ${escapeHtml(r.name)}</span>
                        <button type="button" class="btn-icon-remove" data-remove-recess="${i}">&times;</button>
                      </li>
                    `
                      )
                      .join('')}
                  </ul>`
            }
          </div>
        </div>

        <div class="card">
          <div class="card-header-flex">
            <div>
              <h3>Feriados Automáticos — BrasilAPI + SP + Guarujá</h3>
              <p class="help-text">
                Fonte atual: <strong>${escapeHtml(src)}</strong> • Nacionais via BrasilAPI + 09/07 (SP) + 15/01 (Guarujá).
              </p>
            </div>
            <div class="header-actions-group">
              <input type="number" id="holiday-year-input" class="input-control" style="width:92px;" value="${holidayYear}" min="2024" max="2035" />
              <button type="button" class="btn btn-primary btn-sm" id="btn-refresh-brasilapi" ${loadingHolidays ? 'disabled' : ''}>
                ${loadingHolidays ? 'Sincronizando...' : 'Sincronizar Online'}
              </button>
            </div>
          </div>

          <div class="table-scroll">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Feriado / Recesso</th>
                  <th>Abrangência</th>
                </tr>
              </thead>
              <tbody>
                ${holidays
                  .map(
                    (h) => `
                  <tr>
                    <td><strong>${formatIsoToBr(h.date)}</strong></td>
                    <td>${escapeHtml(h.name)}</td>
                    <td><span class="badge badge-draft">${escapeHtml(h.scope)}</span></td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  function bindHolidaysTab() {
    container.querySelector('#holiday-year-input')?.addEventListener('change', (e) => {
      holidayYear = Number(e.target.value) || new Date().getFullYear();
      loadHolidaysTab(false);
    });

    container.querySelector('#btn-refresh-brasilapi')?.addEventListener('click', () => {
      loadHolidaysTab(true);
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
        const idx = Number(btn.dataset.removeRecess);
        const next = [...(holidayData?.schoolRecesses || [])];
        next.splice(idx, 1);
        try {
          holidayData = await api.saveSchoolRecesses(holidayYear, next);
          setOnlineHolidaysForYear(holidayYear, holidayData.holidays, holidayData.source);
          showToast('Recesso removido.', 'info');
          render();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  }

  function renderBrandingTab() {
    return `
      <div class="card">
        <h3>Identidade Visual — Cabeçalho, Rodapé e Marca d'água</h3>
        <p class="help-text">
          O sistema já reproduz fielmente o cabeçalho, rodapé e marca d'água do Colégio Adventista de Guarujá.
          Caso deseje usar os arquivos PNG/JPG oficiais enviados pela área de comunicação, faça o upload abaixo (opcional).
        </p>

        <form id="form-branding" class="stack-form">
          <div class="grid-2">
            <div class="form-group">
              <label>Nome do Colégio (Rodapé)</label>
              <input type="text" id="brand-school" value="${escapeHtml(settings.schoolName || '')}" />
            </div>
            <div class="form-group">
              <label>Telefone</label>
              <input type="text" id="brand-phone" value="${escapeHtml(settings.schoolPhone || '')}" />
            </div>
            <div class="form-group">
              <label>E-mail</label>
              <input type="text" id="brand-email" value="${escapeHtml(settings.schoolEmail || '')}" />
            </div>
            <div class="form-group">
              <label>Site</label>
              <input type="text" id="brand-site" value="${escapeHtml(settings.schoolWebsite || '')}" />
            </div>
          </div>

          <div class="form-group">
            <label>Endereço Completo</label>
            <input type="text" id="brand-address" value="${escapeHtml(settings.schoolAddress || '')}" />
          </div>

          <div class="grid-2">
            <div class="form-group">
              <label>Associação (Cabeçalho)</label>
              <input type="text" id="brand-assoc" value="${escapeHtml(settings.associationName || '')}" />
            </div>
            <div class="form-group">
              <label>Campanha / Hashtag</label>
              <input type="text" id="brand-hashtag" value="${escapeHtml(settings.campaignHashtag || '')}" />
            </div>
          </div>

          <div class="branding-uploads-grid">
            <div class="upload-box">
              <label>Imagem Oficial do Cabeçalho (PNG/JPG)</label>
              <input type="file" id="upload-header-img" accept="image/*" />
              ${
                settings.headerImageDataUrl
                  ? `<img src="${settings.headerImageDataUrl}" class="upload-thumb" alt="Cabeçalho" />
                     <button type="button" class="btn btn-ghost btn-xs" data-clear-img="headerImageDataUrl">Usar padrão vetorial</button>`
                  : `<span class="muted-small">Usando arte vetorial padrão fiel ao PDF</span>`
              }
            </div>
            <div class="upload-box">
              <label>Imagem Oficial do Rodapé (PNG/JPG)</label>
              <input type="file" id="upload-footer-img" accept="image/*" />
              ${
                settings.footerImageDataUrl
                  ? `<img src="${settings.footerImageDataUrl}" class="upload-thumb" alt="Rodapé" />
                     <button type="button" class="btn btn-ghost btn-xs" data-clear-img="footerImageDataUrl">Usar padrão vetorial</button>`
                  : `<span class="muted-small">Usando arte vetorial padrão fiel ao PDF</span>`
              }
            </div>
            <div class="upload-box">
              <label>Imagem Oficial da Marca d'água (PNG transparente)</label>
              <input type="file" id="upload-watermark-img" accept="image/*" />
              ${
                settings.watermarkImageDataUrl
                  ? `<img src="${settings.watermarkImageDataUrl}" class="upload-thumb" alt="Marca d'água" />
                     <button type="button" class="btn btn-ghost btn-xs" data-clear-img="watermarkImageDataUrl">Usar padrão vetorial</button>`
                  : `<span class="muted-small">Usando símbolo padrão fiel ao PDF</span>`
              }
            </div>
          </div>

          <div>
            <button type="submit" class="btn btn-primary">Salvar Identidade Visual</button>
          </div>
        </form>
      </div>
    `;
  }

  function bindBrandingTab() {
    const imgDraft = {
      headerImageDataUrl: settings.headerImageDataUrl || '',
      footerImageDataUrl: settings.footerImageDataUrl || '',
      watermarkImageDataUrl: settings.watermarkImageDataUrl || '',
    };

    const bindImgInput = (selector, key) => {
      container.querySelector(selector)?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        imgDraft[key] = await readFileAsDataUrl(file);
        showToast('Imagem carregada. Clique em "Salvar Identidade Visual".', 'info');
      });
    };

    bindImgInput('#upload-header-img', 'headerImageDataUrl');
    bindImgInput('#upload-footer-img', 'footerImageDataUrl');
    bindImgInput('#upload-watermark-img', 'watermarkImageDataUrl');

    container.querySelectorAll('[data-clear-img]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const key = btn.dataset.clearImg;
        try {
          const res = await api.updateBranding({ [key]: '' });
          Object.assign(settings, res.settings);
          onSettingsUpdated({ ...settings });
          showToast('Padrão institucional restaurado.', 'success');
          render();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });

    container.querySelector('#form-branding').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await api.updateBranding({
          schoolName: container.querySelector('#brand-school').value.trim(),
          schoolPhone: container.querySelector('#brand-phone').value.trim(),
          schoolEmail: container.querySelector('#brand-email').value.trim(),
          schoolWebsite: container.querySelector('#brand-site').value.trim(),
          schoolAddress: container.querySelector('#brand-address').value.trim(),
          associationName: container.querySelector('#brand-assoc').value.trim(),
          campaignHashtag: container.querySelector('#brand-hashtag').value.trim(),
          ...imgDraft,
        });
        Object.assign(settings, res.settings);
        onSettingsUpdated({ ...settings });
        showToast('Identidade visual atualizada!', 'success');
        render();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  }

  loadUsers();
  loadHealth();
}
