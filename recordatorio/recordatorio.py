#!/usr/bin/env python3
"""Recordatorio diario de entrenamiento por Telegram (intervals.icu -> Telegram).

Solo usa la biblioteca estándar de Python (sin instalar nada).
Secretos (solo por variables de entorno, nunca en el repo):
  TELEGRAM_BOT_TOKEN   token del bot (BotFather)
  TELEGRAM_CHAT_ATLETA chat_id de Gabriel (se obtiene cuando toca /start)
  TELEGRAM_CHAT_COACH  chat_id de Diego (avisos de "Hecho" / "No pude")
  INTERVALS_API_KEY    clave API de intervals.icu
  INTERVALS_ATLETA     id del atleta (i682557)
Opcionales:
  MODO=diario|semanal|respuestas|auto (por defecto auto: decide por hora de Chile)
  DRY_RUN=1            imprime en vez de enviar
  FIXTURE=archivo.json eventos simulados en vez de llamar a intervals.icu
  FECHA_SIMULADA=AAAA-MM-DD HH:MM  hora local de Chile simulada (pruebas)
"""
import base64, html, json, os, sys, urllib.parse, urllib.request
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

TZ = ZoneInfo("America/Santiago")
DIAS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]
MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]
DRY = os.environ.get("DRY_RUN") == "1"


def ahora():
    s = os.environ.get("FECHA_SIMULADA")
    if s:
        return datetime.strptime(s, "%Y-%m-%d %H:%M").replace(tzinfo=TZ)
    return datetime.now(TZ)


