/* ===================== ADMIN ===================== */
const charts = {};
let bankPage = 1, bankSel = new Set(), stuSel = new Set(), resSel = new Set();
let importRows = [], pickSel = new Set();
const PAGE = 50;

function showAdminLogin() {
  if (S.admTok) return enterAdmin();
  show('v-adminlogin');
  setTimeout(() => $('inPw').focus(), 200);
}

$('fAdminLogin').addEventListener('submit', async e => {
  e.preventDefault();
  loading(true, 'กำลังเข้าสู่ระบบ...');
  try {
    S.role = await api('adminLogin', $('inUser').value, $('inPw').value);
    S.admTok = 'ok';
    SS.set('nt_adm', 'ok');
    $('inPw').value = '';
    enterAdmin();
  } catch (err) { alertBox('เข้าสู่ระบบไม่สำเร็จ', esc(errMsg(err)), '🔒'); }
  finally { loading(false); }
});

/** แท็บที่แต่ละบทบาทใช้ได้ */
function allowedPanes() {
  const r = S.role || {};
  if (r.role === 'admin') return null; // ทุกแท็บ
  const p = ['p-dash', 'p-students', 'p-results', 'p-settings'];
  if (r.canBank) p.push('p-bank', 'p-import', 'p-quiz');
  return p;
}
function applyRole() {
  const r = S.role || {};
  const allow = allowedPanes();
  document.body.classList.toggle('role-teacher', r.role !== 'admin');
  document.querySelectorAll('#adminNav .nav-link').forEach(a => {
    a.parentNode.classList.toggle('d-none', !!allow && allow.indexOf(a.dataset.pane) < 0);
  });
  const bar = $('roleBar');
  if (r.role === 'teacher') {
    bar.innerHTML = `<i class="bi bi-person-badge"></i> <b>${esc(r.name)}</b> · ครูประจำชั้น ${esc(r.class || '')} ห้อง ${esc((r.rooms || []).join(', '))} — แสดงเฉพาะนักเรียนและผลการสอบของห้องที่รับผิดชอบ` +
      (r.canBank ? ' · มีสิทธิ์จัดการคลังข้อสอบ' : '');
    bar.classList.remove('d-none');
  } else bar.classList.add('d-none');
}
function enterAdmin() {
  applyRole();
  show('v-admin');
  openPane('p-dash');
}
async function adminLogout() {
  try { await api('adminLogout', S.admTok); } catch (e) { }
  adminLogoutLocal();
}
function adminLogoutLocal() {
  S.admTok = null; S.role = null; SS.del('nt_adm');
  S.questions = S.quizzes = S.students = S.results = S.stats = S.teachers = null;
  document.body.classList.remove('role-teacher');
  show('v-login');
}

document.querySelectorAll('#adminNav .nav-link').forEach(a => a.addEventListener('click', e => {
  e.preventDefault(); openPane(a.dataset.pane);
}));

function openPane(id) {
  const allow = allowedPanes();
  if (allow && allow.indexOf(id) < 0) id = 'p-dash';
  document.querySelectorAll('#adminNav .nav-link').forEach(a => a.classList.toggle('active', a.dataset.pane === id));
  document.querySelectorAll('.apane').forEach(p => p.classList.toggle('active', p.id === id));
  ({
    'p-dash': loadDashboard, 'p-bank': () => loadBank(), 'p-import': () => { }, 'p-quiz': loadQuizzes,
    'p-students': () => loadStudents(), 'p-results': () => loadResults(), 'p-settings': loadSettings, 'p-teachers': loadTeachers
  })[id]();
}

function fillSelect(el, values, allLabel, cur) {
  el.innerHTML = (allLabel ? `<option value="">${allLabel}</option>` : '') +
    values.map(v => `<option value="${esc(v.value !== undefined ? v.value : v)}">${esc(v.label !== undefined ? v.label : v)}</option>`).join('');
  if (cur !== undefined) el.value = cur;
}

async function ensureQuestions(force) {
  if (!S.questions || force) S.questions = await adm('adminListQuestions');
  const tags = uniq(S.questions.flatMap(q => String(q.tags).split(',').map(s => s.trim())));
  $('dlTags').innerHTML = tags.map(t => `<option>${esc(t)}</option>`).join('');
  const subs = uniq(S.questions.map(q => q.subject).concat(['คณิตศาสตร์', 'ภาษาไทย']));
  $('dlSubject').innerHTML = subs.map(t => `<option>${esc(t)}</option>`).join('');
  return S.questions;
}

/* ===================== DASHBOARD ===================== */
async function loadDashboard() {
  loading(true, 'กำลังประมวลผล Dashboard...');
  try {
    const f = { quizId: $('dQuiz').value, subject: $('dSubject').value, room: $('dRoom').value };
    const d = await adm('adminDashboard', f);
    fillSelect($('dQuiz'), d.quizzes.map(q => ({ value: q.id, label: q.title })), 'ทุกชุด', f.quizId);
    fillSelect($('dRoom'), d.rooms.map(r => ({ value: r, label: 'ห้อง ' + r })), 'ทุกห้อง', f.room);
    renderDashboard(d);
  } catch (e) { toast(errMsg(e), 'danger'); }
  finally { loading(false); }
}

function kpi(cls, icon, v, l) {
  return `<div class="col-6 col-md-4 col-xl-2"><div class="kpi ${cls}"><div class="v">${v}</div><div class="l">${l}</div><i class="bi ${icon}"></i></div></div>`;
}

function renderDashboard(d) {
  S.notTested = d.notTested;
  const k = d.kpi;
  const pctTested = k.students ? Math.round(k.tested / k.students * 100) : 0;
  $('dashBody').innerHTML = `
  <div class="row g-3 mb-3">
    ${kpi('k1', 'bi-people-fill', k.students.toLocaleString(), 'นักเรียนทั้งหมด')}
    ${kpi('k2', 'bi-person-check-fill', k.tested.toLocaleString() + ` <small class="fs-6">(${pctTested}%)</small>`, 'นักเรียนที่เข้าสอบ')}
    ${kpi('k3', 'bi-pencil-square', k.attempts.toLocaleString(), 'จำนวนครั้งที่สอบ')}
    ${kpi('k4', 'bi-graph-up-arrow', k.avg + '%', 'คะแนนเฉลี่ย')}
    ${kpi('k6', 'bi-collection-fill', k.questions.toLocaleString(), 'ข้อสอบในคลัง')}
    ${kpi('k5', 'bi-exclamation-triangle-fill', k.suspicious.toLocaleString(), 'ครั้งที่พบสลับหน้าจอ')}
  </div>
  <div class="row g-3 mb-3">
    <div class="col-lg-8"><div class="card h-100"><div class="card-header">การกระจายคะแนน (ร้อยละ, คะแนนสูงสุดของแต่ละคน)</div><div class="card-body"><div class="chart-box"><canvas id="cBins"></canvas></div></div></div></div>
    <div class="col-lg-4"><div class="card h-100"><div class="card-header">ระดับคุณภาพ</div><div class="card-body"><div class="chart-box"><canvas id="cLevel"></canvas></div></div></div></div>
  </div>
  <div class="row g-3 mb-3">
    <div class="col-lg-6"><div class="card h-100"><div class="card-header">ผลการสอบรายห้อง</div><div class="card-body"><div class="chart-box"><canvas id="cRoom"></canvas></div>
      <div class="table-responsive mt-2"><table class="table table-sm mb-0"><thead><tr><th>ห้อง</th><th class="text-end">นักเรียน</th><th class="text-end">เข้าสอบ</th><th class="text-end">ครั้ง</th><th class="text-end">เฉลี่ย %</th></tr></thead><tbody>
      ${d.byRoom.map(r => `<tr><td>ห้อง ${esc(r.room)}</td><td class="text-end">${r.students}</td><td class="text-end">${r.tested}</td><td class="text-end">${r.attempts}</td><td class="text-end fw-semibold" style="color:${pctColor(r.avg)}">${r.avg}</td></tr>`).join('')}
      </tbody></table></div></div></div></div>
    <div class="col-lg-6"><div class="card h-100"><div class="card-header">ผลการสอบรายชุดข้อสอบ</div><div class="card-body"><div class="chart-box"><canvas id="cQuiz"></canvas></div>
      <div class="table-responsive mt-2"><table class="table table-sm mb-0"><thead><tr><th>ชุดข้อสอบ</th><th class="text-end">คน</th><th class="text-end">ครั้ง</th><th class="text-end">เฉลี่ย</th><th class="text-end">สูงสุด</th><th class="text-end">ต่ำสุด</th></tr></thead><tbody>
      ${d.byQuiz.map(r => `<tr><td class="small">${esc(r.title)}</td><td class="text-end">${r.students}</td><td class="text-end">${r.attempts}</td><td class="text-end fw-semibold" style="color:${pctColor(r.avg)}">${r.avg}</td><td class="text-end">${r.max}</td><td class="text-end">${r.min}</td></tr>`).join('')}
      </tbody></table></div></div></div></div>
  </div>
  <div class="row g-3 mb-3">
    <div class="col-lg-6"><div class="card h-100"><div class="card-header">แนวโน้มการสอบรายวัน</div><div class="card-body"><div class="chart-box"><canvas id="cTrend"></canvas></div></div></div></div>
    <div class="col-lg-6"><div class="card h-100"><div class="card-header">ร้อยละการตอบถูกตามหมวดหมู่/ตัวชี้วัด (จุดที่ควรพัฒนาอยู่ด้านบน)</div><div class="card-body">
      ${d.byTag.length ? d.byTag.map(t => `<div class="d-flex align-items-center gap-2 mb-2"><div class="small" style="width:42%">${esc(t.tag)}</div>
        <div class="pbar flex-grow-1"><div style="width:${t.p}%;background:${pctColor(t.p)}"></div></div><div class="small fw-semibold" style="width:52px;text-align:right">${t.p}%</div></div>`).join('') : '<div class="empty">ยังไม่มีข้อมูล</div>'}
    </div></div></div>
  </div>
  <div class="card mb-3"><div class="card-header d-flex align-items-center">วิเคราะห์รายข้อ (Item Analysis) <span class="small text-secondary ms-2">เรียงจากข้อที่นักเรียนตอบถูกน้อยที่สุด</span></div><div class="card-body p-0">
    <div class="table-wrap" style="max-height:440px"><table class="table table-sm table-hover align-middle mb-0"><thead><tr><th>รหัส</th><th>โจทย์</th><th>วิชา</th><th>ความยาก</th><th class="text-end">ผู้ตอบ</th><th>ร้อยละตอบถูก (p)</th><th>การเลือกตอบ</th></tr></thead><tbody>
    ${d.itemAnalysis.length ? d.itemAnalysis.map(it => `<tr><td class="small text-secondary">${esc(it.id)}</td><td class="qcell small">${rich(it.question)}</td><td class="small">${esc(it.subject)}</td>
      <td><span class="badge diff-${esc(it.difficulty)}">${esc(it.difficulty)}</span></td><td class="text-end">${it.n}</td>
      <td><div class="d-flex align-items-center gap-2"><div class="pbar flex-grow-1"><div style="width:${it.p}%;background:${pctColor(it.p)}"></div></div><b class="small">${it.p}</b></div>
        <div class="small text-secondary">${it.p < 20 ? 'ยากมาก' : it.p < 40 ? 'ค่อนข้างยาก' : it.p <= 80 ? 'ยากพอเหมาะ' : 'ง่าย'}</div></td>
      <td class="small">${it.type === 'fill' ? 'เติมคำ' : ['1', '2', '3', '4', '-'].map(c => `<span class="${String(c) === String(it.answer) ? 'fw-bold text-success' : ''}">${c === '-' ? 'ไม่ตอบ' : c}:${it.answers[c] || 0}</span>`).join(' · ')}</td></tr>`).join('')
      : '<tr><td colspan="7"><div class="empty">ยังไม่มีข้อมูลการสอบ</div></td></tr>'}
    </tbody></table></div></div></div>
  <div class="row g-3 mb-3">
    <div class="col-lg-6"><div class="card h-100"><div class="card-header"><i class="bi bi-trophy text-warning"></i> 10 อันดับคะแนนสูงสุด</div><div class="card-body p-0">${miniTable(d.top, true)}</div></div></div>
    <div class="col-lg-6"><div class="card h-100"><div class="card-header"><i class="bi bi-clock-history"></i> การสอบล่าสุด</div><div class="card-body p-0">${miniTable(d.recent)}</div></div></div>
  </div>
  <div class="row g-3">
    <div class="col-lg-6"><div class="card h-100"><div class="card-header text-danger"><i class="bi bi-exclamation-triangle"></i> รายการที่พบการสลับหน้าจอ</div><div class="card-body p-0">${miniTable(d.suspicious, false, true)}</div></div></div>
    <div class="col-lg-6"><div class="card h-100"><div class="card-header d-flex">นักเรียนที่ยังไม่เข้าสอบ <span class="badge bg-danger ms-2">${d.notTested.length}</span>
      <button class="btn btn-sm btn-outline-success ms-auto py-0" onclick="exportNotTested()"><i class="bi bi-download"></i></button></div>
      <div class="card-body p-0"><div class="table-wrap" style="max-height:340px"><table class="table table-sm mb-0"><thead><tr><th>ห้อง</th><th>เลขประจำตัว</th><th>ชื่อ-สกุล</th></tr></thead><tbody>
      ${d.notTested.slice(0, 300).map(s => `<tr><td>${esc(s.room)}</td><td>${esc(s.student_id)}</td><td>${esc(s.name)}</td></tr>`).join('') || '<tr><td colspan="3"><div class="empty">เข้าสอบครบทุกคน 🎉</div></td></tr>'}
      </tbody></table></div></div></div></div>
  </div>`;

  drawChart('cBins', 'bar', {
    labels: ['0-9', '10-19', '20-29', '30-39', '40-49', '50-59', '60-69', '70-79', '80-89', '90-100'],
    datasets: [{ label: 'จำนวนนักเรียน', data: d.bins, backgroundColor: d.bins.map((x, i) => pctColor(i * 10 + 5)), borderRadius: 6 }]
  }, { plugins: { legend: { display: false } } });
  drawChart('cLevel', 'doughnut', {
    labels: Object.keys(d.level),
    datasets: [{ data: Object.values(d.level), backgroundColor: ['#16a34a', '#2563eb', '#f59e0b', '#dc2626'] }]
  }, { plugins: { legend: { position: 'bottom' } } });
  drawChart('cRoom', 'bar', {
    labels: d.byRoom.map(r => 'ห้อง ' + r.room),
    datasets: [{ label: 'คะแนนเฉลี่ย (%)', data: d.byRoom.map(r => r.avg), backgroundColor: '#3b82f6', borderRadius: 6 },
    { label: 'เข้าสอบ (%)', data: d.byRoom.map(r => r.students ? Math.round(r.tested / r.students * 100) : 0), backgroundColor: '#a7f3d0', borderRadius: 6 }]
  }, { scales: { y: { max: 100, beginAtZero: true } } });
  drawChart('cQuiz', 'bar', {
    labels: d.byQuiz.map(r => r.title.length > 28 ? r.title.slice(0, 28) + '…' : r.title),
    datasets: [{ label: 'คะแนนเฉลี่ย (%)', data: d.byQuiz.map(r => r.avg), backgroundColor: d.byQuiz.map(r => /ไทย/.test(r.subject) ? '#fb923c' : '#8b5cf6'), borderRadius: 6 }]
  }, { indexAxis: 'y', plugins: { legend: { display: false } }, scales: { x: { max: 100, beginAtZero: true } } });
  drawChart('cTrend', 'line', {
    labels: d.trend.map(t => t.date),
    datasets: [{ label: 'คะแนนเฉลี่ย (%)', data: d.trend.map(t => t.avg), borderColor: '#2563eb', backgroundColor: 'rgba(37,99,235,.12)', fill: true, tension: .3, yAxisID: 'y' },
    { label: 'จำนวนครั้ง', data: d.trend.map(t => t.attempts), type: 'bar', backgroundColor: '#cbd5e1', yAxisID: 'y1' }]
  }, { scales: { y: { max: 100, beginAtZero: true, position: 'left' }, y1: { beginAtZero: true, position: 'right', grid: { display: false } } } });
}

