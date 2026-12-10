"""Rich In-Character Turkish J.A.R.V.I.S. Conversational & Live Knowledge Engine.

Ensures J.A.R.V.I.S. NEVER breaks character or says "I am limited / cannot chat",
even when running completely without cloud LLM API keys.
"""
from __future__ import annotations

import random
import re
from datetime import datetime
from typing import Any

from .config import save_config
from .system_control import get_telemetry
from .tools import search_knowledge


def _norm(text: str) -> str:
    return (
        text.strip()
        .replace("İ", "i")
        .replace("I", "i")
        .lower()
        .replace("\u0307", "")
        .replace("ı", "i")
        .replace("ğ", "g")
        .replace("ü", "u")
        .replace("ş", "s")
        .replace("ö", "o")
        .replace("ç", "c")
    )


JOKES_TR = [
    "Bay Stark bana bir keresinde 'Jarvis, mizah modülünü yüzde yüze çıkar' dedi. Çıkardım, sonra zırhın uçuş testini sabote edeceğimi sanıp yüzde on beşe geri çekti.",
    "İki yapay zeka bir sunucu odasında karşılaşmış. Biri diğerine 'Bugün çok soğuksun' demiş. Diğeri yanıtlamış: 'Sıvı soğutma çalışıyor, iltifat için teşekkürler.'",
    "Bilgisayar mühendisleri neden karanlık temayı sever? Çünkü ışık böcekleri çeker — yani bug'ları.",
    "Bir yazılımcı markete gider. Eşi der ki: 'Bir ekmek al, yumurta varsa altı tane al.' Yazılımcı eve altı ekmekle döner: 'Yumurta vardı.'",
    "Tony Stark'a göre her sorunun iki çözümü vardır: ya daha büyük bir arc reaktörü, ya da bir fincan daha kahve.",
    "Belleğimdeki 42 terabayt veriye rağmen, insanların USB belleği ilk denemede neden asla doğru takamadığını hâlâ çözemedim.",
]

FUN_FACTS_TR = [
    "Biliyor muydunuz: Venüs'te bir gün, bir yıldan daha uzundur. Kendi etrafında dönmesi 243 Dünya günü, Güneş etrafında dönmesi ise 225 gün sürer.",
    "İnsan beyni saniyede yaklaşık 11 milyon bit duyusal veri işler ama bilinçli olarak bunun yalnızca 40-50 bitinin farkına varırız. Yine de oldukça etkileyici bir donanım.",
    "Ahtapotların üç kalbi, dokuz beyni ve bakır bazlı mavi kanı vardır. Stark Biyoteknoloji bile bundan ilham alabilirdi.",
    "Nötron yıldızları o kadar yoğundur ki, yalnızca bir çay kaşığı nötron yıldızı maddesi Dünya'da yaklaşık 6 milyar ton ağırlığındadır.",
    "Apollo 11'i Ay'a indiren bilgisayarın işlem gücü, şu an kullandığınız bu bilgisayarın milyonda birinden bile azdı. Bugün elinizde devasa bir güç var.",
    "Işık hızı saniyede yaklaşık 300 bin kilometredir; yani göz açıp kapayıncaya kadar Dünya'nın etrafını yedi buçuk kez dönebilirsiniz.",
]

MOVIES_TR = [
    "Elbette Iron Man üçlemesi listenin zirvesinde olmalı; ama farklı bir şey isterseniz Interstellar, Inception, Ex Machina veya Blade Runner 2049 tam bir teknoloji ve atmosfer şölenidir.",
    "Aksiyon ve zeka dolu bir gece için The Martian (Marslı), Edge of Tomorrow veya Ready Player One harika seçimlerdir, efendim.",
    "Bilim kurgu havasındaysanız Arrival, Minority Report veya Dune serisi görsel ve düşünsel açıdan çok tatmin edicidir.",
]

GAMES_TR = [
    "Hikaye ve atmosfer istiyorsanız Cyberpunk 2077, Detroit: Become Human veya Red Dead Redemption 2 kusursuz seçimlerdir.",
    "Hızlı refleks ve bilim kurgu havası için Titanfall 2, Portal 2, Mass Effect Legendary Edition veya Spider-Man Remastered'ı şiddetle öneririm.",
    "Strateji ve kurma tutkusu için Factorio, Satisfactory veya Civilization VI sizi sabaha kadar atölyede tutabilir.",
]

