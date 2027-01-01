import os, sqlite3, hashlib, secrets, time, json
from pathlib import Path
from typing import Optional
from fastapi import FastAPI, Request, HTTPException
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.sessions import SessionMiddleware

BASE = Path(__file__).parent
DB = BASE / "loomigram.db"
SECRET = os.getenv("LOOMIGRAM_SECRET", "CHANGE-ME-before-deployment-" + secrets.token_urlsafe(24))
ADMIN_USERNAME = os.getenv("ADMIN_USERNAME", "admin").strip().lower()
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "").strip()

app = FastAPI(title="Loomigram")
app.add_middleware(SessionMiddleware, secret_key=SECRET, same_site="lax", https_only=False)
app.mount("/static", StaticFiles(directory=BASE / "static"), name="static")

GIFTS = [
 {"id":"heart","name":"Crystal Heart","rarity":"Rare","cost":120,"desc":"Кристальное сердце, которое пульсирует мягким светом.","emoji":"💎"},
 {"id":"crown","name":"Golden Crown","rarity":"Legendary","cost":500,"desc":"Золотая корона с мерцающими драгоценными камнями.","emoji":"👑"},
 {"id":"moon","name":"Moonlight","rarity":"Uncommon","cost":80,"desc":"Лунное сияние и танцующие звёзды.","emoji":"🌙"},
 {"id":"cat","name":"Cosmic Cat","rarity":"Epic","cost":260,"desc":"Космический кот, наблюдающий за галактиками.","emoji":"🐈‍⬛"},
 {"id":"rose","name":"Diamond Rose","rarity":"Legendary","cost":420,"desc":"Кристальная роза раскрывает лепестки.","emoji":"🌹"},
 {"id":"butterfly","name":"Neon Butterfly","rarity":"Rare","cost":150,"desc":"Неоновая бабочка в ритме света.","emoji":"🦋"},
 {"id":"chest","name":"Magic Chest","rarity":"Epic","cost":300,"desc":"Сундук с маленькой тайной внутри.","emoji":"🎁"},
 {"id":"rocket","name":"Golden Rocket","rarity":"Rare","cost":180,"desc":"Золотая ракета оставляет сияющий след.","emoji":"🚀"},
 {"id":"orb","name":"Galaxy Orb","rarity":"Epic","cost":320,"desc":"Целая галактика вращается внутри сферы.","emoji":"🔮"},
 {"id":"star","name":"Loomigram Star","rarity":"Exclusive","cost":1000,"desc":"Эксклюзивная звезда сообщества Loomigram.","emoji":"🌟"},
 {"id":"free","name":"Loomigram Free","rarity":"Free","cost":0,"desc":"Тёплый приветственный подарок каждому участнику.","emoji":"✨"},
]

def connect():
    c=sqlite3.connect(DB); c.row_factory=sqlite3.Row
    c.execute("PRAGMA foreign_keys=ON")
    return c

def init():
    c=connect()
    c.executescript("""
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE COLLATE NOCASE, password TEXT, display_name TEXT, bio TEXT DEFAULT '', avatar TEXT DEFAULT '✦', role TEXT DEFAULT 'user', loomi INTEGER DEFAULT 500, stars INTEGER DEFAULT 0, created INTEGER);
    CREATE TABLE IF NOT EXISTS friend_requests(id INTEGER PRIMARY KEY, sender INTEGER, receiver INTEGER, status TEXT DEFAULT 'pending', UNIQUE(sender,receiver));
    CREATE TABLE IF NOT EXISTS friends(a INTEGER,b INTEGER, UNIQUE(a,b));
    CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, sender INTEGER, receiver INTEGER, body TEXT, created INTEGER, edited INTEGER DEFAULT 0, deleted INTEGER DEFAULT 0, reply_to INTEGER, pinned INTEGER DEFAULT 0, read_at INTEGER);
    CREATE TABLE IF NOT EXISTS gifts(id INTEGER PRIMARY KEY, gift_key TEXT, sender INTEGER, receiver INTEGER, created INTEGER);
    CREATE TABLE IF NOT EXISTS transactions(id INTEGER PRIMARY KEY, user_id INTEGER, kind TEXT, amount INTEGER, note TEXT, created INTEGER);
    CREATE TABLE IF NOT EXISTS chat_preferences(
      user_id INTEGER NOT NULL, peer_id INTEGER NOT NULL,
      archived INTEGER DEFAULT 0, pinned INTEGER DEFAULT 0, muted INTEGER DEFAULT 0,
      PRIMARY KEY(user_id, peer_id),
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY(peer_id) REFERENCES users(id) ON DELETE CASCADE
    );
    """)
    c.commit(); c.close()
