// 각자 기기로 함께 하기.
// 방을 만든 기기(방장)가 놀이 상태를 갖고, 다른 기기는 하고 싶은 일을 보내고 화면을 받아 그린다.
const PREFIX = "han-geulja-ssik-";
const ROOM_KEY = "one-letter-swap-room"; // 탭마다 따로 기억해서 새로고침해도 이어진다
const HOME_URL = location.protocol.startsWith("http") ? location.origin + location.pathname : "https://yys10413400.github.io/one-letter-swap/";
const MAX_PEOPLE = 30;
const HOST = "host";

const $net = document.getElementById("net");
const banner = t => { $net.textContent = t; $net.hidden = !t; };
const newCode = () => String(10000 + crypto.getRandomValues(new Uint32Array(1))[0] % 90000);
const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, "0")).join("");
const cleanName = n => String(n ?? "").replace(/\s+/g, " ").trim().slice(0, 8);
const cleanFace = f => Number.isInteger(f) && f >= 0 && f < FACES.length ? f : 0;
const formNote = t => { const n = document.getElementById("roomNote"); if (n) n.textContent = t; };

function remember() {
  const d = R && (R.host ? { host: true, code: R.code, phase: R.phase, game: R.game, members: R.members.map(({ id, name, face }) => ({ id, name, face })) }
    : { code: R.code, id: R.id, name: R.name, face: R.face, joined: R.joined });
  try { d ? sessionStorage.setItem(ROOM_KEY, JSON.stringify(d)) : sessionStorage.removeItem(ROOM_KEY); } catch {}
}

/* ---------- 방장 ---------- */
function openRoom(saved) {
  R = { host: true, code: newCode(), phase: "lobby", game: null, members: [], view: null, opened: !!saved.code, guests: new Set(), ...saved };
  R.members.forEach(m => { m.conn = null; m.on = m.id === HOST; });
  push();
  openPeer();
  R.timer = setInterval(watch, 2000);
  stayAwake();
}

function openPeer() {
  const room = R, p = R.peer = new Peer(PREFIX + R.code);
  const mine = () => R === room && room.peer === p;
  p.on("open", () => { if (!mine()) return; R.opened = true; banner(""); remember(); });
  p.on("connection", c => { if (mine()) guest(c); });
  p.on("disconnected", () => {
    if (!mine()) return;
    setTimeout(() => { if (mine() && !p.destroyed && p.disconnected) p.reconnect(); }, 2000);
  });
  p.on("error", e => {
    if (!mine() || ["peer-unavailable", "webrtc"].includes(e.type)) return;
    const taken = e.type === "unavailable-id";
    if (taken && !R.opened) { R.code = newCode(); openPeer(); p.destroy(); render(); return; }
    banner("방을 여는 중이에요. 오래 걸리면 인터넷 연결을 확인해 주세요.");
    if (taken || p.destroyed) setTimeout(() => { if (mine()) { openPeer(); p.destroy(); } }, 3000);
  });
}

function guest(c) {
  const room = R;
  c.seen = Date.now(); room.guests.add(c);
  c.on("data", m => {
    if (R !== room || !m || typeof m !== "object") return;
    c.seen = Date.now();
    if (m.t === "ping") return c.send({ t: "pong" });
    if (m.t === "hello") return hello(c, m);
    const who = R.members.find(x => x.conn === c);
    if (!who) return;
    if (m.t === "bye") { leave(c, true); c.close(); } else onAct(who.id, m);
  });
  c.on("close", () => { if (R === room) leave(c); });
  c.on("error", () => { if (R === room) leave(c); });
}

