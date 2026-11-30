// =============================================================
//  나쁜 말 거르개 (욕설 필터)
//  - 숫자·기호·띄어쓰기 끼워 넣기   예) 시1발, 시@발, 시 발, 시.발
//  - 자음만 쓰기                    예) ㅅㅂ, ㅂㅅ, ㅈㄹ
//  - 글자 쪼개 쓰기                 예) ㅅㅣㅂㅏㄹ, ㅅ1발
//  - 영어 자판으로 치기             예) tlqkf, qudtls
//  - 소리 늘이기 / 끼워 넣기         예) 시이이발, 시ㅋ발
//  을 모두 잡아요. 막을 말 / 허용할 말은 data/badwords.json 에서 고쳐요.
// =============================================================
const fs = require('fs');
const path = require('path');

const WORDS_FILE = path.join(__dirname, 'data', 'badwords.json');

// ---------- 한글 자모 표 ----------
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
const JONG = ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';
const VOWEL_MIX = { 'ㅗㅏ': 'ㅘ', 'ㅗㅐ': 'ㅙ', 'ㅗㅣ': 'ㅚ', 'ㅜㅓ': 'ㅝ', 'ㅜㅔ': 'ㅞ', 'ㅜㅣ': 'ㅟ', 'ㅡㅣ': 'ㅢ' };
const FINAL_MIX = { 'ㄱㅅ': 'ㄳ', 'ㄴㅈ': 'ㄵ', 'ㄴㅎ': 'ㄶ', 'ㄹㄱ': 'ㄺ', 'ㄹㅁ': 'ㄻ', 'ㄹㅂ': 'ㄼ', 'ㄹㅅ': 'ㄽ', 'ㄹㅌ': 'ㄾ', 'ㄹㅍ': 'ㄿ', 'ㄹㅎ': 'ㅀ', 'ㅂㅅ': 'ㅄ' };
const QWERTY = {
  q: 'ㅂ', w: 'ㅈ', e: 'ㄷ', r: 'ㄱ', t: 'ㅅ', y: 'ㅛ', u: 'ㅕ', i: 'ㅑ', o: 'ㅐ', p: 'ㅔ',
  a: 'ㅁ', s: 'ㄴ', d: 'ㅇ', f: 'ㄹ', g: 'ㅎ', h: 'ㅗ', j: 'ㅓ', k: 'ㅏ', l: 'ㅣ',
  z: 'ㅋ', x: 'ㅌ', c: 'ㅊ', v: 'ㅍ', b: 'ㅠ', n: 'ㅜ', m: 'ㅡ',
  Q: 'ㅃ', W: 'ㅉ', E: 'ㄸ', R: 'ㄲ', T: 'ㅆ', O: 'ㅒ', P: 'ㅖ',
};

const isSyl = c => c >= '가' && c <= '힣';
const isJamo = c => c >= 'ㄱ' && c <= 'ㅣ';
const isVowel = c => !!c && JUNG.includes(c);
const isCons = c => isJamo(c) && !isVowel(c);
const isLatin = c => /[a-z]/i.test(c);
const isSpace = c => /\s/.test(c);
const parts = c => { const n = c.charCodeAt(0) - 0xAC00; return { cho: Math.floor(n / 588), jung: Math.floor(n / 28) % 21, jong: n % 28 }; };
const make = (cho, jung, jong = ' ') => String.fromCharCode(0xAC00 + CHO.indexOf(cho) * 588 + JUNG.indexOf(jung) * 28 + JONG.indexOf(jong));

