"""Varre a pasta de música, lê as tags com mutagen e mantém o SQLite atualizado."""
import hashlib
import logging
import os
import re
import threading
import time
from pathlib import Path

import mutagen
from mutagen.flac import FLAC
from mutagen.id3 import ID3
from mutagen.mp4 import MP4

from . import catalog
from .config import AUDIO_EXTS, COVERS_DIR, MUSIC_DIR
from .db import get_conn, next_id

log = logging.getLogger("scanner")
_lock = threading.Lock()
state = {"running": False, "last_run": None, "scanned": 0, "added": 0, "removed": 0}

FOLDER_COVERS = ("cover.jpg", "cover.png", "folder.jpg", "folder.png", "front.jpg", "album.jpg")


def _first(tags, key, default=""):
    if not tags:
        return default
    v = tags.get(key)
    if not v:
        return default
    v = v[0] if isinstance(v, list) else v
    return str(v).strip() or default


def _int(value):
    m = re.match(r"\s*(\d+)", value or "")
    return int(m.group(1)) if m else None


def _extract_cover(path: Path):
    """Devolve bytes da capa embutida (ou None)."""
    try:
        ext = path.suffix.lower()
        if ext == ".mp3":
            tags = ID3(path)
            pics = tags.getall("APIC")
            if pics:
                front = [p for p in pics if p.type == 3]
                return (front or pics)[0].data
        elif ext == ".flac":
            pics = FLAC(path).pictures
            if pics:
                return pics[0].data
        elif ext in (".m4a", ".mp4", ".aac"):
            covr = (MP4(path).tags or {}).get("covr")
            if covr:
                return bytes(covr[0])
        else:
            f = mutagen.File(path)
            if f is not None and hasattr(f, "pictures") and f.pictures:
                return f.pictures[0].data
            if f is not None and f.tags and "metadata_block_picture" in f.tags:
                import base64
                from mutagen.flac import Picture
                pic = Picture(base64.b64decode(f.tags["metadata_block_picture"][0]))
                return pic.data
    except Exception:
        pass
    return None


def _save_cover(album_id: int, path: Path):
    target = COVERS_DIR / f"album_{album_id}.jpg"
    if target.exists():
        return target.name
    data = _extract_cover(path)
    if not data:
        for name in FOLDER_COVERS:
            p = path.parent / name
            if p.exists():
                data = p.read_bytes()
                break
    if not data:
        return None
    try:
        from io import BytesIO
        from PIL import Image
        img = Image.open(BytesIO(data)).convert("RGB")
        img.thumbnail((600, 600))
        img.save(target, "JPEG", quality=85)
    except Exception:
        target.write_bytes(data)
    return target.name


def _read_tags(path: Path):
    f = mutagen.File(path, easy=True)
    tags = f.tags if f is not None else None
    stem = path.stem
    # fallback "01 - Titulo" / "Artista - Titulo"
    guess_title = re.sub(r"^\d+\s*[-.]\s*", "", stem)
    title = _first(tags, "title", guess_title)
    artist = _first(tags, "artist", "")
    if not artist:
        depth = len(path.relative_to(MUSIC_DIR).parts)
        artist = path.parent.parent.name if depth >= 3 else "Desconhecido"
    album_artist = _first(tags, "albumartist", "") or artist.split(",")[0].split(";")[0].split(" feat")[0].strip()
    album = _first(tags, "album", path.parent.name if path.parent != MUSIC_DIR else "Singles")
    return {
        "title": title,
        "artist": artist.replace(";", ", "),
        "album_artist": album_artist or "Desconhecido",
        "album": album,
        "track_no": _int(_first(tags, "tracknumber")),
        "disc_no": _int(_first(tags, "discnumber")),
        "year": (_first(tags, "date") or _first(tags, "originaldate"))[:4] or None,
        "release_date": catalog.norm_date(_first(tags, "date") or _first(tags, "originaldate")),
        "duration": round(f.info.length, 2) if f is not None and f.info else None,
        "genre": "; ".join(str(g).strip() for g in (tags.get("genre") or []) if str(g).strip())[:200] if tags else "",
    }


def _artist_id(conn, name):
    conn.execute("INSERT OR IGNORE INTO artists(name) VALUES (?)", (name,))
    return conn.execute("SELECT id FROM artists WHERE name=?", (name,)).fetchone()[0]


def _album_id(conn, title, artist_id, year):
    if not conn.execute("SELECT 1 FROM albums WHERE title=? AND artist_id=?", (title, artist_id)).fetchone():
        conn.execute("INSERT INTO albums(id, title, artist_id, year) VALUES (?,?,?,?)",
                     (next_id(conn, "albums"), title, artist_id, year))
    r = conn.execute("SELECT id, year FROM albums WHERE title=? AND artist_id=?", (title, artist_id)).fetchone()
    if year and not r["year"]:
        conn.execute("UPDATE albums SET year=? WHERE id=?", (year, r["id"]))
    return r["id"]


