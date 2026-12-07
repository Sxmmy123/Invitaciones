# Invita Studio

PWA responsive para pedidos de invitaciones de graduación, conectada al proyecto Firebase `invitacion-data`.

## Accesos

- Clientes y QR general: https://sxmmy123.github.io/Invitaciones/#/nuevo
- Ingreso de administración: https://sxmmy123.github.io/Invitaciones/#/admin/ingresar
- Panel de pedidos: https://sxmmy123.github.io/Invitaciones/#/admin
- Usuarios y equipo: https://sxmmy123.github.io/Invitaciones/#/admin/usuarios
- QR imprimible: https://sxmmy123.github.io/Invitaciones/#/admin/qr

## Tecnologías

| Tecnología                    | Función                                                               |
| ----------------------------- | --------------------------------------------------------------------- |
| React 19 + TypeScript + Vite  | Aplicación web y compilación estática                                 |
| Firebase Authentication       | Acceso de clientes por nombre, cuentas de equipo y sesión persistente |
| Cloud Firestore               | Pedidos, perfiles y permisos, con actualizaciones en tiempo real      |
| React Hook Form + Zod         | Formulario completo o por pasos, con validación                       |
| Motion + Radix Dialog         | Animaciones, tarjetas deslizables y paneles accesibles                |
| CSS responsive + Lucide       | Formulario móvil, controles legibles y navegación administrativa      |
| vite-plugin-pwa + Workbox     | Instalación, caché de la aplicación y aviso de actualización          |
| QRCode                        | Exportación PNG/SVG e impresión del QR general                        |
| Vitest + Firebase Emulator    | Pruebas de cálculo, validación y reglas                               |
| GitHub Pages + GitHub Actions | HTTPS, compilación y publicación automática de la PWA                 |

Esta aplicación no necesita un servidor propio ni SSR. GitHub Pages sirve la PWA y Firebase controla la autenticación y el acceso a los datos.

## Flujo

1. El QR general abre un acceso centrado y sencillo. **Ingresar** pide únicamente el nombre completo; **Registrarse** pide nombre completo y celular. Las opciones de administración y la explicación del acceso por nombre están dentro de **Más opciones**.
2. El registro crea la cuenta y su perfil con celular. Para volver desde cualquier dispositivo, la persona ingresa con el mismo nombre completo. La sesión permanece en el navegador hasta cerrarla o borrar sus datos.
3. El ingreso lleva directamente al formulario. Si la cuenta tiene invitaciones enviadas, abre la más reciente para continuar editándola; la selección se mantiene fija durante esa sesión de edición para no reiniciar lo escrito ante cambios remotos.
4. La vista predeterminada es **Formulario completo**, con cuatro secciones en una página: datos personales, acto de graduación, recepción y padrinos, y cantidad e indicaciones. La alternativa **Por pasos** presenta las mismas secciones de una en una. Cambiar la vista conserva valores, padrinos, errores y paso actual.
5. El formulario precarga nombre y celular del perfil y permite corregir los datos de contacto de la invitación. Recoge solicitante, graduado, padres opcionales, acto, recepción opcional, hasta siete padrinos, ciudad, promoción, cantidad e indicaciones. La ayuda **Cómo llenar** está disponible en un único lugar, junto al título.
6. Los campos, el paso actual y la vista elegida se guardan inmediatamente como borrador local, separado por usuario y por pedido al editar. Cerrar la pestaña o el navegador permite continuar en el mismo dispositivo si se conserva su almacenamiento. Solo **Enviar invitación** o **Guardar cambios y avisar** envían los datos a Firestore.
7. El primer envío crea un pedido con código único y estado `received`. La confirmación aparece dentro de la misma página tras la aceptación de Firestore. El formulario permanece disponible; los siguientes guardados actualizan ese mismo ID y no crean pedidos duplicados. El celular del perfil se actualiza junto con el envío o la edición mediante una escritura atómica.
8. Cada edición enviada incrementa `clientRevision` y actualiza la fecha del cambio. Todos los administradores reciben un aviso dentro de la aplicación y pueden abrir el pedido o marcarlo como entendido. Cada administrador conserva su propia constancia de lectura en Firestore; los cambios pendientes aparecen cuando vuelve a conectarse o a abrir la aplicación. Reconocer un aviso no lo descarta para otros administradores. Al abrir un pedido desde un aviso, la cola espera hasta que se cierre ese detalle.
9. Un administrador confirma o modifica la cantidad, asigna precio por unidad y registra el total abonado acumulado, estado y nota. Estas modificaciones se mantienen separadas de los datos y la cantidad solicitada que edita el cliente. Los cálculos monetarios usan centavos enteros. Desde **Usuarios y equipo**, el administrador puede deshabilitar o volver a habilitar el acceso de un cliente conservando sus pedidos.

