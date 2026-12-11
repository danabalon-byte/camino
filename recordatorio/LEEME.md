# Recordatorio Telegram (intervals.icu → Telegram)

Archivos: `recordatorio.py` (solo biblioteca estándar, sin instalar nada), `.github/workflows/recordatorio.yml`, `fixture-simulado.json` (datos SIMULADOS para pruebas).

## Secretos de GitHub (Settings → Secrets → Actions). Nunca en el repo ni en el chat
- `TELEGRAM_BOT_TOKEN`: lo entrega @BotFather al crear el bot.
- `INTERVALS_API_KEY`: intervals.icu → Ajustes → Desarrollador → Clave API. Por verificar que la clave del coach lea el calendario de Gabriel.
- `INTERVALS_ATLETA`: `i682557`.
- `TELEGRAM_CHAT_COACH`: chat_id de Diego (tras tocar /start en el bot).
- `TELEGRAM_CHAT_ATLETA`: chat_id de Gabriel (tras tocar /start; el bot avisa el número al coach).

## Pasos
1. Crear el bot en @BotFather (`/newbot`) y guardar el token como secreto.
2. Diego y Gabriel tocan /start en el bot. Con la primera ejecución manual (modo `respuestas`) el bot le avisa a Diego los chat_id.
3. Cargar los chat_id como secretos y lanzar una prueba manual (`workflow_dispatch`, modo `diario`).

## Comportamiento
- 09:00 Chile: sesión del día con botones Hecho / No pude. Sin sesión, no envía.
- Domingo 18:00: resumen de la semana siguiente.
- Cada ejecución lee las respuestas pendientes (Telegram las conserva 24 h) y avisa a Diego.
- La hora de Chile se resuelve en el script (verano e invierno), por eso hay dos cron en UTC.