def http(url, data=None, headers=None):
    h = {"User-Agent": "camino-recordatorio/1.0 (+github.com/danabalon-byte/camino)"}
    h.update(headers or {})
    req = urllib.request.Request(url, data=data, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:  # sin URL (lleva el token) ni cuerpo
        sys.exit(f"Error HTTP {e.code} al llamar a {urllib.parse.urlparse(url).netloc}")


def eventos(desde, hasta):
    fx = os.environ.get("FIXTURE")
    if fx:
        with open(fx, encoding="utf-8") as f:
            ev = json.load(f)
    else:
        atleta = os.environ["INTERVALS_ATLETA"]
        cred = base64.b64encode(f"API_KEY:{os.environ['INTERVALS_API_KEY']}".encode()).decode()
        q = urllib.parse.urlencode({"oldest": desde.isoformat(), "newest": hasta.isoformat()})
        ev = http(f"https://intervals.icu/api/v1/athlete/{atleta}/events?{q}",
                  headers={"Authorization": f"Basic {cred}"})
    out = []
    for e in ev:
        if e.get("category") not in ("WORKOUT", "RACE_A", "RACE_B", "RACE_C"):
            continue
        d = (e.get("start_date_local") or "")[:10]
        if desde.isoformat() <= d <= hasta.isoformat():
            out.append((d, e))
    return sorted(out, key=lambda x: x[0])


def duracion(seg):
    if not seg:
        return ""
    m = round(seg / 60)
    return f"{m // 60} h {m % 60} min" if m >= 60 and m % 60 else (f"{m // 60} h" if m >= 60 else f"{m} min")


def fecha_larga(d):
    dt = datetime.strptime(d, "%Y-%m-%d")
    return f"{DIAS[dt.weekday()]} {dt.day} {MESES[dt.month - 1]}"


def linea(e):
    partes = [html.escape(e.get("name", "Sesión"))]
    dur = duracion(e.get("moving_time"))
    if dur:
        partes.append(dur)
    if e.get("icu_training_load"):
        partes.append(f"carga {round(e['icu_training_load'])}")
    return " · ".join(partes)


def telegram(metodo, **datos):
    if DRY and metodo != "getUpdates":
        if os.environ.get("GITHUB_ACTIONS"):  # repo público: el registro no lleva contenido
            print(f"[SIMULACIÓN] habría llamado a {metodo}")
        else:
            print(f"[DRY {metodo}]", json.dumps(datos, ensure_ascii=False))
        return {"ok": True, "result": []}
    if metodo == "getUpdates" and not os.environ.get("TELEGRAM_BOT_TOKEN"):
        return {"ok": True, "result": []}
    url = f"https://api.telegram.org/bot{os.environ['TELEGRAM_BOT_TOKEN']}/{metodo}"
    body = json.dumps(datos).encode()
    return http(url, data=body, headers={"Content-Type": "application/json"})


def enviar(chat, texto, botones=None):
    d = {"chat_id": chat, "text": texto, "parse_mode": "HTML"}
    if botones:
        d["reply_markup"] = {"inline_keyboard": [botones]}
    telegram("sendMessage", **d)


def sin_atleta():
    if not os.environ.get("TELEGRAM_CHAT_ATLETA") and not DRY:
        print("Aún no hay TELEGRAM_CHAT_ATLETA: no se envía nada.")
        return True
    return False


def diario(hoy, tarde=False):
    if sin_atleta():
        return
    d = hoy.date()
    ev = eventos(d, d)
    if not ev:
        print("Sin sesión hoy: no se envía mensaje.")
        return
    for fecha, e in ev:
        txt = f"<b>Hoy {fecha_larga(fecha)}</b>\n{linea(e)}"
        if tarde:
            txt = "<b>Recordatorio: hoy tienes sesión</b>\n" + txt.split("\n", 1)[1]
        desc = (e.get("description") or "").strip()
        if desc and not tarde:
            txt += "\n\n" + html.escape(desc[:600])
        txt += "\n\nCuando termines, toca un botón."
        enviar(os.environ.get("TELEGRAM_CHAT_ATLETA", "SIMULADO"), txt,
               [{"text": "Hecho", "callback_data": f"ok:{fecha}"},
                {"text": "No pude", "callback_data": f"no:{fecha}"}])


def semanal(hoy):
    if sin_atleta():
        return
    d = hoy.date() + timedelta(days=1)  # desde el lunes siguiente
    ev = eventos(d, d + timedelta(days=6))
    if not ev:
        print("Semana sin sesiones: no se envía resumen.")
        return
    txt = "<b>Semana que viene</b>\n" + "\n".join(
        f"• {fecha_larga(f)}: {linea(e)}" for f, e in ev)
    enviar(os.environ.get("TELEGRAM_CHAT_ATLETA", "SIMULADO"), txt)


def respuestas():
    r = telegram("getUpdates", timeout=0, allowed_updates=["callback_query", "message"])
    ups = r.get("result", [])
    atleta = str(os.environ.get("TELEGRAM_CHAT_ATLETA", ""))
    coach = os.environ.get("TELEGRAM_CHAT_COACH") or None
    for u in ups:
        cb = u.get("callback_query")
        if cb and str(cb["message"]["chat"]["id"]) == atleta:
            estado, fecha = cb["data"].split(":", 1)
            texto = "Hecho" if estado == "ok" else "No pude"
            telegram("answerCallbackQuery", callback_query_id=cb["id"], text="Anotado")
            if coach:
                enviar(coach, f"Gabriel respondió <b>{texto}</b> para el {fecha_larga(fecha)}.")
        m = u.get("message")
        if m and (m.get("text") or "").startswith("/start"):
            # Responde en privado a quien tocó /start su número de chat, para cargarlo como secreto.
            enviar(m["chat"]["id"], f"Listo, quedaste registrado. Tu número de chat es "
                   f"<code>{m['chat']['id']}</code>. Pásaselo a tu coach.")
    if ups and not DRY:  # confirma lo leído para no reprocesarlo
        telegram("getUpdates", offset=ups[-1]["update_id"] + 1, timeout=0)


def horas(hoy):
    """Estadística de la hora de inicio de las actividades (solo agregados; nada personal al registro)."""
    atleta = os.environ["INTERVALS_ATLETA"]
    cred = base64.b64encode(f"API_KEY:{os.environ['INTERVALS_API_KEY']}".encode()).decode()
    desde = (hoy - timedelta(days=150)).date().isoformat()
    q = urllib.parse.urlencode({"oldest": desde, "newest": hoy.date().isoformat(),
                                "fields": "start_date_local,type,trainer,moving_time"})
    acts = http(f"https://intervals.icu/api/v1/athlete/{atleta}/activities?{q}",
                headers={"Authorization": f"Basic {cred}"})
    mins = {"semana": [], "finde": [], "indoor": [], "outdoor": []}
    for a in acts:
        t = a.get("start_date_local") or ""
        if len(t) < 16 or (a.get("moving_time") or 0) < 1200:
            continue
        d = datetime.strptime(t[:10], "%Y-%m-%d")
        m = int(t[11:13]) * 60 + int(t[14:16])
        mins["finde" if d.weekday() >= 5 else "semana"].append(m)
        mins["indoor" if a.get("trainer") else "outdoor"].append(m)
    def r(xs):
        if not xs:
            return "sin datos"
        xs = sorted(xs)
        f = lambda m: f"{m // 60:02d}:{m % 60:02d}"
        return f"n={len(xs)} · P25 {f(xs[len(xs) // 4])} · mediana {f(xs[len(xs) // 2])} · P75 {f(xs[3 * len(xs) // 4])}"
    for k, v in mins.items():
        print(f"Hora de inicio ({k}): {r(v)}")


def main():
    hoy = ahora()
    modo = os.environ.get("MODO", "auto")
    if modo == "auto":
        if hoy.hour == 9:
            modo = "diario"
        elif hoy.hour == 18 and hoy.weekday() == 6:
            modo = "semanal"
        # Segundo aviso a la hora habitual de inicio (mediana histórica): 18:00 L-V, 10:00 sáb-dom.
        elif (hoy.hour == 18 and hoy.weekday() < 5) or (hoy.hour == 10 and hoy.weekday() >= 5):
            modo = "tarde"
        else:
            modo = "respuestas"
    print(f"Hora Chile: {hoy:%Y-%m-%d %H:%M} · modo: {modo}")
    if modo == "diario":
        diario(hoy)
    elif modo == "tarde":
        diario(hoy, tarde=True)
    elif modo == "semanal":
        semanal(hoy)
    elif modo == "horas":
        horas(hoy)
    respuestas()  # siempre procesa respuestas pendientes (Telegram las guarda 24 h)


if __name__ == "__main__":
    sys.exit(main())
