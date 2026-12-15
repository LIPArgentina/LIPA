# LIPA

Sitio y backend de la Liga LIPA.

## Estructura

- `frontend/`: archivos públicos del sitio.
- `backend/`: API Node/Express y conexión a base de datos.
- `robots.txt`: reglas públicas para buscadores.
- `sitemap.xml`: rutas públicas principales del sitio.

## Variables de entorno

No subir archivos `.env` al repositorio. Configurar las variables en Render:

- `DATABASE_URL`
- `JWT_SECRET`
- `FRONTEND_URL`
- `PICTURES_DIR`
- `OPENAI_API_KEY`, si se usa el asistente de reglamento
- `YOUTUBE_API_KEY` en el backend de Render: habilita YouTube Data API v3 y restringí la clave a esa API. Las cámaras del inicio necesitan el enlace al video de cada transmisión (`youtube.com/watch?v=…`, `youtube.com/live/…` o `youtu.be/…`), no al canal. La clave no se comparte con el navegador.

`JWT_SECRET` debe ser largo y aleatorio. No usar valores de ejemplo.
