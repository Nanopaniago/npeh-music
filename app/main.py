import asyncio
import hashlib
import hmac
import logging
import mimetypes
import os
import subprocess
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Body, FastAPI, HTTPException, Request, Response, WebSocket
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from . import canvas as canvasgen
from . import artistinfo, load, users, catalog, charts, discover, recognize, releases, downloader, duplicates, lyrics, radio, scanner, sources, system
from .remote import hub
from . import settings as app_settings
from .config import COVERS_DIR, DATA_DIR, MUSIC_DIR, SCAN_ON_START, SECRET_KEY
from .db import CURRENT_UID, get_conn, init_db, row, rows
from .db import get_flag, set_flag
from .db import maintenance as db_maintenance

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
STATIC = Path(__file__).parent / "static"
COOKIE = "npeh_session"


async def auto_scan_loop():
    """Volta a ler a pasta de música de X em X minutos (configurável)."""
    while True:
        await asyncio.sleep(60)
        try:
            mins = app_settings.get_all()["auto_scan_min"]
            if mins and not load.busy() and not scanner.state["running"] and time.time() - (scanner.state["last_run"] or 0) >= mins * 60:
                await asyncio.to_thread(scanner.scan)
        except Exception:  # noqa
            logging.getLogger("auto_scan").exception("falhou")


async def playlist_sync_loop():
    """Verifica as playlists sincronizadas de X em X horas (Configurações)."""
    await asyncio.sleep(30)
    while True:
        try:
            # prioridade 3: só verifica as playlists monitorizadas com a fila de downloads vazia
            if not load.busy():
                for sid in await asyncio.to_thread(sources.due_sources):
                    sources.start_sync(sid, auto=True)
        except Exception:  # noqa
            logging.getLogger("sources").exception("falhou")
        await asyncio.sleep(300)


async def releases_loop():
    """Novos lançamentos dos artistas da biblioteca: verifica 2 minutos depois de arrancar e depois de 12 em 12 h."""
    await asyncio.sleep(120)
    while True:
        try:
            if app_settings.get_all()["rel_notify"] and not load.busy() and releases.loop_once_due():
                await asyncio.to_thread(releases.check)
        except Exception:  # noqa
            logging.getLogger("releases").exception("falhou")
        await asyncio.sleep(1800)


async def maintenance_loop():
    await asyncio.sleep(600)
    while True:
        try:
            if not load.busy():
                await asyncio.to_thread(db_maintenance)
                await asyncio.to_thread(canvasgen.prune)
        except Exception:  # noqa
            logging.getLogger("maintenance").exception("falhou")
        await asyncio.sleep(86400)


def _after_job(job_id: int):
    sources.relink()                       # faixas novas entram nas playlists sincronizadas
    if not app_settings.get_all()["canvas_auto"]:
        return
    # vídeos curtos só para as faixas deste download
    keys = {r["key"] for r in rows("SELECT key FROM dl_items WHERE job_id=? AND status='done'", (job_id,))}
    ids = set()
    if keys:
        lib = sources._library_map()
        ids = {tid for k in keys for tid, _ in lib.get(k, [])[:1]}
    else:                                  # links colados: faixas que entraram depois de o download começar
        job = row("SELECT created_at FROM jobs WHERE id=?", (job_id,))
        if job:
            ids = {r["id"] for r in rows("SELECT id FROM tracks WHERE added_at >= ?", (job["created_at"],))}
    for tid in ids:
        canvasgen.request(tid, 5)


@asynccontextmanager
async def lifespan(app):
    migrated = init_db()
    users.init()
    releases.init()
    recognize.init()
    artistinfo.init()
    downloader.AFTER_JOB.append(_after_job)
    from . import edges
    edges.start_background()
    if get_flag("repair_ids_v1") is None:
        # reparação única: a biblioteca foi relida do zero (disco desligado) e os números das músicas mudaram.
        # vídeos curtos com o número antigo são apagados e os telemóveis esquecem capas/filas guardadas.
        removed = await asyncio.to_thread(canvasgen.prune)
        set_flag("lib_epoch", int(time.time()))
        set_flag("repair_ids_v1", removed)
    canvasgen.start()
    tasks = [asyncio.create_task(downloader.worker()), asyncio.create_task(auto_scan_loop()),
             asyncio.create_task(playlist_sync_loop()), asyncio.create_task(releases_loop()),
             asyncio.create_task(maintenance_loop())]
    if SCAN_ON_START or "genre" in migrated:
        # depois de atualizar de uma versão sem géneros, relê as etiquetas de tudo (uma vez)
        tasks.append(asyncio.create_task(asyncio.to_thread(scanner.scan, "genre" in migrated)))
    yield
    for t in tasks:
        t.cancel()


app = FastAPI(title="Pobrefy", lifespan=lifespan, docs_url=None, redoc_url=None)


# ---------------------------------------------------------------- auth (vários utilizadores)
ADMIN_ONLY = ("/api/users", "/api/settings", "/api/library/duplicates/remove", "/api/library/trash/empty",
              "/api/system", "/api/downloads/archive", "/api/canvas/generate-all", "/api/lyrics/prefetch", "/api/scan")
SEC_HEADERS = {"X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin", "X-Frame-Options": "SAMEORIGIN",
               "Permissions-Policy": "microphone=(self), camera=(), geolocation=()"}
_fails: dict[str, list[float]] = {}       # tentativas de login falhadas por IP (anti força bruta)


def _client_ip(request) -> str:
    return request.headers.get("cf-connecting-ip") or (request.client.host if request.client else "?")


def _secure(request) -> bool:
    return request.headers.get("x-forwarded-proto", request.url.scheme) == "https"


@app.middleware("http")
async def headers_mw(request: Request, call_next):
    resp = await call_next(request)
    for k, v in SEC_HEADERS.items():
        resp.headers.setdefault(k, v)
    if request.url.path.startswith("/static/") and resp.status_code == 200:
        # os ficheiros levam ?v=… quando mudam: o browser pode guardá-los uma semana
        resp.headers["Cache-Control"] = "public, max-age=604800"
    return resp