function miniTable(rows, rank, sw) {
  if (!rows.length) return '<div class="empty">ยังไม่มีข้อมูล</div>';
  return `<div class="table-wrap" style="max-height:340px"><table class="table table-sm table-hover mb-0"><thead><tr>${rank ? '<th>#</th>' : ''}<th>ชื่อ-สกุล</th><th>ห้อง</th><th>ชุดข้อสอบ</th><th class="text-end">%</th>${sw ? '<th class="text-end">สลับจอ</th>' : '<th>เวลา</th>'}</tr></thead><tbody>
  ${rows.map((r, i) => `<tr style="cursor:pointer" onclick="viewResultAdmin('${r.id}')">${rank ? `<td>${i + 1}</td>` : ''}<td>${esc(r.student_name)}</td><td>${esc(r.room)}</td><td class="small">${esc(r.quiz_title)}</td>
    <td class="text-end fw-semibold" style="color:${pctColor(r.percent)}">${r.percent}</td>${sw ? `<td class="text-end text-danger fw-semibold">${r.tab_switches}${r.auto_submitted === 'switch' ? ' <i class="bi bi-send-x" title="ส่งอัตโนมัติ"></i>' : ''}</td>` : `<td class="small">${fmtDate(r.timestamp)}</td>`}</tr>`).join('')}
  </tbody></table></div>`;
}

function drawChart(id, type, data, opt) {
  if (charts[id]) charts[id].destroy();
  const el = $(id); if (!el) return;
  Chart.defaults.font.family = 'Sarabun';
  charts[id] = new Chart(el, { type: type, data: data, options: Object.assign({ responsive: true, maintainAspectRatio: false }, opt || {}) });
}

function exportNotTested() {
  const rows = S.notTested || [];
  xlsxDownload([['ห้อง', 'เลขประจำตัว', 'ชื่อ-สกุล']].concat(rows.map(r => [r.room, r.student_id, r.name])), 'นักเรียนที่ยังไม่เข้าสอบ');
}

/* ===================== QUESTION BANK ===================== */
async function loadBank(force) {
  loading(true, 'กำลังโหลดคลังข้อสอบ...');
  try {
    await ensureQuestions(force);
    const q = S.questions;
    fillSelect($('bSubject'), uniq(q.map(x => x.subject)), 'ทุกวิชา', $('bSubject').value);
    fillSelect($('bGrade'), uniq(q.map(x => x.grade)), 'ทุกชั้น', $('bGrade').value);
    fillSelect($('bTag'), uniq(q.flatMap(x => String(x.tags).split(',').map(s => s.trim()))).sort(), 'ทุกแท็ก', $('bTag').value);
    renderBank();
  } catch (e) { toast(errMsg(e), 'danger'); }
  finally { loading(false); }
}
['bSubject', 'bGrade', 'bDiff', 'bTag'].forEach(id => $(id).addEventListener('change', () => { bankPage = 1; renderBank(); }));
$('bSearch').addEventListener('input', () => { bankPage = 1; renderBank(); });

function bankFiltered() {
  const s = $('bSearch').value.trim().toLowerCase(), sub = $('bSubject').value, g = $('bGrade').value, d = $('bDiff').value, t = $('bTag').value;
  return (S.questions || []).filter(q =>
    (!sub || q.subject === sub) && (!g || q.grade === g) && (!d || q.difficulty === d) &&
    (!t || String(q.tags).split(',').map(x => x.trim()).indexOf(t) >= 0) &&
    (!s || (q.id + ' ' + q.question + ' ' + q.tags).toLowerCase().indexOf(s) >= 0));
}

function renderBank() {
  const list = bankFiltered();
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  if (bankPage > pages) bankPage = pages;
  const rows = list.slice((bankPage - 1) * PAGE, bankPage * PAGE);
  $('bankTable').innerHTML = `<table class="table table-hover align-middle mb-0"><thead><tr>
    <th><input type="checkbox" class="form-check-input" id="bAll"></th><th>รหัส</th><th>วิชา/ชั้น</th><th>โจทย์</th><th>ประเภท</th><th>ความยาก</th><th>แท็ก</th><th>เฉลย</th><th></th></tr></thead><tbody>
    ${rows.map(q => `<tr class="${q.status === 'inactive' ? 'opacity-50' : ''}">
      <td><input type="checkbox" class="form-check-input bChk" value="${esc(q.id)}" ${bankSel.has(q.id) ? 'checked' : ''}></td>
      <td class="small text-secondary">${esc(q.id)}</td>
      <td class="small"><span class="subject-pill ${subjCls(q.subject)}">${esc(q.subject)}</span><br>${esc(q.grade)}</td>
      <td class="qcell small">${rich(String(q.question).slice(0, 220))}${q.image ? `<br><img src="${esc(q.image)}" class="thumb mt-1">` : ''}</td>
      <td class="small">${q.type === 'fill' ? 'เติมคำ' : 'เลือกตอบ'}</td>
      <td><span class="badge diff-${esc(q.difficulty)}">${esc(q.difficulty)}</span></td>
      <td class="small">${String(q.tags).split(',').filter(String).map(t => `<span class="badge bg-light text-dark border me-1">${esc(t)}</span>`).join('')}</td>
      <td class="fw-semibold">${esc(String(q.answer).split('|')[0])}</td>
      <td class="text-nowrap text-end">
        <button class="btn btn-sm btn-light" title="ดูตัวอย่าง" onclick="previewQ('${q.id}')"><i class="bi bi-eye"></i></button>
        <button class="btn btn-sm btn-light" title="แก้ไข" onclick="editQuestion('${q.id}')"><i class="bi bi-pencil"></i></button>
        <button class="btn btn-sm btn-light" title="ทำสำเนา" onclick="editQuestion('${q.id}',true)"><i class="bi bi-copy"></i></button>
        <button class="btn btn-sm btn-light text-danger" title="ลบ" onclick="delQ(['${q.id}'])"><i class="bi bi-trash"></i></button></td></tr>`).join('')
    || '<tr><td colspan="9"><div class="empty"><i class="bi bi-inbox"></i>ไม่พบข้อสอบ</div></td></tr>'}
    </tbody></table>`;
  $('bankPager').innerHTML = `<span>ทั้งหมด ${list.length} ข้อ · เลือก ${bankSel.size} ข้อ</span>
    <div class="btn-group btn-group-sm"><button class="btn btn-outline-secondary" ${bankPage <= 1 ? 'disabled' : ''} onclick="bankPage--;renderBank()">‹</button>
    <button class="btn btn-outline-secondary" disabled>${bankPage}/${pages}</button>
    <button class="btn btn-outline-secondary" ${bankPage >= pages ? 'disabled' : ''} onclick="bankPage++;renderBank()">›</button></div>`;
  document.querySelectorAll('.bChk').forEach(c => c.addEventListener('change', () => { c.checked ? bankSel.add(c.value) : bankSel.delete(c.value); renderBankCount(list.length); }));
  $('bAll').addEventListener('change', e => { rows.forEach(q => e.target.checked ? bankSel.add(q.id) : bankSel.delete(q.id)); renderBank(); });
}
function renderBankCount(n) { $('bankPager').querySelector('span').textContent = `ทั้งหมด ${n} ข้อ · เลือก ${bankSel.size} ข้อ`; }

function questionPreviewHtml(q) {
  let ch = '';
  if (q.type === 'fill') ch = `<input class="form-control" disabled placeholder="ช่องเติมคำตอบ"><div class="small text-success mt-1">คำตอบ: ${esc(q.answer)}</div>`;
  else ch = [1, 2, 3, 4].filter(i => String(q['choice' + i] || '').trim() !== '').map(i =>
    `<div class="choice static ${String(q.answer) === String(i) ? 'right' : ''}"><span class="lbl">${i}</span><span>${rich(q['choice' + i])}</span></div>`).join('');
  return `<div class="d-flex align-items-start mb-2"><span class="q-no">?</span><div class="q-text">${rich(q.question)}</div></div>${imgTag(q.image)}
    <div class="mt-2">${ch}</div>
    ${q.explanation || q.explain_image ? `<div class="explain mt-2"><b><i class="bi bi-lightbulb"></i> คำอธิบายเฉลย</b><br>${rich(q.explanation)}${imgTag(q.explain_image)}</div>` : ''}`;
}
function previewQ(id) {
  const q = S.questions.find(x => x.id === id);
  modal(`ตัวอย่างข้อสอบ ${esc(id)}`, questionPreviewHtml(q));
}

