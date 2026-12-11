/* ===================== COMMON ===================== */
const S = { info: null, home: null, sid: null, admTok: null, questions: null, quizzes: null, students: null, results: null };
const LS = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { } }
};
const SS = {
  get(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) { } },
  del(k) { try { sessionStorage.removeItem(k); } catch (e) { } }
};

/** แปลงเวลา ISO เป็นค่าสำหรับช่อง datetime-local (เวลาเครื่อง) */
function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
}
function errMsg(e) { return String(e && e.message || e).replace(/^Error:\s*/, ''); }

function $(id) { return document.getElementById(id); }
function esc(s) {
  return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
/** ข้อความ + รูปแบบ [img:URL] + ขึ้นบรรทัดใหม่ */
/** แปลงลิงก์ Google Drive (file/d/ID/view, open?id=ID, uc?id=ID) เป็นลิงก์รูปภาพที่แสดงผลได้ */
function imgUrl(u) {
  u = String(u || '').trim();
  const m = u.match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=|thumbnail\?id=)([\w-]{20,})/);
  return m ? 'https://lh3.googleusercontent.com/d/' + m[1] : u;
}
function rich(s) {
  return esc(s)
    .replace(/\[img:((?:https?:\/\/|data:image\/)[^\]\s]+)\]/g, (m, u) => `<img src="${imgUrl(u)}" class="q-img-inline" loading="lazy" alt="">`)
    .replace(/\n/g, '<br>');
}
function imgTag(u, cls) { return u ? `<img src="${esc(imgUrl(u))}" class="${cls || 'q-img'}" loading="lazy" alt="">` : ''; }
function truthy(v) { return v === true || ['true', '1', 'yes', 'ใช่'].indexOf(String(v).toLowerCase()) >= 0; }
function thaiNum(s) { return String(s).replace(/[๐-๙]/g, d => '๐๑๒๓๔๕๖๗๘๙'.indexOf(d)); }
function fmtDate(s) {
  if (!s) return '-';
  const d = new Date(s);
  if (isNaN(d)) return esc(s);
  return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }) + ' ' +
    d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
}
function fmtDur(sec) {
  sec = Number(sec) || 0;
  const m = Math.floor(sec / 60), s = sec % 60;
  return m + ' นาที ' + s + ' วินาที';
}
function pctColor(p) { return p >= 80 ? '#16a34a' : p >= 70 ? '#2563eb' : p >= 50 ? '#f59e0b' : '#dc2626'; }
function levelText(p) { return p >= 80 ? 'ดีมาก' : p >= 70 ? 'ดี' : p >= 50 ? 'พอใช้' : 'ปรับปรุง'; }
function subjCls(s) { return /ไทย/.test(s) ? 'thai' : /คณิต/.test(s) ? 'math' : ''; }
function uniq(a) { return [...new Set(a.filter(x => x !== '' && x !== undefined && x !== null))]; }