@app.middleware("http")
async def auth_mw(request: Request, call_next):
    p = request.url.path
    if not p.startswith("/api/") or p in ("/api/login", "/api/me", "/api/ws"):
        return await call_next(request)
    u = await asyncio.to_thread(users.from_token, request.cookies.get(COOKIE))
    if not u:
        return JSONResponse({"detail": "login necessário"}, status_code=401)
    if request.method != "GET" and any(p == x or p.startswith(x + "/") for x in ADMIN_ONLY) and not u["is_admin"] \
            and not p.startswith(f"/api/users/{u['id']}"):
        return JSONResponse({"detail": "Só o administrador pode fazer isto."}, status_code=403)
    request.state.user = u
    token = CURRENT_UID.set(u["id"])
    try:
        return await call_next(request)
    finally:
        CURRENT_UID.reset(token)


@app.get("/api/me")
def me(request: Request):
    u = users.from_token(request.cookies.get(COOKIE))
    return {"authed": bool(u), "auth_enabled": users.auth_enabled(), "user": u, "lib_epoch": get_flag("lib_epoch")}


@app.post("/api/login")
async def login(request: Request, response: Response, password: str = Body(..., max_length=200),
                username: str = Body("", max_length=64)):
    ip, now = _client_ip(request), time.time()
    recent = [t for t in _fails.get(ip, []) if now - t < 900]
    if len(recent) >= 8:
        raise HTTPException(429, "Demasiadas tentativas. Espera 15 minutos.")
    u = await asyncio.to_thread(users.login, username, password)
    if not u:
        _fails[ip] = recent + [now]
        if len(_fails) > 5000:
            _fails.clear()
        await asyncio.sleep(1)
        raise HTTPException(401, "Utilizador ou palavra-passe errados")
    _fails.pop(ip, None)
    response.set_cookie(COOKIE, users.make_token(u), max_age=users.TOKEN_DAYS * 86400, httponly=True,
                        samesite="lax", secure=_secure(request))
    return {"ok": True, "user": users.public(u)}


# ---------------------------------------------------------------- utilizadores
@app.get("/api/users")
def list_users(request: Request):
    if not request.state.user["is_admin"]:
        return [request.state.user]
    return users.listing()


@app.post("/api/users")
def create_user(data: dict = Body(...)):
    try:
        return users.create(data.get("username"), data.get("name"), data.get("password"), data.get("is_admin"))
    except users.UserError as e:
        raise HTTPException(400, str(e))


@app.patch("/api/users/{uid}")
def update_user(uid: int, request: Request, data: dict = Body(...)):
    me_ = request.state.user
    if uid != me_["id"] and not me_["is_admin"]:
        raise HTTPException(403, "Só o administrador pode alterar outras contas.")
    try:
        return users.update(uid, data, by_admin=me_["is_admin"] and uid != me_["id"])
    except users.UserError as e:
        raise HTTPException(400, str(e))


@app.delete("/api/users/{uid}")
def delete_user(uid: int, request: Request):
    if not request.state.user["is_admin"] or uid == request.state.user["id"]:
        raise HTTPException(403, "Não podes apagar esta conta.")
    try:
        users.delete(uid)
    except users.UserError as e:
        raise HTTPException(400, str(e))
    return {"ok": True}


@app.post("/api/logout")
def logout(response: Response):
    response.delete_cookie(COOKIE)
    return {"ok": True}


# ---------------------------------------------------------------- helpers
TRACK_SELECT = """
SELECT t.id, t.title, t.artist, t.artist_id, t.album_id, t.track_no, t.disc_no, t.duration, t.added_at,
       t.release_date, t.genre_group, t.lead, t.tail,
       al.title AS album, al.cover IS NOT NULL AS has_cover, ar.name AS album_artist,
       (SELECT 1 FROM likes l WHERE l.track_id=t.id AND l.user_id=uid()) IS NOT NULL AS liked
FROM tracks t
LEFT JOIN albums al ON al.id=t.album_id
LEFT JOIN artists ar ON ar.id=al.artist_id
"""

ALBUM_SELECT = """
SELECT al.id, al.title, al.year, al.release_date, al.artist_id, ar.name AS artist, al.cover IS NOT NULL AS has_cover, al.added_at,
       (SELECT COUNT(*) FROM tracks t WHERE t.album_id=al.id) AS track_count,
       (SELECT SUM(duration) FROM tracks t WHERE t.album_id=al.id) AS duration
FROM albums al JOIN artists ar ON ar.id=al.artist_id
"""


def _fix(items):
    for i in items:
        for k in ("has_cover", "liked"):
            if k in i:
                i[k] = bool(i[k])
    return items


def tracks_q(where="", params=(), order="", limit=None):
    sql = TRACK_SELECT + (f" WHERE {where}" if where else "") + (f" ORDER BY {order}" if order else "")
    if limit:
        sql += f" LIMIT {int(limit)}"
    return _fix(rows(sql, params))


def albums_q(where="", params=(), order="al.title COLLATE NOCASE", limit=None):
    sql = ALBUM_SELECT + (f" WHERE {where}" if where else "") + f" ORDER BY {order}"
    if limit:
        sql += f" LIMIT {int(limit)}"
    return _fix(rows(sql, params))


REL_AL = "COALESCE(al.release_date, al.year, '') DESC"
REL_T = "COALESCE(t.release_date, al.release_date, al.year, '') DESC"


def artist_cover_sql():
    return "(SELECT al.id FROM albums al WHERE al.artist_id=a.id AND al.cover IS NOT NULL ORDER BY COALESCE(al.release_date, al.year, '') DESC LIMIT 1)"