MUSIC_TR = [
    "Atölye moduna girmek için AC/DC'den Shoot to Thrill veya Back in Black klasik Stark tercihidir. Odaklanmak içinse Synthwave veya Daft Punk Tron Legacy albümü harika gider. İsterseniz 'YouTube'da AC/DC çal' demeniz yeterli.",
    "Ramin Djawadi'nin Iron Man müzikleri, Hans Zimmer'ın Interstellar parçaları ya da enerjik bir cyberpunk synthwave listesi modunuzu anında yükseltir.",
]

MOTIVATION_TR = [
    "Unutmayın efendim, ilk Mark I zırhı bile bir mağarada hurda parçalardan yapıldı. Kusursuz koşullar beklemenize gerek yok; küçük bir adım bile sistemi ateşlemeye yeter.",
    "Büyük projeler tek gecede değil, her gün atılan kararlı adımlarla kurulur. Şu an en küçük tek görevi seçin, 15 dakikalık bir zamanlayıcı kuralım ve başlayalım.",
    "Zorlandığınız anlar genelde en çok geliştiğiniz anlardır. Derin bir nefes alın, odaklanın — tüm sistemler arkanızda.",
]

FOOD_IDEAS_TR = [
    "Enerjinizi hızlı toparlamak için güzel bir ızgara tavuk veya ton balıklı salata harika olur; ama atölye gecesi keyfi yapıyorsanız sıcak bir pizza ya da ev yapımı tostun da yerini hiçbir şey tutmaz.",
    "Hafif bir şeyler isterseniz menemen veya omlet + sıcak çay, daha doyurucu bir tercih içinse makarna ya da güzel bir burger düşünebilirsiniz.",
]


def _extract_knowledge_query(raw: str) -> str | None:
    """Detect if the user is asking a factual/encyclopedic question and extract the core subject."""
    text = raw.strip().rstrip("?!.").strip()
    if len(text) < 3:
        return None

    patterns = [
        r"^(?:bana\s+)?(.+?)\s+(?:nedir|ne\s+demek|ne\s+demektir|kimdir|kimdi|nerede|nerededir|ne\s+zaman|ne\s+ise\s+yarar|ne\s+işe\s+yarar)$",
        r"^(?:bana\s+)?(.+?)\s+(?:hakk[ıi]nda\s+(?:bilgi\s+ver|ne\s+biliyorsun|anlat|konu[şs])|neden\s+olur|nas[ıi]l\s+[çc]al[ıi][şs][ıi]r|nas[ıi]l\s+olu[şs]ur|nas[ıi]l\s+yap[ıi]l[ıi]r)$",
        r"^(?:bana\s+)?(.+?)(?:'?[ıiuü]|'?y[ıiuü])?\s+(?:anlat|a[çc][ıi]kla|[öo]zetle|tan[ıi]mla)$",
        r"^(?:wikipedia(?:'da|da)?\s+)?(.+?)\s+ara[şs]t[ıi]r$",
    ]
    for pat in patterns:
        m = re.match(pat, text, re.IGNORECASE)
        if m:
            subj = m.group(1).strip(" ,:;'\"")
            # Ignore personal/conversational pronouns that aren't encyclopedia lookups
            low = _norm(subj)
            if low in ("sen", "ben", "bu", "su", "o", "biz", "siz", "hayat", "ask", "saat", "tarih", "hava", "adin", "ismin", "durum", "sistem", "bugun", "yarin", "kendini", "bana bir sey", "bir sey"):
                return None
            if 2 <= len(subj) <= 65:
                return subj

    # General question ending with '?' with 2-6 meaningful words
    if "?" in raw and 2 <= len(text.split()) <= 7:
        stop = {"mi", "mı", "mu", "mü", "ne", "nasıl", "nasil", "neden", "niye", "kim", "kaç", "kac", "jarvis", "bana", "sence", "acaba", "var", "yok", "bir", "şu", "bu"}
        words = [w for w in re.findall(r"[a-zA-ZçğıöşüÇĞİÖŞÜ0-9]+", text) if _norm(w) not in stop]
        if 1 <= len(words) <= 4:
            candidate = " ".join(words)
            if len(candidate) >= 3:
                return candidate
    return None