function hello(c, m) {
  const id = String(m.id ?? "").slice(0, 40), name = cleanName(m.name) || "손님", pic = cleanFace(m.face);
  if (!id || id === HOST) return c.close();
  // 같은 기기이거나, 끊긴 사람과 이름이 같으면 그 자리로 돌아온다
  let who = R.members.find(x => x.id === id) || R.members.find(x => !x.on && x.id !== HOST && x.name === name);
  if (who) {
    const k = R.game ? R.game.ids.indexOf(who.id) : -1;
    if (k >= 0) { R.game.ids[k] = id; R.game.faces[k] = pic; }
    if (who.conn && who.conn !== c) { const old = who.conn; who.conn = null; old.close(); }
    who.id = id;
  } else {
    if (R.members.length >= MAX_PEOPLE) return c.send({ t: "end", why: "방이 꽉 찼어요." });
    let n = name;
    for (let k = 2; R.members.some(x => x.name === n); k++) n = name.slice(0, 6) + k;
    who = { id, name: n };
    R.members.push(who);
  }
  who.conn = c; who.on = true; who.face = pic;
  // 놀이 중에 들어온 사람은 맨 뒤에 앉는다
  const g = R.game;
  if (g && !g.ids.includes(id)) { g.ids.push(id); g.players.push(who.name); g.faces.push(pic); }
  push();
}

function leave(c, bye) {
  R.guests.delete(c);
  const who = R.members.find(x => x.conn === c);
  if (!who) return;
  who.conn = null; who.on = false;
  if (bye && R.phase === "lobby") R.members = R.members.filter(x => x !== who);
  if (R.game?.judge) tally();
  push();
}

const isOn = id => !!R.members.find(m => m.id === id)?.on;
const onList = () => R.game.ids.map(isOn);
const voters = () => R.game.ids.filter((id, i) => i !== R.game.turn && isOn(id));

// 사람들이 보낸 일 처리. 차례와 값은 여기서 다시 확인한다
function onAct(id, m) {
  const g = R.game;
  if (!g || g.won || R.phase !== "play") return;
  const turn = g.ids[g.turn] === id, host = id === HOST;
  const i = Number.isInteger(m.i) && m.i >= 0 && m.i < word(g).length ? m.i : -1;
  if (m.t === "vote") {
    if (!g.judge || !voters().includes(id)) return;
    g.votes[id] = m.yes === true;
    tally();
  } else if (m.t === "finish") { if (!host || !g.judge) return; tally(true); }
  else if (g.judge) return;
  else if (m.t === "edit" && turn && i >= 0) g.edit = i;
  else if (m.t === "cancel" && turn) g.edit = null;
  else if (m.t === "write" && turn && i >= 0) {
    if (writeError(g, i, m.val)) return;
    Object.assign(g, { edit: i, val: m.val, votes: {}, msg: "" });
    if (tried(g) === g.goal) commit(g, onList()); else g.judge = true;
  }
  else if (m.t === "hint" && (turn || host)) giveHint(g);
  else if (m.t === "pass" && (turn || host)) { stopEdit(g); g.msg = ""; nextTurn(g, onList()); }
  else if (m.t === "undo" && host && g.hist.length > 1) undoStep(g);
  else return;
  push();
}

// 절반보다 많이 모이거나 모두 투표하면 정해진다. 같은 수면 인정
function tally(now) {
  const g = R.game, v = voters(), n = v.length;
  const yes = v.filter(id => g.votes[id] === true).length, no = v.filter(id => g.votes[id] === false).length;
  if (!now && !(n && (yes * 2 > n || no * 2 > n || yes + no === n))) return;
  const t = tried(g);
  g.votes = {};
  if (yes >= no) { commit(g, onList()); g.msg = `‘${t}’ 인정!`; }
  else { reject(g); g.tries++; g.msg = `‘${t}’${josa(t, "은", "는")} 인정받지 못했어요. 다른 글자를 써 보세요.`; }
}