init()

def now(): return int(time.time())
def pw_hash(p,s=None):
    s=s or secrets.token_hex(16)
    return s + "$" + hashlib.pbkdf2_hmac("sha256",p.encode(),s.encode(),240000).hex()
def pw_ok(p,h):
    try:
        s,v=h.split("$",1)
        return secrets.compare_digest(hashlib.pbkdf2_hmac("sha256",p.encode(),s.encode(),240000).hex(),v)
    except: return False
def user_row(uid):
    c=connect(); u=c.execute("SELECT id,username,display_name,bio,avatar,role,loomi,stars,created FROM users WHERE id=?",(uid,)).fetchone(); c.close()
    return dict(u) if u else None
def current(req):
    uid=req.session.get("uid")
    u=user_row(uid) if uid else None
    if not u: raise HTTPException(401,"Войдите в аккаунт")
    return u
def require_admin(u):
    if u["role"]!="admin": raise HTTPException(403,"Недостаточно прав")
def friend_pair(a,b):
    return (min(a,b),max(a,b))
def is_friend(c,a,b):
    x,y=friend_pair(a,b)
    return c.execute("SELECT 1 FROM friends WHERE a=? AND b=?",(x,y)).fetchone() is not None

@app.get("/")
def home(): return FileResponse(BASE/"static"/"index.html")

@app.post("/api/register")
async def register(req:Request):
    d=await req.json(); username=str(d.get("username","")).strip().lower(); password=str(d.get("password","")); confirm=str(d.get("confirm",""))
    if not (3<=len(username)<=24) or not username.replace("_","").isalnum(): raise HTTPException(400,"Username: 3–24 символа, латиница, цифры и _")
    if len(password)<8: raise HTTPException(400,"Пароль должен содержать минимум 8 символов")
    if password!=confirm: raise HTTPException(400,"Пароли не совпадают")
    role="admin" if username==ADMIN_USERNAME and ADMIN_PASSWORD and secrets.compare_digest(password,ADMIN_PASSWORD) else "user"
    c=connect()
    try:
        cur=c.execute("INSERT INTO users(username,password,display_name,role,loomi,created) VALUES(?,?,?,?,?,?)",(username,pw_hash(password),username,role,500,now()))
        uid=cur.lastrowid
        c.execute("INSERT INTO transactions(user_id,kind,amount,note,created) VALUES(?,?,?,?,?)",(uid,"welcome",500,"Стартовый баланс",now()))
        c.execute("INSERT INTO gifts(gift_key,sender,receiver,created) VALUES(?,?,?,?)",("free",uid,uid,now()))
        c.commit()
    except sqlite3.IntegrityError: c.close(); raise HTTPException(409,"Этот username уже занят")
    c.close(); req.session["uid"]=uid
    return {"user":user_row(uid)}
@app.post("/api/login")
async def login(req:Request):
    d=await req.json(); c=connect(); u=c.execute("SELECT * FROM users WHERE username=?",(str(d.get("username","")).lower(),)).fetchone(); c.close()
    password = str(d.get("password", ""))
    if not u or not pw_ok(password, u["password"]): raise HTTPException(401,"Неверный username или пароль")
    # Promote only the configured account after BOTH username and admin secret match.
    # This also supports an account that was registered before Render variables were set.
    if ADMIN_USERNAME and ADMIN_PASSWORD and u["username"].lower() == ADMIN_USERNAME and secrets.compare_digest(password, ADMIN_PASSWORD):
        c2 = connect()
        c2.execute("UPDATE users SET role='admin' WHERE id=?", (u["id"],))
        c2.commit(); c2.close()
    req.session["uid"]=u["id"]; return {"user":user_row(u["id"])}
