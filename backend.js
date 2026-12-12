// =====================================================================
//  الخادم داخل المتصفح: نفس عمليات البرنامج لكن البيانات على Supabase
//  (الصلاحيات الفعلية محمية في قاعدة البيانات نفسها بسياسات RLS)
// =====================================================================
(function () {
  const CFG = window.LAWOFFICE_CONFIG || {};
  const SB = window.supabase.createClient(CFG.url, CFG.key, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'lawoffice-auth' } });
  window.SB = SB;
  const EMAIL_DOMAIN = '@lawoffice.app';
  const BUCKET = 'docs';

  // ---------- أدوات ----------
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const cairoNow = () => { const s = new Date().toLocaleString('sv-SE', { timeZone: 'Africa/Cairo' }); return s.replace('T', ' '); }; // YYYY-MM-DD HH:MM:SS
  const nowStr = () => cairoNow().slice(0, 16);
  const today = () => cairoNow().slice(0, 10);
  function addDays(dateStr, n) { const d = new Date(dateStr + 'T12:00:00'); d.setDate(d.getDate() + n); return ymd(d); }
  const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
  const like = (q) => `%${String(q || '').trim()}%`;

  function errText(m) {
    m = String(m || '');
    if (/row-level security|permission denied/i.test(m)) return 'ليس لديك صلاحية لهذه العملية';
    if (/violates foreign key/i.test(m)) return 'لا يمكن الحذف لوجود بيانات مرتبطة (مثلاً قضايا لهذا الموكل)';
    if (/duplicate key/i.test(m)) return 'البيانات مكررة (موجودة بالفعل)';
    if (/invalid input syntax/i.test(m)) return 'في قيمة مكتوبة بشكل غير صحيح';
    if (/JWT|not authenticated|برجاء تسجيل الدخول/i.test(m)) return 'برجاء تسجيل الدخول';
    if (/Failed to fetch|NetworkError/i.test(m)) return 'تعذر الاتصال بالإنترنت';
    return m;
  }
  // تنفيذ استعلام SQL بعلامات ? (يتم تمريرها كقيم آمنة)
  async function sql(text, params = []) {
    let i = 0;
    const s = text.replace(/\?/g, () => '$' + (++i));
    const p = params.map((v) => (v == null || v === '' ? null : typeof v === 'object' ? JSON.stringify(v) : String(v)));
    const { data, error } = await SB.rpc('q', { sql: s, params: p });
    if (error) { const e = new HttpError(/تسجيل الدخول/.test(error.message) ? 401 : 400, errText(error.message)); throw e; }
    return data || [];
  }
  const one = async (t, p) => (await sql(t, p))[0];
  async function rpc(name, args) {
    const { data, error } = await SB.rpc(name, args);
    if (error) throw new HttpError(400, errText(error.message));
    return data;
  }

  let ME = null;
  async function loadMe() {
    const { data } = await SB.auth.getSession();
    if (!data.session) { ME = null; return null; }
    ME = await one('SELECT id,username,name,role,employee_id,active FROM users WHERE id=app_uid()').catch(() => null);
    return ME;
  }
  SB.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') ME = null; });

  async function log(action, entity, entityId, details) {
    try { await sql('INSERT INTO activity_log(user_id,action,entity,entity_id,details) VALUES(?,?,?,?,?)', [ME?.id, action, entity, entityId ?? null, details ? String(details).slice(0, 500) : null]); } catch {}
  }

  // ---------- الصلاحيات (للواجهة فقط - الحماية الحقيقية في قاعدة البيانات) ----------
  const ROLES = {
    admin: '*',
    lawyer: ['clients', 'cases', 'hearings', 'notices', 'documents', 'finance', 'tasks', 'laws', 'laws_edit', 'reports', 'appointments'],
    secretary: ['clients', 'cases', 'hearings', 'notices', 'documents', 'finance', 'tasks', 'laws', 'reports', 'appointments'],
    employee: ['tasks_own', 'laws'],
  };
  const can = (user, mod) => user && (ROLES[user.role] === '*' || (ROLES[user.role] || []).includes(mod));

  // ---------- الإعدادات ----------
  const DEFAULT_SETTINGS = { office_name: 'مكتب المحاماة', office_lat: '', office_lng: '', attendance_radius: '100', hearing_reminder_days: '7,2,1', reminder_hour: '09:00', notice_reminder_days: '5', work_start: '09:00', work_end: '17:00', currency: 'ج.م' };
  async function getSettings() {
    const out = { ...DEFAULT_SETTINGS };
    for (const r of await sql('SELECT key, value FROM settings')) out[r.key] = r.value;
    return out;
  }
  const setSetting = (k, v) => sql('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', [k, String(v ?? '')]);

  // ---------- الموجه ----------
  const ROUTES = [];
  const on = (method, pattern, perm, fn) => {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    ROUTES.push({ method, re, keys, perm, fn });
  };
  function pick(body, fields) { const o = {}; for (const f of fields) if (body[f] !== undefined) o[f] = body[f] === '' ? null : body[f]; return o; }
  async function insert(table, obj) {
    const keys = Object.keys(obj);
    const r = await one(`INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')}) RETURNING id`, keys.map((k) => obj[k]));
    return r.id;
  }
  async function update(table, id, obj) {
    const keys = Object.keys(obj);
    if (!keys.length) return;
    await sql(`UPDATE ${table} SET ${keys.map((k) => k + '=?').join(',')} WHERE id=?`, [...keys.map((k) => obj[k]), id]);
  }
  function crud(route, table, fields, opt = {}) {
    const mod = opt.module || route;
    const required = opt.required || [];
    const label = opt.label || route;
    if (opt.list) on('GET', `/api/${route}`, mod, (req) => opt.list(req));
    on('GET', `/api/${route}/:id`, mod, async (req) => {
      const row = opt.get ? await opt.get(req, +req.params.id) : await one(`SELECT * FROM ${table} WHERE id=?`, [+req.params.id]);
      if (!row) throw new HttpError(404, 'غير موجود');
      return row;
    });
    on('POST', `/api/${route}`, mod, async (req) => {
      const obj = pick(req.body || {}, fields);
      for (const f of required) if (obj[f] == null || obj[f] === '') throw new HttpError(400, `الحقل مطلوب: ${f}`);
      await opt.validate?.(obj, req);
      const id = await insert(table, obj);
      await opt.after?.(id, req, true);
      log('إضافة', label, id);
      return { id };
    });
    on('PUT', `/api/${route}/:id`, mod, async (req) => {
      const id = +req.params.id;
      if (!(await one(`SELECT id FROM ${table} WHERE id=?`, [id]))) throw new HttpError(404, 'غير موجود');
      const obj = pick(req.body || {}, fields);
      await opt.validate?.(obj, req, id);
      await update(table, id, obj);
      await opt.after?.(id, req, false);
      log('تعديل', label, id);
      return { id };
    });
    on('DELETE', `/api/${route}/:id`, opt.deleteModule || mod, async (req) => {
      const id = +req.params.id;
      await opt.beforeDelete?.(id);
      await sql(`DELETE FROM ${table} WHERE id=?`, [id]);
      await opt.afterDelete?.(id);
      log('حذف', label, id);
      return { ok: true };
    });
  }

  // ================= الدخول =================
  on('POST', '/api/login', null, async (req) => {
    const username = String(req.body?.username || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!/^[a-z0-9._-]+$/.test(username)) throw new HttpError(401, 'اسم المستخدم أو كلمة المرور غير صحيحة');
    const { error } = await SB.auth.signInWithPassword({ email: username + EMAIL_DOMAIN, password });
    if (error) throw new HttpError(401, /rate|many/i.test(error.message) ? 'محاولات كثيرة، حاول بعد شوية' : 'اسم المستخدم أو كلمة المرور غير صحيحة');
    if (!(await loadMe())) { await SB.auth.signOut(); throw new HttpError(401, 'الحساب موقوف أو غير مفعّل'); }
    log('دخول', 'user', ME.id);
    return { ok: true };
  });
  on('POST', '/api/logout', null, async () => { await SB.auth.signOut(); ME = null; return { ok: true }; });
  on('GET', '/api/me', null, async () => {
    const s = await getSettings();
    const perms = ROLES[ME.role] === '*' ? ['*'] : ROLES[ME.role] || [];
    return { user: { id: ME.id, name: ME.name, username: ME.username, role: ME.role, employee_id: ME.employee_id }, perms, settings: { office_name: s.office_name, currency: s.currency, hearing_reminder_days: s.hearing_reminder_days, notice_reminder_days: s.notice_reminder_days }, cloud: true };
  });
  on('POST', '/api/me/password', null, async (req) => {
    const { old_password, new_password } = req.body || {};
    if (String(new_password || '').length < 6) throw new HttpError(400, 'كلمة المرور الجديدة يجب ألا تقل عن 6 أحرف');
    const { error: e1 } = await SB.auth.signInWithPassword({ email: ME.username.toLowerCase() + EMAIL_DOMAIN, password: String(old_password || '') });
    if (e1) throw new HttpError(400, 'كلمة المرور الحالية غير صحيحة');
    const { error } = await SB.auth.updateUser({ password: String(new_password) });
    if (error) throw new HttpError(400, errText(error.message));
    return { ok: true };
  });

  // ================= التذكيرات =================
  async function reminderTime(dateStr, daysBefore) { const s = await getSettings(); return `${addDays(dateStr, -daysBefore)} ${s.reminder_hour || '09:00'}`; }
  function parseDays(v, fallback) {
    let arr = Array.isArray(v) ? v : String(v ?? fallback ?? '').split(/[,،\s]+/);
    arr = arr.map((x) => parseInt(x, 10)).filter((x) => Number.isFinite(x) && x >= 0 && x <= 365);
    return [...new Set(arr)].sort((a, b) => b - a);
  }
  async function setReminders(type, id, dateStr, days, title, body, catchUp = false) {
    await sql('DELETE FROM reminders WHERE entity_type=? AND entity_id=? AND sent=0', [type, id]);
    if (!isDate(dateStr)) return;
    const now = nowStr();
    const s = await getSettings(); const hour = s.reminder_hour || '09:00';
    const at = (d) => `${addDays(dateStr, -d)} ${hour}`;
    if (catchUp && days.length && dateStr >= today() && days.every((d) => at(d) < now)) {
      const left = Math.round((new Date(dateStr + 'T12:00:00') - new Date(today() + 'T12:00:00')) / 864e5);
      await sql('INSERT INTO reminders(entity_type,entity_id,days_before,remind_at,title,body) VALUES(?,?,?,?,?,?)', [type, id, left, now, title, body]);
      return;
    }
    for (const d of days) {
      const t = at(d);
      if (t < now) continue;
      const already = await one('SELECT id FROM reminders WHERE entity_type=? AND entity_id=? AND days_before=? AND sent=1 AND remind_at=?', [type, id, d, t]);
      if (!already) await sql('INSERT INTO reminders(entity_type,entity_id,days_before,remind_at,title,body) VALUES(?,?,?,?,?,?)', [type, id, d, t, title, body]);
    }
  }
  const remindersFor = (type, id) => sql('SELECT id,days_before,remind_at,sent FROM reminders WHERE entity_type=? AND entity_id=? ORDER BY remind_at', [type, id]);

  // ================= المستندات =================
  const docPath = (d) => (String(d.stored_name).includes('/') ? d.stored_name : `${d.owner_type}/${d.stored_name}`);
  async function deleteDocsOf(type, id) {
    const docs = await sql('SELECT * FROM documents WHERE owner_type=? AND owner_id=?', [type, id]);
    if (docs.length) await SB.storage.from(BUCKET).remove(docs.map(docPath)).catch(() => {});
    await sql('DELETE FROM documents WHERE owner_type=? AND owner_id=?', [type, id]);
  }
  const OWNER_MODULE = { client: 'clients', case: 'cases', notice: 'notices', hearing: 'hearings', employee: 'employees' };
  function ownerCheck(type) {
    const mod = OWNER_MODULE[type];
    if (!mod) throw new HttpError(400, 'نوع غير صحيح');
    if (!can(ME, mod) || !can(ME, mod === 'employees' ? 'employees' : 'documents')) throw new HttpError(403, 'ليس لديك صلاحية');
  }
  on('GET', '/api/documents', null, async (req) => {
    const { owner_type, owner_id } = req.query;
    ownerCheck(owner_type);
    return sql('SELECT d.*, u.name uploaded_name FROM documents d LEFT JOIN users u ON u.id=d.uploaded_by WHERE owner_type=? AND owner_id=? ORDER BY d.id DESC', [owner_type, owner_id]);
  });
  on('POST', '/api/documents', null, async (req) => {
    const fd = req.body;
    const owner_type = fd.get('owner_type'), owner_id = +fd.get('owner_id');
    ownerCheck(owner_type);
    const ids = [];
    for (const f of fd.getAll('files')) {
      if (f.size > 50 * 1024 * 1024) throw new HttpError(400, 'حجم الملف أكبر من 50 ميجا: ' + f.name);
      const path = `${owner_type}/${crypto.randomUUID()}`;
      const { error } = await SB.storage.from(BUCKET).upload(path, f, { contentType: f.type || 'application/octet-stream', upsert: false });
      if (error) throw new HttpError(400, 'تعذر رفع الملف ' + f.name + ': ' + errText(error.message));
      ids.push(await insert('documents', { owner_type, owner_id, title: fd.get('title') || f.name, category: fd.get('category') || null, stored_name: path, original_name: f.name, mime: f.type || 'application/octet-stream', size: f.size, uploaded_by: ME.id }));
    }
    log('رفع مستند', owner_type, owner_id, `${ids.length} ملف`);
    return { ids };
  });
  on('PUT', '/api/documents/:id', null, async (req) => {
    const d = await one('SELECT * FROM documents WHERE id=?', [+req.params.id]);
    if (!d) throw new HttpError(404, 'غير موجود');
    ownerCheck(d.owner_type);
    await update('documents', d.id, pick(req.body || {}, ['title', 'category']));
    return { ok: true };
  });
  on('DELETE', '/api/documents/:id', null, async (req) => {
    const d = await one('SELECT * FROM documents WHERE id=?', [+req.params.id]);
    if (!d) throw new HttpError(404, 'غير موجود');
    ownerCheck(d.owner_type);
    await SB.storage.from(BUCKET).remove([docPath(d)]).catch(() => {});
    await sql('DELETE FROM documents WHERE id=?', [d.id]);
    log('حذف مستند', d.owner_type, d.owner_id, d.original_name);
    return { ok: true };
  });
  // رابط مؤقت (دقيقتين) لفتح المستند داخل البرنامج
  window.docUrl = async (d, download) => {
    const { data, error } = await SB.storage.from(BUCKET).createSignedUrl(docPath(d), 120, download ? { download: d.original_name || true } : undefined);
    if (error) throw new Error('تعذر فتح المستند: ' + errText(error.message));
    return data.signedUrl;
  };
  // استيراد ملفات المستندات القديمة (فولدر data/uploads من الكمبيوتر)
  window.importOldDocs = async (files, progress) => {
    const docs = await sql("SELECT id, owner_type, stored_name, mime FROM documents WHERE position('/' in stored_name)=0");
    const byName = new Map(docs.map((d) => [d.stored_name, d]));
    let done = 0, skipped = 0;
    for (const f of files) {
      const d = byName.get(f.name);
      if (!d) { skipped++; continue; }
      const path = `${d.owner_type}/${d.stored_name}`;
      const { error } = await SB.storage.from(BUCKET).upload(path, f, { contentType: d.mime || 'application/octet-stream', upsert: true });
      if (error) throw new Error('تعذر رفع ' + f.name + ': ' + errText(error.message));
      await sql('UPDATE documents SET stored_name=? WHERE id=?', [path, d.id]);
      done++; progress?.(done, docs.length);
    }
    return { done, skipped, remaining: docs.length - done };
  };

  // ================= الموكلين =================
  const CLIENT_FIELDS = ['client_type', 'kind', 'name', 'national_id', 'phone', 'phone2', 'email', 'address', 'job', 'nationality', 'poa_number', 'poa_letter', 'poa_office', 'poa_date', 'poa_type', 'notes'];
  crud('clients', 'clients', CLIENT_FIELDS, {
    required: ['name'], label: 'موكل',
    list: (req) => {
      const { q, type } = req.query;
      let s = 'SELECT c.*, (SELECT COUNT(*) FROM cases WHERE client_id=c.id) cases_count FROM clients c WHERE 1=1';
      const p = [];
      if (q) { s += ' AND (c.name ILIKE ? OR c.national_id ILIKE ? OR c.phone ILIKE ? OR c.poa_number ILIKE ?)'; p.push(like(q), like(q), like(q), like(q)); }
      if (type) { s += ' AND c.client_type=?'; p.push(type); }
      return sql(s + ' ORDER BY c.name', p);
    },
    get: async (req, id) => {
      const c = await one('SELECT * FROM clients WHERE id=?', [id]);
      if (!c) return null;
      c.cases = await sql('SELECT * FROM cases WHERE client_id=? ORDER BY id DESC', [id]);
      c.finance = await one(`SELECT COALESCE(SUM(CASE WHEN kind='income' THEN amount END),0) paid, (SELECT COALESCE(SUM(fees_agreed),0) FROM cases WHERE client_id=?) agreed FROM finance WHERE client_id=?`, [id, id]);
      c.notices = await sql('SELECT * FROM notices WHERE client_id=? ORDER BY id DESC', [id]);
      return c;
    },
    beforeDelete: async (id) => {
      if (+(await one('SELECT COUNT(*) c FROM cases WHERE client_id=?', [id])).c) throw new HttpError(400, 'لا يمكن حذف موكل له قضايا. احذف قضاياه أولاً أو غيّر تصنيفه');
      await deleteDocsOf('client', id);
    },
  });

  // ================= القضايا =================
  const CASE_FIELDS = ['client_id', 'file_no', 'case_number', 'case_year', 'case_type', 'degree', 'court', 'circuit', 'court_room', 'subject', 'client_role', 'opponent_name', 'opponent_address', 'opponent_lawyer', 'status', 'filing_date', 'lawyer_id', 'fees_agreed', 'judgment', 'judgment_date', 'notes'];
  crud('cases', 'cases', CASE_FIELDS, {
    required: ['client_id'], label: 'قضية',
    validate: async (o) => { if (o.client_id && !(await one('SELECT id FROM clients WHERE id=?', [o.client_id]))) throw new HttpError(400, 'الموكل غير موجود'); },
    list: (req) => {
      const { q, status, client_id, case_type } = req.query;
      let s = `SELECT k.*, c.name client_name, u.name lawyer_name,
        (SELECT MIN(hearing_date) FROM hearings h WHERE h.case_id=k.id AND h.hearing_date>=ldate() AND h.status<>'ملغاة') next_hearing
        FROM cases k JOIN clients c ON c.id=k.client_id LEFT JOIN users u ON u.id=k.lawyer_id WHERE 1=1`;
      const p = [];
      if (q) { s += ' AND (k.case_number ILIKE ? OR k.subject ILIKE ? OR k.opponent_name ILIKE ? OR c.name ILIKE ? OR k.court ILIKE ? OR k.file_no ILIKE ?)'; p.push(...Array(6).fill(like(q))); }
      if (status) { s += ' AND k.status=?'; p.push(status); }
      if (case_type) { s += ' AND k.case_type=?'; p.push(case_type); }
      if (client_id) { s += ' AND k.client_id=?'; p.push(client_id); }
      return sql(s + ' ORDER BY k.id DESC', p);
    },
    get: async (req, id) => {
      const k = await one('SELECT k.*, c.name client_name, c.phone client_phone, u.name lawyer_name FROM cases k JOIN clients c ON c.id=k.client_id LEFT JOIN users u ON u.id=k.lawyer_id WHERE k.id=?', [id]);
      if (!k) return null;
      k.hearings = await sql('SELECT h.*, u.name attended_name FROM hearings h LEFT JOIN users u ON u.id=h.attended_by WHERE case_id=? ORDER BY hearing_date DESC', [id]);
      k.notices = await sql('SELECT * FROM notices WHERE case_id=? ORDER BY id DESC', [id]);
      k.finance = await sql('SELECT * FROM finance WHERE case_id=? ORDER BY tx_date DESC', [id]);
      k.tasks = await sql('SELECT t.*, u.name assigned_name FROM tasks t LEFT JOIN users u ON u.id=t.assigned_to WHERE case_id=? ORDER BY due_date', [id]);
      k.paid = (await one(`SELECT COALESCE(SUM(amount),0) s FROM finance WHERE case_id=? AND kind='income' AND category='أتعاب'`, [id])).s;
      k.expenses = (await one(`SELECT COALESCE(SUM(amount),0) s FROM finance WHERE case_id=? AND kind='expense'`, [id])).s;
      return k;
    },
    beforeDelete: async (id) => {
      await sql("DELETE FROM reminders WHERE entity_type='hearing' AND entity_id IN (SELECT id FROM hearings WHERE case_id=?)", [id]);
      await deleteDocsOf('case', id);
    },
  });

  // ================= الجلسات =================
  const HEARING_FIELDS = ['case_id', 'hearing_date', 'hearing_time', 'court', 'circuit', 'roll_no', 'purpose', 'decision', 'next_date', 'attended_by', 'status', 'notes'];
  async function hearingTitle(hid) {
    const h = await one('SELECT h.*, k.case_number, k.case_year, k.court kcourt, k.circuit kcircuit, c.name client_name FROM hearings h JOIN cases k ON k.id=h.case_id JOIN clients c ON c.id=k.client_id WHERE h.id=?', [hid]);
    if (!h) return null;
    const num = h.case_number ? `رقم ${h.case_number}${h.case_year ? ' لسنة ' + h.case_year : ''}` : '';
    return { h, text: `جلسة قضية ${num} - الموكل ${h.client_name} - ${h.court || h.kcourt || ''} ${h.circuit || h.kcircuit ? '(دائرة ' + (h.circuit || h.kcircuit) + ')' : ''} يوم ${h.hearing_date}${h.hearing_time ? ' الساعة ' + h.hearing_time : ''}` };
  }
  async function syncHearingReminders(id, days, catchUp) {
    const t = await hearingTitle(id);
    if (!t) return;
    if (['ملغاة', 'تمت'].includes(t.h.status)) { await sql("DELETE FROM reminders WHERE entity_type='hearing' AND entity_id=? AND sent=0", [id]); return; }
    await setReminders('hearing', id, t.h.hearing_date, days, 'تذكير بجلسة', t.text, catchUp);
  }
  crud('hearings', 'hearings', HEARING_FIELDS, {
    required: ['case_id', 'hearing_date'], label: 'جلسة',
    validate: (o) => { if (o.hearing_date && !isDate(o.hearing_date)) throw new HttpError(400, 'تاريخ الجلسة غير صحيح'); },
    list: (req) => {
      const { from, to, case_id, q } = req.query;
      let s = `SELECT h.*, k.case_number, k.case_year, k.case_type, k.subject, k.court case_court, k.circuit case_circuit, k.client_role, k.opponent_name, c.name client_name, c.id client_id
        FROM hearings h JOIN cases k ON k.id=h.case_id JOIN clients c ON c.id=k.client_id WHERE 1=1`;
      const p = [];
      if (from) { s += ' AND h.hearing_date>=?'; p.push(from); }
      if (to) { s += ' AND h.hearing_date<=?'; p.push(to); }
      if (case_id) { s += ' AND h.case_id=?'; p.push(case_id); }
      if (q) { s += ' AND (c.name ILIKE ? OR k.case_number ILIKE ? OR h.court ILIKE ? OR k.court ILIKE ?)'; p.push(...Array(4).fill(like(q))); }
      return sql(s + ' ORDER BY h.hearing_date, h.hearing_time', p);
    },
    get: async (req, id) => {
      const h = await one('SELECT h.*, k.case_number, k.case_year, c.name client_name FROM hearings h JOIN cases k ON k.id=h.case_id JOIN clients c ON c.id=k.client_id WHERE h.id=?', [id]);
      if (h) h.reminders = await remindersFor('hearing', id);
      return h;
    },
    after: async (id, req, isNew) => {
      const b = req.body || {};
      const h = await one('SELECT h.*, k.court kc, k.circuit kci FROM hearings h JOIN cases k ON k.id=h.case_id WHERE h.id=?', [id]);
      if (!h.court && h.kc) await sql('UPDATE hearings SET court=? WHERE id=?', [h.kc, id]);
      if (!h.circuit && h.kci) await sql('UPDATE hearings SET circuit=? WHERE id=?', [h.kci, id]);
      const defDays = (await getSettings()).hearing_reminder_days;
      if (b.reminder_days !== undefined || isNew) await syncHearingReminders(id, parseDays(b.reminder_days, defDays), isNew);
      else await syncHearingReminders(id, (await remindersFor('hearing', id)).filter((r) => !r.sent).map((r) => r.days_before));
      if (b.create_next && isDate(b.next_date)) {
        const exists = await one("SELECT id FROM hearings WHERE case_id=? AND hearing_date=? AND status<>'ملغاة'", [h.case_id, b.next_date]);
        if (!exists) {
          const nid = await insert('hearings', { case_id: h.case_id, hearing_date: b.next_date, hearing_time: h.hearing_time, court: h.court || h.kc, circuit: h.circuit || h.kci, purpose: b.next_purpose || null, status: 'قادمة' });
          await syncHearingReminders(nid, parseDays(b.reminder_days, defDays), true);
        }
        await sql("UPDATE hearings SET status=CASE WHEN status='قادمة' THEN 'مؤجلة' ELSE status END WHERE id=?", [id]);
      }
    },
    beforeDelete: (id) => sql("DELETE FROM reminders WHERE entity_type='hearing' AND entity_id=?", [id]),
  });

  // ================= الإعلانات =================
  const NOTICE_FIELDS = ['case_id', 'client_id', 'notice_number', 'notice_type', 'bailiff_office', 'bailiff_name', 'recipient', 'recipient_address', 'delivery_date', 'hearing_date', 'court', 'remind_days', 'status', 'received_date', 'result', 'notes'];
  async function syncNoticeReminders(id, extraDays, catchUp) {
    const n = await one('SELECT n.*, c.name client_name, k.case_number FROM notices n LEFT JOIN clients c ON c.id=n.client_id LEFT JOIN cases k ON k.id=n.case_id WHERE n.id=?', [id]);
    if (!n) return;
    if (n.status !== 'لم يستلم') { await sql("DELETE FROM reminders WHERE entity_type='notice' AND entity_id=? AND sent=0", [id]); return; }
    const base = n.remind_days ?? +(await getSettings()).notice_reminder_days;
    const days = parseDays([base, ...(extraDays || [])]);
    const text = `استلام إعلان رقم ${n.notice_number || '-'} من ${n.bailiff_office || 'قلم المحضرين'}${n.client_name ? ' - الموكل ' + n.client_name : ''} - الجلسة ${n.hearing_date}${n.court ? ' أمام ' + n.court : ''}`;
    await setReminders('notice', id, n.hearing_date, days, 'تذكير باستلام إعلان', text, catchUp);
  }
  crud('notices', 'notices', NOTICE_FIELDS, {
    module: 'notices', label: 'إعلان',
    validate: async (o) => {
      if (o.case_id && !o.client_id) { const k = await one('SELECT client_id FROM cases WHERE id=?', [o.case_id]); if (k) o.client_id = k.client_id; }
      if (o.status === 'تم الاستلام' && !o.received_date) o.received_date = today();
    },
    list: (req) => {
      const { q, status, pending } = req.query;
      let s = 'SELECT n.*, c.name client_name, k.case_number, k.case_year FROM notices n LEFT JOIN clients c ON c.id=n.client_id LEFT JOIN cases k ON k.id=n.case_id WHERE 1=1';
      const p = [];
      if (q) { s += ' AND (n.notice_number ILIKE ? OR n.bailiff_office ILIKE ? OR c.name ILIKE ? OR n.recipient ILIKE ? OR n.court ILIKE ?)'; p.push(...Array(5).fill(like(q))); }
      if (status) { s += ' AND n.status=?'; p.push(status); }
      if (pending) s += " AND n.status='لم يستلم'";
      return sql(s + " ORDER BY (n.status='لم يستلم') DESC, n.hearing_date", p);
    },
    get: async (req, id) => {
      const n = await one('SELECT n.*, c.name client_name, k.case_number, k.case_year FROM notices n LEFT JOIN clients c ON c.id=n.client_id LEFT JOIN cases k ON k.id=n.case_id WHERE n.id=?', [id]);
      if (n) n.reminders = await remindersFor('notice', id);
      return n;
    },
    after: (id, req, isNew) => syncNoticeReminders(id, parseDays(req.body?.extra_reminder_days || []), isNew || req.body?.hearing_date !== undefined),
    beforeDelete: async (id) => { await sql("DELETE FROM reminders WHERE entity_type='notice' AND entity_id=?", [id]); await deleteDocsOf('notice', id); },
  });

  // ================= المواعيد =================
  crud('appointments', 'appointments', ['title', 'appt_date', 'appt_time', 'location', 'client_id', 'case_id', 'notes'], {
    required: ['title', 'appt_date'], label: 'موعد',
    list: (req) => {
      const { from, to } = req.query; const p = [];
      let s = 'SELECT a.*, c.name client_name FROM appointments a LEFT JOIN clients c ON c.id=a.client_id WHERE 1=1';
      if (from) { s += ' AND appt_date>=?'; p.push(from); }
      if (to) { s += ' AND appt_date<=?'; p.push(to); }
      return sql(s + ' ORDER BY appt_date, appt_time', p);
    },
    get: async (req, id) => { const a = await one('SELECT * FROM appointments WHERE id=?', [id]); if (a) a.reminders = await remindersFor('appointment', id); return a; },
    validate: (o, req) => { if (req.method === 'POST') o.created_by = ME.id; },
    after: async (id, req) => {
      const a = await one('SELECT * FROM appointments WHERE id=?', [id]);
      await setReminders('appointment', id, a.appt_date, parseDays(req.body?.reminder_days, '1,0'), 'تذكير بموعد', `${a.title} يوم ${a.appt_date}${a.appt_time ? ' الساعة ' + a.appt_time : ''}${a.location ? ' - ' + a.location : ''}`);
    },
    beforeDelete: (id) => sql("DELETE FROM reminders WHERE entity_type='appointment' AND entity_id=?", [id]),
  });

  // ================= الأجندة =================
  on('GET', '/api/agenda', null, async (req) => {
    if (!can(ME, 'hearings')) return [];
    const from = isDate(req.query.from) ? req.query.from : today();
    const to = isDate(req.query.to) ? req.query.to : addDays(from, 31);
    const items = [];
    for (const h of await sql(`SELECT h.id,h.hearing_date d,h.hearing_time t,h.status,h.court,h.circuit,h.roll_no,h.case_id,k.case_number,k.case_year,k.court kc,c.name client_name FROM hearings h JOIN cases k ON k.id=h.case_id JOIN clients c ON c.id=k.client_id WHERE h.hearing_date BETWEEN ? AND ? AND h.status<>'ملغاة'`, [from, to]))
      items.push({ type: 'hearing', id: h.id, date: h.d, time: h.t, title: `جلسة: ${h.client_name}`, sub: `${h.case_number ? 'ق ' + h.case_number + (h.case_year ? '/' + h.case_year : '') : ''} ${h.court || h.kc || ''} ${h.circuit ? 'د ' + h.circuit : ''}`, status: h.status, case_id: h.case_id });
    for (const n of await sql('SELECT n.id,n.hearing_date d,n.notice_number,n.bailiff_office,n.status,c.name client_name FROM notices n LEFT JOIN clients c ON c.id=n.client_id WHERE n.hearing_date BETWEEN ? AND ?', [from, to]))
      items.push({ type: 'notice', id: n.id, date: n.d, title: `إعلان ${n.notice_number || ''}`, sub: `${n.client_name || ''} - ${n.bailiff_office || ''} (${n.status})`, status: n.status });
    for (const a of await sql('SELECT * FROM appointments WHERE appt_date BETWEEN ? AND ?', [from, to]))
      items.push({ type: 'appointment', id: a.id, date: a.appt_date, time: a.appt_time, title: a.title, sub: a.location || '' });
    for (const t of await sql("SELECT t.*, u.name an FROM tasks t LEFT JOIN users u ON u.id=t.assigned_to WHERE due_date BETWEEN ? AND ? AND status<>'منتهية'", [from, to]))
      items.push({ type: 'task', id: t.id, date: t.due_date, title: `مهمة: ${t.title}`, sub: t.an || '' });
    items.sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
    return items;
  });

  // ================= المهام =================
  crud('tasks', 'tasks', ['title', 'details', 'case_id', 'assigned_to', 'due_date', 'priority', 'status'], {
    module: 'tasks', required: ['title'], label: 'مهمة',
    list: (req) => {
      const { status, mine } = req.query; const p = [];
      let s = 'SELECT t.*, u.name assigned_name, k.case_number, c.name client_name FROM tasks t LEFT JOIN users u ON u.id=t.assigned_to LEFT JOIN cases k ON k.id=t.case_id LEFT JOIN clients c ON c.id=k.client_id WHERE 1=1';
      if (status) { s += ' AND t.status=?'; p.push(status); }
      if (mine) { s += ' AND t.assigned_to=?'; p.push(ME.id); }
      return sql(s + " ORDER BY (t.status='منتهية'), t.due_date IS NULL, t.due_date", p);
    },
    validate: (o, req) => { if (req.method === 'POST') o.created_by = ME.id; },
    after: async (id) => {
      const t = await one('SELECT * FROM tasks WHERE id=?', [id]);
      if (t.status === 'منتهية' || !t.due_date) await sql("DELETE FROM reminders WHERE entity_type='task' AND entity_id=? AND sent=0", [id]);
      else await setReminders('task', id, t.due_date, [1, 0], 'تذكير بمهمة', `${t.title} - موعد التنفيذ ${t.due_date}`);
    },
    beforeDelete: (id) => sql("DELETE FROM reminders WHERE entity_type='task' AND entity_id=?", [id]),
  });
  on('GET', '/api/my-tasks', null, () => sql("SELECT t.*, k.case_number FROM tasks t LEFT JOIN cases k ON k.id=t.case_id WHERE t.assigned_to=? ORDER BY (t.status='منتهية'), t.due_date", [ME.id]));
  on('POST', '/api/my-tasks/:id/status', null, async (req) => {
    const t = await one('SELECT * FROM tasks WHERE id=? AND assigned_to=?', [+req.params.id, ME.id]);
    if (!t) throw new HttpError(404, 'غير موجود');
    await sql('UPDATE tasks SET status=? WHERE id=?', [String(req.body.status || 'جارية'), t.id]);
    return { ok: true };
  });

  // ================= الحسابات =================
  crud('finance', 'finance', ['kind', 'category', 'amount', 'tx_date', 'case_id', 'client_id', 'method', 'receipt_no', 'notes'], {
    required: ['kind', 'amount', 'tx_date'], label: 'حركة مالية',
    validate: async (o, req) => {
      if (o.case_id && !o.client_id) { const k = await one('SELECT client_id FROM cases WHERE id=?', [o.case_id]); if (k) o.client_id = k.client_id; }
      if (req.method === 'POST') o.created_by = ME.id;
    },
    list: (req) => {
      const { from, to, kind, client_id, case_id } = req.query; const p = [];
      let s = 'SELECT f.*, c.name client_name, k.case_number FROM finance f LEFT JOIN clients c ON c.id=f.client_id LEFT JOIN cases k ON k.id=f.case_id WHERE 1=1';
      if (from) { s += ' AND tx_date>=?'; p.push(from); }
      if (to) { s += ' AND tx_date<=?'; p.push(to); }
      if (kind) { s += ' AND kind=?'; p.push(kind); }
      if (client_id) { s += ' AND f.client_id=?'; p.push(client_id); }
      if (case_id) { s += ' AND f.case_id=?'; p.push(case_id); }
      return sql(s + ' ORDER BY tx_date DESC, f.id DESC', p);
    },
  });

  // ================= القوانين =================
  crud('laws', 'laws', ['title', 'law_number', 'law_year', 'category', 'status', 'last_amendment', 'effective_note', 'url', 'summary', 'content', 'verified'], {
    required: ['title'], label: 'قانون',
    validate: (o) => { if (!can(ME, 'laws_edit')) throw new HttpError(403, 'التعديل للمحامين والمدير فقط'); o.updated_at = nowStr(); },
    list: (req) => {
      const { q, category } = req.query; const p = [];
      let s = 'SELECT id,title,law_number,law_year,category,status,last_amendment,effective_note,url,summary,verified,updated_at, length(content) content_len FROM laws WHERE 1=1';
      if (q) { s += ' AND (title ILIKE ? OR law_number ILIKE ? OR summary ILIKE ? OR content ILIKE ?)'; p.push(...Array(4).fill(like(q))); }
      if (category) { s += ' AND category=?'; p.push(category); }
      return sql(s + " ORDER BY category, NULLIF(regexp_replace(law_year,'[^0-9]','','g'),'')::int DESC NULLS LAST", p);
    },
    deleteModule: 'laws_edit',
  });

  // ================= الموظفين =================
  crud('employees', 'employees', ['name', 'job_title', 'national_id', 'phone', 'email', 'address', 'birth_date', 'hire_date', 'salary', 'qualification', 'syndicate_no', 'emergency_contact', 'notes', 'active', 'device_pin'], {
    module: 'employees', required: ['name'], label: 'موظف',
    list: () => sql(`SELECT e.*, (SELECT username FROM users WHERE employee_id=e.id LIMIT 1) username,
      (SELECT check_in FROM attendance WHERE employee_id=e.id AND work_date=ldate()) today_in,
      (SELECT check_out FROM attendance WHERE employee_id=e.id AND work_date=ldate()) today_out
      FROM employees e ORDER BY active DESC, name`),
    get: async (req, id) => {
      const e = await one('SELECT * FROM employees WHERE id=?', [id]);
      if (!e) return null;
      e.user = (await one('SELECT id,username,role,active FROM users WHERE employee_id=?', [id])) || null;
      e.attendance = await sql('SELECT * FROM attendance WHERE employee_id=? ORDER BY work_date DESC LIMIT 60', [id]);
      return e;
    },
    beforeDelete: async (id) => { await deleteDocsOf('employee', id); await sql('UPDATE users SET employee_id=NULL, active=0 WHERE employee_id=?', [id]); },
  });

  // ================= الحضور =================
  on('GET', '/api/attendance/me', null, async () => {
    const s = await getSettings();
    const emp = ME.employee_id ? await one('SELECT id,name,job_title FROM employees WHERE id=?', [ME.employee_id]) : null;
    const rec = emp ? await one('SELECT * FROM attendance WHERE employee_id=? AND work_date=?', [emp.id, today()]) : null;
    const history = emp ? await sql('SELECT * FROM attendance WHERE employee_id=? ORDER BY work_date DESC LIMIT 31', [emp.id]) : [];
    return { employee: emp, today: rec || null, history, office_set: !!(s.office_lat && s.office_lng), radius: +s.attendance_radius, work_start: s.work_start, work_end: s.work_end };
  });
  on('POST', '/api/attendance/check', null, async (req) => {
    const { type, lat, lng, accuracy } = req.body || {};
    return rpc('attendance_check', { p_type: type, p_lat: +lat, p_lng: +lng, p_acc: +accuracy || 0 });
  });
  on('GET', '/api/attendance', 'employees', async (req) => {
    const from = isDate(req.query.from) ? req.query.from : today().slice(0, 8) + '01';
    const to = isDate(req.query.to) ? req.query.to : today();
    const p = [from, to]; let s = 'SELECT a.*, e.name employee_name FROM attendance a JOIN employees e ON e.id=a.employee_id WHERE work_date BETWEEN ? AND ?';
    if (req.query.employee_id) { s += ' AND a.employee_id=?'; p.push(req.query.employee_id); }
    return sql(s + ' ORDER BY work_date DESC, e.name', p);
  });
  on('POST', '/api/attendance/manual', 'employees', async (req) => {
    const { employee_id, work_date, check_in, check_out, notes } = req.body || {};
    if (!employee_id || !isDate(work_date)) throw new HttpError(400, 'بيانات ناقصة');
    await sql(`INSERT INTO attendance(employee_id,work_date,check_in,check_out,manual,notes,source) VALUES(?,?,?,?,1,?,'manual')
      ON CONFLICT(employee_id,work_date) DO UPDATE SET check_in=excluded.check_in, check_out=excluded.check_out, manual=1, notes=excluded.notes, source='manual'`, [employee_id, work_date, check_in || null, check_out || null, notes || null]);
    log('تعديل يدوي للحضور', 'attendance', employee_id, work_date);
    return { ok: true };
  });
  // استيراد ملف جهاز البصمة
  function normDateTime(s) {
    s = String(s).trim();
    let m = s.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})[ T]+(\d{1,2}):(\d{2})/);
    if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])} ${pad(m[4])}:${m[5]}`;
    m = s.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})[ T]+(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM|ص|م)?/i);
    if (m) {
      let h = +m[4]; const ap = (m[6] || '').toUpperCase();
      if ((ap === 'PM' || ap === 'م') && h < 12) h += 12;
      if ((ap === 'AM' || ap === 'ص') && h === 12) h = 0;
      return `${m[3]}-${pad(m[2])}-${pad(m[1])} ${pad(h)}:${m[5]}`;
    }
    return null;
  }
  async function recordPunch(empId, dateTime, source) {
    const m = String(dateTime).match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})/);
    if (!m) return false;
    const d = m[1], t = `${m[2]}:${m[3]}`;
    const rec = await one('SELECT * FROM attendance WHERE employee_id=? AND work_date=?', [empId, d]);
    if (!rec) { await sql('INSERT INTO attendance(employee_id,work_date,check_in,source) VALUES(?,?,?,?)', [empId, d, t, source]); return true; }
    const times = [rec.check_in, rec.check_out, t].filter(Boolean).sort();
    const inT = times[0], outT = times[times.length - 1] !== inT ? times[times.length - 1] : null;
    if (inT === rec.check_in && outT === rec.check_out) return false;
    await sql('UPDATE attendance SET check_in=?, check_out=?, source=? WHERE id=?', [inT, outT, rec.source === 'gps' ? 'gps+' + source : source, rec.id]);
    return true;
  }
  on('POST', '/api/attendance/import', 'employees', async (req) => {
    const text = String(req.body?.text || '');
    const pins = new Map((await sql("SELECT id, device_pin FROM employees WHERE active=1 AND device_pin IS NOT NULL AND device_pin<>''")).map((e) => [String(e.device_pin).trim(), e.id]));
    let imported = 0, skipped = 0; const unknown = new Set();
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const cells = line.split(/[\t,;]+/).map((c) => c.replace(/^"|"$/g, '').trim());
      let when = null, idx = -1;
      for (let i = 0; i < cells.length && !when; i++) { when = normDateTime(cells[i]); if (when) idx = i; }
      if (!when) for (let i = 0; i < cells.length - 1 && !when; i++) { when = normDateTime(cells[i] + ' ' + cells[i + 1]); if (when) idx = i; }
      if (!when) { skipped++; continue; }
      const pin = cells.find((c, i) => i !== idx && /^\d{1,12}$/.test(c));
      if (!pin) { skipped++; continue; }
      const emp = pins.get(pin);
      if (!emp) { unknown.add(pin); continue; }
      if (await recordPunch(emp, when, 'import')) imported++;
    }
    log('استيراد بصمات', 'attendance', null, `${imported} سجل`);
    return { imported, skipped, unknown: [...unknown] };
  });
  on('GET', '/api/devices', 'employees', () => ({ devices: [], ips: [], port: null, cloud: true }));

  // ================= المستخدمين =================
  on('GET', '/api/users/list', null, () => sql('SELECT id,name,role FROM users WHERE active=1 ORDER BY name'));
  on('GET', '/api/users', 'users', () => sql('SELECT u.id,u.username,u.name,u.role,u.active,u.employee_id,e.name employee_name,u.created_at FROM users u LEFT JOIN employees e ON e.id=u.employee_id ORDER BY u.id'));
  on('POST', '/api/users', 'users', async (req) => {
    const { username, name, password, role, employee_id } = req.body || {};
    const un = String(username || '').trim().toLowerCase();
    if (!un || !name || String(password || '').length < 6) throw new HttpError(400, 'اسم المستخدم والاسم وكلمة مرور (6 أحرف على الأقل) مطلوبة');
    if (!/^[a-z0-9._-]+$/.test(un)) throw new HttpError(400, 'اسم المستخدم لازم يكون بالإنجليزي (حروف وأرقام بس)');
    if (!ROLES[role]) throw new HttpError(400, 'دور غير صحيح');
    if (await one('SELECT id FROM users WHERE lower(username)=?', [un])) throw new HttpError(400, 'اسم المستخدم مستخدم بالفعل');
    const id = await insert('users', { username: un, name, role, employee_id: employee_id || null });
    try { await rpc('admin_set_login', { p_user_id: id, p_password: String(password) }); }
    catch (e) { await sql('DELETE FROM users WHERE id=?', [id]).catch(() => {}); throw e; }
    log('إضافة مستخدم', 'user', id, un);
    return { id };
  });
  on('PUT', '/api/users/:id', 'users', async (req) => {
    const id = +req.params.id;
    const o = pick(req.body || {}, ['name', 'role', 'employee_id', 'active']);
    if (o.role && !ROLES[o.role]) throw new HttpError(400, 'دور غير صحيح');
    if (id === ME.id && (String(o.active) === '0' || (o.role && o.role !== 'admin'))) throw new HttpError(400, 'لا يمكنك إيقاف حسابك أو تغيير دورك');
    await update('users', id, o);
    if (req.body.password) await rpc('admin_set_login', { p_user_id: id, p_password: String(req.body.password) });
    log('تعديل مستخدم', 'user', id);
    return { ok: true };
  });

  // ================= الإعدادات =================
  const SETTING_KEYS = ['office_name', 'office_lat', 'office_lng', 'attendance_radius', 'hearing_reminder_days', 'reminder_hour', 'notice_reminder_days', 'work_start', 'work_end', 'currency'];
  on('GET', '/api/settings', 'settings', () => getSettings());
  on('PUT', '/api/settings', 'settings', async (req) => {
    for (const k of SETTING_KEYS) if (req.body[k] !== undefined) await setSetting(k, req.body[k]);
    log('تعديل الإعدادات', 'settings');
    return { ok: true };
  });
  on('GET', '/api/activity', 'settings', () => sql('SELECT a.*, u.name user_name FROM activity_log a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 300'));
  // نسخة احتياطية كاملة (ملف JSON)
  window.downloadBackup = async () => {
    const tables = ['settings', 'users', 'clients', 'cases', 'hearings', 'notices', 'appointments', 'tasks', 'finance', 'laws', 'employees', 'attendance', 'documents', 'reminders', 'activity_log'];
    const out = { app: 'lawoffice', version: 1, created_at: cairoNow(), tables: {} };
    for (const t of tables) out.tables[t] = await sql(`SELECT * FROM ${t} ORDER BY 1`);
    const fname = `lawoffice-backup-${today()}.json`;
    if (window.LawAppNative && window.LawAppNative.saveFile) window.LawAppNative.saveFile(fname, 'application/json', JSON.stringify(out));
    else {
    const blob = new Blob([JSON.stringify(out)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fname; document.body.append(a); a.click(); a.remove();
    }
    if (can(ME, 'settings')) { try { await setSetting('last_backup', cairoNow()); } catch {} }
  };

  // ================= الإشعارات =================
  on('GET', '/api/notifications', null, async () => {
    const rows = await sql(`SELECT n.*, (r.user_id IS NOT NULL) is_read FROM notifications n LEFT JOIN notification_reads r ON r.notification_id=n.id AND r.user_id=?
      WHERE n.user_id IS NULL OR n.user_id=? ORDER BY n.id DESC LIMIT 100`, [ME.id, ME.id]);
    const visible = rows.filter((n) => ME.role !== 'employee' || n.user_id === ME.id);
    return { items: visible, unread: visible.filter((n) => !n.is_read).length };
  });
  on('POST', '/api/notifications/read', null, async (req) => {
    const ids = req.body?.ids;
    if (Array.isArray(ids)) { for (const i of ids) await sql('INSERT INTO notification_reads(notification_id,user_id) VALUES(?,?) ON CONFLICT DO NOTHING', [+i, ME.id]); }
    else await sql('INSERT INTO notification_reads(notification_id,user_id) SELECT id, ? FROM notifications WHERE user_id IS NULL OR user_id=? ON CONFLICT DO NOTHING', [ME.id, ME.id]);
    return { ok: true };
  });
  on('POST', '/api/push/test', null, async () => { await sql('INSERT INTO notifications(user_id,title,body,link) VALUES(?,?,?,?)', [ME.id, 'تجربة الإشعارات', 'الإشعارات تعمل بنجاح على هذا الجهاز', '#/']); return { ok: true }; });
  // تشغيل التذكيرات (احتياطي لو pg_cron مش شغال)
  window.runReminders = async () => { if (ME && ME.role !== 'employee') { try { await SB.rpc('process_reminders'); } catch {} } };

  // ================= لوحة التحكم =================
  on('GET', '/api/dashboard', null, async () => {
    const t = today(), week = addDays(t, 7);
    const out = { today: t };
    if (can(ME, 'cases')) {
      const c = await one(`SELECT (SELECT COUNT(*) FROM clients) clients, (SELECT COUNT(*) FROM cases WHERE status NOT IN ('منتهية','محفوظة')) cases_open, (SELECT COUNT(*) FROM cases) cases_total,
        (SELECT COUNT(*) FROM hearings WHERE hearing_date BETWEEN ? AND ? AND status<>'ملغاة') hearings_week, (SELECT COUNT(*) FROM notices WHERE status='لم يستلم') notices_pending,
        (SELECT COUNT(*) FROM tasks WHERE status<>'منتهية') tasks_open`, [t, week]);
      out.counts = c;
      const hq = 'SELECT h.*, k.case_number, k.case_year, k.court kc, c.name client_name FROM hearings h JOIN cases k ON k.id=h.case_id JOIN clients c ON c.id=k.client_id';
      out.hearings_today = await sql(hq + " WHERE h.hearing_date=? AND h.status<>'ملغاة' ORDER BY h.hearing_time", [t]);
      out.hearings_upcoming = await sql(hq + " WHERE h.hearing_date>? AND h.hearing_date<=? AND h.status<>'ملغاة' ORDER BY h.hearing_date, h.hearing_time", [t, week]);
      out.hearings_no_decision = await sql(hq + " WHERE h.hearing_date<? AND (h.decision IS NULL OR h.decision='') AND h.status IN ('قادمة') ORDER BY h.hearing_date DESC LIMIT 20", [t]);
      out.notices_due = await sql(`SELECT n.*, c.name client_name FROM notices n LEFT JOIN clients c ON c.id=n.client_id WHERE n.status='لم يستلم' AND NULLIF(n.hearing_date,'') IS NOT NULL
        AND to_char(NULLIF(n.hearing_date,'')::date - COALESCE(n.remind_days,5), 'YYYY-MM-DD')<=? ORDER BY n.hearing_date`, [t]);
    }
    if (can(ME, 'finance')) out.finance_month = await one(`SELECT COALESCE(SUM(CASE WHEN kind='income' THEN amount END),0) income, COALESCE(SUM(CASE WHEN kind='expense' THEN amount END),0) expense FROM finance WHERE substr(tx_date,1,7)=?`, [t.slice(0, 7)]);
    out.my_tasks = await sql("SELECT t.*, k.case_number FROM tasks t LEFT JOIN cases k ON k.id=t.case_id WHERE t.assigned_to=? AND t.status<>'منتهية' ORDER BY t.due_date IS NULL, t.due_date LIMIT 10", [ME.id]);
    if (can(ME, 'settings')) {
      try {
        out.system = await one("SELECT (SELECT COALESCE(SUM(size),0) FROM documents) docs_bytes, (SELECT value FROM settings WHERE key='last_backup') last_backup");
        try { out.system.db_bytes = (await one('SELECT pg_database_size(current_database()) b')).b; } catch { out.system.db_bytes = null; }
      } catch {}
    }
    if (can(ME, 'employees')) out.attendance_today = await sql('SELECT e.id, e.name, a.check_in, a.check_out FROM employees e LEFT JOIN attendance a ON a.employee_id=e.id AND a.work_date=? WHERE e.active=1 ORDER BY e.name', [t]);
    return out;
  });

  // ================= البحث =================
  on('GET', '/api/search', null, async (req) => {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return {};
    const L = like(q), out = {};
    if (can(ME, 'clients')) out.clients = await sql('SELECT id,name,phone,national_id FROM clients WHERE name ILIKE ? OR phone ILIKE ? OR national_id ILIKE ? OR poa_number ILIKE ? LIMIT 15', [L, L, L, L]);
    if (can(ME, 'cases')) out.cases = await sql('SELECT k.id,k.case_number,k.case_year,k.subject,k.court,c.name client_name FROM cases k JOIN clients c ON c.id=k.client_id WHERE k.case_number ILIKE ? OR k.subject ILIKE ? OR k.opponent_name ILIKE ? OR k.file_no ILIKE ? OR c.name ILIKE ? LIMIT 15', [L, L, L, L, L]);
    if (can(ME, 'notices')) out.notices = await sql('SELECT n.id,n.notice_number,n.bailiff_office,n.hearing_date,c.name client_name FROM notices n LEFT JOIN clients c ON c.id=n.client_id WHERE n.notice_number ILIKE ? OR n.recipient ILIKE ? OR n.bailiff_office ILIKE ? LIMIT 15', [L, L, L]);
    if (can(ME, 'laws')) out.laws = await sql('SELECT id,title,law_number,law_year FROM laws WHERE title ILIKE ? OR law_number ILIKE ? OR content ILIKE ? LIMIT 10', [L, L, L]);
    return out;
  });

  // ================= التقارير =================
  const HOURS = "ROUND((EXTRACT(EPOCH FROM (a.check_out::time - a.check_in::time))/3600.0)::numeric,1)";
  on('GET', '/api/reports/summary', 'reports', async (req) => {
    const from = isDate(req.query.from) ? req.query.from : today().slice(0, 4) + '-01-01';
    const to = isDate(req.query.to) ? req.query.to : today();
    const out = { from, to };
    out.cases_by_status = await sql("SELECT COALESCE(status,'-') label, COUNT(*) n FROM cases GROUP BY status ORDER BY n DESC");
    out.cases_by_type = await sql("SELECT COALESCE(case_type,'غير محدد') label, COUNT(*) n FROM cases GROUP BY case_type ORDER BY n DESC");
    out.finance_by_month = await sql(`SELECT substr(tx_date,1,7) AS month, SUM(CASE WHEN kind='income' THEN amount ELSE 0 END) income, SUM(CASE WHEN kind='expense' THEN amount ELSE 0 END) expense FROM finance WHERE tx_date BETWEEN ? AND ? GROUP BY 1 ORDER BY 1`, [from, to]);
    out.fees_due = (await sql(`SELECT k.id, k.case_number, k.case_year, c.name client_name, k.fees_agreed,
      COALESCE((SELECT SUM(amount) FROM finance f WHERE f.case_id=k.id AND kind='income' AND category='أتعاب'),0) paid
      FROM cases k JOIN clients c ON c.id=k.client_id WHERE k.fees_agreed>0`)).map((r) => ({ ...r, remaining: r.fees_agreed - r.paid })).filter((r) => r.remaining > 0);
    out.hearings_count = +(await one('SELECT COUNT(*) n FROM hearings WHERE hearing_date BETWEEN ? AND ?', [from, to])).n;
    if (can(ME, 'employees')) {
      out.attendance = await sql(`SELECT e.name, COUNT(a.id) days, SUM(CASE WHEN a.check_in > ? THEN 1 ELSE 0 END) late,
        COALESCE(SUM(CASE WHEN a.check_in IS NOT NULL AND a.check_out IS NOT NULL THEN ${HOURS} ELSE 0 END),0) hours
        FROM employees e LEFT JOIN attendance a ON a.employee_id=e.id AND a.work_date BETWEEN ? AND ? WHERE e.active=1 GROUP BY e.id ORDER BY e.name`, [(await getSettings()).work_start || '09:00', from, to]);
    }
    return out;
  });
  const REPORTS = {
    clients: { t: 'الموكلين', perm: 'clients', date: 'substr(c.created_at,1,10)', sql: `SELECT c.name, CASE c.client_type WHEN 'permanent' THEN 'ثابت' ELSE 'متغير' END client_type, c.national_id, c.phone, c.address, c.poa_number,
        (SELECT COUNT(*) FROM cases k WHERE k.client_id=c.id) cases_n, substr(c.created_at,1,10) created FROM clients c WHERE 1=1`,
      cols: [['name', 'الاسم'], ['client_type', 'النوع'], ['national_id', 'الرقم القومي'], ['phone', 'التليفون'], ['address', 'العنوان'], ['poa_number', 'رقم التوكيل'], ['cases_n', 'عدد القضايا'], ['created', 'تاريخ التسجيل']],
      client: 'c.id', order: 'c.name' },
    cases: { t: 'القضايا', perm: 'cases', date: 'COALESCE(k.filing_date,substr(k.created_at,1,10))', sql: `SELECT k.file_no, k.case_number||COALESCE('/'||k.case_year,'') num, c.name client, k.case_type, k.degree, k.court, k.circuit, k.subject, k.client_role, k.opponent_name, k.status, k.filing_date,
        (SELECT MIN(hearing_date) FROM hearings h WHERE h.case_id=k.id AND h.hearing_date>=ldate()) next_h, k.fees_agreed,
        COALESCE((SELECT SUM(amount) FROM finance f WHERE f.case_id=k.id AND kind='income' AND category='أتعاب'),0) paid
        FROM cases k JOIN clients c ON c.id=k.client_id WHERE 1=1`,
      cols: [['file_no', 'رقم الملف'], ['num', 'رقم القضية'], ['client', 'الموكل'], ['case_type', 'النوع'], ['degree', 'الدرجة'], ['court', 'المحكمة'], ['circuit', 'الدائرة'], ['subject', 'الموضوع'], ['client_role', 'صفة الموكل'], ['opponent_name', 'الخصم'], ['status', 'الحالة'], ['filing_date', 'تاريخ القيد'], ['next_h', 'الجلسة القادمة'], ['fees_agreed', 'الأتعاب', 'money'], ['paid', 'المدفوع', 'money']],
      client: 'k.client_id', kase: 'k.id', status: 'k.status', stbl: 'cases k', order: 'k.id DESC', sum: ['fees_agreed', 'paid'] },
    hearings: { t: 'الجلسات', perm: 'hearings', date: 'h.hearing_date', sql: `SELECT h.hearing_date, h.hearing_time, k.case_number||COALESCE('/'||k.case_year,'') num, c.name client, COALESCE(h.court,k.court) court, COALESCE(h.circuit,k.circuit) circuit, h.roll_no, h.purpose, h.decision, h.next_date, h.status, u.name lawyer
        FROM hearings h JOIN cases k ON k.id=h.case_id JOIN clients c ON c.id=k.client_id LEFT JOIN users u ON u.id=h.attended_by WHERE 1=1`,
      cols: [['hearing_date', 'التاريخ'], ['hearing_time', 'الساعة'], ['num', 'القضية'], ['client', 'الموكل'], ['court', 'المحكمة'], ['circuit', 'الدائرة'], ['roll_no', 'الرول'], ['purpose', 'المطلوب'], ['decision', 'القرار'], ['next_date', 'الجلسة التالية'], ['status', 'الحالة'], ['lawyer', 'المحامي']],
      client: 'k.client_id', kase: 'k.id', status: 'h.status', stbl: 'hearings h', order: 'h.hearing_date, h.hearing_time' },
    notices: { t: 'الإعلانات والمحضرين', perm: 'notices', date: 'COALESCE(n.delivery_date,n.hearing_date)', sql: `SELECT n.notice_number, n.notice_type, n.bailiff_office, n.recipient, n.delivery_date, n.hearing_date, n.court, c.name client, k.case_number||COALESCE('/'||k.case_year,'') num, n.status, n.received_date, n.result
        FROM notices n LEFT JOIN clients c ON c.id=n.client_id LEFT JOIN cases k ON k.id=n.case_id WHERE 1=1`,
      cols: [['notice_number', 'رقم الإعلان'], ['notice_type', 'النوع'], ['bailiff_office', 'قلم المحضرين'], ['recipient', 'المعلن إليه'], ['delivery_date', 'تاريخ التسليم'], ['hearing_date', 'تاريخ الجلسة'], ['court', 'المحكمة'], ['client', 'الموكل'], ['num', 'القضية'], ['status', 'الحالة'], ['received_date', 'تاريخ الاستلام'], ['result', 'النتيجة']],
      client: 'n.client_id', kase: 'n.case_id', status: 'n.status', stbl: 'notices n', order: 'n.hearing_date' },
    finance: { t: 'الحسابات والأتعاب', perm: 'finance', date: 'f.tx_date', sql: `SELECT f.tx_date, CASE f.kind WHEN 'income' THEN 'وارد' ELSE 'مصروف' END kind, f.category, CASE WHEN f.kind='income' THEN f.amount ELSE 0 END income, CASE WHEN f.kind='expense' THEN f.amount ELSE 0 END expense, c.name client, k.case_number||COALESCE('/'||k.case_year,'') num, f.method, f.receipt_no, f.notes
        FROM finance f LEFT JOIN clients c ON c.id=f.client_id LEFT JOIN cases k ON k.id=f.case_id WHERE 1=1`,
      cols: [['tx_date', 'التاريخ'], ['kind', 'النوع'], ['category', 'البند'], ['income', 'وارد', 'money'], ['expense', 'مصروف', 'money'], ['client', 'الموكل'], ['num', 'القضية'], ['method', 'طريقة الدفع'], ['receipt_no', 'رقم الإيصال'], ['notes', 'ملاحظات']],
      client: 'f.client_id', kase: 'f.case_id', order: 'f.tx_date', sum: ['income', 'expense'] },
    tasks: { t: 'المهام', perm: 'tasks', date: 'COALESCE(t.due_date,substr(t.created_at,1,10))', sql: `SELECT t.title, u.name assignee, t.due_date, t.priority, t.status, k.case_number||COALESCE('/'||k.case_year,'') num, t.details
        FROM tasks t LEFT JOIN users u ON u.id=t.assigned_to LEFT JOIN cases k ON k.id=t.case_id WHERE 1=1`,
      cols: [['title', 'المهمة'], ['assignee', 'المسؤول'], ['due_date', 'الموعد'], ['priority', 'الأولوية'], ['status', 'الحالة'], ['num', 'القضية'], ['details', 'التفاصيل']],
      kase: 't.case_id', status: 't.status', stbl: 'tasks t', order: 't.due_date' },
    appointments: { t: 'المواعيد', perm: 'appointments', date: 'a.appt_date', sql: 'SELECT a.appt_date, a.appt_time, a.title, a.location, c.name client, a.notes FROM appointments a LEFT JOIN clients c ON c.id=a.client_id WHERE 1=1',
      cols: [['appt_date', 'التاريخ'], ['appt_time', 'الساعة'], ['title', 'الموعد'], ['location', 'المكان'], ['client', 'الموكل'], ['notes', 'ملاحظات']],
      client: 'a.client_id', kase: 'a.case_id', order: 'a.appt_date, a.appt_time' },
    documents: { t: 'المستندات', perm: 'documents', date: 'substr(d.created_at,1,10)', sql: `SELECT d.title, d.category, CASE d.owner_type WHEN 'client' THEN 'موكل' WHEN 'case' THEN 'قضية' WHEN 'employee' THEN 'موظف' ELSE d.owner_type END owner, d.original_name, ROUND(d.size/1024.0) kb, substr(d.created_at,1,16) created FROM documents d WHERE d.owner_type<>'employee'`,
      cols: [['title', 'العنوان'], ['category', 'التصنيف'], ['owner', 'تابع لـ'], ['original_name', 'اسم الملف'], ['kb', 'الحجم (ك.ب)'], ['created', 'تاريخ الرفع']],
      order: 'd.created_at DESC' },
    employees: { t: 'الموظفين', perm: 'employees', sql: "SELECT e.name, e.job_title, e.phone, e.national_id, e.hire_date, e.salary, e.device_pin, CASE e.active WHEN 1 THEN 'يعمل' ELSE 'متوقف' END active FROM employees e WHERE 1=1",
      cols: [['name', 'الاسم'], ['job_title', 'الوظيفة'], ['phone', 'التليفون'], ['national_id', 'الرقم القومي'], ['hire_date', 'تاريخ التعيين'], ['salary', 'المرتب', 'money'], ['device_pin', 'كود البصمة'], ['active', 'الحالة']],
      emp: 'e.id', order: 'e.name', sum: ['salary'] },
    attendance: { t: 'الحضور والانصراف', perm: 'employees', date: 'a.work_date', sql: `SELECT a.work_date, e.name, a.check_in, a.check_out,
        CASE WHEN a.check_in IS NOT NULL AND a.check_out IS NOT NULL THEN ${HOURS} END hours,
        CASE WHEN a.check_in > (SELECT COALESCE(value,'09:00') FROM settings WHERE key='work_start') THEN 'متأخر' ELSE '' END late,
        CASE COALESCE(a.source,'gps') WHEN 'gps' THEN 'الموقع' WHEN 'device' THEN 'جهاز البصمة' WHEN 'import' THEN 'ملف' ELSE 'يدوي' END source, a.notes
        FROM attendance a JOIN employees e ON e.id=a.employee_id WHERE 1=1`,
      cols: [['work_date', 'التاريخ'], ['name', 'الموظف'], ['check_in', 'الحضور'], ['check_out', 'الانصراف'], ['hours', 'الساعات'], ['late', 'تأخير'], ['source', 'المصدر'], ['notes', 'ملاحظات']],
      emp: 'a.employee_id', order: 'a.work_date, e.name', sum: ['hours'] },
  };
  on('GET', '/api/reports/types', 'reports', () => Object.entries(REPORTS).filter(([, r]) => can(ME, r.perm)).map(([k, r]) => ({ k, t: r.t, date: !!r.date, client: !!r.client, kase: !!r.kase, status: !!r.status, emp: !!r.emp })));
  on('GET', '/api/reports/data', 'reports', async (req) => {
    const r = REPORTS[req.query.type];
    if (!r || !can(ME, r.perm)) throw new HttpError(403, 'ليس لديك صلاحية لهذا التقرير');
    let s = r.sql; const p = []; const q = req.query;
    if (r.date && isDate(q.from)) { s += ` AND ${r.date} >= ?`; p.push(q.from); }
    if (r.date && isDate(q.to)) { s += ` AND ${r.date} <= ?`; p.push(q.to); }
    if (r.client && +q.client_id) { s += ` AND ${r.client} = ?`; p.push(+q.client_id); }
    if (r.kase && +q.case_id) { s += ` AND ${r.kase} = ?`; p.push(+q.case_id); }
    if (r.emp && +q.employee_id) { s += ` AND ${r.emp} = ?`; p.push(+q.employee_id); }
    if (r.status && q.status) { s += ` AND ${r.status} = ?`; p.push(String(q.status)); }
    s += ` ORDER BY ${r.order} LIMIT 20000`;
    const rows = await sql(s, p);
    const totals = {};
    (r.sum || []).forEach((k) => { totals[k] = Math.round(rows.reduce((t, x) => t + (+x[k] || 0), 0) * 100) / 100; });
    const statuses = r.status ? (await sql(`SELECT DISTINCT ${r.status} s FROM ${r.stbl} WHERE ${r.status} IS NOT NULL`)).map((x) => x.s) : [];
    return { type: q.type, title: r.t, cols: r.cols.map(([k, t, f]) => ({ k, t, f })), rows, totals, statuses };
  });

  // ================= نقطة الدخول: نفس واجهة fetch القديمة =================
  window.backendApi = async function (url, opt = {}) {
    const method = (opt.method || 'GET').toUpperCase();
    const u = new URL(url, location.origin);
    const path = u.pathname;
    const query = Object.fromEntries(u.searchParams.entries());
    const isPublic = path === '/api/login';
    if (!isPublic && !ME && !(await loadMe())) throw new HttpError(401, 'برجاء تسجيل الدخول');
    for (const r of ROUTES) {
      if (r.method !== method) continue;
      const m = path.match(r.re);
      if (!m) continue;
      if (r.perm && !can(ME, r.perm)) throw new HttpError(403, 'ليس لديك صلاحية لهذا القسم');
      const params = {}; r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
      return r.fn({ method, params, query, body: opt.body, user: ME });
    }
    throw new HttpError(404, 'غير موجود');
  };
})();
