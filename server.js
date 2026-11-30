// =============================================================
//  초등학교가 궁금해요! - 서버
//  외부 패키지 없이 Node.js 기본 기능만 사용합니다.
// =============================================================
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { check: findBadWord } = require('./filter');

const PORT = process.env.PORT || 3000;

// ★ 관리자(선생님) 비밀번호  ─ Azure 에서는 '환경 변수 ADMIN_PASSWORD' 로 바꿀 수도 있어요
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '9520';

// ★ 선생님 메뉴에서 올릴 수 있는 영상 한 개의 최대 크기 (MB)
const VIDEO_MAX_MB = 500;

const PUBLIC_DIR = path.join(__dirname, 'public');
const DEFAULT_QUESTIONS_FILE = path.join(__dirname, 'data', 'questions.json');   // 처음 질문 (기본값)

// 저장 위치
//  - 내 컴퓨터: 프로젝트 안의 data 폴더
//  - Azure 웹앱: /home/data/school-curious  (GitHub로 다시 배포해도 지워지지 않아요)
const DATA_DIR = process.env.DATA_DIR
  || (process.env.WEBSITE_SITE_NAME ? '/home/data/school-curious' : path.join(__dirname, 'data'));
const COMMENTS_FILE = path.join(DATA_DIR, 'comments.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const BLOCKED_FILE = path.join(DATA_DIR, 'blocked.json');
const DRAW_DIR = path.join(DATA_DIR, 'drawings');
const VIDEO_DIR = path.join(DATA_DIR, 'videos');                 // 선생님 메뉴에서 올린 영상
const QUESTIONS_FILE = path.join(DATA_DIR, 'questions.json');    // 선생님 메뉴에서 고친 질문
fs.mkdirSync(DRAW_DIR, { recursive: true });
fs.mkdirSync(VIDEO_DIR, { recursive: true });
// 처음 켤 때 저장 폴더에 질문 파일이 없으면 기본 질문을 복사
// data/questions.version 숫자를 올려서 배포하면, 저장된 질문을 새 기본 질문으로 한 번 바꿔요
// (선생님 메뉴에서 고친 질문·올린 영상도 새 기본 질문으로 바뀌어요)
const DEFAULT_QUESTIONS_VERSION = (() => { try { return fs.readFileSync(path.join(__dirname, 'data', 'questions.version'), 'utf8').trim(); } catch { return ''; } })();
const QUESTIONS_VERSION_FILE = path.join(DATA_DIR, 'questions.version');
const savedQuestionsVersion = (() => { try { return fs.readFileSync(QUESTIONS_VERSION_FILE, 'utf8').trim(); } catch { return ''; } })();
if (!fs.existsSync(QUESTIONS_FILE) || (DEFAULT_QUESTIONS_VERSION && savedQuestionsVersion !== DEFAULT_QUESTIONS_VERSION)) {
  if (fs.existsSync(QUESTIONS_FILE)) fs.copyFileSync(QUESTIONS_FILE, path.join(DATA_DIR, `questions-backup-${Date.now()}.json`));
  fs.copyFileSync(DEFAULT_QUESTIONS_FILE, QUESTIONS_FILE);
  if (DEFAULT_QUESTIONS_VERSION) fs.writeFileSync(QUESTIONS_VERSION_FILE, DEFAULT_QUESTIONS_VERSION);
  console.log(`[질문] 기본 질문으로 바꿨어요 (버전 ${DEFAULT_QUESTIONS_VERSION || '-'})`);
}

// 아이콘 이름 목록 (icons.svg 에 있는 것만 쓸 수 있게)
const ICON_IDS = new Set([...fs.readFileSync(path.join(PUBLIC_DIR, 'icons.svg'), 'utf8').matchAll(/<symbol id="([^"]+)"/g)].map(m => m[1]));

const LIMIT = { chat: 60, name: 10, imageBytes: 1.5 * 1024 * 1024 };

// ---------- 파일 읽기/쓰기 ----------
function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJSON(file, data) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}
let questions = readJSON(QUESTIONS_FILE, null) || readJSON(DEFAULT_QUESTIONS_FILE, []);
const loadQuestions = () => questions;
const saveQuestions = () => writeJSON(QUESTIONS_FILE, questions);

let comments = readJSON(COMMENTS_FILE, []).filter(c => c.type === 'chat' || c.type === 'draw');
let settings = Object.assign({ approveDrawings: false, extraBlock: [], extraAllow: [] }, readJSON(SETTINGS_FILE, {}));
let blocked = readJSON(BLOCKED_FILE, []);
const saveComments = () => writeJSON(COMMENTS_FILE, comments);
const saveSettings = () => writeJSON(SETTINGS_FILE, settings);
const saveBlocked = () => writeJSON(BLOCKED_FILE, blocked);

// ---------- 나쁜 말 검사 ----------
const badWord = text => findBadWord(text, { block: settings.extraBlock, allow: settings.extraAllow });
const isClean = c => c.type !== 'chat' || !badWord(c.text);
const isPublic = c => !c.pending && isClean(c);
const publicView = c => ({
  id: c.id, qid: c.qid, type: c.type, grade: c.grade, name: c.name || '', createdAt: c.createdAt,
  ...(c.type === 'chat' ? { text: c.text } : { image: `/drawings/${c.image}` }),
});

// ---------- 도우미 ----------
function sendJSON(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}
function readBody(req, maxBytes = 20000) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > maxBytes) { reject(new Error('too big')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { const s = Buffer.concat(chunks).toString('utf8'); resolve(s ? JSON.parse(s) : {}); } catch (e) { reject(e); }
    });
  });
}
const clean = (v, max) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, max);
const cleanWords = list => [...new Set((Array.isArray(list) ? list : [])
  .map(w => String(w).replace(/\s+/g, '').slice(0, 20)).filter(Boolean))].slice(0, 300);