@app.post("/api/logout")
def logout(req:Request): req.session.clear(); return {"ok":True}
@app.get("/api/me")
def me(req:Request): return {"user":current(req)}
@app.patch("/api/profile")
async def profile(req:Request):
    u=current(req); d=await req.json()
    c=connect(); c.execute("UPDATE users SET display_name=?,bio=?,avatar=? WHERE id=?",(str(d.get("display_name",u["display_name"]))[:40],str(d.get("bio",u["bio"]))[:160],str(d.get("avatar",u["avatar"]))[:8],u["id"])); c.commit(); c.close()
    return {"user":user_row(u["id"])}
@app.get("/api/users")
def users(req:Request,q:str=""):
    u=current(req); c=connect()
    rows=c.execute("SELECT id,username,display_name,bio,avatar FROM users WHERE username LIKE ? AND id!=? LIMIT 30",("%"+q.lower()+"%",u["id"])).fetchall(); c.close()
    return [dict(x) for x in rows]
@app.post("/api/friend/request/{username}")
def friend_request(username:str,req:Request):
    u=current(req); c=connect(); target=c.execute("SELECT id FROM users WHERE username=?",(username.lower(),)).fetchone()
    if not target: c.close(); raise HTTPException(404,"Пользователь не найден")
    tid=target["id"]
    if tid==u["id"]: c.close(); raise HTTPException(400,"Нельзя добавить себя")
    if is_friend(c,u["id"],tid): c.close(); return {"ok":True}
    try: c.execute("INSERT INTO friend_requests(sender,receiver) VALUES(?,?)",(u["id"],tid))
    except sqlite3.IntegrityError: pass
    c.commit(); c.close(); return {"ok":True}
@app.get("/api/friends")
def friends(req:Request):
    u=current(req); c=connect()
    rows=c.execute("""SELECT users.id,users.username,users.display_name,users.avatar FROM friends JOIN users ON users.id=CASE WHEN friends.a=? THEN friends.b ELSE friends.a END WHERE friends.a=? OR friends.b=?""",(u["id"],u["id"],u["id"])).fetchall()
    c.close(); return [dict(x) for x in rows]
@app.get("/api/requests")
def requests(req:Request):
    u=current(req); c=connect()
    rows=c.execute("SELECT friend_requests.id,users.username,users.display_name,users.avatar FROM friend_requests JOIN users ON users.id=friend_requests.sender WHERE receiver=? AND status='pending'",(u["id"],)).fetchall(); c.close()
    return [dict(x) for x in rows]
@app.post("/api/requests/{rid}/{action}")
def request_action(rid:int,action:str,req:Request):
    u=current(req)
    if action not in ("accept","decline"): raise HTTPException(400,"Некорректное действие")
    c=connect(); r=c.execute("SELECT * FROM friend_requests WHERE id=? AND receiver=? AND status='pending'",(rid,u["id"])).fetchone()
    if not r: c.close(); raise HTTPException(404,"Заявка не найдена")
    c.execute("UPDATE friend_requests SET status=? WHERE id=?",("accepted" if action=="accept" else "declined",rid))
    if action=="accept":
        a,b=friend_pair(u["id"],r["sender"]); c.execute("INSERT OR IGNORE INTO friends(a,b) VALUES(?,?)",(a,b))
    c.commit(); c.close(); return {"ok":True}
@app.delete("/api/friends/{username}")
def unfriend(username:str,req:Request):
    u=current(req); c=connect(); x=c.execute("SELECT id FROM users WHERE username=?",(username.lower(),)).fetchone()
    if x:
        a,b=friend_pair(u["id"],x["id"]); c.execute("DELETE FROM friends WHERE a=? AND b=?",(a,b)); c.commit()
    c.close(); return {"ok":True}
