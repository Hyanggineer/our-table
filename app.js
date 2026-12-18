(() => {
  'use strict';

  // ── 설정 ────────────────────────────────────────────────
  const CFG = window.APP_CONFIG || {};
  const DEMO = !CFG.SCRIPT_URL;
  const TITLE = CFG.APP_TITLE || '우리집 식탁';
  const WHO = CFG.REVIEWER_NAME || '공주님';
  const WHO_EMOJI = CFG.REVIEWER_EMOJI || '👸';
  const CHEF = CFG.CHEF_NAME || 'Chef_Hyang';
  const CHEF_EMOJI = CFG.CHEF_EMOJI || '👨‍🍳';
  // 이름 뒤 조사 자동 선택: 받침 있으면 '이', 없으면 '가' (영어 이름도 끝 글자로 판단)
  function iga(word) {
    const w = String(word).trim(); const c = w.charCodeAt(w.length - 1);
    if (c >= 0xAC00 && c <= 0xD7A3) return w + ((c - 0xAC00) % 28 ? '이' : '가');
    return w + (/[aeiouy]$/i.test(w) ? '가' : '이');
  }
  const reviewerTag = () => `<span class="who">${WHO_EMOJI} ${esc(WHO)}</span>`;

  const REACTIONS = [
    { id: 'again',   emoji: '😋', label: '또 먹고 싶어' },
    { id: 'more',    emoji: '🍚', label: '양이 부족해' },
    { id: 'toomuch', emoji: '🥣', label: '양이 많아' },
    { id: 'salty',   emoji: '🧂', label: '짜요' },
    { id: 'bland',   emoji: '💧', label: '싱거워요' },
    { id: 'spicy',   emoji: '🌶️', label: '매워요' },
    { id: 'greasy',  emoji: '🧈', label: '느끼해요' },
    { id: 'best',    emoji: '💖', label: '감동이야' },
  ];
  const REACTION_MAP = Object.fromEntries(REACTIONS.map((r) => [r.id, r]));
  const SCORE_WORDS = {
    1: '다신 안 먹을래…', 2: '별로야', 3: '아쉬워', 4: '조금 아쉬워', 5: '그럭저럭',
    6: '괜찮아', 7: '맛있어', 8: '정말 맛있어!', 9: '최고야!', 10: '인생 요리 👑',
  };
  const PLACEHOLDER_EMOJI = ['🍳', '🍲', '🍛', '🥘', '🍜', '🍱'];
  const DISH_HINTS = ['예: 흰쌀밥', '예: 제육볶음', '예: 된장국', '예: 계란말이', '예: 김치'];

  // ── 상태 ────────────────────────────────────────────────
  const S = {
    store: null, user: null, role: 'husband', loginRole: null,
    meals: [], loaded: false, error: null,
    draft: null, lastView: null, feedScroll: 0, navDepth: 0,
  };

  // ── 유틸 ────────────────────────────────────────────────
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };
  const uid = () => (crypto.randomUUID ? crypto.randomUUID()
    : 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2));

  function fmtDate(s) {
    const [y, m, d] = s.split('-').map(Number);
    const wd = '일월화수목금토'[new Date(y, m - 1, d).getDay()];
    return `${m}월 ${d}일 (${wd})`;
  }
  function relLabel(s) {
    if (s === ymd(new Date())) return '오늘';
    if (s === daysAgo(1)) return '어제';
    return '';
  }
  const scoreTone = (n) => (n >= 9 ? 'top' : n >= 7 ? 'good' : n >= 4 ? 'mid' : 'low');
  const fmtAvg = (x) => String(Math.round(x * 10) / 10);
  const sortedDishes = (m) => [...(m.dishes || [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const isPending = (m) => (m.dishes || []).some((d) => d.score == null);
  function mealAvg(m) {
    const sc = (m.dishes || []).filter((d) => d.score != null);
    return sc.length ? sc.reduce((a, d) => a + d.score, 0) / sc.length : null;
  }
  function hashPick(id, arr) {
    let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) | 0;
    return arr[Math.abs(h) % arr.length];
  }

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }
  function fail(err, fallback = '문제가 생겼어요. 잠시 후 다시 시도해 주세요.') {
    console.error(err);
    toast(navigator.onLine === false ? '인터넷 연결을 확인해 주세요.' : fallback);
  }

  async function compressImage(file, max, quality) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => {
        const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url;
      });
      const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      return await new Promise((res) => c.toBlob(res, 'image/jpeg', quality));
    } finally { URL.revokeObjectURL(url); }
  }
  const blobToDataURL = (blob) => new Promise((res, rej) => {
    const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob);
  });

  // ── 저장소: 데모(이 기기) ─────────────────────────────────
  const DemoStore = {
    key: 'cj-demo-v1', photoMax: 900, photoQ: 0.72,
    read() { try { return JSON.parse(localStorage.getItem(this.key)); } catch { return null; } },
    write(meals) {
      try { localStorage.setItem(this.key, JSON.stringify(meals)); }
      catch (e) { throw new Error('미리보기 저장 공간이 가득 찼어요.'); }
    },
    async list() {
      let m = this.read();
      if (!m) { m = demoSeed(); this.write(m); }
      return m;
    },
    async addMeal({ date, blob, dishes }) {
      const meals = await this.list();
      meals.push({
        id: uid(), eaten_on: date, created_at: new Date().toISOString(),
        photo_url: blob ? await blobToDataURL(blob) : null,
        dishes: dishes.map((name, i) => ({ id: uid(), name, position: i, score: null, reactions: [], comment: '', reviewed_at: null })),
      });
      meals.sort((a, b) => (b.eaten_on.localeCompare(a.eaten_on)) || b.created_at.localeCompare(a.created_at));
      this.write(meals);
    },
    async deleteMeal(meal) { this.write((await this.list()).filter((m) => m.id !== meal.id)); },
    async saveReviews(updates) {
      const meals = await this.list();
      const byId = new Map(updates.map((u) => [u.id, u]));
      for (const m of meals) for (const d of m.dishes) {
        const u = byId.get(d.id);
        if (u) Object.assign(d, { score: u.score, reactions: u.reactions, comment: u.comment, reviewed_at: new Date().toISOString() });
      }
      this.write(meals);
    },
  };

  function demoSeed() {
    const dish = (name, i, score = null, reactions = [], comment = '') =>
      ({ id: uid(), name, position: i, score, reactions, comment, reviewed_at: score ? new Date().toISOString() : null });
    const meal = (n, dishes) => ({ id: uid(), eaten_on: daysAgo(n), created_at: new Date(Date.now() - n * 864e5).toISOString(), photo_url: null, dishes });
    return [
      meal(0, [dish('흰쌀밥', 0), dish('김치찌개', 1), dish('계란말이', 2)]),
      meal(2, [dish('흰쌀밥', 0, 7), dish('제육볶음', 1, 9, ['again', 'more'], '고기 더 많이 넣어줘! 진짜 맛있었어'), dish('콩나물국', 2, 6, ['bland'])]),
      meal(5, [dish('토마토 파스타', 0, 10, ['again', 'best'], '레스토랑보다 맛있어 👑'), dish('리코타 샐러드', 1, 8)]),
      meal(9, [dish('흰쌀밥', 0, 7), dish('된장찌개', 1, 8, ['again']), dish('고등어구이', 2, 5, ['salty'], '조금 짰어. 그래도 고마워!')]),
    ];
  }

  // ── 저장소: 구글 시트 + 드라이브 (Apps Script) ──────────────
  function GoogleStore(url, pass) {
    async function call(action, payload = {}) {
      const res = await fetch(url, {
        method: 'POST',
        // text/plain 으로 보내야 브라우저가 사전 확인 요청 없이 바로 보내요
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ pass, action, ...payload }),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (data.error) { const e = new Error(data.error); e.code = data.code; throw e; }
      return data;
    }
    return {
      photoMax: 1280, photoQ: 0.8,
      async list() { return (await call('list')).meals; },
      async addMeal({ date, blob, dishes }) {
        const photo = blob ? (await blobToDataURL(blob)).split(',')[1] : null;
        await call('addMeal', { date, photo, dishes });
      },
      async deleteMeal(meal) { await call('deleteMeal', { id: meal.id }); },
      async saveReviews(updates) { await call('saveReviews', { updates }); },
    };
  }

  // ── 부팅 & 데이터 ────────────────────────────────────────
  const AUTH_KEY = 'cj-auth';
  const CACHE_KEY = 'cj-cache';

  async function boot() {
    window.addEventListener('hashchange', () => { S.navDepth++; render(); });
    document.addEventListener('visibilitychange', () => {
      const r = route().name;
      if (document.visibilityState === 'visible' && S.store && (r === 'feed' || r === 'rank')) refresh();
    });

    if (DEMO) {
      S.store = DemoStore;
      S.role = localStorage.getItem('cj-role') || 'husband';
      await refresh();
      return;
    }
    let auth = null;
    try { auth = JSON.parse(localStorage.getItem(AUTH_KEY)); } catch { /* 없음 */ }
    if (!auth) { render(); return; }
    signIn(auth);
    // 지난번 목록을 먼저 보여주고 뒤에서 새로 불러와요 (구글은 응답이 1~2초 걸려서)
    try {
      const cached = JSON.parse(localStorage.getItem(CACHE_KEY));
      if (Array.isArray(cached)) { S.meals = cached; S.loaded = true; render(); }
    } catch { /* 캐시 없음 */ }
    await refresh();
  }

  function signIn(auth) {
    S.user = auth;
    S.role = auth.role === 'wife' ? 'wife' : 'husband';
    S.store = GoogleStore(CFG.SCRIPT_URL, auth.pass);
  }

  function signOut() {
    localStorage.removeItem(AUTH_KEY);
    localStorage.removeItem(CACHE_KEY);
    Object.assign(S, { user: null, store: null, meals: [], loaded: false, error: null });
    location.replace('#/');
    render();
  }

  async function refresh() {
    try {
      S.meals = await S.store.list();
      S.error = null;
      if (!DEMO) localStorage.setItem(CACHE_KEY, JSON.stringify(S.meals));
    } catch (e) {
      console.error(e);
      if (e.code === 'auth') { signOut(); toast('암호가 바뀌었어요. 다시 들어와 주세요.'); return; }
      S.error = e;
    }
    S.loaded = true;
    render();
  }

  // ── 라우팅 & 렌더 ───────────────────────────────────────
  function route() {
    const [name, id] = location.hash.replace(/^#\/?/, '').split('/');
    return { name: name || 'feed', id };
  }
  function goBack() {
    if (S.navDepth > 0) history.back(); else location.replace('#/');
  }

  function render() {
    const app = $('#app');
    if (!DEMO && !S.user) { app.innerHTML = viewLogin(); S.lastView = 'login'; return; }
    if (!S.loaded) { app.innerHTML = `<div class="loading-screen"><span class="spin">🍳</span></div>`; return; }

    const r = route();
    if (S.lastView === 'feed' && r.name !== 'feed') S.feedScroll = window.scrollY;

    const views = { new: viewNew, meal: () => viewMeal(r.id), rank: viewRank };
    app.innerHTML = (views[r.name] || viewFeed)();
    if (r.name === 'new') initNew();

    if (r.name !== S.lastView) window.scrollTo(0, r.name === 'feed' ? S.feedScroll : 0);
    S.lastView = r.name;
  }

  // ── 화면: 공통 조각 ─────────────────────────────────────
  function photoHtml(m, cls) {
    return m.photo_url
      ? `<div class="${cls}"><img src="${esc(m.photo_url)}" onerror="if(this.dataset.alt){this.src=this.dataset.alt;this.removeAttribute('data-alt')}else{this.remove()}"${m.photo_alt ? ` data-alt="${esc(m.photo_alt)}" ` : ''} alt="" loading="lazy" decoding="async"></div>`
      : `<div class="${cls} ph"><span>${hashPick(m.id, PLACEHOLDER_EMOJI)}</span></div>`;
  }
  const scoreBadge = (n) => (n == null
    ? `<span class="score score-none" aria-label="아직 점수 없음">–</span>`
    : `<span class="score tone-${scoreTone(n)}" aria-label="${n}점">${n}</span>`);
  const roleLabel = () => (S.role === 'wife' ? `${WHO_EMOJI} ${esc(WHO)}` : `${CHEF_EMOJI} ${esc(CHEF)}`);
  const plusIcon = `<svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>`;

  function header() {
    const greet = S.role === 'wife' ? `${esc(WHO)}, 오늘도 맛있었어요?` : '오늘은 뭘 해줄까요?';
    const btn = DEMO
      ? `<button class="chip-btn" data-act="toggle-role" title="${esc(CHEF)}/${esc(WHO)} 화면 바꿔보기">${roleLabel()} <span class="swap">⇄</span></button>`
      : `<button class="chip-btn" data-act="logout" title="로그아웃">${roleLabel()}</button>`;
    return `<header class="topbar">
        <div><p class="greet">${greet}</p><h1 class="brand">${esc(TITLE)}</h1></div>${btn}
      </header>
      ${DEMO ? `<p class="demo-note">미리보기 모드 · 이 기기에만 저장돼요 · 오른쪽 위 버튼으로 ${esc(CHEF)}/${esc(WHO)} 화면을 바꿔 볼 수 있어요</p>` : ''}`;
  }

  function bottomNav(active) {
    return `<nav class="tabbar">
      <a href="#/" class="tab ${active === 'feed' ? 'on' : ''}"><span class="ti">🍽️</span><span>식탁</span></a>
      ${S.role === 'husband' ? `<a href="#/new" class="fab" aria-label="오늘 요리 기록하기">${plusIcon}</a>` : ''}
      <a href="#/rank" class="tab ${active === 'rank' ? 'on' : ''}"><span class="ti">🏆</span><span>랭킹</span></a>
    </nav>`;
  }

  const errorBox = () => (S.error
    ? `<div class="error-box">기록을 불러오지 못했어요. <button data-act="retry">다시 시도</button></div>` : '');

  // ── 화면: 식탁(피드) ────────────────────────────────────
  function viewFeed() {
    const meals = S.meals;
    const dishes = meals.flatMap((m) => m.dishes || []);
    const scored = dishes.filter((d) => d.score != null);
    const avg = scored.length ? fmtAvg(scored.reduce((a, d) => a + d.score, 0) / scored.length) : '–';
    const again = dishes.filter((d) => (d.reactions || []).includes('again')).length;
    const pending = meals.filter(isPending);

    let list = '';
    if (!meals.length) {
      list = S.role === 'husband'
        ? `<div class="empty"><div class="big">🍳</div><p><strong>아직 기록이 없어요</strong><br>아래 ＋ 버튼으로 첫 요리를 기록해 보세요.</p></div>`
        : `<div class="empty"><div class="big">💌</div><p><strong>아직 기록이 없어요</strong><br>${esc(iga(CHEF))} 첫 요리를 올리면 여기에 나타나요.</p></div>`;
    } else {
      const thisYear = String(new Date().getFullYear());
      let lastKey = '';
      for (const m of meals) {
        const key = m.eaten_on.slice(0, 7);
        if (key !== lastKey) {
          const [y, mo] = key.split('-');
          list += `<h2 class="month">${y === thisYear ? '' : y + '년 '}${Number(mo)}월</h2>`;
          lastKey = key;
        }
        list += mealCard(m);
      }
    }

    const oldestPending = pending[pending.length - 1];
    const banner = S.role === 'wife' && pending.length
      ? `<a class="pending-banner" href="#/meal/${esc(oldestPending.id)}">
          <span class="pb-emoji">💌</span>
          <span class="pb-text"><strong>평가를 기다리는 식사가 ${pending.length}개 있어요</strong><small>${esc(iga(CHEF))} 정성껏 만들었대요. 점수를 남겨 주세요!</small></span>
          <span class="pb-arrow">›</span></a>` : '';

    return `${header()}
      <main class="page">
        ${errorBox()}
        <section class="stats" aria-label="요약">
          <div class="stat"><div class="v">${meals.length}</div><div class="k">함께한 끼니</div></div>
          <div class="stat"><div class="v">${avg}</div><div class="k">평균 점수</div></div>
          <div class="stat"><div class="v">${again}</div><div class="k">😋 또 먹고 싶어</div></div>
        </section>
        ${banner}
        ${list}
      </main>
      ${bottomNav('feed')}`;
  }

  function mealCard(m) {
    const pending = isPending(m);
    const ds = sortedDishes(m);
    const avg = mealAvg(m);
    const quote = ds.find((d) => d.comment);
    const rel = relLabel(m.eaten_on);
    const tag = pending
      ? `<span class="tag tag-pending">${S.role === 'wife' ? '평가해 주세요 💌' : `${esc(WHO)} 평가 기다리는 중`}</span>`
      : `<span class="tag tag-avg">평균 <b>${fmtAvg(avg)}</b>점</span>`;
    return `<a class="meal-card ${pending ? 'is-pending' : ''}" href="#/meal/${esc(m.id)}">
      ${photoHtml(m, 'card-photo')}
      <div class="card-body">
        <div class="card-top"><span class="card-date">${fmtDate(m.eaten_on)}${rel ? ` <em>${rel}</em>` : ''}</span>${tag}</div>
        <ul class="dish-rows">${ds.map((d) => `<li>
          <span class="dish-name">${esc(d.name)}</span>
          <span class="dish-reacts">${(d.reactions || []).map((id) => REACTION_MAP[id]?.emoji || '').join('')}</span>
          ${scoreBadge(d.score)}</li>`).join('')}</ul>
        ${quote ? `<p class="card-quote">${reviewerTag()}${esc(quote.comment)}</p>` : ''}
      </div></a>`;
  }

  // ── 화면: 랭킹 ─────────────────────────────────────────
  function viewRank() {
    const map = new Map();
    for (const m of S.meals) for (const d of m.dishes || []) {
      const name = d.name.trim(); if (!name) continue;
      const s = map.get(name) || { name, n: 0, sum: 0, scored: 0, again: 0 };
      s.n++;
      if (d.score != null) { s.sum += d.score; s.scored++; }
      if ((d.reactions || []).includes('again')) s.again++;
      map.set(name, s);
    }
    const all = [...map.values()];
    const ranked = all.filter((s) => s.scored).map((s) => ({ ...s, avg: s.sum / s.scored }))
      .sort((a, b) => b.avg - a.avg || b.scored - a.scored);
    const wish = all.filter((s) => s.again).sort((a, b) => b.again - a.again);
    const medal = ['🥇', '🥈', '🥉'];

    return `<header class="topbar"><div><p class="greet">${esc(iga(WHO))} 매긴 점수로 줄 세웠어요</p><h1 class="brand">명예의 전당</h1></div></header>
      <main class="page">
        ${errorBox()}
        ${wish.length ? `<h2 class="section-title">😋 또 먹고 싶대요</h2>
          <div class="chips wish">${wish.map((s) => `<span class="chip on">${esc(s.name)}${s.again > 1 ? ` <b>×${s.again}</b>` : ''}</span>`).join('')}</div>` : ''}
        <h2 class="section-title">🏆 요리 랭킹</h2>
        ${ranked.length ? `<ol class="rank-list">${ranked.map((s, i) => `<li class="rank-item">
            <span class="medal ${i < 3 ? 'is-medal' : ''}">${i < 3 ? medal[i] : i + 1}</span>
            <span class="ri-main">
              <span class="ri-name">${esc(s.name)}</span>
              <span class="meter"><i class="tone-${scoreTone(s.avg)}" style="width:${s.avg * 10}%"></i></span>
              <span class="ri-sub">${s.scored}번 평가${s.again ? ` · 😋 ${s.again}` : ''}</span>
            </span>
            <span class="ri-score tt-${scoreTone(s.avg)}">${fmtAvg(s.avg)}</span></li>`).join('')}</ol>`
          : `<div class="empty"><div class="big">🏆</div><p>아직 점수가 매겨진 요리가 없어요.</p></div>`}
      </main>
      ${bottomNav('rank')}`;
  }

  // ── 화면: 새 요리 기록 ──────────────────────────────────
  function viewNew() {
    const seen = new Set(), sugg = [];
    for (const m of S.meals) for (const d of sortedDishes(m)) {
      const n = d.name.trim();
      if (n && !seen.has(n)) { seen.add(n); sugg.push(n); }
      if (sugg.length >= 12) break;
    }
    return `<div class="subbar"><button class="back" data-act="back" aria-label="뒤로">‹</button><h2>오늘의 요리 기록</h2><span></span></div>
      <main class="page form-page">
        <label class="photo-pick" id="photoPick">
          <input type="file" accept="image/*" id="photoInput" class="vh">
          <span class="photo-empty"><span class="big">📷</span><strong>사진 추가</strong><small>탭해서 찍거나 앨범에서 골라요</small></span>
          <img id="photoPreview" alt="선택한 사진" hidden>
          <span class="photo-change">사진 바꾸기</span>
        </label>
        <div class="field">
          <label for="dateInput" class="field-label">날짜</label>
          <input type="date" id="dateInput" max="${ymd(new Date())}">
        </div>
        <div class="field">
          <span class="field-label">오늘의 메뉴 <small>밥, 메인, 국… 여러 개 적어도 돼요</small></span>
          <div id="dishInputs"></div>
          <button type="button" class="add-dish" data-act="add-dish">＋ 요리 추가</button>
          ${sugg.length ? `<div class="sugg"><small>전에 했던 요리 · 탭하면 추가돼요</small>
            <div class="chips">${sugg.map((n) => `<button type="button" class="chip" data-act="sugg" data-name="${esc(n)}">${esc(n)}</button>`).join('')}</div></div>` : ''}
        </div>
      </main>
      <div class="savebar"><button class="btn-primary" data-act="save-meal">기록하기</button></div>`;
  }

  function initNew() {
    if (!S.draft) S.draft = { blob: null, previewUrl: null, date: ymd(new Date()), dishes: [''] };
    $('#dateInput').value = S.draft.date;
    drawDishInputs();
    showPreview();
  }

  function drawDishInputs(focusLast = false) {
    const box = $('#dishInputs'); if (!box) return;
    box.innerHTML = S.draft.dishes.map((v, i) => `<div class="dish-input">
        <input type="text" data-i="${i}" value="${esc(v)}" maxlength="40" enterkeyhint="next" placeholder="${DISH_HINTS[i % DISH_HINTS.length]}" aria-label="요리 ${i + 1}">
        ${S.draft.dishes.length > 1 ? `<button type="button" class="rm" data-act="rm-dish" data-i="${i}" aria-label="삭제">×</button>` : ''}
      </div>`).join('');
    if (focusLast) $$('input', box).pop().focus();
  }

  function showPreview() {
    const img = $('#photoPreview');
    if (!img || !S.draft.blob) return;
    if (!S.draft.previewUrl) S.draft.previewUrl = URL.createObjectURL(S.draft.blob);
    img.src = S.draft.previewUrl; img.hidden = false;
    $('#photoPick').classList.add('has');
  }

  async function handlePhoto(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    const pick = $('#photoPick'); pick.classList.add('busy');
    try {
      const blob = await compressImage(file, S.store.photoMax, S.store.photoQ);
      if (S.draft.previewUrl) URL.revokeObjectURL(S.draft.previewUrl);
      S.draft.blob = blob; S.draft.previewUrl = null;
      showPreview();
    } catch (e) { fail(e, '사진을 불러오지 못했어요. 다른 사진으로 해 볼까요?'); }
    finally { pick.classList.remove('busy'); input.value = ''; }
  }

  async function saveMeal(btn) {
    const names = S.draft.dishes.map((s) => s.trim()).filter(Boolean);
    if (!names.length) { toast('요리 이름을 하나 이상 적어 주세요'); $('#dishInputs input')?.focus(); return; }
    const date = $('#dateInput').value || ymd(new Date());
    btn.disabled = true; btn.textContent = '저장 중…';
    try {
      await S.store.addMeal({ date, blob: S.draft.blob, dishes: names });
      if (S.draft.previewUrl) URL.revokeObjectURL(S.draft.previewUrl);
      S.draft = null; S.feedScroll = 0;
      toast(`기록했어요! ${WHO}의 평가를 기다려 봐요 💌`);
      goBack();
      await refresh();
    } catch (e) {
      fail(e, e.message?.includes('미리보기') ? e.message : '저장하지 못했어요. 다시 시도해 주세요.');
      btn.disabled = false; btn.textContent = '다시 시도하기';
    }
  }

  // ── 화면: 식사 상세 / 시식평 ────────────────────────────
  function viewMeal(id) {
    const m = S.meals.find((x) => x.id === id);
    if (!m) {
      return `<div class="subbar"><button class="back" data-act="back" aria-label="뒤로">‹</button><h2></h2><span></span></div>
        <div class="empty"><div class="big">🍽️</div><p>기록을 찾을 수 없어요.</p></div>`;
    }
    const ds = sortedDishes(m);
    const wife = S.role === 'wife';
    const rel = relLabel(m.eaten_on);
    return `<div class="hero">${photoHtml(m, 'hero-photo')}<button class="back floating" data-act="back" aria-label="뒤로">‹</button></div>
      <main class="page detail-page">
        <p class="detail-date">${fmtDate(m.eaten_on)}${rel ? ` · ${rel}` : ''}</p>
        <h2 class="detail-title">${ds.map((d) => esc(d.name)).join(' · ')}</h2>
        ${wife ? `<p class="hint">요리마다 점수를 눌러 주세요. 아래 버튼은 여러 개 골라도 돼요.</p>` : ''}
        ${ds.map(wife ? reviewEditor : reviewView).join('')}
        ${wife ? '' : `<button class="btn-ghost danger" data-act="delete-meal" data-id="${esc(m.id)}">이 기록 삭제</button>`}
      </main>
      ${wife ? `<div class="savebar"><button class="btn-primary" data-act="save-review">${isPending(m) ? '평가 보내기 💌' : '평가 수정하기'}</button></div>` : ''}`;
  }

  function reviewEditor(d) {
    const has = d.score != null;
    const reacts = d.reactions || [];
    return `<section class="review-card" data-dish="${esc(d.id)}" data-score="${has ? d.score : ''}">
      <div class="rc-head">
        <h3>${esc(d.name)}</h3>
        <div class="rc-score"><span class="big-score ${has ? 'tt-' + scoreTone(d.score) : 'tt-none'}" data-role="num">${has ? d.score : '?'}</span><span class="of">/10</span></div>
      </div>
      <p class="score-word" data-role="word">${has ? SCORE_WORDS[d.score] : '몇 점인가요?'}</p>
      <div class="score-grid" role="radiogroup" aria-label="${esc(d.name)} 점수">
        ${Array.from({ length: 10 }, (_, i) => i + 1).map((n) => `<button type="button" class="sbtn ${d.score === n ? 'on' : ''}" data-tone="${scoreTone(n)}" data-act="score" data-n="${n}" role="radio" aria-checked="${d.score === n}">${n}</button>`).join('')}
      </div>
      <div class="chips react-chips">
        ${REACTIONS.map((r) => { const on = reacts.includes(r.id); return `<button type="button" class="chip ${on ? 'on' : ''}" data-act="react" data-r="${r.id}" aria-pressed="${on}">${r.emoji} ${r.label}</button>`; }).join('')}
      </div>
      <input class="comment" type="text" maxlength="200" placeholder="한마디 남기기 (안 써도 돼요)" value="${esc(d.comment || '')}" aria-label="${esc(d.name)} 한마디">
    </section>`;
  }

  function reviewView(d) {
    if (d.score == null) {
      return `<section class="review-card readonly"><div class="rc-head"><h3>${esc(d.name)}</h3></div>
        <p class="waiting">${esc(iga(WHO))} 아직 평가 전이에요 ⏳</p></section>`;
    }
    const tone = scoreTone(d.score);
    const reacts = (d.reactions || []).map((id) => REACTION_MAP[id]).filter(Boolean);
    return `<section class="review-card readonly">
      <div class="rc-head"><h3>${esc(d.name)}</h3>
        <div class="rc-score"><span class="big-score tt-${tone}">${d.score}</span><span class="of">/10</span></div></div>
      <span class="meter"><i class="tone-${tone}" style="width:${d.score * 10}%"></i></span>
      <p class="score-word">${reviewerTag()}${SCORE_WORDS[d.score]}</p>
      ${reacts.length ? `<div class="chips">${reacts.map((r) => `<span class="chip on static">${r.emoji} ${r.label}</span>`).join('')}</div>` : ''}
      ${d.comment ? `<blockquote class="quote">${esc(d.comment)}</blockquote>` : ''}
    </section>`;
  }

  async function saveReview(btn) {
    const cards = $$('.review-card[data-dish]');
    const missing = cards.filter((c) => !c.dataset.score);
    if (missing.length) {
      missing.forEach((c) => { c.classList.remove('need'); void c.offsetWidth; c.classList.add('need'); });
      missing[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
      toast('아직 점수를 안 준 요리가 있어요');
      return;
    }
    const updates = cards.map((c) => ({
      id: c.dataset.dish,
      score: Number(c.dataset.score),
      reactions: $$('.chip.on', c).map((b) => b.dataset.r),
      comment: $('.comment', c).value.trim(),
    }));
    btn.disabled = true; btn.textContent = '보내는 중…';
    try {
      await S.store.saveReviews(updates);
      toast('평가를 보냈어요! 💕');
      goBack();
      await refresh();
    } catch (e) {
      fail(e, '평가를 저장하지 못했어요. 다시 시도해 주세요.');
      btn.disabled = false; btn.textContent = '다시 시도하기';
    }
  }

  // ── 화면: 로그인 ───────────────────────────────────────
  function viewLogin() {
    return `<main class="login">
      <div class="login-logo">🍲</div>
      <h1 class="brand center">${esc(TITLE)}</h1>
      <p class="greet center">우리 둘만의 요리 일지</p>
      <form id="loginForm" class="login-form">
        <p class="field-label center">누구세요?</p>
        <div class="who-pick" role="radiogroup">
          <button type="button" class="who-btn" data-act="pick-role" data-role="husband" role="radio" aria-checked="false">
            <span class="who-emoji">${CHEF_EMOJI}</span><strong>${esc(CHEF)}</strong><small>요리 기록</small></button>
          <button type="button" class="who-btn" data-act="pick-role" data-role="wife" role="radio" aria-checked="false">
            <span class="who-emoji">${WHO_EMOJI}</span><strong>${esc(WHO)}</strong><small>시식평</small></button>
        </div>
        <input id="pw" type="password" autocomplete="current-password" placeholder="우리 집 암호" aria-label="우리 집 암호" required>
        <p id="loginErr" class="login-err" role="alert"></p>
        <button class="btn-primary" type="submit">들어가기</button>
      </form>
    </main>`;
  }

  async function login() {
    const err = $('#loginErr');
    if (!S.loginRole) { err.textContent = '누구인지 먼저 골라 주세요.'; return; }
    const pass = $('#pw').value.trim();
    if (!pass) { err.textContent = '우리 집 암호를 넣어 주세요.'; return; }
    const btn = $('#loginForm button[type=submit]'); btn.disabled = true; btn.textContent = '확인 중…';
    err.textContent = '';
    const auth = { role: S.loginRole, pass };
    try {
      const meals = await GoogleStore(CFG.SCRIPT_URL, pass).list();
      localStorage.setItem(AUTH_KEY, JSON.stringify(auth));
      signIn(auth);
      S.meals = meals; S.loaded = true; S.error = null;
      localStorage.setItem(CACHE_KEY, JSON.stringify(meals));
      render();
      toast(auth.role === 'wife' ? `어서 와요, ${WHO} ${WHO_EMOJI}` : `어서 와요, ${CHEF} ${CHEF_EMOJI}`);
    } catch (e) {
      console.error(e);
      err.textContent = e.code === 'auth' ? '암호가 맞지 않아요.'
        : navigator.onLine === false ? '인터넷 연결을 확인해 주세요.'
        : '연결하지 못했어요. 설정(SCRIPT_URL)을 확인해 주세요.';
      btn.disabled = false; btn.textContent = '들어가기';
    }
  }

  // ── 이벤트 ────────────────────────────────────────────
  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;

    switch (act) {
      case 'back': goBack(); break;
      case 'retry': S.loaded = true; await refresh(); break;
      case 'toggle-role':
        S.role = S.role === 'wife' ? 'husband' : 'wife';
        localStorage.setItem('cj-role', S.role);
        if (route().name === 'new' && S.role === 'wife') location.replace('#/');
        render();
        toast(S.role === 'wife' ? `${WHO} 화면이에요 ${WHO_EMOJI}` : `${CHEF} 화면이에요 ${CHEF_EMOJI}`);
        break;
      case 'logout':
        if (confirm('로그아웃할까요?')) signOut();
        break;
      case 'pick-role':
        S.loginRole = el.dataset.role;
        $$('.who-btn').forEach((b) => {
          const on = b === el; b.classList.toggle('on', on); b.setAttribute('aria-checked', on);
        });
        $('#loginErr').textContent = '';
        $('#pw').focus();
        break;

      case 'add-dish':
        S.draft.dishes.push(''); drawDishInputs(true); break;
      case 'rm-dish':
        S.draft.dishes.splice(Number(el.dataset.i), 1); drawDishInputs(); break;
      case 'sugg': {
        const name = el.dataset.name;
        const emptyIdx = S.draft.dishes.findIndex((s) => !s.trim());
        if (emptyIdx >= 0) S.draft.dishes[emptyIdx] = name; else S.draft.dishes.push(name);
        drawDishInputs(); break;
      }
      case 'save-meal': await saveMeal(el); break;

      case 'score': {
        const card = el.closest('.review-card');
        const n = Number(el.dataset.n);
        card.dataset.score = n;
        $$('.sbtn', card).forEach((b) => {
          const on = Number(b.dataset.n) === n;
          b.classList.toggle('on', on); b.setAttribute('aria-checked', on);
        });
        const num = $('[data-role=num]', card);
        num.textContent = n; num.className = `big-score tt-${scoreTone(n)} pop`;
        $('[data-role=word]', card).textContent = SCORE_WORDS[n];
        card.classList.remove('need');
        if (navigator.vibrate) navigator.vibrate(8);
        break;
      }
      case 'react': {
        const on = el.classList.toggle('on');
        el.setAttribute('aria-pressed', on);
        break;
      }
      case 'save-review': await saveReview(el); break;

      case 'delete-meal': {
        const m = S.meals.find((x) => x.id === el.dataset.id);
        if (!m || !confirm('이 기록을 삭제할까요?\n삭제하면 되돌릴 수 없어요.')) break;
        try { await S.store.deleteMeal(m); toast('삭제했어요'); goBack(); await refresh(); }
        catch (err) { fail(err, '삭제하지 못했어요. 다시 시도해 주세요.'); }
        break;
      }
    }
  });

  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.matches('#dishInputs input')) S.draft.dishes[Number(t.dataset.i)] = t.value;
    if (t.id === 'dateInput' && S.draft) S.draft.date = t.value;
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'photoInput') handlePhoto(e.target);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing && e.target.matches('#dishInputs input')) {
      e.preventDefault();
      const i = Number(e.target.dataset.i);
      if (i === S.draft.dishes.length - 1) { S.draft.dishes.push(''); drawDishInputs(true); }
      else $(`#dishInputs input[data-i="${i + 1}"]`).focus();
    }
  });
  document.addEventListener('submit', (e) => {
    if (e.target.id === 'loginForm') { e.preventDefault(); login(); }
  });

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  boot().catch((e) => { console.error(e); S.error = e; S.loaded = true; render(); });
})();