// ---------- 낱자 → 글자 조합 (ㅅㅣㅂㅏㄹ → 시발) ----------
// list: [{ch, tok}]  →  같은 형식으로 돌려줌
function compose(list) {
  const out = [];
  let i = 0;
  const ch = k => (list[k] ? list[k].ch : '');
  while (i < list.length) {
    const c = ch(i);
    if (CHO.includes(c) && isVowel(ch(i + 1))) {
      const tok = list[i].tok;
      let jung = ch(i + 1);
      i += 2;
      if (VOWEL_MIX[jung + ch(i)]) { jung = VOWEL_MIX[jung + ch(i)]; i++; }
      let jong = ' ';
      if (isCons(ch(i)) && JONG.includes(ch(i)) && !isVowel(ch(i + 1))) {
        jong = ch(i); i++;
        const mix = FINAL_MIX[jong + ch(i)];
        if (mix && isCons(ch(i)) && !isVowel(ch(i + 1))) { jong = mix; i++; }
      }
      out.push({ ch: make(c, jung, jong), tok });
    } else {
      out.push(list[i]);
      i++;
    }
  }
  return out;
}

// 시이이발 → 시발 (같은 모음을 'ㅇ'으로 늘인 소리 없애기)
function squeeze(list) {
  const out = [];
  for (const it of list) {
    const prev = out[out.length - 1];
    if (prev && isSyl(it.ch) && isSyl(prev.ch)) {
      const a = parts(prev.ch), b = parts(it.ch);
      if (b.cho === 11 && b.jong === 0 && a.jong === 0 && a.jung === b.jung) continue; // 11 = ㅇ
    }
    out.push(it);
  }
  return out;
}

// 글자를 [{ch, tok}] 로 바꾸기 (tok = 띄어쓰기로 나눈 몇 번째 낱말인지)
function toList(text, keep, map) {
  const out = [];
  let tok = 0, prevSpace = true;
  for (const raw of text) {
    if (isSpace(raw)) { if (!prevSpace) tok++; prevSpace = true; continue; }
    prevSpace = false;
    const c = map ? map(raw) : raw;
    if (c && keep(c)) out.push({ ch: c, tok });
  }
  return out;
}

// 여러 방식으로 글을 다듬어 본 '보기'들
function makeViews(input) {
  let s = String(input || '').normalize('NFC')
    .replace(/[！-～]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)); // 전각 → 반각
  const lower = s.toLowerCase();

  const views = [];
  // A: 숫자·기호·이모지 빼기 (한글·자음모음·영어만 남김)
  views.push({ name: 'A', list: squeeze(toList(lower, c => isSyl(c) || isJamo(c) || isLatin(c))) });
  // B: 완성된 한글만 남기기 (시ㅋ발 → 시발)
  views.push({ name: 'B', list: squeeze(toList(lower, isSyl)) });
  // C: 1 | ! l i 를 'ㅣ'로 보고 낱자 조합 (ㅅ1발, ㅅ|ㅂㅏㄹ → 시발)
  views.push({ name: 'C', list: squeeze(compose(toList(lower, c => isSyl(c) || isJamo(c), c => (/[1|!li]/.test(c) ? 'ㅣ' : c)))) });
  // D: 영어 자판으로 친 한글 (tlqkf → 시발)
  if ((s.match(/[a-z]/gi) || []).length >= 2) {
    views.push({ name: 'D', list: squeeze(compose(toList(s, c => isSyl(c) || isJamo(c), c => QWERTY[c] || c))) });
  }
  return views;
}

// ---------- 기본으로 막는 말 (변형까지 포함) ----------
const CORE = [
  /[시씨쒸씌쉬슈쓔싀싯][발빨벌뻘봘팔펄밸벨뺄]/,
  /[시씨][바빠]/,
  /[씹쎕][새세쌔색할창년놈팔]/,
  /[병븅빙뱅벵][신싄쉰딱]/,
  /[개게캐][새세쌔섀쉐][끼키퀴기]/,
  /[개게캐][쉑쌕쎽]/,
  /[개게캐][색섹][기끼히키]/,
  /[새쌔섀쉐][끼퀴]/,
  /[색쌕섹쉑][끼히기]/,
  /[지즤쥐][랄럴롤]/,
  /[존졷좆좃][나니내]/,
  /졸[라나]/,
  /[좆좃]/,
  /미[친쳤칀췬첬]/,
  /닥[쳐처치]/,
  /[엠앰][창챵]/,
  /[ㄴ느늬][금검]마/,
  /니[애에][미비]/,
  /fu?c?k|f+u+k|sh[i]?t|bitch|sibal|ssibal|shibal|byungsin|motherf/,
];
// 자음만 쓴 욕 (A 보기에서만 검사)
const JAMO_ONLY = /ㅅㅂ|ㅆㅂ|ㅂㅅ|ㅄ|ㅈㄹ|ㅈㄴ|ㅁㅊ|ㅅㄲ|ㄲㅈ|ㄷㅊ|ㅗ/;
// 숫자를 섞은 욕 (원래 글에서 검사)
const RAW = [/씨\s*8|(^|[^a-z0-9])c\s*8(?![0-9])/i, /18\s*(놈|년|새|롬|넘|아)/, /凸/];

