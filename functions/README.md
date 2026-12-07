# Detección de textos de diseños

Callable `analyzeDesign`, región `southamerica-east1`, Node.js 22.

Entrada: `{ designId }`. Requiere una sesión cuyo UID exista actualmente en `admins/{uid}`. Lee exclusivamente `designs/{designId}.originalPath`, dentro de `designs/{designId}/images/`, desde el bucket predeterminado de la aplicación. Acepta PNG, JPEG o WebP de hasta 20 MiB. Verifica tipo, firma y dimensiones; no descarga URLs suministradas por el cliente.

Salida: `{ regions: [...] }`, hasta 80 sugerencias. `x`, `y`, `width` y `height` son porcentajes; `fontSize` está en píxeles de la imagen original. `backgroundColor: ''` significa no aplicar máscara. `textTemplate` permite `{{field}}` para párrafos con contenido fijo y valores variables. Los identificadores se generan en el servidor. Las familias tipográficas son estimaciones; el administrador debe revisar el resultado y puede cargar la fuente exacta.

El análisis no modifica el diseño, no guarda regiones, no genera imágenes y no redibuja el original. El guardado definitivo corresponde a una acción explícita en la interfaz.

La clave se obtiene únicamente del secreto Firebase `OPENAI_API_KEY`, vinculado a la función mediante `defineSecret`. Nunca debe escribirse en el frontend, archivos versionados, logs o documentación. El parámetro `OPENAI_VISION_MODEL` tiene como valor predeterminado `gpt-6.1-sol`. No se necesitan credenciales para ejecutar las pruebas locales; todas las llamadas externas se simulan.

La cuota por administrador se actualiza atómicamente en `visionUsage/{uid}`: máximo 4 intentos por minuto, 40 al día UTC y 10 segundos entre intentos. Los intentos fallidos también consumen cuota. Esa colección no debe ser legible ni modificable desde el cliente; las reglas con denegación predeterminada ya la protegen. La función limita su capacidad a dos instancias, dos solicitudes simultáneas por instancia y 180 segundos. La petición de OpenAI tiene un plazo de 120 segundos, no se reintenta automáticamente y utiliza `store: false`.

```sh
cd functions
npm ci
npm test
npm run check
```

La configuración de despliegue en `firebase.json`, el aprovisionamiento del bucket y el almacenamiento del secreto se gestionan por separado. No hay claves de ejemplo ni llamadas de prueba reales incluidas.

Documentación oficial consultada: [modelo GPT-6.1 Sol](https://developers.openai.com/api/docs/models/gpt-6.1-sol), [salida estructurada](https://developers.openai.com/api/docs/guides/structured-outputs), [imágenes](https://developers.openai.com/api/docs/guides/images-vision), [secretos de Firebase](https://firebase.google.com/docs/functions/config-env), [callables](https://firebase.google.com/docs/functions/callable).
