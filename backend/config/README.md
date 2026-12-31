# Configuración remota de la APK

La APK instalada consulta `https://lipa.ar/app-config.json`. En el sitio estático de producción, Render redirige esa ruta exacta a `https://liga-backend-tt82.onrender.com/app-config.json`. No volver a publicar un archivo `frontend/app-config.json`: Render lo serviría antes que la regla.

`backend/config/app-config.json` guarda la versión mínima y el aviso base. El servidor responde sin caché y aplica la campaña programada en `backend/src/routes/app-config.routes.js`. La portada consulta `/api/app-config` en su API configurada y usa el mismo estado de activación. Para retirar la campaña, quitar la regla de activación de ese módulo y la llamada de bienvenida en la portada; no hace falta cambiar la APK.
