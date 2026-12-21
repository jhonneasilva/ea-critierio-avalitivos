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
import { renderAuxiliarView } from './views/auxiliar-view.js';

const ROLE_NAMES = {
  ti: 'Suporte TI',
  coordenacao: 'Coordenação',
  auxiliar: 'Auxiliar Administrativo',
  professor: 'Professor',
};

const state = {
  user: null,
  impersonatedBy: null,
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
  state.impersonatedBy = null;
  state.documents = [];
  state.editingDoc = null;
  renderApp();
}

function renderShell() {
  const u = state.user;
  const isManager = u.role === 'ti' || u.role === 'coordenacao';
  const firstName = (u.firstName || (u.name || '').split(' ')[0] || u.login || 'U').trim();
  const initial = firstName.charAt(0).toUpperCase();

  rootEl.innerHTML = `
    <div class="app-shell hub-theme">
      <header class="hub-topbar no-print">
        <div class="hub-topbar-left">
          <div class="hub-brand">
            <img
              src="/assets/logo-educacao-adventista.png"
              alt="Educação Adventista"
              class="hub-brand-logo-img"
            />
          </div>

          <nav class="hub-nav">
            ${
              isManager
                ? `
              <button type="button" class="hub-nav-item ${state.route === 'documents' || state.route === 'editor' ? 'active' : ''}" data-nav="documents">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19 4h-1V2h-2v2H8V2H6v2H5a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2V6a2 2 0 00-2-2zm0 16H5V10h14v10zm0-12H5V6h14v2z"/></svg>
                <span>Cronograma</span>
              </button>
              <button type="button" class="hub-nav-item ${state.route === 'admin' ? 'active' : ''}" data-nav="admin">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 12a5 5 0 100-10 5 5 0 000 10zm0 2c-4.42 0-8 2.24-8 5v1h16v-1c0-2.76-3.58-5-8-5z"/></svg>
                <span>Usuários</span>
              </button>
            `
                : u.role === 'auxiliar'
                  ? `
              <button type="button" class="hub-nav-item active" data-nav="auxiliar">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-5 14H7v-2h7v2zm3-4H7v-2h10v2zm0-4H7V7h10v2z"/></svg>
                <span>Painel & Documentos</span>
              </button>
            `
                  : `
              <button type="button" class="hub-nav-item active" data-nav="teacher">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19 4h-1V2h-2v2H8V2H6v2H5a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2V6a2 2 0 00-2-2zm0 16H5V10h14v10z"/></svg>
                <span>Cronograma</span>
              </button>
            `
            }
          </nav>
        </div>

        <div class="hub-topbar-right">
          <div class="hub-country-badge" title="Colégio Adventista de Guarujá — Brasil">
            <span>Brasil</span>
            <svg width="20" height="14" viewBox="0 0 28 20" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="border-radius:2px;">
              <rect width="28" height="20" fill="#009B3A"/>
              <polygon points="14,2.5 25,10 14,17.5 3,10" fill="#FFDF00"/>
              <circle cx="14" cy="10" r="4.2" fill="#002776"/>
              <path d="M10.4 9.5 Q14 8.2 17.6 10.6" stroke="#FFFFFF" stroke-width="0.9" fill="none"/>
            </svg>
          </div>

          <button type="button" class="hub-user-btn" id="btn-topbar-pass" title="Clique para alterar sua senha">
            <span class="hub-user-name">${escapeHtml(firstName)}</span>
            <span class="hub-user-avatar">${escapeHtml(initial)}</span>
          </button>

          <button type="button" class="hub-logout-btn" id="btn-topbar-logout">
            Sair seguro
          </button>
        </div>
      </header>

      ${
        state.impersonatedBy
          ? `
        <div class="impersonate-banner no-print">
          <span>
            <strong>Modo Suporte TI:</strong> visualizando como <strong>${escapeHtml(u.name)}</strong>
            (<code>${escapeHtml(u.login)}@eaportal.org</code>)
          </span>
          <button type="button" class="btn btn-primary btn-xs" id="btn-stop-impersonate">
            ← Voltar para Suporte TI (${escapeHtml(state.impersonatedBy.name)})
          </button>
        </div>
      `
          : ''
      }

      <main class="app-main" id="view-outlet"></main>

      <footer class="hub-app-footer no-print">
        <span>2026 © Colégio Adventista de Guarujá — Critérios Avaliativos. Todos os direitos reservados.</span>
        <span>Versão 2.0</span>
      </footer>

      <button type="button" class="hub-scroll-top no-print" id="btn-scroll-top" title="Voltar ao topo" aria-label="Voltar ao topo">
        ↑
      </button>
    </div>
  `;

  rootEl.querySelector('#btn-topbar-logout').addEventListener('click', handleLogout);
  rootEl.querySelector('#btn-topbar-pass').addEventListener('click', openChangeOwnPasswordModal);
  rootEl.querySelector('#btn-stop-impersonate')?.addEventListener('click', async () => {
    try {
      await api.stopImpersonate();
      await bootstrap();
      showToast('Retornado ao perfil Suporte TI.', 'info');
    } catch (err) {
      showToast(err.message || 'Erro ao retornar para o TI.', 'error');
    }
  });
  rootEl.querySelector('#btn-scroll-top').addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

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

  if (u.role === 'auxiliar') {
    renderAuxiliarView(outlet, {
      user: u,
      documents: state.documents,
      settings: state.settings,
      onRefresh: async () => {
        await loadDocuments();
        renderApp();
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
          state.route =
            user.role === 'professor'
              ? 'teacher'
              : user.role === 'auxiliar'
                ? 'auxiliar'
                : user.role === 'ti'
                  ? 'admin'
                  : 'documents';
          await loadDocuments();
        }
        renderApp();
      },
      showToast,
    });
    return;
  }

  if (state.user.mustChangePassword && !state.impersonatedBy) {
    renderForcePasswordChangeView(rootEl, state.user, {
      onPasswordChanged: async (user, settings) => {
        state.user = user;
        state.settings = settings || state.settings;
        state.route =
          user.role === 'professor'
            ? 'teacher'
            : user.role === 'auxiliar'
              ? 'auxiliar'
              : 'documents';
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
    state.impersonatedBy = me.impersonatedBy || null;
    state.settings = me.settings || {};
    if (!state.user.mustChangePassword || state.impersonatedBy) {
      state.route =
        state.user.role === 'professor'
          ? 'teacher'
          : state.user.role === 'auxiliar'
            ? 'auxiliar'
            : state.user.role === 'ti'
              ? 'admin'
              : 'documents';
      await loadDocuments();
    }
  } catch {
    state.user = null;
    state.impersonatedBy = null;
  }
  renderApp();
}

window.addEventListener('cag-session-changed', async () => {
  await bootstrap();
  if (state.user) {
    showToast(`Acessando agora como ${state.user.name}.`, 'info');
  }
});

bootstrap();
