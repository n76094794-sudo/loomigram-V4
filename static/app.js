/* Loomigram client — additive improvements, existing API retained. */
window.addEventListener("error", function (ev) {
  const root = document.getElementById("app");
  if (root && root.querySelector(".boot-screen")) {
    root.innerHTML = `<section class="boot-screen"><div class="brand-mark">✦</div><h1>Loomigram</h1><p>Не удалось запустить интерфейс.</p><div class="boot-help">${String(ev.message || "Ошибка JavaScript").replace(/[&<>]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]))}</div><button class="boot-reload" onclick="location.reload()">Перезапустить</button></section>`;
  }
});
window.addEventListener("unhandledrejection", function () {
  const root = document.getElementById("app");
  if (root && root.querySelector(".boot-screen")) {
    root.innerHTML = `<section class="boot-screen"><div class="brand-mark">✦</div><h1>Loomigram</h1><p>Не удалось завершить запуск.</p><div class="boot-help">Проверь подключение к серверу и перезапусти приложение.</div><button class="boot-reload" onclick="location.reload()">Перезапустить</button></section>`;
  }
});

const $ = s => document.querySelector(s);
const app = $("#app");
const loomStorage = {
  get(k, fallback) { try { return localStorage.getItem(k) || fallback; } catch (_) { return fallback; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (_) {} }
};
let me = null, page = "home", activeChat = null, timer = null, theme = loomStorage.get("loom-theme", "light"), gifts = [];
let chatFilter = "all", chatSearch = "", currentMessages = [], replyTo = null, messageQuery = "";
document.documentElement.dataset.theme = theme;

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function api(url, opts = {}) {
  let r;
  try {
    r = await fetch("/api" + url, { ...opts, credentials: "same-origin", headers: { "Content-Type": "application/json", ...(opts.headers || {}) } });
  } catch (_) {
    const e = new Error("Не удаётся связаться с сервером Loomigram. Открой приложение через адрес запущенного FastAPI-сервера и проверь подключение к интернету.");
    e.network = true;
    throw e;
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.detail || "Ошибка сервера (" + r.status + ")");
  return d;
}
const post = (url, data = {}) => api(url, { method: "POST", body: JSON.stringify(data) });
function toast(t) {
  const old = document.querySelector(".toast"); if (old) old.remove();
  const n = document.createElement("div"); n.className = "toast"; n.textContent = t; document.body.append(n);
  setTimeout(() => n.remove(), 2600);
}
function avatar(a = "✦") { return `<div class="avatar">${esc(a)}</div>`; }
function setTheme(next) {
  theme = next; document.documentElement.dataset.theme = next; loomStorage.set("loom-theme", next);
}

function auth(connectionMessage = "") {
  clearInterval(timer); activeChat = null;
  app.innerHTML = `<div class="auth-wrap"><section class="auth"><div class="brand-mark">✦</div><h1>Loomigram</h1><div class="auth-subtitle">Твоя вселенная общения</div>${connectionMessage ? `<div class="connection-warning">${esc(connectionMessage)}</div>` : ""}<div class="field"><label>ИМЯ ПОЛЬЗОВАТЕЛЯ</label><input id="username" placeholder="например, moonlight" autocomplete="username" autocapitalize="none"></div><div class="field"><label>ПАРОЛЬ</label><input id="password" type="password" placeholder="Минимум 8 символов" autocomplete="current-password"></div><div id="confirm-wrap" class="field" style="display:none"><label>ПОВТОРИТЕ ПАРОЛЬ</label><input id="confirm" type="password" autocomplete="new-password"></div><button class="btn full" id="auth-submit">Войти</button><div class="auth-switch"><span id="auth-hint">Нет аккаунта?</span> <span class="link" id="auth-toggle">Создать аккаунт</span></div><p class="muted" style="font-size:11px;text-align:center;margin:22px 0 0">Ваши сообщения и коллекция хранятся в базе Loomigram.</p></section></div>`;
  let reg = false;
  $("#auth-toggle").onclick = () => {
    reg = !reg; $("#confirm-wrap").style.display = reg ? "grid" : "none";
    $("#auth-submit").textContent = reg ? "Создать аккаунт" : "Войти";
    $("#auth-hint").textContent = reg ? "Уже есть аккаунт?" : "Нет аккаунта?";
    $("#auth-toggle").textContent = reg ? "Войти" : "Создать аккаунт";
  };
  $("#auth-submit").onclick = async () => {
    const button = $("#auth-submit"); button.disabled = true;
    try {
      const username = $("#username").value.trim(), password = $("#password").value;
      const d = reg ? await post("/register", { username, password, confirm: $("#confirm").value }) : await post("/login", { username, password });
      me = d.user; await boot();
    } catch (e) { toast(e.message); button.disabled = false; }
  };
}
async function boot() {
  try { const d = await api("/me"); me = d.user; gifts = await api("/gifts"); await render(); }
  catch (e) { auth(e.network ? e.message : ""); }
}

function navigation() {
  const nav = [
    ["home", "⌂", "Чаты"], ["contacts", "♧", "Контакты"], ["shop", "✧", "Подарки"],
    ["collection", "▦", "Коллекция"], ["profile", "◉", "Профиль"], ["settings", "⚙", "Настройки"]
  ];
  if (me.role === "admin") nav.push(["admin", "⌘", "Админ"]);
  return nav;
}
function shell(content) {
  const nav = navigation();
  const navButtons = nav.map(([id, ic, n]) => `<button data-page="${id}" class="${page === id ? "active" : ""}"><span class="nav-ico">${ic}</span><span>${n}</span></button>`).join("");
  app.innerHTML = `<div class="shell"><aside class="sidebar"><div class="logo"><i>✦</i> Loomigram</div><nav class="nav">${navButtons}</nav><div class="side-bottom"><div class="balance"><small>ТВОЙ БАЛАНС</small><strong>✦ ${Number(me.loomi).toLocaleString("ru-RU")} LOOM</strong></div><div class="row">${avatar(me.avatar)}<div style="min-width:0"><b>${esc(me.display_name)}</b><div class="muted" style="font-size:11px">@${esc(me.username)}</div></div></div></div></aside><main class="main"><header class="topbar"><h2>${nav.find(x => x[0] === page)?.[2] || "Loomigram"}</h2><div class="row"><button class="theme-btn" id="theme" title="Сменить тему" aria-label="Сменить тему">${theme === "dark" ? "☀" : "☾"}</button><button class="user-pill" onclick="go('profile')">${avatar(me.avatar)}<b>@${esc(me.username)}</b></button></div></header><div id="content">${content}</div></main></div><nav class="mobile-nav">${nav.filter(x => ["home","contacts","shop","collection","profile","settings"].includes(x[0])).map(([id,ic,n]) => `<button data-page="${id}" class="${page === id ? "active" : ""}"><span class="nav-ico">${ic}</span><span>${n}</span></button>`).join("")}</nav>`;
  document.querySelectorAll("[data-page]").forEach(b => b.onclick = () => go(b.dataset.page));
  $("#theme").onclick = () => setTheme(theme === "light" ? "dark" : "light");
}
async function go(p) { clearInterval(timer); activeChat = null; replyTo = null; messageQuery = ""; page = p; await render(); }
async function render() {
  if (!me) { auth(); return; }
  let c = "";
  try {
    if (page === "home") c = await homePage();
    if (page === "contacts") c = await contactsPage();
    if (page === "shop") c = shopPage();
    if (page === "collection") c = await collectionPage();
    if (page === "profile") c = await profilePage();
    if (page === "settings") c = settingsPage();
    if (page === "admin") c = await adminPage();
  } catch (e) { c = `<div class="panel"><b>Не удалось загрузить раздел</b><p class="muted">${esc(e.message)}</p><button class="btn secondary" onclick="render()">Повторить</button></div>`; }
  shell(c);
  if (page === "home") setupChatList();
  if (page === "admin") setupAdminPage();
}

/* Chat list: built-in filters, archive and pinned chats are stored on the server. */
async function homePage() {
  const chats = await api("/chats");
  const visible = chats.filter(x => !x.archived);
  const pinnedCount = visible.filter(x => x.pinned).length;
  return `<section class="panel"><div class="section-head"><div><h3>Твои разговоры</h3><div class="muted">Личные сообщения и заметки в одном месте</div></div><button class="btn" onclick="go('contacts')">＋ Новый чат</button></div><div class="chat-toolbar"><input class="search" id="chat-search" placeholder="Поиск по чатам и людям…"><button class="btn secondary" onclick="openSavedMessages()">✦ Сохранённое</button></div><div class="chat-filters"><button class="filter-chip active" data-filter="all">Все</button><button class="filter-chip" data-filter="unread">Непрочитанные</button><button class="filter-chip" data-filter="pinned">Закреплённые (${pinnedCount})</button><button class="filter-chip" data-filter="archived">Архив (${chats.length - visible.length})</button></div><div id="chat-rows" class="stack">${chats.length ? chats.map(chatRow).join("") : `<div class="empty"><span class="empty-icon">💬</span><h3>Здесь пока тихо</h3>Найди друга или открой «Сохранённое», чтобы записать заметку.</div>`}</div></section><section class="panel" style="margin-top:15px"><div class="section-head"><div><h3>Начни с малого</h3><div class="muted">Быстрый доступ к возможностям Loomigram</div></div></div><div class="grid"><button class="person" onclick="go('contacts')">♧ Найти друзей</button><button class="person" onclick="go('shop')">✧ Посмотреть подарки</button><button class="person" onclick="go('profile')">◉ Мой профиль</button></div></section>`;
}
function chatRow(x) {
  const selfChat = x.username === me.username;
  const title = selfChat ? "Сохранённое" : x.display_name;
  const preview = x.sender === me.id ? "Вы: " + x.body : x.body;
  const when = x.created ? new Date(x.created * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
  return `<article class="chat-row" data-username="${esc(x.username)}" data-unread="${x.unread || 0}" data-pinned="${x.pinned ? 1 : 0}" data-archived="${x.archived ? 1 : 0}" onclick="openChat('${esc(x.username)}')">${avatar(selfChat ? "✦" : x.avatar)}<div class="chat-row-main"><strong>${esc(title)} ${x.pinned ? "<span title='Закреплено'>📌</span>" : ""}</strong><span class="chat-preview">${esc(preview || "Начните общение")}</span></div><div class="chat-row-side"><span>${when}</span>${x.unread ? `<span class="unread-badge">${x.unread > 99 ? "99+" : x.unread}</span>` : ""}${x.muted ? `<span title="Без уведомлений">🔕</span>` : ""}</div><div class="chat-actions" onclick="event.stopPropagation()"><button class="icon-btn" title="${x.pinned ? "Открепить" : "Закрепить"}" onclick="setChatPref('${esc(x.username)}','pinned',${!x.pinned})">${x.pinned ? "📍" : "⌖"}</button><button class="icon-btn" title="${x.archived ? "Вернуть из архива" : "В архив"}" onclick="setChatPref('${esc(x.username)}','archived',${!x.archived})">${x.archived ? "↩" : "▱"}</button></div></article>`;
}
function setupChatList() {
  const search = $("#chat-search");
  if (search) search.oninput = () => { chatSearch = search.value.toLowerCase(); applyChatFilters(); };
  document.querySelectorAll("[data-filter]").forEach(b => b.onclick = () => {
    chatFilter = b.dataset.filter;
    document.querySelectorAll("[data-filter]").forEach(x => x.classList.toggle("active", x === b));
    applyChatFilters();
  });
  applyChatFilters();
}
function applyChatFilters() {
  document.querySelectorAll(".chat-row").forEach(row => {
    const hay = row.innerText.toLowerCase();
    const matchSearch = !chatSearch || hay.includes(chatSearch);
    const unread = Number(row.dataset.unread) > 0, pinned = row.dataset.pinned === "1", archived = row.dataset.archived === "1";
    const matchFilter = chatFilter === "all" ? !archived : chatFilter === "unread" ? !archived && unread : chatFilter === "pinned" ? !archived && pinned : chatFilter === "archived" ? archived : true;
    row.style.display = matchSearch && matchFilter ? "flex" : "none";
  });
}
async function setChatPref(username, key, value) {
  try { await post("/chats/" + encodeURIComponent(username) + "/settings", { [key]: value }); await render(); toast(value ? (key === "archived" ? "Чат перемещён в архив" : "Чат закреплён") : (key === "archived" ? "Чат возвращён" : "Настройка обновлена")); }
  catch (e) { toast(e.message); }
}
function openSavedMessages() { openChat(me.username); }

/* Contacts and friend requests */
async function contactsPage() {
  const f = await api("/friends"), r = await api("/requests");
  return `<section class="panel"><div class="section-head"><div><h3>Контакты</h3><div class="muted">Найди знакомых по имени пользователя</div></div></div><div class="row"><input class="search" id="user-search" placeholder="Поиск по username…"><button class="btn" id="search-btn">Найти</button></div><div id="search-results" class="stack" style="margin-top:13px"></div><div class="section-head" style="margin-top:27px"><h3>Заявки (${r.length})</h3></div><div class="stack">${r.map(x => `<div class="person">${avatar(x.avatar)}<div class="person-info"><b>${esc(x.display_name)}</b><small>@${esc(x.username)}</small></div><button class="btn" onclick="requestAction(${x.id},'accept')">Принять</button><button class="btn secondary" onclick="requestAction(${x.id},'decline')">Отклонить</button></div>`).join("") || `<div class="muted">Новых заявок нет.</div>`}</div><div class="section-head" style="margin-top:27px"><h3>Мои друзья (${f.length})</h3></div><div class="stack">${f.map(x => `<div class="person">${avatar(x.avatar)}<div class="person-info"><b>${esc(x.display_name)}</b><small>@${esc(x.username)}</small></div><button class="btn" onclick="openChat('${esc(x.username)}')">Написать</button><button class="btn secondary" onclick="removeFriend('${esc(x.username)}')">Удалить</button></div>`).join("") || `<div class="muted">Пока нет друзей. Найди пользователя выше.</div>`}</div></section>`;
}
async function searchUsers() {
  const q = $("#user-search").value.trim();
  try {
    const a = await api("/users?q=" + encodeURIComponent(q));
    $("#search-results").innerHTML = a.map(x => `<div class="person">${avatar(x.avatar)}<div class="person-info"><b>${esc(x.display_name)}</b><small>@${esc(x.username)}</small></div><button class="btn" onclick="addFriend('${esc(x.username)}')">Добавить</button><button class="btn secondary" onclick="invite('${esc(x.username)}')">Пригласить</button></div>`).join("") || `<div class="muted">Ничего не найдено.</div>`;
  } catch (e) { toast(e.message); }
}
async function addFriend(u) { try { await post("/friend/request/" + encodeURIComponent(u)); toast("Заявка отправлена"); } catch (e) { toast(e.message); } }
async function requestAction(id, action) { try { await post(`/requests/${id}/${action}`); await render(); } catch (e) { toast(e.message); } }
async function removeFriend(u) { if (!confirm("Удалить пользователя из друзей?")) return; try { await api("/friends/" + encodeURIComponent(u), { method: "DELETE" }); await render(); } catch (e) { toast(e.message); } }
function invite(u) {
  const url = location.origin + "/?invite=" + encodeURIComponent(u);
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).then(() => toast("Ссылка-приглашение скопирована")).catch(() => toast(url));
  else toast(url);
}

/* Store and gifts */
function giftCard(g, mode = "shop") {
  return `<article class="gift-card"><div class="gift-stage ${esc(g.id)}"><div class="gift-emoji">${esc(g.emoji)}</div></div><div class="rarity">${esc(g.rarity)}</div><h3>${esc(g.name)}</h3><p>${esc(g.desc)}</p><div class="gift-foot"><span class="price">${g.cost ? `✦ ${g.cost} LOOM` : "Бесплатно"}</span>${mode === "shop" ? `<button class="btn" onclick="buy('${esc(g.id)}')">${g.cost ? "Купить" : "Получить"}</button>` : ""}</div></article>`;
}
function giftCollectionCard(g, x) {
  return `<article class="gift-card" onclick="giftDetails(${x.id})"><div class="gift-stage ${esc(g.id)}"><div class="gift-emoji">${esc(g.emoji)}</div></div><div class="rarity">${esc(g.rarity)}</div><h3>${esc(g.name)}</h3><p>${esc(g.desc)}</p><div class="gift-foot"><span class="price">От @${esc(x.sender_name)}</span><span class="muted">${new Date(x.created * 1000).toLocaleDateString()}</span></div></article>`;
}
function shopPage() {
  return `<section class="panel"><div class="section-head"><div><h3>Магазин Loomigram</h3><div class="muted">Маленькие знаки большого внимания</div></div><div class="price">✦ ${Number(me.loomi).toLocaleString("ru-RU")} LOOM</div></div><div class="grid">${gifts.map(g => giftCard(g)).join("")}</div></section>`;
}
async function buy(id) { try { const d = await post("/gifts/buy/" + encodeURIComponent(id)); me = d.user; toast("Подарок добавлен в коллекцию ✨"); await render(); } catch (e) { toast(e.message); } }
async function collectionPage() {
  const a = await api("/inventory");
  return `<section class="panel"><div class="section-head"><div><h3>Моя коллекция</h3><div class="muted">${a.length} подарков собрано</div></div><button class="btn secondary" onclick="go('shop')">Открыть магазин</button></div>${a.length ? `<div class="grid">${a.map(x => { const g = gifts.find(y => y.id === x.gift_key); if (!g) return ""; return giftCollectionCard(g,x); }).join("")}</div>` : `<div class="empty"><span class="empty-icon">🎁</span><h3>Коллекция начинается здесь</h3>Загляни в магазин за первым подарком.</div>`}</section>`;
}
async function giftDetails(id) {
  try { const a = await api("/inventory"), x = a.find(y => y.id === id), g = gifts.find(y => y.id === x?.gift_key); if (!x || !g) return; alert(`${g.name}\n${g.desc}\nРедкость: ${g.rarity}\nОт: @${x.sender_name}\nДата: ${new Date(x.created * 1000).toLocaleString()}`); }
  catch (e) { toast(e.message); }
}

/* Profile, wallet and transactions */
async function profilePage() {
  const ledger = await api("/transactions");
  return `<section class="panel profile-hero">${avatar(me.avatar)}<h2>${esc(me.display_name)}</h2><div class="muted">@${esc(me.username)}</div><p>${esc(me.bio || "Добавь немного информации о себе.")}</p><div class="stat-row"><div><b>✦ ${Number(me.loomi).toLocaleString("ru-RU")}</b><small>Loomi</small></div><div><b>★ ${Number(me.stars).toLocaleString("ru-RU")}</b><small>Звёзды</small></div></div></section><section class="panel" style="margin-top:15px"><h3>Редактировать профиль</h3><div class="field"><label>ИМЯ</label><input id="display-name" maxlength="40" value="${esc(me.display_name)}"></div><div class="field"><label>АВАТАР (ЭМОДЗИ)</label><input id="avatar" maxlength="8" value="${esc(me.avatar)}"></div><div class="field"><label>О СЕБЕ</label><textarea id="bio" maxlength="160">${esc(me.bio)}</textarea></div><button class="btn" onclick="saveProfile()">Сохранить изменения</button><hr style="border:0;border-top:1px solid var(--line);margin:23px 0"><h3>Перевести Loomi</h3><div class="row" style="flex-wrap:wrap"><input class="search" id="transfer-to" placeholder="username" style="flex:1"><input class="search" id="transfer-amount" type="number" min="1" placeholder="Сумма" style="max-width:125px"><button class="btn" onclick="transfer()">Отправить</button></div><h3 style="margin-top:25px">История операций</h3><div class="stack">${ledger.length ? ledger.map(x => `<div class="person"><div class="person-info"><b>${esc(x.kind)}</b><small>${esc(x.note)} · ${new Date(x.created * 1000).toLocaleDateString()}</small></div><b style="color:${x.amount >= 0 ? "var(--success)" : "var(--danger)"}">${x.amount > 0 ? "+" : ""}${x.amount}</b></div>`).join("") : `<div class="muted">Операций пока нет.</div>`}</div><button class="btn secondary" style="margin-top:22px" onclick="logout()">Выйти из аккаунта</button></section>`;
}
async function saveProfile() {
  try { const d = await api("/profile", { method: "PATCH", body: JSON.stringify({ display_name: $("#display-name").value, avatar: $("#avatar").value, bio: $("#bio").value }) }); me = d.user; toast("Профиль обновлён"); await render(); }
  catch (e) { toast(e.message); }
}
async function transfer() {
  try { const d = await post("/transfer", { to: $("#transfer-to").value, amount: Number($("#transfer-amount").value) }); me = d.user; toast("Перевод выполнен"); await render(); }
  catch (e) { toast(e.message); }
}
async function logout() { try { await post("/logout"); me = null; auth(); } catch (e) { toast(e.message); } }

/* Settings */
function settingsPage() {
  return `<section class="panel"><div class="section-head"><div><h3>Настройки приложения</h3><div class="muted">Персонализируй Loomigram под себя</div></div></div><div class="setting-row"><div><strong>Тёмная тема</strong><small>Более мягкое оформление для тёмного окружения.</small></div><label class="switch"><input id="dark-setting" type="checkbox" ${theme === "dark" ? "checked" : ""} onchange="setTheme(this.checked?'dark':'light')"><span></span></label></div><div class="setting-row"><div><strong>Полноэкранный режим</strong><small>Попробовать развернуть приложение на весь доступный экран. Вид системных панелей зависит от Android и APK-сборщика.</small></div><button class="btn secondary" onclick="toggleFullscreen()">Развернуть</button></div><div class="setting-row"><div><strong>Мой профиль</strong><small>Измени имя, аватар и описание.</small></div><button class="btn secondary" onclick="go('profile')">Открыть</button></div><div class="setting-row"><div><strong>Друзья</strong><small>Поиск пользователей и входящие заявки.</small></div><button class="btn secondary" onclick="go('contacts')">Открыть</button></div><div class="setting-row"><div><strong>Сохранённые сообщения</strong><small>Личное пространство для заметок и ссылок.</small></div><button class="btn secondary" onclick="openSavedMessages()">Открыть</button></div><div class="setting-row"><div><strong>Версия</strong><small>Loomigram · мобильный интерфейс</small></div><span class="rarity">MOBILE</span></div></section>`;
}
async function toggleFullscreen() {
  try {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
    else if (document.exitFullscreen) await document.exitFullscreen();
  } catch (_) { toast("Полноэкранный режим не поддерживается этим браузером. Проверь настройки APK-сборщика."); }
}

/* Admin dashboard */
async function adminPage() {
  if (me.role !== "admin") return `<section class="panel"><div class="empty"><span class="empty-icon">🔒</span><h3>Нет доступа</h3><p>Этот раздел доступен только администратору.</p></div></section>`;
  const d = await api("/admin/overview");
  return `<section class="admin-wrap">
    <div class="admin-welcome"><div><span class="admin-kicker">Управление Loomigram</span><h3>Панель администратора</h3><p>Статистика проекта и инструменты управления.</p></div><span class="admin-role">✦ Администратор</span></div>
    <div class="admin-stats">${Object.entries({"Пользователи":d.users,"Сообщения":d.messages,"Подарки":d.gifts,"Операции":d.transactions}).map(([k,v],i) => `<div class="admin-stat"><span class="admin-stat-icon">${["♙","☷","✧","↗"][i]}</span><span class="muted">${k}</span><strong>${Number(v).toLocaleString("ru-RU")}</strong></div>`).join("")}</div>
    <section class="panel admin-section"><div class="section-head"><div><h3>Начислить пользователю</h3><div class="muted">Выберите аккаунт и тип начисления.</div></div></div>
      <div class="admin-form-grid"><div class="field"><label for="grant-user">Имя пользователя</label><input id="grant-user" value="${esc(me.username)}" placeholder="username" autocomplete="off"></div>
      <div class="field"><label for="grant-kind">Что начислить</label><select id="grant-kind" class="search"><option value="loomi">Loomi</option><option value="stars">Звёзды</option><option value="gift">Подарок</option></select></div>
      <div class="field" id="grant-amount-wrap"><label for="grant-amount">Количество</label><input id="grant-amount" class="input" type="number" min="1" max="1000000" value="1000" inputmode="numeric"></div>
      <div class="field" id="grant-gift-wrap" hidden><label for="grant-gift">Подарок</label><select id="grant-gift" class="search">${gifts.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join("")}</select></div></div>
      <div class="admin-form-foot"><span class="muted">Начисления выполняются на сервере.</span><button class="btn" id="grant-submit" onclick="grant()">Подтвердить начисление</button></div>
    </section>
    <section class="panel admin-section"><div class="section-head"><div><h3>Пользователи</h3><div class="muted">Всего аккаунтов: ${d.accounts.length}</div></div></div><input id="admin-account-search" class="search admin-search" placeholder="Найти по имени пользователя…" autocomplete="off"><div id="admin-account-list" class="admin-account-list">${d.accounts.map(x => `<div class="admin-account" data-account="${esc(x.username.toLowerCase())}"><div class="admin-account-avatar">${x.role === "admin" ? "✦" : "@"}</div><div class="admin-account-info"><strong>@${esc(x.username)}</strong><small>${esc(x.display_name || x.username)} · ${x.role === "admin" ? "Администратор" : "Пользователь"}</small></div><div class="admin-account-balance"><b>${Number(x.loomi).toLocaleString("ru-RU")}</b><small>Loomi</small></div></div>`).join("") || `<div class="empty">Пока нет пользователей.</div>`}</div></section>
    <section class="panel admin-section"><div class="section-head"><div><h3>Последние операции</h3><div class="muted">Недавние изменения баланса и подарки.</div></div></div><div class="admin-ledger">${d.ledger.map(x => `<div class="admin-ledger-row"><div><strong>@${esc(x.username)}</strong><small>${esc(x.note || x.kind)}</small></div><b class="${x.amount < 0 ? "negative" : "positive"}">${x.amount > 0 ? "+" : ""}${Number(x.amount || 0).toLocaleString("ru-RU")}</b></div>`).join("") || `<div class="empty">Операций пока нет.</div>`}</div></section>
  </section>`;
}
function setupAdminPage() {
  const search = $("#admin-account-search");
  if (search) search.oninput = () => {
    const q = search.value.trim().toLowerCase();
    document.querySelectorAll(".admin-account").forEach(row => row.hidden = !row.dataset.account.includes(q));
  };
  const kind = $("#grant-kind");
  if (kind) kind.onchange = () => {
    const isGift = kind.value === "gift";
    $("#grant-amount-wrap").hidden = isGift;
    $("#grant-gift-wrap").hidden = !isGift;
  };
}
async function grant() {
  const button = $("#grant-submit");
  try {
    const kind = $("#grant-kind").value;
    const amount = kind === "gift" ? 1 : Number($("#grant-amount").value);
    if (kind !== "gift" && (!Number.isInteger(amount) || amount < 1 || amount > 1000000)) { toast("Укажи количество от 1 до 1 000 000"); return; }
    button.disabled = true; button.textContent = "Выполняем…";
    const d = await post("/admin/grant", { username: $("#grant-user").value.trim(), kind, amount, gift: $("#grant-gift").value });
    if (d.user.id === me.id) me = d.user;
    toast("Готово, изменения сохранены"); await render();
  } catch (e) { toast(e.message); if (button) { button.disabled = false; button.textContent = "Подтвердить начисление"; } }
}

/* Direct messages, replies, search and saved messages */
async function openChat(username) { clearInterval(timer); activeChat = username; page = "home"; messageQuery = ""; replyTo = null; await chatView(); }
function renderMessages(msgs) {
  const byId = new Map(msgs.map(m => [m.id, m]));
  return msgs.map(m => {
    const mine = m.sender === me.id, replied = m.reply_to ? byId.get(m.reply_to) : null;
    const quote = replied ? `<div class="reply-quote">${replied.sender === me.id ? "Вы" : "Ответ"}: ${esc(replied.body).slice(0,110)}</div>` : "";
    const stamp = new Date(m.created * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    return `<article class="message ${mine ? "mine" : ""}"><div class="bubble">${quote}<div>${esc(m.body)}${m.edited ? " <small style='display:inline'>· изменено</small>" : ""}</div><small>${stamp}${mine ? (m.read_at ? " · прочитано" : " · отправлено") : ""}${m.pinned ? " · закреплено" : ""}</small></div><div class="message-tools"><button onclick="startReply(${m.id})">↩ Ответить</button>${mine ? `<button onclick="editMsg(${m.id})">Изменить</button><button onclick="deleteMsg(${m.id})">Удалить</button>` : ""}<button onclick="pinMsg(${m.id})">${m.pinned ? "Открепить" : "Закрепить"}</button></div></article>`;
  }).join("");
}
async function chatView() {
  clearInterval(timer);
  const saved = activeChat === me.username;
  let msgs = await api("/messages/" + encodeURIComponent(activeChat));
  const c = saved ? [] : await api("/users?q=" + encodeURIComponent(activeChat));
  const target = saved ? me : (c[0] || { username: activeChat, display_name: activeChat, avatar: "✦" });
  currentMessages = msgs;
  shell(`<section class="panel chat-window"><header class="chat-head">${avatar(saved ? "✦" : target.avatar)}<div class="chat-head-info"><strong>${saved ? "Сохранённое" : esc(target.display_name)}</strong><small>${saved ? "Личное пространство · видно только тебе" : "@" + esc(activeChat)}</small></div><button class="btn secondary" onclick="go('home')">Назад</button></header><div class="message-search"><input class="search" id="message-search" placeholder="Найти в переписке…"><button class="btn secondary" onclick="searchCurrentChat()">Поиск</button><button class="icon-btn" title="Сбросить поиск" onclick="clearMessageSearch()">↺</button></div><div class="messages" id="messages">${renderMessages(msgs) || `<div class="empty"><span class="empty-icon">${saved ? "✦" : "💬"}</span><h3>${saved ? "Твои личные заметки" : "Начало разговора"}</h3>${saved ? "Отправляй сюда заметки, ссылки и сообщения для себя." : "Напиши первое сообщение."}</div>`}</div><div id="reply-preview" class="reply-preview" style="display:none"><span id="reply-preview-text"></span><button class="btn ghost" onclick="cancelReply()">Отмена</button></div><div class="composer"><input id="message-input" maxlength="4000" placeholder="${saved ? "Записать заметку…" : "Написать сообщение…"}" autocomplete="off"><button class="btn" onclick="sendMsg()" aria-label="Отправить">➤</button></div></section>`);
  const box = $("#messages"); if (box) box.scrollTop = box.scrollHeight;
  $("#message-input").onkeydown = e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMsg(); } };
  $("#message-search").onkeydown = e => { if (e.key === "Enter") searchCurrentChat(); };
  timer = setInterval(async () => {
    if (!activeChat || messageQuery) return;
    try {
      const fresh = await api("/messages/" + encodeURIComponent(activeChat));
      if (JSON.stringify(fresh) !== JSON.stringify(currentMessages)) {
        currentMessages = fresh; const el = $("#messages");
        if (el) { el.innerHTML = renderMessages(fresh); el.scrollTop = el.scrollHeight; }
      }
    } catch (_) {}
  }, 3500);
}
function startReply(id) {
  const m = currentMessages.find(x => x.id === id); if (!m) return;
  replyTo = id; const preview = $("#reply-preview");
  $("#reply-preview-text").textContent = "Ответ на: " + String(m.body).slice(0,100);
  preview.style.display = "flex"; $("#message-input").focus();
}
function cancelReply() { replyTo = null; const p = $("#reply-preview"); if (p) p.style.display = "none"; }
async function sendMsg() {
  const input = $("#message-input"), body = input?.value.trim(); if (!body) return;
  const send = $(".composer .btn"); if (send) send.disabled = true;
  try {
    await post("/messages/" + encodeURIComponent(activeChat), { body, reply_to: replyTo });
    input.value = ""; cancelReply(); messageQuery = ""; await chatView();
  } catch (e) { toast(e.message); if (send) send.disabled = false; }
}
async function searchCurrentChat() {
  const q = $("#message-search").value.trim(); messageQuery = q;
  try {
    const msgs = await api("/messages/" + encodeURIComponent(activeChat) + (q ? "?q=" + encodeURIComponent(q) : ""));
    currentMessages = msgs; const el = $("#messages");
    if (el) el.innerHTML = renderMessages(msgs) || `<div class="empty">Совпадений не найдено.</div>`;
  } catch (e) { toast(e.message); }
}
async function clearMessageSearch() { messageQuery = ""; await chatView(); }
async function editMsg(id) {
  const m = currentMessages.find(x => x.id === id); if (!m) return;
  const body = prompt("Изменить сообщение:", m.body); if (body === null) return;
  try { await api("/messages/" + id, { method: "PATCH", body: JSON.stringify({ body }) }); await chatView(); }
  catch (e) { toast(e.message); }
}
async function deleteMsg(id) {
  if (!confirm("Удалить сообщение?")) return;
  try { await api("/messages/" + id, { method: "DELETE" }); await chatView(); }
  catch (e) { toast(e.message); }
}
async function pinMsg(id) {
  try { await post("/messages/" + id + "/pin"); await chatView(); }
  catch (e) { toast(e.message); }
}

document.addEventListener("click", e => { if (e.target?.id === "search-btn") searchUsers(); });
(async () => {
  await boot();
  const inv = new URLSearchParams(location.search).get("invite");
  if (inv) {
    try { const x = await api("/invite/" + encodeURIComponent(inv)); if (me) toast("Приглашение от @" + x.username); else auth(); }
    catch (_) { toast("Приглашение не найдено"); }
  }
})();
