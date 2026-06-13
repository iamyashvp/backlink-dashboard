const API = {
  async get(path) {
    const res = await fetch(path);
    if (!res.ok) throw new Error((await res.json()).error);
    return res.json();
  },
  async post(path, body) {
    const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error((await res.json()).error);
    return res.json();
  },
  async put(path, body) {
    const res = await fetch(path, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error((await res.json()).error);
    return res.json();
  },
  async del(path) {
    const res = await fetch(path, { method: 'DELETE' });
    if (!res.ok) throw new Error((await res.json()).error);
    return res.json();
  }
};

function toast(msg, type = 'success') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast ${type}`;
  setTimeout(() => el.classList.add('hidden'), 3000);
}

function $(id) { return document.getElementById(id); }

function closeModal() { $('modal').classList.add('hidden'); }

function showModal(title, bodyHTML) {
  $('modalTitle').textContent = title;
  $('modalBody').innerHTML = bodyHTML;
  $('modal').classList.remove('hidden');
}

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
    btn.classList.add('active');
    $(`tab-${btn.dataset.tab}`).classList.add('active');
    if (btn.dataset.tab === 'dashboard') loadDashboard();
    if (btn.dataset.tab === 'links') loadLinks();
    if (btn.dataset.tab === 'sites') loadSites();
    if (btn.dataset.tab === 'submissions') loadSubmissions();
  });
});

async function loadDashboard() {
  try {
    const data = await API.get('/api/dashboard');
    const grid = $('statsGrid');
    grid.innerHTML = `
      <div class="stat-card">
        <div class="stat-label">Total Links</div>
        <div class="stat-value">${data.totalLinks}</div>
        <div class="stat-sub">${data.scannedLinks} from sitemaps</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Backlink Sites</div>
        <div class="stat-value">${data.totalSites}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">All Submissions</div>
        <div class="stat-value">${data.totalSubmissions}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Today: Pending</div>
        <div class="stat-value" style="color:var(--warning)">${data.todayStats.pending}</div>
        <div class="stat-sub">${data.todayStats.submitted} submitted · ${data.todayStats.failed} failed</div>
      </div>
    `;

    const chart = $('chartBars');
    if (data.dailyStats?.length) {
      const maxVal = Math.max(...data.dailyStats.map(d => d.total), 1);
      chart.innerHTML = data.dailyStats.map(d => {
        const h = (d.total / maxVal) * 100;
        const dateStr = new Date(d.date + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
        return `
          <div class="chart-bar-group">
            <div style="font-size:11px;color:var(--text2)">${d.total}</div>
            <div style="width:100%;height:100px;display:flex;align-items:flex-end;gap:2px;border-radius:4px;background:var(--surface2);padding:2px">
              <div class="chart-bar submitted" style="height:${(d.submitted / maxVal) * 100}%;flex:1" title="Submitted: ${d.submitted}"></div>
              <div class="chart-bar pending" style="height:${(d.pending / maxVal) * 100}%;flex:1" title="Pending: ${d.pending}"></div>
              <div class="chart-bar failed" style="height:${(d.failed / maxVal) * 100}%;flex:1" title="Failed: ${d.failed}"></div>
            </div>
            <div class="chart-label">${dateStr}</div>
          </div>
        `;
      }).join('');
    } else {
      chart.innerHTML = '<div class="empty-state"><p>No submission data yet</p></div>';
    }
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function loadLinks() {
  try {
    const filter = $('linkFilter').value;
    const params = filter ? `?category=${filter}` : '';
    const data = await API.get(`/api/links${params}`);
    const body = $('linksBody');
    if (!data.length) {
      body.innerHTML = '<tr><td colspan="7"><div class="empty-state"><p>No links yet. Add your first link!</p></div></td></tr>';
      return;
    }
    body.innerHTML = data.map(l => `
      <tr>
        <td class="cell-url"><a href="${l.url}" target="_blank" rel="noopener">${l.url}</a></td>
        <td><strong>${esc(l.title)}</strong></td>
        <td><span class="badge badge-${l.category}">${l.category}</span></td>
        <td><span class="badge badge-${l.source || 'manual'}">${l.source || 'manual'}</span></td>
        <td>${esc(l.notes || '')}</td>
        <td>${fmtDate(l.created_at)}</td>
        <td class="actions-cell">
          <button class="btn btn-sm btn-secondary" onclick="editLink('${l.id}')">Edit</button>
          <button class="btn btn-sm btn-danger" onclick="deleteLink('${l.id}')">Del</button>
        </td>
      </tr>
    `).join('');
  } catch (err) {
    toast(err.message, 'error');
  }
}

function showLinkModal(link) {
  const isEdit = !!link;
  const title = isEdit ? 'Edit Link' : 'Add Link';
  const body = `
    <form id="linkForm" onsubmit="saveLink(event${isEdit ? `, '${link.id}'` : ''})">
      <div class="form-group">
        <label>URL *</label>
        <input type="url" name="url" required value="${isEdit ? escAttr(link.url) : ''}" placeholder="https://example.com/page">
      </div>
      <div class="form-group">
        <label>Title *</label>
        <input type="text" name="title" required value="${isEdit ? escAttr(link.title) : ''}" placeholder="Page title">
      </div>
      <div class="form-group">
        <label>Category *</label>
        <select name="category" required>
          <option value="link" ${isEdit && link.category === 'link' ? 'selected' : ''}>Link</option>
          <option value="image" ${isEdit && link.category === 'image' ? 'selected' : ''}>Image</option>
          <option value="video" ${isEdit && link.category === 'video' ? 'selected' : ''}>Video</option>
        </select>
      </div>
      <div class="form-group">
        <label>Notes</label>
        <textarea name="notes">${isEdit ? esc(link.notes || '') : ''}</textarea>
      </div>
      <div class="form-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">${isEdit ? 'Update' : 'Add'} Link</button>
      </div>
    </form>
  `;
  showModal(title, body);
}

async function saveLink(e, id) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const data = Object.fromEntries(fd);
  try {
    if (id) {
      await API.put(`/api/links/${id}`, data);
      toast('Link updated');
    } else {
      await API.post('/api/links', data);
      toast('Link added');
    }
    closeModal();
    loadLinks();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function editLink(id) {
  try {
    const data = await API.get('/api/links');
    const link = data.find(l => l.id === id);
    if (link) showLinkModal(link);
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function deleteLink(id) {
  if (!confirm('Delete this link?')) return;
  try {
    await API.del(`/api/links/${id}`);
    toast('Link deleted');
    loadLinks();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function loadSites() {
  try {
    const data = await API.get('/api/sites');
    const body = $('sitesBody');
    if (!data.length) {
      body.innerHTML = '<tr><td colspan="6"><div class="empty-state"><p>No backlink sites yet. Add your first site!</p></div></td></tr>';
      return;
    }
    body.innerHTML = data.map(s => `
      <tr>
        <td><strong>${esc(s.name)}</strong></td>
        <td class="cell-url"><a href="${s.url}" target="_blank" rel="noopener">${s.url}</a></td>
        <td class="cell-url">${esc(s.submit_url)}</td>
        <td>${esc(s.category || '')}</td>
        <td>${esc(s.notes || '')}</td>
        <td class="actions-cell">
          <button class="btn btn-sm btn-secondary" onclick="editSite('${s.id}')">Edit</button>
          <button class="btn btn-sm btn-danger" onclick="deleteSite('${s.id}')">Del</button>
        </td>
      </tr>
    `).join('');
  } catch (err) {
    toast(err.message, 'error');
  }
}

function showSiteModal(site) {
  const isEdit = !!site;
  const body = `
    <form id="siteForm" onsubmit="saveSite(event${isEdit ? `, '${site.id}'` : ''})">
      <div class="form-group">
        <label>Site Name *</label>
        <input type="text" name="name" required value="${isEdit ? escAttr(site.name) : ''}" placeholder="Marketing Internet Directory">
      </div>
      <div class="form-group">
        <label>Site URL *</label>
        <input type="url" name="url" required value="${isEdit ? escAttr(site.url) : ''}" placeholder="https://marketinginternetdirectory.com">
      </div>
      <div class="form-group">
        <label>Submission URL *</label>
        <input type="url" name="submit_url" required value="${isEdit ? escAttr(site.submit_url) : ''}" placeholder="https://marketinginternetdirectory.com/submit">
      </div>
      <div class="form-group">
        <label>Category</label>
        <input type="text" name="category" value="${isEdit ? escAttr(site.category || '') : ''}" placeholder="e.g. SEO, Directory">
      </div>
      <div class="form-group">
        <label>Notes</label>
        <textarea name="notes">${isEdit ? esc(site.notes || '') : ''}</textarea>
      </div>
      <div class="form-actions">
        <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn btn-primary">${isEdit ? 'Update' : 'Add'} Site</button>
      </div>
    </form>
  `;
  showModal(isEdit ? 'Edit Site' : 'Add Site', body);
}

async function saveSite(e, id) {
  e.preventDefault();
  const fd = new FormData(e.target);
  const data = Object.fromEntries(fd);
  try {
    if (id) {
      await API.put(`/api/sites/${id}`, data);
      toast('Site updated');
    } else {
      await API.post('/api/sites', data);
      toast('Site added');
    }
    closeModal();
    loadSites();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function editSite(id) {
  try {
    const data = await API.get('/api/sites');
    const site = data.find(s => s.id === id);
    if (site) showSiteModal(site);
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function deleteSite(id) {
  if (!confirm('Delete this site?')) return;
  try {
    await API.del(`/api/sites/${id}`);
    toast('Site deleted');
    loadSites();
  } catch (err) {
    toast(err.message, 'error');
  }
}

let subPage = 0;
const SUB_PAGE_SIZE = 100;

async function loadSubmissions() {
  try {
    const date = $('subDateFilter').value;
    const status = $('subStatusFilter').value;
    const params = new URLSearchParams({ limit: SUB_PAGE_SIZE, offset: subPage * SUB_PAGE_SIZE });
    if (date) params.set('date', date);
    if (status) params.set('status', status);

    const res = await API.get(`/api/submissions?${params}`);
    const body = $('submissionsBody');

    if (!res.data?.length) {
      body.innerHTML = '<tr><td colspan="7"><div class="empty-state"><p>No submissions found</p></div></td></tr>';
      $('subPagination').innerHTML = '';
      return;
    }

    body.innerHTML = res.data.map(s => {
      const link = s.links || {};
      const site = s.backlink_sites || {};
      return `
        <tr>
          <td>${s.date}</td>
          <td class="cell-url"><a href="${esc(link.url || '')}" target="_blank" rel="noopener">${esc(link.title || link.url || '')}</a></td>
          <td>${esc(site.name || '')}</td>
          <td><span class="badge badge-${s.status}">${s.status}</span></td>
          <td style="max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.error_msg || '')}</td>
          <td>${s.submitted_at ? fmtDate(s.submitted_at) : '-'}</td>
          <td class="actions-cell">
            ${s.status === 'pending' ? `<button class="btn btn-sm btn-success" onclick="markSubmitted('${s.id}')">Done</button>` : ''}
            ${s.status !== 'pending' ? `<button class="btn btn-sm btn-warning" onclick="markPending('${s.id}')">Reset</button>` : ''}
            <button class="btn btn-sm btn-danger" onclick="markFailed('${s.id}')">Fail</button>
          </td>
        </tr>
      `;
    }).join('');

    const totalPages = Math.ceil((res.total || 0) / SUB_PAGE_SIZE);
    renderPagination(totalPages);
  } catch (err) {
    toast(err.message, 'error');
  }
}

function renderPagination(totalPages) {
  const el = $('subPagination');
  if (totalPages <= 1) { el.innerHTML = ''; return; }
  let html = '';
  for (let i = 0; i < totalPages; i++) {
    html += `<button class="${i === subPage ? 'active' : ''}" onclick="goSubPage(${i})">${i + 1}</button>`;
  }
  el.innerHTML = html;
}

function goSubPage(p) {
  subPage = p;
  loadSubmissions();
}

async function markSubmitted(id) {
  try {
    await API.put(`/api/submissions/${id}`, { status: 'submitted' });
    toast('Marked as submitted');
    loadSubmissions();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function markPending(id) {
  try {
    await API.put(`/api/submissions/${id}`, { status: 'pending', error_msg: '' });
    toast('Reset to pending');
    loadSubmissions();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function markFailed(id) {
  const msg = prompt('Error message (optional):');
  try {
    await API.put(`/api/submissions/${id}`, { status: 'failed', error_msg: msg || '' });
    toast('Marked as failed');
    loadSubmissions();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function createDailySubmissions() {
  try {
    const res = await API.post('/api/submissions/create-daily', {});
    toast(`Created ${res.created} pending submissions`);
    loadDashboard();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function triggerSubmit() {
  try {
    const res = await API.post('/api/trigger-submit', {});
    toast(`Trigger sent. ${res.pendingCount} pending ready for automation.`);
  } catch (err) {
    toast(err.message, 'error');
  }
}

function esc(s) {
  if (!s) return '';
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}

function escAttr(s) {
  if (!s) return '';
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function fmtDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  return d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

document.addEventListener('DOMContentLoaded', () => {
  const today = new Date().toISOString().split('T')[0];
  if ($('subDateFilter')) $('subDateFilter').value = today;
  loadDashboard();
});