# ---------------------------------------------------------------- library
@app.get("/api/home")
def home():
    recent_albums = albums_q(order="al.added_at DESC, al.id DESC", limit=12)
    recently_played = tracks_q(
        "t.id IN (SELECT track_id FROM plays WHERE user_id=uid() GROUP BY track_id ORDER BY MAX(played_at) DESC LIMIT 12)")
    order = {r["track_id"]: i for i, r in enumerate(rows(
        "SELECT track_id FROM plays WHERE user_id=uid() GROUP BY track_id ORDER BY MAX(played_at) DESC LIMIT 12"))}
    recently_played.sort(key=lambda t: order.get(t["id"], 99))
    top = tracks_q("t.id IN (SELECT track_id FROM plays WHERE user_id=uid() AND played_at > strftime('%s','now') - 2592000 "
                   "GROUP BY track_id ORDER BY COUNT(*) DESC LIMIT 10)")
    artists = rows(f"""SELECT a.id, a.name, {artist_cover_sql()} AS cover_album,
                       (SELECT COUNT(*) FROM plays p JOIN tracks t ON t.id=p.track_id WHERE t.artist_id=a.id AND p.user_id=uid()) AS plays
                       FROM artists a WHERE EXISTS (SELECT 1 FROM albums al WHERE al.artist_id=a.id)
                       ORDER BY plays DESC, a.name LIMIT 10""")
    stats = row("""SELECT (SELECT COUNT(*) FROM tracks) AS tracks, (SELECT COUNT(*) FROM albums) AS albums,
                   (SELECT COUNT(*) FROM artists) AS artists, (SELECT COALESCE(SUM(duration),0) FROM tracks) AS duration""")
    new_releases = albums_q("al.release_date IS NOT NULL", order=f"{REL_AL}, al.id DESC", limit=12)
    return {"recent_albums": recent_albums, "recently_played": recently_played, "top_tracks": top,
            "artists": artists, "playlists": list_playlists(), "stats": stats, "new_releases": new_releases,
            "genres": catalog.genres_summary()[:12]}


@app.get("/api/albums")
def list_albums(sort: str = "title"):
    order = {"title": "al.title COLLATE NOCASE", "recent": "al.added_at DESC, al.id DESC",
             "artist": "ar.name COLLATE NOCASE, al.year", "year": REL_AL, "release": REL_AL}.get(sort, "al.title COLLATE NOCASE")
    return albums_q(order=order)


@app.get("/api/albums/{album_id}")
def get_album(album_id: int):
    al = albums_q("al.id=?", (album_id,))
    if not al:
        raise HTTPException(404)
    album = al[0]
    album["tracks"] = tracks_q("t.album_id=?", (album_id,),
                               "COALESCE(t.disc_no,1), COALESCE(t.track_no,999), t.title")
    album["more"] = albums_q("al.artist_id=? AND al.id<>?", (album["artist_id"], album_id), limit=8)
    return album


@app.get("/api/artists")
def list_artists():
    return rows(f"""SELECT a.id, a.name, {artist_cover_sql()} AS cover_album,
                    (SELECT COUNT(*) FROM tracks t WHERE t.artist_id=a.id) AS track_count
                    FROM artists a
                    WHERE EXISTS (SELECT 1 FROM tracks t WHERE t.artist_id=a.id)
                       OR EXISTS (SELECT 1 FROM albums al WHERE al.artist_id=a.id)
                    ORDER BY a.name COLLATE NOCASE""")


@app.get("/api/artists/{artist_id}")
def get_artist(artist_id: int):
    a = row(f"SELECT a.id, a.name, {artist_cover_sql()} AS cover_album FROM artists a WHERE a.id=?", (artist_id,))
    if not a:
        raise HTTPException(404)
    name_like = f"%{a['name']}%"
    a["top_tracks"] = tracks_q(
        "t.artist_id=? OR al.artist_id=? OR t.artist LIKE ?", (artist_id, artist_id, name_like),
        "(SELECT COUNT(*) FROM plays p WHERE p.track_id=t.id AND p.user_id=uid()) DESC, (SELECT COUNT(*) FROM plays p WHERE p.track_id=t.id) DESC, t.added_at DESC", limit=6)
    a["plays"] = row("""SELECT COUNT(*) c FROM plays p JOIN tracks t ON t.id=p.track_id
                        WHERE p.user_id=uid() AND (t.artist_id=? OR t.artist LIKE ?)""", (artist_id, name_like))["c"]
    a["albums"] = albums_q("al.artist_id=?", (artist_id,), f"{REL_AL}, al.title")
    # lançamentos mais recentes primeiro: o último lançamento em destaque e as músicas mais novas
    a["latest"] = a["albums"][0] if a["albums"] else None
    a["recent_tracks"] = tracks_q("t.artist_id=? OR al.artist_id=? OR t.artist LIKE ?", (artist_id, artist_id, name_like),
                                  f"{REL_T}, t.added_at DESC", limit=10)
    a["genres"] = [r["g"] for r in rows("""SELECT genre_group g, COUNT(*) n FROM tracks WHERE artist_id=? AND genre_group IS NOT NULL
                                            GROUP BY g ORDER BY n DESC LIMIT 3""", (artist_id,))]
    a["appears_on"] = albums_q(
        "al.artist_id<>? AND al.id IN (SELECT album_id FROM tracks WHERE artist_id=? OR artist LIKE ?)",
        (artist_id, artist_id, name_like), limit=12)
    a["track_count"] = row("SELECT COUNT(*) c FROM tracks t LEFT JOIN albums al ON al.id=t.album_id "
                           "WHERE t.artist_id=? OR al.artist_id=?", (artist_id, artist_id))["c"]
    return a


@app.get("/api/stats/summary")
def stats_summary():
    """Números para os widgets do início."""
    now = int(time.time())
    day0 = now - (now % 86400)
    today = row("SELECT COUNT(*) c FROM plays WHERE user_id=uid() AND played_at>=?", (day0,))["c"]
    week = rows("SELECT date(played_at,'unixepoch') d, COUNT(*) n, SUM(COALESCE(t.duration,180)) s FROM plays p "
                "JOIN tracks t ON t.id=p.track_id WHERE p.user_id=uid() AND played_at>=? GROUP BY d ORDER BY d", (now - 7 * 86400,))
    minutes = int(sum(r["s"] or 0 for r in week) / 60)
    g = row("""SELECT COALESCE(t.genre_group,'Outros') g, COUNT(*) n FROM plays p JOIN tracks t ON t.id=p.track_id
               WHERE p.user_id=uid() AND played_at>=? GROUP BY g ORDER BY n DESC LIMIT 1""", (now - 30 * 86400,))
    ar = row(f"""SELECT a.id, a.name, {artist_cover_sql()} AS cover_album, COUNT(*) n FROM plays p JOIN tracks t ON t.id=p.track_id
                 JOIN artists a ON a.id=t.artist_id WHERE p.user_id=uid() AND played_at>=? GROUP BY a.id ORDER BY n DESC LIMIT 1""", (now - 30 * 86400,))
    lib = row("SELECT COUNT(*) c, COALESCE(SUM(duration),0) d FROM tracks")
    days = {r["d"]: r["n"] for r in week}
    spark = [days.get(time.strftime("%Y-%m-%d", time.gmtime(now - i * 86400)), 0) for i in range(6, -1, -1)]
    return {"today": today, "minutes_week": minutes, "top_genre": g, "top_artist": ar,
            "library": lib["c"], "library_hours": int((lib["d"] or 0) / 3600), "spark": spark}