function show(id) {
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === id));
  window.scrollTo(0, 0);
  renderTopRight(id);
}
function renderTopRight(id) {
  const tr = $('topRight');
  if (id === 'v-admin') tr.innerHTML = (S.role ? `<span class="role-chip d-none d-md-inline align-self-center"><i class="bi ${S.role.role === 'admin' ? 'bi-shield-check' : 'bi-person-badge'}"></i> ${esc(S.role.name)}</span>` : '') + `<button class="btn btn-light btn-sm rounded-pill" onclick="adminLogout()"><i class="bi bi-box-arrow-right"></i><span class="d-none d-sm-inline"> ออกจากระบบ</span></button>`;
  else tr.innerHTML = '';
}
function loading(on, msg) {
  $('loading').classList.toggle('show', !!on);
  $('loadingMsg').textContent = msg || 'กำลังโหลด...';
}
function toast(msg, type) {
  const c = { success: 'text-bg-success', danger: 'text-bg-danger', warning: 'text-bg-warning', info: 'text-bg-primary' }[type || 'success'];
  const el = document.createElement('div');
  el.className = `toast align-items-center border-0 ${c}`;
  el.innerHTML = `<div class="d-flex"><div class="toast-body">${esc(msg)}</div><button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast"></button></div>`;
  $('toasts').appendChild(el);
  const t = new bootstrap.Toast(el, { delay: 3500 });
  t.show();
  el.addEventListener('hidden.bs.toast', () => el.remove());
}
function confirmBox(title, body, opt) {
  opt = opt || {};
  return new Promise(res => {
    $('mcTitle').textContent = title;
    $('mcBody').innerHTML = body || '';
    $('mcIcon').textContent = opt.icon || '❓';
    $('mcYes').textContent = opt.yes || 'ตกลง';
    $('mcYes').className = 'btn rounded-pill px-4 ' + (opt.danger ? 'btn-danger' : 'btn-primary');
    $('mcNo').style.display = opt.noCancel ? 'none' : '';
    const m = bootstrap.Modal.getOrCreateInstance($('mConfirm'));
    let answered = false;
    $('mcYes').onclick = () => { answered = true; m.hide(); res(true); };
    $('mcNo').onclick = () => { answered = true; m.hide(); res(false); };
    $('mConfirm').addEventListener('hidden.bs.modal', () => { if (!answered) res(false); }, { once: true });
    m.show();
  });
}
function alertBox(title, body, icon) { return confirmBox(title, body, { noCancel: true, icon: icon || 'ℹ️' }); }
function modal(title, html, size) {
  $('mgTitle').innerHTML = title;
  $('mgBody').innerHTML = html;
  const d = $('mGeneric').querySelector('.modal-dialog');
  d.className = 'modal-dialog modal-dialog-scrollable ' + (size || 'modal-lg');
  bootstrap.Modal.getOrCreateInstance($('mGeneric')).show();
}

