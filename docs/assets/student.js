/* ===================== STUDENT ===================== */
let E = null;            // สถานะการสอบปัจจุบัน
let timerH = null, lastSwitchAt = 0, submitting = false;

$('fStudentLogin').addEventListener('submit', e => {
  e.preventDefault();
  doStudentLogin(thaiNum($('inSid').value.trim()));
});

async function doStudentLogin(sid) {
  if (!sid) return;
  loading(true, 'กำลังตรวจสอบข้อมูล...');
  try {
    const h = await api('studentLogin', sid);
    S.home = h; S.sid = h.student.id;
    SS.set('nt_sid', h.student.id);
    applyInfo(h.info);
    renderHome();
    show('v-home');
  } catch (e) {
    SS.del('nt_sid');
    show('v-login');
    alertBox('เข้าสู่ระบบไม่สำเร็จ', esc(errMsg(e)), '⚠️');
  } finally { loading(false); }
}

function studentLogout() {
  SS.del('nt_sid'); S.home = null; S.sid = null;
  $('inSid').value = '';
  show('v-login');
}

function renderHome() {
  const h = S.home, st = h.student;
  $('stName').textContent = st.name;
  $('stInfo').innerHTML = `เลขประจำตัว ${esc(st.id)} · ชั้น ${esc(st.class)}/${esc(st.room)}`;
  if (h.info.announcement) {
    $('homeAnnounce').innerHTML = '<i class="bi bi-megaphone"></i> ' + rich(h.info.announcement);
    $('homeAnnounce').classList.remove('d-none');
  }
  $('quizList').innerHTML = h.quizzes.length ? h.quizzes.map(q => `
    <div class="col-md-6 col-lg-4"><div class="card quiz-card ${subjCls(q.subject)} h-100"><div class="card-body d-flex flex-column">
      <div class="mb-1"><span class="subject-pill ${subjCls(q.subject)}">${esc(q.subject || 'ทั่วไป')}</span> <span class="subject-pill">${esc(q.grade)}</span></div>
      <h6 class="fw-semibold mt-1">${esc(q.title)}</h6>
      <div class="small text-secondary mb-2">${esc(q.description || '')}</div>
      <div class="small d-flex flex-wrap gap-3 mb-3 text-secondary">
        <span><i class="bi bi-list-ol"></i> ${q.numQuestions} ข้อ</span>
        <span><i class="bi bi-stopwatch"></i> ${q.timeLimit ? q.timeLimit + ' นาที' : 'ไม่จำกัดเวลา'}</span>
        <span><i class="bi bi-arrow-repeat"></i> ทำแล้ว ${q.used}${q.maxAttempts ? '/' + q.maxAttempts : ''} ครั้ง</span>
        ${q.best >= 0 ? `<span style="color:${pctColor(q.best)}"><i class="bi bi-trophy"></i> สูงสุด ${q.best}%</span>` : ''}
      </div>
      ${q.closeAt ? `<div class="small text-danger mb-2"><i class="bi bi-calendar-x"></i> ปิดสอบ ${fmtDate(q.closeAt)}</div>` : ''}
      <div class="mt-auto">${q.canTake
        ? `<button class="btn btn-primary w-100 rounded-4" onclick="askStart('${q.id}')"><i class="bi bi-play-circle"></i> ${q.used ? 'ทำอีกครั้ง' : 'เริ่มทำแบบทดสอบ'}</button>`
        : `<button class="btn btn-secondary w-100 rounded-4" disabled>${esc(q.reason)}</button>`}</div>
    </div></div></div>`).join('')
    : `<div class="col-12"><div class="card"><div class="empty"><i class="bi bi-inbox"></i>ยังไม่มีแบบทดสอบที่เปิดให้ทำ</div></div></div>`;

  $('historyBox').innerHTML = h.history.length ? `<div class="table-responsive"><table class="table table-hover align-middle mb-0">
    <thead><tr><th>วันที่</th><th>แบบทดสอบ</th><th class="text-center">คะแนน</th><th class="text-center">ร้อยละ</th><th></th></tr></thead><tbody>
    ${h.history.map(r => `<tr><td class="small">${fmtDate(r.timestamp)}</td><td>${esc(r.quizTitle)}</td>
      <td class="text-center">${r.score}/${r.total}</td>
      <td class="text-center fw-semibold" style="color:${pctColor(r.percent)}">${r.percent}</td>
      <td class="text-end"><button class="btn btn-sm btn-outline-primary rounded-pill" onclick="viewMyResult('${r.id}')"><i class="bi bi-eye"></i> ${r.review === 'full' ? 'ดูเฉลย' : 'ดูผล'}</button></td></tr>`).join('')}
    </tbody></table></div>` : `<div class="empty"><i class="bi bi-journal"></i>ยังไม่มีประวัติการทำแบบทดสอบ</div>`;
}