const clientIp = req => (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.webmanifest': 'application/manifest+json',
};

// 파일 보내기 (영상은 앞으로/뒤로 넘기기가 되도록 Range 요청 지원)
function sendFile(req, res, file, cache) {
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('없는 페이지예요'); }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const range = req.headers.range;
    if (range && /^bytes=/.test(range)) {
      const [s, e] = range.replace('bytes=', '').split('-');
      const start = parseInt(s, 10) || 0;
      const end = e ? Math.min(parseInt(e, 10), stat.size - 1) : stat.size - 1;
      if (start >= stat.size) { res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }); return res.end(); }
      res.writeHead(206, {
        'Content-Type': type, 'Accept-Ranges': 'bytes',
        'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1,
      });
      return fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': stat.size, 'Accept-Ranges': 'bytes',
      'Cache-Control': cache || (type.startsWith('video') ? 'public, max-age=86400' : 'no-cache') });
    fs.createReadStream(file).pipe(res);
  });
}
function serveStatic(req, res, urlPath) {
  let rel;
  try { rel = decodeURIComponent(urlPath === '/' ? '/index.html' : urlPath); } catch { res.writeHead(400); return res.end(); }
  if (rel === '/admin') rel = '/admin.html';
  // 손글씨 그림
  const m = rel.match(/^\/drawings\/([0-9a-f-]{36}\.png)$/);
  if (m) return sendFile(req, res, path.join(DRAW_DIR, m[1]), 'public, max-age=31536000, immutable');
  // 선생님 메뉴에서 올린 영상
  const v = rel.match(/^\/media\/(q\d+-\d+\.(?:mp4|webm|mov))$/);
  if (v) return sendFile(req, res, path.join(VIDEO_DIR, v[1]), 'public, max-age=31536000, immutable');
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }
  sendFile(req, res, file);
}

// ---------- 관리자 로그인 ----------
const tokens = new Map();                 // token → 만료 시각
const loginFails = new Map();             // ip → { count, until }
const TOKEN_HOURS = 12;
function isAdmin(req) {
  const t = req.headers['x-admin-token'];
  const exp = t && tokens.get(t);
  if (!exp) return false;
  if (exp < Date.now()) { tokens.delete(t); return false; }
  return true;
}
// 영상 파일이 실제로 있는지 (다른 컴퓨터에서 올린 영상 주소만 남아 있는 경우 대비)
function videoExists(v) {
  if (!v) return false;
  const m = String(v).match(/^media\/(.+)$/);
  return fs.existsSync(m ? path.join(VIDEO_DIR, m[1]) : path.join(PUBLIC_DIR, v));
}
// 선생님 메뉴에서 올렸던 영상 파일 지우기 (처음부터 들어 있던 public/videos 영상은 그대로 둠)
function removeUploadedVideo(q) {
  const m = String(q.video || '').match(/^media\/(q\d+-\d+\.(?:mp4|webm|mov))$/);
  if (m) fs.unlink(path.join(VIDEO_DIR, m[1]), () => {});
}
function deleteComment(c) {
  if (c.image) fs.unlink(path.join(DRAW_DIR, c.image), () => {});
  comments = comments.filter(x => x.id !== c.id);
}

