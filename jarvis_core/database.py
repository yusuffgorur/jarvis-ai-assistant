"""SQLite persistence layer for J.A.R.V.I.S. (notes, tasks, timers, chat history, logs)."""
from __future__ import annotations

import sqlite3
import threading
import time
from datetime import datetime
from typing import Any

from .config import DATA_DIR

DB_PATH = DATA_DIR / "jarvis.db"
_LOCK = threading.Lock()


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with _LOCK:
        conn = _connect()
        try:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS notes (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL,
                    content TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS tasks (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL,
                    done INTEGER NOT NULL DEFAULT 0,
                    priority TEXT NOT NULL DEFAULT 'normal',
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS timers (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    label TEXT NOT NULL,
                    duration_seconds INTEGER NOT NULL,
                    end_timestamp REAL NOT NULL,
                    triggered INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    meta TEXT DEFAULT '',
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    subsystem TEXT NOT NULL,
                    level TEXT NOT NULL,
                    message TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                """
            )
            conn.commit()
        finally:
            conn.close()


def _now_str() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


# ---- Notes ----
def add_note(content: str, title: str = "") -> dict[str, Any]:
    clean_content = content.strip()
    clean_title = title.strip() or (clean_content[:42] + ("..." if len(clean_content) > 42 else ""))
    now = _now_str()
    with _LOCK:
        conn = _connect()
        try:
            cur = conn.execute(
                "INSERT INTO notes (title, content, created_at) VALUES (?, ?, ?)",
                (clean_title, clean_content, now),
            )
            conn.commit()
            return {"id": cur.lastrowid, "title": clean_title, "content": clean_content, "created_at": now}
        finally:
            conn.close()


def list_notes(limit: int = 50) -> list[dict[str, Any]]:
    with _LOCK:
        conn = _connect()
        try:
            rows = conn.execute("SELECT * FROM notes ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()


def delete_note(note_id: int) -> bool:
    with _LOCK:
        conn = _connect()
        try:
            cur = conn.execute("DELETE FROM notes WHERE id = ?", (note_id,))
            conn.commit()
            return cur.rowcount > 0
        finally:
            conn.close()


# ---- Tasks ----
def add_task(title: str, priority: str = "normal") -> dict[str, Any]:
    clean_title = title.strip()
    now = _now_str()
    with _LOCK:
        conn = _connect()
        try:
            cur = conn.execute(
                "INSERT INTO tasks (title, done, priority, created_at) VALUES (?, 0, ?, ?)",
                (clean_title, priority, now),
            )
            conn.commit()
            return {"id": cur.lastrowid, "title": clean_title, "done": False, "priority": priority, "created_at": now}
        finally:
            conn.close()


def list_tasks(limit: int = 100) -> list[dict[str, Any]]:
    with _LOCK:
        conn = _connect()
        try:
            rows = conn.execute("SELECT * FROM tasks ORDER BY done ASC, id DESC LIMIT ?", (limit,)).fetchall()
            return [{**dict(r), "done": bool(r["done"])} for r in rows]
        finally:
            conn.close()


def toggle_task(task_id: int, done: bool | None = None) -> dict[str, Any] | None:
    with _LOCK:
        conn = _connect()
        try:
            row = conn.execute("SELECT * FROM tasks WHERE id = ?", (task_id,)).fetchone()
            if not row:
                return None
            new_done = int(not bool(row["done"])) if done is None else int(bool(done))
            conn.execute("UPDATE tasks SET done = ? WHERE id = ?", (new_done, task_id))
            conn.commit()
            result = dict(row)
            result["done"] = bool(new_done)
            return result
        finally:
            conn.close()


def delete_task(task_id: int) -> bool:
    with _LOCK:
        conn = _connect()
        try:
            cur = conn.execute("DELETE FROM tasks WHERE id = ?", (task_id,))
            conn.commit()
            return cur.rowcount > 0
        finally:
            conn.close()


# ---- Timers ----
def add_timer(label: str, duration_seconds: int) -> dict[str, Any]:
    duration_seconds = max(1, int(duration_seconds))
    end_ts = time.time() + duration_seconds
    now = _now_str()
    clean_label = label.strip() or "Zamanlayıcı"
    with _LOCK:
        conn = _connect()
        try:
            cur = conn.execute(
                "INSERT INTO timers (label, duration_seconds, end_timestamp, triggered, created_at) VALUES (?, ?, ?, 0, ?)",
                (clean_label, duration_seconds, end_ts, now),
            )
            conn.commit()
            return {
                "id": cur.lastrowid,
                "label": clean_label,
                "duration_seconds": duration_seconds,
                "end_timestamp": end_ts,
                "remaining_seconds": duration_seconds,
                "triggered": False,
                "created_at": now,
            }
        finally:
            conn.close()


def list_timers() -> list[dict[str, Any]]:
    now_ts = time.time()
    with _LOCK:
        conn = _connect()
        try:
            rows = conn.execute("SELECT * FROM timers ORDER BY end_timestamp ASC").fetchall()
            out = []
            for r in rows:
                rem = max(0, int(round(r["end_timestamp"] - now_ts)))
                out.append(
                    {
                        "id": r["id"],
                        "label": r["label"],
                        "duration_seconds": r["duration_seconds"],
                        "end_timestamp": r["end_timestamp"],
                        "remaining_seconds": rem,
                        "triggered": bool(r["triggered"]),
                        "expired": rem <= 0,
                        "created_at": r["created_at"],
                    }
                )
            return out
        finally:
            conn.close()


def mark_timer_triggered(timer_id: int) -> None:
    with _LOCK:
        conn = _connect()
        try:
            conn.execute("UPDATE timers SET triggered = 1 WHERE id = ?", (timer_id,))
            conn.commit()
        finally:
            conn.close()


def delete_timer(timer_id: int) -> bool:
    with _LOCK:
        conn = _connect()
        try:
            cur = conn.execute("DELETE FROM timers WHERE id = ?", (timer_id,))
            conn.commit()
            return cur.rowcount > 0
        finally:
            conn.close()


# ---- Messages ----
def add_message(role: str, content: str, meta: str = "") -> dict[str, Any]:
    now = _now_str()
    with _LOCK:
        conn = _connect()
        try:
            cur = conn.execute(
                "INSERT INTO messages (role, content, meta, created_at) VALUES (?, ?, ?, ?)",
                (role, content, meta, now),
            )
            conn.commit()
            return {"id": cur.lastrowid, "role": role, "content": content, "meta": meta, "created_at": now}
        finally:
            conn.close()


def list_messages(limit: int = 40) -> list[dict[str, Any]]:
    with _LOCK:
        conn = _connect()
        try:
            rows = conn.execute(
                "SELECT * FROM (SELECT * FROM messages ORDER BY id DESC LIMIT ?) ORDER BY id ASC",
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()


def clear_messages() -> None:
    with _LOCK:
        conn = _connect()
        try:
            conn.execute("DELETE FROM messages")
            conn.commit()
        finally:
            conn.close()


# ---- System Logs ----
def add_log(subsystem: str, message: str, level: str = "INFO") -> dict[str, Any]:
    now = _now_str()
    with _LOCK:
        conn = _connect()
        try:
            cur = conn.execute(
                "INSERT INTO logs (subsystem, level, message, created_at) VALUES (?, ?, ?, ?)",
                (subsystem.upper(), level.upper(), message, now),
            )
            conn.execute("DELETE FROM logs WHERE id NOT IN (SELECT id FROM logs ORDER BY id DESC LIMIT 150)")
            conn.commit()
            return {
                "id": cur.lastrowid,
                "subsystem": subsystem.upper(),
                "level": level.upper(),
                "message": message,
                "created_at": now,
            }
        finally:
            conn.close()


def list_logs(limit: int = 30) -> list[dict[str, Any]]:
    with _LOCK:
        conn = _connect()
        try:
            rows = conn.execute("SELECT * FROM logs ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()


init_db()