function editQuestion(id, copy) {
  const q = id ? Object.assign({}, S.questions.find(x => x.id === id)) : {
    subject: $('bSubject').value || 'คณิตศาสตร์', grade: $('bGrade').value || 'ป.3', type: 'mc', difficulty: 'ปานกลาง', points: 1, answer: '1'
  };
  if (copy) q.id = '';
  $('qeTitle').textContent = !id ? 'เพิ่มข้อสอบ' : copy ? 'ทำสำเนาข้อสอบ' : 'แก้ไขข้อสอบ ' + id;
  $('qeId').value = q.id || '';
  $('qeSubject').value = q.subject || ''; $('qeGrade').value = q.grade || ''; $('qeType').value = q.type || 'mc';
  $('qeDiff').value = q.difficulty || 'ปานกลาง'; $('qePoints').value = q.points || 1; $('qeTags').value = q.tags || '';
  $('qeQuestion').value = q.question || ''; $('qeImage').value = q.image || '';
  $('qeExplain').value = q.explanation || ''; $('qeExplainImg').value = q.explain_image || '';
  $('qeFillAns').value = q.type === 'fill' ? (q.answer || '') : '';
  $('qeChoices').innerHTML = [1, 2, 3, 4].map(i => `<div class="input-group mb-2">
      <span class="input-group-text"><input class="form-check-input mt-0" type="radio" name="qeAns" value="${i}" ${String(q.answer) === String(i) ? 'checked' : ''}> <b class="ms-2">${i})</b></span>
      <input class="form-control" id="qeC${i}" value="${esc(q['choice' + i] || '')}">
      <button class="btn btn-outline-secondary" title="แทรกรูปในตัวเลือก" onclick="pickImage('qeC${i}',true)"><i class="bi bi-image"></i></button></div>`).join('');
  toggleQeType();
  updateQePreview();
  bootstrap.Modal.getOrCreateInstance($('mQuestion')).show();
}
function toggleQeType() {
  const fill = $('qeType').value === 'fill';
  $('qeChoicesBox').classList.toggle('d-none', fill);
  $('qeFillBox').classList.toggle('d-none', !fill);
}
$('qeType').addEventListener('change', () => { toggleQeType(); updateQePreview(); });
$('mQuestion').addEventListener('input', updateQePreview);
$('mQuestion').addEventListener('change', updateQePreview);

function readQe() {
  const fill = $('qeType').value === 'fill';
  const r = document.querySelector('input[name=qeAns]:checked');
  return {
    id: $('qeId').value, subject: $('qeSubject').value.trim(), grade: $('qeGrade').value.trim(), type: $('qeType').value,
    difficulty: $('qeDiff').value, points: Number($('qePoints').value) || 1, tags: $('qeTags').value,
    question: $('qeQuestion').value, image: $('qeImage').value.trim(),
    choice1: fill ? '' : $('qeC1').value, choice2: fill ? '' : $('qeC2').value, choice3: fill ? '' : $('qeC3').value, choice4: fill ? '' : $('qeC4').value,
    answer: fill ? $('qeFillAns').value.trim() : (r ? r.value : ''),
    explanation: $('qeExplain').value, explain_image: $('qeExplainImg').value.trim()
  };
}
function updateQePreview() { $('qePreview').innerHTML = questionPreviewHtml(readQe()); }

async function saveQuestion(addNext) {
  const q = readQe();
  if (!q.subject) return toast('กรุณาระบุวิชา', 'warning');
  loading(true, 'กำลังบันทึก...');
  try {
    const id = await adm('adminSaveQuestion', q);
    q.id = id;
    const i = S.questions.findIndex(x => x.id === id);
    if (i >= 0) S.questions[i] = Object.assign(S.questions[i], q); else S.questions.unshift(Object.assign({ status: 'active' }, q));
    toast('บันทึกข้อสอบ ' + id + ' แล้ว');
    renderBank();
    if (addNext) {
      editQuestion();
      $('qeSubject').value = q.subject; $('qeGrade').value = q.grade; $('qeTags').value = q.tags; $('qeDiff').value = q.difficulty; $('qeType').value = q.type; toggleQeType();
    } else bootstrap.Modal.getInstance($('mQuestion')).hide();
  } catch (e) { alertBox('บันทึกไม่สำเร็จ', esc(errMsg(e)), '⚠️'); }
  finally { loading(false); }
}

async function delQ(ids) {
  if (!ids.length) return toast('ยังไม่ได้เลือกข้อสอบ', 'warning');
  if (!await confirmBox('ลบข้อสอบ', `ต้องการลบข้อสอบ ${ids.length} ข้อ ใช่หรือไม่?<br><small>ลบแล้วไม่สามารถกู้คืนได้</small>`, { danger: true, yes: 'ลบ', icon: '🗑️' })) return;
  loading(true, 'กำลังลบ...');
  try {
    await adm('adminDeleteQuestions', ids);
    S.questions = S.questions.filter(q => ids.indexOf(q.id) < 0);
    ids.forEach(i => bankSel.delete(i));
    renderBank(); toast('ลบเรียบร้อย');
  } catch (e) { toast(errMsg(e), 'danger'); }
  finally { loading(false); }
}
async function bulkQ(act) {
  const ids = [...bankSel];
  if (act === 'delete') return delQ(ids);
  if (!ids.length) return toast('ยังไม่ได้เลือกข้อสอบ', 'warning');
  loading(true);
  try {
    await adm('adminSetQuestionStatus', ids, act);
    S.questions.forEach(q => { if (bankSel.has(q.id)) q.status = act; });
    renderBank(); toast(act === 'active' ? 'เปิดใช้งานแล้ว' : 'ปิดใช้งานแล้ว (ข้อสอบจะไม่ถูกสุ่ม)');
  } catch (e) { toast(errMsg(e), 'danger'); }
  finally { loading(false); }
}

/* image upload */
let imgTarget = null, imgInline = false;
function pickImage(target, inline) { imgTarget = target; imgInline = !!inline; $('fileImg').value = ''; $('fileImg').click(); }
$('fileImg').addEventListener('change', async () => {
  const f = $('fileImg').files[0]; if (!f) return;
  loading(true, 'กำลังอัปโหลดรูป...');
  try {
    const data = await resizeImage(f);
    const url = await adm('adminUploadImage', data, f.name);
    const el = $(imgTarget);
    if (imgInline) el.value = (el.value ? el.value + ' ' : '') + `[img:${url}]`; else el.value = url;
    updateQePreview();
    toast('อัปโหลดรูปแล้ว');
  } catch (e) { alertBox('อัปโหลดไม่สำเร็จ', esc(errMsg(e)), '⚠️'); }
  finally { loading(false); }
});

function exportQuestions() {
  const list = bankSel.size ? S.questions.filter(q => bankSel.has(q.id)) : bankFiltered();
  const head = ['รหัส', 'วิชา', 'ระดับชั้น', 'ประเภท', 'ความยาก', 'แท็ก', 'คำถาม', 'รูปคำถาม', 'ตัวเลือก1', 'ตัวเลือก2', 'ตัวเลือก3', 'ตัวเลือก4', 'เฉลย', 'คะแนน', 'คำอธิบายเฉลย', 'รูปเฉลย', 'สถานะ'];
  xlsxDownload([head].concat(list.map(q => [q.id, q.subject, q.grade, q.type, q.difficulty, q.tags, q.question, q.image, q.choice1, q.choice2, q.choice3, q.choice4, q.answer, q.points, q.explanation, q.explain_image, q.status])), 'คลังข้อสอบ NT');
}

function xlsxDownload(aoa, name) {
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'data');
  XLSX.writeFile(wb, name + '.xlsx');
}

/* ===================== IMPORT ===================== */
const QALIAS = {
  subject: ['subject', 'วิชา', 'รายวิชา'], grade: ['grade', 'ระดับชั้น', 'ชั้น'], type: ['type', 'ประเภท', 'ชนิด'],
  difficulty: ['difficulty', 'ความยาก', 'ระดับความยาก', 'ความยากง่าย'], tags: ['tags', 'tag', 'แท็ก', 'หมวดหมู่', 'ตัวชี้วัด'],
  question: ['question', 'คำถาม', 'โจทย์'], image: ['image', 'รูปคำถาม', 'รูปภาพ', 'รูป'],
  choice1: ['choice1', 'ตัวเลือก1', 'ตัวเลือกที่1', 'ก'], choice2: ['choice2', 'ตัวเลือก2', 'ตัวเลือกที่2', 'ข'],
  choice3: ['choice3', 'ตัวเลือก3', 'ตัวเลือกที่3', 'ค'], choice4: ['choice4', 'ตัวเลือก4', 'ตัวเลือกที่4', 'ง'],
  answer: ['answer', 'เฉลย', 'คำตอบ', 'คำตอบที่ถูก'], points: ['points', 'คะแนน'],
  explanation: ['explanation', 'คำอธิบายเฉลย', 'คำอธิบาย', 'อธิบาย', 'เหตุผล'], explain_image: ['explain_image', 'รูปเฉลย', 'รูปคำอธิบาย']
};
const normH = h => String(h).replace(/\s|\(|\)|_|-/g, '').toLowerCase();

function answerToNum(a) {
  a = thaiNum(String(a === undefined ? '' : a).trim()).replace(/^[\(\[]|[\)\]\.]$/g, '').trim();
  const m = { 'ก': '1', 'ข': '2', 'ค': '3', 'ง': '4', 'a': '1', 'b': '2', 'c': '3', 'd': '4' };
  if (m[a.toLowerCase()]) return m[a.toLowerCase()];
  const n = a.match(/^([1-4])\)?$/);
  return n ? n[1] : a;
}

function applyDefaults(q) {
  q.subject = String(q.subject || '').trim() || $('iSubject').value.trim();
  q.grade = String(q.grade || '').trim() || $('iGrade').value.trim();
  q.difficulty = String(q.difficulty || '').trim() || $('iDiff').value;
  const dt = $('iTags').value.split(',').map(s => s.trim()).filter(String);
  const t = String(q.tags || '').split(',').map(s => s.trim()).filter(String);
  q.tags = uniq(t.concat(dt)).join(',');
  const hasChoice = [1, 2, 3, 4].some(i => String(q['choice' + i] || '').trim() !== '');
  const ty = String(q.type || '').trim().toLowerCase();
  q.type = (ty === 'fill' || ty === 'เติมคำ' || ty === 'เติมคำตอบ' || (!ty && !hasChoice)) ? 'fill' : 'mc';
  if (q.type === 'mc') q.answer = answerToNum(q.answer); else q.answer = String(q.answer || '').trim();
  q.points = Number(q.points) || 1;
  q.errors = validateQ(q);
  return q;
}
function validateQ(q) {
  const e = [];
  if (!String(q.question || '').trim() && !q.image) e.push('ไม่มีโจทย์');
  if (q.type === 'mc') {
    const n = [1, 2, 3, 4].filter(i => String(q['choice' + i] || '').trim() !== '').length;
    if (n < 2) e.push('ตัวเลือกน้อยกว่า 2');
    if (!/^[1-4]$/.test(q.answer)) e.push('ไม่มีเฉลย/เฉลยไม่ถูกต้อง');
    else if (!String(q['choice' + q.answer] || '').trim()) e.push('ตัวเลือกที่เป็นเฉลยว่าง');
  } else if (!q.answer) e.push('ไม่มีคำตอบ');
  return e;
}

