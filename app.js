/* برنامج إدارة مكتب المحاماة - الواجهة */
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => ymd(new Date());
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return ymd(d); };
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const fmtDate = (s) => { if (!s) return '-'; const d = new Date(s.slice(0, 10) + 'T12:00:00'); if (isNaN(d)) return esc(s); return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
const shortDate = (s) => { if (!s) return '-'; const [y, m, d] = s.slice(0, 10).split('-'); return `${+d}/${+m}/${y}`; };
const daysUntil = (s) => Math.round((new Date(s + 'T12:00:00') - new Date(todayStr() + 'T12:00:00')) / 864e5);
const money = (n) => (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' ' + (S.settings?.currency || 'ج.م');
const relDay = (s) => { const n = daysUntil(s); return n === 0 ? '<span class="tag red">اليوم</span>' : n === 1 ? '<span class="tag orange">غداً</span>' : n > 1 ? `<span class="tag blue">بعد ${n} يوم</span>` : `<span class="tag">منذ ${-n} يوم</span>`; };

const S = { user: null, perms: [], settings: {}, users: [] };
const can = (m) => S.perms.includes('*') || S.perms.includes(m);

// ---------- الاتصال بالخادم ----------
async function api(url, opt = {}) {
  try { return await window.backendApi(url, opt); }
  catch (e) {
    if (e.status === 401 && !url.includes('/login')) { S.user = null; renderLogin(); }
    throw e;
  }
}
const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null)).toString();
function toast(msg, err) { const d = document.createElement('div'); d.textContent = msg; if (err) d.className = 'err'; $('#toast').append(d); setTimeout(() => d.remove(), 3500); }
async function safe(fn) { try { return await fn(); } catch (e) { toast(e.message, true); } }

// ---------- النوافذ ----------
function modal({ title, body, size = '', foot = '', onMount }) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal ${size}"><div class="modal-head"><h2>${esc(title)}</h2><button class="x" type="button">×</button></div><div class="modal-body">${body}</div>${foot ? `<div class="modal-foot">${foot}</div>` : ''}</div>`;
  const close = () => bg.remove();
  bg.querySelector('.x').onclick = close;
  bg.addEventListener('mousedown', (e) => { if (e.target === bg) close(); });
  $('#modal-root').append(bg);
  onMount?.(bg, close);
  return { el: bg, close };
}
function confirmBox(msg) {
  return new Promise((res) => {
    const m = modal({ title: 'تأكيد', size: 'sm', body: `<p>${esc(msg)}</p>`, foot: '<button class="btn danger" data-y>نعم</button><button class="btn" data-n>إلغاء</button>' });
    m.el.querySelector('[data-y]').onclick = () => { m.close(); res(true); };
    m.el.querySelector('[data-n]').onclick = () => { m.close(); res(false); };
  });
}

