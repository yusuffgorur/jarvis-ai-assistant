"""Personal assistant tools: weather, news, Wikipedia/web info, math calculation."""
from __future__ import annotations

import html as html_lib
import json
import re
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from typing import Any

import sympy as sp

from .database import add_log

_HEADERS = {"User-Agent": "JARVIS-MarkVII/1.0 (Local Assistant)"}

# WMO weather interpretation codes in Turkish
WMO_TR = {
    0: "Açık ve güneşli",
    1: "Çoğunlukla açık",
    2: "Parçalı bulutlu",
    3: "Çok bulutlu",
    45: "Sisli",
    48: "Kırağılı sis",
    51: "Hafif çiseleyen yağmur",
    53: "Çiseleyen yağmur",
    55: "Yoğun çiseleyen yağmur",
    61: "Hafif yağmurlu",
    63: "Yağmurlu",
    65: "Şiddetli yağmurlu",
    71: "Hafif kar yağışlı",
    73: "Kar yağışlı",
    75: "Yoğun kar yağışlı",
    80: "Hafif sağanak yağış",
    81: "Sağanak yağış",
    82: "Şiddetli sağanak yağış",
    95: "Gök gürültülü fırtına",
    96: "Dolu ile fırtına",
    99: "Şiddetli dolu fırtınası",
}