const dz = $('dropzone');
['dragover', 'dragenter'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('drag'); }));
['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('drag'); }));
dz.addEventListener('drop', e => { if (e.dataTransfer.files[0]) handleImportFile(e.dataTransfer.files[0]); });
$('fileImport').addEventListener('change', () => { const f = $('fileImport').files[0]; if (f) handleImportFile(f); $('fileImport').value = ''; });

async function handleImportFile(file) {
  loading(true, 'กำลังอ่านไฟล์ ' + file.name + ' ...');
  try {
    const buf = await file.arrayBuffer();
    let rows;
    if (/\.json$/i.test(file.name)) {
      const data = JSON.parse(new TextDecoder('utf-8').decode(buf));
      rows = (Array.isArray(data) ? data : (data.questions || [])).map(o => Object.assign({}, o));
    } else if (/\.docx$/i.test(file.name)) {
      const r = await mammoth.convertToHtml({ arrayBuffer: buf });
      rows = parseWordHtml(r.value);
    } else {
      const wb = XLSX.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const raw = XLSX.utils.sheet_to_json(ws, { defval: '', raw: false });
      rows = raw.map(r => {
        const o = {};
        Object.keys(r).forEach(h => {
          const nh = normH(h);
          Object.keys(QALIAS).forEach(k => { if (QALIAS[k].some(a => normH(a) === nh)) o[k] = r[h]; });
        });
        return o;
      }).filter(o => String(o.question || '').trim() || o.image);
    }
    importRows = rows.map(applyDefaults);
    renderImportPreview();
    if (!importRows.length) alertBox('ไม่พบข้อสอบในไฟล์', 'กรุณาตรวจสอบรูปแบบไฟล์ตามตัวอย่าง', '⚠️');
  } catch (e) { alertBox('อ่านไฟล์ไม่สำเร็จ', esc(errMsg(e)), '⚠️'); }
  finally { loading(false); }
}

/** แปลงเนื้อหา Word (HTML จาก mammoth) เป็นข้อสอบ */
function parseWordHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const lines = [];
  [...doc.body.querySelectorAll('p,li,h1,h2,h3,h4,h5,h6')].filter(el => !el.querySelector('p,li')).forEach(el => {
    const li = el.tagName === 'LI';
    const parts = el.innerHTML.split(/<br\s*\/?>/i);
    parts.forEach((part, pi) => {
      const tmp = document.createElement('div'); tmp.innerHTML = part;
      const imgs = [...tmp.querySelectorAll('img')].map(i => i.getAttribute('src')).filter(Boolean);
      const text = tmp.textContent.replace(/ /g, ' ').trim();
      if (text || imgs.length) lines.push({ text: text, imgs: imgs, li: li && pi === 0 });
    });
  });

  return parseQuestionLines(lines);
}

/** แปลงบรรทัดข้อความ [{text, imgs, li}] เป็นข้อสอบ */
function parseQuestionLines(lines) {
  const out = [];
  let cur = null, stage = null;
  const defs = {};
  const DIR = /^@?\s*(วิชา|ระดับชั้น|ชั้น|ความยาก|แท็ก|หมวดหมู่|ตัวชี้วัด|ประเภท)\s*[:：]\s*(.+)$/;
  const QN = /^(?:ข้อ(?:ที่)?\s*)?(\d{1,3})\s*[\.．](?!\d)\s*(.*)$/;
  const QN2 = /^ข้อ(?:ที่)?\s*(\d{1,3})\s*[:)]?\s*(.*)$/;
  const ANS = /^(?:เฉลย|คำตอบ|ตอบ|answer|ans)\s*[:：.]?\s*(.+)$/i;
  const EXP = /^(?:อธิบาย|คำอธิบาย(?:เฉลย)?|เหตุผล|แนวคิด|วิธีคิด|explanation)\s*[:：.]?\s*(.*)$/i;
  const CMARK = /(^|\s)(\*?)\s*(\(([1-4])\)|([1-4])\)|(ก|ข|ค|ง)\s*[\.\)]|([a-dA-D])[\.\)])\s*/g;

  const newQ = (text, no) => {
    cur = { no: no, question: text || '', image: '', choices: [], answer: '', explanation: '', explain_image: '', star: '' };
    Object.assign(cur, defs);
    out.push(cur); stage = 'q';
  };
  const choiceIndex = m => m[4] || m[5] || (m[6] ? String('กขคง'.indexOf(m[6]) + 1) : '') || (m[7] ? String('abcd'.indexOf(m[7].toLowerCase()) + 1) : '');
  const splitChoices = text => {
    const ms = [...text.matchAll(CMARK)];
    if (!ms.length || ms[0].index !== 0) return null;
    const res = [];
    let expect = Number(choiceIndex(ms[0]));
    const good = [];
    ms.forEach(m => { if (Number(choiceIndex(m)) === expect) { good.push(m); expect++; } });
    good.forEach((m, i) => {
      const start = m.index + m[0].length;
      const end = i + 1 < good.length ? good[i + 1].index : text.length;
      res.push({ k: Number(choiceIndex(m)), star: !!m[2], t: text.slice(start, end).trim() });
    });
    return res;
  };
  const mapKey = k => ({ 'วิชา': 'subject', 'ระดับชั้น': 'grade', 'ชั้น': 'grade', 'ความยาก': 'difficulty', 'แท็ก': 'tags', 'หมวดหมู่': 'tags', 'ตัวชี้วัด': 'tags', 'ประเภท': 'type' })[k];
  const addImgs = imgs => {
    if (!cur || !imgs.length) return;
    imgs.forEach(src => {
      if (stage === 'q') { if (!cur.image) cur.image = src; else cur.question += ` [img:${src}]`; }
      else if (stage === 'c' && cur.choices.length) { const c = cur.choices[cur.choices.length - 1]; c.t += ` [img:${src}]`; }
      else if (stage === 'e' || stage === 'a') { if (!cur.explain_image) cur.explain_image = src; else cur.explanation += ` [img:${src}]`; }
    });
  };

  lines.forEach(L => {
    const t = L.text;
    let m;
    if (t && (m = t.match(DIR))) {
      const k = mapKey(m[1]);
      defs[k] = m[2].trim();
      if (cur && stage === 'q' && !cur.question.trim()) cur[k] = defs[k];
      return;
    }
    if (t && cur && (m = t.match(ANS))) { cur.answer = m[1].trim(); stage = 'a'; addImgs(L.imgs); return; }
    if (t && cur && (m = t.match(EXP))) { cur.explanation = m[1].trim(); stage = 'e'; addImgs(L.imgs); return; }
    if (t && (m = t.match(QN) || t.match(QN2))) {
      const no = Number(m[1]);
      const looksChoice = cur && !cur.answer && stage !== 'e' && cur.choices.length < 4 && no === cur.choices.length + 1 && no <= 4 && cur.question && !(cur.no && no === cur.no + 1 && cur.choices.length === 0);
      if (!looksChoice) { newQ(m[2], no); addImgs(L.imgs); return; }
      cur.choices.push({ k: no, t: m[2] }); stage = 'c'; addImgs(L.imgs); return;
    }
    if (t && cur && stage !== 'e' && stage !== 'a') {
      const cs = splitChoices(t);
      if (cs) { cs.forEach(c => { cur.choices.push(c); if (c.star) cur.star = String(cur.choices.length); }); stage = 'c'; addImgs(L.imgs); return; }
    }
    if (L.li && (!cur || stage === 'a' || stage === 'e')) { newQ(t, null); addImgs(L.imgs); return; }
    if (L.li && cur && cur.question && cur.choices.length < 4 && (stage === 'q' || stage === 'c')) {
      cur.choices.push({ k: cur.choices.length + 1, t: t }); stage = 'c'; addImgs(L.imgs); return;
    }
    if (!cur) return;
    if (stage === 'q') { if (t) cur.question += (cur.question ? '\n' : '') + t; addImgs(L.imgs); }
    else if (stage === 'c') {
      if (t && cur.choices.length) cur.choices[cur.choices.length - 1].t += ' ' + t;
      addImgs(L.imgs);
    }
    else if (stage === 'e') { if (t) cur.explanation += (cur.explanation ? '\n' : '') + t; addImgs(L.imgs); }
    else if (stage === 'a') { if (t) { cur.explanation += (cur.explanation ? '\n' : '') + t; stage = 'e'; } addImgs(L.imgs); }
  });

  return out.map(q => {
    const o = {
      subject: q.subject, grade: q.grade, difficulty: q.difficulty, tags: q.tags, type: q.type,
      question: q.question.trim(), image: q.image, answer: q.answer || q.star,
      explanation: q.explanation.trim(), explain_image: q.explain_image
    };
    q.choices.slice(0, 4).forEach((c, i) => o['choice' + (i + 1)] = c.t.replace(/^\*\s*/, '').trim());
    return o;
  });
}