const norm = w => makeViews(w)[0].list.map(x => x.ch).join('');

// ---------- 단어 목록 읽기 (파일이 바뀌면 자동으로 다시 읽음) ----------
let cache = { mtime: 0, block: [], allow: [] };
function wordLists() {
  try {
    const m = fs.statSync(WORDS_FILE).mtimeMs;
    if (m !== cache.mtime) {
      const d = JSON.parse(fs.readFileSync(WORDS_FILE, 'utf8'));
      cache = {
        mtime: m,
        block: (d.block || []).map(norm).filter(Boolean),
        allow: (d.allow || []).map(norm).filter(Boolean).sort((a, b) => b.length - a.length),
      };
    }
  } catch (e) {
    console.error('badwords.json 을 읽지 못했어요:', e.message);
  }
  return cache;
}

// 관리자 화면에서 추가한 단어까지 합치기
let extraCache = { key: '', block: [], allow: [] };
function allLists(extra) {
  const base = wordLists();
  const key = JSON.stringify(extra || {});
  if (key !== extraCache.key) {
    extraCache = {
      key,
      block: ((extra && extra.block) || []).map(norm).filter(Boolean),
      allow: ((extra && extra.allow) || []).map(norm).filter(Boolean),
    };
  }
  return {
    block: base.block.concat(extraCache.block),
    allow: base.allow.concat(extraCache.allow).sort((a, b) => b.length - a.length),
  };
}

// 찾은 부분이 진짜 욕인지: 한 낱말 안에 있거나, 낱말의 첫 글자에서 시작해야 함
// (예: "다시 발표" 는 '시발'이 낱말 중간에서 시작하므로 통과)
function validHit(list, start, len) {
  const first = list[start], last = list[start + len - 1];
  if (first.tok === last.tok) return true;
  return start === 0 || list[start - 1].tok !== first.tok;
}

function findIn(list, str, re) {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  let m;
  while ((m = g.exec(str))) {
    if (!m[0].length) { g.lastIndex++; continue; }
    if (validHit(list, m.index, m[0].length)) return m[0];
  }
  return null;
}

/**
 * 나쁜 말이 있는지 검사
 * @param extra { block: [], allow: [] }  관리자 화면에서 추가한 단어
 * @returns {string|null} 찾은 말 (없으면 null)
 */
function check(text, extra) {
  if (!text) return null;
  const { block, allow } = allLists(extra);

  for (const re of RAW) if (re.test(text)) return text.match(re)[0];

  for (const v of makeViews(text)) {
    // 허용 단어는 □ 로 가려서 검사에서 빼기
    let str = v.list.map(x => x.ch).join('');
    for (const a of allow) str = str.split(a).join('□'.repeat(a.length));

    for (const re of CORE) { const hit = findIn(v.list, str, re); if (hit) return hit; }
    if (v.name === 'A') { const hit = findIn(v.list, str, JAMO_ONLY); if (hit) return hit; }
    for (const w of block) {
      let from = 0, idx;
      while ((idx = str.indexOf(w, from)) !== -1) {
        if (validHit(v.list, idx, w.length)) return w;
        from = idx + 1;
      }
    }
  }
  return null;
}

module.exports = { check };
