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

const PUBLIC_DIR = path.join(__dirname, 'public');
const QUESTIONS_FILE = path.join(__dirname, 'data', 'questions.json');

// 저장 위치
//  - 내 컴퓨터: 프로젝트 안의 data 폴더
//  - Azure 웹앱: /home/data/school-curious  (GitHub로 다시 배포해도 지워지지 않아요)
const DATA_DIR = process.env.DATA_DIR
  || (process.env.WEBSITE_SITE_NAME ? '/home/data/school-curious' : path.join(__dirname, 'data'));
const COMMENTS_FILE = path.join(DATA_DIR, 'comments.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const BLOCKED_FILE = path.join(DATA_DIR, 'blocked.json');
const DRAW_DIR = path.join(DATA_DIR, 'drawings');
fs.mkdirSync(DRAW_DIR, { recursive: true });

const LIMIT = { chat: 60, imageBytes: 1.5 * 1024 * 1024 };

// ---------- 파일 읽기/쓰기 ----------
function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJSON(file, data) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}
const loadQuestions = () => readJSON(QUESTIONS_FILE, []);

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
  id: c.id, qid: c.qid, type: c.type, grade: c.grade, createdAt: c.createdAt,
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
    if (!(grade >= 1 && grade <= 6)) return sendJSON(res, 400, { error: '몇 학년인지 골라 주세요! ✋', code: 'NO_GRADE' });

    const item = { id: crypto.randomUUID(), qid, type: body.type === 'draw' ? 'draw' : 'chat', grade, createdAt: Date.now() };

    if (item.type === 'chat') {
      item.text = clean(body.text, LIMIT.chat);
      if (!item.text) return sendJSON(res, 400, { error: '내용을 써 주세요' });
      const bad = badWord(item.text);
      if (bad) {
        blocked.unshift({ at: Date.now(), qid, grade, text: item.text, word: bad });
        blocked = blocked.slice(0, 300); saveBlocked();
        console.log(`[필터] ${new Date().toLocaleString('ko-KR')} ${qid}번 질문 막음: ${item.text}`);
        return sendJSON(res, 400, { error: '고운 말로 다시 써 줄래요? 😊', code: 'BAD_WORD' });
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