@app.get("/api/artists/{artist_id}/info")
async def artist_info(artist_id: int):
    """Resumo da história (Wikipédia) e foto (Deezer)."""
    a = row("SELECT name FROM artists WHERE id=?", (artist_id,))
    if not a:
        raise HTTPException(404)
    return await asyncio.to_thread(artistinfo.get, artist_id, a["name"])


@app.get("/api/artists/{artist_id}/tracks")
def artist_all_tracks(artist_id: int):
    a = row("SELECT name FROM artists WHERE id=?", (artist_id,))
    if not a:
        raise HTTPException(404)
    return tracks_q("t.artist_id=? OR al.artist_id=? OR t.artist LIKE ?", (artist_id, artist_id, f"%{a['name']}%"),
                    f"{REL_T}, al.title, COALESCE(t.disc_no,1), t.track_no")


@app.get("/api/artists/{artist_id}/releases")
async def artist_releases(artist_id: int):
    """Últimos lançamentos do artista (Deezer), mesmo os que ainda não estão na biblioteca."""
    a = row("SELECT name FROM artists WHERE id=?", (artist_id,))
    if not a:
        raise HTTPException(404)
    try:
        return await asyncio.to_thread(discover.latest_releases, a["name"])
    except Exception as e:  # noqa
        return {"artist": None, "releases": [], "error": str(e)}


@app.post("/api/tracks/by-ids")
def tracks_by_ids(ids: list[int] = Body(..., embed=True)):
    ids = [int(i) for i in ids][:500]
    if not ids:
        return []
    found = {t["id"]: t for t in tracks_q(f"t.id IN ({','.join('?' * len(ids))})", tuple(ids))}
    return [found[i] for i in ids if i in found]


# ---------------------------------------------------------------- identificar música (microfone)
@app.post("/api/recognize")
async def recognize_song(request: Request):
    if int(request.headers.get("content-length") or 0) > 6_000_000:
        raise HTTPException(413, "Gravação demasiado grande")
    raw = await request.body()
    if len(raw) < 2000:
        raise HTTPException(400, "Gravação demasiado curta")
    if len(raw) > 6_000_000:
        raise HTTPException(413, "Gravação demasiado grande")
    try:
        return await recognize.identify(raw)
    except Exception as e:  # noqa
        logging.getLogger("recognize").warning("falhou: %s", e)
        raise HTTPException(502, f"Não foi possível identificar ({e})")


@app.get("/api/recognize/history")
def recognize_history():
    return recognize.history()


# ---------------------------------------------------------------- top 100 global
@app.get("/api/charts/global")
async def chart_global(refresh: int = 0):
    try:
        return await asyncio.to_thread(charts.get, bool(refresh))
    except Exception as e:  # noqa
        raise HTTPException(502, f"Não foi possível obter o Top 100 Global ({e})")


# ---------------------------------------------------------------- novos lançamentos
@app.get("/api/releases")
def list_releases():
    return {"items": releases.listing(), "state": releases.state}


@app.post("/api/releases/check")
def check_releases():
    releases.start_check()
    return {"ok": True}


@app.post("/api/releases/{rid}/download")
async def download_release(rid: int):
    try:
        return await asyncio.to_thread(releases.queue, rid)
    except Exception as e:  # noqa
        raise HTTPException(502, f"Não foi possível obter o lançamento ({e})")


@app.post("/api/releases/{rid}/dismiss")
def dismiss_release(rid: int):
    releases.dismiss(rid)
    return {"ok": True}


# ---------------------------------------------------------------- géneros
@app.get("/api/genres")
def list_genres():
    return catalog.genres_summary()


@app.get("/api/genres/{name}")
def get_genre(name: str):
    where = "COALESCE(t.genre_group, ?)=?"
    p = (catalog.OTHER, name)
    tracks = tracks_q(where, p, f"{REL_T}, t.added_at DESC", limit=3000)
    if not tracks:
        raise HTTPException(404)
    artists = rows(f"""SELECT a.id, a.name, {artist_cover_sql()} AS cover_album, COUNT(*) AS n
                       FROM tracks t JOIN artists a ON a.id=t.artist_id
                       WHERE COALESCE(t.genre_group, ?)=? GROUP BY a.id ORDER BY n DESC, a.name LIMIT 30""", p)
    albums = albums_q(f"al.id IN (SELECT album_id FROM tracks t WHERE {where})", p, f"{REL_AL}, al.id DESC", limit=24)
    return {"name": name, "tracks": tracks, "artists": artists, "albums": albums, "track_count": len(tracks)}


@app.get("/api/tracks")
def list_tracks(limit: int = 500, offset: int = 0, sort: str = "recent"):
    order = {"recent": "t.added_at DESC, t.id DESC", "title": "t.title COLLATE NOCASE",
             "artist": "t.artist COLLATE NOCASE, al.title, t.track_no"}.get(sort, "t.added_at DESC")
    return tracks_q(order=f"{order} LIMIT {int(limit)} OFFSET {int(offset)}")


@app.get("/api/search")
def search(q: str):
    q = q.strip()
    if not q:
        return {"tracks": [], "albums": [], "artists": [], "playlists": []}
    return _search(q, f"%{q}%")


