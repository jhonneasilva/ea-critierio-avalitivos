import { api } from './api.js';
import { escapeHtml } from './document-renderer.js';
import { renderLoginView, renderForcePasswordChangeView } from './views/login.js';
import { renderDocumentsListView } from './views/documents-list.js';
import {
  renderSkeletonEditorView,
  createBlankDocument,
} from './views/skeleton-editor.js';
import { renderAdminView } from './views/ti-admin.js';
import { renderTeacherView } from './views/teacher-view.js';

const ROLE_NAMES = {
  ti: 'Suporte TI',
  coordenacao: 'Coordenação',
  professor: 'Professor',
};

const state = {
  user: null,
  settings: {},
  documents: [],
  route: 'documents', // 'documents' | 'editor' | 'admin' | 'teacher'
  editingDoc: null,
  autoPrint: false,
};

const rootEl = document.getElementById('app-root');
const toastContainer = document.getElementById('toast-container');
const modalContainer = document.getElementById('modal-container');

function showToast(message, type = 'info') {
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  toastContainer.appendChild(el);
  setTimeout(() => {
    el.classList.add('toast-hide');
    setTimeout(() => el.remove(), 250);
  }, 3600);
}

function openChangeOwnPasswordModal() {
  modalContainer.innerHTML = `
    <div class="modal-backdrop" id="pass-modal-backdrop">
      <div class="modal-card">
        <div class="modal-header">
          <h3>Alterar Minha Senha</h3>
          <button type="button" class="btn-icon-remove" id="btn-close-pass-modal">&times;</button>
        </div>
        <form id="own-pass-form" class="stack-form">
          <div class="form-group">
            <label>Senha Atual</label>
            <input type="password" id="own-current-pass" required />
          </div>
          <div class="form-group">
            <label>Nova Senha (mínimo 6 caracteres)</label>
            <input type="password" id="own-new-pass" minlength="6" required />
          </div>
          <div class="form-group">
            <label>Confirmar Nova Senha</label>
            <input type="password" id="own-confirm-pass" minlength="6" required />
          </div>
          <div id="own-pass-error" class="form-error" hidden></div>
          <div class="form-actions-row">
            <button type="button" class="btn btn-ghost" id="btn-cancel-pass-modal">Cancelar</button>
            <button type="submit" class="btn btn-primary">Salvar Senha</button>
          </div>
        </form>
      </div>
    </div>
  `;

  const close = () => {
    modalContainer.innerHTML = '';
  };

  modalContainer.querySelector('#btn-close-pass-modal').addEventListener('click', close);
  modalContainer.querySelector('#btn-cancel-pass-modal').addEventListener('click', close);
  modalContainer.querySelector('#pass-modal-backdrop').addEventListener('click', (e) => {
    if (e.target.id === 'pass-modal-backdrop') close();
  });

  modalContainer.querySelector('#own-pass-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const cur = modalContainer.querySelector('#own-current-pass').value;
    const n1 = modalContainer.querySelector('#own-new-pass').value;
    const n2 = modalContainer.querySelector('#own-confirm-pass').value;
    const errBox = modalContainer.querySelector('#own-pass-error');
    errBox.hidden = true;

    if (n1 !== n2) {
      errBox.textContent = 'A confirmação da nova senha não confere.';
      errBox.hidden = false;
      return;
    }
    try {
      await api.changePassword(cur, n1);
      showToast('Sua senha foi alterada com sucesso!', 'success');
      close();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
    }
  });
}

async function loadDocuments() {
  const res = await api.listDocuments();
  state.documents = res.documents || [];
}

async function handleLogout() {
  try {
    await api.logout();
  } catch {
    // ignore
  }
  state.user = null;
  state.documents = [];
  state.editingDoc = null;
  renderApp();
}