La vista de clientes se concentra en completar y actualizar la invitación. Presenta el nombre de la sesión y un menú compacto para cerrar sesión, sin módulos de **Mis pedidos** o **Mi cuenta**, sidebar ni navegación inferior. La navegación por pedidos, usuarios y QR queda en el panel administrativo. La interfaz usa una paleta sobria, texto legible, iconos con trazos más firmes y controles adaptados a celular; se eliminó la vista previa decorativa junto al formulario.

Los datos del borrador se guardan solo cuando hay cambios reales; la preferencia de vista se guarda por separado. Si un borrador corresponde a una revisión anterior del pedido, el cliente elige entre los datos guardados y su borrador antes de continuar. Si otro dispositivo modifica la invitación mientras se está editando, el guardado se detiene y permite recargar sin perder el borrador. Un formulario sin cambios pendientes no genera otra notificación.

El primer envío usa un ID estable por cliente y una transacción. Dos pestañas que intenten enviarlo al mismo tiempo no crean dos pedidos: la segunda recibe una indicación para recargar y consultar el existente. Los pedidos de versiones anteriores conservan sus IDs.

## Acceso de clientes por nombre

Este acceso es público para quien conozca el nombre y apellido registrado: esa persona puede entrar a la misma cuenta y consultar o editar sus datos. La pantalla de acceso informa de este comportamiento en **Más opciones**. El nombre no demuestra identidad ni constituye una contraseña privada.

Los nombres se normalizan en espacios y mayúsculas/minúsculas para obtener una cuenta estable entre dispositivos. Dos personas que utilicen el mismo nombre normalizado comparten la misma cuenta; un segundo registro con ese nombre se rechaza y se indica usar **Ingresar** o añadir un segundo apellido para distinguirse.

Firebase Authentication usa internamente un alias `@acceso.invita.invalid` y una contraseña derivados del nombre. Son detalles de implementación reproducibles, no secretos ni correos reales del cliente. La interfaz solicita nombre completo y celular al registrarse y únicamente el nombre completo al ingresar; nunca pide correo ni contraseña a los clientes.

## Acceso de administración

El equipo entra por `#/admin/ingresar` con correo real y contraseña. El enlace está dentro de **Más opciones** del acceso de clientes. Desde las opciones de esa pantalla administrativa se puede registrar una nueva cuenta de equipo; un administrador existente debe habilitarla en **Usuarios y equipo** antes de que obtenga acceso al panel. El módulo permite copiar el enlace para que la otra persona haga su registro desde su propio dispositivo.

La promoción a administrador solo está disponible para cuentas de equipo con correo real. Las cuentas de clientes por nombre y los aliases `@acceso.invita.invalid` no pueden convertirse en administradores. La sesión del administrador persiste en el mismo navegador hasta cerrar sesión o borrar los datos del navegador.

## Permisos

