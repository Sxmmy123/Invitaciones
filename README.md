# Invita Studio

PWA responsive para pedidos de invitaciones de graduación, conectada al proyecto Firebase `invitacion-data`.

## Accesos

- Clientes y QR general: https://sxmmy123.github.io/Invitaciones/#/nuevo
- Pedidos del cliente: https://sxmmy123.github.io/Invitaciones/#/pedidos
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
| React Hook Form + Zod         | Formulario por pasos y validación                                     |
| Motion + Radix Dialog         | Animaciones, tarjetas deslizables y paneles accesibles                |
| CSS responsive + Lucide       | Sidebar, navegación inferior, botones, estados y adaptación móvil     |
| vite-plugin-pwa + Workbox     | Instalación, caché de la aplicación y aviso de actualización          |
| QRCode                        | Exportación PNG/SVG e impresión del QR general                        |
| Vitest + Firebase Emulator    | Pruebas de cálculo, validación y reglas                               |
| GitHub Pages + GitHub Actions | HTTPS, compilación y publicación automática de la PWA                 |

Esta aplicación no necesita un servidor propio ni SSR. GitHub Pages sirve la PWA y Firebase controla la autenticación y el acceso a los datos.

## Flujo

1. El QR general abre el acceso de clientes. Antes de completar el formulario, la persona elige **Registrarse** o **Ingresar** y escribe su nombre y apellido en un único campo, sin correo ni contraseña.
2. El registro crea su cuenta y perfil. Para volver desde cualquier dispositivo, ingresa con el mismo nombre y apellido. La sesión permanece en el navegador hasta cerrarla o borrar sus datos.
3. El formulario recoge solicitante, celular, graduado, padres, acto, recepción opcional, hasta siete padrinos, ciudad, promoción, cantidad e indicaciones.
4. Cada cambio y el paso actual se guardan inmediatamente como borrador local, separado por usuario y, al editar, por pedido. Cerrar la pestaña o el navegador permite continuar en el mismo dispositivo si se conserva su almacenamiento. El borrador se envía a Firestore únicamente al pulsar **Enviar mi pedido** o **Guardar cambios y avisar**.
5. El envío crea un pedido con código único y estado `received`. Requiere internet; la confirmación aparece después de que Firestore acepta la escritura.
6. Desde **Mis pedidos**, el cliente consulta sus pedidos y puede editar los datos de la invitación y la cantidad solicitada. Cada edición enviada incrementa `clientRevision` y actualiza la fecha del cambio.
7. Todos los administradores reciben un aviso dentro de la aplicación cuando un cliente envía una edición. Pueden abrir el pedido o marcar el aviso como entendido. Cada administrador conserva su propia constancia de lectura en Firestore; los cambios pendientes aparecen cuando vuelve a conectarse o a abrir la aplicación. Reconocer un aviso no lo descarta para otros administradores.
8. Un administrador confirma o modifica la cantidad, asigna precio por unidad y registra el total abonado acumulado, estado y nota. Estas modificaciones se mantienen separadas de las ediciones del cliente. Los cálculos monetarios usan centavos enteros.
9. El cliente ve el estado, cantidad confirmada, total, abonado, saldo y nota del equipo. Desde **Usuarios y equipo**, un administrador puede deshabilitar o volver a habilitar su acceso conservando todos sus pedidos.

## Acceso de clientes por nombre

Este acceso es público para quien conozca el nombre y apellido registrado: esa persona puede entrar a la misma cuenta y consultar o editar sus pedidos. La pantalla de acceso informa de este comportamiento. El nombre no demuestra identidad ni constituye una contraseña privada.

Los nombres se normalizan en espacios y mayúsculas/minúsculas para obtener una cuenta estable entre dispositivos. Dos personas que utilicen el mismo nombre normalizado comparten la misma cuenta; un segundo registro con ese nombre se rechaza y se indica usar **Ingresar** o añadir un segundo apellido para distinguirse.

Firebase Authentication usa internamente un alias `@acceso.invita.invalid` y una contraseña derivados del nombre. Son detalles de implementación reproducibles, no secretos ni correos reales del cliente. La interfaz de clientes muestra únicamente su nombre y apellido para registrarse e ingresar.

