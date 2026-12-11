/* =====================================================================
 * ชั้นเชื่อมต่อฐานข้อมูล Supabase
 * ระบบพัฒนาผลสัมฤทธิ์ NT ออนไลน์ ปีการศึกษา 2569 — ผู้พัฒนาเว็บ : นายสิทธิ แก้วรอด
 * ===================================================================== */
const sb = supabase.createClient(NT_CONFIG.SUPABASE_URL, NT_CONFIG.SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'nt69-admin-auth' }
});

function sbErr(error) {
  if (!error) return;
  const m = error.message || String(error);
  if (/JWT|jwt expired|not authenticated|row-level security/i.test(m)) throw new Error('SESSION_EXPIRED');
  throw new Error(m);
}
async function rpc(fn, args) {
  const { data, error } = await sb.rpc(fn, args || {});
  sbErr(error);
  return data;
}
/** อ่านทุกแถว (PostgREST จำกัด 1,000 แถวต่อครั้ง) */
async function fetchAll(table, columns, orderCol) {
  const out = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    let q = sb.from(table).select(columns || '*').range(from, from + size - 1);
    if (orderCol) q = q.order(orderCol, { ascending: true });
    const { data, error } = await q;
    sbErr(error);
    out.push(...data);
    if (data.length < size) break;
  }
  return out;
}
async function requireAdmin() {
  const { data } = await sb.auth.getSession();
  if (!data.session) throw new Error('SESSION_EXPIRED');
}
/** ชื่อผู้ใช้ → อีเมลบัญชี (ว่าง = admin) */
const userEmail = u => { u = String(u || '').trim().toLowerCase() || 'admin'; return u.indexOf('@') >= 0 ? u : u + '@' + NT_CONFIG.ADMIN_EMAIL.split('@')[1]; };
const thaiDigits = s => String(s === undefined || s === null ? '' : s).replace(/[๐-๙]/g, d => '๐๑๒๓๔๕๖๗๘๙'.indexOf(d));
const nowIso = () => new Date().toISOString();
const quizCount = q => {
  if (q.mode === 'fixed') return String(q.question_ids || '').split(',').filter(x => x.trim()).length;
  const f = typeof q.filter_json === 'string' ? JSON.parse(q.filter_json || '{}') : (q.filter_json || {});
  const s = (+f.easy || 0) + (+f.medium || 0) + (+f.hard || 0);
  return s > 0 ? s : (+f.total || 0);
};
const avg2 = a => a.length ? Math.round(a.reduce((s, x) => s + x, 0) / a.length * 100) / 100 : 0;
const stName = s => (s.prefix || '') + (s.first_name || '') + ' ' + (s.last_name || '');
const shuffleA = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

function cleanQuestion(q) {
  const cols = ['id', 'subject', 'grade', 'type', 'difficulty', 'tags', 'question', 'image', 'choice1', 'choice2', 'choice3', 'choice4', 'answer', 'points', 'explanation', 'explain_image', 'status'];
  const o = {};
  cols.forEach(c => { if (q[c] !== undefined) o[c] = q[c]; });
  o.type = (o.type === 'fill' || o.type === 'เติมคำ') ? 'fill' : 'mc';
  o.subject = String(o.subject || '').trim();
  o.grade = String(o.grade || '').trim();
  o.difficulty = String(o.difficulty || 'ปานกลาง').trim();
  o.tags = String(o.tags || '').split(/[,，]/).map(s => s.trim()).filter(String).join(',');
  o.points = Number(o.points) || 1;
  o.answer = String(o.answer === undefined || o.answer === null ? '' : o.answer).trim();
  o.status = o.status || 'active';
  ['question', 'image', 'choice1', 'choice2', 'choice3', 'choice4', 'explanation', 'explain_image'].forEach(c => { o[c] = String(o[c] || ''); });
  if (!o.question.trim() && !o.image) throw new Error('กรุณากรอกคำถามหรือใส่รูปภาพ');
  if (o.type === 'mc') {
    if (!/^[1-4]$/.test(o.answer)) throw new Error('เฉลยต้องเป็นหมายเลขตัวเลือก 1-4');
    if (!o['choice' + o.answer].trim()) throw new Error('ตัวเลือกที่เป็นเฉลยว่างอยู่');
  } else if (!o.answer) throw new Error('กรุณากรอกคำตอบที่ถูกต้อง');
  if (!o.id) delete o.id;
  return o;
}

