import { api } from '../api.js';
import { escapeHtml } from '../document-renderer.js';

export function renderLoginView(container, { onLoginSuccess, showToast }) {
  container.innerHTML = `
    <div class="auth-page">
      <div class="auth-card">
        <div class="auth-brand-banner">
          <div class="auth-brand-top">
            <span class="auth-badge-ea">Educação Adventista</span>
            <span class="auth-badge-school">Colégio Adventista de Guarujá</span>
          </div>
          <h1>Critérios Avaliativos e Cronograma das Atividades</h1>
          <p>Portal institucional para Coordenação Pedagógica, Suporte TI e Professores</p>
        </div>

        <form id="login-form" class="auth-form" autocomplete="on">
          <div class="form-group">
            <label for="login-input">Login Institucional</label>
            <input
              id="login-input"
              name="login"
              type="text"
              placeholder="ex: nome.sobrenome ou ti.guaruja"
              required
              autofocus
            />
          </div>

          <div class="form-group">
            <label for="password-input">Senha</label>
            <input
              id="password-input"
              name="password"
              type="password"
              placeholder="Digite sua senha"
              required
            />
          </div>

          <div id="login-error" class="form-error" hidden></div>

          <button type="submit" class="btn btn-primary btn-block" id="login-submit">
            Entrar no Sistema
          </button>
        </form>

        <div class="auth-demo-box">
          <div class="auth-demo-title">Acessos iniciais para teste (clique para preencher):</div>
          <div class="auth-demo-grid">
            <button type="button" class="demo-chip" data-login="ti.guaruja" data-pass="TI@2026">
              <strong>Suporte TI</strong>
              <span>ti.guaruja / TI@2026</span>
            </button>
            <button type="button" class="demo-chip" data-login="coordenacao.guaruja" data-pass="Coord@2026">
              <strong>Coordenação</strong>
              <span>coordenacao.guaruja / Coord@2026</span>
            </button>
            <button type="button" class="demo-chip" data-login="prof.teste" data-pass="Cag@2026">
              <strong>Prof. Regente (1º–5º)</strong>
              <span>prof.teste / Cag@2026</span>
            </button>
            <button type="button" class="demo-chip" data-login="prof.historia" data-pass="Cag@2026">
              <strong>Prof. Especialista</strong>
              <span>prof.historia / Cag@2026</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  `;

  const form = container.querySelector('#login-form');
  const loginInput = container.querySelector('#login-input');
  const passInput = container.querySelector('#password-input');
  const errorBox = container.querySelector('#login-error');
  const submitBtn = container.querySelector('#login-submit');

  container.querySelectorAll('.demo-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      loginInput.value = btn.dataset.login;
      passInput.value = btn.dataset.pass;
      errorBox.hidden = true;
      loginInput.focus();
    });
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorBox.hidden = true;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Autenticando...';

    try {
      await api.login(loginInput.value.trim(), passInput.value);
      const me = await api.me();
      showToast(`Bem-vindo(a), ${me.user.name}!`, 'success');
      onLoginSuccess(me.user, me.settings);
    } catch (err) {
      errorBox.textContent = err.message || 'Falha ao autenticar.';
      errorBox.hidden = false;
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Entrar no Sistema';
    }
  });
}

export function renderForcePasswordChangeView(
  container,
  user,
  { onPasswordChanged, onLogout, showToast }
) {
  container.innerHTML = `
    <div class="auth-page">
      <div class="auth-card auth-card-wide">
        <div class="auth-brand-banner auth-banner-warning">
          <div class="auth-brand-top">
            <span class="auth-badge-ea">Primeiro Acesso / Segurança</span>
            <span class="auth-badge-school">${escapeHtml(user.login)}</span>
          </div>
          <h1>Defina sua Nova Senha Pessoal</h1>
          <p>
            Olá, <strong>${escapeHtml(user.name)}</strong>! Por segurança, você está utilizando a senha padrão
            do sistema. Crie uma nova senha pessoal para liberar seu acesso.
          </p>
        </div>

        <form id="force-pass-form" class="auth-form">
          <div class="form-group">
            <label for="new-pass">Nova Senha (mínimo 6 caracteres)</label>
            <input
              id="new-pass"
              type="password"
              minlength="6"
              placeholder="Digite sua nova senha"
              required
              autofocus
            />
          </div>

          <div class="form-group">
            <label for="confirm-pass">Confirmar Nova Senha</label>
            <input
              id="confirm-pass"
              type="password"
              minlength="6"
              placeholder="Repita sua nova senha"
              required
            />
          </div>

          <div id="force-pass-error" class="form-error" hidden></div>

          <div class="form-actions-row">
            <button type="button" class="btn btn-ghost" id="btn-logout-force">Sair</button>
            <button type="submit" class="btn btn-primary" id="btn-save-pass">
              Salvar Nova Senha e Acessar
            </button>
          </div>
        </form>
      </div>
    </div>
  `;

  const form = container.querySelector('#force-pass-form');
  const newPassInput = container.querySelector('#new-pass');
  const confirmPassInput = container.querySelector('#confirm-pass');
  const errorBox = container.querySelector('#force-pass-error');
  const saveBtn = container.querySelector('#btn-save-pass');

  container.querySelector('#btn-logout-force').addEventListener('click', onLogout);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorBox.hidden = true;

    const p1 = newPassInput.value;
    const p2 = confirmPassInput.value;

    if (p1.length < 6) {
      errorBox.textContent = 'A nova senha precisa ter pelo menos 6 caracteres.';
      errorBox.hidden = false;
      return;
    }
    if (p1 !== p2) {
      errorBox.textContent = 'As senhas informadas não conferem.';
      errorBox.hidden = false;
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = 'Salvando...';

    try {
      const res = await api.changePassword('', p1);
      const me = await api.me();
      showToast('Senha alterada com sucesso! Acesso liberado.', 'success');
      onPasswordChanged(res.user, me.settings);
    } catch (err) {
      errorBox.textContent = err.message || 'Erro ao alterar senha.';
      errorBox.hidden = false;
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Salvar Nova Senha e Acessar';
    }
  });
}