def _http_get_json(url: str, timeout: int = 8) -> Any:
    req = urllib.request.Request(url, headers=_HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", errors="replace"))


def _http_get_text(url: str, timeout: int = 8) -> str:
    req = urllib.request.Request(url, headers=_HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", errors="replace")


def get_weather(city: str = "Istanbul") -> dict[str, Any]:
    clean_city = city.strip() or "Istanbul"
    try:
        geo_url = (
            "https://geocoding-api.open-meteo.com/v1/search?"
            + urllib.parse.urlencode({"name": clean_city, "count": 1, "language": "tr", "format": "json"})
        )
        geo = _http_get_json(geo_url, timeout=8)
        results = geo.get("results") or []
        if not results:
            return {"ok": False, "message": f"'{clean_city}' için konum bulunamadı."}

        loc = results[0]
        lat, lon = loc["latitude"], loc["longitude"]
        resolved_name = loc.get("name", clean_city)
        country = loc.get("country", "")

        wx_url = (
            "https://api.open-meteo.com/v1/forecast?"
            + urllib.parse.urlencode(
                {
                    "latitude": lat,
                    "longitude": lon,
                    "current": "temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m",
                    "daily": "temperature_2m_max,temperature_2m_min",
                    "timezone": "auto",
                    "forecast_days": 1,
                }
            )
        )
        wx = _http_get_json(wx_url, timeout=8)
        curr = wx.get("current", {})
        daily = wx.get("daily", {})

        code = int(curr.get("weather_code", 0))
        condition = WMO_TR.get(code, "Değişken")
        temp = curr.get("temperature_2m")
        feels = curr.get("apparent_temperature")
        humidity = curr.get("relative_humidity_2m")
        wind = curr.get("wind_speed_10m")
        t_max = (daily.get("temperature_2m_max") or [None])[0]
        t_min = (daily.get("temperature_2m_min") or [None])[0]

        summary = (
            f"{resolved_name} şu an {temp}°C, {condition.lower()}. "
            f"Hissedilen {feels}°C, nem %{humidity}, rüzgar {wind} km/s."
        )
        add_log("TOOL.WX", f"{resolved_name}: {temp}°C {condition}")
        return {
            "ok": True,
            "city": resolved_name,
            "country": country,
            "temp": temp,
            "feels_like": feels,
            "humidity": humidity,
            "wind_kmh": wind,
            "condition": condition,
            "code": code,
            "temp_max": t_max,
            "temp_min": t_min,
            "message": summary,
        }
    except Exception as exc:
        add_log("TOOL.WX", f"Hava durumu hatası ({clean_city}): {exc}", "WARN")
        return {
            "ok": False,
            "city": clean_city,
            "message": f"Hava durumu verisi alınamadı (internet bağlantısını kontrol edin): {exc}",
        }


_DETAILED_WX_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_TR_WEEKDAYS_SHORT = ["PZT", "SAL", "ÇAR", "PER", "CUM", "CMT", "PAZ"]


def _wind_dir_tr(deg: float | None) -> str:
    if deg is None:
        return ""
    dirs = ["K", "KD", "D", "GD", "G", "GB", "B", "KB"]
    return dirs[int(((float(deg) + 22.5) % 360) // 45)]


def _uv_label_tr(uv: float) -> str:
    if uv < 3:
        return "DÜŞÜK"
    if uv < 6:
        return "ORTA"
    if uv < 8:
        return "YÜKSEK"
    return "ÇOK YÜKSEK"


def _wmo_icon_kind(code: int, is_day: bool = True) -> str:
    if code == 0:
        return "sun" if is_day else "moon"
    if code in (1, 2):
        return "partly" if is_day else "cloud"
    if code in (3, 45, 48):
        return "cloud"
    if code in (51, 53, 55, 61, 63, 65, 80, 81, 82):
        return "rain"
    if code in (71, 73, 75, 85, 86):
        return "snow"
    if code in (95, 96, 99):
        return "storm"
    return "cloud"


def get_detailed_weather(city: str = "Kayseri", force_refresh: bool = False) -> dict[str, Any]:
    """Fetch comprehensive current + 24-hour hourly + 7-day daily weather telemetry via Open-Meteo."""
    clean_city = (city or "Kayseri").strip()
    ck = clean_city.lower()
    now_ts = time.time()
    if not force_refresh and ck in _DETAILED_WX_CACHE and (now_ts - _DETAILED_WX_CACHE[ck][0] < 300):
        return _DETAILED_WX_CACHE[ck][1]

    try:
        geo_url = (
            "https://geocoding-api.open-meteo.com/v1/search?"
            + urllib.parse.urlencode({"name": clean_city, "count": 1, "language": "tr", "format": "json"})
        )
        geo = _http_get_json(geo_url, timeout=7)
        results = geo.get("results") or []
        if not results:
            return {"ok": False, "city": clean_city, "message": f"'{clean_city}' şehri bulunamadı."}
        place = results[0]
        lat, lon = place["latitude"], place["longitude"]
        resolved_name = place.get("name", clean_city)
        country = place.get("country_code") or place.get("country", "")

        wx_url = "https://api.open-meteo.com/v1/forecast?" + urllib.parse.urlencode(
            {
                "latitude": lat,
                "longitude": lon,
                "current": "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,surface_pressure,cloud_cover,uv_index,is_day",
                "hourly": "temperature_2m,precipitation_probability,weather_code,wind_speed_10m",
                "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max,sunrise,sunset,wind_speed_10m_max",
                "timezone": "auto",
                "forecast_days": 7,
            }
        )
        wx = _http_get_json(wx_url, timeout=8)
        curr = wx.get("current") or {}
        hourly_raw = wx.get("hourly") or {}
        daily_raw = wx.get("daily") or {}

        code = int(curr.get("weather_code", 0))
        is_day = bool(curr.get("is_day", 1))
        uv_val = float(curr.get("uv_index") or 0.0)

        # Extract next 24 hours starting at current local hour
        curr_time_str = str(curr.get("time") or "")
        h_times = hourly_raw.get("time") or []
        h_temps = hourly_raw.get("temperature_2m") or []
        h_rains = hourly_raw.get("precipitation_probability") or []
        h_codes = hourly_raw.get("weather_code") or []
        h_winds = hourly_raw.get("wind_speed_10m") or []

        start_idx = 0
        if curr_time_str and h_times:
            curr_hour_prefix = curr_time_str[:13]
            for idx, t in enumerate(h_times):
                if str(t).startswith(curr_hour_prefix):
                    start_idx = idx
                    break

        hourly: list[dict[str, Any]] = []
        for idx in range(start_idx, min(len(h_times), start_idx + 24)):
            t_str = str(h_times[idx])
            hhmm = t_str[11:16] if len(t_str) >= 16 else t_str
            hc = int(h_codes[idx]) if idx < len(h_codes) and h_codes[idx] is not None else 0
            hourly.append(
                {
                    "time": hhmm,
                    "temp": round(float(h_temps[idx]), 1) if idx < len(h_temps) and h_temps[idx] is not None else 0.0,
                    "rain_pct": int(h_rains[idx]) if idx < len(h_rains) and h_rains[idx] is not None else 0,
                    "wind": round(float(h_winds[idx]), 1) if idx < len(h_winds) and h_winds[idx] is not None else 0.0,
                    "code": hc,
                    "condition": WMO_TR.get(hc, "Değişken"),
                }
            )

        # Extract 7-day forecast
        d_times = daily_raw.get("time") or []
        d_codes = daily_raw.get("weather_code") or []
        d_max = daily_raw.get("temperature_2m_max") or []
        d_min = daily_raw.get("temperature_2m_min") or []
        d_rain = daily_raw.get("precipitation_probability_max") or []
        d_uv = daily_raw.get("uv_index_max") or []
        d_wind = daily_raw.get("wind_speed_10m_max") or []
        d_rise = daily_raw.get("sunrise") or []
        d_set = daily_raw.get("sunset") or []

        daily: list[dict[str, Any]] = []
        for i in range(min(7, len(d_times))):
            dt_str = str(d_times[i])
            try:
                dt_obj = datetime.fromisoformat(dt_str)
                day_lbl = "BUGÜN" if i == 0 else ("YARIN" if i == 1 else _TR_WEEKDAYS_SHORT[dt_obj.weekday()])
                date_lbl = f"{dt_obj.day:02d} {_TR_SHORT_MONTHS[dt_obj.month]}"
            except Exception:
                day_lbl = f"GÜN {i + 1}"
                date_lbl = dt_str
            dc = int(d_codes[i]) if i < len(d_codes) and d_codes[i] is not None else 0
            daily.append(
                {
                    "day": day_lbl,
                    "date": date_lbl,
                    "code": dc,
                    "icon": _wmo_icon_kind(dc, True),
                    "condition": WMO_TR.get(dc, "Değişken"),
                    "temp_max": round(float(d_max[i]), 1) if i < len(d_max) and d_max[i] is not None else 0.0,
                    "temp_min": round(float(d_min[i]), 1) if i < len(d_min) and d_min[i] is not None else 0.0,
                    "rain_pct": int(d_rain[i]) if i < len(d_rain) and d_rain[i] is not None else 0,
                    "uv_max": round(float(d_uv[i]), 1) if i < len(d_uv) and d_uv[i] is not None else 0.0,
                    "wind_max": round(float(d_wind[i]), 1) if i < len(d_wind) and d_wind[i] is not None else 0.0,
                    "sunrise": str(d_rise[i])[11:16] if i < len(d_rise) and len(str(d_rise[i])) >= 16 else "",
                    "sunset": str(d_set[i])[11:16] if i < len(d_set) and len(str(d_set[i])) >= 16 else "",
                }
            )

        res = {
            "ok": True,
            "city": resolved_name,
            "country": country,
            "updated": datetime.now(timezone(timedelta(hours=3))).strftime("%H:%M"),
            "current": {
                "temp": round(float(curr.get("temperature_2m") or 0.0), 1),
                "feels_like": round(float(curr.get("apparent_temperature") or 0.0), 1),
                "humidity": int(curr.get("relative_humidity_2m") or 0),
                "wind_kmh": round(float(curr.get("wind_speed_10m") or 0.0), 1),
                "wind_gust": round(float(curr.get("wind_gusts_10m") or 0.0), 1),
                "wind_dir": _wind_dir_tr(curr.get("wind_direction_10m")),
                "pressure": round(float(curr.get("surface_pressure") or 1013.0)),
                "cloud_cover": int(curr.get("cloud_cover") or 0),
                "uv": round(uv_val, 1),
                "uv_label": _uv_label_tr(uv_val),
                "code": code,
                "icon": _wmo_icon_kind(code, is_day),
                "condition": WMO_TR.get(code, "Değişken"),
                "is_day": is_day,
                "sunrise": daily[0]["sunrise"] if daily else "",
                "sunset": daily[0]["sunset"] if daily else "",
                "temp_max": daily[0]["temp_max"] if daily else 0.0,
                "temp_min": daily[0]["temp_min"] if daily else 0.0,
            },
            "hourly": hourly,
            "daily": daily,
        }
        _DETAILED_WX_CACHE[ck] = (now_ts, res)
        add_log("TOOL.WX", f"Detaylı meteoroloji çekildi: {resolved_name} ({res['current']['temp']}°C)")
        return res
    except Exception as exc:
        add_log("TOOL.WX", f"Detaylı hava hatası ({clean_city}): {exc}", "WARN")
        return {"ok": False, "city": clean_city, "message": f"Detaylı hava durumu alınamadı: {exc}"}


_NEWS_CACHE: dict[tuple[str, int], tuple[float, dict[str, Any]]] = {}
_NEWS_DETAIL_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_IMG_PROXY_CACHE: dict[str, tuple[bytes, str]] = {}

_TR_RSS_FEEDS: dict[str, list[tuple[str, str]]] = {
    "gundem": [
        ("TRT HABER", "https://www.trthaber.com/manset_articles.rss"),
        ("NTV", "https://www.ntv.com.tr/son-dakika.rss"),
        ("CNN TÜRK", "https://www.cnnturk.com/feed/rss/turkiye/news"),
    ],
    "teknoloji": [
        ("TRT HABER", "https://www.trthaber.com/bilim_teknoloji_articles.rss"),
        ("NTV", "https://www.ntv.com.tr/teknoloji.rss"),
        ("CNN TÜRK", "https://www.cnnturk.com/feed/rss/bilim-teknoloji/news"),
    ],
    "ekonomi": [
        ("TRT HABER", "https://www.trthaber.com/ekonomi_articles.rss"),
        ("NTV", "https://www.ntv.com.tr/ekonomi.rss"),
        ("CNN TÜRK", "https://www.cnnturk.com/feed/rss/ekonomi/news"),
    ],
    "spor": [
        ("TRT HABER", "https://www.trthaber.com/spor_articles.rss"),
        ("NTV", "https://www.ntv.com.tr/spor.rss"),
        ("CNN TÜRK", "https://www.cnnturk.com/feed/rss/spor/news"),
    ],
}


def _is_safe_public_url(url: str) -> bool:
    try:
        p = urllib.parse.urlparse((url or "").strip())
        if p.scheme not in ("http", "https") or not p.hostname:
            return False
        host = p.hostname.lower()
        if host in ("localhost", "127.0.0.1", "0.0.0.0", "::1") or host.startswith(("10.", "192.168.", "169.254.", "172.16.", "172.17.", "172.18.", "172.19.")):
            return False
        return True
    except Exception:
        return False


def _format_news_time_tr(pub_raw: str) -> str:
    if not pub_raw:
        return "GÜNCEL"
    try:
        dt = parsedate_to_datetime(pub_raw)
        tr_tz = timezone(timedelta(hours=3))
        local_dt = dt.astimezone(tr_tz)
        now_tr = datetime.now(tr_tz)
        diff_min = int((now_tr - local_dt).total_seconds() // 60)
        if 0 <= diff_min < 60:
            return f"{max(1, diff_min)} DK ÖNCE"
        if 60 <= diff_min < 1440:
            return f"{diff_min // 60} SAAT ÖNCE"
        return local_dt.strftime("%d.%m · %H:%M")
    except Exception:
        # Handle ISO timestamps (e.g. NTV Atom feeds)
        try:
            iso = pub_raw.replace("Z", "+00:00")
            dt = datetime.fromisoformat(iso)
            tr_tz = timezone(timedelta(hours=3))
            local_dt = dt.astimezone(tr_tz)
            now_tr = datetime.now(tr_tz)
            diff_min = int((now_tr - local_dt).total_seconds() // 60)
            if 0 <= diff_min < 60:
                return f"{max(1, diff_min)} DK ÖNCE"
            if 60 <= diff_min < 1440:
                return f"{diff_min // 60} SAAT ÖNCE"
            return local_dt.strftime("%d.%m · %H:%M")
        except Exception:
            return "GÜNCEL"


def _extract_rss_summary(desc_raw: str, clean_title: str) -> str:
    if not desc_raw:
        return ""
    txt = html_lib.unescape(re.sub(r"<[^>]+>", " ", desc_raw))
    txt = re.sub(r"\s+", " ", txt).strip()
    if clean_title and txt.lower().startswith(clean_title.lower()[:32]):
        txt = txt[len(clean_title) :].strip(" -–—•·:")
    if len(txt) > 320:
        txt = txt[:317].rsplit(" ", 1)[0] + "..."
    return txt


def _parse_tr_feed(source_name: str, rss_url: str, label: str, max_items: int = 8) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    try:
        req = urllib.request.Request(
            rss_url,
            headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"},
        )
        with urllib.request.urlopen(req, timeout=5.5) as resp:
            xml_text = resp.read().decode("utf-8", errors="replace")
        root = ET.fromstring(xml_text)
        atom_ns = "{http://www.w3.org/2005/Atom}"
        nodes = root.findall(".//item") or root.findall(f".//{atom_ns}entry")
        for node in nodes[:max_items]:
            raw_title = html_lib.unescape(
                (node.findtext("title") or node.findtext(f"{atom_ns}title") or "").strip()
            )
            link = (node.findtext("link") or "").strip()
            if not link:
                le = node.find(f"{atom_ns}link")
                if le is not None:
                    link = (le.attrib.get("href") or "").strip()
            pub = (
                node.findtext("pubDate")
                or node.findtext(f"{atom_ns}published")
                or node.findtext(f"{atom_ns}updated")
                or ""
            ).strip()
            desc = (
                node.findtext("description")
                or node.findtext(f"{atom_ns}summary")
                or node.findtext(f"{atom_ns}content")
                or ""
            ).strip()

            # Extract high-res image URL from enclosure, media:content, <image>, or inline <img>
            img_url = ""
            node_xml = ET.tostring(node, encoding="unicode")
            img_m = re.search(
                r"https?://[^\s\"'<>]+\.(?:jpg|jpeg|png|webp)(?:\?[^\s\"'<>]*)?",
                html_lib.unescape(node_xml),
                re.IGNORECASE,
            )
            if img_m:
                img_url = img_m.group(0)

            clean_title = raw_title
            summary = _extract_rss_summary(desc, clean_title)
            if clean_title:
                out.append(
                    {
                        "title": clean_title,
                        "link": link,
                        "source": source_name,
                        "published": pub,
                        "time_label": _format_news_time_tr(pub),
                        "summary": summary,
                        "image": img_url,
                        "category": label.upper(),
                    }
                )
    except Exception:
        pass
    return out


def get_news(topic: str = "", limit: int = 5, force_refresh: bool = False) -> dict[str, Any]:
    clean_topic = (topic or "").strip()
    lim = max(1, min(20, int(limit or 5)))
    cache_key = (clean_topic.lower(), lim)
    now_ts = time.time()
    if not force_refresh and cache_key in _NEWS_CACHE:
        cached_ts, cached_val = _NEWS_CACHE[cache_key]
        if now_ts - cached_ts < 90:
            return cached_val

    topic_key = (
        clean_topic.lower()
        .replace("ü", "u")
        .replace("ı", "i")
        .replace("ö", "o")
        .replace("ş", "s")
        .replace("ç", "c")
        .replace("ğ", "g")
    )
    if not topic_key or topic_key in ("gundem", "turkiye", "turkiye gundemi", "son dakika"):
        cat_key = "gundem"
        label = "Türkiye Gündemi"
    elif topic_key in _TR_RSS_FEEDS:
        cat_key = topic_key
        label = clean_topic.capitalize()
    else:
        cat_key = ""
        label = clean_topic.capitalize()

    try:
        items: list[dict[str, Any]] = []
        if cat_key in _TR_RSS_FEEDS:
            feeds = _TR_RSS_FEEDS[cat_key]
            per_feed = max(4, (lim // len(feeds)) + 3)
            buckets: list[list[dict[str, Any]]] = []
            with ThreadPoolExecutor(max_workers=len(feeds)) as pool:
                futs = [pool.submit(_parse_tr_feed, src, url, label, per_feed) for src, url in feeds]
                for fut in futs:
                    try:
                        buckets.append(fut.result(timeout=6.0))
                    except Exception:
                        buckets.append([])

            # Interleave TRT Haber / NTV / CNN Türk so the holographic news wall has rich visual variety!
            seen_titles: set[str] = set()
            for idx in range(per_feed):
                for b in buckets:
                    if idx < len(b):
                        it = b[idx]
                        tk = re.sub(r"\W+", "", it["title"].lower())[:36]
                        if tk and tk not in seen_titles:
                            seen_titles.add(tk)
                            items.append(it)
                            if len(items) >= lim:
                                break
                if len(items) >= lim:
                    break

        # Fallback to Google News TR for custom search topics or if direct feeds fail
        if not items:
            if clean_topic and cat_key != "gundem":
                q = urllib.parse.quote_plus(f"{clean_topic} Türkiye")
                rss_url = f"https://news.google.com/rss/search?q={q}&hl=tr&gl=TR&ceid=TR:tr"
            else:
                rss_url = "https://news.google.com/rss?hl=tr&gl=TR&ceid=TR:tr"
            xml_text = _http_get_text(rss_url, timeout=8)
            root = ET.fromstring(xml_text)
            for item in root.findall(".//item")[:lim]:
                raw_title = html_lib.unescape((item.findtext("title") or "").strip())
                link = (item.findtext("link") or "").strip()
                pub = (item.findtext("pubDate") or "").strip()
                desc = (item.findtext("description") or "").strip()
                source_el = item.find("source")
                source = html_lib.unescape(source_el.text.strip()) if source_el is not None and source_el.text else ""
                clean_title = raw_title
                if source and clean_title.endswith(f" - {source}"):
                    clean_title = clean_title[: -len(f" - {source}")].strip()
                summary = _extract_rss_summary(desc, clean_title)
                if clean_title:
                    items.append(
                        {
                            "title": clean_title,
                            "link": link,
                            "source": source or "TÜRKİYE BASINI",
                            "published": pub,
                            "time_label": _format_news_time_tr(pub),
                            "summary": summary,
                            "image": "",
                            "category": label.upper(),
                        }
                    )

        if not items:
            return {"ok": False, "items": [], "message": "Şu an haber başlığı bulunamadı."}
        add_log("TOOL.NEWS", f"{len(items)} resimli haber çekildi ({label})")
        res = {
            "ok": True,
            "topic": label,
            "items": items[:lim],
            "message": f"{label} için son {len(items[:lim])} haber başlığını getirdim, efendim.",
        }
        _NEWS_CACHE[cache_key] = (now_ts, res)
        return res
    except Exception as exc:
        add_log("TOOL.NEWS", f"Haber hatası: {exc}", "WARN")
        return {"ok": False, "items": [], "message": f"Haber akışına ulaşılamadı: {exc}"}


def get_news_detail(url: str) -> dict[str, Any]:
    """Fetch and extract full readable Turkish article paragraphs + hero image for Hologram Reader."""
    clean_url = (url or "").strip()
    if not _is_safe_public_url(clean_url):
        return {"ok": False, "paragraphs": [], "message": "Geçersiz haber adresi."}

    now_ts = time.time()
    if clean_url in _NEWS_DETAIL_CACHE:
        ts, cached = _NEWS_DETAIL_CACHE[clean_url]
        if now_ts - ts < 600:
            return cached

    try:
        req = urllib.request.Request(
            clean_url,
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
                "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.7",
            },
        )
        with urllib.request.urlopen(req, timeout=6.5) as resp:
            page = resp.read().decode("utf-8", errors="replace")

        # Extract high-res og:image if available
        og_img = ""
        m_img = re.search(
            r'<meta[^>]+(?:property|name)=["\'](?:og:image|twitter:image)["\'][^>]+content=["\']([^"\']+)["\']',
            page,
            re.IGNORECASE,
        )
        if not m_img:
            m_img = re.search(
                r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+(?:property|name)=["\'](?:og:image|twitter:image)["\']',
                page,
                re.IGNORECASE,
            )
        if m_img:
            og_img = html_lib.unescape(m_img.group(1).strip())

        # Remove non-article sections before extracting paragraphs
        cleaned = re.sub(r"<(script|style|noscript|svg|nav|header|footer|aside|form)[^>]*>.*?</\1>", " ", page, flags=re.IGNORECASE | re.DOTALL)

        # Prefer <article> or <main> container when present
        scope = cleaned
        art_m = re.search(r"<article[^>]*>(.*?)</article>", cleaned, flags=re.IGNORECASE | re.DOTALL)
        if art_m and len(art_m.group(1)) > 250:
            scope = art_m.group(1)

        raw_ps = re.findall(r"<p[^>]*>(.*?)</p>", scope, flags=re.IGNORECASE | re.DOTALL)
        if len(raw_ps) < 2 and scope is not cleaned:
            raw_ps = re.findall(r"<p[^>]*>(.*?)</p>", cleaned, flags=re.IGNORECASE | re.DOTALL)

        skip_phrases = (
            "çerez",
            "cookie",
            "gizlilik politikası",
            "tüm hakları saklıdır",
            "abone ol",
            "bizi takip edin",
            "google news",
            "whatsapp kanal",
            "son dakika haberleri için",
            "ilginizi çekebilir",
            "haberlerimizi",
        )
        paragraphs: list[str] = []
        seen: set[str] = set()
        for rp in raw_ps:
            txt = html_lib.unescape(re.sub(r"<[^>]+>", " ", rp))
            txt = re.sub(r"\s+", " ", txt).strip()
            low = txt.lower()
            if len(txt) < 38:
                continue
            if any(sp in low for sp in skip_phrases):
                continue
            key = low[:48]
            if key in seen:
                continue
            seen.add(key)
            paragraphs.append(txt)
            if len(paragraphs) >= 18:
                break

        res = {"ok": True, "image": og_img, "paragraphs": paragraphs}
        _NEWS_DETAIL_CACHE[clean_url] = (now_ts, res)
        return res
    except Exception as exc:
        return {"ok": False, "paragraphs": [], "message": str(exc)}


def fetch_image_proxy(url: str) -> tuple[bytes | None, str]:
    """Safely fetch external news photo bytes for CORS-free Stark Canvas rendering."""
    clean_url = (url or "").strip()
    if not _is_safe_public_url(clean_url):
        return None, ""
    if clean_url in _IMG_PROXY_CACHE:
        return _IMG_PROXY_CACHE[clean_url]
    try:
        req = urllib.request.Request(
            clean_url,
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
                "Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
            },
        )
        with urllib.request.urlopen(req, timeout=6.0) as resp:
            ctype = (resp.headers.get("Content-Type") or "image/jpeg").split(";")[0].strip()
            if not ctype.startswith("image/"):
                return None, ""
            data = resp.read(4 * 1024 * 1024)
            if not data:
                return None, ""
            if len(_IMG_PROXY_CACHE) >= 48:
                _IMG_PROXY_CACHE.pop(next(iter(_IMG_PROXY_CACHE)))
            _IMG_PROXY_CACHE[clean_url] = (data, ctype)
            return data, ctype
    except Exception:
        return None, ""


_FINANCE_CACHE: tuple[float, dict[str, Any]] | None = None

_YAHOO_FINANCE_SPECS = [
    ("USDTRY", "USDTRY=X", "DOLAR / TL", "₺", "DÖVİZ", 2),
    ("EURTRY", "EURTRY=X", "EURO / TL", "₺", "DÖVİZ", 2),
    ("GBPTRY", "GBPTRY=X", "STERLİN / TL", "₺", "DÖVİZ", 2),
    ("XAUUSD", "GC=F", "ONS ALTIN", "$", "EMTİA", 1),
    ("XU100", "XU100.IS", "BIST 100", " puan", "BORSA", 1),
    ("BTCUSD", "BTC-USD", "BITCOIN", "$", "KRİPTO", 0),
    ("ETHUSD", "ETH-USD", "ETHEREUM", "$", "KRİPTO", 1),
]


def _fetch_yahoo_chart(ticker: str) -> dict[str, Any] | None:
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(ticker, safe='=.-')}?range=5d&interval=1h"
    try:
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"},
        )
        with urllib.request.urlopen(req, timeout=5.5) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="ignore"))
        res = (data.get("chart") or {}).get("result") or []
        if not res:
            return None
        r0 = res[0]
        meta = r0.get("meta") or {}
        closes = [float(c) for c in (((r0.get("indicators") or {}).get("quote") or [{}])[0].get("close") or []) if c is not None]
        price = float(meta.get("regularMarketPrice") or (closes[-1] if closes else 0.0))
        prev = float(meta.get("chartPreviousClose") or (closes[0] if closes else price))
        chg_pct = ((price - prev) / prev * 100.0) if prev else 0.0
        # Downsample sparkline cleanly to <= 36 points for silky 60 FPS canvas rendering
        if len(closes) > 36:
            step = len(closes) / 36.0
            spark = [round(closes[int(i * step)], 4) for i in range(36)]
            spark[-1] = round(price, 4)
        else:
            spark = [round(v, 4) for v in closes]
        return {
            "price": price,
            "prev": prev,
            "change_pct": round(chg_pct, 2),
            "high": round(max(closes) if closes else price, 4),
            "low": round(min(closes) if closes else price, 4),
            "spark": spark,
        }
    except Exception:
        return None


def get_finance_snapshot(force_refresh: bool = False) -> dict[str, Any]:
    """Fetch live Turkey FX, Gold (Gram & Ons), BIST 100, and Crypto prices + 5-day sparklines in parallel."""
    global _FINANCE_CACHE
    now_ts = time.time()
    if not force_refresh and _FINANCE_CACHE and (now_ts - _FINANCE_CACHE[0] < 60):
        return _FINANCE_CACHE[1]

    raw_map: dict[str, dict[str, Any]] = {}
    with ThreadPoolExecutor(max_workers=len(_YAHOO_FINANCE_SPECS)) as pool:
        futs = {pool.submit(_fetch_yahoo_chart, spec[1]): spec[0] for spec in _YAHOO_FINANCE_SPECS}
        for fut, key in futs.items():
            try:
                val = fut.result(timeout=6.0)
                if val:
                    raw_map[key] = val
            except Exception:
                pass

    items: list[dict[str, Any]] = []

    def _fmt_price(val: float, unit: str, dec: int) -> str:
        if dec == 0:
            s = f"{val:,.0f}"
        else:
            s = f"{val:,.{dec}f}"
        # Turkish display formatting (dots for thousands, comma for decimals)
        s = s.replace(",", "_").replace(".", ",").replace("_", ".")
        if unit == "$":
            return f"${s}"
        if unit == "₺":
            return f"₺{s}"
        return f"{s}{unit}"

    # Build ordered list with computed Gram Altın (TL) right after USD/EUR!
    for code, _ticker, name, unit, cat, dec in _YAHOO_FINANCE_SPECS:
        d = raw_map.get(code)
        if not d:
            continue
        items.append(
            {
                "code": code,
                "name": name,
                "category": cat,
                "price": d["price"],
                "price_str": _fmt_price(d["price"], unit, dec),
                "high_str": _fmt_price(d["high"], unit, dec),
                "low_str": _fmt_price(d["low"], unit, dec),
                "change_pct": d["change_pct"],
                "spark": d["spark"],
            }
        )
        # Insert computed Gram Altın (TL) right after EUR/TRY!
        if code == "EURTRY" and "USDTRY" in raw_map and "XAUUSD" in raw_map:
            usd_d = raw_map["USDTRY"]
            xau_d = raw_map["XAUUSD"]
            gram_price = (xau_d["price"] * usd_d["price"]) / 31.1034768
            gram_prev = (xau_d["prev"] * usd_d["prev"]) / 31.1034768
            gram_chg = round(((gram_price - gram_prev) / gram_prev * 100.0) if gram_prev else 0.0, 2)
            # Build proportional 5-day Gram Altın sparkline
            n_pts = min(len(usd_d["spark"]), len(xau_d["spark"]))
            if n_pts >= 4:
                g_spark = [
                    round((xau_d["spark"][-n_pts + i] * usd_d["spark"][-n_pts + i]) / 31.1034768, 2)
                    for i in range(n_pts)
                ]
            else:
                g_spark = [round(gram_prev, 2), round(gram_price, 2)]
            items.append(
                {
                    "code": "GAUTRY",
                    "name": "GRAM ALTIN",
                    "category": "ALTIN",
                    "price": gram_price,
                    "price_str": _fmt_price(gram_price, "₺", 2),
                    "high_str": _fmt_price(max(g_spark), "₺", 2),
                    "low_str": _fmt_price(min(g_spark), "₺", 2),
                    "change_pct": gram_chg,
                    "spark": g_spark,
                }
            )

    if not items:
        return {"ok": False, "items": [], "message": "Piyasa verilerine ulaşılamadı."}

    tr_now = datetime.now(timezone(timedelta(hours=3))).strftime("%H:%M")
    res = {
        "ok": True,
        "updated": tr_now,
        "items": items,
        "message": f"{len(items)} canlı piyasa verisi güncellendi ({tr_now}).",
    }
    _FINANCE_CACHE = (now_ts, res)
    add_log("TOOL.FIN", f"{len(items)} canlı piyasa verisi çekildi")
    return res


_FIN_CHART_CACHE: dict[tuple[str, str], tuple[float, dict[str, Any]]] = {}

_FIN_RANGE_MAP: dict[str, tuple[str, str, str]] = {
    "1d": ("1d", "5m", "GÜNLÜK"),
    "5d": ("5d", "1h", "HAFTALIK"),
    "1mo": ("1mo", "1d", "AYLIK"),
    "6mo": ("6mo", "1d", "6 AYLIK"),
    "1y": ("1y", "1wk", "YILLIK"),
}

_TR_SHORT_MONTHS = ["", "Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"]


def _fmt_fin_val(val: float, unit: str, dec: int) -> str:
    s = f"{val:,.0f}" if dec == 0 else f"{val:,.{dec}f}"
    s = s.replace(",", "_").replace(".", ",").replace("_", ".")
    if unit == "$":
        return f"${s}"
    if unit == "₺":
        return f"₺{s}"
    return f"{s}{unit}"


def _fetch_yahoo_series(ticker: str, y_range: str, y_interval: str) -> list[tuple[int, float]]:
    url = (
        f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(ticker, safe='=.-')}"
        f"?range={y_range}&interval={y_interval}"
    )
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"},
    )
    with urllib.request.urlopen(req, timeout=6.0) as resp:
        data = json.loads(resp.read().decode("utf-8", errors="ignore"))
    res = (data.get("chart") or {}).get("result") or []
    if not res:
        return []
    r0 = res[0]
    timestamps = r0.get("timestamp") or []
    closes = ((r0.get("indicators") or {}).get("quote") or [{}])[0].get("close") or []
    out: list[tuple[int, float]] = []
    for ts, c in zip(timestamps, closes):
        if ts is not None and c is not None:
            out.append((int(ts), float(c)))
    return out


def get_finance_chart(code: str, range_key: str = "5d") -> dict[str, Any]:
    """Fetch detailed multi-timeframe series (1d, 5d, 1mo, 6mo, 1y) for any Stark Finance asset including Gram Altın."""
    c_up = (code or "").strip().upper()
    r_key = range_key if range_key in _FIN_RANGE_MAP else "5d"
    cache_key = (c_up, r_key)
    now_ts = time.time()
    if cache_key in _FIN_CHART_CACHE and (now_ts - _FIN_CHART_CACHE[cache_key][0] < 120):
        return _FIN_CHART_CACHE[cache_key][1]

    y_range, y_interval, range_label = _FIN_RANGE_MAP[r_key]
    spec_map = {s[0]: s for s in _YAHOO_FINANCE_SPECS}

    try:
        if c_up == "GAUTRY":
            unit, dec, name = "₺", 2, "GRAM ALTIN"
            with ThreadPoolExecutor(max_workers=2) as pool:
                f_xau = pool.submit(_fetch_yahoo_series, "GC=F", y_range, y_interval)
                f_usd = pool.submit(_fetch_yahoo_series, "USDTRY=X", y_range, y_interval)
                xau_pts = f_xau.result(timeout=6.5)
                usd_pts = f_usd.result(timeout=6.5)
            if not xau_pts or not usd_pts:
                return {"ok": False, "message": "Gram Altın geçmiş verisi alınamadı."}
            # Align by nearest USDTRY timestamp for accurate Gram Altın TL curve
            series: list[tuple[int, float]] = []
            u_idx = 0
            for ts, xau_p in xau_pts:
                while u_idx + 1 < len(usd_pts) and abs(usd_pts[u_idx + 1][0] - ts) <= abs(usd_pts[u_idx][0] - ts):
                    u_idx += 1
                usd_p = usd_pts[u_idx][1]
                series.append((ts, (xau_p * usd_p) / 31.1034768))
        else:
            spec = spec_map.get(c_up)
            if not spec:
                return {"ok": False, "message": f"Bilinmeyen sembol: {c_up}"}
            _, ticker, name, unit, _, dec = spec
            series = _fetch_yahoo_series(ticker, y_range, y_interval)

        if len(series) < 2:
            return {"ok": False, "message": "Bu zaman aralığı için yeterli grafik verisi yok."}

        # Downsample cleanly to <= 64 points for razor-sharp 60 FPS canvas chart
        if len(series) > 64:
            step = len(series) / 64.0
            sampled = [series[int(i * step)] for i in range(64)]
            sampled[-1] = series[-1]
        else:
            sampled = series

        tr_tz = timezone(timedelta(hours=3))
        points: list[dict[str, Any]] = []
        for ts, val in sampled:
            dt = datetime.fromtimestamp(ts, tz=tr_tz)
            if r_key == "1d":
                t_lbl = dt.strftime("%H:%M")
            elif r_key == "5d":
                t_lbl = f"{dt.day:02d} {_TR_SHORT_MONTHS[dt.month]} {dt.strftime('%H:%M')}"
            elif r_key in ("1mo", "6mo"):
                t_lbl = f"{dt.day:02d} {_TR_SHORT_MONTHS[dt.month]}"
            else:
                t_lbl = f"{_TR_SHORT_MONTHS[dt.month]} {str(dt.year)[2:]}"
            points.append({"p": round(val, 4), "t": t_lbl, "s": _fmt_fin_val(val, unit, dec)})

        vals = [p["p"] for p in points]
        first_v = vals[0]
        last_v = vals[-1]
        high_v = max(vals)
        low_v = min(vals)
        avg_v = sum(vals) / len(vals)
        chg_abs = last_v - first_v
        chg_pct = round(((last_v - first_v) / first_v * 100.0) if first_v else 0.0, 2)
        sign = "+" if chg_abs >= 0 else "-"

        out = {
            "ok": True,
            "code": c_up,
            "name": name,
            "range": r_key,
            "range_label": range_label,
            "unit": unit,
            "dec": dec,
            "price": last_v,
            "price_str": _fmt_fin_val(last_v, unit, dec),
            "open_str": _fmt_fin_val(first_v, unit, dec),
            "high_str": _fmt_fin_val(high_v, unit, dec),
            "low_str": _fmt_fin_val(low_v, unit, dec),
            "avg_str": _fmt_fin_val(avg_v, unit, dec),
            "change_abs_str": f"{sign}{_fmt_fin_val(abs(chg_abs), unit, dec)}",
            "change_pct": chg_pct,
            "points": points,
        }
        _FIN_CHART_CACHE[cache_key] = (now_ts, out)
        return out
    except Exception as exc:
        return {"ok": False, "message": f"Grafik yüklenemedi: {exc}"}


def search_knowledge(query: str) -> dict[str, Any]:
    """Query Wikipedia TR (full search + summary), EN fallback, and DuckDuckGo for factual Q&A."""
    clean = query.strip()
    if not clean:
        return {"ok": False, "message": "Arama sorgusu boş."}

    # 1. Wikipedia TR & EN (use full text search API for much higher hit rate than opensearch)
    for lang in ("tr", "en"):
        try:
            search_url = (
                f"https://{lang}.wikipedia.org/w/api.php?"
                + urllib.parse.urlencode(
                    {
                        "action": "query",
                        "list": "search",
                        "srsearch": clean,
                        "srlimit": 2,
                        "format": "json",
                    }
                )
            )
            res = _http_get_json(search_url, timeout=7)
            hits = (res.get("query") or {}).get("search") or []
            if not hits:
                continue
            title = hits[0]["title"]
            summary_url = f"https://{lang}.wikipedia.org/api/rest_v1/page/summary/{urllib.parse.quote(title)}"
            summary_data = _http_get_json(summary_url, timeout=7)
            extract = (summary_data.get("extract") or "").strip()
            page_url = summary_data.get("content_urls", {}).get("desktop", {}).get("page", "")
            if extract and len(extract) > 35:
                # Keep spoken summary concise (first 2-3 sentences)
                sentences = re.split(r"(?<=[.!?])\s+", extract)
                concise = " ".join(sentences[:3]).strip()
                if len(concise) > 420:
                    concise = concise[:415].rsplit(" ", 1)[0] + "..."
                add_log("TOOL.WIKI", f"Bilgi bulundu ({lang}): {title}")
                return {
                    "ok": True,
                    "title": title,
                    "summary": extract[:680],
                    "concise": concise,
                    "url": page_url,
                    "source": f"Wikipedia ({lang.upper()})",
                    "message": concise,
                }
        except Exception:
            continue

    # 2. DuckDuckGo Instant Answer API fallback
    try:
        ddg_url = "https://api.duckduckgo.com/?" + urllib.parse.urlencode(
            {"q": clean, "format": "json", "no_html": 1, "skip_disambig": 1}
        )
        ddg = _http_get_json(ddg_url, timeout=6)
        abstract = (ddg.get("AbstractText") or "").strip()
        heading = (ddg.get("Heading") or clean).strip()
        abs_url = (ddg.get("AbstractURL") or "").strip()
        if abstract:
            concise = abstract[:400].rsplit(" ", 1)[0] + ("..." if len(abstract) > 400 else "")
            add_log("TOOL.DDG", f"Anlık bilgi bulundu: {heading}")
            return {
                "ok": True,
                "title": heading,
                "summary": abstract[:650],
                "concise": concise,
                "url": abs_url,
                "source": "DuckDuckGo",
                "message": concise,
            }
    except Exception:
        pass

    return {
        "ok": False,
        "message": f"'{clean}' hakkında doğrudan özet bulamadım; dilerseniz tarayıcıda Google araması açabilirim.",
    }


def evaluate_math(expression: str) -> dict[str, Any]:
    """Safely evaluate mathematical expressions using SymPy."""
    expr = expression.lower().strip()
    replacements = [
        ("çarpı", "*"),
        ("carpi", "*"),
        ("kere", "*"),
        ("x", "*"),
        ("×", "*"),
        ("bölü", "/"),
        ("bolu", "/"),
        ("÷", "/"),
        ("artı", "+"),
        ("arti", "+"),
        ("eksi", "-"),
        ("üssü", "**"),
        ("ussu", "**"),
        ("^", "**"),
        (",", "."),
    ]
    for src, dst in replacements:
        expr = expr.replace(src, dst)
    # Strip trailing Turkish question words
    expr = re.sub(r"(kaç\s*eder|kac\s*eder|kaçtır|kactir|hesapla|nedir|\?)", "", expr).strip()
    # Validate allowed characters only
    if not expr or not re.fullmatch(r"[0-9\.\+\-\*\/\(\)\s%]+", expr):
        return {"ok": False, "message": "Geçerli bir matematiksel ifade algılayamadım."}
    try:
        val = sp.sympify(expr).evalf(10)
        # Format cleanly
        if val == int(val):
            formatted = str(int(val))
        else:
            formatted = f"{float(val):.6g}"
        add_log("TOOL.MATH", f"{expr} = {formatted}")
        return {
            "ok": True,
            "expression": expr,
            "result": formatted,
            "message": f"{expr} işleminin sonucu {formatted}, efendim.",
        }
    except Exception as exc:
        return {"ok": False, "message": f"Hesaplama yapılamadı: {exc}"}


def translate_text(text: str, target_lang: str = "en") -> dict[str, Any]:
    """Translate text instantly via public Google Translate endpoint (no API key required)."""
    clean = text.strip()
    if not clean:
        return {"ok": False, "message": "Çevrilecek metin boş."}
    try:
        url = "https://translate.googleapis.com/translate_a/single?" + urllib.parse.urlencode(
            {"client": "gtx", "sl": "auto", "tl": target_lang, "dt": "t", "q": clean}
        )
        data = _http_get_json(url, timeout=6)
        translated = "".join(seg[0] for seg in (data[0] or []) if seg and seg[0]).strip()
        lang_names = {"en": "İngilizce", "tr": "Türkçe", "de": "Almanca", "fr": "Fransızca", "es": "İspanyolca"}
        lname = lang_names.get(target_lang, target_lang.upper())
        if translated:
            add_log("TOOL.TRANS", f"{clean[:30]} -> {translated[:30]} ({target_lang})")
            return {
                "ok": True,
                "source": clean,
                "translated": translated,
                "target_lang": target_lang,
                "message": f"{lname} karşılığı: {translated}",
            }
        return {"ok": False, "message": "Çeviri sonucu boş döndü."}
    except Exception as exc:
        return {"ok": False, "message": f"Çeviri yapılamadı: {exc}"}