const API = {
  /* ---------------- นักเรียน ---------------- */
  getAppInfo: () => rpc('get_app_info'),
  studentLogin: sid => rpc('student_login', { p_sid: thaiDigits(sid).trim() }),
  startQuiz: (sid, quizId) => rpc('start_quiz', { p_sid: sid, p_quiz: quizId }),
  submitQuiz: (token, answers, meta) => rpc('submit_quiz', { p_token: token, p_answers: answers || {}, p_meta: meta || {} }),
  getMyResult: (sid, id) => rpc('get_my_result', { p_sid: sid, p_id: id }),

  /* ---------------- ผู้ดูแลระบบ ---------------- */
  async adminLogin(username, pw) {
    const { error } = await sb.auth.signInWithPassword({ email: userEmail(username), password: String(pw || '').trim() });
    if (error) throw new Error('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
    const role = await rpc('my_role');
    if (!role) { await sb.auth.signOut(); throw new Error('บัญชีนี้ยังไม่ได้รับสิทธิ์ใช้งาน กรุณาติดต่อผู้ดูแลระบบ'); }
    return role;
  },
  async adminLogout() { await sb.auth.signOut(); return true; },
  /** คืนข้อมูลสิทธิ์ {role:'admin'|'teacher', name, class, rooms, canBank} หรือ false */
  async adminCheckSession() {
    const { data } = await sb.auth.getSession();
    if (!data.session) return false;
    try { return (await rpc('my_role')) || false; } catch (e) { return false; }
  },

  /* บัญชีครู (เฉพาะผู้ดูแลระบบ) */
  adminListTeachers: () => rpc('admin_list_teachers'),
  adminSaveTeacher: t => rpc('admin_save_teacher', {
    p_user_id: t.user_id || null, p_username: t.username || null, p_password: t.password || null,
    p_full_name: t.full_name || '', p_class: t.class || '', p_rooms: t.rooms || '', p_can_bank: !!t.can_manage_bank }),
  adminDeleteTeacher: id => rpc('admin_delete_teacher', { p_user_id: id }),
  /** สถิติการสอบรายคน (จำนวนครั้ง/คะแนนสูงสุด) */
  async adminStudentStats() {
    await requireAdmin();
    const rows = await fetchAll('results', 'id,student_id,quiz_id,percent');
    const o = {};
    rows.forEach(r => { const s = o[r.student_id] = o[r.student_id] || { n: 0, best: -1, ids: [] }; s.n++; s.best = Math.max(s.best, Number(r.percent)); s.ids.push({ id: r.id, quiz_id: r.quiz_id }); });
    return o;
  },

  /* คลังข้อสอบ */
  async adminListQuestions() { await requireAdmin(); return fetchAll('questions', '*', 'created'); },
  async adminSaveQuestion(q) {
    await requireAdmin();
    const o = cleanQuestion(q);
    o.updated = nowIso();
    const { data, error } = await sb.from('questions').upsert(o).select('id').single();
    sbErr(error);
    return data.id;
  },
  async adminDeleteQuestions(ids) {
    await requireAdmin();
    const { error } = await sb.from('questions').delete().in('id', ids || []);
    sbErr(error); return (ids || []).length;
  },
  async adminSetQuestionStatus(ids, status) {
    await requireAdmin();
    const { error } = await sb.from('questions').update({ status: status, updated: nowIso() }).in('id', ids || []);
    sbErr(error); return true;
  },
  async adminImportQuestions(rows) {
    await requireAdmin();
    const ok = [], errors = [];
    (rows || []).forEach((r, i) => {
      try { const o = cleanQuestion(Object.assign({}, r, { id: '' })); ok.push(o); }
      catch (e) { errors.push('แถว ' + (i + 1) + ': ' + e.message); }
    });
    if (ok.length) { const { error } = await sb.from('questions').insert(ok); sbErr(error); }
    return { imported: ok.length, errors: errors };
  },
  async adminUploadImage(dataUrl, name) {
    await requireAdmin();
    const m = String(dataUrl).match(/^data:(image\/[\w.+-]+);base64,(.+)$/);
    if (!m) throw new Error('ไฟล์รูปไม่ถูกต้อง');
    const bin = atob(m[2]); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const ext = (m[1].split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '');
    const path = new Date().toISOString().slice(0, 10) + '/' + Date.now() + '_' + Math.random().toString(36).slice(2, 8) + '.' + ext;
    const { error } = await sb.storage.from(NT_CONFIG.BUCKET).upload(path, new Blob([bytes], { type: m[1] }), { contentType: m[1], upsert: false });
    sbErr(error);
    return sb.storage.from(NT_CONFIG.BUCKET).getPublicUrl(path).data.publicUrl;
  },

  /* ชุดข้อสอบ */
  async adminListQuizzes() {
    await requireAdmin();
    const [qz, res] = await Promise.all([fetchAll('quizzes', '*', 'created'), fetchAll('results', 'quiz_id,percent')]);
    return qz.map(q => {
      q.filter_json = JSON.stringify(q.filter_json || {});
      q.numQuestions = quizCount(q);
      const rs = res.filter(r => r.quiz_id === q.id);
      q.attempts = rs.length;
      q.avg = avg2(rs.map(r => Number(r.percent)));
      return q;
    });
  },
  async adminSaveQuiz(q) {
    await requireAdmin();
    if (!String(q.title || '').trim()) throw new Error('กรุณาตั้งชื่อชุดข้อสอบ');
    const cols = ['id', 'title', 'subject', 'grade', 'description', 'mode', 'question_ids', 'filter_json', 'time_limit', 'show_answer', 'shuffle_questions', 'shuffle_choices', 'max_attempts', 'max_switches', 'allowed_classes', 'open_at', 'close_at', 'active'];
    const o = {};
    cols.forEach(c => { if (q[c] !== undefined) o[c] = q[c]; });
    if (typeof o.filter_json === 'string') o.filter_json = JSON.parse(o.filter_json || '{}');
    if (Array.isArray(o.question_ids)) o.question_ids = o.question_ids.join(',');
    if (o.mode === 'fixed' && !String(o.question_ids || '').trim()) throw new Error('ชุดข้อสอบแบบคงที่ต้องมีข้อสอบอย่างน้อย 1 ข้อ');
    ['shuffle_questions', 'shuffle_choices', 'active'].forEach(k => { if (o[k] !== undefined) o[k] = o[k] === true || o[k] === 'true'; });
    ['time_limit', 'max_attempts', 'max_switches'].forEach(k => { if (o[k] !== undefined) o[k] = parseInt(o[k], 10) || 0; });
    ['open_at', 'close_at'].forEach(k => { if (o[k] !== undefined) o[k] = o[k] ? new Date(o[k]).toISOString() : null; });
    o.updated = nowIso();
    if (!o.id) delete o.id;
    let r;
    if (o.id) r = await sb.from('quizzes').update(o).eq('id', o.id).select('id').single();
    else r = await sb.from('quizzes').insert(o).select('id').single();
    sbErr(r.error);
    return r.data.id;
  },
  async adminDeleteQuiz(id) {
    await requireAdmin();
    const { error } = await sb.from('quizzes').delete().eq('id', id); sbErr(error); return 1;
  },

  /* นักเรียน */
  async adminListStudents() { await requireAdmin(); return fetchAll('students', '*', 'student_id'); },
  async adminSaveStudent(s, oldId) {
    await requireAdmin();
    s = Object.assign({}, s);
    s.student_id = thaiDigits(s.student_id).trim();
    if (!s.student_id) throw new Error('กรุณากรอกเลขประจำตัวนักเรียน');
    if (!oldId || oldId !== s.student_id) {
      const { data } = await sb.from('students').select('student_id').eq('student_id', s.student_id);
      if (data && data.length) throw new Error('เลขประจำตัวนี้มีอยู่แล้ว');
    }
    if (oldId && oldId !== s.student_id) {
      const r = await sb.from('students').update(s).eq('student_id', oldId); sbErr(r.error);
    } else {
      const r = await sb.from('students').upsert(s); sbErr(r.error);
    }
    return true;
  },
  async adminDeleteStudents(ids) {
    await requireAdmin();
    for (let i = 0; i < ids.length; i += 200) {
      const { error } = await sb.from('students').delete().in('student_id', ids.slice(i, i + 200)); sbErr(error);
    }
    return ids.length;
  },
  async adminImportStudents(rows, replace) {
    await requireAdmin();
    const exist = {};
    if (replace) {
      const { error } = await sb.from('students').delete().neq('student_id', '\u0000__none__'); sbErr(error);
    } else {
      (await fetchAll('students', 'student_id')).forEach(s => exist[s.student_id] = true);
    }
    const add = []; let skip = 0;
    (rows || []).forEach(r => {
      const id = thaiDigits(r.student_id).trim();
      if (!id || exist[id]) { skip++; return; }
      exist[id] = true;
      add.push({ student_id: id, prefix: r.prefix || '', first_name: r.first_name || '', last_name: r.last_name || '',
        class: r.class || '', room: String(r.room || ''), sex: r.sex || '', no: String(r.no || '') });
    });
    for (let i = 0; i < add.length; i += 500) {
      const { error } = await sb.from('students').insert(add.slice(i, i + 500)); sbErr(error);
    }
    return { imported: add.length, skipped: skip };
  },

  /* ผลการสอบ */
  async adminListResults() {
    await requireAdmin();
    return fetchAll('results', 'id,timestamp,student_id,student_name,class,room,quiz_id,quiz_title,subject,score,total,percent,correct,num_questions,duration_sec,tab_switches,auto_submitted', 'timestamp');
  },
  async adminGetResult(id) { await requireAdmin(); return rpc('admin_get_result', { p_id: id }); },
  async adminDeleteResults(ids) {
    await requireAdmin();
    for (let i = 0; i < ids.length; i += 200) {
      const { error } = await sb.from('results').delete().in('id', ids.slice(i, i + 200)); sbErr(error);
    }
    return ids.length;
  },
  async adminDashboard(f) {
    await requireAdmin();
    f = f || {};
    const [students, quizzes, qrows, allRes] = await Promise.all([
      fetchAll('students', '*'), fetchAll('quizzes', 'id,title,subject'),
      fetchAll('questions', 'id,question,subject,difficulty,tags,answer,type'), fetchAll('results', '*', 'timestamp')]);
    const qmap = {}; qrows.forEach(q => qmap[q.id] = q);
    let res = allRes;
    if (f.quizId) res = res.filter(r => r.quiz_id === f.quizId);
    if (f.subject) res = res.filter(r => r.subject === f.subject);
    let stList = students;
    if (f.room) { res = res.filter(r => String(r.room) === String(f.room)); stList = students.filter(s => String(s.room) === String(f.room)); }
    const pct = res.map(r => Number(r.percent) || 0);
    const bestBy = {};
    res.forEach(r => { if (!bestBy[r.student_id] || Number(r.percent) > Number(bestBy[r.student_id].percent)) bestBy[r.student_id] = r; });
    const bestList = Object.values(bestBy);
    const bins = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const level = { 'ดีมาก (80-100)': 0, 'ดี (70-79)': 0, 'พอใช้ (50-69)': 0, 'ปรับปรุง (0-49)': 0 };
    bestList.forEach(r => {
      const p = Number(r.percent) || 0;
      bins[Math.min(9, Math.floor(p / 10))]++;
      if (p >= 80) level['ดีมาก (80-100)']++; else if (p >= 70) level['ดี (70-79)']++; else if (p >= 50) level['พอใช้ (50-69)']++; else level['ปรับปรุง (0-49)']++;
    });
    const rooms = {};
    students.forEach(s => { const k = String(s.room); (rooms[k] = rooms[k] || { students: 0, tested: {}, pcts: [] }).students++; });
    res.forEach(r => { const k = String(r.room); rooms[k] = rooms[k] || { students: 0, tested: {}, pcts: [] }; rooms[k].tested[r.student_id] = 1; rooms[k].pcts.push(Number(r.percent) || 0); });
    const roomKeys = Object.keys(rooms).filter(k => k !== '').sort((a, b) => (Number(a) - Number(b)) || a.localeCompare(b));
    const byRoom = roomKeys.map(k => ({ room: k, students: rooms[k].students, tested: Object.keys(rooms[k].tested).length, attempts: rooms[k].pcts.length, avg: avg2(rooms[k].pcts) }))
      .filter(x => !f.room || x.room === String(f.room));
    const byQuiz = quizzes.map(q => {
      const rs = res.filter(r => r.quiz_id === q.id), p = rs.map(r => Number(r.percent) || 0);
      return { id: q.id, title: q.title, subject: q.subject, attempts: rs.length, students: new Set(rs.map(r => r.student_id)).size,
        avg: avg2(p), max: p.length ? Math.max(...p) : 0, min: p.length ? Math.min(...p) : 0 };
    }).filter(x => x.attempts > 0 || !f.quizId || x.id === f.quizId);
    const subj = {};
    res.forEach(r => (subj[r.subject] = subj[r.subject] || []).push(Number(r.percent) || 0));
    const bySubject = Object.keys(subj).map(k => ({ subject: k, attempts: subj[k].length, avg: avg2(subj[k]) }));
    const items = {};
    res.forEach(r => (r.detail_json || []).forEach(x => {
      const it = items[x.q] = items[x.q] || { n: 0, c: 0, ans: {} };
      it.n++; it.c += x.c ? 1 : 0;
      const a = x.a === '' ? '-' : x.a; it.ans[a] = (it.ans[a] || 0) + 1;
    }));
    const itemAnalysis = Object.keys(items).map(id => {
      const q = qmap[id] || {};
      return { id: id, question: String(q.question || '(ลบแล้ว)').replace(/\[img:[^\]]+\]\n?/g, '[รูป] ').slice(0, 120), subject: q.subject || '',
        difficulty: q.difficulty || '', tags: q.tags || '', answer: q.answer || '', type: q.type || 'mc',
        n: items[id].n, correct: items[id].c, p: Math.round(items[id].c / items[id].n * 10000) / 100, answers: items[id].ans };
    }).sort((a, b) => a.p - b.p);
    const tagStat = {};
    itemAnalysis.forEach(it => String(it.tags).split(',').map(s => s.trim()).filter(String).forEach(t => {
      const s = tagStat[t] = tagStat[t] || { n: 0, c: 0 }; s.n += it.n; s.c += it.correct;
    }));
    const byTag = Object.keys(tagStat).map(k => ({ tag: k, n: tagStat[k].n, p: Math.round(tagStat[k].c / tagStat[k].n * 10000) / 100 })).sort((a, b) => a.p - b.p);
    const slim = r => ({ id: r.id, student_id: r.student_id, student_name: r.student_name, room: String(r.room), quiz_title: r.quiz_title,
      percent: Number(r.percent), score: Number(r.score), total: Number(r.total), timestamp: r.timestamp, tab_switches: Number(r.tab_switches), auto_submitted: r.auto_submitted });
    const tested = new Set(res.map(r => r.student_id));
    const daily = {};
    res.forEach(r => { const d = new Date(r.timestamp).toLocaleDateString('sv-SE'); (daily[d] = daily[d] || []).push(Number(r.percent) || 0); });
    return {
      kpi: { students: stList.length, tested: bestList.length, attempts: res.length, avg: avg2(pct),
        max: pct.length ? Math.max(...pct) : 0, min: pct.length ? Math.min(...pct) : 0,
        questions: qrows.length, quizzes: quizzes.length, suspicious: res.filter(r => Number(r.tab_switches) > 0).length },
      bins: bins, level: level, byRoom: byRoom, byQuiz: byQuiz, bySubject: bySubject, itemAnalysis: itemAnalysis, byTag: byTag,
      top: bestList.sort((a, b) => Number(b.percent) - Number(a.percent)).slice(0, 10).map(slim),
      recent: res.slice().sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp))).slice(0, 15).map(slim),
      suspicious: res.filter(r => Number(r.tab_switches) > 0).sort((a, b) => b.tab_switches - a.tab_switches).slice(0, 30).map(slim),
      notTested: stList.filter(s => !tested.has(s.student_id)).map(s => ({ student_id: s.student_id, name: stName(s), room: String(s.room), no: String(s.no || '') })),
      trend: Object.keys(daily).sort().map(d => ({ date: d, attempts: daily[d].length, avg: avg2(daily[d]) })),
      quizzes: quizzes.map(q => ({ id: q.id, title: q.title, subject: q.subject })),
      rooms: roomKeys
    };
  },

  /* ตั้งค่า */
  async adminGetSettings() {
    await requireAdmin();
    const rows = await fetchAll('settings', 'key,value');
    const o = {}; rows.forEach(r => o[r.key] = r.value);
    o.webAppUrl = location.origin + location.pathname;
    o.sheetUrl = 'https://supabase.com/dashboard/project/' + NT_CONFIG.PROJECT_REF + '/editor';
    o.storageUrl = 'https://supabase.com/dashboard/project/' + NT_CONFIG.PROJECT_REF + '/storage/buckets/' + NT_CONFIG.BUCKET;
    return o;
  },
  async adminSaveSettings(obj) {
    await requireAdmin();
    const rows = ['APP_TITLE', 'ACADEMIC_YEAR', 'SCHOOL_NAME', 'AREA_NAME', 'ANNOUNCEMENT', 'LOGO_URL']
      .filter(k => obj[k] !== undefined).map(k => ({ key: k, value: obj[k] }));
    const { error } = await sb.from('settings').upsert(rows); sbErr(error); return true;
  },
  async adminChangePassword(oldPw, newPw) {
    await requireAdmin();
    if (String(newPw || '').length < 6) throw new Error('รหัสผ่านใหม่ต้องยาวอย่างน้อย 6 ตัวอักษร');
    const { data: ses } = await sb.auth.getSession();
    const chk = await sb.auth.signInWithPassword({ email: ses.session.user.email, password: String(oldPw) });
    if (chk.error) throw new Error('รหัสผ่านเดิมไม่ถูกต้อง');
    const { error } = await sb.auth.updateUser({ password: String(newPw) });
    if (error) throw new Error(error.message);
    return true;
  }
};

/* ให้โค้ดหน้าเว็บเดิมเรียกใช้ได้เหมือนเดิม */
function api(fn, ...args) {
  if (!API[fn]) return Promise.reject(new Error('ไม่พบฟังก์ชัน ' + fn));
  return Promise.resolve().then(() => API[fn](...args));
}
async function adm(fn, ...args) {
  try { return await api(fn, ...args); }
  catch (e) {
    if (String(e && e.message || e).indexOf('SESSION_EXPIRED') >= 0) {
      toast('หมดเวลาการเข้าสู่ระบบ กรุณาเข้าสู่ระบบใหม่', 'warning');
      adminLogoutLocal();
    }
    throw e;
  }
}