- `users/{uid}`: perfil de cliente (`kind: client`) o equipo (`kind: team`). El registro de cliente guarda nombre y celular antes de permitir completar la invitación. Cada cuenta puede crear y leer su propio perfil; los clientes habilitados pueden actualizar su celular y los administradores pueden listar perfiles y cambiar `enabled` en clientes. El envío y la edición de la invitación actualizan también el celular del perfil en la misma escritura atómica.
- `orders/{id}`: contiene el formulario y los importes. Los clientes habilitados crean y leen sus propios pedidos y pueden editar sus datos y cantidad solicitada. Las reglas reservan cantidad confirmada, precio, adelanto, estado y nota para administradores. Un cliente no puede editar un pedido ajeno ni sustituir sus importes administrativos.
- Un cliente con `enabled: false` no puede leer, crear ni editar pedidos. Los pedidos y datos se conservan, y los administradores siguen gestionándolos. El QR y los enlaces directos aplican las mismas restricciones; volver a escanearlo no habilita la cuenta.
- `admins/{uid}`: pertenencia al equipo. La cuenta inicial tiene rol `owner`. Los administradores pueden añadir cuentas de equipo ya registradas con rol `admin`; nadie puede adjudicarse acceso mediante su perfil.
- `admins/{uid}/editReceipts/{orderId}`: última revisión del cliente reconocida por ese administrador. Solo su titular con permisos de administrador puede leer o escribir sus constancias. Los avisos comparan estas revisiones con `clientRevision` del pedido y mantienen fija la revisión mostrada mientras llega una edición nueva.
- El propietario inicial se aprovisiona mediante credenciales IAM de Firebase, fuera del navegador y del repositorio. No existe una regla de «primer usuario administrador» ni una contraseña real del equipo incrustada en el código.
- No hay borrado de pedidos ni revocación de administradores en esta primera versión. Para revocar un acceso, el propietario debe retirar el documento correspondiente desde la consola de Firestore. Al hacerlo, la aplicación deja de dar acceso al panel.
- Los datos de configuración web de Firebase y la derivación de acceso por nombre son públicos. Las contraseñas reales del equipo, tokens y credenciales de servicio no deben incluirse en el repositorio.

Esta aplicación recibe los datos de la invitación; el diseño final se coordina con el equipo. No procesa cobros con tarjeta ni realiza pagos. El campo administrativo de adelanto registra importes recibidos por el negocio.

## Desarrollo

Requiere Node 22.12+ o Node 24 y npm.

```sh
npm ci
npm run dev
```

```sh
npm test
npm run build
```

Para verificar las reglas, instala Firebase CLI y Java 21+:

```sh
npm install -g firebase-tools
npm run test:rules
```

Las pruebas de reglas solo usan el proyecto local `demo-invita` y se omiten en `npm test` si no hay un emulador iniciado. `npm run test:rules` ejecuta las pruebas de aislamiento, integridad de importes y asignación de permisos en el emulador.

## Publicación en GitHub Pages

Cada cambio en `main` ejecuta `.github/workflows/pages.yml`: instala las dependencias, comprueba el formulario, compila la PWA y publica `dist` en https://sxmmy123.github.io/Invitaciones/. La fuente de GitHub Pages debe ser **GitHub Actions**.

Para generar esa misma compilación localmente:

```sh
npm run build:github
```

Firebase Authentication debe tener habilitado **Correo/contraseña**, utilizado por las cuentas de equipo y por los aliases internos de clientes. Los dominios `localhost`, `invitacion-data.web.app`, `invitacion-data.firebaseapp.com` y `sxmmy123.github.io` deben estar autorizados. La base `(default)` de Firestore usa la ubicación `southamerica-east1`.

El comando `npm run build` conserva la compilación para la raíz de Firebase Hosting; `npm run deploy` sigue disponible para ese alojamiento. `npm run build:github` utiliza `/Invitaciones/` como base, scope y punto de inicio de la PWA. El QR general apunta a GitHub Pages.