async function askStart(qid) {
  const q = S.home.quizzes.find(x => x.id === qid);
  const ok = await confirmBox('พร้อมเริ่มทำแบบทดสอบหรือไม่?', `
    <div class="text-start small mt-2">
      <div class="fw-semibold text-dark mb-1">${esc(q.title)}</div>
      <ul class="mb-0">
        <li>จำนวน ${q.numQuestions} ข้อ ${q.timeLimit ? '· เวลา ' + q.timeLimit + ' นาที (หมดเวลาระบบจะส่งคำตอบอัตโนมัติ)' : ''}</li>
        <li>ห้ามสลับหน้าจอ/แอป หรือเปิดแท็บอื่นระหว่างสอบ ระบบจะบันทึกการสลับหน้าจอไว้</li>
        <li>เมื่อส่งคำตอบแล้ว จะทราบผลคะแนนทันที</li>
      </ul></div>`, { yes: 'เริ่มสอบ', icon: '📝' });
  if (!ok) return;
  loading(true, 'กำลังเตรียมข้อสอบ...');
  try {
    const d = await api('startQuiz', S.sid, qid);
    E = {
      token: d.token, quiz: d.quiz, questions: d.questions, answers: {}, cur: 0,
      startedAt: d.startedAt, clientStart: Date.now(), switches: 0, sid: S.sid
    };
    saveExam();
    beginExam();
  } catch (e) {
    alertBox('ไม่สามารถเริ่มสอบได้', esc(errMsg(e)), '⚠️');
  } finally { loading(false); }
}

function saveExam() { if (E) LS.set('nt_exam', E); }

async function resumeExam(p) {
  E = p;
  S.sid = p.sid;
  await alertBox('กลับเข้าสู่การสอบ', 'ระบบพบการสอบที่ยังไม่ได้ส่ง จะพากลับไปทำต่อ (เวลายังคงนับต่อเนื่อง)', '⏳');
  beginExam();
}

function beginExam() {
  submitting = false;
  $('exTitle').textContent = E.quiz.title;
  show('v-exam');
  renderQ();
  startTimer();
  armAntiCheat(true);
  updateSwitchText();
}

function renderQ() {
  const q = E.questions[E.cur], n = E.questions.length;
  const a = E.answers[q.id];
  let body = '';
  if (q.type === 'fill') {
    body = `<label class="form-label small text-secondary mt-2">พิมพ์คำตอบ</label>
      <input class="form-control form-control-lg rounded-4" id="fillAns" value="${esc(a || '')}" autocomplete="off" placeholder="คำตอบของนักเรียน">`;
  } else {
    body = q.choices.map((c, i) => `<button type="button" class="choice ${String(a) === String(c.k) ? 'sel' : ''}" onclick="pick('${c.k}')">
      <span class="lbl">${i + 1}</span><span class="flex-grow-1">${rich(c.t)}</span></button>`).join('');
  }
  $('qBox').innerHTML = `<div class="d-flex align-items-start mb-2">
      <span class="q-no">${E.cur + 1}</span>
      <div class="q-text flex-grow-1">${rich(q.question)}</div></div>
    ${imgTag(q.image)}<div class="mt-3">${body}</div>`;
  if (q.type === 'fill') {
    const inp = $('fillAns');
    inp.addEventListener('input', () => { E.answers[q.id] = inp.value; saveExam(); renderNav(); });
  }
  $('btnPrev').disabled = E.cur === 0;
  $('btnNext').disabled = E.cur === n - 1;
  renderNav();
}

function pick(k) {
  const q = E.questions[E.cur];
  E.answers[q.id] = k;
  saveExam();
  renderQ();
  if (E.cur < E.questions.length - 1) setTimeout(() => goQ(E.cur + 1), 280);
}