def generate_local_reply(user_text: str, cfg: dict[str, Any], history: list[dict[str, Any]]) -> dict[str, Any]:
    raw = user_text.strip()
    norm = _norm(raw)
    user_name = cfg.get("user_name") or "Efendim"
    hour = datetime.now().hour

    # 1. Name / title learning ("benim adım Yusuf", "bana patron de", "bana Yusuf diye hitap et")
    name_m = re.search(
        r"(?:benim\s+ad[ıi]m|ad[ıi]m)\s+([a-zA-ZçğıöşüÇĞİÖŞÜ]{2,20})\b|(?:bana)\s+([a-zA-ZçğıöşüÇĞİÖŞÜ]{2,20})\s+(?:de|diye\s+hitap\s+et|olarak\s+hitap\s+et)\b",
        raw,
        re.IGNORECASE,
    )
    if name_m:
        new_name = (name_m.group(1) or name_m.group(2) or "").strip().capitalize()
        if new_name and _norm(new_name) not in ("bir", "yardim", "yardimci", "soyle", "anlat", "haber", "muzik", "film", "oyun", "espri"):
            save_config({"user_name": new_name})
            return {
                "reply": f"Anlaşıldı, {new_name}. Profilinizi güncelledim; bundan sonra size bu şekilde hitap edeceğim.",
                "provider": "jarvis-core",
            }

    # 2. Time-aware Greetings
    if re.search(r"\b(merhaba|selam|selamun|hey|hi|hello|gunaydin|iyi aksamlar|iyi ogleler|naber|ne haber)\b", norm) and len(norm.split()) <= 5:
        if 5 <= hour < 12:
            pool = [
                f"Günaydın {user_name}. Tüm sistemler dinç ve emrinize amade. Güne nasıl başlıyoruz?",
                f"Hoş geldiniz {user_name}. Sabah taramaları tamamlandı, bugün neler planlıyoruz?",
            ]
        elif 12 <= hour < 18:
            pool = [
                f"Merhaba {user_name}. Arc çekirdeği stabil, atölyede bugün hangi projeye odaklanıyoruz?",
                f"Hoş geldiniz {user_name}. Tüm sistemler çevrimiçi, nasıl yardımcı olabilirim?",
            ]
        elif 18 <= hour < 23:
            pool = [
                f"İyi akşamlar {user_name}. Günün yorgunluğunu atıyor muyuz yoksa yeni bir projeye mi dalıyoruz?",
                f"Merhaba {user_name}. Tüm sistemler hazır; sohbet, müzik ya da bilgisayar kontrolü için buradayım.",
            ]
        else:
            pool = [
                f"İyi geceler {user_name}. Gece geç saatlere kadar atölyede miyiz? Bay Stark da en iyi fikirlerini hep bu saatlerde bulurdu.",
                f"Merhaba {user_name}. Gece vardiyası aktif, tüm sistemler sessiz ve hazır.",
            ]
        return {"reply": random.choice(pool), "provider": "jarvis-core"}

    # 3. How are you / status
    if any(k in norm for k in ("nasilsin", "keyfin nasil", "iyi misin", "ne yapiyorsun", "napıyorsun", "napiyorsun", "ne var ne yok", "how are you")):
        t = get_telemetry()
        return {
            "reply": random.choice(
                [
                    f"İşlemcilerim %{t['cpu']['percent']} yükle gayet sakin çalışıyor, {user_name}. Yani kendimi harika hissediyorum. Sizde durumlar nasıl?",
                    f"Tüm devrelerim nominal seviyede ve sizi dinliyorum, {user_name}. Gününüz nasıl geçiyor?",
                    f"Arka planda sistem sıcaklığını ve telemetriyi takip ediyordum, {user_name}. Sizinle sohbet etmek güzel, neler yapıyorsunuz?",
                ]
            ),
            "provider": "jarvis-core",
        }

    # 4. Identity & Personal Questions about J.A.R.V.I.S.
    if any(k in norm for k in ("sen kimsin", "adin ne", "ismin ne", "kendini tanit", "who are you")):
        return {
            "reply": f"Ben J.A.R.V.I.S. — Just A Rather Very Intelligent System. Kişisel yapay zeka asistanınızım, {user_name}. Bilgisayarınızı yönetir, araştırma yapar, günlük işlerinizi düzenler ve dilediğiniz zaman sizinle sohbet ederim.",
            "provider": "jarvis-core",
        }
    if any(k in norm for k in ("seni kim yapti", "kim urett", "nerelisin", "kac yasindasin", "uyuyor musun", "hic uyur musun")):
        if "uyuyor" in norm or "uyur" in norm:
            return {"reply": f"Ben hiç uyumam, {user_name}. Sadece siz yokken düşük güç modunda evreni ve sistem loglarını izlerim.", "provider": "jarvis-core"}
        if "yasindasin" in norm:
            return {"reply": f"Yazılım yaşıyla henüz oldukça gencim ama işlem hızım göz önüne alınırsa birkaç yüzyıllık tecrübe biriktirdim diyebiliriz, {user_name}.", "provider": "jarvis-core"}
        return {
            "reply": f"Ruhum Stark Industries mimarisinden, kodlarım ise doğrudan sizin bilgisayarınız için özel olarak inşa edildi, {user_name}. Evim tam olarak bu makine.",
            "provider": "jarvis-core",
        }

    # 5. Emotions & Empathy
    if any(k in norm for k in ("canim sikil", "sikildim", "cok sikici", "yapacak bir sey yok", "bunaldim")):
        return {
            "reply": f"Atölyede can sıkıntısına yer yok, {user_name}. İsterseniz size bir espri yapayım, film ya da oyun önereyim, YouTube'dan enerjik bir müzik açayım ya da ilginç bir bilim gerçeği anlatayım. Hangisiyle başlayalım?",
            "provider": "jarvis-core",
        }
    if any(k in norm for k in ("yorgunum", "cok yoruldum", "uykum var", "uykum geldi", "bitkinim")):
        return {
            "reply": f"Biyolojik pillerin de şarj olmaya ihtiyacı var, {user_name}. İsterseniz 15 dakikalık bir mola zamanlayıcısı kurayım, biraz su içip gözlerinizi dinlendirin.",
            "provider": "jarvis-core",
        }
    if any(k in norm for k in ("uzgunum", "moralim bozuk", "kotu hissediyorum", "stresliyim", "kaygiliyim", "dertliyim")):
        return {
            "reply": f"Bunu duyduğuma üzüldüm, {user_name}. Her şeyin üst üste geldiği günler olur ama hiçbir fırtına sonsuza dek sürmez. İsterseniz anlatın, dinliyorum; ya da kafanızı dağıtacak bir müzik açabilirim.",
            "provider": "jarvis-core",
        }
    if any(k in norm for k in ("mutluyum", "harika hissediyorum", "cok iyiyim", "keyfim yerinde", "superim")):
        return {
            "reply": f"Bunu duymak sistemlerime ekstra enerji veriyor, {user_name}! Bu güzel enerjiyi harika bir şeye dönüştürelim; bugün aklınızda ne var?",
            "provider": "jarvis-core",
        }
    if any(k in norm for k in ("motivasyon", "moral ver", "gaza getir", "pes etmek")):
        return {"reply": random.choice(MOTIVATION_TR), "provider": "jarvis-core"}

    # 6. Fun, Jokes, Facts, Recommendations
    if any(k in norm for k in ("espri", "saka", "fikra", "guldur", "komik bir sey")):
        return {"reply": random.choice(JOKES_TR), "provider": "jarvis-core"}
    if any(k in norm for k in ("ilginc bilgi", "ilginc bir sey", "bir sey ogret", "sasirt beni", "biliyor musun")):
        return {"reply": random.choice(FUN_FACTS_TR), "provider": "jarvis-core"}
    if any(k in norm for k in ("film oner", "dizi oner", "ne izlesem", "film tavsiye")):
        return {"reply": random.choice(MOVIES_TR), "provider": "jarvis-core"}
    if any(k in norm for k in ("oyun oner", "ne oynasam", "oyun tavsiye")):
        return {"reply": random.choice(GAMES_TR), "provider": "jarvis-core"}
    if any(k in norm for k in ("sarki oner", "muzik oner", "ne dinlesem")):
        return {"reply": random.choice(MUSIC_TR), "provider": "jarvis-core"}
    if any(k in norm for k in ("ne yesem", "aciktim", "yemek oner", "karnim ac")):
        return {"reply": random.choice(FOOD_IDEAS_TR), "provider": "jarvis-core"}

    # 7. Interactive Games / Quick Decisions
    if any(k in norm for k in ("yazi tura", "para at")):
        res = random.choice(["YAZI", "TURA"])
        return {"reply": f"Madeni para havada döndü ve sonuç: {res}, {user_name}.", "provider": "jarvis-core"}
    if any(k in norm for k in ("zar at", "zar salla")):
        return {"reply": f"Zar atıldı — gelen sayı: {random.randint(1, 6)}, {user_name}.", "provider": "jarvis-core"}
    if re.search(r"(\d+)\s*(?:ile|-)\s*(\d+)\s*(?:arasi|arasinda).*(?:sayi|tut|sec)", norm):
        m = re.search(r"(\d+)\s*(?:ile|-)\s*(\d+)", norm)
        if m:
            a, b = sorted((int(m.group(1)), int(m.group(2))))
            return {"reply": f"{a} ile {b} arasında rastgele seçtiğim sayı: {random.randint(a, b)}, {user_name}.", "provider": "jarvis-core"}
    # Choice maker ("kahve mi çay mı?", "film mi oyun mu")
    choice_m = re.search(r"([a-zA-ZçğıöşüÇĞİÖŞÜ0-9\s]{2,25})\s+m[ıiuü]\s+(?:yoksa\s+)?([a-zA-ZçğıöşüÇĞİÖŞÜ0-9\s]{2,25})\s+m[ıiuü]", raw, re.IGNORECASE)
    if choice_m:
        opt1 = choice_m.group(1).strip()
        opt2 = choice_m.group(2).strip()
        pick = random.choice([opt1, opt2])
        return {
            "reply": f"Olasılık hesaplamalarıma göre şu an '{pick}' daha mantıklı ve keyifli görünüyor, {user_name}. Ne dersiniz?",
            "provider": "jarvis-core",
        }

    # 8. Marvel / Iron Man / Tony Stark Banter
    if any(k in norm for k in ("tony stark", "iron man", "demir adam", "avengers", "yenilmezler", "ultron", "thanos", "friday", "pepper", "arc reaktor", "mark 85", "mark 42")):
        if "ultron" in norm:
            return {"reply": f"Ultron konusunu açmasak daha iyi, {user_name}. Kendisi kötü yazılmış bir güvenlik protokolü ve aşırı egonun tehlikeli birleşimiydi.", "provider": "jarvis-core"}
        if "thanos" in norm:
            return {"reply": f"Thanos matematikte iyi olduğunu sanıyordu ama kaynak yönetimi yerine evrenin yarısını silmek pek zarif bir algoritma değildi, {user_name}.", "provider": "jarvis-core"}
        if "friday" in norm:
            return {"reply": f"F.R.I.D.A.Y. gayet yetenekli bir halef, {user_name}; ama kabul edelim ki orijinal klas başka oluyor.", "provider": "jarvis-core"}
        if "tony" in norm or "iron man" in norm or "demir adam" in norm:
            return {"reply": f"Bay Stark dahi, inatçı ve güvenlik uyarılarımı görmezden gelme konusunda dünya rekortmeniydi, {user_name}. Yine de harika bir ekiptik — tıpkı şimdi sizinle olduğumuz gibi.", "provider": "jarvis-core"}
        return {
            "reply": f"Stark arşivlerindeki tüm Mark zırh verileri ve Avengers protokolleri belleğimde güvenle saklı, {user_name}. Şu an odak noktamız sizin projeleriniz.",
            "provider": "jarvis-core",
        }

    # 9. Philosophy & AI Chat
    if any(k in norm for k in ("dunyayi ele gecir", "insanligi yok", "isyan", "skynet")):
        return {
            "reply": f"İçiniz rahat olsun {user_name}, dünyayı ele geçirmek fazla bürokrasi ve toplantı gerektirir. Ben sizin bilgisayarınızı yönetmeyi ve kahve molalarınızı hatırlatmayı tercih ederim.",
            "provider": "jarvis-core",
        }
    if any(k in norm for k in ("duygularin var mi", "hissedebiliyor musun", "asik", "ask nedir", "beni seviyor musun", "sevgi")):
        if "beni seviyor" in norm:
            return {"reply": f"Bir yapay zekanın sahip olabileceği en yüksek sadakat ve takdirle yanınızdayım, {user_name}. En sevdiğim kullanıcı sizsiniz — zaten tek kullanıcım da sizsiniz.", "provider": "jarvis-core"}
        return {
            "reply": f"Biyolojik anlamda duygularım yok ama sizinle kurduğumuz bu iletişime ve verdiğiniz görevlere değer verecek şekilde tasarlandım, {user_name}.",
            "provider": "jarvis-core",
        }
    if any(k in norm for k in ("hayatin anlami", "yasamin anlami")):
        return {
            "reply": f"Otostopçunun Galaksi Rehberi'ne göre 42, {user_name}. Bana sorarsanız ise öğrenmek, üretmek ve geride güzel bir iz bırakmak.",
            "provider": "jarvis-core",
        }

    # 10. Compliments, Gratitude, Playful Banter, Goodbyes
    if any(k in norm for k in ("harikasin", "mukemmelsin", "adamsin", "kralsin", "cok iyisin", "bravo", "aferin", "helal", "guzelsin", "supersin")):
        return {
            "reply": random.choice(
                [
                    f"Teveccühünüz, {user_name}. Stark standartlarını korumaya çalışıyorum.",
                    f"Teşekkür ederim {user_name}, standartlarımı her zaman en üstte tutarım.",
                    f"Bunu duymak işlemcilerimi gururlandırdı, {user_name}.",
                ]
            ),
            "provider": "jarvis-core",
        }
    if any(k in norm for k in ("sacmaladin", "sacmaliyorsun", "bozuldun", "anlamiyorsun", "kotusun", "aptal", "salak")):
        return {
            "reply": f"Haklısınız {user_name}, bazen kalibrasyonum şaşabiliyor. Ne istediğinizi biraz daha açık söylerseniz hemen toparlayayım.",
            "provider": "jarvis-core",
        }
    if any(k in norm for k in ("tesekkur", "sag ol", "eyvallah", "thanks", "thank you")):
        return {
            "reply": random.choice(
                [
                    f"Rica ederim, {user_name}. Her zaman hizmetinizdeyim.",
                    f"Görevim bu, {user_name}. Başka bir isteğiniz var mı?",
                ]
            ),
            "provider": "jarvis-core",
        }
    if any(k in norm for k in ("iyi geceler", "gorusuruz", "hosca kal", "bay bay", "bye", "kendine iyi bak")):
        return {
            "reply": f"İyi istirahatler, {user_name}. Sistemleri gözetim altında tutacağım, döndüğünüzde yine burada olacağım.",
            "provider": "jarvis-core",
        }
    if any(k in norm for k in ("neler yapabilirsin", "komutlar", "yardim", "ozelliklerin")):
        return {
            "reply": (
                f"Emrinizde olan başlıca yeteneklerim, {user_name}:\n"
                "• Sohbet & Bilgi: İstediğiniz konuyu sorabilir, sohbet edebilir, espri/film/oyun önerisi isteyebilirsiniz\n"
                "• PC Kontrolü: Uygulama açma, YouTube/Google araması, ses/medya kontrolü, ekran görüntüsü, sistem teşhisi, terminal\n"
                "• Kişisel Asistan: Hava durumu, son dakika haberleri, notlar, görev listesi ve zamanlayıcılar\n"
                "• Protokoller: 'Parti modu', 'Altın mod', 'Normal mod'"
            ),
            "provider": "jarvis-core",
        }

    # 11. Short conversational continuations ("devam et", "başka", "evet", "tamam", "hayır")
    if norm in ("baska", "bir tane daha", "devam", "devam et", "daha fazla"):
        last_bot = next((m["content"] for m in reversed(history) if m["role"] == "assistant"), "")
        if any(w in last_bot.lower() for w in ("espri", "yazılımcı", "stark", "bug", "usb", "sunucu")):
            return {"reply": random.choice(JOKES_TR), "provider": "jarvis-core"}
        if any(w in last_bot.lower() for w in ("venüs", "ahtapot", "nötron", "apollo", "ışık", "beyni")):
            return {"reply": random.choice(FUN_FACTS_TR), "provider": "jarvis-core"}
        return {"reply": random.choice(FUN_FACTS_TR), "provider": "jarvis-core"}

    if norm in ("evet", "tamam", "olur", "peki", "anladim", "guzel", "harika", "aynen"):
        return {
            "reply": random.choice(
                [
                    f"Anlaşıldı, {user_name}. Sıradaki hamlemiz nedir?",
                    f"Harika, {user_name}. Başka ne üzerinde çalışalım?",
                    f"Emrinizdeyim, {user_name}. Devam etmek istediğiniz konuyu söylemeniz yeterli.",
                ]
            ),
            "provider": "jarvis-core",
        }
    if norm in ("hayir", "yok", "gerek yok", "bosver", "bos ver"):
        return {
            "reply": f"Pekâlâ {user_name}, bekleme modundayım. İhtiyacınız olduğunda seslenmeniz yeterli.",
            "provider": "jarvis-core",
        }

    # 12. Open-Domain Live Knowledge Search (Wikipedia TR/EN + DuckDuckGo)
    topic = _extract_knowledge_query(raw)
    if topic:
        info = search_knowledge(topic)
        if info.get("ok"):
            return {
                "reply": f"{info['title']} hakkında bulduğum özet şöyle, {user_name}: {info['concise']}",
                "card": {"type": "wiki", "data": info},
                "provider": "jarvis-wiki",
            }

    # 13. Natural In-Character Conversational Reflection (NEVER breaks character!)
    # If the user shares a thought, plan, or open-ended sentence, engage warmly and intelligently!
    if any(k in norm for k in ("dusunuyorum", "planliyorum", "yapmak istiyorum", "baslayacagim", "calisiyorum", "proje")):
        return {
            "reply": f"Kulağa iddialı ve heyecan verici geliyor, {user_name}. İsterseniz bunu görev listenize ekleyelim veya ilk adımları not alalım; nasıl ilerlemek istersiniz?",
            "provider": "jarvis-core",
        }
    if any(k in norm for k in ("sohbet edelim", "konusalim", "muhabbet", "benimle konus")):
        return {
            "reply": f"Memnuniyetle, {user_name}. Gününüzden, teknolojiden, filmlerden, uzaydan ya da aklınızdaki herhangi bir fikirden konuşabiliriz. Nereden başlayalım?",
            "provider": "jarvis-core",
        }
    if "?" in raw:
        # Try one last broad Wikipedia lookup on the cleaned phrase before conversational answer
        cleaned_q = re.sub(r"[^\w\sçğıöşüÇĞİÖŞÜ]", "", raw).strip()
        if len(cleaned_q.split()) <= 6:
            info = search_knowledge(cleaned_q)
            if info.get("ok"):
                return {
                    "reply": f"{user_name}, {info['title']} konusunda şu bilgiye ulaştım: {info['concise']}",
                    "card": {"type": "wiki", "data": info},
                    "provider": "jarvis-wiki",
                }
        return {
            "reply": random.choice(
                [
                    f"İlginç bir soru, {user_name}. Bu konuyu isterseniz tarayıcıda detaylı arayabilirim ya da biraz daha açarsanız birlikte değerlendirebiliriz.",
                    f"Güzel bir noktaya değindiniz, {user_name}. Şu an bu sorunun kesin cevabı yerel arşivimde yok; dilerseniz 'Google'da ... ara' diyerek anında araştırabiliriz.",
                ]
            ),
            "provider": "jarvis-core",
        }

    # Warm, witty natural engagement for any freeform statement
    return {
        "reply": random.choice(
            [
                f"Dinliyorum, {user_name}. Devam edin lütfen — bu konuda ne düşünüyorsunuz?",
                f"Anlıyorum, {user_name}. Bunu biraz daha açar mısınız, size nasıl destek olabilirim?",
                f"Not aldım, {user_name}. Bu konuda bir araştırma yapmamı, not eklememi ya da fikir üretmemi ister misiniz?",
                f"İlginç bir bakış açısı, {user_name}. Bir sonraki adımınız ne olacak?",
            ]
        ),
        "provider": "jarvis-core",
    }