El sitio y el QR son públicos; las lecturas y modificaciones de datos están limitadas por `firestore.rules` a la cuenta a la que se ingresó y a los administradores. El acceso de clientes conserva las condiciones públicas por nombre descritas arriba. En **Usuarios y equipo**, busca el correo real de una cuenta de equipo registrada y confirma su acceso para añadir otro administrador. En la misma lista puedes habilitar o deshabilitar clientes por nombre.

En iPhone, la instalación se realiza desde Safari → Compartir → Añadir a pantalla de inicio. En navegadores compatibles aparece la opción de instalar la aplicación.

## Alcance del modo sin conexión

La PWA guarda los archivos de la aplicación y los borradores locales, incluidos sus pasos y la vista elegida (**Formulario completo** o **Por pasos**). Los borradores se separan por UID y por pedido editado y se recuperan en el mismo navegador; no se sincronizan entre dispositivos. Los borradores anteriores sin vista guardada usan **Formulario completo**. Si el almacenamiento local no está disponible o falla, la interfaz informa que el borrador no pudo guardarse.

El borrador se limpia después de confirmar un envío o una edición en Firestore. Para entrar o registrarse, enviar pedidos, guardar ediciones, consultar su estado, cambiar pagos o reconocer avisos se necesita internet. No se presenta una escritura pendiente como recibida. Los pedidos no se guardan deliberadamente en una caché persistente de Firestore.

Abrir o recargar el formulario también requiere conexión para comprobar cuál es la invitación vigente; un resultado vacío de caché no se interpreta como permiso para crear otra. Un formulario que ya está abierto permite seguir editando y guardando el borrador local mientras no haya conexión.

Las revisiones de clientes y las constancias de lectura de cada administrador permanecen en Firestore aunque el administrador esté desconectado. Al regresar con conexión, la aplicación vuelve a comprobarlas y muestra los cambios que aún no ha reconocido.

## Diseños del administrador

Las tarjetas de **Pedidos** muestran el solicitante, la cantidad confirmada (o solicitada) y la fecha de entrega. La fecha se define en el detalle administrativo del pedido. **Imagen final** abre la herramienta dentro de ese pedido.

**Diseños** es únicamente una biblioteca de imágenes. Admite una o varias imágenes PNG/JPG/WebP. Antes de subir, el navegador adapta automáticamente las imágenes grandes a un máximo de 40 megapíxeles, 20 000 px por lado y 20 MiB, conservando su proporción y transparencia. Las imágenes que ya cumplen se conservan sin recodificar, salvo cuando es necesario normalizar su orientación. La cola muestra el ajuste aplicado y permite reintentar solo los archivos que fallaron, conservando el ID y la ruta para no duplicarlos. **Eliminar diseño** siempre requiere confirmar; si falla parte del borrado, se puede reintentar. Las imágenes finales ya guardadas en los pedidos permanecen disponibles.

Una tarjeta abre el visor de pantalla completa: acercar/alejar con controles o rueda, arrastrar para recorrer, ajustar a pantalla, tamaño real y navegación entre diseños. **Pedidos** despliega el historial de uso del diseño seleccionado. En celular admite gestos de zoom y desplazamiento.

La biblioteca se ordena por **Más usados**, **Recientes** o **Nombre**. El uso cuenta pedidos distintos en los que se guardó una imagen final con el diseño: regenerar el mismo pedido con el mismo modelo no aumenta el contador. **Usado en** muestra los pedidos asociados y permite abrirlos. La actualización del contador y el registro de uso son transaccionales.

En **Pedidos → Imagen final → Preparar imagen**, elige una imagen guardada, pulsa **Detectar textos con IA** y revisa las zonas. Cada zona se vincula con un dato del formulario; varias zonas pueden usar el mismo dato. **Texto con varios datos** permite texto fijo y marcadores como `{{graduate}}`, `{{father}}`, `{{school}}`, `{{eventDate}}` o `{{sponsor1Name}}`. Las fechas se expresan en español. Los cambios concurrentes a los ajustes de un modelo se rechazan para evitar que un administrador sobrescriba a otro.