@app.get("/api/invite/{username}")
def invite(username:str):
    c=connect(); u=c.execute("SELECT username,display_name,bio,avatar FROM users WHERE username=?",(username.lower(),)).fetchone(); c.close()
    if not u: raise HTTPException(404,"Приглашение не найдено")
    return dict(u)

@app.get("/api/chats")
def chats(req:Request):
    u=current(req); c=connect()
    rows=c.execute("""SELECT x.id,x.username,x.display_name,x.avatar,m.body,m.created,m.sender,
      COALESCE(p.archived,0) archived, COALESCE(p.pinned,0) pinned, COALESCE(p.muted,0) muted,
      (SELECT COUNT(*) FROM messages unread WHERE unread.sender=x.id AND unread.receiver=? AND unread.read_at IS NULL AND unread.deleted=0) unread
      FROM users x
      JOIN (SELECT CASE WHEN sender=? THEN receiver ELSE sender END other, MAX(id) mid
        FROM messages WHERE sender=? OR receiver=? GROUP BY other) z ON z.other=x.id
      JOIN messages m ON m.id=z.mid
      LEFT JOIN chat_preferences p ON p.user_id=? AND p.peer_id=x.id
      ORDER BY COALESCE(p.pinned,0) DESC, m.id DESC""",
      (u["id"],u["id"],u["id"],u["id"],u["id"])).fetchall()
    c.close(); return [dict(x) for x in rows]

@app.post("/api/chats/{username}/settings")
async def chat_settings(username:str,req:Request):
    u=current(req); d=await req.json()
    allowed={"archived","pinned","muted"}
    if not d or any(k not in allowed for k in d):
      raise HTTPException(400,"Неизвестная настройка чата")
    c=connect(); peer=c.execute("SELECT id FROM users WHERE username=?",(username.lower(),)).fetchone()
    if not peer: c.close(); raise HTTPException(404,"Чат не найден")
    c.execute("INSERT OR IGNORE INTO chat_preferences(user_id,peer_id) VALUES(?,?)",(u["id"],peer["id"]))
    for key,value in d.items():
      c.execute(f"UPDATE chat_preferences SET {key}=? WHERE user_id=? AND peer_id=?",(1 if value else 0,u["id"],peer["id"]))
    c.commit()
    row=dict(c.execute("SELECT archived,pinned,muted FROM chat_preferences WHERE user_id=? AND peer_id=?",(u["id"],peer["id"])).fetchone())
    c.close(); return row
@app.get("/api/messages/{username}")
def messages(username:str,req:Request,q:str=""):
    u=current(req); c=connect(); other=c.execute("SELECT id FROM users WHERE username=?",(username.lower(),)).fetchone()
    if not other: c.close(); raise HTTPException(404,"Пользователь не найден")
    oid=other["id"]
    sql="SELECT * FROM messages WHERE ((sender=? AND receiver=?) OR (sender=? AND receiver=?)) AND deleted=0"
    args=[u["id"],oid,oid,u["id"]]
    if q: sql+=" AND body LIKE ?"; args.append("%"+q+"%")
    rows=c.execute(sql+" ORDER BY id",( *args,)).fetchall()
    c.execute("UPDATE messages SET read_at=? WHERE sender=? AND receiver=? AND read_at IS NULL",(now(),oid,u["id"]))
    c.commit(); c.close()
    return [dict(x) for x in rows]
@app.post("/api/messages/{username}")
async def send_message(username:str,req:Request):
    u=current(req); d=await req.json(); body=str(d.get("body","")).strip()
    if not body or len(body)>4000: raise HTTPException(400,"Сообщение пустое или слишком длинное")
    c=connect(); x=c.execute("SELECT id FROM users WHERE username=?",(username.lower(),)).fetchone()
    if not x: c.close(); raise HTTPException(404,"Пользователь не найден")
    cur=c.execute("INSERT INTO messages(sender,receiver,body,created,reply_to) VALUES(?,?,?,?,?)",(u["id"],x["id"],body,now(),d.get("reply_to")))
    c.commit(); mid=cur.lastrowid; row=dict(c.execute("SELECT * FROM messages WHERE id=?",(mid,)).fetchone()); c.close(); return row