// ---------- API ----------
async function handleApi(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
  const M = req.method;

  // ===== 누구나 =====
  if (M === 'GET' && parts[1] === 'questions' && parts.length === 2) {
    const shown = comments.filter(isPublic);
    return sendJSON(res, 200, loadQuestions().map(q => ({
      ...q,
      video: videoExists(q.video) ? q.video : '',
      chatCount: shown.filter(c => c.qid === q.id && c.type === 'chat').length,
      drawCount: shown.filter(c => c.qid === q.id && c.type === 'draw').length,
    })));
  }

  if (M === 'GET' && parts[1] === 'questions' && parts[3] === 'comments') {
    const qid = Number(parts[2]);
    return sendJSON(res, 200, comments.filter(c => c.qid === qid && isPublic(c)).map(publicView));
  }

  if (M === 'POST' && parts[1] === 'questions' && parts[3] === 'comments') {
    const qid = Number(parts[2]);
    if (!loadQuestions().some(q => q.id === qid)) return sendJSON(res, 404, { error: '없는 질문이에요' });
    let body;
    try { body = await readBody(req, 3 * 1024 * 1024); } catch { return sendJSON(res, 400, { error: '그림이 너무 커요. 다시 그려 줄래요?' }); }
    const grade = parseInt(body.grade, 10);
    if (!(grade >= 1 && grade <= 6)) return sendJSON(res, 400, { error: '몇 학년인지 골라 주세요!', code: 'NO_GRADE' });
    // 이름은 꼭 써야 답이 올라가요 (한글·영어 2~10글자)
    const name = clean(body.name, LIMIT.name);
    if (!name) return sendJSON(res, 400, { error: '내 이름을 써 주세요!', code: 'NO_NAME' });
    if (!/^[가-힣a-zA-Z ]{2,10}$/.test(name)) return sendJSON(res, 400, { error: '이름은 한글로 2~10글자로 써 주세요', code: 'BAD_NAME' });
    if (badWord(name)) {
      blocked.unshift({ at: Date.now(), qid, grade, name, text: `(이름) ${name}`, word: badWord(name) });
      blocked = blocked.slice(0, 300); saveBlocked();
      return sendJSON(res, 400, { error: '고운 말로 다시 써 줄래요?', code: 'BAD_WORD' });
    }

    const item = { id: crypto.randomUUID(), qid, type: body.type === 'draw' ? 'draw' : 'chat', grade, name, createdAt: Date.now() };

    if (item.type === 'chat') {
      item.text = clean(body.text, LIMIT.chat);
      if (!item.text) return sendJSON(res, 400, { error: '내용을 써 주세요' });
      const bad = badWord(item.text);
      if (bad) {
        blocked.unshift({ at: Date.now(), qid, grade, name, text: item.text, word: bad });
        blocked = blocked.slice(0, 300); saveBlocked();
        console.log(`[필터] ${new Date().toLocaleString('ko-KR')} ${qid}번 질문 막음: ${item.text}`);
        return sendJSON(res, 400, { error: '고운 말로 다시 써 줄래요?', code: 'BAD_WORD' });
      }
    } else {
      const m = String(body.image || '').match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/);
      const buf = m ? Buffer.from(m[1], 'base64') : null;
      const isPng = buf && buf.length > 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
      if (!isPng) return sendJSON(res, 400, { error: '그림을 저장하지 못했어요. 다시 해 볼까요?' });
      if (buf.length > LIMIT.imageBytes) return sendJSON(res, 400, { error: '그림이 너무 커요. 다시 그려 줄래요?' });
      item.image = `${item.id}.png`;
      fs.writeFileSync(path.join(DRAW_DIR, item.image), buf);
      if (settings.approveDrawings) item.pending = true;
    }
    comments.push(item);
    saveComments();
    return sendJSON(res, 201, { ...publicView(item), pending: !!item.pending });
  }

  // ===== 관리자 =====
  if (parts[1] === 'admin') {
    if (M === 'POST' && parts[2] === 'login') {
      const ip = clientIp(req);
      const f = loginFails.get(ip) || { count: 0, until: 0 };
      if (f.until > Date.now()) return sendJSON(res, 429, { error: `잠깐! ${Math.ceil((f.until - Date.now()) / 1000)}초 뒤에 다시 해 주세요` });
      let body = {};
      try { body = await readBody(req); } catch {}
      if (String(body.password || '') !== ADMIN_PASSWORD) {
        f.count++;
        if (f.count >= 5) { f.until = Date.now() + 60 * 1000; f.count = 0; }
        loginFails.set(ip, f);
        return sendJSON(res, 401, { error: '비밀번호가 달라요' });
      }
      loginFails.delete(ip);
      const token = crypto.randomBytes(24).toString('hex');
      tokens.set(token, Date.now() + TOKEN_HOURS * 3600 * 1000);
      return sendJSON(res, 200, { token });
    }

    if (!isAdmin(req)) return sendJSON(res, 401, { error: '다시 로그인해 주세요', code: 'LOGIN' });

    if (M === 'POST' && parts[2] === 'logout') { tokens.delete(req.headers['x-admin-token']); return sendJSON(res, 200, { ok: true }); }

    if (M === 'GET' && parts[2] === 'comments') {
      const list = [...comments].sort((a, b) => b.createdAt - a.createdAt).map(c => ({
        ...publicView(c), pending: !!c.pending, filtered: !isClean(c),
      }));
      return sendJSON(res, 200, list);
    }

    if (M === 'DELETE' && parts[2] === 'comments' && parts[3]) {
      const c = comments.find(x => x.id === parts[3]);
      if (!c) return sendJSON(res, 404, { error: '이미 지워진 글이에요' });
      deleteComment(c); saveComments();
      return sendJSON(res, 200, { ok: true });
    }

    if (M === 'POST' && parts[2] === 'comments' && parts[4] === 'approve') {
      const c = comments.find(x => x.id === parts[3]);
      if (!c) return sendJSON(res, 404, { error: '없는 글이에요' });
      delete c.pending; saveComments();
      return sendJSON(res, 200, { ok: true });
    }

    if (M === 'POST' && parts[2] === 'clear-all') {
      let body = {};
      try { body = await readBody(req); } catch {}
      if (body.confirm !== '모두지우기') return sendJSON(res, 400, { error: '확인 글자가 달라요' });
      [...comments].forEach(deleteComment); saveComments();
      return sendJSON(res, 200, { ok: true });
    }

    if (parts[2] === 'blocked') {
      if (M === 'DELETE') { blocked = []; saveBlocked(); return sendJSON(res, 200, { ok: true }); }
      return sendJSON(res, 200, blocked);
    }

    if (parts[2] === 'settings') {
      if (M === 'PUT') {
        let body = {};
        try { body = await readBody(req, 50000); } catch { return sendJSON(res, 400, { error: '잘못된 요청이에요' }); }
        if ('approveDrawings' in body) settings.approveDrawings = !!body.approveDrawings;
        if ('extraBlock' in body) settings.extraBlock = cleanWords(body.extraBlock);
        if ('extraAllow' in body) settings.extraAllow = cleanWords(body.extraAllow);
        saveSettings();
      }
      return sendJSON(res, 200, settings);
    }

    // ----- 질문 고치기 (제목 · 아이콘 · 색) -----
    if (M === 'PUT' && parts[2] === 'questions' && parts[3] && !parts[4]) {
      const q = questions.find(x => x.id === Number(parts[3]));
      if (!q) return sendJSON(res, 404, { error: '없는 질문이에요' });
      let body = {};
      try { body = await readBody(req); } catch { return sendJSON(res, 400, { error: '잘못된 요청이에요' }); }
      if ('title' in body) {
        const t = clean(body.title, 60);
        if (!t) return sendJSON(res, 400, { error: '질문 내용을 써 주세요' });
        q.title = t;
      }
      if ('icon' in body) {
        if (!ICON_IDS.has(body.icon)) return sendJSON(res, 400, { error: '없는 아이콘이에요' });
        q.icon = body.icon;
      }
      if ('color' in body) {
        if (!/^#[0-9a-fA-F]{6}$/.test(body.color)) return sendJSON(res, 400, { error: '색이 올바르지 않아요' });
        q.color = body.color.toUpperCase();
      }
      saveQuestions();
      return sendJSON(res, 200, q);
    }

    // ----- 영상 올리기 / 바꾸기 (파일을 그대로 받아서 저장) -----
    if (M === 'PUT' && parts[2] === 'questions' && parts[4] === 'video') {
      const q = questions.find(x => x.id === Number(parts[3]));
      if (!q) return sendJSON(res, 404, { error: '없는 질문이에요' });
      const len = Number(req.headers['content-length'] || 0);
      if (len > VIDEO_MAX_MB * 1024 * 1024) return sendJSON(res, 413, { error: `영상이 너무 커요 (${VIDEO_MAX_MB}MB까지)` });
      const ext = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' }[String(req.headers['content-type']).split(';')[0]];
      if (!ext) return sendJSON(res, 400, { error: 'mp4 영상만 올릴 수 있어요' });
      const name = `q${q.id}-${Date.now()}.${ext}`;
      const tmp = path.join(VIDEO_DIR, name + '.uploading');
      const ok = await new Promise(resolve => {
        let size = 0, failed = false;
        const out = fs.createWriteStream(tmp);
        req.on('data', c => {
          size += c.length;
          if (size > VIDEO_MAX_MB * 1024 * 1024 && !failed) { failed = true; req.unpipe(out); out.destroy(); req.destroy(); resolve(false); }
        });
        req.pipe(out);
        out.on('finish', () => resolve(!failed && size > 0));
        out.on('error', () => resolve(false));
        req.on('aborted', () => resolve(false));
      });
      if (!ok) { fs.unlink(tmp, () => {}); return res.writableEnded ? undefined : sendJSON(res, 400, { error: '영상을 받지 못했어요. 다시 해 볼까요?' }); }
      // 진짜 영상 파일인지 앞부분 확인 (mp4/mov: 'ftyp', webm: 1A45DFA3)
      const head = Buffer.alloc(12);
      const fd = fs.openSync(tmp, 'r'); fs.readSync(fd, head, 0, 12, 0); fs.closeSync(fd);
      const isVideo = head.slice(4, 8).toString() === 'ftyp' || head.slice(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
      if (!isVideo) { fs.unlink(tmp, () => {}); return sendJSON(res, 400, { error: '영상 파일이 아닌 것 같아요' }); }
      fs.renameSync(tmp, path.join(VIDEO_DIR, name));
      removeUploadedVideo(q);
      q.video = `media/${name}`;
      saveQuestions();
      console.log(`[영상] ${q.id}번 질문 영상 바꿈: ${name} (${(fs.statSync(path.join(VIDEO_DIR, name)).size / 1048576).toFixed(1)}MB)`);
      return sendJSON(res, 200, q);
    }

    // ----- 영상 빼기 -----
    if (M === 'DELETE' && parts[2] === 'questions' && parts[4] === 'video') {
      const q = questions.find(x => x.id === Number(parts[3]));
      if (!q) return sendJSON(res, 404, { error: '없는 질문이에요' });
      removeUploadedVideo(q);
      q.video = '';
      saveQuestions();
      return sendJSON(res, 200, q);
    }

    if (M === 'POST' && parts[2] === 'check') {
      let body = {};
      try { body = await readBody(req); } catch {}
      return sendJSON(res, 200, { word: badWord(clean(body.text, 200)) });
    }
  }

  sendJSON(res, 404, { error: 'not found' });
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url).catch(err => { console.error(err); sendJSON(res, 500, { error: '서버 오류' }); });
  } else {
    serveStatic(req, res, url.pathname);
  }
}).listen(PORT, () => {
  console.log(`\n  🏫 초등학교가 궁금해요!  →  http://localhost:${PORT}`);
  console.log(`  🔒 선생님 메뉴           →  http://localhost:${PORT}/admin\n`);
});
