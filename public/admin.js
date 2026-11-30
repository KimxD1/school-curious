// =============================================================
//  초등학교가 궁금해요! - 선생님 메뉴
// =============================================================
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  // 선생님 메뉴를 열어 두고 자리를 비웠을 때 자동으로 로그아웃 (분)
  const AUTO_LOGOUT_MINUTES = 10;

  const GRADE_COLORS = ['#9E9E9E', '#FF7A59', '#FFB020', '#3CC47C', '#2F8CFF', '#8B5CF6', '#EC4899'];
  const S = {
    token: sessionStorage.getItem('sc_admin') || '',
    questions: [],
    items: [],
    blocked: [],
    settings: { approveDrawings: false, extraBlock: [], extraAllow: [] },
    qFilter: 'all',
    type: 'all',
    poll: null,
  };

  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const time = ts => {
    const d = new Date(ts), now = new Date();
    const hm = d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' });
    return d.toDateString() === now.toDateString() ? `오늘 ${hm}` : `${d.getMonth() + 1}월 ${d.getDate()}일 ${hm}`;
  };
  const I = (n, cls = '') => `<svg class="ic${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="icons.svg#${n}"/></svg>`;
  const qTitle = id => S.questions.find(q => q.id === id)?.title || '';

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.innerHTML = `<span>${esc(msg)}</span>`; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  async function api(url, opts = {}) {
    const res = await fetch(url, {
      method: opts.method || 'GET',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Token': S.token },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && data.code === 'LOGIN') { logout(true); throw new Error(data.error); }
    if (!res.ok) throw new Error(data.error || '문제가 생겼어요');
    return data;
  }

  // =========================================================
  //  로그인 (숫자 패드)
  // =========================================================
  let pin = '';
  function drawDots() { $$('#dots i').forEach((d, i) => d.classList.toggle('on', i < pin.length)); }
  async function press(k) {
    if (k === 'back') pin = pin.slice(0, -1);
    else if (k === 'clear') pin = '';
    else if (/^\d$/.test(k) && pin.length < 4) pin += k;
    drawDots();
    if (pin.length === 4) {
      const tryPin = pin;
      try {
        const res = await fetch('/api/admin/login', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: tryPin }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || '비밀번호가 달라요');
        S.token = data.token;
        sessionStorage.setItem('sc_admin', S.token);
        $('#loginMsg').textContent = '';
        showAdmin();
      } catch (e) {
        $('#loginMsg').textContent = e.message;
        const c = $('#loginCard'); c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake');
      }
      pin = ''; setTimeout(drawDots, 250);
    }
  }
  $('#keypad').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    press(b.dataset.k || b.textContent.trim());
  });
  addEventListener('keydown', e => {
    if (!$('#login').hidden) {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('back');
    } else if (e.key === 'Escape') { closeViewer(); closeModal(false); $('#iconPicker').hidden = true; }
  });

  function logout(expired) {
    if (S.token && !expired) fetch('/api/admin/logout', { method: 'POST', headers: { 'X-Admin-Token': S.token } }).catch(() => {});
    S.token = '';
    sessionStorage.removeItem('sc_admin');
    clearInterval(S.poll);
    $('#adminView').hidden = true;
    $('#login').hidden = false;
    if (expired) $('#loginMsg').textContent = '다시 로그인해 주세요';
  }
  $('#logoutBtn').addEventListener('click', () => logout(false));

  // 자리를 비우면 자동 로그아웃
  let idle;
  const wake = () => { clearTimeout(idle); idle = setTimeout(() => { if (S.token) { logout(false); $('#loginMsg').textContent = '오래 쉬어서 로그아웃했어요'; } }, AUTO_LOGOUT_MINUTES * 60000); };
  ['pointerdown', 'keydown', 'wheel'].forEach(ev => addEventListener(ev, wake, { passive: true }));

  // =========================================================
  //  관리 화면
  // =========================================================
  async function showAdmin() {
    $('#login').hidden = true;
    $('#adminView').hidden = false;
    wake();
    try {
      S.questions = await (await fetch('/api/questions', { cache: 'no-store' })).json();
      fillQSelect();
      fillGQSelect();
      renderQEditors();
      await Promise.all([loadItems(), loadBlocked(), loadSettings()]);
    } catch (e) { return; }
    clearInterval(S.poll);
    S.poll = setInterval(() => { loadItems(); loadBlocked(); }, 8000);
  }

  // ---------- 통계 ----------
  function renderStats() {
    const it = S.items;
    const n = f => it.filter(f).length;
    const stats = [
      ['all', 'images', '#6366F1', '전체 답', it.length, ''],
      ['chat', 'chats', '#2F8CFF', '채팅', n(c => c.type === 'chat'), ''],
      ['draw', 'scribble', '#FF8A00', '손글씨', n(c => c.type === 'draw'), ''],
      ['pending', 'eye', '#F59E0B', '확인 기다림', n(c => c.pending), n(c => c.pending) ? 'alert' : ''],
      ['blocked', 'prohibit', '#EF4444', '막힌 글', S.blocked.length, ''],
    ];
    $('#stats').innerHTML = stats.map(([k, icon, color, label, v, cls]) =>
      `<button class="stat ${cls}" data-k="${k}" style="--t:${color}"><span class="stat-ic">${I(icon)}</span><span class="stat-txt"><small>${label}</small><b>${v}</b></span></button>`).join('');
  }
  $('#stats').addEventListener('click', e => {
    const b = e.target.closest('.stat'); if (!b) return;
    if (b.dataset.k === 'blocked') return setTab('blocked');
    setTab('list'); setType(b.dataset.k);
  });

  // ---------- 탭 ----------
  function setTab(t) {
    $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    $$('.tab').forEach(s => s.classList.toggle('on', s.id === `tab-${t}`));
  }
  $('#tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setTab(b.dataset.tab); });

  // ---------- 올라온 답 ----------
  async function loadItems() {
    try { S.items = await api('/api/admin/comments'); } catch { return; }
    renderStats(); renderItems(); renderGrades();
  }

  // ---------- 학년별 분포 ----------
  const GRADES = [1, 2, 3, 4, 5, 6];
  let gQ = 'all';
  function fillGQSelect() {
    $('#gQSelect').innerHTML = `<option value="all">모든 질문</option>` +
      S.questions.map(q => `<option value="${q.id}">${q.id}번 · ${esc(q.title)}</option>`).join('');
    $('#gQSelect').value = gQ;
  }
  $('#gQSelect').addEventListener('change', e => { gQ = e.target.value; renderGrades(); });

  function renderGrades() {
    if (!S.items || !$('#gChart')) return;
    const list = S.items.filter(c => gQ === 'all' || c.qid === Number(gQ));
    const row = g => {
      const its = list.filter(c => c.grade === g);
      return { g, chat: its.filter(c => c.type === 'chat').length, draw: its.filter(c => c.type === 'draw').length,
        total: its.length, kids: new Set(its.filter(c => c.name).map(c => c.name)).size };
    };
    const rows = GRADES.map(row);
    const total = list.length;
    const max = Math.max(1, ...rows.map(r => r.total));
    const pct = n => total ? Math.round(n / total * 100) : 0;
    const top = [...rows].sort((a, b) => b.total - a.total)[0];
    const kids = new Set(list.filter(c => c.name).map(c => `${c.grade}|${c.name}`)).size;

    $('#gSummary').innerHTML = [
      ['모은 답', `${total}개`],
      ['답한 친구 (이름 기준)', `${kids}명`],
      ['가장 많이 답한 학년', top && top.total ? `${top.g}학년 · ${top.total}개 (${pct(top.total)}%)` : '-'],
    ].map(([k, v]) => `<div class="g-sum"><small>${k}</small><b>${v}</b></div>`).join('');

    $('#gChart').setAttribute('aria-label', '학년별 답 수: ' + rows.map(r => `${r.g}학년 ${r.total}개`).join(', '));
    $('#gChart').innerHTML = rows.map(r => `
      <div class="g-row">
        <span class="g" style="--av:${GRADE_COLORS[r.g]}">${r.g}학년</span>
        <div class="g-track">
          <div class="g-bar" style="width:${r.total / max * 100}%">
            ${r.chat ? `<span class="seg chat" style="flex:${r.chat}" data-tip="${r.g}학년 · 키보드로 쓰기 ${r.chat}개"></span>` : ''}
            ${r.draw ? `<span class="seg draw" style="flex:${r.draw}" data-tip="${r.g}학년 · 손으로 쓰기 ${r.draw}개"></span>` : ''}
          </div>
        </div>
        <span class="g-val"><b>${r.total}개</b> ${pct(r.total)}%</span>
      </div>`).join('') + (total ? '' : `<p class="desc g-none">아직 올라온 답이 없어요.</p>`);

    // 질문 × 학년 표
    const qs = gQ === 'all' ? S.questions : S.questions.filter(q => q.id === Number(gQ));
    const cell = (qid, g) => S.items.filter(c => c.qid === qid && c.grade === g).length;
    const mat = qs.map(q => ({ q, v: GRADES.map(g => cell(q.id, g)) }));
    const cmax = Math.max(1, ...mat.flatMap(m => m.v));
    const shade = n => n ? `style="--a:${(0.12 + 0.68 * n / cmax).toFixed(2)}" class="hot${n / cmax > .55 ? ' dark' : ''}"` : '';
    const colSum = GRADES.map((g, i) => mat.reduce((s, m) => s + m.v[i], 0));
    $('#gTable').innerHTML = `
      <thead><tr><th scope="col">질문</th>${GRADES.map(g => `<th scope="col">${g}학년</th>`).join('')}<th scope="col">합계</th></tr></thead>
      <tbody>${mat.map(m => `<tr><th scope="row"><b>${m.q.id}번</b> ${esc(m.q.title)}</th>${m.v.map((n, i) => `<td ${shade(n)} title="${m.q.id}번 · ${GRADES[i]}학년 ${n}개">${n || '·'}</td>`).join('')}<td class="sum">${m.v.reduce((a, b) => a + b, 0)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><th scope="row">합계</th>${colSum.map(n => `<td class="sum">${n}</td>`).join('')}<td class="sum">${colSum.reduce((a, b) => a + b, 0)}</td></tr></tfoot>`;
  }
  // 막대에 손을 올리면 자세한 숫자
  $('#gChart').addEventListener('pointermove', e => {
    const seg = e.target.closest('.seg'); const tip = $('#gTip');
    if (!seg) { tip.hidden = true; return; }
    tip.textContent = seg.dataset.tip; tip.hidden = false;
    const box = $('#gChart').getBoundingClientRect();
    tip.style.left = `${e.clientX - box.left}px`; tip.style.top = `${e.clientY - box.top + $('#gChart').offsetTop - 12}px`;
  });
  $('#gChart').addEventListener('pointerleave', () => { $('#gTip').hidden = true; });
  function setType(t) {
    S.type = t;
    $$('#typeSeg button').forEach(b => b.classList.toggle('on', b.dataset.type === t));
    renderItems();
  }
  $('#typeSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setType(b.dataset.type); });
  $('#qSelect').addEventListener('change', e => { S.qFilter = e.target.value; renderItems(); });

  function renderItems() {
    const list = S.items.filter(c =>
      (S.qFilter === 'all' || c.qid === Number(S.qFilter)) &&
      (S.type === 'all' || (S.type === 'pending' ? c.pending : c.type === S.type)));
    if (!list.length) {
      $('#items').innerHTML = `<div class="a-empty">${I(S.type === 'pending' ? 'check' : 'images', 'big')}${S.type === 'pending' ? '확인을 기다리는 손글씨가 없어요' : '아직 올라온 답이 없어요'}</div>`;
      return;
    }
    $('#items').innerHTML = list.map(c => `
      <article class="item ${c.pending ? 'is-pending' : ''} ${c.filtered ? 'is-filtered' : ''}" data-id="${c.id}">
        <div class="item-head">
          <span class="g" style="--av:${GRADE_COLORS[c.grade]}">${c.grade}학년</span>
          ${c.name ? `<b class="who-name">${esc(c.name)}</b>` : ''}
          <span class="q"><b>${c.qid}번</b> ${esc(qTitle(c.qid))}</span>
        </div>
        ${c.type === 'chat'
          ? `<div class="item-chat">${I('chat-dots')}<span>${esc(c.text)}</span></div>`
          : `<button class="item-draw" data-view="${c.id}"><img src="${esc(c.image)}" alt="손글씨" loading="lazy" /></button>`}
        <div class="item-foot">
          <span class="meta">${time(c.createdAt)}</span>
          ${c.pending ? `<span class="badge wait">${I('eye')}확인 기다림</span>` : ''}
          ${c.filtered ? `<span class="badge hid">${I('prohibit')}막을 말이 있어 숨겨짐</span>` : ''}
          <span class="acts">
            ${c.pending ? `<button class="a-btn green sm" data-approve="${c.id}">${I('check')}보이기</button>` : ''}
            <button class="a-btn red sm" data-del="${c.id}">${I('trash')}지우기</button>
          </span>
        </div>
      </article>`).join('');
  }

  $('#items').addEventListener('click', async e => {
    const v = e.target.closest('[data-view]');
    if (v) return openViewer(v.dataset.view);
    const ap = e.target.closest('[data-approve]');
    if (ap) {
      try { await api(`/api/admin/comments/${ap.dataset.approve}/approve`, { method: 'POST' }); toast('화면에 보이게 했어요'); loadItems(); }
      catch (err) { toast(err.message); }
      return;
    }
    const del = e.target.closest('[data-del]');
    if (del) {
      const c = S.items.find(x => x.id === del.dataset.del);
      const ok = await confirmModal({
        title: '이 답을 지울까요?',
        desc: `${c.qid}번 질문 · ${c.grade}학년${c.name ? ' ' + esc(c.name) : ''}의 ${c.type === 'chat' ? `채팅 "${c.text}"` : '손글씨'}을(를) 지워요. 되돌릴 수 없어요.`,
      });
      if (!ok) return;
      try {
        await api(`/api/admin/comments/${c.id}`, { method: 'DELETE' });
        const el = $(`.item[data-id="${c.id}"]`);
        el?.classList.add('bye');
        setTimeout(loadItems, 300);
        toast('지웠어요');
      } catch (err) { toast(err.message); }
    }
  });

  // ---------- 막힌 글 기록 ----------
  async function loadBlocked() {
    try { S.blocked = await api('/api/admin/blocked'); } catch { return; }
    renderStats();
    $('#blockedList').innerHTML = S.blocked.length
      ? S.blocked.map(b => `
        <div class="b-row">
          <span class="meta">${time(b.at)}</span>
          <span class="g" style="--av:${GRADE_COLORS[b.grade] || GRADE_COLORS[0]}">${b.grade || '?'}학년</span>
          ${b.name ? `<b class="who-name">${esc(b.name)}</b>` : ''}
          <span class="b-q">${b.qid}번</span>
          <span class="b-text">${esc(b.text)}</span>
          <span class="badge hid">${I('prohibit')}걸린 말: ${esc(b.word)}</span>
        </div>`).join('')
      : `<div class="a-empty">${I('plant', 'big')}막힌 글이 없어요</div>`;
  }
  $('#clearBlocked').addEventListener('click', async () => {
    if (!S.blocked.length) return;
    const ok = await confirmModal({ title: '막힌 글 기록을 비울까요?', desc: '기록만 지워지고, 사이트에는 아무 변화가 없어요.', ok: '비우기' });
    if (!ok) return;
    await api('/api/admin/blocked', { method: 'DELETE' }).catch(e => toast(e.message));
    loadBlocked();
  });

  // ---------- 설정 ----------
  async function loadSettings() {
    try { S.settings = await api('/api/admin/settings'); } catch { return; }
    $('#approveToggle').checked = !!S.settings.approveDrawings;
    ['extraBlock', 'extraAllow'].forEach(k => {
      $(`#chips-${k}`).innerHTML = (S.settings[k] || []).length
        ? S.settings[k].map(w => `<span class="chip-w">${esc(w)}<button data-list="${k}" data-word="${esc(w)}" aria-label="${esc(w)} 빼기">${I('x')}</button></span>`).join('')
        : '<span class="desc">아직 없어요</span>';
    });
  }
  async function saveSettings(patch, msg) {
    try { S.settings = await api('/api/admin/settings', { method: 'PUT', body: patch }); toast(msg); }
    catch (e) { toast(e.message); }
    loadSettings(); loadItems();
  }
  $('#approveToggle').addEventListener('change', e =>
    saveSettings({ approveDrawings: e.target.checked }, e.target.checked ? '이제 손글씨는 확인 후에 보여요' : '이제 손글씨가 바로 올라가요'));
  $$('.word-form[data-list]').forEach(f => f.addEventListener('submit', e => {
    e.preventDefault();
    const input = $('input', f);
    const w = input.value.replace(/\s+/g, '');
    if (!w) return;
    const k = f.dataset.list;
    input.value = '';
    saveSettings({ [k]: [...(S.settings[k] || []), w] }, `"${w}" 을(를) 더했어요`);
  }));
  $('#tab-settings').addEventListener('click', e => {
    const b = e.target.closest('.chip-w button'); if (!b) return;
    const k = b.dataset.list, w = b.dataset.word;
    saveSettings({ [k]: S.settings[k].filter(x => x !== w) }, `"${w}" 을(를) 뺐어요`);
  });
  $('#testForm').addEventListener('submit', async e => {
    e.preventDefault();
    const text = $('#testInput').value.trim();
    if (!text) return;
    try {
      const { word } = await api('/api/admin/check', { method: 'POST', body: { text } });
      const r = $('#testResult');
      r.className = 'test-result ' + (word ? 'bad' : 'ok');
      r.innerHTML = word ? `${I('prohibit')} "${esc(word)}" 때문에 막혀요` : `${I('check')} 올라갈 수 있어요`;
    } catch (err) { toast(err.message); }
  });
  $('#clearAllBtn').addEventListener('click', async () => {
    const ok = await confirmModal({
      title: '모든 답을 지울까요?',
      desc: '채팅과 손글씨가 모두 지워지고 되돌릴 수 없어요. 정말 지우려면 아래 칸에 "모두지우기" 라고 써 주세요.',
      ok: '모두 지우기', input: '모두지우기',
    });
    if (!ok) return;
    try { await api('/api/admin/clear-all', { method: 'POST', body: { confirm: '모두지우기' } }); toast('모든 답을 지웠어요'); loadItems(); }
    catch (err) { toast(err.message); }
  });

  // =========================================================
  //  질문 관리 (질문 내용 · 아이콘 · 색 · 영상)
  // =========================================================
  const ICON_CHOICES = [
    ['bowl-food', '밥그릇'], ['notebook', '공책'], ['soccer-ball', '축구공'], ['toilet', '화장실'],
    ['chalkboard-teacher', '선생님'], ['handshake', '친구'], ['clock', '시계'], ['pencil-line', '연필'],
    ['backpack', '책가방'], ['pepper', '고추'], ['person-run', '달리기'], ['palette', '물감'],
    ['books', '책'], ['alarm', '자명종'], ['exam', '시험지'], ['lego-smiley', '장난감'],
    ['moon-stars', '밤'], ['confetti', '축하'], ['puzzle', '퍼즐'], ['student', '학생'],
    ['graduation-cap', '학사모'], ['bed', '침대'], ['tree', '나무'], ['sun', '해'],
    ['rainbow', '무지개'], ['house', '집'], ['smiley', '웃음'], ['star', '별'],
    ['heart', '하트'], ['chats', '대화'], ['question', '물음표'], ['video', '비디오'],
  ];
  const COLOR_CHOICES = ['#FF7A59', '#EF4444', '#F97316', '#F59E0B', '#22B573', '#14B8A6',
    '#0EA5E9', '#2F8CFF', '#6366F1', '#8B5CF6', '#A855F7', '#EC4899'];
  const VIDEO_MAX_MB = 500;
  let uploading = 0;

  function fillQSelect() {
    $('#qSelect').innerHTML = '<option value="all">모든 질문</option>' +
      S.questions.map(q => `<option value="${q.id}">${q.id}번 · ${esc(q.title)}</option>`).join('');
    $('#qSelect').value = S.qFilter;
  }

  function editorHTML(q) {
    const colors = COLOR_CHOICES.includes(q.color.toUpperCase()) ? COLOR_CHOICES : [q.color.toUpperCase(), ...COLOR_CHOICES];
    return `
      <div class="qe-head">
        <span class="qe-num">${q.id}번</span>
        <button class="qe-icon" data-act="icon" aria-label="아이콘 바꾸기" title="아이콘 바꾸기">
          ${I(q.icon)}<span class="qe-pen">${I('pencil-line')}</span>
        </button>
        <label class="qe-title-wrap">
          <span class="qe-label">질문 내용</span>
          <textarea class="qe-title" rows="2" maxlength="60">${esc(q.title)}</textarea>
        </label>
      </div>
      <div class="qe-colors" role="radiogroup" aria-label="카드 색">
        <span class="qe-label">카드 색</span>
        ${colors.map(c => `<button class="sw ${c === q.color.toUpperCase() ? 'on' : ''}" data-color="${c}" style="--sw:${c}" aria-label="${c}"></button>`).join('')}
      </div>
      <div class="qe-video">
        <div class="qe-preview">
          ${q.video
            ? `<video src="/${esc(q.video)}" controls preload="metadata" playsinline></video>`
            : `<div class="qe-novideo">${I('video')}<span>아직 영상이 없어요</span></div>`}
        </div>
        <div class="qe-vside">
          <button class="a-btn sm" data-act="upload">${I('video')}${q.video ? '영상 바꾸기' : '영상 올리기'}</button>
          ${q.video ? `<button class="a-btn ghost sm" data-act="unvideo">${I('trash')}영상 빼기</button>` : ''}
          <div class="progress" hidden><i></i><span>0%</span></div>
          <p class="qe-vname">${q.video ? esc(q.video.split('/').pop()) : 'mp4 파일을 골라 주세요'}</p>
        </div>
      </div>
      <div class="qe-foot">
        <span class="qe-state"></span>
        <a class="a-btn ghost sm" href="/#q${q.id}" target="_blank" rel="noopener">${I('monitor')}사이트에서 보기</a>
        <button class="a-btn green sm" data-act="save" disabled>${I('check')}저장</button>
      </div>`;
  }

  function renderQEditors() {
    $('#qList').innerHTML = S.questions.map(q =>
      `<article class="q-edit" data-id="${q.id}" style="--c:${q.color}">${editorHTML(q)}</article>`).join('');
  }
  function rerenderEditor(q) {
    const el = $(`.q-edit[data-id="${q.id}"]`);
    if (!el) return;
    el.style.setProperty('--c', q.color);
    el.dataset.icon = '';
    el.classList.remove('dirty');
    el.innerHTML = editorHTML(q);
  }

  // 지금 칸의 값 (아직 저장 안 한 것 포함)
  function draftOf(el) {
    const q = S.questions.find(x => x.id === Number(el.dataset.id));
    return {
      q,
      title: $('.qe-title', el).value.replace(/\s+/g, ' ').trim(),
      icon: el.dataset.icon || q.icon,
      color: ($('.sw.on', el)?.dataset.color || q.color).toUpperCase(),
    };
  }
  function checkDirty(el) {
    const d = draftOf(el);
    const dirty = d.title !== d.q.title || d.icon !== d.q.icon || d.color !== d.q.color.toUpperCase();
    el.classList.toggle('dirty', dirty);
    $('[data-act="save"]', el).disabled = !dirty || !d.title;
    $('.qe-state', el).textContent = dirty ? (d.title ? '저장하지 않은 변경이 있어요' : '질문 내용을 써 주세요') : '';
  }

  $('#qList').addEventListener('input', e => {
    const el = e.target.closest('.q-edit');
    if (el && e.target.matches('.qe-title')) checkDirty(el);
  });

  let pickingFor = null;
  $('#qList').addEventListener('click', async e => {
    const el = e.target.closest('.q-edit'); if (!el) return;
    const id = Number(el.dataset.id);
    const sw = e.target.closest('.sw');
    if (sw) {
      $$('.sw', el).forEach(x => x.classList.toggle('on', x === sw));
      el.style.setProperty('--c', sw.dataset.color);
      return checkDirty(el);
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'icon') {
      pickingFor = el;
      const cur = el.dataset.icon || S.questions.find(x => x.id === id).icon;
      $('#iconGrid').innerHTML = ICON_CHOICES.map(([n, label]) =>
        `<button class="${n === cur ? 'on' : ''}" data-icon="${n}">${I(n)}<span>${label}</span></button>`).join('');
      $('#iconPicker').style.setProperty('--c', getComputedStyle(el).getPropertyValue('--c'));
      $('#iconPicker').hidden = false;
    }
    if (act === 'save') {
      const d = draftOf(el);
      try {
        const q = await api(`/api/admin/questions/${id}`, { method: 'PUT', body: { title: d.title, icon: d.icon, color: d.color } });
        Object.assign(d.q, q);
        rerenderEditor(d.q);
        fillQSelect(); fillGQSelect(); renderItems(); renderGrades();
        toast(`${id}번 질문을 저장했어요`);
      } catch (err) { toast(err.message); }
    }
    if (act === 'upload') {
      if (el.classList.contains('busy')) return;
      const input = $('#videoFile');
      input.value = '';
      input.onchange = () => { if (input.files[0]) uploadVideo(el, input.files[0]); };
      input.click();
    }
    if (act === 'unvideo') {
      const ok = await confirmModal({ title: `${id}번 질문의 영상을 뺄까요?`, desc: '영상 파일이 지워지고, 아이들 화면에는 "영상 준비 중"이 나와요.', ok: '영상 빼기' });
      if (!ok) return;
      try {
        const q = await api(`/api/admin/questions/${id}/video`, { method: 'DELETE' });
        const cur = S.questions.find(x => x.id === id);
        cur.video = q.video;
        keepDraftAndRerender(el, cur);
        toast('영상을 뺐어요');
      } catch (err) { toast(err.message); }
    }
  });

  // 영상만 바뀌었을 때: 저장 안 한 제목·아이콘·색은 그대로 두기
  function keepDraftAndRerender(el, q) {
    const d = draftOf(el);
    rerenderEditor(q);
    const nel = $(`.q-edit[data-id="${q.id}"]`);
    $('.qe-title', nel).value = d.title;
    if (d.icon !== q.icon) { nel.dataset.icon = d.icon; $('.qe-icon', nel).innerHTML = `${I(d.icon)}<span class="qe-pen">${I('pencil-line')}</span>`; }
    $$('.sw', nel).forEach(x => x.classList.toggle('on', x.dataset.color === d.color));
    nel.style.setProperty('--c', d.color);
    checkDirty(nel);
  }

  $('#iconGrid').addEventListener('click', e => {
    const b = e.target.closest('[data-icon]'); if (!b || !pickingFor) return;
    pickingFor.dataset.icon = b.dataset.icon;
    $('.qe-icon', pickingFor).innerHTML = `${I(b.dataset.icon)}<span class="qe-pen">${I('pencil-line')}</span>`;
    checkDirty(pickingFor);
    $('#iconPicker').hidden = true;
  });
  $('#iconCancel').addEventListener('click', () => { $('#iconPicker').hidden = true; });
  $('#iconPicker').addEventListener('click', e => { if (e.target.id === 'iconPicker') $('#iconPicker').hidden = true; });

  function uploadVideo(el, file) {
    const id = Number(el.dataset.id);
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const type = file.type || { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' }[ext] || '';
    if (!['video/mp4', 'video/webm', 'video/quicktime'].includes(type)) { toast('mp4 영상 파일을 골라 주세요'); return; }
    if (file.size > VIDEO_MAX_MB * 1024 * 1024) { toast(`영상이 너무 커요 (${VIDEO_MAX_MB}MB까지)`); return; }
    const mb = (file.size / 1048576).toFixed(1);
    const bar = $('.progress', el);
    bar.hidden = false; el.classList.add('busy'); uploading++;
    $('.qe-vname', el).textContent = `${file.name} (${mb}MB) 올리는 중…`;
    $$('[data-act="upload"], [data-act="unvideo"]', el).forEach(b => { b.disabled = true; });

    const xhr = new XMLHttpRequest();
    xhr.open('PUT', `/api/admin/questions/${id}/video`);
    xhr.setRequestHeader('X-Admin-Token', S.token);
    xhr.setRequestHeader('Content-Type', type);
    xhr.upload.onprogress = ev => {
      if (!ev.lengthComputable) return;
      const p = Math.round(ev.loaded / ev.total * 100);
      $('i', bar).style.width = p + '%';
      $('span', bar).textContent = p < 100 ? `${p}%` : '저장하는 중…';
      wake();   // 올리는 동안 자동 로그아웃 안 되게
    };
    const done = () => { uploading--; el.classList.remove('busy'); };
    xhr.onload = () => {
      done();
      let data = {};
      try { data = JSON.parse(xhr.responseText); } catch {}
      if (xhr.status === 401) { logout(true); return; }
      if (xhr.status !== 200) {
        toast(data.error || '영상을 올리지 못했어요');
        keepDraftAndRerender(el, S.questions.find(x => x.id === id));
        return;
      }
      const cur = S.questions.find(x => x.id === id);
      cur.video = data.video;
      keepDraftAndRerender(el, cur);
      toast(`${id}번 질문 영상을 바꿨어요`);
    };
    xhr.onerror = () => {
      done();
      toast('인터넷 연결을 확인하고 다시 올려 주세요');
      keepDraftAndRerender(el, S.questions.find(x => x.id === id));
    };
    xhr.send(file);
  }
  addEventListener('beforeunload', e => { if (uploading || $('.q-edit.dirty')) { e.preventDefault(); e.returnValue = ''; } });

  // ---------- 확인 창 ----------
  let modalResolve = null;
  function confirmModal({ title, desc, ok = '지우기', input = '' }) {
    $('#modalTitle').textContent = title;
    $('#modalDesc').textContent = desc;
    $('#modalOk').textContent = ok;
    const inp = $('#modalInput');
    inp.hidden = !input; inp.value = ''; inp.placeholder = input;
    $('#modalOk').disabled = !!input;
    inp.oninput = () => { $('#modalOk').disabled = inp.value.replace(/\s/g, '') !== input; };
    $('#modal').hidden = false;
    if (input) setTimeout(() => inp.focus(), 50);
    return new Promise(r => { modalResolve = r; });
  }
  function closeModal(v) {
    if ($('#modal').hidden) return;
    $('#modal').hidden = true;
    modalResolve?.(v); modalResolve = null;
  }
  $('#modalCancel').addEventListener('click', () => closeModal(false));
  $('#modalOk').addEventListener('click', () => closeModal(true));
  $('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(false); });

  // ---------- 손글씨 크게 보기 ----------
  function openViewer(id) {
    const c = S.items.find(x => x.id === id); if (!c) return;
    $('#viewerImg').src = c.image;
    $('#viewerCap').innerHTML = `<b>${c.qid}번 질문</b> · ${c.grade}학년${c.name ? ' ' + esc(c.name) : ''} · ${time(c.createdAt)}`;
    const v = $('#viewer'); v.hidden = false; v.classList.remove('show'); void v.offsetWidth; v.classList.add('show');
  }
  function closeViewer() {
    const v = $('#viewer'); if (v.hidden) return;
    v.classList.remove('show'); setTimeout(() => { v.hidden = true; }, 250);
  }
  $('#viewer').addEventListener('click', closeViewer);

  // ---------- 시작 ----------
  if (S.token) showAdmin();
})();