@app.patch("/api/messages/{mid}")
async def edit_message(mid:int,req:Request):
    u=current(req); d=await req.json(); body=str(d.get("body","")).strip()
    c=connect(); m=c.execute("SELECT * FROM messages WHERE id=? AND sender=? AND deleted=0",(mid,u["id"])).fetchone()
    if not m: c.close(); raise HTTPException(404,"Сообщение не найдено")
    c.execute("UPDATE messages SET body=?,edited=1 WHERE id=?",(body[:4000],mid)); c.commit(); c.close(); return {"ok":True}
@app.delete("/api/messages/{mid}")
def delete_message(mid:int,req:Request):
    u=current(req); c=connect(); c.execute("UPDATE messages SET deleted=1,body='Сообщение удалено' WHERE id=? AND sender=?",(mid,u["id"])); c.commit(); c.close(); return {"ok":True}
@app.post("/api/messages/{mid}/pin")
def pin_message(mid:int,req:Request):
    u=current(req); c=connect(); m=c.execute("SELECT * FROM messages WHERE id=? AND (sender=? OR receiver=?)",(mid,u["id"],u["id"])).fetchone()
    if not m: c.close(); raise HTTPException(404,"Сообщение не найдено")
    c.execute("UPDATE messages SET pinned=1-pinned WHERE id=?",(mid,)); c.commit(); c.close(); return {"ok":True}

@app.get("/api/gifts")
def gifts(): return GIFTS
@app.get("/api/inventory")
def inventory(req:Request):
    u=current(req); c=connect(); rows=c.execute("SELECT gifts.*,users.username sender_name FROM gifts JOIN users ON users.id=gifts.sender WHERE receiver=? ORDER BY gifts.id DESC",(u["id"],)).fetchall(); c.close()
    return [dict(x) for x in rows]
@app.post("/api/gifts/buy/{gift_key}")
def buy_gift(gift_key:str,req:Request):
    u=current(req); g=next((x for x in GIFTS if x["id"]==gift_key),None)
    if not g: raise HTTPException(404,"Подарок не найден")
    c=connect()
    if u["loomi"]<g["cost"]: c.close(); raise HTTPException(400,"Недостаточно Loomi")
    c.execute("UPDATE users SET loomi=loomi-? WHERE id=?",(g["cost"],u["id"]))
    c.execute("INSERT INTO gifts(gift_key,sender,receiver,created) VALUES(?,?,?,?)",(gift_key,u["id"],u["id"],now()))
    if g["cost"]: c.execute("INSERT INTO transactions(user_id,kind,amount,note,created) VALUES(?,?,?,?,?)",(u["id"],"purchase",-g["cost"],g["name"],now()))
    c.commit(); c.close(); return {"user":user_row(u["id"])}
@app.post("/api/gifts/send")
async def send_gift(req:Request):
    u=current(req); d=await req.json(); g=next((x for x in GIFTS if x["id"]==d.get("gift")),None)
    if not g or g["id"]=="free": raise HTTPException(400,"Этот подарок нельзя отправить")
    c=connect(); to=c.execute("SELECT id FROM users WHERE username=?",(str(d.get("to","")).lower(),)).fetchone()
    if not to: c.close(); raise HTTPException(404,"Получатель не найден")
    if u["loomi"]<g["cost"]: c.close(); raise HTTPException(400,"Недостаточно Loomi")
    c.execute("UPDATE users SET loomi=loomi-? WHERE id=?",(g["cost"],u["id"]))
    c.execute("INSERT INTO gifts(gift_key,sender,receiver,created) VALUES(?,?,?,?)",(g["id"],u["id"],to["id"],now()))
    c.execute("INSERT INTO transactions(user_id,kind,amount,note,created) VALUES(?,?,?,?,?)",(u["id"],"gift_sent",-g["cost"],f"{g['name']} → {d['to']}",now()))
    c.commit(); c.close(); return {"user":user_row(u["id"])}