// 끊긴 사람 찾기, 차례인 사람이 10초 넘게 없으면 넘기기
function watch() {
  const now = Date.now();
  for (const c of [...R.guests]) if (now - c.seen > 15000) { leave(c); c.close(); }
  const g = R.game;
  if (!g || g.won || g.judge || R.phase !== "play") return;
  const on = onList();
  if (on[g.turn] || !on.includes(true)) { g.offAt = 0; return; }
  g.offAt = g.offAt || now;
  if (now - g.offAt < 10000) return;
  const name = g.players[g.turn];
  g.offAt = 0; stopEdit(g); nextTurn(g, on);
  g.msg = `${name} 연결이 끊겨서 차례를 넘겼어요.`;
  push();
}

// 사람마다 볼 화면 내용
function stateFor(id) {
  const g = R.game, s = { phase: R.phase, members: R.members.map(m => ({ name: m.name, face: m.face, on: m.on, me: m.id === id })), game: null };
  if (g) {
    const { ids, votes, offAt, ...rest } = g, v = voters();
    s.game = { ...rest, on: onList(), you: ids.indexOf(id), canVote: g.judge && v.includes(id) && votes[id] == null, nVote: v.filter(x => votes[x] != null).length, nAll: v.length };
  }
  return s;
}
function push() {
  for (const m of R.members) if (m.conn?.open) m.conn.send({ t: "state", s: stateFor(m.id) });
  remember();
  receive(stateFor(HOST));
}

/* ---------- 들어온 사람 ---------- */
function enterRoom({ code, name, face, id = newId(), joined = false }) {
  R = { host: false, code, name, face, id, joined, view: null, phase: "connect", members: [], tries: 0 };
  R.timer = setInterval(() => {
    if (!R.conn?.open) return;
    if (Date.now() - R.seen > 12000) dial(); else R.conn.send({ t: "ping" });
  }, 4000);
  render(); dial(); stayAwake();
}

function dial() {
  const room = R, before = R.peer;
  clearTimeout(R.retry);
  const p = R.peer = new Peer(), mine = () => R === room && room.peer === p;
  R.conn = null;
  try { before?.destroy(); } catch {}
  const again = () => {
    if (!mine()) return;
    clearTimeout(slow);
    R.peer = null; R.conn = null; R.tries++;
    try { p.destroy(); } catch {}
    if (!R.joined && R.tries >= 3) return quit("연결이 안 돼요. 인터넷을 확인하거나 다른 와이파이로 해 보세요.");
    if (R.joined) banner("연결이 끊겼어요. 다시 잇는 중이에요.");
    R.retry = setTimeout(() => { if (R === room) dial(); }, 2000);
  };
  const slow = setTimeout(again, 12000);
  p.on("open", () => {
    if (!mine() || R.conn) return;
    const c = p.connect(PREFIX + R.code, { serialization: "json", reliable: true });
    c.on("open", () => {
      if (!mine()) return;
      clearTimeout(slow); R.conn = c; R.seen = Date.now();
      c.send({ t: "hello", id: R.id, name: R.name, face: R.face });
    });
    c.on("data", m => {
      if (!mine() || !m) return;
      R.seen = Date.now();
      if (m.t === "state") {
        if (!R.joined) { R.joined = true; remember(); }
        R.tries = 0; banner(""); receive(m.s);
      }
      if (m.t === "end") quit(String(m.why || "방이 닫혔어요."));
    });
    c.on("close", again);
    c.on("error", again);
  });
  p.on("error", e => {
    if (!mine()) return;
    if (e.type === "peer-unavailable" && !R.joined) { clearTimeout(slow); return quit("그런 방이 없어요. 방 번호를 다시 확인해 주세요."); }
    if (R.conn?.open && e.type === "network") return;
    again();
  });
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !R) return;
  stayAwake();
  if (R.host) return;
  if (R.conn?.open && Date.now() - R.seen < 12000) R.conn.send({ t: "ping" }); else if (R.joined) dial();
});