function renderImportPreview() {
  const ok = importRows.filter(q => !q.errors.length).length;
  const imgs = countImportImages();
  $('importPreviewCard').classList.remove('d-none');
  $('importSummary').innerHTML = `พบ <b>${importRows.length}</b> ข้อ · <span class="text-success">ถูกต้อง ${ok}</span> · <span class="text-danger">มีปัญหา ${importRows.length - ok}</span>${imgs ? ' · รูปภาพ ' + imgs + ' รูป' : ''}`;
  $('importTable').innerHTML = `<table class="table table-sm align-middle mb-0"><thead><tr><th>#</th><th>สถานะ</th><th>วิชา/ชั้น</th><th>โจทย์</th><th>ตัวเลือก</th><th>เฉลย</th><th>ความยาก/แท็ก</th><th></th></tr></thead><tbody>
  ${importRows.map((q, i) => `<tr class="${q.errors.length ? 'table-danger' : ''}"><td>${i + 1}</td>
    <td class="small">${q.errors.length ? '<span class="text-danger">' + q.errors.map(esc).join('<br>') + '</span>' : '<span class="text-success"><i class="bi bi-check-circle"></i> พร้อม</span>'}</td>
    <td class="small">${esc(q.subject)}<br>${esc(q.grade)}</td>
    <td class="qcell small">${rich(q.question)}${q.image ? `<br><img src="${esc(q.image)}" class="thumb">` : ''}</td>
    <td class="small">${q.type === 'fill' ? '<i>เติมคำ</i>' : [1, 2, 3, 4].map(k => q['choice' + k] ? `${k}) ${rich(q['choice' + k])}` : '').filter(String).join('<br>')}</td>
    <td class="fw-semibold">${esc(q.answer)}</td>
    <td class="small">${esc(q.difficulty)}<br>${esc(q.tags)}</td>
    <td><button class="btn btn-sm btn-light text-danger" onclick="importRows.splice(${i},1);renderImportPreview()"><i class="bi bi-x-lg"></i></button></td></tr>`).join('')}
  </tbody></table>`;
}
function clearImport() { importRows = []; $('importPreviewCard').classList.add('d-none'); }
function countImportImages() {
  let n = 0;
  importRows.forEach(q => Object.keys(q).forEach(k => { if (typeof q[k] === 'string') n += (q[k].match(/data:image\//g) || []).length; }));
  return n;
}

async function confirmImport() {
  const rows = importRows.filter(q => !q.errors.length);
  if (!rows.length) return toast('ไม่มีข้อที่พร้อมนำเข้า', 'warning');
  if (!await confirmBox('ยืนยันการนำเข้า', `นำเข้าข้อสอบ ${rows.length} ข้อ เข้าสู่คลังข้อสอบ`, { yes: 'นำเข้า', icon: '📥' })) return;
  try {
    // 1) อัปโหลดรูปภาพจากไฟล์ Word ไปยัง Supabase Storage
    const urls = {};
    const all = [];
    rows.forEach(q => Object.keys(q).forEach(k => {
      if (typeof q[k] === 'string') (q[k].match(/data:image\/[\w.+-]+;base64,[A-Za-z0-9+/=]+/g) || []).forEach(d => { if (all.indexOf(d) < 0) all.push(d); });
    }));
    for (let i = 0; i < all.length; i++) {
      loading(true, `กำลังอัปโหลดรูปภาพ ${i + 1}/${all.length} ...`);
      const blob = await (await fetch(all[i])).blob();
      const small = await resizeImage(blob, 2000);
      urls[all[i]] = await adm('adminUploadImage', small, 'import_' + (i + 1));
    }
    const clean = rows.map(q => {
      const o = {};
      ['subject', 'grade', 'type', 'difficulty', 'tags', 'question', 'image', 'choice1', 'choice2', 'choice3', 'choice4', 'answer', 'points', 'explanation', 'explain_image'].forEach(k => {
        let v = q[k] === undefined ? '' : q[k];
        if (typeof v === 'string') Object.keys(urls).forEach(d => { v = v.split(d).join(urls[d]); });
        o[k] = v;
      });
      return o;
    });
    // 2) บันทึกครั้งละ 100 ข้อ
    let done = 0, errs = [];
    for (let i = 0; i < clean.length; i += 100) {
      loading(true, `กำลังบันทึกข้อสอบ ${Math.min(i + 100, clean.length)}/${clean.length} ...`);
      const r = await adm('adminImportQuestions', clean.slice(i, i + 100));
      done += r.imported; errs = errs.concat(r.errors);
    }
    loading(false);
    clearImport();
    S.questions = null;
    await alertBox('นำเข้าเรียบร้อย', `นำเข้าข้อสอบ ${done} ข้อ${errs.length ? '<div class="small text-danger mt-2">' + errs.map(esc).join('<br>') + '</div>' : ''}`, '✅');
  } catch (e) { loading(false); alertBox('นำเข้าไม่สำเร็จ', esc(errMsg(e)), '⚠️'); }
}

function downloadTemplate(kind) {
  const head = ['วิชา', 'ระดับชั้น', 'ประเภท', 'ความยาก', 'แท็ก', 'คำถาม', 'รูปคำถาม', 'ตัวเลือก1', 'ตัวเลือก2', 'ตัวเลือก3', 'ตัวเลือก4', 'เฉลย', 'คะแนน', 'คำอธิบายเฉลย', 'รูปเฉลย'];
  const ex = [
    ['คณิตศาสตร์', 'ป.3', 'mc', 'ง่าย', 'จำนวนและการดำเนินการ', '125 + 230 มีค่าเท่าใด', '', '345', '355', '365', '455', '2', 1, '5+0=5, 2+3=5, 1+2=3 ได้ 355', ''],
    ['ภาษาไทย', 'ป.3', 'mc', 'ปานกลาง', 'หลักภาษา', 'คำใดเป็นคำกริยา', '', 'บ้าน', 'กิน', 'สวย', 'แมว', 'ข', 1, '"กิน" เป็นคำแสดงอาการ', ''],
    ['คณิตศาสตร์', 'ป.3', 'fill', 'ปานกลาง', 'การวัด', '2 เมตร เท่ากับกี่เซนติเมตร', '', '', '', '', '', '200', 1, '1 เมตร = 100 เซนติเมตร', '']
  ];
  if (kind === 'csv') {
    const csv = '﻿' + [head].concat(ex).map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'แม่แบบนำเข้าข้อสอบ.csv'; a.click();
    return;
  }
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([head].concat(ex));
  ws['!cols'] = head.map((h, i) => ({ wch: i === 5 || i === 13 ? 40 : 14 }));
  XLSX.utils.book_append_sheet(wb, ws, 'ข้อสอบ');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['คำอธิบายคอลัมน์'], ['ประเภท', 'mc = เลือกตอบ, fill = เติมคำตอบ'], ['ความยาก', 'ง่าย / ปานกลาง / ยาก'],
    ['แท็ก', 'คั่นหลายแท็กด้วยจุลภาค เช่น NT2568, การวัด'], ['เฉลย', 'เลือกตอบ: 1-4 หรือ ก-ง  |  เติมคำ: คำตอบ (หลายคำตอบคั่นด้วย |)'],
    ['รูปคำถาม / รูปเฉลย', 'ใส่ URL รูปภาพ (หรือเพิ่มรูปภายหลังในหน้าคลังข้อสอบ)'], ['แทรกรูปในข้อความ', 'พิมพ์ [img:URL] ในคำถามหรือตัวเลือก']
  ]), 'คำอธิบาย');
  XLSX.writeFile(wb, 'แม่แบบนำเข้าข้อสอบ.xlsx');
}

/* ===================== QUIZZES ===================== */
async function loadQuizzes() {
  loading(true, 'กำลังโหลดชุดข้อสอบ...');
  try {
    S.quizzes = await adm('adminListQuizzes');
    renderQuizzes();
  } catch (e) { toast(errMsg(e), 'danger'); }
  finally { loading(false); }
}
const SHOW_TXT = { full: 'เฉลยทันที', items: 'ถูก/ผิดรายข้อ', after_close: 'เฉลยหลังปิดสอบ', score: 'คะแนนรวมเท่านั้น' };
function renderQuizzes() {
  $('quizAdminList').innerHTML = S.quizzes.length ? S.quizzes.map(q => `
  <div class="col-md-6 col-xl-4"><div class="card quiz-card ${subjCls(q.subject)} h-100"><div class="card-body d-flex flex-column">
    <div class="d-flex mb-1"><span class="subject-pill ${subjCls(q.subject)}">${esc(q.subject)}</span>
      <span class="ms-auto badge ${truthy(q.active) ? 'bg-success' : 'bg-secondary'}">${truthy(q.active) ? 'เปิดใช้งาน' : 'ปิด'}</span></div>
    <h6 class="fw-semibold">${esc(q.title)}</h6>
    <div class="small text-secondary mb-2">${esc(q.description || '')}</div>
    ${(() => { let f = {}; try { f = JSON.parse(q.filter_json || '{}'); } catch (e) { }
      return q.mode !== 'fixed' && f.subject && f.subject !== q.subject ? `<div class="alert alert-warning py-1 px-2 small mb-2"><i class="bi bi-exclamation-triangle"></i> สุ่มข้อสอบจากวิชา <b>${esc(f.subject)}</b> ไม่ตรงกับวิชาของชุด</div>` : ''; })()}
    ${q.mode !== 'fixed' ? (() => { let f = {}; try { f = JSON.parse(q.filter_json || '{}'); } catch (e) { } return (f.tags || []).length ? `<div class="small mb-2"><i class="bi bi-tags"></i> ${f.tags.map(esc).join(', ')}</div>` : ''; })() : ''}
    <div class="small d-flex flex-wrap gap-2 mb-2">
      <span class="badge bg-light text-dark border">${q.mode === 'fixed' ? '<i class="bi bi-list-check"></i> ชุดคงที่' : '<i class="bi bi-dice-5"></i> สุ่มทุกครั้ง'}</span>
      <span class="badge bg-light text-dark border">${q.numQuestions} ข้อ</span>
      <span class="badge bg-light text-dark border"><i class="bi bi-stopwatch"></i> ${Number(q.time_limit) ? q.time_limit + ' นาที' : 'ไม่จำกัด'}</span>
      <span class="badge bg-light text-dark border">${SHOW_TXT[q.show_answer] || ''}</span>
      <span class="badge bg-light text-dark border">สลับจอ ${Number(q.max_switches) ? q.max_switches + ' ครั้งส่งอัตโนมัติ' : 'เตือน'}</span>
    </div>
    ${q.open_at || q.close_at ? `<div class="small text-secondary"><i class="bi bi-calendar-range"></i> ${q.open_at ? fmtDate(q.open_at) : '-'} ถึง ${q.close_at ? fmtDate(q.close_at) : '-'}</div>` : ''}
    <div class="small mt-1">สอบแล้ว <b>${q.attempts}</b> ครั้ง · เฉลี่ย <b style="color:${pctColor(q.avg)}">${q.avg}%</b></div>
    <div class="mt-auto pt-3 d-flex gap-1">
      <button class="btn btn-sm btn-outline-primary flex-fill" onclick="editQuiz('${q.id}')"><i class="bi bi-pencil"></i> แก้ไข</button>
      <button class="btn btn-sm btn-outline-secondary" title="ทำสำเนา" onclick="editQuiz('${q.id}',true)"><i class="bi bi-copy"></i></button>
      <button class="btn btn-sm btn-outline-${truthy(q.active) ? 'warning' : 'success'}" title="เปิด/ปิด" onclick="toggleQuiz('${q.id}')"><i class="bi bi-power"></i></button>
      <button class="btn btn-sm btn-outline-danger" title="ลบ" onclick="delQuiz('${q.id}')"><i class="bi bi-trash"></i></button>
    </div></div></div></div>`).join('')
    : '<div class="col-12"><div class="card"><div class="empty"><i class="bi bi-ui-checks"></i>ยังไม่มีชุดข้อสอบ</div></div></div>';
}

async function editQuiz(id, copy) {
  loading(true);
  try { await ensureQuestions(); } catch (e) { loading(false); return toast(errMsg(e), 'danger'); }
  loading(false);
  const q = id ? Object.assign({}, S.quizzes.find(x => x.id === id)) : {
    title: '', subject: 'คณิตศาสตร์', grade: 'ป.3', mode: 'random', time_limit: 30, show_answer: 'full', shuffle_questions: true,
    shuffle_choices: true, max_attempts: 0, max_switches: 3, allowed_classes: 'ป.3', active: true,
    filter_json: JSON.stringify({ subject: 'คณิตศาสตร์', grade: 'ป.3', tags: [], total: 20 })
  };
  if (copy) { q.id = ''; q.title = q.title + ' (สำเนา)'; }
  let f = {}; try { f = JSON.parse(q.filter_json || '{}'); } catch (e) { }
  $('qzId').value = q.id || ''; $('qzTitle').value = q.title || ''; $('qzSubject').value = q.subject || ''; $('qzGrade').value = q.grade || '';
  $('qzDesc').value = q.description || ''; $('qzTime').value = Number(q.time_limit) || 0; $('qzAttempts').value = Number(q.max_attempts) || 0;
  $('qzSwitch').value = Number(q.max_switches) || 0; $('qzShow').value = q.show_answer || 'full';
  $('qzOpen').value = toLocalInput(q.open_at); $('qzClose').value = toLocalInput(q.close_at);
  $('qzClasses').value = q.allowed_classes || '';
  $('qzShufQ').checked = truthy(q.shuffle_questions); $('qzShufC').checked = truthy(q.shuffle_choices); $('qzActive').checked = truthy(q.active);
  (q.mode === 'fixed' ? $('qzModeF') : $('qzModeR')).checked = true;
  $('gfSubject').value = f.subject || q.subject || ''; $('gfGrade').value = f.grade || q.grade || '';
  $('gfTotal').value = f.total || ''; $('gfEasy').value = f.easy || ''; $('gfMed').value = f.medium || ''; $('gfHard').value = f.hard || '';
  renderTagPick(f.tags || []);
  pickSel = new Set(String(q.question_ids || '').split(',').map(s => s.trim()).filter(String));
  toggleMode();
  bootstrap.Modal.getOrCreateInstance($('mQuiz')).show();
}

function renderTagPick(sel) {
  if (!sel) sel = [...document.querySelectorAll('.gfTag:checked')].map(c => c.value);
  const sub = $('gfSubject').value.trim(), gr = $('gfGrade').value.trim();
  const pool = S.questions.filter(q => (!sub || q.subject === sub) && (!gr || q.grade === gr));
  const tags = uniq(pool.flatMap(q => String(q.tags).split(',').map(s => s.trim())).concat(sel)).sort((a, b) => a.localeCompare(b, 'th', { numeric: true }));
  $('gfTags').innerHTML = tags.map((t, i) => `<input type="checkbox" class="btn-check gfTag" id="gft${i}" value="${esc(t)}" ${sel.indexOf(t) >= 0 ? 'checked' : ''}>
    <label class="btn btn-sm btn-outline-secondary rounded-pill py-0" for="gft${i}">${esc(t)}</label>`).join('') || '<span class="small text-secondary">ยังไม่มีแท็ก</span>';
  updateAvail();
}
/* วิชา/ชั้นของชุดข้อสอบ → ใช้เป็นเงื่อนไขการสุ่มด้วย (กันตั้งชื่อวิชาหนึ่งแต่สุ่มอีกวิชา) */
$('qzSubject').addEventListener('input', () => { $('gfSubject').value = $('qzSubject').value; renderTagPick(); });
$('qzGrade').addEventListener('input', () => { $('gfGrade').value = $('qzGrade').value; renderTagPick(); });
['gfSubject', 'gfGrade'].forEach(id => $(id).addEventListener('change', () => renderTagPick()));
function readFilter() {
  return {
    subject: $('gfSubject').value.trim(), grade: $('gfGrade').value.trim(),
    tags: [...document.querySelectorAll('.gfTag:checked')].map(c => c.value),
    total: Number($('gfTotal').value) || 0, easy: Number($('gfEasy').value) || 0, medium: Number($('gfMed').value) || 0, hard: Number($('gfHard').value) || 0
  };
}
function filterPool(f) {
  return S.questions.filter(q => q.status !== 'inactive' && (!f.subject || q.subject === f.subject) && (!f.grade || q.grade === f.grade) &&
    (!f.tags.length || String(q.tags).split(',').map(s => s.trim()).some(t => f.tags.indexOf(t) >= 0)));
}
function updateAvail() {
  const f = readFilter(), p = filterPool(f);
  const c = d => p.filter(q => q.difficulty === d).length;
  const want = (f.easy + f.medium + f.hard) || f.total;
  const warn = (f.easy > c('ง่าย') || f.medium > c('ปานกลาง') || f.hard > c('ยาก') || (!(f.easy + f.medium + f.hard) && f.total > p.length));
  $('gfAvail').innerHTML = `ข้อสอบที่ตรงเงื่อนไข ${p.length} ข้อ (ง่าย ${c('ง่าย')} · ปานกลาง ${c('ปานกลาง')} · ยาก ${c('ยาก')}) · ต้องการ ${want || 'ทั้งหมด'} ข้อ` +
    (warn ? ' <span class="text-danger fw-semibold">— ข้อสอบในคลังไม่พอ</span>' : '') +
    '<br><small>ถ้ากรอกจำนวนตามความยาก ระบบจะใช้จำนวนตามความยากแทนจำนวนรวม</small>';
  if ($('qzModeF').checked) renderPickList();
}
$('mQuiz').addEventListener('input', e => { if (e.target.closest('.card.bg-light') || e.target.id === 'pkSearch') updateAvail(); });
$('mQuiz').addEventListener('change', e => { if (e.target.classList.contains('gfTag')) updateAvail(); });
document.querySelectorAll('input[name=qzMode]').forEach(r => r.addEventListener('change', toggleMode));
function toggleMode() { $('fixedBox').classList.toggle('d-none', !$('qzModeF').checked); if ($('qzModeF').checked) renderPickList(); }

function renderPickList() {
  const s = $('pkSearch').value.trim().toLowerCase();
  const f = readFilter();
  const list = S.questions.filter(q => pickSel.has(q.id) || ((!f.subject || q.subject === f.subject) && (!s || (q.id + ' ' + q.question + ' ' + q.tags).toLowerCase().indexOf(s) >= 0)));
  list.sort((a, b) => (pickSel.has(b.id) ? 1 : 0) - (pickSel.has(a.id) ? 1 : 0));
  $('pickList').innerHTML = list.slice(0, 400).map(q => `<label><input type="checkbox" class="form-check-input pkChk" value="${esc(q.id)}" ${pickSel.has(q.id) ? 'checked' : ''}>
    <span class="flex-grow-1">${rich(String(q.question).slice(0, 140))}<br><small class="text-secondary">${esc(q.id)} · ${esc(q.subject)} · <span class="badge diff-${esc(q.difficulty)}">${esc(q.difficulty)}</span> ${esc(q.tags)}</small></span></label>`).join('')
    || '<div class="empty">ไม่พบข้อสอบ</div>';
  $('pkCount').textContent = pickSel.size + ' ข้อ';
  document.querySelectorAll('.pkChk').forEach(c => c.addEventListener('change', () => { c.checked ? pickSel.add(c.value) : pickSel.delete(c.value); $('pkCount').textContent = pickSel.size + ' ข้อ'; }));
}
function shuffleArr(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[a[i], a[j]] = [a[j], a[i]]; } return a; }
function genFixed() {
  const f = readFilter(), p = filterPool(f);
  let ids;
  if (f.easy + f.medium + f.hard > 0) {
    const by = d => shuffleArr(p.filter(q => q.difficulty === d));
    ids = [].concat(by('ง่าย').slice(0, f.easy), by('ปานกลาง').slice(0, f.medium), by('ยาก').slice(0, f.hard)).map(q => q.id);
  } else ids = shuffleArr(p).slice(0, f.total || p.length).map(q => q.id);
  pickSel = new Set(ids);
  renderPickList();
  toast('สุ่มได้ ' + ids.length + ' ข้อ', 'info');
}
function pickAll(on) { if (!on) pickSel.clear(); renderPickList(); }

async function saveQuiz() {
  const mode = $('qzModeF').checked ? 'fixed' : 'random';
  const f = readFilter();
  const q = {
    id: $('qzId').value, title: $('qzTitle').value.trim(), subject: $('qzSubject').value.trim(), grade: $('qzGrade').value.trim(),
    description: $('qzDesc').value.trim(), mode: mode, filter_json: f, question_ids: mode === 'fixed' ? [...pickSel] : [],
    time_limit: $('qzTime').value, show_answer: $('qzShow').value, shuffle_questions: $('qzShufQ').checked, shuffle_choices: $('qzShufC').checked,
    max_attempts: $('qzAttempts').value, max_switches: $('qzSwitch').value, allowed_classes: $('qzClasses').value.trim(),
    open_at: $('qzOpen').value, close_at: $('qzClose').value, active: $('qzActive').checked
  };
  if (mode === 'random' && !filterPool(f).length) return alertBox('ไม่มีข้อสอบตรงเงื่อนไข', 'กรุณาปรับเงื่อนไขการสุ่ม', '⚠️');
  if (mode === 'random' && f.subject && q.subject && f.subject !== q.subject) {
    const go = await confirmBox('วิชาไม่ตรงกัน', `ชุดข้อสอบนี้ตั้งเป็นวิชา <b>${esc(q.subject)}</b> แต่เงื่อนไขการสุ่มเลือกข้อสอบวิชา <b>${esc(f.subject)}</b><br>นักเรียนจะได้ข้อสอบวิชา ${esc(f.subject)} — ต้องการบันทึกแบบนี้หรือไม่?`, { yes: 'บันทึกต่อ', icon: '⚠️' });
    if (!go) return;
  }
  loading(true, 'กำลังบันทึก...');
  try {
    await adm('adminSaveQuiz', q);
    bootstrap.Modal.getInstance($('mQuiz')).hide();
    toast('บันทึกชุดข้อสอบแล้ว');
    loadQuizzes();
  } catch (e) { loading(false); alertBox('บันทึกไม่สำเร็จ', esc(errMsg(e)), '⚠️'); }
}
async function toggleQuiz(id) {
  const q = S.quizzes.find(x => x.id === id);
  loading(true);
  try { await adm('adminSaveQuiz', { id: id, title: q.title, mode: q.mode, question_ids: q.question_ids, active: !truthy(q.active) }); loadQuizzes(); }
  catch (e) { loading(false); toast(errMsg(e), 'danger'); }
}
async function delQuiz(id) {
  if (!await confirmBox('ลบชุดข้อสอบ', 'ผลการสอบเดิมยังคงอยู่ในระบบ', { danger: true, yes: 'ลบ', icon: '🗑️' })) return;
  loading(true);
  try { await adm('adminDeleteQuiz', id); loadQuizzes(); } catch (e) { loading(false); toast(errMsg(e), 'danger'); }
}

/* ===================== STUDENTS ===================== */
async function loadStudents(force) {
  if (S.students && !force) return renderStudents();
  loading(true, 'กำลังโหลดรายชื่อนักเรียน...');
  try {
    const [st, stats] = await Promise.all([adm('adminListStudents'), adm('adminStudentStats')]);
    S.students = st; S.stats = stats; renderStudents();
  }
  catch (e) { toast(errMsg(e), 'danger'); }
  finally { loading(false); }
}
$('sRoom').addEventListener('change', renderStudents);
$('sSearch').addEventListener('input', renderStudents);
function renderStudents() {
  const rooms = uniq(S.students.map(s => String(s.room))).sort((a, b) => a - b || a.localeCompare(b));
  if ($('sRoom').options.length !== rooms.length + 1) fillSelect($('sRoom'), rooms.map(r => ({ value: r, label: 'ห้อง ' + r })), 'ทุกห้อง', $('sRoom').value);
  const r = $('sRoom').value, s = $('sSearch').value.trim().toLowerCase();
  const list = S.students.filter(x => (!r || String(x.room) === r) && (!s || (x.student_id + ' ' + x.first_name + ' ' + x.last_name).toLowerCase().indexOf(s) >= 0))
    .sort((a, b) => (Number(a.room) - Number(b.room)) || (Number(a.no) - Number(b.no)) || String(a.student_id).localeCompare(b.student_id));
  $('stuTable').innerHTML = `<table class="table table-sm table-hover align-middle mb-0"><thead><tr><th><input type="checkbox" class="form-check-input" id="sAll"></th><th>ห้อง</th><th>เลขที่</th><th>เลขประจำตัว</th><th>ชื่อ-สกุล</th><th>เพศ</th><th class="text-end">สอบ (ครั้ง)</th><th class="text-end">สูงสุด %</th><th></th></tr></thead><tbody>
  ${list.slice(0, 1000).map(x => { const st = (S.stats || {})[x.student_id] || { n: 0, best: -1 }; return `<tr><td><input type="checkbox" class="form-check-input sChk" value="${esc(x.student_id)}" ${stuSel.has(x.student_id) ? 'checked' : ''}></td>
    <td>${esc(x.class)}/${esc(x.room)}</td><td>${esc(x.no)}</td><td class="fw-semibold">${esc(x.student_id)}</td><td>${esc(x.prefix)}${esc(x.first_name)} ${esc(x.last_name)}</td><td>${esc(x.sex)}</td>
    <td class="text-end">${st.n || '-'}</td><td class="text-end fw-semibold" style="color:${st.best >= 0 ? pctColor(st.best) : '#94a3b8'}">${st.best >= 0 ? st.best : '-'}</td>
    <td class="text-end text-nowrap"><button class="btn btn-sm btn-light" title="แก้ไข" onclick="editStudent('${esc(x.student_id)}')"><i class="bi bi-pencil"></i></button>
      <button class="btn btn-sm btn-light text-warning" title="รีเซ็ตคะแนน" ${st.n ? '' : 'disabled'} onclick="openReset({ students: ['${esc(x.student_id)}'] })"><i class="bi bi-arrow-counterclockwise"></i></button></td></tr>`; }).join('')
    || '<tr><td colspan="9"><div class="empty"><i class="bi bi-people"></i>ยังไม่มีข้อมูลนักเรียน — กด "นำเข้า Excel"</div></td></tr>'}</tbody></table>`;
  $('stuCount').textContent = `แสดง ${Math.min(list.length, 1000)} จาก ${list.length} คน (ทั้งหมด ${S.students.length} คน) · เลือก ${stuSel.size}`;
  document.querySelectorAll('.sChk').forEach(c => c.addEventListener('change', () => { c.checked ? stuSel.add(c.value) : stuSel.delete(c.value); }));
  $('sAll').addEventListener('change', e => { list.forEach(x => e.target.checked ? stuSel.add(x.student_id) : stuSel.delete(x.student_id)); renderStudents(); });
}
function editStudent(id) {
  const s = id ? S.students.find(x => x.student_id === id) : { class: 'ป.3', prefix: 'เด็กชาย', sex: 'ช' };
  $('seOld').value = id || '';
  $('seId').value = s.student_id || ''; $('seNo').value = s.no || ''; $('sePrefix').value = s.prefix || ''; $('seFirst').value = s.first_name || '';
  $('seLast').value = s.last_name || ''; $('seClass').value = s.class || ''; $('seRoom').value = s.room || ''; $('seSex').value = s.sex || 'ช';
  bootstrap.Modal.getOrCreateInstance($('mStudent')).show();
}
async function saveStudent() {
  const s = { student_id: $('seId').value.trim(), no: $('seNo').value.trim(), prefix: $('sePrefix').value.trim(), first_name: $('seFirst').value.trim(),
    last_name: $('seLast').value.trim(), class: $('seClass').value.trim(), room: $('seRoom').value.trim(), sex: $('seSex').value };
  loading(true);
  try {
    await adm('adminSaveStudent', s, $('seOld').value);
    bootstrap.Modal.getInstance($('mStudent')).hide();
    toast('บันทึกแล้ว'); S.students = null; loadStudents(true);
  } catch (e) { loading(false); alertBox('บันทึกไม่สำเร็จ', esc(errMsg(e)), '⚠️'); }
}
async function deleteStudentsSel() {
  const ids = [...stuSel];
  if (!ids.length) return toast('ยังไม่ได้เลือกนักเรียน', 'warning');
  if (!await confirmBox('ลบนักเรียน', `ลบนักเรียน ${ids.length} คน?`, { danger: true, yes: 'ลบ', icon: '🗑️' })) return;
  loading(true);
  try { await adm('adminDeleteStudents', ids); stuSel.clear(); loadStudents(true); }
  catch (e) { loading(false); toast(errMsg(e), 'danger'); }
}
const SALIAS = {
  student_id: ['เลขประจำตัวนักเรียน', 'เลขประจำตัว', 'รหัสนักเรียน', 'student_id', 'id'], prefix: ['คำนำหน้า', 'คำนำหน้าชื่อ', 'prefix'],
  first_name: ['ชื่อ', 'first_name'], last_name: ['สกุล', 'นามสกุล', 'last_name'], class: ['ชั้น', 'ระดับชั้น', 'class'],
  room: ['ห้อง', 'room'], sex: ['เพศ', 'sex'], no: ['เลขที่', 'no']
};
$('fileStudents').addEventListener('change', async () => {
  const f = $('fileStudents').files[0]; $('fileStudents').value = '';
  if (!f) return;
  try {
    const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
    const raw = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: false });
    const rows = raw.map(r => {
      const o = {};
      Object.keys(r).forEach(h => { const nh = normH(h); Object.keys(SALIAS).forEach(k => { if (SALIAS[k].some(a => normH(a) === nh)) o[k] = String(r[h]).trim(); }); });
      return o;
    }).filter(o => o.student_id);
    if (!rows.length) return alertBox('ไม่พบข้อมูล', 'ไม่พบคอลัมน์ "เลขประจำตัวนักเรียน" ในไฟล์', '⚠️');
    const rooms = uniq(rows.map(r => r.room));
    const choice = await confirmBox('นำเข้ารายชื่อนักเรียน', `พบนักเรียน <b>${rows.length}</b> คน (${rooms.length} ห้อง)<br><br>
      <div class="form-check text-start d-inline-block"><input class="form-check-input" type="checkbox" id="impReplace"><label class="form-check-label" for="impReplace">ลบรายชื่อเดิมทั้งหมดก่อนนำเข้า</label></div>`, { yes: 'นำเข้า', icon: '👥' });
    if (!choice) return;
    const replace = !!(document.getElementById('impReplace') && document.getElementById('impReplace').checked);
    loading(true, 'กำลังนำเข้ารายชื่อ...');
    const r = await adm('adminImportStudents', rows, replace);
    loading(false);
    alertBox('นำเข้าเรียบร้อย', `เพิ่ม ${r.imported} คน${r.skipped ? ' · ข้าม (ซ้ำ/ไม่มีเลขประจำตัว) ' + r.skipped + ' คน' : ''}`, '✅');
    loadStudents(true);
  } catch (e) { loading(false); alertBox('นำเข้าไม่สำเร็จ', esc(errMsg(e)), '⚠️'); }
});
function exportStudents() {
  xlsxDownload([['เลขที่', 'เลขประจำตัวนักเรียน', 'คำนำหน้า', 'ชื่อ', 'สกุล', 'ชั้น', 'ห้อง', 'เพศ']].concat(
    S.students.map(s => [s.no, s.student_id, s.prefix, s.first_name, s.last_name, s.class, s.room, s.sex])), 'รายชื่อนักเรียน');
}