/** ย่อรูปก่อนอัปโหลด */
function resizeImage(file, max) {
  max = max || 1280;
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => {
      const img = new Image();
      img.onload = () => {
        let w = img.width, h = img.height;
        if (w <= max && h <= max && file.size < 400000) return res(r.result);
        const sc = Math.min(1, max / Math.max(w, h));
        w = Math.round(w * sc); h = Math.round(h * sc);
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const x = c.getContext('2d');
        x.fillStyle = '#fff'; x.fillRect(0, 0, w, h);
        x.drawImage(img, 0, 0, w, h);
        res(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => res(r.result);
      img.src = r.result;
    };
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

/** แสดงรายการเฉลยรายข้อ (ใช้ทั้งนักเรียนและครู) */
function renderReviewItems(res) {
  if (res.mode === 'score') {
    return `<div class="alert alert-info rounded-4"><i class="bi bi-info-circle"></i> ครูตั้งค่าให้แสดงเฉพาะคะแนนรวม ${res.items && res.items.length ? '' : '— เฉลยจะเปิดให้ดูภายหลัง'}</div>`;
  }
  if (res.mode === 'items') {
    return `<div class="card"><div class="card-body"><h6>ผลรายข้อ</h6><div class="mini-grid">` +
      res.items.map(it => `<div class="${it.correct ? 'bg-success-subtle text-success' : 'bg-danger-subtle text-danger'}">${it.no}<br>${it.correct ? '<i class="bi bi-check-lg"></i>' : '<i class="bi bi-x-lg"></i>'}</div>`).join('') +
      `</div></div></div>`;
  }
  return res.items.map(it => {
    let body = '';
    if (it.type === 'fill') {
      body = `<div class="row g-2 mt-1">
        <div class="col-sm-6"><div class="p-2 rounded-3 ${it.correct ? 'bg-success-subtle' : 'bg-danger-subtle'}"><small class="text-secondary">คำตอบของนักเรียน</small><div class="fw-semibold">${esc(it.studentAnswer || '(ไม่ได้ตอบ)')}</div></div></div>
        <div class="col-sm-6"><div class="p-2 rounded-3 bg-success-subtle"><small class="text-secondary">คำตอบที่ถูกต้อง</small><div class="fw-semibold">${esc(it.answer)}</div></div></div></div>`;
    } else {
      body = it.choices.map((c, i) => {
        const isAns = String(c.k) === String(it.answer);
        const isMine = String(c.k) === String(it.studentAnswer);
        const cls = isAns ? 'right' : (isMine ? 'wrong' : '');
        const tag = isAns ? '<span class="badge bg-success ms-auto">เฉลย</span>' : (isMine ? '<span class="badge bg-danger ms-auto">คำตอบของนักเรียน</span>' : '');
        return `<div class="choice static ${cls}"><span class="lbl">${c.k}</span><span class="flex-grow-1">${rich(c.t)}</span>${tag}</div>`;
      }).join('');
      if (!it.studentAnswer) body = `<div class="small text-danger mb-1"><i class="bi bi-dash-circle"></i> ไม่ได้ตอบข้อนี้</div>` + body;
    }
    const ex = (it.explanation || it.explainImage) ? `<div class="explain mt-2"><div class="fw-semibold text-info-emphasis"><i class="bi bi-lightbulb"></i> คำอธิบายเฉลย</div>${rich(it.explanation)}${imgTag(it.explainImage)}</div>` : '';
    return `<div class="card review-item ${it.correct ? '' : 'bad'} mb-3"><div class="card-body">
      <div class="d-flex align-items-start mb-2"><span class="q-no ${it.correct ? 'bg-success' : 'bg-danger'}">${it.no}</span>
        <div class="q-text flex-grow-1">${rich(it.question)}</div>
        <span class="badge ${it.correct ? 'bg-success' : 'bg-danger'} ms-2">${it.correct ? '✓ ถูก' : '✗ ผิด'}</span></div>
      ${imgTag(it.image)}${body}${ex}</div></div>`;
  }).join('');
}

/* ---------- boot ---------- */
window.addEventListener('load', async () => {
  try {
    const info = await api('getAppInfo');
    applyInfo(info);
  } catch (e) {
    toast('ยังไม่ได้ติดตั้งระบบ: ' + errMsg(e), 'danger');
  }
  const pending = LS.get('nt_exam');
  if (pending && pending.token) {
    resumeExam(pending);
  } else if ((START_PAGE || '').toLowerCase() === 'admin' || SS.get('nt_adm')) {
    loading(true, 'กำลังตรวจสอบการเข้าสู่ระบบ...');
    const ok = await api('adminCheckSession');
    loading(false);
    if (ok) { S.admTok = 'ok'; S.role = ok; SS.set('nt_adm', 'ok'); enterAdmin(); } else { SS.del('nt_adm'); show('v-adminlogin'); }
  } else if (SS.get('nt_sid')) {
    doStudentLogin(SS.get('nt_sid'));
  } else {
    show('v-login');
  }
});

function applyInfo(info) {
  S.info = info;
  $('hTitle').textContent = info.title;
  $('hYear').textContent = info.year;
  $('hSchool').textContent = info.school;
  $('hArea').textContent = info.area.replace('สำนักงานเขตพื้นที่การศึกษาประถมศึกษา', 'สพป.');
  $('fSchool').textContent = info.school;
  $('fArea').textContent = info.area;
  $('fDev').textContent = info.developer;
  if (info.logo) $('appLogo').innerHTML = `<img src="${esc(imgUrl(info.logo))}" alt="โลโก้โรงเรียน" onerror="this.parentNode.innerHTML='<i class=\\'bi bi-mortarboard-fill\\'></i>'">`;
  else $('appLogo').innerHTML = '<i class="bi bi-mortarboard-fill"></i>';
  if (info.announcement) {
    $('loginAnnounce').innerHTML = '<i class="bi bi-megaphone"></i> ' + rich(info.announcement);
    $('loginAnnounce').classList.remove('d-none');
  }
}