## Acceso de administración

El equipo entra por `#/admin/ingresar` con correo real y contraseña. Desde esa misma pantalla puede registrar una nueva cuenta de equipo; un administrador existente debe habilitarla en **Usuarios y equipo** antes de que obtenga acceso al panel.

La promoción a administrador solo está disponible para cuentas de equipo con correo real. Las cuentas de clientes por nombre y los aliases `@acceso.invita.invalid` no pueden convertirse en administradores. La sesión del administrador persiste en el mismo navegador hasta cerrar sesión o borrar los datos del navegador.

## Permisos

- `users/{uid}`: perfil de cliente (`kind: client`) o equipo (`kind: team`). Cada cuenta puede crear y leer su propio perfil; los administradores pueden listar los perfiles y cambiar `enabled` en clientes.
- `orders/{id}`: contiene el formulario y los importes. Los clientes habilitados crean y leen sus propios pedidos y pueden editar sus datos y cantidad solicitada. Las reglas reservan cantidad confirmada, precio, adelanto, estado y nota para administradores. Un cliente no puede editar un pedido ajeno ni sustituir sus importes administrativos.
- Un cliente con `enabled: false` no puede leer, crear ni editar pedidos. Los pedidos y datos se conservan, y los administradores siguen gestionándolos. El QR y los enlaces directos aplican las mismas restricciones; volver a escanearlo no habilita la cuenta.
- `admins/{uid}`: pertenencia al equipo. La cuenta inicial tiene rol `owner`. Los administradores pueden añadir cuentas de equipo ya registradas con rol `admin`; nadie puede adjudicarse acceso mediante su perfil.
- `admins/{uid}/editReceipts/{orderId}`: última revisión del cliente reconocida por ese administrador. Solo su titular con permisos de administrador puede leer o escribir sus constancias. Los avisos comparan estas revisiones con `clientRevision` del pedido y mantienen fija la revisión mostrada mientras llega una edición nueva.
- El propietario inicial se aprovisiona mediante credenciales IAM de Firebase, fuera del navegador y del repositorio. No existe una regla de «primer usuario administrador» ni una contraseña real del equipo incrustada en el código.
- No hay borrado de pedidos ni revocación de administradores en esta primera versión. Para revocar un acceso, el propietario debe retirar el documento correspondiente desde la consola de Firestore. Al hacerlo, la aplicación deja de dar acceso al panel.
- Los datos de configuración web de Firebase y la derivación de acceso por nombre son públicos. Las contraseñas reales del equipo, tokens y credenciales de servicio no deben incluirse en el repositorio.

La vista previa es orientativa: esta versión recibe pedidos; el diseño final de la invitación se coordina con el equipo. No procesa cobros con tarjeta ni realiza pagos. El campo de adelanto registra importes recibidos por el negocio.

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

La PWA guarda los archivos de la aplicación y los borradores locales, incluidos sus pasos. Los borradores se separan por UID y por pedido editado y se recuperan en el mismo navegador; no se sincronizan entre dispositivos. Si el almacenamiento local no está disponible o falla, la interfaz informa que el borrador no pudo guardarse.

El borrador se limpia después de confirmar un envío o una edición en Firestore. Para entrar o registrarse, enviar pedidos, guardar ediciones, consultar su estado, cambiar pagos o reconocer avisos se necesita internet. No se presenta una escritura pendiente como recibida. Los pedidos no se guardan deliberadamente en una caché persistente de Firestore.

Las revisiones de clientes y las constancias de lectura de cada administrador permanecen en Firestore aunque el administrador esté desconectado. Al regresar con conexión, la aplicación vuelve a comprobarlas y muestra los cambios que aún no ha reconocido.

## Referencias

- [Firebase: autenticación mediante correo y contraseña](https://firebase.google.com/docs/auth/web/password-auth)
- [Firebase: persistencia del acceso](https://firebase.google.com/docs/auth/web/auth-state-persistence)
- [Firebase: reglas y autenticación](https://firebase.google.com/docs/rules/rules-and-auth)
- [Vite: requisitos y desarrollo](https://vite.dev/guide/)
