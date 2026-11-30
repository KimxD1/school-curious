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
  const qTitle = id => S.questions.find(q => q.id === id)?.title || '';

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('show');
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
    } else if (e.key === 'Escape') { closeViewer(); closeModal(false); }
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
      S.questions = await (await fetch('/api/questions')).json();
      $('#qSelect').innerHTML = '<option value="all">모든 질문</option>' +
        S.questions.map(q => `<option value="${q.id}">${q.id}번 · ${esc(q.title)}</option>`).join('');
      $('#qSelect').value = S.qFilter;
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
      ['all', '전체 답', it.length, ''],
      ['chat', '💬 채팅', n(c => c.type === 'chat'), ''],
      ['draw', '✍️ 손글씨', n(c => c.type === 'draw'), ''],
      ['pending', '👀 확인 기다림', n(c => c.pending), n(c => c.pending) ? 'alert' : ''],
      ['blocked', '🚫 막힌 글', S.blocked.length, ''],
    ];
    $('#stats').innerHTML = stats.map(([k, label, v, cls]) =>
      `<button class="stat ${cls}" data-k="${k}"><small>${label}</small><b>${v}</b></button>`).join('');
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
    renderStats(); renderItems();
  }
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
      $('#items').innerHTML = `<div class="a-empty">${S.type === 'pending' ? '확인을 기다리는 손글씨가 없어요 👍' : '아직 올라온 답이 없어요'}</div>`;
      return;
    }
    $('#items').innerHTML = list.map(c => `
      <article class="item ${c.pending ? 'is-pending' : ''} ${c.filtered ? 'is-filtered' : ''}" data-id="${c.id}">
        <div class="item-head">
          <span class="g" style="--av:${GRADE_COLORS[c.grade]}">${c.grade}학년</span>
          <span class="q"><b>${c.qid}번</b> ${esc(qTitle(c.qid))}</span>
        </div>
        ${c.type === 'chat'
          ? `<div class="item-chat">💬 ${esc(c.text)}</div>`
          : `<button class="item-draw" data-view="${c.id}"><img src="${esc(c.image)}" alt="손글씨" loading="lazy" /></button>`}
        <div class="item-foot">
          <span class="meta">${time(c.createdAt)}</span>
          ${c.pending ? '<span class="badge wait">👀 확인 기다림</span>' : ''}
          ${c.filtered ? '<span class="badge hid">🚫 막을 말이 있어 숨겨짐</span>' : ''}
          <span class="acts">
            ${c.pending ? `<button class="a-btn green sm" data-approve="${c.id}">✅ 보이기</button>` : ''}
            <button class="a-btn red sm" data-del="${c.id}">🗑 지우기</button>
          </span>
        </div>
      </article>`).join('');
  }

  $('#items').addEventListener('click', async e => {
    const v = e.target.closest('[data-view]');
    if (v) return openViewer(v.dataset.view);
    const ap = e.target.closest('[data-approve]');
    if (ap) {
      try { await api(`/api/admin/comments/${ap.dataset.approve}/approve`, { method: 'POST' }); toast('화면에 보이게 했어요 ✅'); loadItems(); }
      catch (err) { toast(err.message); }
      return;
    }
    const del = e.target.closest('[data-del]');
    if (del) {
      const c = S.items.find(x => x.id === del.dataset.del);
      const ok = await confirmModal({
        title: '이 답을 지울까요?',
        desc: `${c.qid}번 질문 · ${c.grade}학년의 ${c.type === 'chat' ? `채팅 "${c.text}"` : '손글씨'}을(를) 지워요. 되돌릴 수 없어요.`,
      });
      if (!ok) return;
      try {
        await api(`/api/admin/comments/${c.id}`, { method: 'DELETE' });
        const el = $(`.item[data-id="${c.id}"]`);
        el?.classList.add('bye');
        setTimeout(loadItems, 300);
        toast('지웠어요 🗑');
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
          <span class="b-q">${b.qid}번</span>
          <span class="b-text">${esc(b.text)}</span>
          <span class="badge hid">걸린 말: ${esc(b.word)}</span>
        </div>`).join('')
      : '<div class="a-empty">막힌 글이 없어요 🌱</div>';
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
        ? S.settings[k].map(w => `<span class="chip-w">${esc(w)}<button data-list="${k}" data-word="${esc(w)}" aria-label="${esc(w)} 빼기">✕</button></span>`).join('')
        : '<span class="desc">아직 없어요</span>';
    });
  }
  async function saveSettings(patch, msg) {
    try { S.settings = await api('/api/admin/settings', { method: 'PUT', body: patch }); toast(msg); }
    catch (e) { toast(e.message); }
    loadSettings(); loadItems();
  }
  $('#approveToggle').addEventListener('change', e =>
    saveSettings({ approveDrawings: e.target.checked }, e.target.checked ? '이제 손글씨는 확인 후에 보여요 👀' : '이제 손글씨가 바로 올라가요'));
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
      r.textContent = word ? `🚫 "${word}" 때문에 막혀요` : '✅ 올라갈 수 있어요';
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
    $('#viewerCap').innerHTML = `<b>${c.qid}번 질문</b> · ${c.grade}학년 · ${time(c.createdAt)}`;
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