def _search(q, like):
    tracks = _fix(rows(TRACK_SELECT + " WHERE t.title LIKE ? OR t.artist LIKE ? OR al.title LIKE ? "
                       "ORDER BY CASE WHEN t.title LIKE ? THEN 0 ELSE 1 END, t.title LIMIT 30",
                       (like, like, like, like)))
    return {
        "tracks": tracks,
        "albums": albums_q("al.title LIKE ? OR ar.name LIKE ?", (like, like), limit=12),
        "artists": rows(f"SELECT a.id, a.name, {artist_cover_sql()} AS cover_album FROM artists a "
                        "WHERE a.name LIKE ? ORDER BY a.name LIMIT 12", (like,)),
        "playlists": [p for p in list_playlists() if q.lower() in p["name"].lower()],
    }


# ---------------------------------------------------------------- likes & plays
@app.get("/api/liked")
def liked():
    return tracks_q("t.id IN (SELECT track_id FROM likes WHERE user_id=uid())",
                    order="(SELECT liked_at FROM likes WHERE track_id=t.id AND user_id=uid()) DESC")


@app.put("/api/likes/{track_id}")
def like(track_id: int):
    c = get_conn()
    c.execute("INSERT OR IGNORE INTO likes(user_id, track_id) VALUES (uid(), ?)", (track_id,))
    c.commit()
    return {"liked": True}


@app.delete("/api/likes/{track_id}")
def unlike(track_id: int):
    c = get_conn()
    c.execute("DELETE FROM likes WHERE track_id=? AND user_id=uid()", (track_id,))
    c.commit()
    return {"liked": False}


@app.post("/api/plays/{track_id}")
def played(track_id: int):
    c = get_conn()
    c.execute("INSERT INTO plays(track_id, user_id) SELECT id, uid() FROM tracks WHERE id=?", (track_id,))
    c.commit()
    return {"ok": True}


# ---------------------------------------------------------------- playlists
def _own(pid: int):
    """A playlist tem de ser do utilizador atual (cada conta só mexe nas suas)."""
    if not row("SELECT 1 AS ok FROM playlists WHERE id=? AND owner_id=uid()", (pid,)):
        raise HTTPException(404, "Playlist não encontrada")


def _own_source(sid: int):
    if not row("SELECT 1 AS ok FROM pl_sources s JOIN playlists p ON p.id=s.playlist_id WHERE s.id=? AND p.owner_id=uid()", (sid,)):
        raise HTTPException(404, "Playlist não encontrada")


def list_playlists(only: int | None = None):
    pls = rows("""SELECT p.id, p.name, p.description, p.updated_at,
                  (SELECT COUNT(*) FROM playlist_tracks pt WHERE pt.playlist_id=p.id) AS track_count,
                  (SELECT kind FROM pl_sources s WHERE s.playlist_id=p.id) AS synced
                  FROM playlists p WHERE p.owner_id=uid() AND (? IS NULL OR p.id=?) ORDER BY p.updated_at DESC""", (only, only))
    for p in pls:
        p["covers"] = [r["album_id"] for r in rows(
            """SELECT DISTINCT t.album_id FROM playlist_tracks pt JOIN tracks t ON t.id=pt.track_id
               JOIN albums al ON al.id=t.album_id WHERE pt.playlist_id=? AND al.cover IS NOT NULL
               ORDER BY pt.position LIMIT 4""", (p["id"],))]
    return pls


@app.get("/api/playlists")
def get_playlists():
    return list_playlists()


@app.post("/api/playlists")
def create_playlist(name: str = Body("Nova playlist", embed=True)):
    c = get_conn()
    cur = c.execute("INSERT INTO playlists(name, owner_id) VALUES (?, uid())", (name.strip() or "Nova playlist",))
    c.commit()
    return get_playlist(cur.lastrowid)


@app.get("/api/playlists/{pid}")
def get_playlist(pid: int):
    p = next(iter(list_playlists(pid)), None)
    if not p:
        raise HTTPException(404)
    items = _fix(rows(TRACK_SELECT.replace("SELECT t.id,", "SELECT pt.id AS entry_id, pt.added_at AS entry_added, t.id,")
                      + " JOIN playlist_tracks pt ON pt.track_id=t.id WHERE pt.playlist_id=? ORDER BY pt.position",
                      (pid,)))
    p["tracks"] = items
    p["duration"] = sum(t["duration"] or 0 for t in items)
    p["source"] = sources.info(pid)
    return p


@app.post("/api/playlists/import")
def import_playlist(url: str = Body(..., embed=True)):
    """Cria (ou volta a sincronizar) uma playlist a partir de um link do Spotify ou do Deezer."""
    try:
        pid, created = sources.import_url(url)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return {"playlist_id": pid, "created": created}


@app.post("/api/playlists/{pid}/sync")
def sync_playlist(pid: int):
    _own(pid)
    s = sources.info(pid)
    if not s:
        raise HTTPException(404, "Esta playlist não está sincronizada")
    sources.start_sync(s["id"])
    return {"ok": True}


@app.get("/api/sources")
def list_sources():
    return sources.dashboard()


@app.patch("/api/sources/{sid}")
def patch_source(sid: int, data: dict = Body(...)):
    _own_source(sid)
    try:
        sources.update(sid, data)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return {"ok": True}


@app.post("/api/sources/{sid}/sync")
def sync_source(sid: int):
    _own_source(sid)
    sources.start_sync(sid)
    return {"ok": True}


@app.post("/api/sources/sync-all")
def sync_all_sources():
    ids = [r["id"] for r in rows("SELECT s.id FROM pl_sources s JOIN playlists p ON p.id=s.playlist_id WHERE s.enabled=1 AND p.owner_id=uid()")]
    for i in ids:
        sources.start_sync(i)
    return {"ok": True, "count": len(ids)}


@app.patch("/api/playlists/{pid}/source")
def toggle_source(pid: int, enabled: bool = Body(..., embed=True)):
    _own(pid)
    c = get_conn()
    c.execute("UPDATE pl_sources SET enabled=? WHERE playlist_id=?", (int(enabled), pid))
    c.commit()
    return {"ok": True}


@app.delete("/api/playlists/{pid}/source")
def unlink_source(pid: int):
    """Deixa de sincronizar: a playlist fica como uma playlist normal."""
    _own(pid)
    c = get_conn()
    c.execute("DELETE FROM pl_sources WHERE playlist_id=?", (pid,))
    c.commit()
    return {"ok": True}