// 방에서 나와 첫 화면으로
function quit(why = "") {
  const r = R;
  clearInterval(r.timer); clearTimeout(r.retry);
  R = null; remember(); banner("");
  setTimeout(() => { try { r.peer?.destroy(); } catch {} }, 400); // 마지막 말이 나갈 시간을 준다
  S.mode = "room";
  if (!r.host) joinCode = r.code;
  render(); formNote(why); scrollTo(0, 0);
}
function send(m) {
  if (R.host) { onAct(HOST, m); return true; }
  if (!R.conn?.open) { banner("연결이 끊겼어요. 다시 이어지면 한 번 더 눌러 주세요."); return false; }
  R.conn.send(m);
  return true;
}

/* ---------- 모두의 화면 ---------- */
const myTurn = () => R.view.you >= 0 && R.view.you === R.view.turn;

function receive(s) {
  const old = R.view, g = s.game, was = R.shown;
  R.shown = s.phase; R.list = s.members;
  if (!R.host) R.phase = s.phase;
  if (!g || s.phase === "lobby") {
    R.view = null;
    const box = was === "lobby" && document.getElementById("members");
    if (box) box.innerHTML = memberList(); else render();
    return;
  }
  const key = [g.no, g.hist.length, g.turn, g.tries].join();
  const same = !!old && old.key === key;
  R.view = { ...g, key, panel: !!old?.panel, showPath: same && !!old.showPath };
  if (g.won) {
    if (same && old.won) return;
    render(); scrollTo(0, 0);
    return;
  }
  if (myTurn() && !g.judge) {
    // 쓰는 중에는 화면을 새로 그리지 않아서 글자가 지워지지 않는다
    if (same && old.edit != null && !old.judge) {
      Object.assign(R.view, { edit: old.edit, val: old.val });
      const msg = document.getElementById("msg");
      if (msg) msg.textContent = g.msg;
      return;
    }
    Object.assign(R.view, { edit: null, val: "" });
    if (!same) try { navigator.vibrate?.(120); } catch {}
  }
  render();
}

const memberList = () => (R.list || []).map((m, i) => magnet(m.name, m.face, { off: !m.on, me: m.me, more: R.host && !m.me ? `<button data-do="kick" data-v="${i}" aria-label="${esc(m.name)} 내보내기">×</button>` : "" })).join("")
  || `<p class="empty">아직 아무도 없어요. 방 번호나 QR을 보여 주세요.</p>`;

function roomView() {
  if (R.view) return R.view.won ? winView() : roomPlay();
  if (R.host) {
    const q = qrcode(0, "M");
    q.addData(HOME_URL + "?c=" + R.code); q.make();
    return `<div class="board">
      <div class="lobby"><div><h1>방 번호</h1><p class="code">${R.code}</p><p>QR을 찍거나, 첫 화면의 ‘각자 기기로’에서 방 번호를 넣으세요.</p></div>
        <div class="qr">${q.createSvgTag({ cellSize: 4, margin: 0, scalable: true })}</div></div>
      <section class="section"><h2>들어온 사람</h2><div class="magnets" id="members" aria-live="polite">${memberList()}</div><p class="note" id="roomNote" role="status"></p></section>
      ${puzzleSection()}</div>
      <div class="tray"><button class="btn" data-do="close">방 닫기</button></div>`;
  }
  const inside = R.phase === "lobby";
  return `<div class="board wait">${title(inside ? "들어왔어요" : "들어가는 중")}
    <p>${inside ? "방장이 문제를 고르면 시작해요." : `방 번호 ${esc(R.code)}`}</p>
    ${inside ? `<div class="magnets" id="members">${memberList()}</div>
    <ol class="how">
      <li><span class="draw">학교가<b>자${pen("ring", "how")}</b></span>내 차례에 글자 하나를 골라요</li>
      <li><span class="draw">학교가<b style="color:var(--red)">다</b></span>말이 되는 새 글자를 써요</li>
      <li><span class="draw">${face(R.face)}<span class="yes">인정</span><span class="no">다시 쓰기</span></span>친구 차례에는 투표해요</li>
    </ol>` : ""}</div>
    <div class="tray"><button class="btn" data-do="close">나가기</button></div>`;
}