def scan(full=False):
    if not _lock.acquire(blocking=False):
        return state
    try:
        state.update(running=True, scanned=0, added=0, removed=0)
        conn = get_conn()
        known = {r["path"]: r["mtime"] for r in conn.execute("SELECT path, mtime FROM tracks")}
        seen = set()
        walk_errors = []
        # o disco pode desaparecer (USB desligado): sem acesso à pasta, NÃO se apaga nada da biblioteca
        try:
            readable = MUSIC_DIR.is_dir() and any(MUSIC_DIR.iterdir())
        except OSError:
            readable = False
        if known and not readable:
            log.error("Pasta de música inacessível (%s): a leitura foi cancelada, a biblioteca fica como está", MUSIC_DIR)
            state["error"] = "Pasta de música inacessível — o disco está ligado?"
            return state
        state.pop("error", None)
        for root, _dirs, files in os.walk(MUSIC_DIR, onerror=walk_errors.append):
            _dirs[:] = [d for d in _dirs if not d.startswith(".")]   # ignora o lixo (.pobrefy-lixo) e pastas ocultas
            for fn in files:
                p = Path(root) / fn
                if p.suffix.lower() not in AUDIO_EXTS or fn.startswith("."):
                    continue
                rel = str(p.relative_to(MUSIC_DIR))
                seen.add(rel)
                state["scanned"] += 1
                try:
                    st = p.stat()
                except OSError:
                    continue
                if not full and rel in known and abs((known[rel] or 0) - st.st_mtime) < 1:
                    continue
                try:
                    t = _read_tags(p)
                except Exception as e:
                    log.warning("Falha a ler %s: %s", rel, e)
                    continue
                aa_id = _artist_id(conn, t["album_artist"])
                main_artist = t["artist"].split(",")[0].strip() or t["album_artist"]
                ar_id = _artist_id(conn, main_artist)
                al_id = _album_id(conn, t["album"], aa_id, t["year"])
                if rel in known:
                    conn.execute(
                        """UPDATE tracks SET title=?, artist=?, artist_id=?, album_id=?, track_no=?, disc_no=?,
                           duration=?, size=?, mtime=?, genre=?, genre_group=?, release_date=?, enriched=0, edges_at=NULL WHERE path=?""",
                        (t["title"], t["artist"], ar_id, al_id, t["track_no"], t["disc_no"],
                         t["duration"], st.st_size, st.st_mtime, t["genre"], catalog.family(t["genre"]),
                         t["release_date"], rel),
                    )
                else:
                    conn.execute(
                        """INSERT INTO tracks(id, path, title, artist, artist_id, album_id, track_no, disc_no,
                           duration, size, mtime, genre, genre_group, release_date)
                           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                        (next_id(conn, "tracks"), rel, t["title"], t["artist"], ar_id, al_id, t["track_no"], t["disc_no"],
                         t["duration"], st.st_size, st.st_mtime, t["genre"], catalog.family(t["genre"]),
                         t["release_date"]),
                    )
                    state["added"] += 1
                cover = conn.execute("SELECT cover FROM albums WHERE id=?", (al_id,)).fetchone()[0]
                if not cover:
                    name = _save_cover(al_id, p)
                    if name:
                        conn.execute("UPDATE albums SET cover=? WHERE id=?", (name, al_id))
                if state["scanned"] % 200 == 0:
                    conn.commit()
        gone = [p for p in known if p not in seen]
        if gone and (walk_errors or (len(gone) > 25 and len(gone) > 0.3 * len(known))):
            # erros de leitura ou desaparecimento em massa: quase sempre é o disco, não ficheiros apagados
            log.error("Leitura suspeita (%d de %d faixas em falta, %d erros de leitura): nada foi removido",
                      len(gone), len(known), len(walk_errors))
            state["error"] = f"{len(gone)} músicas não foram encontradas — verifica o disco; nada foi removido"
            conn.commit()
            return state
        if gone:
            from .config import DATA_DIR
            ids = [r[0] for chunk in range(0, len(gone), 500) for r in conn.execute(
                f"SELECT id FROM tracks WHERE path IN ({','.join('?' * len(gone[chunk:chunk + 500]))})", gone[chunk:chunk + 500])]
            for tid in ids:                      # o vídeo curto vai com a faixa
                for ext in (".mp4", ".webm"):
                    (DATA_DIR / "canvas" / f"{tid}{ext}").unlink(missing_ok=True)
        for chunk in range(0, len(gone), 500):
            part = gone[chunk:chunk + 500]
            conn.execute(f"DELETE FROM tracks WHERE path IN ({','.join('?' * len(part))})", part)
        state["removed"] = len(gone)
        # limpar órfãos
        orphan_albums = [r[0] for r in conn.execute(
            "SELECT id FROM albums WHERE id NOT IN (SELECT DISTINCT album_id FROM tracks WHERE album_id IS NOT NULL)")]
        for aid in orphan_albums:
            (COVERS_DIR / f"album_{aid}.jpg").unlink(missing_ok=True)
        conn.execute("DELETE FROM albums WHERE id NOT IN (SELECT DISTINCT album_id FROM tracks WHERE album_id IS NOT NULL)")
        conn.execute("""DELETE FROM artists WHERE id NOT IN (SELECT DISTINCT artist_id FROM tracks WHERE artist_id IS NOT NULL)
                        AND id NOT IN (SELECT artist_id FROM albums)""")
        conn.commit()
        catalog.refresh_albums(conn)
        state["last_run"] = int(time.time())
        log.info("Scan concluído: %s", state)
        catalog.start_background()      # género e data de lançamento das faixas novas (Deezer), em segundo plano
        from . import edges
        edges.start_background()        # silêncio no início/fim das faixas novas (transições sem pausas)
    finally:
        state["running"] = False
        _lock.release()
    return state