function renderShell() {
  const u = state.user;
  const isManager = u.role === 'ti' || u.role === 'coordenacao';

  rootEl.innerHTML = `
    <div class="app-shell">
      <header class="app-topbar no-print">
        <div class="topbar-brand">
          <div class="topbar-logo-dot">EA</div>
          <div class="topbar-title-group">
            <strong>Critérios Avaliativos e Cronograma das Atividades</strong>
            <span>Colégio Adventista de Guarujá</span>
          </div>
        </div>

        <nav class="topbar-nav">
          ${
            isManager
              ? `
            <button type="button" class="nav-link ${state.route === 'documents' || state.route === 'editor' ? 'active' : ''}" data-nav="documents">
              Documentos (Completo)
            </button>
            <button type="button" class="nav-link ${state.route === 'admin' ? 'active' : ''}" data-nav="admin">
              ${u.role === 'ti' ? 'Suporte TI & Professores' : 'Senha Padrão & Professores'}
            </button>
          `
              : `
            <button type="button" class="nav-link active" data-nav="teacher">
              Meus Cronogramas
            </button>
          `
          }
        </nav>

        <div class="topbar-user">
          <div class="user-pill">
            <span class="badge badge-role-${u.role}">${ROLE_NAMES[u.role] || u.role}</span>
            <span class="user-pill-name">${escapeHtml(u.name)}</span>
          </div>
          <button type="button" class="btn btn-ghost-light btn-xs" id="btn-topbar-pass">
            Minha Senha
          </button>
          <button type="button" class="btn btn-ghost-light btn-xs" id="btn-topbar-logout">
            Sair
          </button>
        </div>
      </header>

      <main class="app-main" id="view-outlet"></main>
    </div>
  `;

  rootEl.querySelector('#btn-topbar-logout').addEventListener('click', handleLogout);
  rootEl.querySelector('#btn-topbar-pass').addEventListener('click', openChangeOwnPasswordModal);

  rootEl.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const target = btn.dataset.nav;
      state.route = target;
      state.editingDoc = null;
      state.autoPrint = false;
      if (target === 'documents' || target === 'teacher') {
        await loadDocuments();
      }
      renderApp();
    });
  });

  const outlet = rootEl.querySelector('#view-outlet');

  if (u.role === 'professor') {
    renderTeacherView(outlet, {
      user: u,
      documents: state.documents,
      settings: state.settings,
      onOpenChangePass: openChangeOwnPasswordModal,
      onDocumentUpdated: (updatedDoc) => {
        const idx = state.documents.findIndex((d) => d.id === updatedDoc.id);
        if (idx !== -1) state.documents[idx] = updatedDoc;
      },
      showToast,
    });
    return;
  }

  if (state.route === 'editor') {
    renderSkeletonEditorView(outlet, {
      document: state.editingDoc,
      settings: state.settings,
      autoPrint: state.autoPrint,
      onBack: async () => {
        state.route = 'documents';
        state.editingDoc = null;
        state.autoPrint = false;
        await loadDocuments();
        renderApp();
      },
      onSaved: async (savedDoc) => {
        state.editingDoc = savedDoc;
        await loadDocuments();
      },
      showToast,
    });
    return;
  }

  if (state.route === 'admin') {
    renderAdminView(outlet, {
      currentUser: u,
      settings: state.settings,
      onSettingsUpdated: (nextSettings) => {
        state.settings = nextSettings;
      },
      showToast,
    });
    return;
  }

  renderDocumentsListView(outlet, {
    documents: state.documents,
    onCreateNew: () => {
      state.editingDoc = createBlankDocument();
      state.autoPrint = false;
      state.route = 'editor';
      renderApp();
    },
    onEdit: (doc) => {
      state.editingDoc = doc;
      state.autoPrint = false;
      state.route = 'editor';
      renderApp();
    },
    onPreviewPrint: (doc) => {
      state.editingDoc = doc;
      state.autoPrint = true;
      state.route = 'editor';
      renderApp();
    },
    onRefresh: async () => {
      await loadDocuments();
      renderApp();
    },
    showToast,
  });
}

function renderApp() {
  if (!state.user) {
    renderLoginView(rootEl, {
      onLoginSuccess: async (user, settings) => {
        state.user = user;
        state.settings = settings || {};
        if (!user.mustChangePassword) {
          state.route = user.role === 'professor' ? 'teacher' : 'documents';
          await loadDocuments();
        }
        renderApp();
      },
      showToast,
    });
    return;
  }

  if (state.user.mustChangePassword) {
    renderForcePasswordChangeView(rootEl, state.user, {
      onPasswordChanged: async (user, settings) => {
        state.user = user;
        state.settings = settings || state.settings;
        state.route = user.role === 'professor' ? 'teacher' : 'documents';
        await loadDocuments();
        renderApp();
      },
      onLogout: handleLogout,
      showToast,
    });
    return;
  }

  renderShell();
}

async function bootstrap() {
  try {
    const me = await api.me();
    state.user = me.user;
    state.settings = me.settings || {};
    if (!state.user.mustChangePassword) {
      state.route = state.user.role === 'professor' ? 'teacher' : 'documents';
      await loadDocuments();
    }
  } catch {
    state.user = null;
  }
  renderApp();
}

bootstrap();