function roomPlay() {
  const g = R.view, w = [...word(g)], last = g.hist[g.hist.length - 1], who = esc(g.players[g.turn]);
  const mine = myTurn(), writing = mine && !g.judge && g.edit != null;
  const call = g.judge ? `‘${esc(tried(g))}’, 말이 되나요?`
    : writing ? `‘${esc(w[g.edit])}’ 대신 쓸 글자를 적어 주세요`
    : mine ? "내 차례! 바꿀 글자를 누르세요"
    : g.edit != null ? `${who}, 새 글자를 쓰는 중` : `${who} 차례예요`;
  const cells = w.map((c, i) => {
    if (g.judge && i === g.edit) return `<button class="cell new" disabled>${pen("ring", g.hist.length + tried(g))}<b>${esc(g.val)}</b></button>`;
    if (writing && i === g.edit) return `<input class="cell" id="ink" value="${esc(g.val)}" placeholder="${esc(c)}" aria-label="${i + 1}번째 새 글자" autocomplete="off" autocapitalize="off" spellcheck="false" ${g.panel ? 'inputmode="none"' : ""}>`;
    const ghost = !g.judge && i === g.edit;
    return `<button class="cell ${ghost ? "ghost" : g.edit == null && i === last.i ? "new" : ""}" data-do="edit" data-v="${i}" ${mine && !g.judge ? `aria-label="${i + 1}번째 글자 ${esc(c)} 바꾸기"` : "disabled"}>${hintMark(g, i)}<b>${esc(c)}</b></button>`;
  }).join("");
  const acts = g.canVote ? `<button class="btn big main" data-do="yes">인정</button><button class="btn big" data-do="no">다시 쓰기</button>`
    : writing ? `<button class="btn big main" data-do="done" id="done" ${isSyl(g.val) ? "" : "disabled"}>다 썼어요</button><button class="btn big" data-do="cancel">취소</button><button class="btn big" data-do="panel" aria-pressed="${!!g.panel}">${g.panel ? "조합판 닫기" : "글자 조합판"}</button>` : "";
  const msg = !g.judge ? g.msg
    : g.nAll ? `${g.nAll}명 중 ${g.nVote}명이 투표했어요.`
    : R.host ? "투표할 사람이 없어요. 아래 ‘투표 마치기’를 누르면 인정돼요." : "방장이 정할 때까지 기다려 주세요.";
  const can = !g.judge && !writing;
  return `<div class="board">
    <div class="top"><p class="route">${esc(g.hist[0].w)} → <b>${esc(g.goal)}</b></p>
      <div class="magnets turns">${g.players.map((p, i) => magnet(p, faceOf(g, i), { now: i === g.turn, off: !g.on[i], me: i === g.you })).join("")}</div></div>
    <p class="call ${mine && !g.judge ? "mine" : ""}" id="call" tabindex="-1">${caller(g)}<span>${call}</span></p>
    <div class="cells ${writing && g.panel ? "small" : ""}" style="--n:${w.length}">${cells}</div>
    <div class="acts">${acts}</div>
    ${writing && g.panel ? jamoView() : ""}
    <p class="msg" id="msg" role="status">${esc(msg || "")}</p>
    ${trail(g.hist, false, g.bad)}
  </div>
  <div class="tray">
    ${R.host && g.judge ? `<button class="btn" data-do="finish">투표 마치기</button>` : ""}
    ${R.host ? `<button class="btn" data-do="undo" ${can && g.hist.length > 1 ? "" : "disabled"}>되돌리기</button>` : ""}
    ${R.host || mine ? `<button class="btn" data-do="hint" ${can ? "" : "disabled"}>힌트</button>
    <button class="btn" data-do="pass" ${can && g.players.length > 1 ? "" : "disabled"}>차례 넘기기</button>` : ""}
    <button class="btn" data-do="${R.host ? "home" : "close"}">${R.host ? "그만하기" : "나가기"}</button>
    ${R.host ? `<span class="tag">방 번호 ${R.code}</span>` : ""}
  </div>`;
}