@app.patch("/api/playlists/{pid}")
def update_playlist(pid: int, data: dict = Body(...)):
    c = get_conn()
    for field in ("name", "description"):
        if field in data:
            c.execute(f"UPDATE playlists SET {field}=?, updated_at=strftime('%s','now') WHERE id=? AND owner_id=uid()",
                      (str(data[field])[:200], pid))
    c.commit()
    return get_playlist(pid)


@app.delete("/api/playlists/{pid}")
def delete_playlist(pid: int):
    _own(pid)
    c = get_conn()
    c.execute("DELETE FROM playlist_tracks WHERE playlist_id=?", (pid,))
    c.execute("DELETE FROM pl_sources WHERE playlist_id=?", (pid,))
    c.execute("DELETE FROM playlists WHERE id=? AND owner_id=uid()", (pid,))
    c.commit()
    return {"ok": True}


@app.post("/api/playlists/{pid}/tracks")
def add_to_playlist(pid: int, track_ids: list[int] = Body(..., embed=True)):
    track_ids = track_ids[:2000]
    c = get_conn()
    if not c.execute("SELECT 1 FROM playlists WHERE id=? AND owner_id=uid()", (pid,)).fetchone():
        raise HTTPException(404)
    pos = c.execute("SELECT COALESCE(MAX(position),0) FROM playlist_tracks WHERE playlist_id=?", (pid,)).fetchone()[0]
    have = {r[0] for r in c.execute("SELECT track_id FROM playlist_tracks WHERE playlist_id=?", (pid,))}
    added = 0
    for tid in dict.fromkeys(track_ids):          # sem repetidos (nem no pedido, nem na playlist)
        if tid in have:
            continue
        pos += 1
        added += 1
        c.execute("INSERT INTO playlist_tracks(playlist_id, track_id, position, manual) VALUES (?,?,?,1)", (pid, tid, pos))
    c.execute("UPDATE playlists SET updated_at=strftime('%s','now') WHERE id=?", (pid,))
    c.commit()
    return {"ok": True, "added": added, "skipped": len(track_ids) - added}


@app.delete("/api/playlists/{pid}/entries/{entry_id}")
def remove_from_playlist(pid: int, entry_id: int):
    _own(pid)
    c = get_conn()
    c.execute("DELETE FROM playlist_tracks WHERE id=? AND playlist_id=?", (entry_id, pid))
    c.execute("UPDATE playlists SET updated_at=strftime('%s','now') WHERE id=?", (pid,))
    c.commit()
    return {"ok": True}


@app.post("/api/playlists/{pid}/reorder")
def reorder_playlist(pid: int, entry_ids: list[int] = Body(..., embed=True)):
    _own(pid)
    c = get_conn()
    for i, eid in enumerate(entry_ids, 1):
        c.execute("UPDATE playlist_tracks SET position=? WHERE id=? AND playlist_id=?", (i, eid, pid))
    c.commit()
    return {"ok": True}


# ---------------------------------------------------------------- media
@app.get("/api/cover/{album_id}")
def cover(album_id: int):
    p = COVERS_DIR / f"album_{album_id}.jpg"
    if not p.exists():
        raise HTTPException(404)
    return FileResponse(p, media_type="image/jpeg", headers={"Cache-Control": "public, max-age=86400"})


CHUNK = 256 * 1024


def _serve_file(path: Path, request: Request, ctype: str, cache: str = "no-store"):
    """Envia um ficheiro com suporte a Range (necessário para avançar/recuar numa música)."""
    size = path.stat().st_size
    start, end = 0, size - 1
    rng = request.headers.get("range")
    status = 200
    if rng and rng.startswith("bytes="):
        s_, _, e_ = rng[6:].split(",")[0].partition("-")
        try:
            if s_:
                start = int(s_)
                end = int(e_) if e_ else size - 1
            else:
                start = size - int(e_)
        except ValueError:
            raise HTTPException(416)
        end = min(end, size - 1)
        if start > end or start < 0:
            return Response(status_code=416, headers={"Content-Range": f"bytes */{size}"})
        status = 206

    def gen():
        with open(path, "rb") as f:
            f.seek(start)
            left = end - start + 1
            while left > 0:
                data = f.read(min(CHUNK, left))
                if not data:
                    break
                left -= len(data)
                yield data

    headers = {"Accept-Ranges": "bytes", "Content-Length": str(end - start + 1), "Cache-Control": cache}
    if status == 206:
        headers["Content-Range"] = f"bytes {start}-{end}/{size}"
    return StreamingResponse(gen(), status_code=status, media_type=ctype, headers=headers)


def _track_path(track_id: int):
    t = row("SELECT path FROM tracks WHERE id=?", (track_id,))
    if not t:
        raise HTTPException(404)
    path = (MUSIC_DIR / t["path"]).resolve()
    if MUSIC_DIR not in path.parents or not path.exists():
        raise HTTPException(404)
    return path


CAF_DIR = DATA_DIR / "caf"
CAF_MAX = 2 * 1024 ** 3                  # espaço máximo da cache para iPhone (as mais antigas saem primeiro)
_caf_locks: dict[int, threading.Lock] = {}


def _caf(track_id: int, path: Path) -> Path | None:
    """Opus em Ogg → o mesmo áudio dentro de CAF (formato da Apple), sem reconverter.
    O Safari toca Ogg mas não consegue avançar/recuar nele; em CAF consegue. Leva menos de 1 s."""
    CAF_DIR.mkdir(exist_ok=True)
    out = CAF_DIR / f"{track_id}-{int(path.stat().st_mtime)}.caf"
    if out.exists():
        os.utime(out)
        return out
    with _caf_locks.setdefault(track_id, threading.Lock()):
        if out.exists():
            return out
        for old in CAF_DIR.glob(f"{track_id}-*.caf"):
            old.unlink(missing_ok=True)
        tmp = out.with_suffix(".tmp")
        r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(path), "-map", "0:a:0", "-c:a", "copy", "-f", "caf", str(tmp)],
                           capture_output=True, timeout=60)
        if r.returncode != 0 or not tmp.exists():
            tmp.unlink(missing_ok=True)
            return None
        tmp.rename(out)
    files = sorted(CAF_DIR.glob("*.caf"), key=lambda p: p.stat().st_mtime)
    total = sum(p.stat().st_size for p in files)
    while files and total > CAF_MAX:
        p = files.pop(0)
        total -= p.stat().st_size
        p.unlink(missing_ok=True)
    return out


