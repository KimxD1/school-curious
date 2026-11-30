// =============================================================
//  초등학교가 궁금해요! - 화면 동작
// =============================================================
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  // ★ 아무도 만지지 않으면 몇 초 뒤에 처음 화면으로 돌아갈지 (여러 아이가 태블릿 한 대를 같이 쓰기 때문)
  //   돌아가면 학년·쓰던 글·그리던 글씨가 지워져서, 다음 친구가 새로 시작할 수 있어요.
  const IDLE_SECONDS = 120;

  const state = {
    questions: [],
    current: null,
    comments: [],
    mode: 'chat',
    filter: 'all',
    grade: 0,
    name: '',          // 답을 쓰는 친구 이름 (꼭 써야 보낼 수 있어요)
    mine: new Set(),   // 지금 쓰고 있는 친구가 보낸 채팅 (오른쪽 파란 말풍선)
    seen: new Set(),
    poll: null,
    openerCard: null,
    lastSig: '',
  };

  const GRADE_COLORS = ['#9E9E9E', '#FF7A59', '#FFB020', '#3CC47C', '#2F8CFF', '#8B5CF6', '#EC4899'];
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- 서버와 이야기하기 ----------
  async function api(url, opts = {}) {
    const res = await fetch(url, {
      ...opts,
      headers: { 'Content-Type': 'application/json' },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || '문제가 생겼어요');
      err.code = data.code;
      throw err;
    }
    return data;
  }

  // ---------- 작은 도우미 ----------
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function ago(ts) {
    const s = Math.floor((Date.now() - ts) / 1000);
    if (s < 60) return '방금 전';
    if (s < 3600) return `${Math.floor(s / 60)}분 전`;
    if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
    const d = new Date(ts);
    return `${d.getMonth() + 1}월 ${d.getDate()}일`;
  }
  const writer = c => c.name ? `${c.grade}학년 ${c.name}` : `${c.grade}학년 형님·누나`;
  // 이름: 한글·영어 2~10글자
  const NAME_RE = /^[가-힣a-zA-Z ]{2,10}$/;
  const cleanName = v => String(v || '').replace(/\s+/g, ' ').trim();
  // 아이콘 (Phosphor Icons · icons.svg)
  const I = (n, cls = '') => `<svg class="ic${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="icons.svg#${n}"/></svg>`;
  const avatar = c => `<span class="avatar" style="--av:${GRADE_COLORS[c.grade] || GRADE_COLORS[0]}">${c.grade}학년</span>`;

  let toastTimer;
  function toast(msg, icon = '', ms = 2400) {
    const t = $('#toast');
    t.innerHTML = (icon ? I(icon) : '') + `<span>${esc(msg)}</span>`;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), ms);
  }

  // ---------- 나쁜 말이 들어 있을 때 ----------
  let warnTimer;
  function showWarn() {
    const w = $('#warn');
    w.hidden = false;
    w.classList.remove('show'); void w.offsetWidth; w.classList.add('show');
    clearTimeout(warnTimer);
    warnTimer = setTimeout(hideWarn, 3500);
  }
  function hideWarn() {
    const w = $('#warn');
    w.classList.remove('show');
    setTimeout(() => { if (!w.classList.contains('show')) w.hidden = true; }, 300);
  }
  $('#warn').addEventListener('click', hideWarn);

  function handleSendError(err) {
    if (err.code === 'NO_GRADE') { checkWho(); return; }
    if (err.code !== 'BAD_WORD') { toast(err.message); return; }
    const box = $('#chatInput');
    box.value = '';   // 큰 화면에 나쁜 말이 계속 보이지 않도록 비워요
    box.classList.remove('field-bad'); void box.offsetWidth; box.classList.add('field-bad');
    box.addEventListener('input', () => box.classList.remove('field-bad'), { once: true });
    showWarn();
  }

  const BURST_COLORS = ['#FF7A59', '#FFB020', '#2F8CFF', '#22B573', '#EC4899', '#8B5CF6'];
  function burst(el, icons) {
    if (reduceMotion || !el) return;
    const r = el.getBoundingClientRect();
    for (let i = 0; i < 8; i++) {
      const f = document.createElement('span');
      f.className = 'fly';
      f.style.color = BURST_COLORS[(i + Math.floor(Math.random() * 6)) % 6];
      f.innerHTML = I(icons[i % icons.length]);
      f.style.left = r.left + r.width / 2 - 11 + 'px';
      f.style.top = r.top + r.height / 2 - 11 + 'px';
      const a = (Math.PI * 2 * i) / 8 + Math.random() * .5;
      const dist = 50 + Math.random() * 40;
      f.style.setProperty('--fx', Math.cos(a) * dist + 'px');
      f.style.setProperty('--fy', Math.sin(a) * dist - 30 + 'px');
      f.style.setProperty('--fr', (Math.random() * 120 - 60) + 'deg');
      document.body.appendChild(f);
      setTimeout(() => f.remove(), 1000);
    }
  }

  // 숫자가 촤라락 올라가는 효과
  function countTo(el, to) {
    const from = Number(el.textContent) || 0;
    if (from === to || reduceMotion) { el.textContent = to; return; }
    const start = performance.now(), dur = 700;
    const step = now => {
      const p = Math.min(1, (now - start) / dur);
      el.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ---------- 질문 카드 ----------
  function cardHTML(q) {
    return `
      <div class="card-top">
        <span class="num">${q.id}번</span>
        <span class="q-ic">${I(q.icon)}</span>
      </div>
      <h3>${esc(q.title)}</h3>
      <div class="card-foot">
        <span class="tag chat">${I('chat-dots')}<b data-c="chat">${q.chatCount}</b></span>
        <span class="tag draw">${I('scribble')}<b data-c="draw">${q.drawCount}</b></span>
        ${q.video ? `<span class="tag video">${I('play')}영상</span>` : '<span class="tag novideo">영상 준비 중</span>'}
      </div>`;
  }

  const revealer = new IntersectionObserver(entries => {
    entries.forEach(e => {
      if (!e.isIntersecting) return;
      const el = e.target;
      const delay = (Number(el.dataset.order) % 6) * 60;
      setTimeout(() => el.classList.add('in'), reduceMotion ? 0 : delay);
      revealer.unobserve(el);
    });
  }, { threshold: .1 });

  function renderGrid() {
    const grid = $('#grid');
    grid.innerHTML = '';
    state.questions.forEach((q, i) => {
      const card = document.createElement('button');
      card.className = 'card';
      card.dataset.id = q.id;
      card.dataset.order = i;
      card.style.setProperty('--c', q.color);
      card.setAttribute('aria-label', `${q.id}번 질문: ${q.title}`);
      card.innerHTML = cardHTML(q);
      card.addEventListener('click', () => openQuestion(q.id, card));
      addTilt(card);
      grid.appendChild(card);
      revealer.observe(card);
    });
    applyFilter();
    updateTotals();
  }

  function addTilt(card) {
    if (reduceMotion || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    card.addEventListener('pointermove', e => {
      const r = card.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - .5;
      const y = (e.clientY - r.top) / r.height - .5;
      card.style.setProperty('--ry', `${x * 10}deg`);
      card.style.setProperty('--rx', `${-y * 10}deg`);
    });
    card.addEventListener('pointerleave', () => {
      card.style.setProperty('--ry', '0deg');
      card.style.setProperty('--rx', '0deg');
    });
  }

  function updateTotals() {
    const total = state.questions.reduce((n, q) => n + q.chatCount + q.drawCount, 0);
    countTo($('#totalCount'), total);
  }

  function updateCardCounts(q) {
    const card = $(`.card[data-id="${q.id}"]`);
    if (!card) return;
    ['chat', 'draw'].forEach(t => {
      const el = $(`[data-c="${t}"]`, card);
      const v = t === 'chat' ? q.chatCount : q.drawCount;
      if (Number(el.textContent) !== v) {
        el.textContent = v;
        el.parentElement.classList.remove('bump'); void el.offsetWidth; el.parentElement.classList.add('bump');
      }
    });
  }

  // 질문 목록 숫자 새로 받기 (다른 태블릿에서 쓴 답·선생님이 지운 글도 반영)
  async function refreshQuestions() {
    try {
      const list = await api('/api/questions');
      list.forEach(n => {
        const q = state.questions.find(x => x.id === n.id);
        if (!q || state.current === q) return;
        // 선생님 메뉴에서 질문·아이콘·색·영상을 바꿨으면 카드도 새로 그리기
        if (q.title !== n.title || q.icon !== n.icon || q.color !== n.color || q.video !== n.video) {
          Object.assign(q, n);
          const card = $(`.card[data-id="${q.id}"]`);
          if (card) {
            card.style.setProperty('--c', q.color);
            card.setAttribute('aria-label', `${q.id}번 질문: ${q.title}`);
            card.innerHTML = cardHTML(q);
            card.classList.remove('flash'); void card.offsetWidth; card.classList.add('flash');
          }
          return;
        }
        q.chatCount = n.chatCount; q.drawCount = n.drawCount;
        updateCardCounts(q);
      });
      updateTotals();
      applyFilter();
    } catch {}
  }

  // ---------- 필터 ----------
  function moveIndicator() {
    const active = $('.chip.active');
    const ind = $('.chip-indicator');
    ind.style.width = active.offsetWidth + 'px';
    ind.style.transform = `translateX(${active.offsetLeft}px)`;
  }
  function applyFilter() {
    $$('.card').forEach(card => {
      const q = state.questions.find(x => x.id === Number(card.dataset.id));
      const show = state.filter === 'all' || (state.filter === 'empty' && q.chatCount + q.drawCount === 0);
      card.classList.toggle('hide', !show);
    });
  }
  $('#filters').addEventListener('click', e => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    $$('.chip').forEach(c => c.classList.toggle('active', c === chip));
    state.filter = chip.dataset.filter;
    moveIndicator();
    applyFilter();
  });
  addEventListener('resize', moveIndicator);

  // ---------- 상세 창 열기/닫기 ----------
  async function openQuestion(id, fromCard, push = true) {
    const q = state.questions.find(x => x.id === id);
    if (!q) return;
    state.current = q;
    state.seen = new Set();
    state.lastSig = '';
    state.openerCard = fromCard || $(`.card[data-id="${id}"]`);
    if (push) history.pushState({ q: id }, '', `#q${id}`);

    const overlay = $('#overlay');
    const sheet = $('#sheet');
    sheet.style.setProperty('--qc', q.color);
    $('#qNum').textContent = `${q.id}번 질문`;
    $('#qTitle').textContent = q.title;
    $('#drawQ').innerHTML = `<b>${q.id}번 질문</b> ${esc(q.title)}`;
    renderPlayer(q);
    $('#chatRoom').innerHTML = '';
    $('#drawings').innerHTML = '';
    pad.clear(true);
    overlay.hidden = false;
    overlay.classList.remove('closing');
    sheet.scrollTop = 0;
    $('.sheet-right').scrollTop = 0;
    document.body.classList.add('lock');

    // 카드에서 창이 커지는 애니메이션
    if (!reduceMotion && state.openerCard) {
      const a = state.openerCard.getBoundingClientRect();
      const b = sheet.getBoundingClientRect();
      sheet.animate([
        { transform: `translate(${a.left + a.width / 2 - (b.left + b.width / 2)}px, ${a.top + a.height / 2 - (b.top + b.height / 2)}px) scale(${a.width / b.width}, ${a.height / b.height})`, opacity: .4, borderRadius: '60px' },
        { transform: 'none', opacity: 1 },
      ], { duration: 520, easing: 'cubic-bezier(.22,1,.36,1)' });
    }

    setMode(state.mode, false);
    await loadComments(true);
    clearInterval(state.poll);
    state.poll = setInterval(() => loadComments(false), 4000);
  }

  function closeQuestion(fromHistory = false) {
    const overlay = $('#overlay');
    if (overlay.hidden || overlay.classList.contains('closing')) return;
    clearInterval(state.poll);
    const video = $('#player video');
    if (video) video.pause();
    closeViewer();
    const sheet = $('#sheet');
    const finish = () => {
      overlay.hidden = true;
      overlay.classList.remove('closing');
      $('#player').innerHTML = '';
      document.body.classList.remove('lock');
      state.openerCard?.focus({ preventScroll: true });
    };
    if (reduceMotion) finish();
    else {
      overlay.classList.add('closing');
      sheet.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(30px) scale(.94)', opacity: 0 }],
        { duration: 280, easing: 'ease-in' }).onfinish = finish;
    }
    state.current = null;
    refreshQuestions();
    if (!fromHistory && location.hash) history.back();
  }

  $('#overlay').addEventListener('click', e => { if (e.target.closest('[data-close]')) closeQuestion(); });
  addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (!$('#viewer').hidden) closeViewer(); else closeQuestion();
  });
  addEventListener('popstate', () => {
    const m = location.hash.match(/^#q(\d+)$/);
    if (m) { if (state.current?.id !== Number(m[1])) openQuestion(Number(m[1]), null, false); }
    else closeQuestion(true);
  });

  // ---------- 영상 ----------
  function renderPlayer(q) {
    const p = $('#player');
    if (!q.video) {
      p.innerHTML = `<div class="no-video"><span class="big">${I(q.icon)}</span><p>질문 영상을 준비하고 있어요</p><small>조금만 기다려 주세요!</small></div>`;
      return;
    }
    p.innerHTML = `
      <video src="${esc(q.video)}" playsinline preload="metadata"></video>
      <button class="play-cover" aria-label="영상 재생"><span class="play-btn">${I('play')}</span></button>`;
    const v = $('video', p), cover = $('.play-cover', p);
    cover.addEventListener('click', () => { v.controls = true; v.play(); cover.classList.add('gone'); });
    v.addEventListener('ended', () => { cover.classList.remove('gone'); $('.play-btn', cover).innerHTML = I('undo'); });
    v.addEventListener('play', () => cover.classList.add('gone'));
  }

  // ---------- 답 불러오기 ----------
  async function loadComments(first) {
    const q = state.current;
    if (!q) return;
    try {
      const list = await api(`/api/questions/${q.id}/comments`);
      if (state.current !== q) return;
      const sig = list.map(c => c.id).join('|');
      if (!first && sig === state.lastSig) return;
      state.lastSig = sig;
      state.comments = list;
      q.chatCount = list.filter(c => c.type === 'chat').length;
      q.drawCount = list.filter(c => c.type === 'draw').length;
      countTo($('#chatCount'), q.chatCount);
      countTo($('#drawCount'), q.drawCount);
      updateCardCounts(q);
      updateTotals();
      renderChat(first);
      renderDrawings();
    } catch {
      if (first) toast('답을 불러오지 못했어요', 'warning');
    }
  }

  // ---------- 채팅 ----------
  function renderChat(first) {
    const room = $('#chatRoom');
    const chats = state.comments.filter(c => c.type === 'chat').sort((a, b) => a.createdAt - b.createdAt);
    // 선생님이 지운 글은 화면에서도 빼기
    const ids = new Set(chats.map(c => c.id));
    $$('.msg', room).forEach(el => { if (!ids.has(el.dataset.id)) { el.remove(); state.seen.delete(el.dataset.id); } });
    if (!chats.length) {
      room.innerHTML = `<div class="empty"><span class="big">${I('chats')}</span>아직 올라온 답이 없어요.<br>첫 번째로 말해 줄래요?</div>`;
      return;
    }
    $('.empty', room)?.remove();
    const nearBottom = room.scrollHeight - room.scrollTop - room.clientHeight < 80;
    let added = false;
    chats.forEach(c => {
      if (state.seen.has(c.id)) return;
      state.seen.add(c.id);
      added = true;
      const el = document.createElement('div');
      el.className = 'msg' + (state.mine.has(c.id) ? ' me' : '');
      el.dataset.id = c.id;
      if (first) el.style.animation = 'none';
      el.innerHTML = `${avatar(c)}<div class="bubble-wrap"><span class="who-line">${esc(writer(c))} · ${ago(c.createdAt)}</span><div class="bubble">${esc(c.text)}</div></div>`;
      room.appendChild(el);
    });
    if (added && (first || nearBottom)) room.scrollTo({ top: room.scrollHeight, behavior: first ? 'auto' : 'smooth' });
  }

  async function sendChat(text) {
    text = text.trim();
    if (!text) { $('#chatInput').focus(); return; }
    if (!checkWho()) return;
    try {
      const item = await api(`/api/questions/${state.current.id}/comments`, {
        method: 'POST', body: { type: 'chat', text, grade: state.grade, name: state.name },
      });
      state.mine.add(item.id);
      $('#chatInput').value = '';
      burst($('.send'), ['star', 'sparkle', 'heart']);
      await loadComments(false);
      $('#chatRoom').scrollTo({ top: $('#chatRoom').scrollHeight, behavior: 'smooth' });
    } catch (e) { handleSendError(e); }
  }
  $('#chatForm').addEventListener('submit', e => { e.preventDefault(); sendChat($('#chatInput').value); });
  $('#quick').addEventListener('click', e => { const b = e.target.closest('button'); if (b) sendChat(b.textContent); });

  // =============================================================
  //  손으로 쓰기 (그림판)
  // =============================================================
  const COLORS = [
    ['#2E2640', '검정'], ['#FF4D4D', '빨강'], ['#2F8CFF', '파랑'],
    ['#22B573', '초록'], ['#FF9500', '주황'], ['#8B5CF6', '보라'],
  ];
  const pad = (() => {
    const canvas = $('#canvas');
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    let strokes = [];          // [{color, size, erase, pts:[[x,y],...]}]
    let cur = null, pointerId = null;
    const tool = { color: COLORS[0][0], size: 11, erase: false };

    function drawStroke(s, from = 0) {
      const p = s.pts;
      ctx.save();
      ctx.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
      ctx.strokeStyle = s.color; ctx.fillStyle = s.color;
      ctx.lineWidth = s.erase ? s.size * 3 : s.size;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (p.length === 1) {
        ctx.beginPath(); ctx.arc(p[0][0], p[0][1], ctx.lineWidth / 2, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.beginPath();
        const start = Math.max(1, from);
        const [x0, y0] = start === 1 ? p[0] : [(p[start - 2][0] + p[start - 1][0]) / 2, (p[start - 2][1] + p[start - 1][1]) / 2];
        ctx.moveTo(x0, y0);
        for (let i = start; i < p.length; i++) {
          const mx = (p[i - 1][0] + p[i][0]) / 2, my = (p[i - 1][1] + p[i][1]) / 2;
          ctx.quadraticCurveTo(p[i - 1][0], p[i - 1][1], mx, my);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
    function redraw() {
      ctx.clearRect(0, 0, W, H);
      strokes.forEach(s => drawStroke(s));
    }
    const hasInk = () => strokes.some(s => !s.erase);
    function updateHint() {
      $('#canvasHint').classList.toggle('gone', strokes.length > 0);
      $('#undoBtn').disabled = !strokes.length;
      $('#clearBtn').disabled = !strokes.length;
    }
    function pos(e) {
      const r = canvas.getBoundingClientRect();
      return [Math.round((e.clientX - r.left) * W / r.width), Math.round((e.clientY - r.top) * H / r.height)];
    }

    canvas.addEventListener('pointerdown', e => {
      if (pointerId !== null) return;          // 손가락 하나만 (손바닥이 닿아도 괜찮게)
      e.preventDefault();
      pointerId = e.pointerId;
      canvas.setPointerCapture?.(e.pointerId);
      cur = { color: tool.color, size: tool.size, erase: tool.erase, pts: [pos(e)] };
      strokes.push(cur);
      drawStroke(cur);
      updateHint();
    });
    canvas.addEventListener('pointermove', e => {
      if (e.pointerId !== pointerId || !cur) return;
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      const before = cur.pts.length;
      (evs.length ? evs : [e]).forEach(ev => cur.pts.push(pos(ev)));
      if (before === 1) redraw(); else drawStroke(cur, before);
    });
    const end = e => {
      if (e.pointerId !== pointerId) return;
      pointerId = null; cur = null;
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);

    // 도구 버튼
    $('#colors').innerHTML = COLORS.map(([c, n], i) =>
      `<button role="radio" aria-checked="${i === 0}" aria-label="${n}" data-color="${c}" class="${i === 0 ? 'on' : ''}" style="--col:${c}"></button>`).join('');
    $('#colors').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      tool.color = b.dataset.color; tool.erase = false;
      $$('#colors button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); });
      $('#eraserBtn').classList.remove('on');
      $('#sizes').style.setProperty('--col', tool.color);
    });
    $('#sizes').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      tool.size = Number(b.dataset.size);
      $$('#sizes button').forEach(x => x.classList.toggle('on', x === b));
    });
    $('#eraserBtn').addEventListener('click', () => {
      tool.erase = !tool.erase;
      $('#eraserBtn').classList.toggle('on', tool.erase);
      $$('#colors button').forEach(x => x.classList.toggle('on', !tool.erase && x.dataset.color === tool.color));
    });
    $('#undoBtn').addEventListener('click', () => { strokes.pop(); redraw(); updateHint(); });
    $('#clearBtn').addEventListener('click', () => { if (strokes.length) clear(); });

    function clear(silent) {
      strokes = []; cur = null; pointerId = null;
      redraw(); updateHint();
      if (!silent) burst($('#clearBtn'), ['sparkle']);
    }
    function reset() {
      clear(true);
      tool.color = COLORS[0][0]; tool.size = 11; tool.erase = false;
      $$('#colors button').forEach((x, i) => x.classList.toggle('on', i === 0));
      $$('#sizes button').forEach(x => x.classList.toggle('on', x.dataset.size === '11'));
      $('#sizes').style.setProperty('--col', tool.color);
      $('#eraserBtn').classList.remove('on');
    }
    updateHint();
    return { clear, reset, hasInk, toPNG: () => canvas.toDataURL('image/png') };
  })();

  $('#drawSend').addEventListener('click', async () => {
    if (!pad.hasInk()) {
      toast('먼저 손가락으로 써 주세요', 'hand-pointing');
      const w = $('#canvasWrap'); w.classList.remove('nudge'); void w.offsetWidth; w.classList.add('nudge');
      return;
    }
    if (!checkWho()) return;
    const btn = $('#drawSend');
    btn.disabled = true;
    try {
      const item = await api(`/api/questions/${state.current.id}/comments`, {
        method: 'POST', body: { type: 'draw', image: pad.toPNG(), grade: state.grade, name: state.name },
      });
      burst(btn, ['heart', 'star', 'sparkle']);
      pad.clear(true);
      if (item.pending) {
        toast('보냈어요! 선생님이 확인하면 올라가요', 'eye', 3200);
      } else {
        toast('보냈어요! 고마워요', 'heart');
        await loadComments(false);
        setTimeout(() => $('.draw-toolbar').scrollIntoView({ block: 'start', behavior: 'smooth' }), 200);
      }
    } catch (err) { handleSendError(err); }
    btn.disabled = false;
  });

  function renderDrawings() {
    const box = $('#drawings');
    // 최근에 올린 답이 맨 위
    const list = state.comments.filter(c => c.type === 'draw').sort((a, b) => b.createdAt - a.createdAt);
    if (!list.length) {
      box.innerHTML = `<div class="empty"><span class="big">${I('images')}</span>아직 손으로 쓴 답이 없어요.<br>첫 번째로 써 줄래요?</div>`;
      return;
    }
    box.innerHTML = list.map(c => {
      const isNew = !state.seen.has(c.id);
      state.seen.add(c.id);
      return `
      <article class="draw-card" data-id="${c.id}" ${isNew ? '' : 'style="animation:none"'}>
        <button class="paper" data-view="${c.id}" aria-label="크게 보기"><img src="${esc(c.image)}" alt="${esc(writer(c))}의 손글씨 답" loading="lazy" /></button>
        <div class="draw-foot">
          ${avatar(c)}
          <span class="meta"><b>${esc(writer(c))}</b><br>${ago(c.createdAt)}</span>
        </div>
      </article>`;
    }).join('');
  }

  $('#drawings').addEventListener('click', e => {
    const view = e.target.closest('[data-view]');
    if (view) openViewer(view.dataset.view);
  });

  // 크게 보기
  function openViewer(id) {
    const c = state.comments.find(x => x.id === id);
    if (!c) return;
    $('#viewerImg').src = c.image;
    $('#viewerCap').innerHTML = `${avatar(c)} <b>${esc(writer(c))}</b>의 손글씨 답`;
    const v = $('#viewer');
    v.hidden = false;
    v.classList.remove('show'); void v.offsetWidth; v.classList.add('show');
  }
  function closeViewer() {
    const v = $('#viewer');
    if (v.hidden) return;
    v.classList.remove('show');
    setTimeout(() => { v.hidden = true; }, 250);
  }
  $('#viewer').addEventListener('click', closeViewer);

  // ---------- 채팅 / 손으로 쓰기 바꾸기 ----------
  function setMode(mode, focus = true) {
    state.mode = mode;
    $('#mode').dataset.mode = mode;
    $('#sheet').dataset.mode = mode;
    $$('.mode-btn').forEach(b => {
      const on = b.dataset.mode === mode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on);
    });
    $('#chatPanel').classList.toggle('active', mode === 'chat');
    $('#drawPanel').classList.toggle('active', mode === 'draw');
    if (mode === 'chat') {
      const room = $('#chatRoom');
      room.scrollTop = room.scrollHeight;
    } else {
      $('#player video')?.pause();
    }
    if (focus && mode === 'chat' && matchMedia('(pointer: fine)').matches) $('#chatInput').focus();
  }
  $('#mode').addEventListener('click', e => { const b = e.target.closest('.mode-btn'); if (b) setMode(b.dataset.mode); });

  // ---------- 나는 몇 학년? ----------
  function renderGrades() {
    $('#grades').innerHTML = [1, 2, 3, 4, 5, 6]
      .map(g => `<button type="button" class="grade ${state.grade === g ? 'on' : ''}" data-g="${g}" style="--gc:${GRADE_COLORS[g]}">${g}학년</button>`).join('');
  }
  $('#grades').addEventListener('click', e => {
    const b = e.target.closest('.grade');
    if (!b) return;
    state.grade = Number(b.dataset.g);
    $$('.grade').forEach(x => x.classList.toggle('on', x === b));
  });

  $('#nameInput').addEventListener('input', e => {
    state.name = cleanName(e.target.value);
    e.target.classList.remove('field-bad');
  });

  function nudgeWho(msg, focusName) {
    const who = $('#who');
    who.classList.remove('shake'); void who.offsetWidth; who.classList.add('shake');
    who.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (focusName) { $('#nameInput').classList.add('field-bad'); $('#nameInput').focus(); }
    toast(msg, 'hand-palm', 2800);
    return false;
  }
  function checkWho() {
    if (!state.grade) return nudgeWho('먼저 몇 학년인지 눌러 주세요!');
    state.name = cleanName($('#nameInput').value);
    if (!state.name) return nudgeWho('내 이름을 써 주세요!', true);
    if (!NAME_RE.test(state.name)) return nudgeWho('이름은 한글로 2~10글자로 써 주세요', true);
    return true;
  }

  // ---------- 태블릿: 키보드가 올라오면 글쓰기 칸을 크게 ----------
  const touchDevice = matchMedia('(pointer: coarse)').matches;
  const isField = el => el && (el.matches?.('#sheet input, #sheet textarea'));
  $('#sheet').addEventListener('focusin', e => {
    if (!touchDevice || !isField(e.target)) return;
    $('#sheet').classList.add('typing');
    setTimeout(() => e.target.scrollIntoView({ block: 'center', behavior: 'smooth' }), 350);
  });
  $('#sheet').addEventListener('focusout', () => {
    setTimeout(() => { if (!isField(document.activeElement)) $('#sheet').classList.remove('typing'); }, 150);
  });
  window.visualViewport?.addEventListener('resize', () => {
    if (isField(document.activeElement)) document.activeElement.scrollIntoView({ block: 'center' });
  });

  // ---------- 한동안 안 만지면 처음 화면으로 (다음 친구 차례) ----------
  let idleTimer;
  function resetForNextFriend() {
    state.grade = 0;
    state.name = '';
    $('#nameInput').value = ''; $('#nameInput').classList.remove('field-bad');
    state.mine.clear();
    renderGrades();
    $('#chatInput').value = ''; $('#chatInput').classList.remove('field-bad');
    pad.reset();
    document.activeElement?.blur?.();
    closeViewer();
    closeQuestion();
    hideWarn();
    scrollTo({ top: 0, behavior: 'smooth' });
  }
  function wake() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(resetForNextFriend, IDLE_SECONDS * 1000);
  }
  ['pointerdown', 'pointermove', 'keydown', 'input', 'wheel'].forEach(ev => addEventListener(ev, wake, { passive: true, capture: true }));
  // 영상을 보는 동안에는 처음 화면으로 돌아가지 않기
  document.addEventListener('timeupdate', e => { if (e.target.tagName === 'VIDEO') wake(); }, true);

  // ---------- 화면이 꺼지지 않게 (태블릿 미러링용) ----------
  let wakeLock = null;
  async function keepScreenOn() {
    try {
      if ('wakeLock' in navigator && !wakeLock && document.visibilityState === 'visible') {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      }
    } catch { /* 지원하지 않는 기기는 그냥 넘어가요 */ }
  }
  addEventListener('pointerdown', keepScreenOn, { passive: true });
  document.addEventListener('visibilitychange', keepScreenOn);

  // ---------- 전체 화면 버튼 ----------
  const fsBtn = $('#fullscreenBtn');
  const root = document.documentElement;
  if (root.requestFullscreen || root.webkitRequestFullscreen) {
    fsBtn.hidden = false;
    fsBtn.addEventListener('click', () => {
      if (document.fullscreenElement || document.webkitFullscreenElement) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else (root.requestFullscreen || root.webkitRequestFullscreen).call(root)?.catch?.(() => {});
    });
    const sync = () => fsBtn.classList.toggle('on', !!(document.fullscreenElement || document.webkitFullscreenElement));
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
  }

  // ---------- 스크롤하면 상단 바에 그림자 ----------
  addEventListener('scroll', () => $('.topbar').classList.toggle('scrolled', scrollY > 10), { passive: true });

  // ---------- 시작! ----------
  async function init() {
    renderGrades();
    wake();
    try {
      state.questions = await api('/api/questions');
    } catch {
      $('#grid').innerHTML = '<p class="empty">질문을 불러오지 못했어요. 새로고침 해 주세요.</p>';
      return;
    }
    $('#fAll').textContent = state.questions.length;
    renderGrid();
    requestAnimationFrame(moveIndicator);
    document.fonts?.ready.then(moveIndicator);
    setInterval(() => { if (!state.current) refreshQuestions(); }, 10000);
    const m = location.hash.match(/^#q(\d+)$/);
    if (m) {
      history.replaceState(null, '', location.pathname);
      openQuestion(Number(m[1]));
    }
  }
  init();
})();