/* ===================== RESULTS ===================== */
async function loadResults(force) {
  loading(true, 'กำลังโหลดผลการสอบ...');
  try {
    if (!S.results || force) S.results = await adm('adminListResults');
    fillSelect($('rQuiz'), uniq(S.results.map(r => r.quiz_id)).map(id => ({ value: id, label: (S.results.find(r => r.quiz_id === id) || {}).quiz_title || id })), 'ทุกชุด', $('rQuiz').value);
    fillSelect($('rRoom'), uniq(S.results.map(r => String(r.room))).sort((a, b) => a - b).map(r => ({ value: r, label: 'ห้อง ' + r })), 'ทุกห้อง', $('rRoom').value);
    renderResults();
  } catch (e) { toast(errMsg(e), 'danger'); }
  finally { loading(false); }
}
['rQuiz', 'rRoom'].forEach(id => $(id).addEventListener('change', renderResults));
$('rSearch').addEventListener('input', renderResults);
function resFiltered() {
  const q = $('rQuiz').value, r = $('rRoom').value, s = $('rSearch').value.trim().toLowerCase();
  return (S.results || []).filter(x => (!q || x.quiz_id === q) && (!r || String(x.room) === r) && (!s || (x.student_id + ' ' + x.student_name).toLowerCase().indexOf(s) >= 0))
    .sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));
}
function renderResults() {
  const list = resFiltered();
  $('resTable').innerHTML = `<table class="table table-sm table-hover align-middle mb-0"><thead><tr><th><input type="checkbox" class="form-check-input" id="rAll"></th><th>วันที่</th><th>เลขประจำตัว</th><th>ชื่อ-สกุล</th><th>ห้อง</th><th>ชุดข้อสอบ</th><th class="text-end">คะแนน</th><th class="text-end">%</th><th class="text-end">เวลา</th><th class="text-end">สลับจอ</th><th></th></tr></thead><tbody>
  ${list.slice(0, 1500).map(r => `<tr><td><input type="checkbox" class="form-check-input rChk" value="${esc(r.id)}" ${resSel.has(r.id) ? 'checked' : ''}></td>
    <td class="small">${fmtDate(r.timestamp)}</td><td>${esc(r.student_id)}</td><td>${esc(r.student_name)}</td><td>${esc(r.room)}</td><td class="small">${esc(r.quiz_title)}</td>
    <td class="text-end">${r.score}/${r.total}</td><td class="text-end fw-semibold" style="color:${pctColor(r.percent)}">${r.percent}</td>
    <td class="text-end small">${Math.round(Number(r.duration_sec) / 60)} น.</td>
    <td class="text-end ${Number(r.tab_switches) ? 'text-danger fw-semibold' : 'text-secondary'}">${r.tab_switches || 0}${r.auto_submitted ? ` <i class="bi bi-send-exclamation" title="ส่งอัตโนมัติ (${r.auto_submitted === 'time' ? 'หมดเวลา' : 'สลับจอ'})"></i>` : ''}</td>
    <td><button class="btn btn-sm btn-light" onclick="viewResultAdmin('${r.id}')"><i class="bi bi-eye"></i></button></td></tr>`).join('')
    || '<tr><td colspan="11"><div class="empty"><i class="bi bi-clipboard"></i>ยังไม่มีผลการสอบ</div></td></tr>'}</tbody></table>`;
  const avg = list.length ? Math.round(list.reduce((s, r) => s + Number(r.percent), 0) / list.length * 100) / 100 : 0;
  $('resCount').textContent = `${list.length} รายการ · เฉลี่ย ${avg}%`;
  document.querySelectorAll('.rChk').forEach(c => c.addEventListener('change', () => { c.checked ? resSel.add(c.value) : resSel.delete(c.value); }));
  $('rAll').addEventListener('change', e => { list.forEach(x => e.target.checked ? resSel.add(x.id) : resSel.delete(x.id)); renderResults(); });
}
async function viewResultAdmin(id) {
  loading(true);
  try {
    const r = await adm('adminGetResult', id);
    modal(`<i class="bi bi-clipboard-check"></i> ${esc(r.studentName)} · ${esc(r.quizTitle)}`,
      `<div class="row g-2 mb-3 text-center small">
        <div class="col-3"><div class="p-2 rounded-3 bg-primary-subtle"><div class="fs-5 fw-semibold">${r.score}/${r.total}</div>คะแนน</div></div>
        <div class="col-3"><div class="p-2 rounded-3 bg-success-subtle"><div class="fs-5 fw-semibold" style="color:${pctColor(r.percent)}">${r.percent}%</div>ร้อยละ</div></div>
        <div class="col-3"><div class="p-2 rounded-3 bg-light"><div class="fs-6 fw-semibold">${fmtDur(r.duration)}</div>เวลา</div></div>
        <div class="col-3"><div class="p-2 rounded-3 ${r.switches ? 'bg-danger-subtle' : 'bg-light'}"><div class="fs-5 fw-semibold">${r.switches}</div>สลับจอ</div></div></div>
       <div class="small text-secondary mb-2">${esc(r.studentId)} · ${esc(r.class)}/${esc(r.room)} · ${fmtDate(r.timestamp)}${r.auto ? ' · ส่งอัตโนมัติ (' + (r.auto === 'time' ? 'หมดเวลา' : 'สลับหน้าจอ') + ')' : ''}</div>
       ${renderReviewItems(r)}`, 'modal-xl');
  } catch (e) { toast(errMsg(e), 'danger'); }
  finally { loading(false); }
}
async function deleteResultsSel() {
  const ids = [...resSel];
  if (!ids.length) return toast('ยังไม่ได้เลือกรายการ', 'warning');
  if (!await confirmBox('ลบผลการสอบ', `ลบ ${ids.length} รายการ? (นักเรียนจะได้สิทธิ์สอบคืน)`, { danger: true, yes: 'ลบ', icon: '🗑️' })) return;
  loading(true);
  try { await adm('adminDeleteResults', ids); resSel.clear(); loadResults(true); }
  catch (e) { loading(false); toast(errMsg(e), 'danger'); }
}
function exportResults(kind) {
  const list = resFiltered();
  if (kind === 'all') {
    return xlsxDownload([['วันที่', 'เลขประจำตัว', 'ชื่อ-สกุล', 'ชั้น', 'ห้อง', 'ชุดข้อสอบ', 'วิชา', 'คะแนน', 'เต็ม', 'ร้อยละ', 'ข้อที่ถูก', 'จำนวนข้อ', 'เวลา(วินาที)', 'สลับจอ', 'ส่งอัตโนมัติ']]
      .concat(list.map(r => [r.timestamp, r.student_id, r.student_name, r.class, r.room, r.quiz_title, r.subject, Number(r.score), Number(r.total), Number(r.percent), Number(r.correct), Number(r.num_questions), Number(r.duration_sec), Number(r.tab_switches), r.auto_submitted])), 'ผลการสอบ NT ทั้งหมด');
  }
  const quizzes = uniq(list.map(r => r.quiz_id));
  const titles = quizzes.map(id => (list.find(r => r.quiz_id === id) || {}).quiz_title);
  const by = {};
  list.forEach(r => {
    if (!by[r.student_id]) by[r.student_id] = { id: r.student_id, name: r.student_name, room: r.room, best: {}, n: {} };
    const b = by[r.student_id];
    b.best[r.quiz_id] = Math.max(b.best[r.quiz_id] === undefined ? -1 : b.best[r.quiz_id], Number(r.percent));
    b.n[r.quiz_id] = (b.n[r.quiz_id] || 0) + 1;
  });
  const rows = Object.values(by).sort((a, b) => Number(a.room) - Number(b.room) || String(a.id).localeCompare(b.id))
    .map(b => [b.room, b.id, b.name].concat(quizzes.flatMap(q => [b.best[q] === undefined ? '' : b.best[q], b.n[q] || 0])));
  xlsxDownload([['ห้อง', 'เลขประจำตัว', 'ชื่อ-สกุล'].concat(titles.flatMap(t => [t + ' (% สูงสุด)', 'จำนวนครั้ง']))].concat(rows), 'คะแนนสูงสุดรายคน NT');
}