La generación conserva la imagen de fondo a su resolución nativa y dibuja los datos en las zonas definidas. Una imagen terminada tiene el texto integrado en sus píxeles: una cobertura rectangular funciona sobre fondos uniformes, pero puede tapar decoraciones. La IA estima la fuente; no puede recuperar su archivo exacto de una imagen. La vista previa advierte sobre sustituciones de fuente, reducciones importantes y recortes. Para máxima fidelidad se admiten un fondo sin textos con las mismas dimensiones y fuentes TTF/OTF/WOFF/WOFF2 de hasta 5 MB. Siempre revisa antes de imprimir.

**Generar invitación** abre **Imagen final** con el resultado del pedido vigente. **Guardar imagen final** lo conserva en el pedido para verlo al volver, incluso desde otro navegador. **Exportar PNG** descarga la imagen y **Imprimir / Guardar PDF** abre la impresión al tamaño configurado en milímetros. Si el pedido cambia, la vista previa se invalida y una imagen guardada anterior se señala como desactualizada; es necesario generar una nueva antes de exportar o imprimir.

Los archivos se guardan en el bucket privado `invitacion-data.firebasestorage.app`, bajo `designs/{id}/images/`, `designs/{id}/fonts/` y `orders/{orderId}/artwork/`. Firestore conserva la última imagen en `orderArtwork/{orderId}` y las asociaciones en `designUsage/{designId}/orders/{orderId}`. Las reglas de Storage y Firestore admiten solo administradores. La cuenta de servicio de Storage necesita `roles/firebaserules.firestoreServiceAgent` para comprobar la pertenencia al equipo. Las descargas usan autenticación y CORS está limitado a los orígenes de la aplicación.

La función callable **analyzeDesign** corre en `southamerica-east1`, exige Firebase Auth y membresía de administrador, valida el archivo real y limita los análisis a 4 por minuto y 40 por día por administrador. Solo recibe el modelo, sin los datos del pedido. Usa Responses API con `store:false` y `gpt-6.1-sol`; no redibuja la imagen. `OPENAI_API_KEY` reside exclusivamente en Secret Manager y se vincula a la función; nunca debe añadirse a Firestore, variables `VITE_*`, Git ni al navegador. Storage y Functions requieren Blaze, y los análisis consumen saldo de la API de OpenAI.

Para desplegar el backend: `npm ci --prefix functions`, `npm --prefix functions test`, `npm --prefix functions run check` y `firebase deploy --only functions:analyzeDesign,storage,firestore:rules --project invitacion-data`. El parámetro no secreto `OPENAI_VISION_MODEL=gpt-6.1-sol` se configura en `functions/.env.invitacion-data` (ignorado por Git). La clave se configura con el flujo seguro de Secret Manager, sin pasar su valor en argumentos. La política de borrado automático de artefactos de compilación permanece desactivada: los de más de 14 días requieren revisión y confirmación antes de eliminarlos.

Para probar ambas reglas localmente: `firebase emulators:exec --only firestore,storage --project demo-invita "npx vitest run tests/firestore.test.ts tests/storage.test.ts"`.

## Documentación de los servicios

- [Firebase: autenticación mediante correo y contraseña](https://firebase.google.com/docs/auth/web/password-auth)
- [Firebase: persistencia del acceso](https://firebase.google.com/docs/auth/web/auth-state-persistence)
- [Firebase: reglas y autenticación](https://firebase.google.com/docs/rules/rules-and-auth)
- [Vite: requisitos y desarrollo](https://vite.dev/guide/)
- [OpenAI: GPT 6.1 Sol](https://developers.openai.com/api/docs/models/gpt-6.1-sol)
- [OpenAI: imágenes y visión](https://developers.openai.com/api/docs/guides/images-vision)
- [Firebase: secretos en Functions](https://firebase.google.com/docs/functions/config-env)
