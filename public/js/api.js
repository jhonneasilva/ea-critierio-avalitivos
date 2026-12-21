/**
 * Cliente HTTP simples para a API do sistema.
 */
async function request(path, options = {}) {
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  let data = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }

  if (!res.ok) {
    const err = new Error(data.error || `Erro HTTP ${res.status}`);
    err.status = res.status;
    err.code = data.code;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  health: () => request('/api/health'),
  getBackup: () => request('/api/admin/backup'),
  login: (login, password) =>
    request('/api/auth/login', { method: 'POST', body: { login, password } }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  me: () => request('/api/auth/me'),
  impersonateUser: (id) =>
    request(`/api/auth/impersonate/${encodeURIComponent(id)}`, { method: 'POST' }),
  stopImpersonate: () =>
    request('/api/auth/stop-impersonate', { method: 'POST' }),
  changePassword: (currentPassword, newPassword) =>
    request('/api/auth/change-password', {
      method: 'POST',
      body: { currentPassword, newPassword },
    }),

  getHolidays: (year, refresh = false) =>
    request(`/api/holidays/${encodeURIComponent(year)}${refresh ? '?refresh=1' : ''}`),
  saveSchoolRecesses: (year, recesses) =>
    request(`/api/holidays/${encodeURIComponent(year)}/recesses`, {
      method: 'PUT',
      body: { recesses },
    }),

  getSettings: () => request('/api/settings'),
  updateDefaultPassword: (defaultPassword, applyToPendingProfessors) =>
    request('/api/settings/default-password', {
      method: 'PUT',
      body: { defaultPassword, applyToPendingProfessors },
    }),
  updateBranding: (payload) =>
    request('/api/settings/branding', { method: 'PUT', body: payload }),

  listFiscalTeachers: () => request('/api/fiscal/teachers'),
  listUsers: () => request('/api/users'),
  createUser: (payload) => request('/api/users', { method: 'POST', body: payload }),
  updateUser: (id, payload) =>
    request(`/api/users/${encodeURIComponent(id)}`, { method: 'PUT', body: payload }),
  deleteUser: (id) =>
    request(`/api/users/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  resetUserPassword: (id, payload = {}) =>
    request(`/api/users/${encodeURIComponent(id)}/reset-password`, {
      method: 'POST',
      body: payload,
    }),
  forcePasswordChange: (id) =>
    request(`/api/users/${encodeURIComponent(id)}/force-password-change`, {
      method: 'POST',
    }),
  bulkUserAction: (ids, action) =>
    request('/api/users/bulk-action', {
      method: 'POST',
      body: { ids, action },
    }),
  importUsers: (rows, updateExisting) =>
    request('/api/users/import', {
      method: 'POST',
      body: { rows, updateExisting },
    }),

  listDocuments: () => request('/api/documents'),
  getDocument: (id) => request(`/api/documents/${encodeURIComponent(id)}`),
  createDocument: (payload) =>
    request('/api/documents', { method: 'POST', body: payload }),
  updateDocument: (id, payload) =>
    request(`/api/documents/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: payload,
    }),
  saveDocumentAv1: (id, payload) =>
    request(`/api/documents/${encodeURIComponent(id)}/av1`, {
      method: 'PUT',
      body: payload,
    }),
  saveSubjectPage: (id, payload) =>
    request(`/api/documents/${encodeURIComponent(id)}/subject-page`, {
      method: 'PUT',
      body: payload,
    }),
  duplicateDocument: (id, payload) =>
    request(`/api/documents/${encodeURIComponent(id)}/duplicate`, {
      method: 'POST',
      body: payload,
    }),
  deleteDocument: (id) =>
    request(`/api/documents/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