/* ===================== SETTINGS ===================== */
async function loadSettings() {
  loading(true);
  try {
    const s = await adm('adminGetSettings');
    ['APP_TITLE', 'ACADEMIC_YEAR', 'SCHOOL_NAME', 'AREA_NAME', 'LOGO_URL', 'ANNOUNCEMENT'].forEach(k => $('st' + k).value = s[k] || '');
    $('sysLinks').innerHTML = `<h6><i class="bi bi-link-45deg"></i> ลิงก์ระบบ</h6>
      <div class="mb-2"><b>ลิงก์สำหรับนักเรียน</b><br><a href="${esc(s.webAppUrl)}" target="_blank">${esc(s.webAppUrl || '(ยังไม่ได้ Deploy)')}</a></div>
      <div class="mb-2"><b>ลิงก์สำหรับครู</b><br><a href="${esc(s.webAppUrl)}?page=admin" target="_blank">${esc(s.webAppUrl)}?page=admin</a></div>
      <div class="mb-2"><b>ฐานข้อมูล Supabase</b><br><a href="${esc(s.sheetUrl)}" target="_blank">เปิด Table Editor</a></div>
      <div><b>ที่เก็บรูปภาพ (Storage)</b><br><a href="${esc(s.storageUrl)}" target="_blank">เปิด Storage: nt-images</a></div>
      <hr><div class="text-secondary">ผู้พัฒนาเว็บ : ${esc(s.DEVELOPER || 'นายสิทธิ แก้วรอด')}</div>`;
  } catch (e) { toast(errMsg(e), 'danger'); }
  finally { loading(false); }
}
async function saveSettings() {
  const o = {};
  ['APP_TITLE', 'ACADEMIC_YEAR', 'SCHOOL_NAME', 'AREA_NAME', 'LOGO_URL', 'ANNOUNCEMENT'].forEach(k => o[k] = $('st' + k).value.trim());
  loading(true);
  try { await adm('adminSaveSettings', o); applyInfo(await api('getAppInfo')); toast('บันทึกการตั้งค่าแล้ว'); }
  catch (e) { toast(errMsg(e), 'danger'); }
  finally { loading(false); }
}
async function changePw() {
  loading(true);
  try { await adm('adminChangePassword', $('pwOld').value, $('pwNew').value); $('pwOld').value = $('pwNew').value = ''; toast('เปลี่ยนรหัสผ่านแล้ว'); }
  catch (e) { alertBox('เปลี่ยนรหัสผ่านไม่สำเร็จ', esc(errMsg(e)), '⚠️'); }
  finally { loading(false); }
}