// ---------- بناء النماذج ----------
// field: {k, label, type, options, full, req, hint, section}
let _clients = null, _cases = null;
async function loadRefs(force) {
  if (force || !_clients) _clients = can('clients') ? await api('/api/clients') : [];
  if (force || !_cases) _cases = can('cases') ? await api('/api/cases') : [];
  if (!S.users.length) S.users = await api('/api/users/list');
}
const caseLabel = (k) => `${k.case_number ? 'ق ' + k.case_number + (k.case_year ? ' لسنة ' + k.case_year : '') : 'قضية #' + k.id} - ${k.client_name || ''}${k.subject ? ' - ' + k.subject : ''}`;
function fieldHTML(f, v) {
  if (f.section) return `<div class="form-section">${esc(f.section)}</div>`;
  const val = v ?? f.default ?? '';
  const id = 'f_' + f.k;
  let input;
  const opts = (list, withEmpty = true) => (withEmpty ? '<option value="">-- اختر --</option>' : '') + list.map((o) => { const [ov, ol] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(ov)}" ${String(ov) === String(val) ? 'selected' : ''}>${esc(ol)}</option>`; }).join('');
  switch (f.type) {
    case 'textarea': input = `<textarea id="${id}" name="${f.k}">${esc(val)}</textarea>`; break;
    case 'select': input = `<select id="${id}" name="${f.k}">${opts(f.options, !f.noEmpty)}</select>`; break;
    case 'combo': input = `<input id="${id}" name="${f.k}" value="${esc(val)}" list="${id}_l" autocomplete="off"><datalist id="${id}_l">${f.options.map((o) => `<option value="${esc(o)}">`).join('')}</datalist>`; break;
    case 'client': input = `<select id="${id}" name="${f.k}">${opts(_clients.map((c) => [c.id, c.name + (c.client_type === 'temporary' ? ' (متغير)' : '')]))}</select>`; break;
    case 'case': input = `<select id="${id}" name="${f.k}">${opts(_cases.map((k) => [k.id, caseLabel(k)]))}</select>`; break;
    case 'user': input = `<select id="${id}" name="${f.k}">${opts(S.users.map((u) => [u.id, u.name]))}</select>`; break;
    case 'days': {
      const sel = Array.isArray(val) ? val : String(val).split(/[,،\s]+/).filter(Boolean).map(Number);
      const presets = [...new Set([30, 14, 7, 5, 3, 2, 1, 0, ...sel])].sort((a, b) => b - a);
      input = `<div class="chips" data-days="${f.k}">${presets.map((d) => `<span class="chip ${sel.includes(d) ? 'on' : ''}" data-d="${d}">${d === 0 ? 'يوم الجلسة' : d === 1 ? 'قبلها بيوم' : d === 2 ? 'قبلها بيومين' : d === 7 ? 'قبلها بأسبوع' : 'قبلها ' + d + ' أيام'}</span>`).join('')}<input class="chip-input" type="number" min="0" max="365" placeholder="عدد آخر"><button type="button" class="btn sm" data-add>+ إضافة</button></div>`;
      break;
    }
    default: input = `<input id="${id}" name="${f.k}" type="${f.type || 'text'}" value="${esc(val)}" ${f.type === 'number' ? 'step="any"' : ''} ${f.req ? 'required' : ''}>`;
  }
  return `<div class="field ${f.full || f.type === 'textarea' || f.type === 'days' ? 'full' : ''}"><label for="${id}">${esc(f.label)}${f.req ? ' <span style="color:var(--red)">*</span>' : ''}</label>${input}${f.hint ? `<div class="hint">${esc(f.hint)}</div>` : ''}</div>`;
}
function bindDays(root) {
  $$('[data-days]', root).forEach((box) => {
    box.addEventListener('click', (e) => {
      const c = e.target.closest('.chip'); if (c) c.classList.toggle('on');
      if (e.target.matches('[data-add]')) {
        const inp = box.querySelector('.chip-input'); const d = parseInt(inp.value, 10);
        if (!(d >= 0)) return;
        let ex = box.querySelector(`.chip[data-d="${d}"]`);
        if (!ex) { ex = document.createElement('span'); ex.className = 'chip'; ex.dataset.d = d; ex.textContent = `قبلها ${d} أيام`; box.insertBefore(ex, inp); }
        ex.classList.add('on'); inp.value = '';
      }
    });
  });
}
function readForm(root, fields) {
  const o = {};
  for (const f of fields) {
    if (f.section) continue;
    if (f.type === 'days') { o[f.k] = $$(`[data-days="${f.k}"] .chip.on`, root).map((c) => +c.dataset.d); continue; }
    const el = root.querySelector(`[name="${f.k}"]`); if (!el) continue;
    o[f.k] = el.value.trim();
    if (f.type === 'number' && o[f.k] !== '') o[f.k] = Number(o[f.k]);
  }
  return o;
}
async function formModal({ title, fields, values = {}, onSave, size = '', extraFoot = '' }) {
  if (fields.some((f) => ['client', 'case', 'user'].includes(f.type))) await loadRefs(true);
  return new Promise((resolve) => {
    const m = modal({
      title, size,
      body: `<form class="form-grid">${fields.map((f) => fieldHTML(f, values[f.k])).join('')}</form>`,
      foot: `<button class="btn primary" data-save>💾 حفظ</button><button class="btn" data-cancel>إلغاء</button>${extraFoot}`,
      onMount: (el) => bindDays(el),
    });
    const form = m.el.querySelector('form');
    m.el.querySelector('[data-cancel]').onclick = () => { m.close(); resolve(null); };
    const save = async () => {
      const data = readForm(form, fields);
      for (const f of fields) if (f.req && (data[f.k] === '' || data[f.k] == null)) return toast(`برجاء إدخال: ${f.label}`, true);
      const btn = m.el.querySelector('[data-save]'); btn.disabled = true;
      try { const r = await onSave(data, m.el); m.close(); toast('تم الحفظ'); resolve(r || true); }
      catch (e) { toast(e.message, true); btn.disabled = false; }
    };
    m.el.querySelector('[data-save]').onclick = save;
    form.onsubmit = (e) => { e.preventDefault(); save(); };
  });
}

// ---------- الجداول ----------
function table(cols, rows, { onRow, empty = 'لا توجد بيانات' } = {}) {
  if (!rows.length) return `<div class="empty">${empty}</div>`;
  const id = 'r' + Math.random().toString(36).slice(2);
  setTimeout(() => { const t = document.getElementById(id); if (t && onRow) t.querySelectorAll('tr[data-i]').forEach((tr) => tr.onclick = (e) => { if (!e.target.closest('button,a')) onRow(rows[+tr.dataset.i]); }); });
  return `<div class="table-wrap"><table id="${id}"><thead><tr>${cols.map((c) => `<th class="${c.cls || ''}">${c.t}</th>`).join('')}</tr></thead><tbody>${rows.map((r, i) => `<tr data-i="${i}" class="${onRow ? 'click' : ''}">${cols.map((c) => `<td class="${c.cls || ''}">${c.f ? c.f(r) : esc(r[c.k] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

// ---------- القوائم الثابتة ----------
const CASE_TYPES = ['مدني', 'جنائي (جنح)', 'جنائي (جنايات)', 'أسرة / أحوال شخصية', 'عمالي', 'إيجارات', 'تجاري', 'اقتصادي', 'إداري (مجلس الدولة)', 'ضرائب', 'تنفيذ', 'تحكيم', 'أخرى'];
const DEGREES = ['أول درجة', 'استئناف', 'نقض', 'إدارية عليا', 'تنفيذ', 'نيابة / تحقيق'];
const CASE_STATUS = ['متداولة', 'محجوزة للحكم', 'مؤجلة إدارياً', 'موقوفة', 'مشطوبة', 'صدر حكم', 'منتهية', 'محفوظة'];
const CLIENT_ROLES = ['مدعي', 'مدعى عليه', 'مستأنف', 'مستأنف ضده', 'طاعن', 'مطعون ضده', 'متهم', 'مجني عليه / مدعي بالحق المدني', 'متدخل', 'شاكي'];
const COURTS = ['محكمة النقض', 'محكمة استئناف القاهرة', 'محكمة استئناف الإسكندرية', 'محكمة القاهرة الجديدة الابتدائية', 'محكمة جنوب القاهرة الابتدائية', 'محكمة شمال القاهرة الابتدائية', 'محكمة الجيزة الابتدائية', 'محكمة الأسرة', 'المحكمة الاقتصادية', 'مجلس الدولة - القضاء الإداري', 'المحكمة الإدارية العليا', 'محكمة الجنح', 'محكمة الجنايات'];
const HEARING_STATUS = ['قادمة', 'تمت', 'مؤجلة', 'ملغاة'];
const NOTICE_TYPES = ['صحيفة دعوى', 'إعلان بالجلسة', 'إعلان حكم', 'إنذار', 'إعلان استئناف', 'إنذار عرض', 'تنبيه', 'إعلان شهود', 'أخرى'];
const NOTICE_STATUS = ['لم يستلم', 'تم الاستلام', 'تم الإعلان', 'مرتد / لم يعلن'];
const INCOME_CATS = ['أتعاب', 'استرداد مصروفات', 'أخرى'];
const EXPENSE_CATS = ['رسوم قضائية', 'رسوم إعلان / محضرين', 'توكيلات وشهر عقاري', 'انتقالات', 'رواتب', 'إيجار ومرافق', 'أدوات مكتبية', 'أخرى'];
const ROLE_NAMES = { admin: 'مدير', lawyer: 'محامي', secretary: 'سكرتارية', employee: 'موظف' };
const statusTag = (s) => {
  const m = { 'متداولة': 'blue', 'محجوزة للحكم': 'purple', 'صدر حكم': 'gold', 'منتهية': 'green', 'مشطوبة': 'red', 'موقوفة': 'orange', 'قادمة': 'blue', 'تمت': 'green', 'مؤجلة': 'orange', 'ملغاة': 'red', 'لم يستلم': 'red', 'تم الاستلام': 'green', 'تم الإعلان': 'green', 'جديدة': 'blue', 'جارية': 'orange', 'منتهية ': 'green', 'ساري': 'green', 'لم يبدأ سريانه': 'orange', 'ملغي': 'red', 'معدل': 'gold' };
  return s ? `<span class="tag ${m[s] || ''}">${esc(s)}</span>` : '';
};

// ---------- المستندات ----------
const fileIcon = (m = '') => m.startsWith('image/') ? '🖼️' : m.includes('pdf') ? '📕' : m.includes('word') ? '📘' : m.includes('sheet') || m.includes('excel') ? '📗' : '📄';
async function docsWidget(container, owner_type, owner_id) {
  const render = async () => {
    const docs = await api('/api/documents?' + qs({ owner_type, owner_id }));
    container.innerHTML = `
      <label class="dropzone"><input type="file" multiple hidden>📎 اسحب الملفات هنا أو اضغط لاختيار مستندات وصور (حتى 50 ميجا للملف)
        <div class="hint">المستندات محفوظة داخل البرنامج فقط ولا تفتح إلا لمستخدم مسجل الدخول وله صلاحية</div></label>
      <div class="docs">${docs.map((d) => `
        <div class="doc" data-id="${d.id}">
          <div class="thumb" data-view>${d.mime?.startsWith('image/') ? `<img loading="lazy" data-thumb alt="">` : fileIcon(d.mime)}</div>
          <div class="meta"><b title="${esc(d.title)}">${esc(d.title)}</b><span class="muted">${shortDate(d.created_at)} · ${d.size > 1048576 ? (d.size / 1048576).toFixed(1) + ' م.ب' : Math.max(1, Math.round(d.size / 1024)) + ' ك.ب'}</span></div>
          <div class="ops"><button data-view title="عرض">👁️</button><button data-dl title="تحميل">⬇️</button><button data-ren title="إعادة تسمية">✏️</button><button data-del title="حذف">🗑️</button></div>
        </div>`).join('') || '<div class="muted">لا توجد مستندات</div>'}</div>`;
    const inp = container.querySelector('input[type=file]'), dz = container.querySelector('.dropzone');
    const send = async (files) => {
      if (!files.length) return;
      const fd = new FormData(); fd.append('owner_type', owner_type); fd.append('owner_id', owner_id);
      [...files].forEach((f) => fd.append('files', f));
      toast('جاري الرفع...');
      await safe(async () => { await api('/api/documents', { method: 'POST', body: fd }); toast('تم رفع المستندات'); render(); });
    };
    inp.onchange = () => send(inp.files);
    dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('over'); };
    dz.ondragleave = () => dz.classList.remove('over');
    dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove('over'); send(e.dataTransfer.files); };
    container.querySelectorAll('.doc').forEach((el) => {
      const d = docs.find((x) => x.id == el.dataset.id);
      el.querySelectorAll('[data-view]').forEach((b) => b.onclick = () => {
        safe(async () => {
          if (d.mime?.startsWith('image/')) { const u = await docUrl(d); modal({ title: d.title, size: 'lg', body: `<div class="viewer"><img src="${esc(u)}"></div>` }); }
          else { const w = window.open('', '_blank'); const u = await docUrl(d); if (w) { w.opener = null; w.location = u; } else location.href = u; }
        });
      });
      const th = el.querySelector('[data-thumb]'); if (th) docUrl(d).then((u) => (th.src = u)).catch(() => {});
      el.querySelector('[data-dl]').onclick = () => safe(async () => { location.href = await docUrl(d, true); });
      el.querySelector('[data-ren]').onclick = () => formModal({ title: 'تعديل اسم المستند', size: 'sm', fields: [{ k: 'title', label: 'الاسم', full: true }, { k: 'category', label: 'التصنيف', type: 'combo', options: ['توكيل', 'بطاقة رقم قومي', 'عقد', 'صحيفة دعوى', 'مذكرة', 'حكم', 'إعلان', 'مستند رسمي', 'صورة'], full: true }], values: d, onSave: (v) => api('/api/documents/' + d.id, { method: 'PUT', body: v }) }).then((r) => r && render());
      el.querySelector('[data-del]').onclick = async () => { if (await confirmBox('حذف المستند نهائياً؟')) safe(async () => { await api('/api/documents/' + d.id, { method: 'DELETE' }); render(); }); };
    });
  };
  await render();
}

// ---------- التخطيط العام ----------
const NAV = [
  { h: '#/', i: '🏠', t: 'الرئيسية', c: '#2563eb' },
  { h: '#/agenda', i: '📅', t: 'الأجندة القضائية', m: 'hearings', c: '#7c3aed' },
  { h: '#/hearings', i: '⚖️', t: 'رول الجلسات', m: 'hearings', c: '#4f46e5' },
  { h: '#/clients', i: '👥', t: 'الموكلين', m: 'clients', c: '#0891b2' },
  { h: '#/cases', i: '📁', t: 'القضايا', m: 'cases', c: '#c9a23a' },
  { h: '#/notices', i: '📨', t: 'الإعلانات والمحضرين', m: 'notices', c: '#ea580c' },
  { h: '#/tasks', i: '✅', t: 'المهام', m: 'tasks', c: '#16a34a' },
  { h: '#/my-tasks', i: '✅', t: 'مهامي', notM: 'tasks', c: '#16a34a' },
  { h: '#/finance', i: '💰', t: 'الأتعاب والحسابات', m: 'finance', c: '#059669' },
  { h: '#/laws', i: '📚', t: 'القوانين والتشريعات', m: 'laws', c: '#9333ea' },
  { sep: 'شؤون الموظفين' },
  { h: '#/attendance', i: '📍', t: 'تسجيل الحضور', c: '#dc2626' },
  { h: '#/employees', i: '🧑‍💼', t: 'الموظفين', m: 'employees', c: '#db2777' },
  { h: '#/attendance-log', i: '🕒', t: 'سجل الحضور والبصمة', m: 'employees', c: '#e11d48' },
  { sep: 'الإدارة' },
  { h: '#/reports', i: '📊', t: 'التقارير', m: 'reports', c: '#0d9488' },
  { h: '#/users', i: '🔐', t: 'المستخدمين والصلاحيات', m: 'users', c: '#64748b' },
  { h: '#/settings', i: '⚙️', t: 'الإعدادات', m: 'settings', c: '#475569' },
  { h: '#/help', i: '❓', t: 'شرح البرنامج', c: '#f59e0b' },
];
function renderShell() {
  const items = NAV.filter((n) => (n.sep ? true : (!n.m || can(n.m)) && (!n.notM || !can(n.notM))));
  const cleaned = items.filter((n, i) => !(n.sep && (!items[i + 1] || items[i + 1].sep)));
  $('#app').innerHTML = `
  <div class="layout">
    <aside class="sidebar" id="sidebar">
      <div class="brand"><img src="./icons/icon-192.png" alt=""><div><b>${esc(S.settings.office_name || 'مكتب المحاماة')}</b><small>نظام إدارة المكتب</small></div></div>
      <nav class="nav">${cleaned.map((n) => n.sep ? `<div class="sep">${n.sep}</div>` : `<a href="${n.h}" style="--c:${n.c}"><span class="ico">${n.i}</span>${n.t}</a>`).join('')}</nav>
      <div class="side-foot">👤 ${esc(S.user.name)} <span class="tag gold">${ROLE_NAMES[S.user.role]}</span><br>
        <button id="chpw">تغيير كلمة المرور</button> <button id="logout">خروج</button></div>
    </aside>
    <div class="main">
      <header class="topbar">
        <button class="menu-btn" id="menuBtn">☰</button>
        <div class="search-box"><input id="gsearch" placeholder="بحث شامل: اسم موكل، رقم قضية، رقم إعلان، قانون..." autocomplete="off"><div id="gresults"></div></div>
        <button class="bell" id="bell" title="الإشعارات">🔔<span class="badge" id="badge" hidden></span></button>
      </header>
      <main class="content" id="view"></main>
    </div>
  </div>`;
  $('#logout').onclick = async () => { await api('/api/logout', { method: 'POST' }).catch(() => {}); location.hash = '#/'; location.reload(); };
  $('#chpw').onclick = () => formModal({ title: 'تغيير كلمة المرور', size: 'sm', fields: [{ k: 'old_password', label: 'كلمة المرور الحالية', type: 'password', full: true, req: true }, { k: 'new_password', label: 'كلمة المرور الجديدة', type: 'password', full: true, req: true }], onSave: (v) => api('/api/me/password', { method: 'POST', body: v }) });
  $('#menuBtn').onclick = () => toggleMenu(true);
  $('#bell').onclick = () => (location.hash = '#/notifications');
  let st;
  $('#gsearch').oninput = (e) => { clearTimeout(st); st = setTimeout(() => globalSearch(e.target.value), 250); };
  document.addEventListener('click', (e) => { if (!e.target.closest('.search-box')) $('#gresults').innerHTML = ''; });
}
function toggleMenu(open) {
  $('#sidebar').classList.toggle('open', open);
  $('.overlay')?.remove();
  if (open) { const o = document.createElement('div'); o.className = 'overlay'; o.onclick = () => toggleMenu(false); document.body.append(o); }
}
async function globalSearch(q) {
  const box = $('#gresults');
  if (q.trim().length < 2) { box.innerHTML = ''; return; }
  const r = await api('/api/search?q=' + encodeURIComponent(q));
  const sec = (t, arr, f) => arr?.length ? `<h4>${t}</h4>` + arr.map(f).join('') : '';
  const html = sec('الموكلين', r.clients, (c) => `<a href="#/clients/${c.id}">👤 ${esc(c.name)} <span class="muted">${esc(c.phone || '')}</span></a>`)
    + sec('القضايا', r.cases, (k) => `<a href="#/cases/${k.id}">📁 ${esc(k.case_number || '#' + k.id)}${k.case_year ? '/' + esc(k.case_year) : ''} - ${esc(k.client_name)} <span class="muted">${esc(k.subject || '')}</span></a>`)
    + sec('الإعلانات', r.notices, (n) => `<a href="#/notices/${n.id}">📨 إعلان ${esc(n.notice_number || '')} - ${esc(n.client_name || '')}</a>`)
    + sec('القوانين', r.laws, (l) => `<a href="#/laws/${l.id}">📚 ${esc(l.title)} ${esc(l.law_number)} لسنة ${esc(l.law_year)}</a>`);
  box.innerHTML = html ? `<div class="search-results">${html}</div>` : '<div class="search-results"><div class="empty">لا توجد نتائج</div></div>';
  box.querySelectorAll('a').forEach((a) => a.onclick = () => { box.innerHTML = ''; $('#gsearch').value = ''; });
}

// ---------- الإشعارات ----------
let lastUnread = -1;
async function pollNotifications() {
  if (!S.user) return;
  try {
    await window.runReminders?.();
    const r = await api('/api/notifications');
    const b = $('#badge'); if (!b) return;
    b.hidden = !r.unread; b.textContent = r.unread;
    if (lastUnread >= 0 && r.unread > lastUnread && (window.LawAppNative || ('Notification' in window && Notification.permission === 'granted'))) {
      const n = r.items.find((x) => !x.is_read); if (n) showLocalNotification(n);
    }
    lastUnread = r.unread;
  } catch {}
}
function b64ToU8(b) { const p = '='.repeat((4 - (b.length % 4)) % 4); const s = atob((b + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...s].map((c) => c.charCodeAt(0))); }
const IN_APP = /LawOfficeApp/.test(navigator.userAgent);
async function enablePush() {
  if (window.LawAppNative) return true;
  if (!('Notification' in window)) throw new Error('هذا المتصفح لا يدعم الإشعارات. على الآيفون: أضف البرنامج للشاشة الرئيسية أولاً');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('لم يتم السماح بالإشعارات من المتصفح');
}
async function showLocalNotification(n) {
  if (window.LawAppNative) { try { window.LawAppNative.notify(n.title || '', n.body || '', n.link || '#/'); return; } catch {} }
  const opt = { body: n.body || '', dir: 'rtl', lang: 'ar', icon: './icons/icon-192.png', badge: './icons/icon-192.png', data: { link: n.link || '#/' } };
  try { const reg = await navigator.serviceWorker?.getRegistration(); if (reg) return reg.showNotification(n.title, opt); } catch {}
  try { new Notification(n.title, opt); } catch {}
}

// ---------- الموجه ----------
const routes = [];
const route = (re, fn) => routes.push([re, fn]);
async function router() {
  if (!S.user) return;
  const h = location.hash || '#/';
  $$('.nav a').forEach((a) => a.classList.toggle('active', a.getAttribute('href') === h || (a.getAttribute('href') !== '#/' && h.startsWith(a.getAttribute('href') + '/'))));
  toggleMenu(false);
  const v = $('#view');
  const navItem = NAV.filter((n) => n.h).sort((a, b) => b.h.length - a.h.length).find((n) => h === n.h || (n.h !== '#/' && h.startsWith(n.h)));
  v.style.setProperty('--accent', navItem?.c || '#c9a23a');
  for (const [re, fn] of routes) {
    const m = h.match(re);
    if (m) {
      v.innerHTML = '<div class="empty">جاري التحميل...</div>';
      try { await fn(v, ...m.slice(1)); } catch (e) { v.innerHTML = `<div class="card empty">${esc(e.message)}</div>`; }
      window.scrollTo(0, 0);
      return;
    }
  }
  v.innerHTML = '<div class="card empty">الصفحة غير موجودة</div>';
}
window.addEventListener('hashchange', router);
const reload = () => router();

// ======================================================================
//                               الصفحات
// ======================================================================

// ---------- الرئيسية ----------
route(/^#\/$/, async (v) => {
  const d = await api('/api/dashboard');
  const hearingRow = (h) => `<div class="list-item"><div class="date-badge"><b>${+h.hearing_date.slice(8)}</b><small>${MONTHS[+h.hearing_date.slice(5, 7) - 1]}</small></div>
    <div style="flex:1"><a href="#/cases/${h.case_id}"><b>${esc(h.client_name)}</b></a> ${h.case_number ? `<span class="muted">ق ${esc(h.case_number)}${h.case_year ? '/' + esc(h.case_year) : ''}</span>` : ''}<br>
    <span class="muted">${esc(h.court || h.kc || '')} ${h.circuit ? '- دائرة ' + esc(h.circuit) : ''} ${h.hearing_time ? '- ' + esc(h.hearing_time) : ''}</span></div>${relDay(h.hearing_date)}</div>`;
  let html = `<div class="page-head"><div><h1>أهلاً ${esc(S.user.name)} 👋</h1><div class="sub">${fmtDate(d.today)}</div></div>
    <div class="actions">${can('hearings') ? '<button class="btn primary" id="qHearing">+ جلسة</button><button class="btn" id="qClient">+ موكل</button><button class="btn" id="qCase">+ قضية</button><button class="btn" id="qNotice">+ إعلان</button>' : ''}<a class="btn gold" href="#/attendance">📍 الحضور</a></div></div>`;
  if (d.system) {
    const sy = d.system, MB = 1024 * 1024;
    const days = sy.last_backup ? Math.floor((new Date(d.today) - new Date(sy.last_backup.slice(0, 10))) / 86400000) : null;
    if (days === null || days >= 7) html += `<div class="card" style="border-right:5px solid var(--orange);display:flex;align-items:center;gap:12px;flex-wrap:wrap">
      <div style="flex:1">💾 <b>${days === null ? 'لم تأخذ نسخة احتياطية من البيانات حتى الآن' : 'مر ' + days + ' يوم من آخر نسخة احتياطية'}</b><br><span class="muted">خد نسخة كل أسبوع واحفظها على الكمبيوتر أو الإيميل، لأن الباقة المجانية مفيهاش نسخ تلقائي.</span></div>
      <button class="btn gold" id="dashBk">تحميل نسخة احتياطية الآن</button></div>`;
    const bar = (label, used, total) => { if (used == null) return ''; const pc = Math.min(100, Math.round((used / total) * 100)); const col = pc >= 90 ? 'var(--red)' : pc >= 80 ? 'var(--orange)' : 'var(--green)';
      return `<div style="margin:8px 0"><div style="display:flex;justify-content:space-between"><span>${label}</span><span class="muted">${(used / MB).toFixed(1)} من ${Math.round(total / MB)} ميجا (${pc}%)</span></div>
        <div style="height:10px;background:#e5e7eb;border-radius:6px;overflow:hidden"><div style="width:${pc}%;height:100%;background:${col}"></div></div></div>`; };
    const docPc = sy.docs_bytes / (1024 * MB), dbPc = sy.db_bytes == null ? 0 : sy.db_bytes / (500 * MB);
    const warn = docPc >= 0.8 || dbPc >= 0.8;
    html += `<div class="card" ${warn ? 'style="border-right:5px solid var(--red)"' : ''}><h3>📦 المساحة المستخدمة (الباقة المجانية)</h3>
      ${warn ? '<div style="color:var(--red);font-weight:700;margin-bottom:6px">⚠️ المساحة قربت تخلص (أكثر من 80%). احذف المستندات القديمة أو الصور الكبيرة، أو فكّر في الاشتراك المدفوع في Supabase.</div>' : ''}
      ${bar('المستندات المرفوعة', sy.docs_bytes, 1024 * MB)}${bar('قاعدة البيانات', sy.db_bytes, 500 * MB)}</div>`;
  }
  if (d.counts) {
    const c = d.counts;
    html += `<div class="stats">
      <div class="stat" onclick="location.hash='#/clients'"><div class="n">${c.clients}</div><div class="l">الموكلين</div></div>
      <div class="stat" onclick="location.hash='#/cases'"><div class="n">${c.cases_open}</div><div class="l">قضايا متداولة (من ${c.cases_total})</div></div>
      <div class="stat" onclick="location.hash='#/agenda'"><div class="n">${c.hearings_week}</div><div class="l">جلسات خلال 7 أيام</div></div>
      <div class="stat" style="border-color:var(--orange)" onclick="location.hash='#/notices'"><div class="n">${c.notices_pending}</div><div class="l">إعلانات لم تستلم</div></div>
      <div class="stat" style="border-color:var(--green)" onclick="location.hash='#/tasks'"><div class="n">${c.tasks_open}</div><div class="l">مهام مفتوحة</div></div>
      ${d.finance_month ? `<div class="stat" style="border-color:var(--blue)" onclick="location.hash='#/finance'"><div class="n" style="font-size:20px">${money(d.finance_month.income)}</div><div class="l">إيرادات الشهر (مصروفات ${money(d.finance_month.expense)})</div></div>` : ''}
    </div>
    <div class="grid g2">
      <div class="card"><h3>⚖️ جلسات اليوم <a class="btn sm" href="#/hearings?date=${d.today}">طباعة الرول</a></h3>${d.hearings_today.map(hearingRow).join('') || '<div class="empty">لا توجد جلسات اليوم</div>'}</div>
      <div class="card"><h3>📅 الجلسات القادمة (أسبوع)</h3>${d.hearings_upcoming.map(hearingRow).join('') || '<div class="empty">لا توجد جلسات</div>'}</div>
      <div class="card"><h3>📨 إعلانات مطلوب استلامها</h3>${d.notices_due.map((n) => `<div class="list-item"><div style="flex:1"><a href="#/notices/${n.id}"><b>إعلان ${esc(n.notice_number || '')}</b></a> - ${esc(n.client_name || '')}<br><span class="muted">${esc(n.bailiff_office || '')} · الجلسة ${shortDate(n.hearing_date)}</span></div>${relDay(n.hearing_date)}</div>`).join('') || '<div class="empty">لا يوجد</div>'}</div>
      <div class="card"><h3>⚠️ جلسات فاتت بدون تسجيل قرار</h3>${d.hearings_no_decision.map(hearingRow).join('') || '<div class="empty">كل الجلسات مسجل قراراتها 👍</div>'}</div>
    </div>`;
  }
  html += `<div class="grid g2"><div class="card"><h3>✅ مهامي</h3>${d.my_tasks.map((t) => `<div class="list-item"><div style="flex:1"><b>${esc(t.title)}</b><br><span class="muted">${t.due_date ? 'موعد ' + shortDate(t.due_date) : ''} ${t.case_number ? '· ق ' + esc(t.case_number) : ''}</span></div>${statusTag(t.status)}</div>`).join('') || '<div class="empty">لا توجد مهام</div>'}</div>
    ${d.attendance_today ? `<div class="card"><h3>🕒 حضور اليوم</h3>${table([{ t: 'الموظف', k: 'name' }, { t: 'حضور', f: (r) => r.check_in || '<span class="tag red">لم يحضر</span>' }, { t: 'انصراف', f: (r) => esc(r.check_out || '-') }], d.attendance_today)}</div>` : ''}</div>`;
  v.innerHTML = html;
  if ($('#dashBk')) $('#dashBk').onclick = () => safe(async () => { toast('جاري تجهيز النسخة...'); await downloadBackup(); toast('تم تحميل النسخة الاحتياطية'); reload(); });
  if (can('hearings')) {
    $('#qHearing').onclick = () => hearingForm({}).then((r) => r && reload());
    $('#qClient').onclick = () => clientForm().then((r) => r && (location.hash = '#/clients/' + r.id));
    $('#qCase').onclick = () => caseForm().then((r) => r && (location.hash = '#/cases/' + r.id));
    $('#qNotice').onclick = () => noticeForm().then((r) => r && reload());
  }
});

// ---------- الموكلين ----------
const CLIENT_FORM = [
  { section: 'بيانات الموكل' },
  { k: 'name', label: 'الاسم بالكامل', req: true, full: true },
  { k: 'client_type', label: 'نوع الموكل', type: 'select', options: [['permanent', 'موكل ثابت (دائم)'], ['temporary', 'موكل متغير (مؤقت)']], noEmpty: true },
  { k: 'kind', label: 'الصفة', type: 'select', options: [['person', 'فرد'], ['company', 'شركة / جهة']], noEmpty: true },
  { k: 'national_id', label: 'الرقم القومي / السجل التجاري' },
  { k: 'nationality', label: 'الجنسية', default: 'مصري' },
  { k: 'phone', label: 'الموبايل', type: 'tel' }, { k: 'phone2', label: 'تليفون آخر', type: 'tel' },
  { k: 'email', label: 'البريد الإلكتروني', type: 'email' }, { k: 'job', label: 'المهنة' },
  { k: 'address', label: 'العنوان', full: true },
  { section: 'بيانات التوكيل' },
  { k: 'poa_number', label: 'رقم التوكيل' }, { k: 'poa_letter', label: 'حرف التوكيل' },
  { k: 'poa_office', label: 'مكتب التوثيق' }, { k: 'poa_date', label: 'تاريخ التوكيل', type: 'date' },
  { k: 'poa_type', label: 'نوع التوكيل', type: 'combo', options: ['عام في القضايا', 'خاص', 'رسمي عام', 'إقرار'] },
  { k: 'notes', label: 'ملاحظات', type: 'textarea' },
];
const clientForm = (c = {}) => formModal({ title: c.id ? 'تعديل بيانات الموكل' : 'إضافة موكل جديد', fields: CLIENT_FORM, values: c, onSave: (v) => api('/api/clients' + (c.id ? '/' + c.id : ''), { method: c.id ? 'PUT' : 'POST', body: v }) });
route(/^#\/clients(?:\?(.*))?$/, async (v, q) => {
  const p = new URLSearchParams(q || '');
  const draw = async () => {
    const rows = await api('/api/clients?' + qs({ q: $('#fq')?.value ?? p.get('q'), type: $('#ft')?.value ?? '' }));
    $('#list').innerHTML = table([
      { t: 'الاسم', f: (r) => `<b>${esc(r.name)}</b>` },
      { t: 'النوع', f: (r) => r.client_type === 'temporary' ? '<span class="tag orange">متغير</span>' : '<span class="tag green">ثابت</span>' },
      { t: 'الموبايل', k: 'phone' }, { t: 'الرقم القومي', k: 'national_id', cls: 'hide-m' },
      { t: 'رقم التوكيل', f: (r) => esc([r.poa_number, r.poa_letter].filter(Boolean).join(' / ')), cls: 'hide-m' },
      { t: 'القضايا', k: 'cases_count' },
    ], rows, { onRow: (r) => (location.hash = '#/clients/' + r.id), empty: 'لا يوجد موكلين. اضغط "إضافة موكل"' });
  };
  v.innerHTML = `<div class="page-head"><h1>👥 الموكلين</h1><div class="actions"><button class="btn primary" id="add">+ إضافة موكل</button></div></div>
    <div class="card"><div class="filters"><input id="fq" placeholder="بحث بالاسم، الموبايل، الرقم القومي، التوكيل"><select id="ft"><option value="">الكل</option><option value="permanent">ثابت</option><option value="temporary">متغير</option></select></div><div id="list"></div></div>`;
  $('#fq').oninput = () => draw(); $('#ft').onchange = () => draw();
  $('#add').onclick = () => clientForm().then((r) => r && (location.hash = '#/clients/' + r.id));
  await draw();
});
route(/^#\/clients\/(\d+)$/, async (v, id) => {
  const c = await api('/api/clients/' + id);
  const remaining = c.finance.agreed - c.finance.paid;
  v.innerHTML = `<div class="page-head"><div><h1>👤 ${esc(c.name)}</h1><div class="sub">${c.client_type === 'temporary' ? 'موكل متغير' : 'موكل ثابت'} · مسجل ${shortDate(c.created_at)}</div></div>
    <div class="actions"><button class="btn primary" id="newCase">+ قضية لهذا الموكل</button><button class="btn" id="edit">✏️ تعديل</button><button class="btn danger" id="del">🗑️ حذف</button></div></div>
    <div class="tabs"><button class="active" data-t="info">البيانات</button><button data-t="cases">القضايا (${c.cases.length})</button><button data-t="docs">المستندات</button><button data-t="notices">الإعلانات (${c.notices.length})</button></div>
    <div data-p="info" class="card"><div class="kv">
      ${[['الرقم القومي', c.national_id], ['الموبايل', c.phone ? `<a href="tel:${esc(c.phone)}">${esc(c.phone)}</a> · <a href="https://wa.me/2${esc(c.phone.replace(/^0?/, '0'))}" target="_blank" rel="noopener">واتساب</a>` : '', true], ['تليفون آخر', c.phone2], ['البريد', c.email], ['المهنة', c.job], ['الجنسية', c.nationality], ['العنوان', c.address],
        ['رقم التوكيل', [c.poa_number, c.poa_letter].filter(Boolean).join(' / ')], ['مكتب التوثيق', c.poa_office], ['تاريخ التوكيل', c.poa_date && shortDate(c.poa_date)], ['نوع التوكيل', c.poa_type],
        ['إجمالي الأتعاب المتفق عليها', money(c.finance.agreed)], ['المدفوع', money(c.finance.paid)], ['المتبقي', `<b style="color:${remaining > 0 ? 'var(--red)' : 'var(--green)'}">${money(remaining)}</b>`, true]]
        .map(([k, val, raw]) => `<div><b>${k}</b>${raw ? val || '-' : esc(val || '-')}</div>`).join('')}
    </div>${c.notes ? `<p><b>ملاحظات:</b> ${esc(c.notes)}</p>` : ''}</div>
    <div data-p="cases" class="card" hidden>${table([{ t: 'رقم القضية', f: (k) => esc((k.case_number || '-') + (k.case_year ? ' لسنة ' + k.case_year : '')) }, { t: 'النوع', k: 'case_type' }, { t: 'المحكمة', k: 'court' }, { t: 'الموضوع', k: 'subject' }, { t: 'الحالة', f: (k) => statusTag(k.status) }], c.cases, { onRow: (k) => (location.hash = '#/cases/' + k.id) })}</div>
    <div data-p="docs" class="card" hidden><div id="docs"></div></div>
    <div data-p="notices" class="card" hidden>${table([{ t: 'رقم الإعلان', k: 'notice_number' }, { t: 'المحضرين', k: 'bailiff_office' }, { t: 'الجلسة', f: (n) => shortDate(n.hearing_date) }, { t: 'الحالة', f: (n) => statusTag(n.status) }], c.notices, { onRow: (n) => (location.hash = '#/notices/' + n.id) })}</div>`;
  tabs(v, { docs: () => docsWidget($('#docs'), 'client', id) });
  $('#edit').onclick = () => clientForm(c).then((r) => r && reload());
  $('#newCase').onclick = () => caseForm({ client_id: c.id }).then((r) => r && (location.hash = '#/cases/' + r.id));
  $('#del').onclick = async () => { if (await confirmBox('حذف الموكل ومستنداته نهائياً؟')) safe(async () => { await api('/api/clients/' + id, { method: 'DELETE' }); location.hash = '#/clients'; }); };
});
function tabs(v, lazy = {}) {
  const done = {};
  $$('.tabs button', v).forEach((b) => b.onclick = () => {
    $$('.tabs button', v).forEach((x) => x.classList.toggle('active', x === b));
    $$('[data-p]', v).forEach((p) => (p.hidden = p.dataset.p !== b.dataset.t));
    if (lazy[b.dataset.t] && !done[b.dataset.t]) { done[b.dataset.t] = 1; lazy[b.dataset.t](); }
  });
}

// ---------- القضايا ----------
const CASE_FORM = [
  { section: 'الموكل والقضية' },
  { k: 'client_id', label: 'الموكل', type: 'client', req: true },
  { k: 'client_role', label: 'صفة الموكل', type: 'combo', options: CLIENT_ROLES },
  { k: 'case_number', label: 'رقم القضية' }, { k: 'case_year', label: 'السنة' },
  { k: 'file_no', label: 'رقم الملف بالمكتب' },
  { k: 'case_type', label: 'نوع القضية', type: 'select', options: CASE_TYPES },
  { k: 'degree', label: 'درجة التقاضي', type: 'select', options: DEGREES },
  { k: 'status', label: 'الحالة', type: 'select', options: CASE_STATUS, noEmpty: true },
  { k: 'court', label: 'المحكمة', type: 'combo', options: COURTS }, { k: 'circuit', label: 'الدائرة' },
  { k: 'court_room', label: 'القاعة / الرول' }, { k: 'filing_date', label: 'تاريخ رفع الدعوى', type: 'date' },
  { k: 'subject', label: 'موضوع الدعوى', full: true },
  { section: 'الخصم' },
  { k: 'opponent_name', label: 'اسم الخصم' }, { k: 'opponent_lawyer', label: 'محامي الخصم' },
  { k: 'opponent_address', label: 'عنوان الخصم', full: true },
  { section: 'المكتب والأتعاب' },
  { k: 'lawyer_id', label: 'المحامي المسؤول', type: 'user' }, { k: 'fees_agreed', label: 'الأتعاب المتفق عليها', type: 'number' },
  { section: 'الحكم' },
  { k: 'judgment', label: 'منطوق الحكم', type: 'textarea' }, { k: 'judgment_date', label: 'تاريخ الحكم', type: 'date' },
  { k: 'notes', label: 'ملاحظات', type: 'textarea' },
];
const caseForm = (k = {}) => formModal({ title: k.id ? 'تعديل القضية' : 'إضافة قضية جديدة', fields: CASE_FORM, values: { status: 'متداولة', ...k }, size: 'lg', onSave: (v) => api('/api/cases' + (k.id ? '/' + k.id : ''), { method: k.id ? 'PUT' : 'POST', body: v }) });
route(/^#\/cases(?:\?(.*))?$/, async (v) => {
  v.innerHTML = `<div class="page-head"><h1>📁 القضايا</h1><div class="actions"><button class="btn primary" id="add">+ إضافة قضية</button></div></div>
  <div class="card"><div class="filters"><input id="fq" placeholder="بحث برقم القضية، الموكل، الخصم، المحكمة، الموضوع"><select id="fs"><option value="">كل الحالات</option>${CASE_STATUS.map((s) => `<option>${s}</option>`).join('')}</select><select id="fty"><option value="">كل الأنواع</option>${CASE_TYPES.map((s) => `<option>${s}</option>`).join('')}</select></div><div id="list"></div></div>`;
  const draw = async () => {
    const rows = await api('/api/cases?' + qs({ q: $('#fq').value, status: $('#fs').value, case_type: $('#fty').value }));
    $('#list').innerHTML = table([
      { t: 'رقم القضية', f: (k) => `<b>${esc(k.case_number || '-')}</b>${k.case_year ? ' لسنة ' + esc(k.case_year) : ''}` },
      { t: 'الموكل', k: 'client_name' }, { t: 'الخصم', k: 'opponent_name', cls: 'hide-m' },
      { t: 'النوع', k: 'case_type', cls: 'hide-m' }, { t: 'المحكمة', f: (k) => esc((k.court || '') + (k.circuit ? ' - د ' + k.circuit : '')), cls: 'hide-m' },
      { t: 'الجلسة القادمة', f: (k) => k.next_hearing ? shortDate(k.next_hearing) + ' ' + relDay(k.next_hearing) : '-' },
      { t: 'الحالة', f: (k) => statusTag(k.status) },
    ], rows, { onRow: (k) => (location.hash = '#/cases/' + k.id) });
  };
  let t; $('#fq').oninput = () => { clearTimeout(t); t = setTimeout(draw, 250); };
  $('#fs').onchange = draw; $('#fty').onchange = draw;
  $('#add').onclick = () => caseForm().then((r) => r && (location.hash = '#/cases/' + r.id));
  await draw();
});
route(/^#\/cases\/(\d+)$/, async (v, id) => {
  const k = await api('/api/cases/' + id);
  const remaining = (k.fees_agreed || 0) - k.paid;
  v.innerHTML = `<div class="page-head"><div><h1>📁 قضية ${esc(k.case_number || '#' + k.id)}${k.case_year ? ' لسنة ' + esc(k.case_year) : ''}</h1><div class="sub"><a href="#/clients/${k.client_id}">👤 ${esc(k.client_name)}</a> ${statusTag(k.status)} ${esc(k.case_type || '')}</div></div>
    <div class="actions"><button class="btn primary" id="addH">+ جلسة</button><button class="btn" id="addN">+ إعلان</button><button class="btn" id="addF">+ دفعة / مصروف</button><button class="btn" id="addT">+ مهمة</button><button class="btn" id="edit">✏️ تعديل</button><button class="btn danger" id="del">🗑️</button></div></div>
    <div class="tabs"><button class="active" data-t="info">البيانات</button><button data-t="hearings">الجلسات (${k.hearings.length})</button><button data-t="docs">المستندات</button><button data-t="notices">الإعلانات (${k.notices.length})</button><button data-t="fin">الحسابات</button><button data-t="tasks">المهام (${k.tasks.length})</button></div>
    <div data-p="info" class="card"><div class="kv">${[['الموكل', k.client_name], ['صفة الموكل', k.client_role], ['رقم الملف', k.file_no], ['درجة التقاضي', k.degree], ['المحكمة', k.court], ['الدائرة', k.circuit], ['القاعة', k.court_room], ['تاريخ الرفع', k.filing_date && shortDate(k.filing_date)], ['الخصم', k.opponent_name], ['محامي الخصم', k.opponent_lawyer], ['عنوان الخصم', k.opponent_address], ['المحامي المسؤول', k.lawyer_name], ['الأتعاب', money(k.fees_agreed)], ['المدفوع', money(k.paid)], ['المتبقي', money(remaining)], ['المصروفات', money(k.expenses)]].map(([a, b]) => `<div><b>${a}</b>${esc(b || '-')}</div>`).join('')}</div>
      ${k.subject ? `<p><b>الموضوع:</b> ${esc(k.subject)}</p>` : ''}${k.judgment ? `<p><b>الحكم (${shortDate(k.judgment_date)}):</b> ${esc(k.judgment)}</p>` : ''}${k.notes ? `<p><b>ملاحظات:</b> ${esc(k.notes)}</p>` : ''}</div>
    <div data-p="hearings" class="card" hidden>${table([
      { t: 'التاريخ', f: (h) => `<b>${shortDate(h.hearing_date)}</b> ${h.hearing_time ? esc(h.hearing_time) : ''}` },
      { t: 'المطلوب', k: 'purpose' }, { t: 'القرار', f: (h) => esc(h.decision || '') + (h.next_date ? `<br><span class="muted">للجلسة ${shortDate(h.next_date)}</span>` : '') },
      { t: 'الحضور', k: 'attended_name', cls: 'hide-m' }, { t: 'الحالة', f: (h) => statusTag(h.status) },
      { t: '', f: () => '<button class="btn sm">قرار / تأجيل</button>' },
    ], k.hearings, { onRow: (h) => hearingForm(h).then((r) => r && reload()), empty: 'لا توجد جلسات. أضف أول جلسة' })}</div>
    <div data-p="docs" class="card" hidden><div id="docs"></div></div>
    <div data-p="notices" class="card" hidden>${table([{ t: 'رقم الإعلان', k: 'notice_number' }, { t: 'النوع', k: 'notice_type' }, { t: 'المحضرين', k: 'bailiff_office' }, { t: 'الجلسة', f: (n) => shortDate(n.hearing_date) }, { t: 'الحالة', f: (n) => statusTag(n.status) }], k.notices, { onRow: (n) => (location.hash = '#/notices/' + n.id) })}</div>
    <div data-p="fin" class="card" hidden>${table([{ t: 'التاريخ', f: (f) => shortDate(f.tx_date) }, { t: 'النوع', f: (f) => f.kind === 'income' ? '<span class="tag green">وارد</span>' : '<span class="tag red">مصروف</span>' }, { t: 'البند', k: 'category' }, { t: 'المبلغ', f: (f) => money(f.amount) }, { t: 'إيصال', k: 'receipt_no' }, { t: 'ملاحظات', k: 'notes' }], k.finance)}</div>
    <div data-p="tasks" class="card" hidden>${table([{ t: 'المهمة', k: 'title' }, { t: 'المسؤول', k: 'assigned_name' }, { t: 'الموعد', f: (t) => shortDate(t.due_date) }, { t: 'الحالة', f: (t) => statusTag(t.status) }], k.tasks, { onRow: (t) => taskForm(t).then((r) => r && reload()) })}</div>`;
  tabs(v, { docs: () => docsWidget($('#docs'), 'case', id) });
  $('#edit').onclick = () => caseForm(k).then((r) => r && reload());
  $('#addH').onclick = () => hearingForm({ case_id: k.id, court: k.court, circuit: k.circuit }).then((r) => r && reload());
  $('#addN').onclick = () => noticeForm({ case_id: k.id, client_id: k.client_id, court: k.court }).then((r) => r && reload());
  $('#addF').onclick = () => financeForm({ case_id: k.id, kind: 'income', category: 'أتعاب' }).then((r) => r && reload());
  $('#addT').onclick = () => taskForm({ case_id: k.id }).then((r) => r && reload());
  $('#del').onclick = async () => { if (await confirmBox('حذف القضية بكل جلساتها ومستنداتها نهائياً؟')) safe(async () => { await api('/api/cases/' + id, { method: 'DELETE' }); location.hash = '#/cases'; }); };
});

// ---------- الجلسات ----------
async function hearingForm(h = {}) {
  let reminderDays = S.settings.hearing_reminder_days || '7,2,1';
  if (h.id) { const full = await api('/api/hearings/' + h.id); h = { ...full, ...h }; reminderDays = full.reminders.filter((r) => !r.sent).map((r) => r.days_before); }
  const fields = [
    { k: 'case_id', label: 'القضية', type: 'case', req: true, full: true },
    { k: 'hearing_date', label: 'تاريخ الجلسة', type: 'date', req: true }, { k: 'hearing_time', label: 'الساعة', type: 'time' },
    { k: 'court', label: 'المحكمة', type: 'combo', options: COURTS, hint: 'تُؤخذ من القضية إن تُركت فارغة' }, { k: 'circuit', label: 'الدائرة' },
    { k: 'roll_no', label: 'رقم الرول' }, { k: 'status', label: 'الحالة', type: 'select', options: HEARING_STATUS, noEmpty: true },
    { k: 'purpose', label: 'المطلوب في الجلسة', full: true },
    { k: 'reminder_days', label: '🔔 التذكير التلقائي بالجلسة (اختر أكثر من موعد)', type: 'days', hint: 'سيصلك إشعار على الموبايل والبرنامج في كل موعد تختاره' },
    ...(h.id ? [
      { section: 'بعد الجلسة: القرار والتأجيل' },
      { k: 'decision', label: 'القرار', type: 'combo', options: ['تأجيل للإعلان', 'تأجيل للاطلاع', 'تأجيل للمستندات', 'تأجيل لتقديم مذكرات', 'تأجيل للمرافعة', 'حجز للحكم', 'إحالة للخبير', 'إحالة للتحقيق', 'شطب', 'وقف جزائي', 'صدر الحكم'], full: true },
      { k: 'next_date', label: 'تاريخ الجلسة القادمة', type: 'date' },
      { k: 'next_purpose', label: 'المطلوب في الجلسة القادمة' },
      { k: 'create_next', label: 'إنشاء الجلسة القادمة تلقائياً بنفس التذكيرات؟', type: 'select', options: [['1', 'نعم'], ['', 'لا']], noEmpty: true, default: '1' },
      { k: 'attended_by', label: 'من حضر الجلسة', type: 'user' },
    ] : []),
    { k: 'notes', label: 'ملاحظات', type: 'textarea' },
  ];
  const del = h.id ? '<button class="btn danger" data-delh style="margin-inline-start:auto">🗑️ حذف الجلسة</button>' : '';
  const p = formModal({
    title: h.id ? 'الجلسة: تسجيل القرار / تعديل' : 'إضافة جلسة جديدة', fields, values: { status: 'قادمة', ...h, reminder_days: reminderDays }, extraFoot: del,
    onSave: (v) => { if (h.id && v.decision && v.status === 'قادمة') v.status = 'تمت'; if (v.create_next !== '1') delete v.create_next; return api('/api/hearings' + (h.id ? '/' + h.id : ''), { method: h.id ? 'PUT' : 'POST', body: v }); },
  });
  setTimeout(() => { const b = $('[data-delh]'); if (b) b.onclick = async () => { if (await confirmBox('حذف الجلسة؟')) safe(async () => { await api('/api/hearings/' + h.id, { method: 'DELETE' }); $$('.modal-bg').forEach((m) => m.remove()); reload(); }); }; }, 50);
  return p;
}
// رول الجلسات (قائمة قابلة للطباعة)
route(/^#\/hearings(?:\?(.*))?$/, async (v, q) => {
  const p = new URLSearchParams(q || '');
  const from = p.get('date') || p.get('from') || todayStr(), to = p.get('date') || p.get('to') || addDays(from, 6);
  v.innerHTML = `<div class="page-head"><h1>⚖️ رول الجلسات</h1><div class="actions"><button class="btn primary" id="add">+ جلسة</button><button class="btn" onclick="print()">🖨️ طباعة</button></div></div>
    <div class="card"><div class="filters"><label>من <input type="date" id="ff" value="${from}"></label><label>إلى <input type="date" id="ft" value="${to}"></label><input id="fq" placeholder="بحث"><button class="btn sm" data-r="0">اليوم</button><button class="btn sm" data-r="1">غداً</button><button class="btn sm" data-r="7">أسبوع</button><button class="btn sm" data-r="30">شهر</button></div>
    <div class="print-only"><h2>${esc(S.settings.office_name)} - رول الجلسات من ${shortDate(from)} إلى ${shortDate(to)}</h2></div><div id="list"></div></div>`;
  const draw = async () => {
    const rows = await api('/api/hearings?' + qs({ from: $('#ff').value, to: $('#ft').value, q: $('#fq').value }));
    $('#list').innerHTML = table([
      { t: 'التاريخ', f: (h) => `<b>${fmtDate(h.hearing_date)}</b> ${esc(h.hearing_time || '')}` },
      { t: 'الموكل', f: (h) => `${esc(h.client_name)}<br><span class="muted">${esc(h.client_role || '')}</span>` },
      { t: 'القضية', f: (h) => `${esc(h.case_number || '-')}${h.case_year ? '/' + esc(h.case_year) : ''}<br><span class="muted">${esc(h.case_type || '')}</span>` },
      { t: 'المحكمة / الدائرة', f: (h) => esc((h.court || h.case_court || '') + ' ' + (h.circuit || h.case_circuit ? '- د ' + (h.circuit || h.case_circuit) : '')) + (h.roll_no ? `<br><span class="muted">رول ${esc(h.roll_no)}</span>` : '') },
      { t: 'الخصم', k: 'opponent_name', cls: 'hide-m' }, { t: 'المطلوب', k: 'purpose' },
      { t: 'القرار', f: (h) => esc(h.decision || '') + ' ' + statusTag(h.status) },
    ], rows, { onRow: (h) => hearingForm(h).then((r) => r && draw()), empty: 'لا توجد جلسات في هذه الفترة' });
  };
  $('#ff').onchange = draw; $('#ft').onchange = draw; $('#fq').oninput = draw;
  $$('[data-r]').forEach((b) => b.onclick = () => { const n = +b.dataset.r; const f = n === 1 ? addDays(todayStr(), 1) : todayStr(); $('#ff').value = f; $('#ft').value = n <= 1 ? f : addDays(f, n); draw(); });
  $('#add').onclick = () => hearingForm({}).then((r) => r && draw());
  await draw();
});

// ---------- الأجندة / النتيجة ----------
let calMonth = null, calSel = null;
route(/^#\/agenda$/, async (v) => {
  if (!calMonth) { const d = new Date(); calMonth = new Date(d.getFullYear(), d.getMonth(), 1); }
  const y = calMonth.getFullYear(), m = calMonth.getMonth();
  const start = new Date(y, m, 1 - new Date(y, m, 1).getDay()); // يبدأ الأسبوع بالأحد
  const end = new Date(start); end.setDate(start.getDate() + 41);
  const items = await api('/api/agenda?' + qs({ from: ymd(start), to: ymd(end) }));
  const by = {}; items.forEach((i) => (by[i.date] ||= []).push(i));
  calSel ||= todayStr();
  let cells = '';
  for (let i = 0; i < 42; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i); const k = ymd(d); const ev = by[k] || [];
    cells += `<div class="day ${d.getMonth() !== m ? 'other' : ''} ${k === todayStr() ? 'today' : ''} ${k === calSel ? 'sel' : ''}" data-d="${k}"><div class="num">${d.getDate()}</div>${ev.slice(0, 3).map((e) => `<div class="ev ${e.type}" title="${esc(e.title + ' ' + (e.sub || ''))}">${e.time ? esc(e.time) + ' ' : ''}${esc(e.title)}</div>`).join('')}${ev.length > 3 ? `<div class="more">+${ev.length - 3} أخرى</div>` : ''}</div>`;
  }
  const dayItems = (by[calSel] || []);
  const typeName = { hearing: '⚖️ جلسة', notice: '📨 إعلان', appointment: '🗓️ موعد', task: '✅ مهمة' };
  v.innerHTML = `<div class="page-head"><h1>📅 الأجندة القضائية</h1><div class="actions"><button class="btn primary" id="addH">+ جلسة</button><button class="btn" id="addA">+ موعد</button><a class="btn" href="#/hearings">⚖️ الرول</a></div></div>
    <div class="grid" style="grid-template-columns: minmax(0,2.2fr) minmax(0,1fr)" id="calgrid">
      <div class="card"><div class="cal-head"><button class="btn sm" id="prev">→ السابق</button><h2>${MONTHS[m]} ${y}</h2><button class="btn sm" id="next">التالي ←</button><button class="btn sm" id="tod">اليوم</button></div>
        <div class="calendar">${['أحد', 'اثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'].map((d) => `<div class="dow">${d}</div>`).join('')}${cells}</div>
        <div class="legend"><span style="--c:var(--navy)">جلسات</span><span style="--c:var(--orange)">إعلانات</span><span style="--c:var(--purple)">مواعيد</span><span style="--c:var(--green)">مهام</span></div></div>
      <div class="card"><h3>${fmtDate(calSel)}</h3>${dayItems.map((e) => `<div class="list-item" data-type="${e.type}" data-id="${e.id}" style="cursor:pointer"><div style="flex:1"><span class="tag">${typeName[e.type]}</span> ${e.time ? '<b>' + esc(e.time) + '</b>' : ''}<br><b>${esc(e.title)}</b><br><span class="muted">${esc(e.sub || '')}</span></div></div>`).join('') || '<div class="empty">لا يوجد شيء في هذا اليوم</div>'}
        <button class="btn sm" id="addHd" style="margin-top:10px">+ جلسة في هذا اليوم</button></div>
    </div>`;
  if (innerWidth < 900) $('#calgrid').style.gridTemplateColumns = '1fr';
  $('#prev').onclick = () => { calMonth = new Date(y, m - 1, 1); reload(); };
  $('#next').onclick = () => { calMonth = new Date(y, m + 1, 1); reload(); };
  $('#tod').onclick = () => { calMonth = null; calSel = todayStr(); reload(); };
  $$('.day').forEach((d) => d.onclick = () => { calSel = d.dataset.d; reload(); });
  $('#addH').onclick = () => hearingForm({}).then((r) => r && reload());
  $('#addHd').onclick = () => hearingForm({ hearing_date: calSel }).then((r) => r && reload());
  $('#addA').onclick = () => apptForm({ appt_date: calSel }).then((r) => r && reload());
  $$('[data-type]').forEach((el) => el.onclick = async () => {
    const id = el.dataset.id;
    if (el.dataset.type === 'hearing') hearingForm({ id: +id }).then((r) => r && reload());
    else if (el.dataset.type === 'notice') location.hash = '#/notices/' + id;
    else if (el.dataset.type === 'task') location.hash = '#/tasks';
    else apptForm(await api('/api/appointments/' + id)).then((r) => r && reload());
  });
});
async function apptForm(a = {}) {
  const rd = a.reminders ? a.reminders.filter((r) => !r.sent).map((r) => r.days_before) : '1,0';
  const del = a.id ? '<button class="btn danger" data-dela style="margin-inline-start:auto">🗑️ حذف</button>' : '';
  const p = formModal({
    title: a.id ? 'تعديل موعد' : 'موعد جديد', values: { ...a, reminder_days: rd }, extraFoot: del,
    fields: [{ k: 'title', label: 'عنوان الموعد', req: true, full: true }, { k: 'appt_date', label: 'التاريخ', type: 'date', req: true }, { k: 'appt_time', label: 'الساعة', type: 'time' }, { k: 'location', label: 'المكان' }, { k: 'client_id', label: 'الموكل', type: 'client' }, { k: 'reminder_days', label: '🔔 التذكير', type: 'days' }, { k: 'notes', label: 'ملاحظات', type: 'textarea' }],
    onSave: (v) => api('/api/appointments' + (a.id ? '/' + a.id : ''), { method: a.id ? 'PUT' : 'POST', body: v }),
  });
  setTimeout(() => { const b = $('[data-dela]'); if (b) b.onclick = async () => { await api('/api/appointments/' + a.id, { method: 'DELETE' }); $$('.modal-bg').forEach((m) => m.remove()); reload(); }; }, 50);
  return p;
}

// ---------- الإعلانات والمحضرين ----------
const NOTICE_FORM = () => [
  { k: 'case_id', label: 'القضية', type: 'case', full: true }, { k: 'client_id', label: 'الموكل (إن لم توجد قضية)', type: 'client' },
  { k: 'notice_type', label: 'نوع الإعلان', type: 'combo', options: NOTICE_TYPES },
  { k: 'notice_number', label: 'رقم الإعلان', req: true }, { k: 'bailiff_office', label: 'دائرة / قلم المحضرين', req: true },
  { k: 'bailiff_name', label: 'اسم المحضر' }, { k: 'delivery_date', label: 'تاريخ التسليم للمحضرين', type: 'date', req: true },
  { k: 'hearing_date', label: 'تاريخ الجلسة', type: 'date', req: true }, { k: 'court', label: 'المحكمة', type: 'combo', options: COURTS },
  { k: 'recipient', label: 'المعلن إليه' }, { k: 'recipient_address', label: 'عنوان المعلن إليه' },
  { k: 'remind_days', label: '🔔 التذكير باستلام الإعلان قبل الجلسة بكام يوم؟', type: 'number', hint: 'الافتراضي 5 أيام، ويمكنك تغييره لكل إعلان' },
  { k: 'status', label: 'الحالة', type: 'select', options: NOTICE_STATUS, noEmpty: true },
  { k: 'received_date', label: 'تاريخ الاستلام', type: 'date' }, { k: 'result', label: 'نتيجة الإعلان', type: 'combo', options: ['أعلن لشخصه', 'أعلن مع تابع', 'أعلن في مواجهة الإدارة', 'أعلن للنيابة', 'غلق', 'لم يستدل', 'ترك السكن'] },
  { k: 'notes', label: 'ملاحظات', type: 'textarea' },
];
const noticeForm = (n = {}) => formModal({ title: n.id ? 'تعديل الإعلان' : 'إضافة إعلان (محضرين)', fields: NOTICE_FORM(), values: { remind_days: S.settings.notice_reminder_days || 5, status: 'لم يستلم', delivery_date: todayStr(), ...n }, onSave: (v) => api('/api/notices' + (n.id ? '/' + n.id : ''), { method: n.id ? 'PUT' : 'POST', body: v }) });
route(/^#\/notices$/, async (v) => {
  v.innerHTML = `<div class="page-head"><h1>📨 الإعلانات والمحضرين</h1><div class="actions"><button class="btn primary" id="add">+ إعلان جديد</button></div></div>
    <div class="card"><div class="filters"><input id="fq" placeholder="بحث برقم الإعلان، المحضرين، الموكل، المعلن إليه"><select id="fs"><option value="">كل الحالات</option>${NOTICE_STATUS.map((s) => `<option>${s}</option>`).join('')}</select></div><div id="list"></div></div>`;
  const draw = async () => {
    const rows = await api('/api/notices?' + qs({ q: $('#fq').value, status: $('#fs').value }));
    $('#list').innerHTML = table([
      { t: 'رقم الإعلان', f: (n) => `<b>${esc(n.notice_number || '-')}</b><br><span class="muted">${esc(n.notice_type || '')}</span>` },
      { t: 'المحضرين', k: 'bailiff_office' }, { t: 'الموكل', k: 'client_name' },
      { t: 'التسليم', f: (n) => shortDate(n.delivery_date), cls: 'hide-m' },
      { t: 'الجلسة', f: (n) => n.hearing_date ? `${shortDate(n.hearing_date)} ${n.status === 'لم يستلم' ? relDay(n.hearing_date) : ''}` : '-' },
      { t: 'المحكمة', k: 'court', cls: 'hide-m' }, { t: 'الحالة', f: (n) => statusTag(n.status) },
      { t: '', f: (n) => n.status === 'لم يستلم' ? `<button class="btn sm success" data-recv="${n.id}">✔ تم الاستلام</button>` : '' },
    ], rows, { onRow: (n) => (location.hash = '#/notices/' + n.id) });
    $$('[data-recv]').forEach((b) => b.onclick = () => safe(async () => { await api('/api/notices/' + b.dataset.recv, { method: 'PUT', body: { status: 'تم الاستلام' } }); toast('تم تسجيل الاستلام'); draw(); }));
  };
  $('#fq').oninput = draw; $('#fs').onchange = draw;
  $('#add').onclick = () => noticeForm().then((r) => r && draw());
  await draw();
});
route(/^#\/notices\/(\d+)$/, async (v, id) => {
  const n = await api('/api/notices/' + id);
  v.innerHTML = `<div class="page-head"><div><h1>📨 إعلان رقم ${esc(n.notice_number || '-')}</h1><div class="sub">${statusTag(n.status)} ${esc(n.notice_type || '')}</div></div>
    <div class="actions">${n.status === 'لم يستلم' ? '<button class="btn success" id="recv">✔ تم الاستلام</button>' : ''}<button class="btn" id="edit">✏️ تعديل</button><button class="btn danger" id="del">🗑️</button></div></div>
    <div class="card"><div class="kv">${[['الموكل', n.client_name], ['القضية', n.case_number ? n.case_number + (n.case_year ? '/' + n.case_year : '') : ''], ['دائرة المحضرين', n.bailiff_office], ['المحضر', n.bailiff_name], ['المعلن إليه', n.recipient], ['العنوان', n.recipient_address], ['تاريخ التسليم', shortDate(n.delivery_date)], ['تاريخ الجلسة', shortDate(n.hearing_date)], ['المحكمة', n.court], ['التذكير قبل الجلسة', (n.remind_days ?? 5) + ' أيام'], ['تاريخ الاستلام', n.received_date && shortDate(n.received_date)], ['النتيجة', n.result]].map(([a, b]) => `<div><b>${a}</b>${esc(b || '-')}</div>`).join('')}</div>
    ${n.reminders.length ? `<p class="muted">🔔 التذكيرات: ${n.reminders.map((r) => `${esc(r.remind_at)} ${r.sent ? '(أُرسل)' : ''}`).join(' · ')}</p>` : ''}${n.notes ? `<p>${esc(n.notes)}</p>` : ''}</div>
    <div class="card"><h3>📎 صورة الإعلان والمستندات</h3><div id="docs"></div></div>`;
  docsWidget($('#docs'), 'notice', id);
  $('#recv') && ($('#recv').onclick = () => safe(async () => { await api('/api/notices/' + id, { method: 'PUT', body: { status: 'تم الاستلام' } }); reload(); }));
  $('#edit').onclick = () => noticeForm(n).then((r) => r && reload());
  $('#del').onclick = async () => { if (await confirmBox('حذف الإعلان؟')) safe(async () => { await api('/api/notices/' + id, { method: 'DELETE' }); location.hash = '#/notices'; }); };
});

// ---------- المهام ----------
const taskForm = (t = {}) => formModal({ title: t.id ? 'تعديل مهمة' : 'مهمة جديدة', values: { status: 'جديدة', priority: 'عادية', ...t }, extraFoot: t.id ? `<button class="btn danger" style="margin-inline-start:auto" onclick="safe(async()=>{await api('/api/tasks/${t.id}',{method:'DELETE'});document.querySelectorAll('.modal-bg').forEach(m=>m.remove());reload()})">🗑️ حذف</button>` : '',
  fields: [{ k: 'title', label: 'المهمة', req: true, full: true }, { k: 'case_id', label: 'القضية', type: 'case', full: true }, { k: 'assigned_to', label: 'مسندة إلى', type: 'user' }, { k: 'due_date', label: 'موعد التنفيذ', type: 'date' }, { k: 'priority', label: 'الأولوية', type: 'select', options: ['عاجلة', 'عالية', 'عادية'], noEmpty: true }, { k: 'status', label: 'الحالة', type: 'select', options: ['جديدة', 'جارية', 'منتهية'], noEmpty: true }, { k: 'details', label: 'التفاصيل', type: 'textarea' }],
  onSave: (v) => api('/api/tasks' + (t.id ? '/' + t.id : ''), { method: t.id ? 'PUT' : 'POST', body: v }) });
route(/^#\/tasks$/, async (v) => {
  v.innerHTML = `<div class="page-head"><h1>✅ المهام</h1><div class="actions"><button class="btn primary" id="add">+ مهمة</button></div></div><div class="card"><div class="filters"><select id="fs"><option value="">الكل</option><option>جديدة</option><option>جارية</option><option>منتهية</option></select><label><input type="checkbox" id="fm"> مهامي فقط</label></div><div id="list"></div></div>`;
  const draw = async () => {
    const rows = await api('/api/tasks?' + qs({ status: $('#fs').value, mine: $('#fm').checked ? 1 : '' }));
    $('#list').innerHTML = table([{ t: 'المهمة', f: (t) => `<b>${esc(t.title)}</b>${t.details ? `<br><span class="muted">${esc(t.details.slice(0, 80))}</span>` : ''}` }, { t: 'القضية', f: (t) => t.case_number ? `${esc(t.case_number)} - ${esc(t.client_name || '')}` : '-' }, { t: 'المسؤول', k: 'assigned_name' }, { t: 'الموعد', f: (t) => t.due_date ? shortDate(t.due_date) + (t.status !== 'منتهية' ? ' ' + relDay(t.due_date) : '') : '-' }, { t: 'الأولوية', f: (t) => `<span class="tag ${t.priority === 'عاجلة' ? 'red' : t.priority === 'عالية' ? 'orange' : ''}">${esc(t.priority)}</span>` }, { t: 'الحالة', f: (t) => statusTag(t.status) }], rows, { onRow: (t) => taskForm(t).then((r) => r && draw()) });
  };
  $('#fs').onchange = draw; $('#fm').onchange = draw;
  $('#add').onclick = () => taskForm().then((r) => r && draw());
  await draw();
});
route(/^#\/my-tasks$/, async (v) => {
  const rows = await api('/api/my-tasks');
  v.innerHTML = `<div class="page-head"><h1>✅ مهامي</h1></div><div class="card">${table([{ t: 'المهمة', f: (t) => `<b>${esc(t.title)}</b><br><span class="muted">${esc(t.details || '')}</span>` }, { t: 'الموعد', f: (t) => shortDate(t.due_date) }, { t: 'الحالة', f: (t) => `<select data-t="${t.id}">${['جديدة', 'جارية', 'منتهية'].map((s) => `<option ${s === t.status ? 'selected' : ''}>${s}</option>`).join('')}</select>` }], rows)}</div>`;
  $$('[data-t]').forEach((s) => s.onchange = () => safe(async () => { await api(`/api/my-tasks/${s.dataset.t}/status`, { method: 'POST', body: { status: s.value } }); toast('تم'); }));
});

// ---------- الحسابات ----------
const financeForm = (f = {}) => formModal({ title: f.id ? 'تعديل حركة' : 'تسجيل حركة مالية', values: { tx_date: todayStr(), kind: 'income', ...f },
  extraFoot: f.id ? `<button class="btn danger" style="margin-inline-start:auto" onclick="safe(async()=>{await api('/api/finance/${f.id}',{method:'DELETE'});document.querySelectorAll('.modal-bg').forEach(m=>m.remove());reload()})">🗑️ حذف</button>` : '',
  fields: [{ k: 'kind', label: 'النوع', type: 'select', options: [['income', 'وارد (أتعاب / تحصيل)'], ['expense', 'مصروف']], noEmpty: true }, { k: 'category', label: 'البند', type: 'combo', options: [...INCOME_CATS, ...EXPENSE_CATS] }, { k: 'amount', label: 'المبلغ', type: 'number', req: true }, { k: 'tx_date', label: 'التاريخ', type: 'date', req: true }, { k: 'case_id', label: 'القضية', type: 'case', full: true }, { k: 'client_id', label: 'الموكل', type: 'client' }, { k: 'method', label: 'طريقة الدفع', type: 'combo', options: ['نقدي', 'تحويل بنكي', 'إنستاباي', 'فودافون كاش', 'شيك'] }, { k: 'receipt_no', label: 'رقم الإيصال' }, { k: 'notes', label: 'ملاحظات', type: 'textarea' }],
  onSave: (v) => api('/api/finance' + (f.id ? '/' + f.id : ''), { method: f.id ? 'PUT' : 'POST', body: v }) });
route(/^#\/finance$/, async (v) => {
  const m0 = todayStr().slice(0, 8) + '01';
  v.innerHTML = `<div class="page-head"><h1>💰 الأتعاب والحسابات</h1><div class="actions"><button class="btn success" id="inc">+ تحصيل أتعاب</button><button class="btn danger" id="exp">+ مصروف</button><button class="btn" onclick="print()">🖨️</button></div></div>
    <div class="card"><div class="filters"><label>من <input type="date" id="ff" value="${m0}"></label><label>إلى <input type="date" id="ft" value="${todayStr()}"></label><select id="fk"><option value="">الكل</option><option value="income">وارد</option><option value="expense">مصروف</option></select></div><div class="stats" id="sum"></div><div id="list"></div></div>`;
  const draw = async () => {
    const rows = await api('/api/finance?' + qs({ from: $('#ff').value, to: $('#ft').value, kind: $('#fk').value }));
    const inc = rows.filter((r) => r.kind === 'income').reduce((a, r) => a + r.amount, 0), ex = rows.filter((r) => r.kind === 'expense').reduce((a, r) => a + r.amount, 0);
    $('#sum').innerHTML = `<div class="stat" style="border-color:var(--green)"><div class="n" style="font-size:22px">${money(inc)}</div><div class="l">الوارد</div></div><div class="stat" style="border-color:var(--red)"><div class="n" style="font-size:22px">${money(ex)}</div><div class="l">المصروفات</div></div><div class="stat"><div class="n" style="font-size:22px">${money(inc - ex)}</div><div class="l">الصافي</div></div>`;
    $('#list').innerHTML = table([{ t: 'التاريخ', f: (f) => shortDate(f.tx_date) }, { t: 'النوع', f: (f) => f.kind === 'income' ? '<span class="tag green">وارد</span>' : '<span class="tag red">مصروف</span>' }, { t: 'البند', k: 'category' }, { t: 'المبلغ', f: (f) => `<b>${money(f.amount)}</b>` }, { t: 'الموكل', k: 'client_name' }, { t: 'القضية', k: 'case_number', cls: 'hide-m' }, { t: 'الطريقة', k: 'method', cls: 'hide-m' }, { t: 'إيصال', k: 'receipt_no', cls: 'hide-m' }], rows, { onRow: (f) => financeForm(f).then((r) => r && draw()) });
  };
  $('#ff').onchange = draw; $('#ft').onchange = draw; $('#fk').onchange = draw;
  $('#inc').onclick = () => financeForm({ kind: 'income', category: 'أتعاب' }).then((r) => r && draw());
  $('#exp').onclick = () => financeForm({ kind: 'expense' }).then((r) => r && draw());
  await draw();
});

// ---------- القوانين ----------
const LAW_FORM = [{ k: 'title', label: 'اسم القانون', req: true, full: true }, { k: 'law_number', label: 'رقم القانون' }, { k: 'law_year', label: 'السنة' }, { k: 'category', label: 'التصنيف', type: 'combo', options: ['دستوري', 'مدني', 'جنائي', 'أحوال شخصية', 'عمالي', 'إيجارات', 'تجاري', 'اقتصادي', 'إداري', 'ضرائب', 'عقاري', 'قضائي'] }, { k: 'status', label: 'الحالة', type: 'select', options: ['ساري', 'معدل', 'لم يبدأ سريانه', 'ملغي'] }, { k: 'last_amendment', label: 'آخر تعديل (رقم القانون والتاريخ)' }, { k: 'effective_note', label: 'ملاحظة السريان' }, { k: 'url', label: 'رابط المصدر الرسمي', type: 'url', full: true }, { k: 'summary', label: 'ملخص', type: 'textarea' }, { k: 'content', label: 'نص المواد (انسخه من الجريدة الرسمية / الوقائع المصرية)', type: 'textarea' }, { k: 'verified', label: 'تمت المراجعة على آخر تعديل؟', type: 'select', options: [['0', 'لا - يحتاج مراجعة'], ['1', 'نعم - تمت المراجعة']], noEmpty: true }];
const lawForm = (l = {}) => formModal({ title: l.id ? 'تعديل قانون' : 'إضافة قانون', fields: LAW_FORM, values: l, size: 'lg', onSave: (x) => api('/api/laws' + (l.id ? '/' + l.id : ''), { method: l.id ? 'PUT' : 'POST', body: x }) });
route(/^#\/laws$/, async (v) => {
  v.innerHTML = `<div class="page-head"><div><h1>📚 القوانين والتشريعات المصرية</h1><div class="sub">مكتبة قانونية يحدّثها المكتب. القائمة المبدئية فيها أسماء وأرقام القوانين الأساسية فقط بدون نصوص، وكل قانون عليه علامة "يحتاج مراجعة" لحد ما تراجعه على آخر تعديل من الجريدة الرسمية.</div></div><div class="actions">${can('laws_edit') ? '<button class="btn primary" id="add">+ إضافة قانون</button>' : ''}</div></div>
    <div class="card"><div class="filters"><input id="fq" placeholder="بحث في اسم القانون أو رقمه أو نص المواد"><select id="fc"><option value="">كل التصنيفات</option>${['دستوري', 'مدني', 'جنائي', 'أحوال شخصية', 'عمالي', 'إيجارات', 'تجاري', 'اقتصادي', 'إداري', 'ضرائب', 'عقاري', 'قضائي'].map((c) => `<option>${c}</option>`).join('')}</select></div><div id="list"></div>
    <p class="muted">مصادر مقترحة للنصوص المحدثة: الجريدة الرسمية والوقائع المصرية (الهيئة العامة لشؤون المطابع الأميرية)، بوابة محكمة النقض، موقع منشورات قانونية.</p></div>`;
  const draw = async () => {
    const rows = await api('/api/laws?' + qs({ q: $('#fq').value, category: $('#fc').value }));
    $('#list').innerHTML = table([{ t: 'القانون', f: (l) => `<b>${esc(l.title)}</b>${l.effective_note ? `<br><span class="muted">${esc(l.effective_note)}</span>` : ''}` }, { t: 'الرقم / السنة', f: (l) => `${esc(l.law_number)} لسنة ${esc(l.law_year)}` }, { t: 'التصنيف', k: 'category', cls: 'hide-m' }, { t: 'الحالة', f: (l) => statusTag(l.status) }, { t: 'المراجعة', f: (l) => l.verified ? '<span class="tag green">تمت المراجعة</span>' : '<span class="tag orange">يحتاج مراجعة</span>' }, { t: 'النص', f: (l) => l.content_len ? '📄' : '-' }, { t: '', f: (l) => l.url ? `<a class="btn sm" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">المصدر ↗</a>` : '' }], rows, { onRow: (l) => (location.hash = '#/laws/' + l.id) });
  };
  let t; $('#fq').oninput = () => { clearTimeout(t); t = setTimeout(draw, 250); }; $('#fc').onchange = draw;
  $('#add') && ($('#add').onclick = () => lawForm().then((r) => r && draw()));
  await draw();
});
route(/^#\/laws\/(\d+)$/, async (v, id) => {
  const l = await api('/api/laws/' + id);
  v.innerHTML = `<div class="page-head"><div><h1>📚 ${esc(l.title)}</h1><div class="sub">رقم ${esc(l.law_number)} لسنة ${esc(l.law_year)} ${statusTag(l.status)} ${l.verified ? '<span class="tag green">تمت المراجعة</span>' : '<span class="tag orange">يحتاج مراجعة</span>'} · آخر تحديث بالبرنامج ${shortDate(l.updated_at)}</div></div>
    <div class="actions">${l.url ? `<a class="btn" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">المصدر ↗</a>` : ''}${can('laws_edit') ? '<button class="btn" id="edit">✏️ تعديل / تحديث</button><button class="btn danger" id="del">🗑️</button>' : ''}</div></div>
    <div class="card">${l.last_amendment ? `<p><b>آخر تعديل:</b> ${esc(l.last_amendment)}</p>` : ''}${l.effective_note ? `<p><b>السريان:</b> ${esc(l.effective_note)}</p>` : ''}${l.summary ? `<p>${esc(l.summary)}</p>` : ''}
    <div style="white-space:pre-wrap;line-height:2">${esc(l.content) || '<div class="empty">لم يُضف نص المواد بعد. اضغط "تعديل" والصق النص من المصدر الرسمي.</div>'}</div></div>`;
  $('#edit') && ($('#edit').onclick = () => lawForm(l).then((r) => r && reload()));
  $('#del') && ($('#del').onclick = async () => { if (await confirmBox('حذف القانون من المكتبة؟')) { await api('/api/laws/' + id, { method: 'DELETE' }); location.hash = '#/laws'; } });
});

// ---------- الحضور بالموقع الجغرافي ----------
route(/^#\/attendance$/, async (v) => {
  const d = await api('/api/attendance/me');
  if (!d.employee) { v.innerHTML = `<div class="card empty">حسابك غير مربوط بملف موظف.<br>${can('employees') ? 'اربط الحساب من صفحة <a href="#/users">المستخدمين</a> أو أضف موظفاً من <a href="#/employees">الموظفين</a>.' : 'اطلب من مدير النظام ربط حسابك بملفك.'}</div>`; return; }
  const t = d.today || {};
  v.innerHTML = `<div class="page-head"><h1>📍 تسجيل الحضور والانصراف</h1></div>
    <div class="card attend-box"><div class="muted">${esc(d.employee.name)} · ${fmtDate(todayStr())}</div><div class="clock" id="clock"></div>
      <div class="muted">مواعيد العمل ${esc(d.work_start)} - ${esc(d.work_end)} · يجب أن تكون داخل نطاق ${d.radius} متر من المكتب</div>
      <div class="btns"><button class="btn lg success" id="in" ${t.check_in ? 'disabled' : ''}>✅ تسجيل حضور${t.check_in ? ' (' + esc(t.check_in) + ')' : ''}</button><button class="btn lg danger" id="out" ${!t.check_in || t.check_out ? 'disabled' : ''} style="background:#fff">🚪 تسجيل انصراف${t.check_out ? ' (' + esc(t.check_out) + ')' : ''}</button></div>
      <div id="geo" class="muted">${d.office_set ? '' : '<span class="tag red">لم يحدد المدير موقع المكتب بعد</span>'}</div></div>
    <div class="card"><h3>سجلي آخر 31 يوم</h3>${table([{ t: 'اليوم', f: (a) => fmtDate(a.work_date) }, { t: 'الحضور', f: (a) => esc(a.check_in || '-') + (a.check_in && a.check_in > d.work_start ? ' <span class="tag orange">متأخر</span>' : '') }, { t: 'الانصراف', f: (a) => esc(a.check_out || '-') }, { t: 'المسافة', f: (a) => a.in_distance != null ? Math.round(a.in_distance) + ' م' : (a.manual ? 'يدوي' : '-') }], d.history)}</div>`;
  const tick = () => { const c = $('#clock'); if (c) { c.textContent = new Date().toLocaleTimeString('ar-EG'); setTimeout(tick, 1000); } }; tick();
  const go = (type) => {
    if (!navigator.geolocation) return toast('الجهاز لا يدعم تحديد الموقع', true);
    if (!isSecureContext) return toast('تحديد الموقع يتطلب فتح البرنامج عبر https', true);
    $('#geo').textContent = '⏳ جاري تحديد موقعك بدقة...';
    navigator.geolocation.getCurrentPosition(async (p) => {
      $('#geo').textContent = `دقة الموقع: ${Math.round(p.coords.accuracy)} متر`;
      await safe(async () => { const r = await api('/api/attendance/check', { method: 'POST', body: { type, lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy } }); toast(`تم تسجيل ${type === 'in' ? 'الحضور' : 'الانصراف'} الساعة ${r.time} (على بعد ${r.distance} متر من المكتب)`); reload(); });
    }, (e) => { $('#geo').textContent = ''; toast(e.code === 1 ? 'برجاء السماح للبرنامج بالوصول لموقعك من إعدادات المتصفح' : 'تعذر تحديد الموقع، شغّل GPS وحاول مرة أخرى', true); }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  };
  $('#in').onclick = () => go('in'); $('#out').onclick = () => go('out');
});

// ---------- الموظفين ----------
const EMP_FORM = [{ k: 'name', label: 'الاسم', req: true, full: true }, { k: 'job_title', label: 'الوظيفة', type: 'combo', options: ['محامي', 'محامي تحت التمرين', 'سكرتارية', 'محاسب', 'مندوب / ساعي', 'مدير مكتب'] }, { k: 'national_id', label: 'الرقم القومي' }, { k: 'phone', label: 'الموبايل', type: 'tel' }, { k: 'email', label: 'البريد', type: 'email' }, { k: 'birth_date', label: 'تاريخ الميلاد', type: 'date' }, { k: 'hire_date', label: 'تاريخ التعيين', type: 'date' }, { k: 'salary', label: 'الراتب', type: 'number' }, { k: 'qualification', label: 'المؤهل' }, { k: 'syndicate_no', label: 'رقم القيد بالنقابة' }, { k: 'emergency_contact', label: 'رقم للطوارئ' }, { k: 'device_pin', label: 'كود الموظف في جهاز البصمة', hint: 'نفس الرقم المسجل للموظف على جهاز الحضور والانصراف' }, { k: 'active', label: 'الحالة', type: 'select', options: [['1', 'يعمل'], ['0', 'ترك العمل']], noEmpty: true }, { k: 'address', label: 'العنوان', full: true }, { k: 'notes', label: 'ملاحظات', type: 'textarea' }];
const empForm = (e = {}) => formModal({ title: e.id ? 'تعديل بيانات موظف' : 'إضافة موظف', fields: EMP_FORM, values: { active: 1, ...e }, onSave: (x) => api('/api/employees' + (e.id ? '/' + e.id : ''), { method: e.id ? 'PUT' : 'POST', body: x }) });
route(/^#\/employees$/, async (v) => {
  const rows = await api('/api/employees');
  v.innerHTML = `<div class="page-head"><h1>🧑‍💼 الموظفين</h1><div class="actions"><button class="btn primary" id="add">+ إضافة موظف</button></div></div><div class="card">${table([{ t: 'الاسم', f: (e) => `<b>${esc(e.name)}</b>${e.active ? '' : ' <span class="tag red">ترك العمل</span>'}` }, { t: 'الوظيفة', k: 'job_title' }, { t: 'الموبايل', k: 'phone' }, { t: 'حساب الدخول', f: (e) => e.username ? `<span class="tag green">${esc(e.username)}</span>` : '<span class="tag">لا يوجد</span>' }, { t: 'حضور اليوم', f: (e) => e.today_in ? `${esc(e.today_in)} - ${esc(e.today_out || '...')}` : '<span class="tag red">لم يحضر</span>' }], rows, { onRow: (e) => (location.hash = '#/employees/' + e.id) })}</div>`;
  $('#add').onclick = () => empForm().then((r) => r && (location.hash = '#/employees/' + r.id));
});
route(/^#\/employees\/(\d+)$/, async (v, id) => {
  const e = await api('/api/employees/' + id);
  v.innerHTML = `<div class="page-head"><div><h1>🧑‍💼 ${esc(e.name)}</h1><div class="sub">${esc(e.job_title || '')} ${e.user ? `· حساب: <b>${esc(e.user.username)}</b>` : ''}</div></div><div class="actions">${e.user ? '' : '<button class="btn gold" id="mkuser">🔐 إنشاء حساب دخول للحضور</button>'}<button class="btn" id="manual">🕒 حضور يدوي</button><button class="btn" id="edit">✏️ تعديل</button><button class="btn danger" id="del">🗑️</button></div></div>
    <div class="tabs"><button class="active" data-t="info">البيانات</button><button data-t="docs">الملفات والمرفقات</button><button data-t="att">سجل الحضور</button></div>
    <div data-p="info" class="card"><div class="kv">${[['الرقم القومي', e.national_id], ['الموبايل', e.phone], ['البريد', e.email], ['تاريخ الميلاد', e.birth_date && shortDate(e.birth_date)], ['تاريخ التعيين', e.hire_date && shortDate(e.hire_date)], ['الراتب', e.salary != null ? money(e.salary) : ''], ['المؤهل', e.qualification], ['رقم القيد', e.syndicate_no], ['كود البصمة', e.device_pin], ['الطوارئ', e.emergency_contact], ['العنوان', e.address]].map(([a, b]) => `<div><b>${a}</b>${esc(b || '-')}</div>`).join('')}</div>${e.notes ? `<p>${esc(e.notes)}</p>` : ''}</div>
    <div data-p="docs" class="card" hidden><div id="docs"></div></div>
    <div data-p="att" class="card" hidden>${table([{ t: 'اليوم', f: (a) => fmtDate(a.work_date) }, { t: 'حضور', k: 'check_in' }, { t: 'انصراف', k: 'check_out' }, { t: 'المسافة', f: (a) => a.in_distance != null ? Math.round(a.in_distance) + ' م' : '-' }, { t: 'المصدر', f: (a) => sourceTag(a) }, { t: 'الموقع', f: (a) => a.in_lat ? `<a target="_blank" rel="noopener" href="https://maps.google.com/?q=${a.in_lat},${a.in_lng}">خريطة</a>` : '' }, { t: 'ملاحظات', k: 'notes' }], e.attendance)}</div>`;
  tabs(v, { docs: () => docsWidget($('#docs'), 'employee', id) });
  $('#edit').onclick = () => empForm(e).then((r) => r && reload());
  $('#del').onclick = async () => { if (await confirmBox('حذف الموظف وملفاته وسجل حضوره؟')) safe(async () => { await api('/api/employees/' + id, { method: 'DELETE' }); location.hash = '#/employees'; }); };
  $('#manual').onclick = () => formModal({ title: 'تسجيل / تعديل حضور يدوي', size: 'sm', values: { work_date: todayStr() }, fields: [{ k: 'work_date', label: 'اليوم', type: 'date', req: true, full: true }, { k: 'check_in', label: 'الحضور', type: 'time' }, { k: 'check_out', label: 'الانصراف', type: 'time' }, { k: 'notes', label: 'السبب', type: 'textarea' }], onSave: (x) => api('/api/attendance/manual', { method: 'POST', body: { ...x, employee_id: +id } }) }).then((r) => r && reload());
  $('#mkuser') && ($('#mkuser').onclick = () => formModal({ title: 'إنشاء حساب دخول للموظف', size: 'sm', values: { name: e.name, role: 'employee' }, fields: [{ k: 'name', label: 'الاسم', full: true }, { k: 'username', label: 'اسم المستخدم', req: true, full: true }, { k: 'password', label: 'كلمة المرور', type: 'password', req: true, full: true }, { k: 'role', label: 'الصلاحية', type: 'select', options: Object.entries(ROLE_NAMES), noEmpty: true, full: true }], onSave: (x) => api('/api/users', { method: 'POST', body: { ...x, employee_id: +id } }) }).then((r) => r && reload()));
});
route(/^#\/attendance-log$/, async (v) => {
  const emps = await api('/api/employees');
  v.innerHTML = `<div class="page-head"><h1>🕒 سجل الحضور والانصراف</h1><div class="actions"><button class="btn gold" id="devs">🖐️ أجهزة البصمة</button><button class="btn" id="imp">📥 استيراد ملف من جهاز البصمة</button><button class="btn" onclick="print()">🖨️ طباعة</button></div></div><div class="card"><div class="filters"><label>من <input type="date" id="ff" value="${todayStr().slice(0, 8)}01"></label><label>إلى <input type="date" id="ft" value="${todayStr()}"></label><select id="fe"><option value="">كل الموظفين</option>${emps.map((e) => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select></div><div id="list"></div></div>`;
  const draw = async () => { const rows = await api('/api/attendance?' + qs({ from: $('#ff').value, to: $('#ft').value, employee_id: $('#fe').value })); $('#list').innerHTML = table([{ t: 'الموظف', k: 'employee_name' }, { t: 'اليوم', f: (a) => fmtDate(a.work_date) }, { t: 'حضور', k: 'check_in' }, { t: 'انصراف', k: 'check_out' }, { t: 'المصدر', f: (a) => sourceTag(a) }, { t: 'المسافة', f: (a) => a.in_distance != null ? Math.round(a.in_distance) + ' م' : '-', cls: 'hide-m' }, { t: 'ملاحظات', k: 'notes' }], rows); };
  $('#ff').onchange = draw; $('#ft').onchange = draw; $('#fe').onchange = draw; await draw();
  $('#imp').onclick = importPunches(draw);
  $('#devs').onclick = devicesModal;
});

const sourceTag = (a) => { const s = a.source || (a.manual ? 'manual' : 'gps'); const m = { gps: ['📍 موبايل', 'blue'], device: ['🖐️ جهاز بصمة', 'purple'], import: ['📥 ملف بصمة', 'purple'], manual: ['✍️ يدوي', 'orange'] }; const k = m[s] || (s.startsWith('gps+') ? ['📍+🖐️', 'green'] : [s, '']); return `<span class="tag ${k[1]}">${k[0]}</span>`; };
function importPunches(after) {
  return () => {
    const m = modal({ title: 'استيراد بصمات من ملف', body: `<p>صدّر سجل الحضور من جهاز البصمة (فلاشة USB أو برنامج الجهاز) كملف <b>CSV</b> أو <b>TXT</b> أو <b>attlog.dat</b>، ولو الملف Excel احفظه "Save As > CSV".</p>
      <p class="muted">البرنامج بيتعرف لوحده على عمود كود الموظف وعمود التاريخ والوقت. لازم كل موظف يكون له "كود البصمة" في ملفه. أول بصمة في اليوم تتحسب حضور، وآخر بصمة انصراف.</p>
      <div class="field"><input type="file" accept=".csv,.txt,.dat,.tsv" id="pf"></div><div id="pres"></div>`, foot: '<button class="btn primary" id="go">📥 استيراد</button>' });
    m.el.querySelector('#go').onclick = () => safe(async () => {
      const f = m.el.querySelector('#pf').files[0]; if (!f) return toast('اختر الملف أولاً', true);
      const r = await api('/api/attendance/import', { method: 'POST', body: { text: await f.text() } });
      m.el.querySelector('#pres').innerHTML = `<div class="card"><b>تم استيراد ${r.imported} سجل</b>${r.unknown.length ? `<p style="color:var(--red)">أكواد غير مربوطة بموظفين: ${r.unknown.map(esc).join('، ')}<br>أضف الكود في ملف الموظف وأعد الاستيراد.</p>` : ''}${r.skipped ? `<p class="muted">سطور تم تجاهلها: ${r.skipped}</p>` : ''}</div>`;
      after && after();
    });
  };
}
async function devicesModal() {
  modal({ title: '🖐️ أجهزة البصمة', size: 'lg', body: `
    <div class="card" style="background:#f8f9fc"><h3>البرنامج دلوقتي أونلاين</h3>
    <p style="line-height:2">الربط التلقائي المباشر بجهاز البصمة كان بيشتغل لما البرنامج على كمبيوتر المكتب. في النسخة الأونلاين استخدم الطريقة دي:</p>
    <ol style="line-height:2">
      <li>من جهاز البصمة صدّر سجل الحضور على فلاشة (USB ← Download ← Attendance)، أو من برنامج الجهاز على الكمبيوتر صدّره Excel/CSV.</li>
      <li>اضغط «📥 استيراد ملف من جهاز البصمة» واختار الملف.</li>
      <li>تأكد إن «كود البصمة» في ملف كل موظف نفس رقمه على الجهاز.</li>
    </ol>
    <p class="muted">أول بصمة في اليوم بتتسجل حضور، وآخر بصمة انصراف. وتقدر تستورد نفس الملف أكتر من مرة من غير تكرار.</p></div>` });
}

// ---------- التقارير ----------
async function drawSummary(el, from, to) {
  const r = await api('/api/reports/summary?' + qs({ from, to }));
  const bars = (arr) => { const mx = Math.max(1, ...arr.map((x) => x.n)); return arr.map((x) => `<div style="margin-bottom:8px"><div style="display:flex;justify-content:space-between"><span>${esc(x.label)}</span><b>${x.n}</b></div><div class="bar"><i style="width:${(x.n / mx) * 100}%"></i></div></div>`).join('') || '<div class="empty">لا توجد بيانات</div>'; };
  el.innerHTML = `<div class="grid g2"><div class="card"><h3>القضايا حسب الحالة</h3>${bars(r.cases_by_status)}</div><div class="card"><h3>القضايا حسب النوع</h3>${bars(r.cases_by_type)}</div></div>
    <div class="card"><h3>الإيرادات والمصروفات شهرياً <span class="muted">عدد الجلسات في الفترة: ${r.hearings_count}</span></h3>${table([{ t: 'الشهر', k: 'month' }, { t: 'الوارد', f: (x) => money(x.income) }, { t: 'المصروف', f: (x) => money(x.expense) }, { t: 'الصافي', f: (x) => `<b>${money(x.income - x.expense)}</b>` }], r.finance_by_month)}</div>
    <div class="card"><h3>أتعاب متبقية على الموكلين</h3>${table([{ t: 'الموكل', k: 'client_name' }, { t: 'القضية', f: (x) => esc((x.case_number || '#' + x.id) + (x.case_year ? '/' + x.case_year : '')) }, { t: 'المتفق', f: (x) => money(x.fees_agreed) }, { t: 'المدفوع', f: (x) => money(x.paid) }, { t: 'المتبقي', f: (x) => `<b style="color:var(--red)">${money(x.remaining)}</b>` }], r.fees_due, { onRow: (x) => (location.hash = '#/cases/' + x.id), empty: 'لا توجد أتعاب متأخرة' })}</div>
    ${r.attendance ? `<div class="card"><h3>ملخص حضور الموظفين</h3>${table([{ t: 'الموظف', k: 'name' }, { t: 'أيام الحضور', k: 'days' }, { t: 'مرات التأخير', k: 'late' }, { t: 'إجمالي الساعات', k: 'hours' }], r.attendance)}</div>` : ''}`;
}
const repCell = (c, x) => c.f === 'money' ? money(x[c.k]) : esc(x[c.k] ?? '');
function repTable(d, cols) {
  const body = d.rows.length ? `<div class="table-wrap"><table class="rep"><thead><tr><th>#</th>${cols.map((c) => `<th>${c.t}</th>`).join('')}</tr></thead><tbody>${d.rows.map((x, i) => `<tr><td class="muted">${i + 1}</td>${cols.map((c) => `<td>${repCell(c, x)}</td>`).join('')}</tr>`).join('')}</tbody>
    ${Object.keys(d.totals).length ? `<tfoot><tr><td></td>${cols.map((c) => `<td><b>${c.k in d.totals ? (c.f === 'money' ? money(d.totals[c.k]) : d.totals[c.k]) : ''}</b></td>`).join('')}</tr></tfoot>` : ''}</table></div>` : '<div class="empty">لا توجد بيانات في الفترة دي</div>';
  return `<div class="card rep-sec"><h3>${esc(d.title)} <span class="tag">${d.rows.length} سجل</span></h3>${body}</div>`;
}
function exportCSV(sections, name) {
  const q = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const lines = [];
  sections.forEach(({ d, cols }, i) => {
    if (sections.length > 1) { if (i) lines.push(''); lines.push(q('=== ' + d.title + ' (' + d.rows.length + ') ===')); }
    lines.push(cols.map((c) => q(c.t)).join(','));
    d.rows.forEach((x) => lines.push(cols.map((c) => q(x[c.k])).join(',')));
    if (Object.keys(d.totals).length) lines.push(cols.map((c, j) => q(c.k in d.totals ? d.totals[c.k] : j === 0 ? 'الإجمالي' : '')).join(','));
  });
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name + '.csv'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
route(/^#\/reports$/, async (v) => {
  const types = await api('/api/reports/types');
  const [clients, emps] = await Promise.all([
    can('clients') ? api('/api/clients').catch(() => []) : [],
    can('employees') ? api('/api/employees').catch(() => []) : []]);
  const y0 = todayStr().slice(0, 4) + '-01-01';
  v.innerHTML = `<div class="page-head"><h1>📊 التقارير</h1><div class="actions"><button class="btn" id="xls">📥 تصدير Excel</button><button class="btn primary" id="prn">🖨️ طباعة / PDF</button></div></div>
    <div class="card no-print">
      <div class="rep-types" id="rt">
        <button data-t="summary" class="on">📈 ملخص وإحصائيات</button>
        <button data-t="all">🗂️ تقرير شامل بالكل</button>
        ${types.map((t) => `<button data-t="${t.k}">${esc(t.t)}</button>`).join('')}
      </div>
      <div class="filters" style="margin-top:12px">
        <label>من <input type="date" id="ff" value="${y0}"></label>
        <label>إلى <input type="date" id="ft" value="${todayStr()}"></label>
        <button class="btn sm" data-p="month">الشهر ده</button><button class="btn sm" data-p="year">السنة دي</button><button class="btn sm" data-p="allt">كل الفترات</button>
        <label id="fcl">الموكل <select id="fc"><option value="">الكل</option>${clients.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></label>
        <label id="fkl">القضية <select id="fk"><option value="">الكل</option></select></label>
        <label id="fel">الموظف <select id="fe"><option value="">الكل</option>${emps.map((e) => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select></label>
        <label id="fsl">الحالة <select id="fs"><option value="">الكل</option></select></label>
      </div>
      <div id="colsBox" style="margin-top:10px"></div>
    </div>
    <div class="print-only"><h2 id="ph"></h2></div>
    <div id="rep"></div>`;
  let type = 'summary'; let sections = []; const hidden = {};
  const typeOf = (k) => types.find((t) => t.k === k);
  const show = (id, on) => { $('#' + id).style.display = on ? '' : 'none'; };
  const loadCases = async () => {
    const cid = $('#fc').value; const sel = $('#fk');
    if (!cid || !can('cases')) { sel.innerHTML = '<option value="">الكل</option>'; return; }
    const ks = await api('/api/cases?' + qs({ client_id: cid })).catch(() => []);
    sel.innerHTML = '<option value="">الكل</option>' + ks.map((k) => `<option value="${k.id}">${esc((k.case_number || '#' + k.id) + (k.case_year ? '/' + k.case_year : '') + ' ' + (k.subject || ''))}</option>`).join('');
  };
  const params = () => ({ from: $('#ff').value, to: $('#ft').value, client_id: $('#fc').value, case_id: $('#fk').value, employee_id: $('#fe').value, status: $('#fs').value });
  const draw = () => safe(async () => {
    const t = typeOf(type); const multi = type === 'all';
    show('fcl', clients.length && (multi || t?.client)); show('fkl', clients.length && (multi || t?.kase)); show('fel', emps.length && (multi || t?.emp)); show('fsl', !!t?.status);
    const from = $('#ff').value, to = $('#ft').value;
    const label = type === 'summary' ? 'ملخص وإحصائيات' : multi ? 'تقرير شامل' : t.t;
    $('#ph').textContent = `${S.settings.office_name || 'مكتب المحاماة'} - ${label}${from || to ? ' - من ' + (from || '...') + ' إلى ' + (to || '...') : ''}`;
    if (type === 'summary') { sections = []; $('#colsBox').innerHTML = ''; return drawSummary($('#rep'), from, to); }
    $('#rep').innerHTML = '<div class="empty">جاري التحميل…</div>';
    const p = params(); if (multi) delete p.status;
    const list = multi ? types : [t];
    const ds = await Promise.all(list.map((x) => api('/api/reports/data?' + qs({ ...p, type: x.k }))));
    if (!multi) {
      const d = ds[0]; const fs = $('#fs'); const cur = fs.value;
      fs.innerHTML = '<option value="">الكل</option>' + d.statuses.map((s) => `<option ${s === cur ? 'selected' : ''}>${esc(s)}</option>`).join('');
      hidden[type] = hidden[type] || {};
      $('#colsBox').innerHTML = `<div class="muted" style="margin-bottom:6px">الأعمدة اللي تظهر في التقرير:</div><div class="chips">${d.cols.map((c) => `<span class="chip ${hidden[type][c.k] ? '' : 'on'}" data-c="${c.k}">${c.t}</span>`).join('')}</div>`;
      $('#colsBox').querySelectorAll('[data-c]').forEach((ch) => ch.onclick = () => { hidden[type][ch.dataset.c] = !hidden[type][ch.dataset.c]; draw(); });
    } else $('#colsBox').innerHTML = '';
    sections = ds.map((d) => ({ d, cols: d.cols.filter((c) => !(hidden[d.type] || {})[c.k]) }));
    const total = ds.reduce((s, d) => s + d.rows.length, 0);
    $('#rep').innerHTML = (multi ? `<div class="card"><h3>ملخص التقرير الشامل</h3><div class="grid g4">${ds.map((d) => `<div class="stat"><div class="n">${d.rows.length}</div><div class="l">${esc(d.title)}</div></div>`).join('')}</div><p class="muted">إجمالي السجلات: ${total}</p></div>` : '')
      + sections.filter(({ d }) => !multi || d.rows.length).map(({ d, cols }) => repTable(d, cols)).join('');
  });
  $('#rt').querySelectorAll('button').forEach((b) => b.onclick = () => { $('#rt .on')?.classList.remove('on'); b.classList.add('on'); type = b.dataset.t; $('#fs').value = ''; draw(); });
  v.querySelectorAll('[data-p]').forEach((b) => b.onclick = () => {
    const d = todayStr();
    if (b.dataset.p === 'month') { $('#ff').value = d.slice(0, 8) + '01'; $('#ft').value = d; }
    if (b.dataset.p === 'year') { $('#ff').value = d.slice(0, 4) + '-01-01'; $('#ft').value = d; }
    if (b.dataset.p === 'allt') { $('#ff').value = ''; $('#ft').value = ''; }
    draw();
  });
  ['#ff', '#ft', '#fk', '#fe', '#fs'].forEach((s) => $(s).onchange = draw);
  $('#fc').onchange = async () => { await loadCases(); draw(); };
  $('#prn').onclick = () => print();
  $('#xls').onclick = () => {
    if (!sections.length) return toast('اختار نوع تقرير (مش الملخص) علشان تصدّره Excel');
    exportCSV(sections, 'تقرير-' + (type === 'all' ? 'شامل' : typeOf(type).t) + '-' + todayStr());
  };
  draw();
});

// ---------- المستخدمين ----------
route(/^#\/users$/, async (v) => {
  const [rows, emps] = await Promise.all([api('/api/users'), api('/api/employees')]);
  const fields = (isNew) => [{ k: 'name', label: 'الاسم', req: true, full: true }, ...(isNew ? [{ k: 'username', label: 'اسم المستخدم (بالإنجليزي)', req: true }] : []), { k: 'password', label: isNew ? 'كلمة المرور' : 'كلمة مرور جديدة (اتركها فارغة لعدم التغيير)', type: 'password', req: isNew }, { k: 'role', label: 'الصلاحية', type: 'select', options: Object.entries(ROLE_NAMES), noEmpty: true }, { k: 'employee_id', label: 'ربط بملف موظف (للحضور بالموقع)', type: 'select', options: emps.map((e) => [e.id, e.name]) }, ...(isNew ? [] : [{ k: 'active', label: 'الحالة', type: 'select', options: [['1', 'مفعل'], ['0', 'موقوف']], noEmpty: true }])];
  v.innerHTML = `<div class="page-head"><h1>🔐 المستخدمين والصلاحيات</h1><div class="actions"><button class="btn primary" id="add">+ مستخدم</button></div></div>
    <div class="card">${table([{ t: 'الاسم', k: 'name' }, { t: 'اسم المستخدم', k: 'username' }, { t: 'الصلاحية', f: (u) => `<span class="tag gold">${ROLE_NAMES[u.role]}</span>` }, { t: 'الموظف المرتبط', k: 'employee_name' }, { t: 'الحالة', f: (u) => u.active ? '<span class="tag green">مفعل</span>' : '<span class="tag red">موقوف</span>' }], rows, { onRow: (u) => formModal({ title: 'تعديل مستخدم', fields: fields(false), values: u, onSave: (x) => { if (!x.password) delete x.password; return api('/api/users/' + u.id, { method: 'PUT', body: x }); } }).then((r) => r && reload()) })}</div>
    <div class="card"><h3>الصلاحيات</h3><ul class="muted" style="line-height:2"><li><b>مدير:</b> كل شيء، بما فيه الموظفين والرواتب والإعدادات والمستخدمين والنسخ الاحتياطي.</li><li><b>محامي:</b> الموكلين والقضايا والجلسات والإعلانات والمستندات والحسابات والمهام وتعديل القوانين.</li><li><b>سكرتارية:</b> مثل المحامي ماعدا تعديل مكتبة القوانين.</li><li><b>موظف:</b> تسجيل الحضور والانصراف بالموقع، ومهامه فقط، وقراءة القوانين. لا يرى بيانات الموكلين أو المستندات.</li></ul></div>`;
  $('#add').onclick = () => formModal({ title: 'مستخدم جديد', fields: fields(true), values: { role: 'lawyer' }, onSave: (x) => api('/api/users', { method: 'POST', body: x }) }).then((r) => r && reload());
});

// ---------- إعدادات الاتصال ----------
route(/^#\/network$/, async (v) => {
  const n = await api('/api/network');
  const urls = [];
  const ports = [n.port, ...n.extra_ports];
  ports.forEach((p) => urls.push({ u: `http://localhost:${p}`, d: 'على نفس الكمبيوتر' }));
  ports.forEach((p) => urls.push({ u: `http://${n.hostname}:${p}`, d: 'باسم الكمبيوتر (من شبكة المكتب)' }));
  const ips = n.bind_ip === 'all' ? n.nics.map((x) => x.ip) : [n.bind_ip];
  ips.forEach((ip) => ports.forEach((p) => urls.push({ u: `http://${ip}:${p}`, d: 'من أي جهاز على شبكة المكتب' })));
  if (n.online) urls.push({ u: `https://${n.online}`, d: 'اللينك الأونلاين (من أي مكان)' });
  n.links.forEach((l) => urls.push({ u: l, d: 'لينك إضافي' }));
  const ipOpts = [['all', 'كل عناوين الكمبيوتر (مُستحسن)'], ...n.nics.map((x) => [x.ip, `${x.ip}  (${x.name})`])];
  if (n.bind_ip !== 'all' && !n.nics.some((x) => x.ip === n.bind_ip)) ipOpts.push([n.bind_ip, n.bind_ip + ' (مش موجود حالياً)']);
  const nic0 = n.nics[0] || {};
  const gw = nic0.ip ? nic0.ip.split('.').slice(0, 3).join('.') + '.1' : '';
  v.innerHTML = `<div class="page-head"><h1>🌐 إعدادات الاتصال</h1></div>
    <div class="card"><h3>العناوين اللي البرنامج شغال عليها دلوقتي</h3>
      ${table([{ t: 'العنوان', f: (x) => `<a href="${esc(x.u)}" target="_blank" dir="ltr">${esc(x.u)}</a>` }, { t: 'تستخدمه منين', k: 'd' }, { t: '', f: (x) => `<button class="btn sm" data-copy="${esc(x.u)}">نسخ</button>` }], urls)}
      <p class="muted">تسجيل الحضور بالموقع (GPS) وإشعارات الموبايل بيشتغلوا من اللينك الأونلاين (https) أو من نفس الكمبيوتر بس.</p>
    </div>
    <div class="grid g2">
    <div class="card"><h3>🔌 البورت والـ IP</h3>
      <div class="form-grid">
        ${fieldHTML({ k: 'port', label: 'البورت الأساسي', type: 'number' }, n.saved_port)}
        ${fieldHTML({ k: 'extra_ports', label: 'بورتات إضافية (افصل بينهم بفاصلة، مثال: 8080, 8000)' }, n.extra_ports.join(', '))}
        <div class="field full"><label>الـ IP اللي البرنامج يشتغل عليه</label><select id="bind">${ipOpts.map(([a, b]) => `<option value="${esc(a)}" ${a === n.bind_ip ? 'selected' : ''}>${esc(b)}</option>`).join('')}<option value="custom">IP تاني أكتبه بنفسي…</option></select>
          <input id="bindc" placeholder="مثال: 192.168.1.50" style="display:none;margin-top:6px" dir="ltr"></div>
      </div>
      <p class="muted">«كل العناوين» معناها البرنامج يفتح على أي IP الكمبيوتر ياخده. لو اخترت IP معين، لازم الكمبيوتر يكون واخده فعلاً (شوف «تثبيت IP للكمبيوتر» تحت).</p>
    </div>
    <div class="card"><h3>🔗 اللينكات</h3>
      <div class="form-grid">
        ${fieldHTML({ k: 'online', label: 'اللينك الأونلاين (ngrok) - مثال: name.ngrok-free.dev', full: true }, n.online)}
        <div class="field full"><label>Authtoken جديد لـ ngrok (سيبه فاضي لو مش هتغيّر الحساب)</label><input id="tok" type="password" autocomplete="off" dir="ltr"></div>
        <div class="field full"><label>لينكات إضافية (كل لينك في سطر) - مثلاً دومين خاص بيك</label><textarea id="links" rows="3" dir="ltr">${esc(n.links.join('\n'))}</textarea></div>
      </div>
      <p class="muted">اللينك الأونلاين هو اللي البرنامج بيشغّله لوحده. اللينكات الإضافية بتتسجل هنا وتظهر في الجدول فوق (لو عندك دومين موجّه للكمبيوتر).</p>
    </div></div>
    <div class="actions" style="margin-bottom:18px"><button class="btn primary" id="save">💾 حفظ وإعادة تشغيل البرنامج</button></div>
    <div class="card"><h3>🖥️ تثبيت IP للكمبيوتر (Static IP)</h3>
      <p class="muted">البرنامج هيجهزلك ملف صغير، شغّله دبل كليك ووافق على «Yes»، وهو يثبّت الـ IP ويفتح البورتات في الجدار الناري. لو حاجة باظت، الزرار التاني بيرجّع الشبكة تلقائي زي ما كانت.</p>
      <div class="form-grid">
        <div class="field"><label>كارت الشبكة</label><select id="nic">${n.nics.map((x) => `<option value="${esc(x.name)}">${esc(x.name)} - ${esc(x.ip)}</option>`).join('')}</select></div>
        <div class="field"><label>الـ IP الجديد</label><input id="sip" dir="ltr" value="${esc(nic0.ip || '')}"></div>
        <div class="field"><label>Subnet Mask</label><input id="smask" dir="ltr" value="${esc(nic0.mask || '255.255.255.0')}"></div>
        <div class="field"><label>Gateway (عنوان الراوتر)</label><input id="sgw" dir="ltr" value="${esc(gw)}"></div>
        <div class="field"><label>DNS</label><input id="sdns" dir="ltr" value="8.8.8.8"></div>
        <div class="field"><label>DNS بديل</label><input id="sdns2" dir="ltr" value="1.1.1.1"></div>
      </div>
      <div class="actions"><button class="btn primary" id="gstatic">⬇️ ملف تثبيت الـ IP</button><button class="btn" id="gdhcp">↩️ ملف الرجوع للتلقائي</button><button class="btn" id="gfw">🛡️ ملف فتح البورتات فقط</button></div>
      <p class="muted">نصيحة: الأسهل والأضمن إنك تعمل «حجز IP» (DHCP Reservation) للكمبيوتر من صفحة الراوتر، فيفضل ثابت من غير ما تغيّر حاجة في ويندوز.</p>
    </div>`;
  v.querySelectorAll('[data-copy]').forEach((b) => b.onclick = () => { navigator.clipboard?.writeText(b.dataset.copy); toast('اتنسخ'); });
  $('#bind').onchange = () => { $('#bindc').style.display = $('#bind').value === 'custom' ? '' : 'none'; };
  const nicSel = $('#nic');
  if (nicSel) nicSel.onchange = () => { const x = n.nics.find((i) => i.name === nicSel.value); if (x) { $('#sip').value = x.ip; $('#smask').value = x.mask; $('#sgw').value = x.ip.split('.').slice(0, 3).join('.') + '.1'; } };
  const dl = (kind, extra = {}) => { const a = document.createElement('a'); a.href = '/api/network/script?' + qs({ kind, adapter: nicSel?.value, ...extra }); a.download = ''; document.body.appendChild(a); a.click(); a.remove(); };
  $('#gstatic').onclick = () => { if (!n.nics.length) return toast('مفيش كارت شبكة متوصل', true); dl('static', { ip: $('#sip').value.trim(), mask: $('#smask').value.trim(), gateway: $('#sgw').value.trim(), dns: $('#sdns').value.trim(), dns2: $('#sdns2').value.trim() }); };
  $('#gdhcp').onclick = () => { if (!n.nics.length) return toast('مفيش كارت شبكة متوصل', true); dl('dhcp'); };
  $('#gfw').onclick = () => dl('firewall');
  $('#save').onclick = () => safe(async () => {
    const bind = $('#bind').value === 'custom' ? $('#bindc').value.trim() : $('#bind').value;
    const port = +v.querySelector('[name=port]').value;
    const body = { port, extra_ports: v.querySelector('[name=extra_ports]').value, bind_ip: bind, online: v.querySelector('[name=online]').value, links: $('#links').value, ngrok_token: $('#tok').value };
    if (!confirm('هيتم حفظ الإعدادات وإعادة تشغيل البرنامج (حوالي 10 ثواني). كمّل؟')) return;
    const r = await api('/api/network', { method: 'PUT', body });
    if (!r.restart) return toast('اتحفظ. اقفل البرنامج وافتحه تاني علشان الإعدادات تتطبق.');
    const target = location.hostname === 'localhost' || location.hostname === '127.0.0.1' ? `${location.protocol}//${location.hostname}:${r.port}/#/network` : location.href;
    v.innerHTML = `<div class="card" style="text-align:center;padding:40px"><h3>⏳ البرنامج بيعيد التشغيل…</h3><p class="muted">لو الصفحة ما رجعتش لوحدها افتح: <a href="${esc(target)}" dir="ltr">${esc(target)}</a></p></div>`;
    for (let i = 0; i < 30; i++) {
      await new Promise((ok) => setTimeout(ok, 2000));
      try { const u = target.replace(/#.*$/, '') + 'manifest.webmanifest'; const same = new URL(u).origin === location.origin; const res = await fetch(u, { cache: 'no-store', mode: same ? 'same-origin' : 'no-cors' }); if (!same || res.ok) { if (target === location.href) location.reload(); else location.href = target; return; } } catch {}
    }
  });
});

// ---------- الإعدادات ----------
route(/^#\/settings$/, async (v) => {
  const s = await api('/api/settings');
  v.innerHTML = `<div class="page-head"><h1>⚙️ الإعدادات</h1></div>
  <div class="grid g2">
    <div class="card"><h3>بيانات المكتب والتذكيرات</h3><form id="f1">
      ${fieldHTML({ k: 'office_name', label: 'اسم المكتب', full: true }, s.office_name)}
      ${fieldHTML({ k: 'hearing_reminder_days', label: 'مواعيد التذكير الافتراضية لكل جلسة جديدة', type: 'days', hint: 'يمكنك تغييرها لكل جلسة على حدة' }, s.hearing_reminder_days)}
      ${fieldHTML({ k: 'reminder_hour', label: 'ساعة إرسال التذكيرات', type: 'time' }, s.reminder_hour)}
      ${fieldHTML({ k: 'notice_reminder_days', label: 'التذكير باستلام إعلان الجلسة قبلها بـ (أيام)', type: 'number' }, s.notice_reminder_days)}
      ${fieldHTML({ k: 'currency', label: 'العملة' }, s.currency)}
    </form></div>
    <div class="card"><h3>📍 موقع المكتب ونطاق الحضور</h3><form id="f2">
      ${fieldHTML({ k: 'office_lat', label: 'خط العرض (Latitude)' }, s.office_lat)}
      ${fieldHTML({ k: 'office_lng', label: 'خط الطول (Longitude)' }, s.office_lng)}
      ${fieldHTML({ k: 'attendance_radius', label: 'المسافة المسموح بها للحضور (بالمتر)', type: 'number', hint: 'مثلاً 50 أو 100 متر حول المكتب' }, s.attendance_radius)}
      ${fieldHTML({ k: 'work_start', label: 'بداية الدوام', type: 'time' }, s.work_start)}
      ${fieldHTML({ k: 'work_end', label: 'نهاية الدوام', type: 'time' }, s.work_end)}
    </form>
    <button class="btn gold" id="here">📍 استخدم موقعي الحالي كموقع المكتب</button> ${s.office_lat ? `<a class="btn" target="_blank" rel="noopener" href="https://maps.google.com/?q=${esc(s.office_lat)},${esc(s.office_lng)}">عرض على الخريطة</a>` : ''}
    <p class="hint">افتح هذه الصفحة من الموبايل وأنت داخل المكتب واضغط الزر، أو انسخ الإحداثيات من خرائط جوجل (اضغط مطولاً على المكان).</p></div>
  </div>
  <div class="actions" style="margin-bottom:18px"><button class="btn primary" id="save">💾 حفظ الإعدادات</button></div>
  <div class="grid g2">
    <div class="card"><h3>🔔 إشعارات هذا الجهاز</h3><p class="muted">فعّل الإشعارات على كل موبايل أو كمبيوتر علشان التذكيرات تظهرلك كإشعار وانت فاتح البرنامج. والتذكيرات كمان بتتسجل في 🔔 حتى لو البرنامج مقفول.</p><button class="btn primary" id="push">تفعيل الإشعارات على هذا الجهاز</button> <button class="btn" id="ptest">إرسال إشعار تجريبي</button></div>
    <div class="card"><h3>💾 النسخ الاحتياطي وسجل النشاط</h3><p class="muted">البيانات محفوظة أونلاين على Supabase. نزّل نسخة من كل البيانات على جهازك كل فترة للاحتياط.</p><button class="btn" id="bk">⬇️ تحميل نسخة احتياطية</button> <button class="btn" id="act">📜 سجل النشاط</button></div>
    <div class="card"><h3>📂 نقل المستندات القديمة</h3><p class="muted">لو نقلت بياناتك من البرنامج القديم: افتح هنا فولدر <b>Documents\\LawOffice\\data\\uploads</b> واختار كل الملفات اللي فيه (Ctrl+A)، والبرنامج هيرفعها ويربطها بمكانها.</p><label class="btn">📤 اختيار ملفات المستندات القديمة<input type="file" id="olddocs" multiple hidden></label><div id="oldprog" class="muted"></div></div>
  </div>`;
  bindDays(v);
  $('#here').onclick = () => navigator.geolocation.getCurrentPosition((p) => { $('[name=office_lat]').value = p.coords.latitude.toFixed(6); $('[name=office_lng]').value = p.coords.longitude.toFixed(6); toast(`تم تحديد الموقع (دقة ${Math.round(p.coords.accuracy)} م). اضغط حفظ`); }, () => toast('تعذر تحديد الموقع', true), { enableHighAccuracy: true, timeout: 20000 });
  $('#save').onclick = () => safe(async () => {
    const data = { ...readForm($('#f1'), [{ k: 'office_name' }, { k: 'reminder_hour' }, { k: 'notice_reminder_days' }, { k: 'currency' }]), ...readForm($('#f2'), [{ k: 'office_lat' }, { k: 'office_lng' }, { k: 'attendance_radius' }, { k: 'work_start' }, { k: 'work_end' }]) };
    data.hearing_reminder_days = $$('[data-days="hearing_reminder_days"] .chip.on').map((c) => c.dataset.d).join(',');
    await api('/api/settings', { method: 'PUT', body: data }); Object.assign(S.settings, data); toast('تم حفظ الإعدادات');
  });
  $('#push').onclick = () => safe(async () => { await enablePush(); toast('تم تفعيل الإشعارات على هذا الجهاز'); });
  $('#ptest').onclick = () => safe(async () => { await api('/api/push/test', { method: 'POST' }); toast('تم الإرسال'); setTimeout(pollNotifications, 1000); });
  $('#bk').onclick = () => safe(async () => { toast('جاري تجهيز النسخة...'); await downloadBackup(); });
  $('#olddocs').onchange = (e) => safe(async () => {
    const files = [...e.target.files]; if (!files.length) return;
    $('#oldprog').textContent = 'جاري الرفع...';
    const r = await importOldDocs(files, (d, n) => ($('#oldprog').textContent = `تم رفع ${d} من ${n}`));
    $('#oldprog').textContent = `تم رفع ${r.done} مستند${r.remaining > 0 ? ` - باقي ${r.remaining} مستند ملقتش ملفاتهم` : ' ✔'}`;
  });
  $('#act').onclick = async () => { const rows = await api('/api/activity'); modal({ title: 'سجل النشاط', size: 'lg', body: table([{ t: 'الوقت', k: 'created_at' }, { t: 'المستخدم', k: 'user_name' }, { t: 'العملية', k: 'action' }, { t: 'القسم', k: 'entity' }, { t: 'رقم', k: 'entity_id' }, { t: 'تفاصيل', k: 'details' }], rows) }); };
});

// ---------- الإشعارات ----------
route(/^#\/notifications$/, async (v) => {
  const r = await api('/api/notifications');
  v.innerHTML = `<div class="page-head"><h1>🔔 الإشعارات والتذكيرات</h1><div class="actions"><button class="btn" id="all">تعليم الكل كمقروء</button><button class="btn primary" id="push">تفعيل الإشعارات على هذا الجهاز</button></div></div>
    <div class="card">${r.items.map((n) => `<div class="notif ${n.is_read ? '' : 'unread'}" data-id="${n.id}" data-link="${esc(n.link || '')}"><b>${esc(n.title)}</b>${esc(n.body)}<div class="muted">${esc(n.created_at)}</div></div>`).join('') || '<div class="empty">لا توجد إشعارات</div>'}</div>`;
  $$('.notif').forEach((el) => el.onclick = async () => { await api('/api/notifications/read', { method: 'POST', body: { ids: [+el.dataset.id] } }); pollNotifications(); if (el.dataset.link) location.hash = el.dataset.link; else reload(); });
  $('#all').onclick = async () => { await api('/api/notifications/read', { method: 'POST', body: {} }); pollNotifications(); reload(); };
  $('#push').onclick = () => safe(async () => { await enablePush(); toast('تم تفعيل الإشعارات'); });
});

// ---------- تسجيل الدخول والتشغيل ----------
function renderLogin() {
  $('#app').innerHTML = `<div class="login-wrap"><form class="login-card" id="lf"><img src="./icons/icon-192.png" alt=""><h1>برنامج إدارة مكتب المحاماة</h1><p>سجّل الدخول للمتابعة</p>
    <div class="field"><label>اسم المستخدم</label><input name="username" autocomplete="username" required></div>
    <div class="field"><label>كلمة المرور</label><input name="password" type="password" autocomplete="current-password" required></div>
    <button class="btn primary lg" style="width:100%;justify-content:center">دخول</button></form></div>`;
  $('#lf').onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    await safe(async () => { await api('/api/login', { method: 'POST', body: { username: f.get('username'), password: f.get('password') } }); await boot(); });
  };
}
// ===== صفحة شرح البرنامج =====
const HELP = [
  { i: '🚀', c: '#10b981', t: 'البداية السريعة', b: `
    <ol>
      <li>ادخل باسم المستخدم <b>admin</b> وكلمة المرور، وغيّر كلمة المرور فوراً من «المستخدمين».</li>
      <li>من «الإعدادات» اكتب اسم المكتب، وحدد موقع المكتب على الخريطة ونطاق الحضور بالمتر، ومواعيد التذكير الافتراضية.</li>
      <li>أضف الموكلين، ثم القضايا واربط كل قضية بموكلها، ثم الجلسات.</li>
      <li>فعّل الإشعارات من زر 🔔 أعلى الصفحة علشان التذكيرات توصلك.</li>
    </ol>` },
  { i: '☁️', c: '#0369a1', t: 'البرنامج أونلاين', b: `
    <p>البرنامج شغال على الإنترنت 24 ساعة، من أي كمبيوتر أو موبايل، ومن غير ما كمبيوتر المكتب يكون شغال.</p>
    <p>البيانات محفوظة في قاعدة بيانات Supabase، والمستندات في مخزن خاص بيفتح بس للمستخدمين اللي ليهم صلاحية، وبرابط مؤقت لمدة دقيقتين.</p>
    <p class="tip">على الموبايل: افتح اللينك من Chrome واختار «إضافة إلى الشاشة الرئيسية» علشان يبقى زي التطبيق.</p>` },
  { i: '🏠', c: '#0ea5e9', t: 'الرئيسية', b: `
    <p>ملخص يومك: جلسات اليوم وبكرة، الإعلانات اللي لازم تستلمها، المهام المتأخرة، وأرقام سريعة عن القضايا والموكلين والأتعاب.</p>
    <p>خانة البحث فوق بتدور في الموكلين والقضايا والجلسات مرة واحدة.</p>` },
  { i: '👥', c: '#6366f1', t: 'الموكلين', b: `
    <p>اضغط «إضافة موكل» واكتب البيانات (الاسم، الرقم القومي، التليفون، العنوان، رقم التوكيل…).</p>
    <p>اختار نوع الموكل: <b>ثابت</b> (موكل دائم للمكتب) أو <b>متغير</b> (لقضية بعينها).</p>
    <p>من صفحة الموكل تشوف كل قضاياه ومستنداته وأتعابه في مكان واحد.</p>` },
  { i: '⚖️', c: '#8b5cf6', t: 'القضايا', b: `
    <p>سجل القضية برقمها وسنتها والمحكمة والدائرة ونوعها وصفة الموكل والخصم، واختار الموكل من القائمة.</p>
    <p>صفحة القضية فيها تبويبات: الجلسات، الإعلانات، المستندات، الأتعاب، المهام.</p>` },
  { i: '📅', c: '#ec4899', t: 'الجلسات والتأجيل', b: `
    <p>أضف الجلسة بتاريخها، واختار أيام التذكير (مثلاً قبلها بأسبوع وقبلها بيومين) أو اكتب أي عدد أيام تحبه.</p>
    <p>بعد الجلسة اضغط «القرار»، واكتب قرار الجلسة. ولو اتأجلت اكتب تاريخ الجلسة الجديدة، والبرنامج هيعمل الجلسة الجاية وتذكيراتها لوحده.</p>
    <p>«رول الجلسات» بيطبع جلسات يوم معين مرتبة بالمحكمة.</p>` },
  { i: '🔔', c: '#f43f5e', t: 'التذكيرات والإشعارات', b: `
    <p>التذكير بيوصل في الساعة اللي حددتها في الإعدادات، يوم كل ميعاد اخترته قبل الجلسة أو الإعلان.</p>
    <p>على الكمبيوتر أو الموبايل من المتصفح: اضغط 🔔 ووافق على الإشعارات. وفي تطبيق الأندرويد الإشعارات شغالة لوحدها كل ربع ساعة تقريباً.</p>
    <p class="tip">لو أضفت جلسة قريبة وكل مواعيد التذكير فاتت، البرنامج بيبعتلك تذكير فوري.</p>` },
  { i: '🗓️', c: '#f97316', t: 'الأجندة', b: `
    <p>نتيجة شهرية فيها كل الجلسات والإعلانات والمواعيد. اضغط على أي يوم تشوف تفاصيله.</p>` },
  { i: '📨', c: '#14b8a6', t: 'الإعلانات والمحضرين', b: `
    <p>سجل رقم الإعلان وقلم المحضرين (الدائرة) وتاريخ التسليم وتاريخ الجلسة والمحكمة.</p>
    <p>التذكير الافتراضي لاستلام الإعلان قبل الجلسة بـ 5 أيام، وتقدر تغيّره لكل إعلان أو من الإعدادات.</p>
    <p>لما تستلم الإعلان غيّر حالته لـ «تم الاستلام» علشان التذكير يقف.</p>` },
  { i: '📎', c: '#64748b', t: 'المستندات والصور', b: `
    <p>ارفع المستندات من صفحة الموكل أو القضية. الملفات محفوظة على كمبيوتر المكتب بأسماء عشوائية، ومش بتتفتح إلا من جوه البرنامج لحد مسجّل دخول وعنده صلاحية.</p>
    <p class="tip">الرابط بتاع المستند لو اتبعت لحد برّه البرنامج مش هيفتح معاه.</p>` },
  { i: '✅', c: '#22c55e', t: 'المهام', b: `
    <p>وزّع المهام على المحامين والموظفين بميعاد تسليم. كل موظف يشوف مهامه في «مهامي» ويقفلها لما يخلص.</p>` },
  { i: '💰', c: '#eab308', t: 'الأتعاب والمصروفات', b: `
    <p>سجّل الأتعاب المتفق عليها والمدفوع والمصروفات لكل قضية أو موكل، والبرنامج بيحسب المتبقي.</p>` },
  { i: '📚', c: '#a855f7', t: 'القوانين', b: `
    <p>قائمة بأهم القوانين المصرية بأرقامها وسنواتها ورابط للبحث عن النص. تقدر تضيف وتعدّل وتكتب ملاحظاتك.</p>
    <p class="tip">راجع دايماً آخر تعديل للنص من المصدر الرسمي قبل الاستخدام في مذكرة.</p>` },
  { i: '📍', c: '#06b6d4', t: 'الحضور بالموقع (GPS)', b: `
    <p>الموظف يفتح «حضوري» من موبايله ويضغط «تسجيل حضور» أو «انصراف». البرنامج بيقيس بعده عن المكتب ويرفض لو أبعد من المسافة المحددة في الإعدادات.</p>
    <p>لازم يكون الـ GPS مفتوح ويوافق على إذن الموقع.</p>` },
  { i: '🖐️', c: '#0f766e', t: 'ربط أجهزة البصمة', b: `
    <ol>
      <li>صدّر سجل الحضور من جهاز البصمة على فلاشة، أو من برنامج الجهاز كملف CSV أو TXT أو attlog.dat.</li>
      <li>من «سجل الحضور والبصمة» اضغط «📥 استيراد ملف من جهاز البصمة».</li>
      <li>في ملف كل موظف اكتب «كود الموظف في جهاز البصمة» نفس رقمه في الجهاز.</li>
    </ol>
    <p class="tip">أول بصمة في اليوم بتتسجل حضور، وآخر بصمة بتتسجل انصراف.</p>` },
  { i: '🧑‍💼', c: '#3b82f6', t: 'الموظفين', b: `
    <p>ملف لكل موظف فيه بياناته ووظيفته ومرتبه ومستنداته وسجل حضوره. تقدر تربطه بمستخدم علشان يدخل البرنامج.</p>` },
  { i: '📊', c: '#84cc16', t: 'التقارير', b: `
    <p>اختار نوع التقرير: قسم واحد (الموكلين، القضايا، الجلسات، الإعلانات، الحسابات، المهام، المواعيد، المستندات، الموظفين، الحضور)، أو «تقرير شامل بالكل»، أو «ملخص وإحصائيات».</p>
    <p>حدد الفترة (أو «كل الفترات»)، وفلتر بموكل أو قضية أو موظف أو حالة، واختار الأعمدة اللي تظهر بالضغط عليها.</p>
    <p>«📥 تصدير Excel» بينزّل ملف يفتح على Excel، و«🖨️ طباعة / PDF» بيطبع، أو اختار «Save as PDF» من شاشة الطباعة.</p>` },
  { i: '🔐', c: '#ef4444', t: 'المستخدمين والصلاحيات', b: `
    <p>الأدوار: <b>مدير</b> (كل حاجة)، <b>محامي</b>، <b>سكرتارية</b>، <b>موظف</b> (حضوره ومهامه بس). لكل واحد اسم دخول وكلمة مرور.</p>` },
  { i: '📱', c: '#0891b2', t: 'تطبيق الموبايل', b: `
    <p>نزّل ملف <b>law-office.apk</b> على الموبايل الأندرويد وافتحه، ووافق على «التثبيت من مصادر غير معروفة».</p>
    <p>أو افتح رابط البرنامج من Chrome واختار «إضافة إلى الشاشة الرئيسية».</p>
    ` },
  { i: '💾', c: '#78716c', t: 'النسخ الاحتياطي', b: `
    <p>من «الإعدادات» اضغط «تحميل نسخة احتياطية» وهيتحمل ملف فيه كل البيانات. خد نسخة كل أسبوع على الأقل واحفظها على فلاشة أو درايف.</p>` },
  { i: '❔', c: '#f59e0b', t: 'أسئلة شائعة', b: `
    <p><b>البرنامج مش بيفتح؟</b> اتأكد إن النت شغال. ولو مشروع Supabase اتوقف بسبب عدم الاستخدام أسبوع، ادخل supabase.com واضغط Restore.</p>
    <p><b>التذكيرات مش بتوصل؟</b> اضغط 🔔 ووافق على الإشعارات، واتأكد إن ساعة التذكير في الإعدادات صح.</p>
    <p><b>الموظف بيقول «خارج النطاق»؟</b> يفتح الـ GPS ويستنى دقيقة لحد ما الدقة تتحسن، أو زوّد المسافة من الإعدادات.</p>
    ` },
];

route(/^#\/help$/, async (v) => {
  v.innerHTML = `
    <div class="page-head"><h1>❓ شرح البرنامج</h1></div>
    <input id="hq" placeholder="🔎 ابحث في الشرح…" style="width:100%;max-width:420px;margin-bottom:14px;padding:10px 14px;border:1px solid var(--line);border-radius:10px">
    <div class="help">
      ${HELP.map((s, k) => `
        <details style="--c:${s.c}" ${k === 0 ? 'open' : ''}>
          <summary><span class="ico">${s.i}</span>${s.t}</summary>
          <div class="body">${s.b}</div>
        </details>`).join('')}
    </div>`;
  v.querySelector('#hq').addEventListener('input', (e) => {
    const q = e.target.value.trim();
    v.querySelectorAll('.help details').forEach((d) => {
      const hit = !q || d.textContent.includes(q);
      d.style.display = hit ? '' : 'none';
      if (q && hit) d.open = true;
    });
  });
});

async function boot() {
  try {
    const me = await api('/api/me');
    Object.assign(S, { user: me.user, perms: me.perms, settings: me.settings, users: [] });
  } catch { return renderLogin(); }
  renderShell();
  await router();
  pollNotifications();
  clearInterval(window._poll); window._poll = setInterval(pollNotifications, 60000);
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
boot();
