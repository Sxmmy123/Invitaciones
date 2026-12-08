# Procesamiento privado de invitaciones

## Tres alternativas de imagen

Callable `generateInvitationAlternatives`, región `southamerica-east1`, Node.js 22. Requiere una sesión cuyo UID exista actualmente en `admins/{uid}`. Entrada:

```js
{ orderId, designId, expectedRevision, expectedQuantity, adjustments? }
```

`expectedRevision` es `order.clientRevision ?? 0`; `expectedQuantity` es `order.confirmedQuantity ?? order.requestedQuantity`. `adjustments` es texto opcional de hasta 1000 caracteres para pedir cambios visuales. No admite URLs ni rutas proporcionadas por el cliente. El servidor lee el pedido, comprueba todos los campos mediante `missingInvitationFields` y obtiene exclusivamente la imagen original privada de `designs/{designId}.originalPath`. Un pedido incompleto, una revisión/cantidad diferente o un diseño en eliminación detienen la operación antes de llamar al proveedor.

Envía una petición multipart a OpenAI Images Edit con `n=3`, PNG, calidad alta y tamaño automático. `OPENAI_IMAGE_MODEL` tiene como valor predeterminado `gpt-image-2.6-sunburst`; no se cambia de modelo automáticamente. GPT Image 2.6 no recibe el parámetro `input_fidelity`. El proveedor recibe la imagen original, los ajustes visuales y únicamente datos de la invitación: graduado, padres, unidad educativa, fecha/hora, lugares, direcciones, recepción, padrinos, ciudad y promoción. No se envían campos de contacto del cliente, notas internas, cantidades ni pagos. Evita escribir esos datos en los ajustes visuales. El prompt exige conservar estilo, orientación, proporción y todas las copias repetidas de la hoja, reemplazar datos antiguos y puntos de relleno, respetar exactamente los datos y omitir contenido opcional vacío.

La salida tiene exactamente esta forma:

```js
{
  generationId, designId, designName, clientRevision, confirmedQuantity,
  printWidthMm, printHeightMm,
  alternatives: [{ id, path, width, height }, /* exactamente tres */]
}
```

Cada PNG se valida por su firma, tipo, tamaño (20 MiB), dimensiones (20000 por lado, 40 MP) y contenido distinto por SHA-256. No se siguen URLs de respuesta. Se guarda de forma privada en `orders/{orderId}/alternatives/{generationId}/{id}.png`, sin token de descarga público. El tamaño de impresión conserva el papel del modelo; el visor debe mantener la proporción de cada imagen. Las alternativas requieren revisión visual del administrador: la generación no puede garantizar tipografía o texto perfectos.

Firestore `orderGenerations/{generationId}` conserva `orderId`, autor, `createdAt`, modelo y estado `pending`, `completed` o `failed`. Sólo un documento `completed` contiene las tres alternativas disponibles. Las cuotas se consumen atómicamente en `imageGenerationUsage/{uid}`: máximo 2 intentos por minuto, 12 por día UTC y 30 segundos entre intentos. Los fallos también consumen cuota. `generationLocks/{hash}` evita peticiones simultáneas idénticas de cualquier administrador; una respuesta completada idéntica se reutiliza durante 90 segundos. El hash incluye pedido, diseño, versión del diseño, revisión, cantidad, modelo y ajustes. Una reserva pendiente caduca a los 10 minutos. Esas dos colecciones son exclusivamente del servidor.

Se vuelve a comprobar el administrador, la revisión/cantidad y la versión del diseño antes de la petición pagada, antes de subir resultados y en la transacción final. Un cambio impide publicar el resultado como completado. Ningún resultado parcial se devuelve como éxito; los archivos ya subidos antes de un fallo se conservan para revisión, sin borrado automático. No se reintenta automáticamente ninguna petición pagada. Un cierre abrupto puede dejar un registro pendiente; al caducar la reserva se permite un nuevo intento explícito.

La función utiliza 1 GiB, plazo de 540 segundos, una petición simultánea por instancia y máximo dos instancias. OpenAI tiene un plazo de 360 segundos. La clave se obtiene del mismo secreto Firebase `OPENAI_API_KEY` y nunca se registra ni se envía al cliente. Los errores públicos no contienen respuestas del proveedor.

## Detección de regiones de texto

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

Documentación oficial consultada: [edición de imágenes](https://developers.openai.com/api/reference/resources/images/methods/edit), [GPT Image 2.6 Sunburst](https://developers.openai.com/api/docs/models/gpt-image-2.6-sunburst), [prompts para imágenes](https://developers.openai.com/api/docs/guides/image-prompting?model=gpt-image-2.6), [modelo GPT-6.1 Sol](https://developers.openai.com/api/docs/models/gpt-6.1-sol), [salida estructurada](https://developers.openai.com/api/docs/guides/structured-outputs), [imágenes](https://developers.openai.com/api/docs/guides/images-vision), [secretos de Firebase](https://firebase.google.com/docs/functions/config-env), [callables](https://firebase.google.com/docs/functions/callable).