function startRoom(start, goal, path) {
  R.members = R.members.filter(m => m.on);
  if (!R.members.length) {
    R.phase = "lobby"; R.game = null; push();
    return formNote("한 명이라도 들어와야 시작할 수 있어요.");
  }
  R.game = { ...newGame(start, goal, path, R.members.map(m => m.name), R.members.map(m => cleanFace(m.face))), ids: R.members.map(m => m.id), votes: {}, tries: 0, no: Date.now() };
  R.phase = "play";
  push(); scrollTo(0, 0);
}

Object.assign(RDO, {
  makeRoom(v) {
    const name = cleanName(S.myName);
    if (v === "play" && !name) { formNote("내 이름을 먼저 적어 주세요."); document.querySelector("#roomForm [name=n]").focus(); return; }
    openRoom({ members: v === "play" ? [{ id: HOST, name, face: S.myFace }] : [] });
    scrollTo(0, 0);
  },
  joinRoom() {
    const f = document.getElementById("roomForm").elements, name = cleanName(f.n.value), code = f.c.value.replace(/\D/g, "");
    if (!name) { f.n.focus(); return formNote("내 이름을 먼저 적어 주세요."); }
    if (code.length !== 5) { f.c.focus(); return formNote("방 번호 다섯 자리를 적어 주세요."); }
    enterRoom({ code, name, face: S.myFace });
  },
  noJoin() { joinCode = ""; history.replaceState(null, "", location.pathname); render(); },
  start(v) { startRoom(...pickPuzzle(v)); },
  kick(v) {
    const who = R.members[+v];
    if (!who || who.id === HOST) return;
    if (who.conn?.open) who.conn.send({ t: "end", why: "방장이 내보냈어요." });
    who.conn = null;
    R.members.splice(+v, 1); push();
  },
  close() {
    if (R.host) { for (const m of R.members) if (m.conn?.open) m.conn.send({ t: "end", why: "방장이 방을 닫았어요." }); }
    else if (R.conn?.open) R.conn.send({ t: "bye" });
    quit();
  },
  edit(v) { if (send({ t: "edit", i: +v })) { Object.assign(R.view, { edit: +v, val: "", msg: "" }); render("#ink"); } },
  cancel() { if (send({ t: "cancel" })) { Object.assign(R.view, { edit: null, val: "", msg: "" }); render("#call"); } },
  done() {
    const g = R.view, err = writeError(g, g.edit, g.val);
    if (err) { g.msg = err; g.val = ""; return render("#ink"); }
    send({ t: "write", i: g.edit, val: g.val });
  },
  yes() { send({ t: "vote", yes: true }); },
  no() { send({ t: "vote", yes: false }); },
  finish() { send({ t: "finish" }); },
  undo() { send({ t: "undo" }); },
  pass() { send({ t: "pass" }); },
  hint() { send({ t: "hint" }); },
  home() { R.phase = "lobby"; R.game = null; R.members = R.members.filter(m => m.on); push(); scrollTo(0, 0); },
  again() { const g = R.game; startRoom(g.hist[0].w, g.goal, g.path); }
});

async function stayAwake() {
  try { if (!document.hidden) await navigator.wakeLock?.request("screen"); } catch {}
}

// 새로고침했으면 방으로 돌아가고, QR로 왔으면 들어가기 화면을 연다
{
  let d = null;
  try { d = JSON.parse(sessionStorage.getItem(ROOM_KEY)); } catch {}
  const c = (new URLSearchParams(location.search).get("c") || "").replace(/\D/g, "").slice(0, 5);
  if (d?.host) openRoom(d);
  else if (d?.joined) enterRoom(d);
  else if (c) { joinCode = c; render(); }
}
