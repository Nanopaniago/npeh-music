"""Silêncio no início e no fim de cada música (para transições sem pausas).

Para cada faixa guarda:
  lead — segundos de silêncio no arranque (a música começa logo no som);
  tail — segundo em que o som acaba (o silêncio final é saltado e o crossfade começa no fim real da música).
Só lê os primeiros 20 s e os últimos 30 s de cada ficheiro, com prioridade baixa e apenas com o servidor livre.
"""
import logging
import re
import subprocess
import threading
import time

from . import load
from .config import MUSIC_DIR, NICE
from .db import get_conn

log = logging.getLogger("edges")
_lock = threading.Lock()
RE_START = re.compile(r"silence_start: (-?[\d.]+)")
RE_END = re.compile(r"silence_end: ([\d.]+)")


def _silences(path, start=0.0, length=None):
    cmd = [*NICE, "ffmpeg", "-hide_banner", "-nostats", "-v", "info"]
    if start > 0:
        cmd += ["-ss", f"{start:.2f}"]
    if length:
        cmd += ["-t", str(length)]
    cmd += ["-i", str(path), "-vn", "-af", "silencedetect=noise=-48dB:d=0.25", "-f", "null", "-"]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    starts = [float(x) for x in RE_START.findall(r.stderr)]
    ends = [float(x) for x in RE_END.findall(r.stderr)]
    return starts, ends


def analyze(path, duration):
    """-> (lead, tail) em segundos."""
    lead, tail = 0.0, float(duration or 0)
    starts, ends = _silences(path, 0, 20)
    if starts and starts[0] <= 0.05 and ends:
        lead = min(ends[0], 10.0)                 # nunca salta mais de 10 s de introdução silenciosa
    if duration and duration > 40:
        off = max(0.0, duration - 30)
        starts, ends = _silences(path, off, None)
        # silêncio que dura até ao fim do ficheiro (o ffmpeg fecha-o no fim, ou deixa-o aberto)
        if starts and (len(ends) < len(starts) or off + ends[-1] >= duration - 0.4):
            t = off + starts[-1]
            if duration - 15 <= t < duration:     # só silêncio final curto (não corta faixas escondidas)
                tail = t
    return round(lead, 2), round(tail, 2)


def run(limit=None):
    if not _lock.acquire(blocking=False):
        return
    try:
        conn = get_conn()
        ids = [r[0] for r in conn.execute("SELECT id FROM tracks WHERE edges_at IS NULL ORDER BY added_at DESC")]
        for n, tid in enumerate(ids[:limit] if limit else ids):
            load.wait_idle(settle=30)            # prioridade 3: só com a fila de downloads vazia
            r = conn.execute("SELECT path, duration FROM tracks WHERE id=?", (tid,)).fetchone()
            if not r:
                continue
            try:
                lead, tail = analyze(MUSIC_DIR / r["path"], r["duration"])
            except Exception as e:  # noqa
                log.info("análise falhou (%s): %s", r["path"], e)
                lead, tail = 0.0, None
            conn.execute("UPDATE tracks SET lead=?, tail=?, edges_at=? WHERE id=?", (lead, tail, int(time.time()), tid))
            if n % 20 == 0:
                conn.commit()
            time.sleep(0.3)
        conn.commit()
    finally:
        _lock.release()


def start_background():
    threading.Thread(target=run, daemon=True, name="edges").start()