@app.get("/api/stream/{track_id}")
def stream(track_id: int, request: Request, caf: int = 0):
    path = _track_path(track_id)
    ctype = mimetypes.guess_type(path.name)[0] or "audio/mpeg"
    if path.suffix.lower() in (".opus", ".ogg", ".oga"):
        ctype = "audio/ogg"
        if caf:                                   # iPhone/Safari
            c = _caf(track_id, path)
            if c:
                return _serve_file(c, request, "audio/x-caf")
    return _serve_file(path, request, ctype)


@app.get("/api/extras/{track_id}")
async def extras(track_id: int):
    """Letra + vídeo curto da faixa que está a tocar."""
    path = _track_path(track_id)
    ly = await asyncio.to_thread(lyrics.get, track_id)
    has = canvasgen.find(track_id, path) is not None
    pending = False
    if not has and app_settings.get_all()["canvas_auto"]:
        canvasgen.request(track_id, 0)          # gera o vídeo curto em segundo plano (prioridade máxima)
        pending = track_id in canvasgen._queued
    return {"lyrics": ly, "canvas": has, "canvas_pending": pending}


@app.get("/api/canvas/{track_id}")
def canvas(track_id: int, request: Request):
    p = canvasgen.find(track_id, _track_path(track_id))
    if not p:
        raise HTTPException(404)
    return _serve_file(p, request, "video/webm" if p.suffix == ".webm" else "video/mp4", "public, max-age=3600")


# ---------------------------------------------------------------- downloads & scan
def _clean_q(q: str) -> str:
    # um pedido nunca pode começar por "-": seria lido pelo spotDL como uma opção da linha de comandos
    return str(q).strip().lstrip("-").strip()[:500]


@app.post("/api/downloads")
def new_download(query: str | None = Body(None, embed=True),
                 queries: list[str] | None = Body(None, embed=True),
                 items: list[dict] | None = Body(None, embed=True),
                 label: str | None = Body(None, embed=True)):
    if items:  # músicas conhecidas: o servidor ignora as que já tens ou já estão na fila
        jid, queued, skipped = downloader.enqueue_items(items[:500], (label or "")[:160] or None)
        return {"ids": [jid] if jid else [], "queued": queued, "skipped": skipped}
    if queries:  # vários pedidos num só job (ex.: um álbum inteiro)
        qs = [_clean_q(q) for q in queries if q and _clean_q(q)][:200]
        if not qs:
            raise HTTPException(400, "Sem pedidos")
        return {"ids": [downloader.enqueue("\n".join(qs), (label or "")[:160] or None)]}
    q = (query or "").strip()[:20000]
    parts = [_clean_q(p) for p in q.splitlines() if _clean_q(p)][:200]
    if not parts:
        raise HTTPException(400, "Link ou pesquisa vazia")
    ids = [downloader.enqueue(p) for p in parts]
    return {"ids": ids}


@app.get("/api/downloads")
def list_downloads():
    # o registo só vai para os 12 jobs mais recentes (antes: 50 × 1,5 KB a cada 2 s)
    jobs = rows("SELECT id, query, label, status, total, done, failed, created_at, finished_at, COALESCE(priority, 0) AS priority, "
                "CASE WHEN id >= (SELECT COALESCE(MIN(id),0) FROM (SELECT id FROM jobs ORDER BY id DESC LIMIT 12)) "
                "THEN substr(log, -1500) END AS log_tail FROM jobs ORDER BY id DESC LIMIT 50")
    return {"jobs": jobs, "spotdl": downloader.spotdl_available(), "busy": load.busy()}


@app.delete("/api/downloads/{job_id}")
def cancel_download(job_id: int):
    j = row("SELECT status FROM jobs WHERE id=?", (job_id,))
    if not j:
        raise HTTPException(404)
    if j["status"] in ("queued", "running"):
        downloader.cancel(job_id)
    else:
        c = get_conn()
        c.execute("DELETE FROM jobs WHERE id=?", (job_id,))
        c.commit()
    return {"ok": True}


@app.post("/api/downloads/archive/clear")
def clear_archive():
    """Esquece o histórico do spotDL (útil se apagaste ficheiros e queres voltar a descarregá-los)."""
    try:
        downloader.ARCHIVE.unlink()
    except FileNotFoundError:
        pass
    return {"ok": True}


@app.post("/api/downloads/clear")
def clear_downloads():
    c = get_conn()
    c.execute("DELETE FROM jobs WHERE status NOT IN ('queued','running')")
    c.commit()
    return {"ok": True}


@app.post("/api/scan")
async def rescan(full: bool = False):
    if not scanner.state["running"]:
        asyncio.create_task(asyncio.to_thread(scanner.scan, full))
    return {"started": True}


@app.get("/api/scan")
def scan_status():
    return scanner.state


# ---------------------------------------------------------------- descobrir (Deezer)
@app.get("/api/discover/search")
async def discover_search(q: str, type: str = "track"):
    q = q.strip()
    if type not in ("track", "album", "artist", "playlist"):
        raise HTTPException(400, "Tipo inválido")
    if len(q) < 2:
        return {"items": []}
    try:
        return {"items": await asyncio.to_thread(discover.search, q, type)}
    except Exception as e:  # noqa
        raise HTTPException(502, f"Não foi possível pesquisar no Deezer ({e})")


@app.get("/api/preview/{dz_id}")
async def preview(dz_id: int):
    """Redireciona para a prévia de 30 s do Deezer com um link novo (os links expiram ao fim de 15 min)."""
    try:
        t = await asyncio.to_thread(discover._get, f"/track/{dz_id}", None, 600)
    except Exception:  # noqa
        raise HTTPException(502, "Deezer indisponível")
    if not t.get("preview"):
        raise HTTPException(404, "Sem pré-visualização")
    return RedirectResponse(t["preview"], status_code=302, headers={"Cache-Control": "no-store"})