@app.post("/api/transfer")
async def transfer(req:Request):
    u=current(req); d=await req.json(); amount=int(d.get("amount",0)); to_name=str(d.get("to","")).lower()
    if amount<=0 or amount>1000000: raise HTTPException(400,"Некорректная сумма")
    c=connect(); to=c.execute("SELECT id FROM users WHERE username=?",(to_name,)).fetchone()
    if not to or to["id"]==u["id"]: c.close(); raise HTTPException(404,"Получатель не найден")
    if u["loomi"]<amount: c.close(); raise HTTPException(400,"Недостаточно Loomi")
    c.execute("UPDATE users SET loomi=loomi-? WHERE id=?",(amount,u["id"]))
    c.execute("UPDATE users SET loomi=loomi+? WHERE id=?",(amount,to["id"]))
    c.execute("INSERT INTO transactions(user_id,kind,amount,note,created) VALUES(?,?,?,?,?)",(u["id"],"transfer_out",-amount,"Перевод @"+to_name,now()))
    c.execute("INSERT INTO transactions(user_id,kind,amount,note,created) VALUES(?,?,?,?,?)",(to["id"],"transfer_in",amount,"Перевод от @"+u["username"],now()))
    c.commit(); c.close(); return {"user":user_row(u["id"])}
@app.get("/api/transactions")
def transactions(req:Request):
    u=current(req); c=connect(); rows=c.execute("SELECT * FROM transactions WHERE user_id=? ORDER BY id DESC LIMIT 100",(u["id"],)).fetchall(); c.close(); return [dict(x) for x in rows]

@app.get("/api/admin/overview")
def admin_overview(req:Request):
    u=current(req); require_admin(u); c=connect()
    result={"users":c.execute("SELECT COUNT(*) n FROM users").fetchone()["n"],"messages":c.execute("SELECT COUNT(*) n FROM messages").fetchone()["n"],"gifts":c.execute("SELECT COUNT(*) n FROM gifts").fetchone()["n"],"transactions":c.execute("SELECT COUNT(*) n FROM transactions").fetchone()["n"]}
    result["accounts"]=[dict(x) for x in c.execute("SELECT id,username,display_name,loomi,stars,role,created FROM users ORDER BY id DESC")]
    result["ledger"]=[dict(x) for x in c.execute("SELECT transactions.*,users.username FROM transactions JOIN users ON users.id=transactions.user_id ORDER BY transactions.id DESC LIMIT 100")]
    c.close(); return result
@app.post("/api/admin/grant")
async def admin_grant(req:Request):
    u=current(req); require_admin(u); d=await req.json(); target=str(d.get("username",u["username"])).lower(); kind=d.get("kind"); amount=int(d.get("amount",0))
    if amount <= 0 or amount > 1000000:
        raise HTTPException(400,"Количество должно быть от 1 до 1 000 000")
    c=connect(); x=c.execute("SELECT id FROM users WHERE username=?",(target,)).fetchone()
    if not x: c.close(); raise HTTPException(404,"Аккаунт не найден")
    if kind=="loomi":
        c.execute("UPDATE users SET loomi=loomi+? WHERE id=?",(amount,x["id"]))
        c.execute("INSERT INTO transactions(user_id,kind,amount,note,created) VALUES(?,?,?,?,?)",(x["id"],"admin_grant",amount,"Выдача администратором",now()))
    elif kind=="stars": c.execute("UPDATE users SET stars=stars+? WHERE id=?",(amount,x["id"]))
    elif kind=="gift":
        if d.get("gift") not in [g["id"] for g in GIFTS]: c.close(); raise HTTPException(400,"Неизвестный подарок")
        c.execute("INSERT INTO gifts(gift_key,sender,receiver,created) VALUES(?,?,?,?)",(d["gift"],u["id"],x["id"],now()))
    else: c.close(); raise HTTPException(400,"Неизвестный тип выдачи")
    c.commit(); c.close(); return {"user":user_row(x["id"])}