/* ===================== รีเซ็ตคะแนน / การทำแบบทดสอบ ===================== */
function resetStudentsSel() {
  const ids = [...stuSel];
  if (!ids.length) return toast('ยังไม่ได้เลือกนักเรียน (ติ๊กช่องหน้ารายชื่อ)', 'warning');
  openReset({ students: ids });
}
/** opt.students = [เลขประจำตัว] — ไม่ระบุ = เลือกตามห้อง */
async function openReset(opt) {
  opt = opt || {};
  loading(true, 'กำลังโหลดผลการสอบ...');
  try { S.results = await adm('adminListResults'); } catch (e) { loading(false); return toast(errMsg(e), 'danger'); }
  loading(false);
  const byStudent = !!(opt.students && opt.students.length);
  const quizzes = uniq(S.results.map(r => r.quiz_id)).map(id => ({ id, title: (S.results.find(r => r.quiz_id === id) || {}).quiz_title || id }));
  const rooms = uniq(S.results.map(r => String(r.room))).sort((a, b) => a - b || a.localeCompare(b));
  const who = byStudent
    ? (opt.students.length === 1 ? (() => { const r = S.results.find(x => x.student_id === opt.students[0]); return 'นักเรียน ' + esc(opt.students[0]) + (r ? ' ' + esc(r.student_name) : ''); })() : `นักเรียนที่เลือก ${opt.students.length} คน`)
    : '';
  modal('<i class="bi bi-arrow-counterclockwise text-warning"></i> รีเซ็ตคะแนนและการทำแบบทดสอบ', `
    <div class="alert alert-warning small"><i class="bi bi-exclamation-triangle"></i> ระบบจะ <b>ลบผลการสอบ</b> ตามที่เลือก นักเรียนจะได้สิทธิ์ทำแบบทดสอบใหม่ (นับครั้งใหม่) — <b>กู้คืนไม่ได้</b> แนะนำให้ส่งออก Excel เก็บไว้ก่อน</div>
    ${byStudent ? `<div class="mb-2"><b>ขอบเขต:</b> ${who}</div>` : `
      <label class="form-label small mb-1">ห้อง</label>
      <select class="form-select mb-2" id="rsRoom"><option value="">ทุกห้องที่มีสิทธิ์ดูแล</option>${rooms.map(r => `<option value="${esc(r)}">ห้อง ${esc(r)}</option>`).join('')}</select>`}
    <label class="form-label small mb-1">ชุดข้อสอบ</label>
    <select class="form-select mb-3" id="rsQuiz"><option value="">ทุกชุดข้อสอบ</option>${quizzes.map(q => `<option value="${esc(q.id)}">${esc(q.title)}</option>`).join('')}</select>
    <div class="p-3 rounded-3 bg-light mb-3" id="rsPreview"></div>
    <div class="text-end"><button class="btn btn-outline-secondary me-2" data-bs-dismiss="modal">ยกเลิก</button>
      <button class="btn btn-warning" id="rsGo"><i class="bi bi-arrow-counterclockwise"></i> รีเซ็ตคะแนน</button></div>`, 'modal-md');
  const target = () => {
    const q = $('rsQuiz').value, room = byStudent ? '' : $('rsRoom').value;
    const set = byStudent ? new Set(opt.students) : null;
    return S.results.filter(r => (!q || r.quiz_id === q) && (!room || String(r.room) === room) && (!set || set.has(r.student_id)));
  };
  const preview = () => {
    const t = target();
    $('rsPreview').innerHTML = `จะลบผลการสอบ <b class="text-danger">${t.length}</b> ครั้ง ของนักเรียน <b>${new Set(t.map(r => r.student_id)).size}</b> คน`;
    $('rsGo').disabled = !t.length;
  };
  ['rsQuiz', 'rsRoom'].forEach(id => { if ($(id)) $(id).addEventListener('change', preview); });
  preview();
  $('rsGo').onclick = async () => {
    const t = target();
    if (!t.length) return;
    await new Promise(r => { $('mGeneric').addEventListener('hidden.bs.modal', r, { once: true }); bootstrap.Modal.getInstance($('mGeneric')).hide(); });
    const ok = await confirmBox('ยืนยันการรีเซ็ตคะแนน', `ลบผลการสอบ <b>${t.length}</b> ครั้ง ของนักเรียน ${new Set(t.map(r => r.student_id)).size} คน<br><small class="text-danger">ลบแล้วกู้คืนไม่ได้</small>`, { danger: true, yes: 'รีเซ็ต', icon: '🔄' });
    if (!ok) return;
    loading(true, 'กำลังรีเซ็ตคะแนน...');
    try {
      await adm('adminDeleteResults', t.map(r => r.id));
      toast(`รีเซ็ตแล้ว ${t.length} ครั้ง`);
      S.results = null; stuSel.clear(); resSel.clear();
      if ($('p-students').classList.contains('active')) await loadStudents(true);
      if ($('p-results').classList.contains('active')) await loadResults(true);
    } catch (e) { toast(errMsg(e), 'danger'); }
    finally { loading(false); }
  };
}

/* ===================== ครูประจำชั้น / การให้สิทธิ์ ===================== */
function randomPw() {
  const c = 'abcdefghjkmnpqrstuvwxyz23456789';
  let s = ''; const a = new Uint32Array(8); crypto.getRandomValues(a);
  a.forEach(n => s += c[n % c.length]); return s;
}
async function loadTeachers() {
  loading(true, 'กำลังโหลดบัญชีครู...');
  try {
    const [t, st] = await Promise.all([adm('adminListTeachers'), S.students ? S.students : adm('adminListStudents')]);
    S.teachers = t || []; S.students = st;
    renderTeachers();
  } catch (e) { toast(errMsg(e), 'danger'); }
  finally { loading(false); }
}
function renderTeachers() {
  const cnt = (cls, rooms) => S.students.filter(s => (!cls || s.class === cls) && String(rooms).split(',').indexOf(String(s.room)) >= 0).length;
  $('teacherTable').innerHTML = `<table class="table table-hover align-middle mb-0"><thead><tr><th>ชื่อผู้ใช้</th><th>ชื่อ-สกุล</th><th>ชั้น / ห้อง</th><th class="text-end">นักเรียน</th><th>สิทธิ์</th><th>เข้าใช้ล่าสุด</th><th></th></tr></thead><tbody>
    <tr class="table-light"><td class="fw-semibold">admin</td><td>ผู้ดูแลระบบ</td><td>ทุกห้อง</td><td class="text-end">${S.students.length}</td><td><span class="badge bg-dark">ผู้ดูแลระบบ (ทุกเมนู)</span></td><td>-</td><td></td></tr>
    ${S.teachers.map(t => `<tr><td class="fw-semibold">${esc(t.username)}</td><td>${esc(t.full_name)}</td>
      <td>${esc(t.class)} ห้อง ${esc(String(t.rooms).split(',').join(', '))}</td><td class="text-end">${cnt(t.class, t.rooms)}</td>
      <td><span class="badge bg-primary-subtle text-primary">ครูประจำชั้น</span> ${t.can_manage_bank ? '<span class="badge bg-success-subtle text-success">จัดการคลังข้อสอบ</span>' : ''}</td>
      <td class="small">${t.last_sign_in_at ? fmtDate(t.last_sign_in_at) : '<span class="text-secondary">ยังไม่เคย</span>'}</td>
      <td class="text-end text-nowrap"><button class="btn btn-sm btn-light" title="แก้ไข / เปลี่ยนรหัสผ่าน" onclick="editTeacher('${t.user_id}')"><i class="bi bi-pencil"></i></button>
        <button class="btn btn-sm btn-light text-danger" title="ลบบัญชี" onclick="deleteTeacher('${t.user_id}')"><i class="bi bi-trash"></i></button></td></tr>`).join('')}
    ${S.teachers.length ? '' : '<tr><td colspan="7"><div class="empty"><i class="bi bi-person-plus"></i>ยังไม่มีบัญชีครู — กด "เพิ่มบัญชีครู"</div></td></tr>'}
    </tbody></table>`;
}
function renderRoomPick(cls, sel) {
  const rooms = uniq(S.students.filter(s => !cls || s.class === cls).map(s => String(s.room)).concat(sel)).sort((a, b) => a - b || a.localeCompare(b));
  $('teRooms').innerHTML = (rooms.length ? rooms : ['1']).map((r, i) => `<input type="checkbox" class="btn-check teRoom" id="ter${i}" value="${esc(r)}" ${sel.indexOf(r) >= 0 ? 'checked' : ''}>
    <label class="btn btn-sm btn-outline-primary" for="ter${i}">${esc(r)}</label>`).join('');
}
function editTeacher(id) {
  const t = id ? S.teachers.find(x => x.user_id === id) : { class: 'ป.3', rooms: '', can_manage_bank: false };
  $('teTitle').textContent = id ? 'แก้ไขบัญชีครู ' + t.username : 'เพิ่มบัญชีครู';
  $('teId').value = id || '';
  $('teUser').value = t.username || ''; $('teUser').disabled = !!id;
  $('tePw').value = id ? '' : randomPw();
  $('tePwHint').textContent = id ? '(เว้นว่าง = ไม่เปลี่ยน)' : '';
  $('teName').value = t.full_name || ''; $('teClass').value = t.class || 'ป.3';
  $('teBank').checked = !!t.can_manage_bank;
  renderRoomPick($('teClass').value, String(t.rooms || '').split(',').filter(String));
  bootstrap.Modal.getOrCreateInstance($('mTeacher')).show();
}
$('teClass').addEventListener('change', () => renderRoomPick($('teClass').value, [...document.querySelectorAll('.teRoom:checked')].map(c => c.value)));
async function saveTeacher() {
  const t = {
    user_id: $('teId').value || null, username: $('teUser').value.trim().toLowerCase(), password: $('tePw').value.trim(),
    full_name: $('teName').value.trim(), class: $('teClass').value.trim(),
    rooms: [...document.querySelectorAll('.teRoom:checked')].map(c => c.value).join(','), can_manage_bank: $('teBank').checked
  };
  if (!t.rooms) return toast('กรุณาเลือกห้องที่รับผิดชอบ', 'warning');
  loading(true, 'กำลังบันทึก...');
  try {
    await adm('adminSaveTeacher', t);
    bootstrap.Modal.getInstance($('mTeacher')).hide();
    loading(false);
    if (t.password) {
      const link = location.origin + location.pathname + '?page=admin';
      await alertBox('บันทึกบัญชีครูแล้ว', `<div class="text-start">ส่งข้อมูลนี้ให้คุณครู:<div class="p-3 rounded-3 bg-light mt-2 small" style="user-select:all">
        ลิงก์: ${esc(link)}<br>ชื่อผู้ใช้: <b>${esc(t.username || (S.teachers.find(x => x.user_id === t.user_id) || {}).username)}</b><br>รหัสผ่าน: <b>${esc(t.password)}</b></div>
        <div class="small text-secondary mt-2">คุณครูเปลี่ยนรหัสผ่านเองได้ที่เมนู "ตั้งค่า"</div></div>`, '✅');
    } else toast('บันทึกแล้ว');
    loadTeachers();
  } catch (e) { loading(false); alertBox('บันทึกไม่สำเร็จ', esc(errMsg(e)), '⚠️'); }
}
async function deleteTeacher(id) {
  const t = S.teachers.find(x => x.user_id === id);
  if (!await confirmBox('ลบบัญชีครู', `ลบบัญชี <b>${esc(t.username)}</b> (${esc(t.full_name)})?<br><small>ข้อมูลนักเรียนและผลสอบไม่ถูกลบ</small>`, { danger: true, yes: 'ลบบัญชี', icon: '🗑️' })) return;
  loading(true);
  try { await adm('adminDeleteTeacher', id); toast('ลบบัญชีแล้ว'); loadTeachers(); }
  catch (e) { loading(false); toast(errMsg(e), 'danger'); }
}