@app.get("/api/discover/album/{aid}")
async def discover_album(aid: int):
    try:
        return await asyncio.to_thread(discover.album_detail, aid)
    except Exception as e:  # noqa
        raise HTTPException(502, f"Não foi possível abrir o álbum ({e})")


@app.get("/api/discover/playlist/{pid}")
async def discover_playlist(pid: int):
    try:
        return await asyncio.to_thread(discover.playlist_detail, pid)
    except Exception as e:  # noqa
        raise HTTPException(502, f"Não foi possível abrir a playlist ({e})")


@app.get("/api/discover/artist/{aid}")
async def discover_artist(aid: int):
    try:
        return await asyncio.to_thread(discover.artist_detail, aid)
    except Exception as e:  # noqa
        raise HTTPException(502, f"Não foi possível abrir o artista ({e})")


# ---------------------------------------------------------------- configurações
@app.get("/api/settings")
def get_settings():
    return {
        "values": app_settings.get_all(),
        "options": {"formats": app_settings.FORMATS, "bitrates": app_settings.BITRATES,
                    "scan": app_settings.SCAN_OPTIONS, "structures": app_settings.STRUCTURES},
    }


@app.put("/api/settings")
def put_settings(data: dict = Body(...)):
    try:
        return {"values": app_settings.update(data)}
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.get("/api/system")
def system_info():
    s = app_settings.get_all()
    stats = row("SELECT COUNT(*) AS tracks, (SELECT COUNT(*) FROM albums) AS albums, "
                "(SELECT COUNT(*) FROM artists) AS artists FROM tracks")
    return {"music_dir": str(MUSIC_DIR), "download_dir": str(app_settings.download_path(s)),
            "disk": system.disk(), "library": stats, "scan": scanner.state,
            "auth_enabled": users.auth_enabled(), "lyrics": lyrics.stats(), "canvas": canvasgen.stats(),
            "synced": row("SELECT COUNT(*) c FROM pl_sources")["c"],
            "archive": downloader.ARCHIVE.exists() and sum(1 for _ in open(downloader.ARCHIVE, errors="ignore")),
            "cookies": downloader.COOKIES.exists() and int(downloader.COOKIES.stat().st_mtime)}


@app.post("/api/settings/cookies")
async def upload_cookies(request: Request):
    """Recebe o cookies.txt do YouTube (formato Netscape, exportado do browser)."""
    if int(request.headers.get("content-length") or 0) > 2_000_000:
        raise HTTPException(413, "Ficheiro demasiado grande")
    text = (await request.body()).decode("utf-8", "replace")
    if len(text) > 2_000_000 or ("youtube.com" not in text) or ("\t" not in text):
        raise HTTPException(400, "Isto não parece um cookies.txt do YouTube (formato Netscape).")
    downloader.COOKIES.write_text(text if text.startswith("# ") else "# Netscape HTTP Cookie File\n" + text)
    downloader.COOKIES.chmod(0o600)
    return {"ok": True}


@app.delete("/api/settings/cookies")
def delete_cookies():
    downloader.COOKIES.unlink(missing_ok=True)
    return {"ok": True}


@app.get("/api/system/versions")
async def system_versions(refresh: bool = False):
    return await asyncio.to_thread(system.versions, refresh)


@app.post("/api/lyrics/prefetch")
async def lyrics_prefetch():
    if not lyrics.state["running"]:
        asyncio.get_running_loop().run_in_executor(None, lyrics.prefetch, None)
    return {"started": True}


@app.get("/api/library/duplicates")
async def library_duplicates():
    """Grupos de músicas repetidas, com a cópia que se sugere manter."""
    return await asyncio.to_thread(duplicates.find_groups)


@app.post("/api/library/duplicates/remove")
async def library_remove_duplicates(groups: list[dict] = Body(..., embed=True)):
    r = await asyncio.to_thread(duplicates.remove, groups)
    return {**r, "trash": duplicates.trash_info()}


@app.get("/api/library/trash")
def library_trash():
    return duplicates.trash_info()


@app.post("/api/library/trash/empty")
def library_empty_trash():
    return duplicates.empty_trash()


@app.post("/api/radio")
def radio_next(seeds: list[int] = Body(default_factory=list, embed=True),
               exclude: list[int] = Body(default_factory=list, embed=True),
               n: int = Body(20, embed=True)):
    """Próximas músicas para a reprodução nunca parar."""
    ids = radio.suggest(seeds[:10], exclude[:2000], max(1, min(n, 50)))
    if not ids:
        return {"tracks": []}
    found = {t["id"]: t for t in tracks_q(f"t.id IN ({','.join('?' * len(ids))})", tuple(ids))}
    return {"tracks": [found[i] for i in ids if i in found]}


@app.post("/api/canvas/generate-all")
def canvas_generate_all():
    return {"queued": canvasgen.request_all()}


@app.post("/api/system/update-ytdlp")
async def update_ytdlp():
    try:
        return await asyncio.to_thread(system.update_ytdlp)
    except Exception as e:  # noqa
        raise HTTPException(400, str(e))


# ---------------------------------------------------------------- controlo remoto (WebSocket)
@app.websocket("/api/ws")
async def ws_endpoint(ws: WebSocket):
    origin = ws.headers.get("origin")
    if origin and origin.split("://", 1)[-1] != ws.headers.get("host"):
        await ws.close(code=4403)                 # outro site a tentar usar a sessão de quem está ligado
        return
    u = await asyncio.to_thread(users.from_token, ws.cookies.get(COOKIE))
    if not u:
        await ws.close(code=4401)
        return
    await ws.accept()
    await hub.serve(ws, u["id"])


# ---------------------------------------------------------------- frontend
app.mount("/static", StaticFiles(directory=STATIC), name="static")


@app.get("/sw.js")
def sw():
    return FileResponse(STATIC / "sw.js", media_type="application/javascript",
                        headers={"Cache-Control": "no-cache", "Service-Worker-Allowed": "/"})


@app.get("/manifest.webmanifest")
def manifest():
    return FileResponse(STATIC / "manifest.webmanifest", media_type="application/manifest+json")


@app.get("/{full_path:path}")
def spa(full_path: str):
    return FileResponse(STATIC / "index.html", headers={"Cache-Control": "no-cache"})