function goQ(i) {
  if (i < 0 || i >= E.questions.length) return;
  E.cur = i; saveExam(); renderQ();
  $('qBox').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function answeredCount() {
  return E.questions.filter(q => E.answers[q.id] !== undefined && String(E.answers[q.id]).trim() !== '').length;
}

function renderNav() {
  const n = E.questions.length, done = answeredCount();
  $('exProgress').textContent = `ตอบแล้ว ${done}/${n}`;
  $('exBar').style.width = (done / n * 100) + '%';
  $('navGrid').innerHTML = E.questions.map((q, i) => {
    const has = E.answers[q.id] !== undefined && String(E.answers[q.id]).trim() !== '';
    return `<button class="${has ? 'done' : ''} ${i === E.cur ? 'cur' : ''}" onclick="goQ(${i})">${i + 1}</button>`;
  }).join('');
}

function startTimer() {
  clearInterval(timerH);
  const tick = () => {
    const el = $('exTimer');
    const elapsed = Math.floor((Date.now() - E.clientStart) / 1000);
    if (!E.quiz.timeLimit) {
      el.innerHTML = `<i class="bi bi-stopwatch"></i> ${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`;
      return;
    }
    const left = E.quiz.timeLimit * 60 - elapsed;
    if (left <= 0) {
      el.innerHTML = '<i class="bi bi-alarm"></i> 00:00';
      clearInterval(timerH);
      doSubmit('time');
      return;
    }
    el.classList.toggle('warn', left <= 60);
    el.innerHTML = `<i class="bi bi-stopwatch"></i> ${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
  };
  tick();
  timerH = setInterval(tick, 1000);
}

/* ---------- ระบบป้องกันการทุจริตเบื้องต้น ---------- */
function onVis() { if (document.visibilityState === 'hidden') registerSwitch(); }
function onBlur() { setTimeout(() => { if (!document.hasFocus()) registerSwitch(); }, 300); }
function noCopy(e) { e.preventDefault(); }
function onUnload(e) { e.preventDefault(); e.returnValue = ''; }

function armAntiCheat(on) {
  const f = on ? 'addEventListener' : 'removeEventListener';
  document[f]('visibilitychange', onVis);
  window[f]('blur', onBlur);
  ['copy', 'cut', 'contextmenu', 'selectstart'].forEach(ev => $('v-exam')[f](ev, noCopy));
  window[f]('beforeunload', onUnload);
}

function registerSwitch() {
  if (!E || submitting) return;
  const now = Date.now();
  if (now - lastSwitchAt < 1500) return;   // กันนับซ้ำ (blur + visibilitychange)
  lastSwitchAt = now;
  E.switches = (E.switches || 0) + 1;
  saveExam();
  updateSwitchText();
  const max = E.quiz.maxSwitches;
  if (max > 0 && E.switches >= max) {
    $('cheatMsg').innerHTML = `สลับหน้าจอครบ ${max} ครั้ง ระบบส่งคำตอบอัตโนมัติ`;
    $('cheatOverlay').classList.add('show');
    doSubmit('switch');
    return;
  }
  $('cheatMsg').innerHTML = `ครั้งที่ ${E.switches}${max ? ' จาก ' + max + ' ครั้ง (ครบแล้วระบบจะส่งคำตอบอัตโนมัติ)' : ''}<br><small>ระบบบันทึกการสลับหน้าจอไว้ให้ครูทราบ</small>`;
  $('cheatOverlay').classList.add('show');
}

function updateSwitchText() {
  $('exSwitch').innerHTML = E.switches ? `<i class="bi bi-exclamation-triangle"></i> สลับหน้าจอ ${E.switches} ครั้ง` : '';
}

async function confirmSubmit() {
  const n = E.questions.length, done = answeredCount();
  const miss = E.questions.map((q, i) => (E.answers[q.id] === undefined || String(E.answers[q.id]).trim() === '') ? i + 1 : null).filter(Boolean);
  const ok = await confirmBox('ยืนยันการส่งคำตอบ', `ตอบแล้ว <b>${done}</b> จาก ${n} ข้อ` +
    (miss.length ? `<div class="text-danger small mt-2">ยังไม่ได้ตอบข้อ: ${miss.join(', ')}</div>` : '<div class="text-success small mt-2">ตอบครบทุกข้อแล้ว</div>'),
    { yes: 'ส่งคำตอบ', icon: '📨' });
  if (ok) doSubmit('');
}

async function doSubmit(auto) {
  if (submitting) return;
  submitting = true;
  clearInterval(timerH);
  loading(true, 'กำลังส่งคำตอบและตรวจคะแนน...');
  const meta = {
    switches: E.switches, auto: auto, sid: E.sid, quizId: E.quiz.id,
    qids: E.questions.map(q => q.id), startedAt: E.startedAt
  };
  let tries = 0;
  while (true) {
    try {
      const res = await api('submitQuiz', E.token, E.answers, meta);
      armAntiCheat(false);
      LS.del('nt_exam');
      E = null;
      $('cheatOverlay').classList.remove('show');
      renderResult(res, auto);
      show('v-result');
      break;
    } catch (e) {
      tries++;
      if (tries < 3) { await new Promise(r => setTimeout(r, 1500)); continue; }
      loading(false);
      const again = await confirmBox('ส่งคำตอบไม่สำเร็จ', esc(errMsg(e)) + '<br><small>คำตอบของนักเรียนยังถูกเก็บไว้ในเครื่อง กด "ลองอีกครั้ง"</small>', { yes: 'ลองอีกครั้ง', icon: '📶' });
      if (again) { tries = 0; loading(true, 'กำลังส่งคำตอบ...'); continue; }
      submitting = false;
      break;
    }
  }
  loading(false);
}

function renderResult(r, auto) {
  const p = r.percent, col = pctColor(p);
  const msg = p >= 80 ? 'ยอดเยี่ยมมาก! 🎉' : p >= 70 ? 'เก่งมาก! พยายามต่อไปนะ 👍' : p >= 50 ? 'ทำได้ดี ลองทบทวนข้อที่ผิดอีกครั้ง 💪' : 'ไม่เป็นไร ศึกษาเฉลยแล้วลองใหม่นะ 📚';
  const autoTxt = auto === 'time' ? '<div class="alert alert-warning py-2 small">หมดเวลา ระบบส่งคำตอบอัตโนมัติ</div>'
    : auto === 'switch' ? '<div class="alert alert-danger py-2 small">ระบบส่งคำตอบอัตโนมัติ เนื่องจากสลับหน้าจอเกินกำหนด</div>' : '';
  $('resultBox').innerHTML = `
    <div class="card mb-3"><div class="card-body text-center p-4">
      ${autoTxt}
      <div class="small text-secondary">${esc(r.studentName)} · ${esc(r.class)}/${esc(r.room)}</div>
      <h5 class="mb-3">${esc(r.quizTitle)}</h5>
      <div class="score-ring" style="--p:${p};--ring:${col}"><div class="in">
        <div class="big" style="color:${col}">${r.score}</div><div class="text-secondary">จาก ${r.total} คะแนน</div></div></div>
      <div class="fs-4 fw-semibold mt-3" style="color:${col};font-family:Kanit">ร้อยละ ${p} · ระดับ${levelText(p)}</div>
      <div class="mt-1">${msg}</div>
      <div class="row g-2 mt-3 small">
        <div class="col-4"><div class="p-2 rounded-3 bg-success-subtle"><div class="fs-5 fw-semibold text-success">${r.correct}</div>ข้อที่ถูก</div></div>
        <div class="col-4"><div class="p-2 rounded-3 bg-danger-subtle"><div class="fs-5 fw-semibold text-danger">${r.numQuestions - r.correct}</div>ข้อที่ผิด</div></div>
        <div class="col-4"><div class="p-2 rounded-3 bg-primary-subtle"><div class="fs-6 fw-semibold text-primary">${fmtDur(r.duration)}</div>เวลาที่ใช้</div></div>
      </div>
      <div class="d-flex gap-2 justify-content-center mt-3">
        <button class="btn btn-primary rounded-pill px-4" onclick="backHome()"><i class="bi bi-house"></i> กลับหน้าหลัก</button>
      </div>
    </div></div>
    ${r.mode === 'full' ? '<h5 class="mb-3"><i class="bi bi-journal-check text-primary"></i> เฉลยรายข้อ</h5>' : ''}
    ${renderReviewItems(r)}
    <div class="text-center my-3"><button class="btn btn-outline-primary rounded-pill px-4" onclick="backHome()"><i class="bi bi-house"></i> กลับหน้าหลัก</button></div>`;
}

async function viewMyResult(id) {
  loading(true);
  try {
    const r = await api('getMyResult', S.sid, id);
    renderResult(r, r.auto);
    show('v-result');
  } catch (e) { toast(errMsg(e), 'danger'); }
  finally { loading(false); }
}

function backHome() {
  if (S.sid) doStudentLogin(S.sid); else show('v-login');
}
