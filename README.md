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

| Tecnología                    | Función                                                           |
| ----------------------------- | ----------------------------------------------------------------- |
| React 19 + TypeScript + Vite  | Aplicación web y compilación estática                             |
| Firebase Authentication       | Sesiones anónimas, correo/contraseña y persistencia del acceso    |
| Cloud Firestore               | Pedidos, perfiles y permisos, con actualizaciones en tiempo real  |
| React Hook Form + Zod         | Formulario por pasos y validación                                 |
| Motion + Radix Dialog         | Animaciones, tarjetas deslizables y paneles accesibles            |
| CSS responsive + Lucide       | Sidebar, navegación inferior, botones, estados y adaptación móvil |
| vite-plugin-pwa + Workbox     | Instalación, caché de la aplicación y aviso de actualización      |
| QRCode                        | Exportación PNG/SVG e impresión del QR general                    |
| Vitest + Firebase Emulator    | Pruebas de cálculo, validación y reglas                           |
| GitHub Pages + GitHub Actions | HTTPS, compilación y publicación automática de la PWA             |

Esta aplicación no necesita un servidor propio ni SSR. GitHub Pages sirve la PWA y Firebase controla la autenticación y el acceso a los datos.

## Flujo

1. El QR público abre el formulario. El solicitante ingresa nombre, apellido, celular y datos del graduado.
2. Al continuar se inicia una sesión anónima de Firebase, con el nombre del solicitante. El borrador se guarda en el navegador.
3. El formulario recoge el acto, la recepción opcional, hasta siete padrinos, ciudad, promoción, cantidad e indicaciones.
4. El envío crea un pedido con código único y estado `received`. El envío requiere internet; la confirmación se muestra después de guardar en Firestore.
5. El cliente puede registrar su correo y contraseña. `linkWithCredential` conserva el mismo UID y sus pedidos. El nombre no sustituye a una credencial de acceso.
6. Un administrador revisa el pedido, confirma o modifica la cantidad, asigna precio por unidad y registra el total abonado acumulado. Los cálculos monetarios usan centavos enteros.
7. El cliente ve el estado, cantidad confirmada, total, abonado, saldo y nota del equipo.

## Permisos

- `users/{uid}`: perfil de una cuenta registrada. El cliente solo puede guardar su propio nombre y correo autenticado. Los administradores pueden listar perfiles.
- `orders/{id}`: contiene el formulario y los importes. Los clientes crean y leen sus propios pedidos. Solo administradores pueden actualizar cantidad confirmada, precio, adelanto, estado y nota para el cliente.
- `admins/{uid}`: pertenencia al equipo. La cuenta inicial tiene rol `owner`. Los administradores pueden añadir cuentas ya registradas con rol `admin`; nadie puede adjudicarse acceso mediante su perfil.
- El propietario inicial se aprovisiona mediante credenciales IAM de Firebase, fuera del navegador y del repositorio. No existe una regla de «primer usuario administrador» ni una contraseña incrustada en el código.
- No hay borrado de pedidos ni revocación de administradores en esta primera versión. Para revocar un acceso, el propietario debe retirar el documento correspondiente desde la consola de Firestore. Al hacerlo, la aplicación deja de dar acceso al panel.
- Los datos de configuración web de Firebase son públicos. Las contraseñas, tokens y credenciales de servicio no deben incluirse en el repositorio.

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

Firebase Authentication debe tener habilitados los proveedores **Anónimo** y **Correo/contraseña**. Los dominios `localhost`, `invitacion-data.web.app`, `invitacion-data.firebaseapp.com` y `sxmmy123.github.io` deben estar autorizados. La base `(default)` de Firestore usa la ubicación `southamerica-east1`.

El comando `npm run build` conserva la compilación para la raíz de Firebase Hosting; `npm run deploy` sigue disponible para ese alojamiento. `npm run build:github` utiliza `/Invitaciones/` como base, scope y punto de inicio de la PWA. El QR general apunta a GitHub Pages.

El sitio y el QR son públicos; las lecturas y modificaciones de datos están protegidas por `firestore.rules`. En el módulo **Usuarios y equipo**, busca el correo de una cuenta ya registrada y confirma su acceso para añadir otro administrador.

La sesión del administrador persiste en el mismo navegador hasta cerrar sesión o borrar los datos del navegador. En iPhone, la instalación se realiza desde Safari → Compartir → Añadir a pantalla de inicio. En navegadores compatibles aparece la opción de instalar la aplicación.

## Alcance del modo sin conexión

La PWA guarda los archivos de la aplicación y el borrador del formulario. No guarda deliberadamente los pedidos de Firestore en una caché persistente ni muestra envíos pendientes como si ya hubieran sido recibidos. Para enviar pedidos, consultar su estado y cambiar pagos se necesita internet.

## Referencias

- [Firebase: sesiones anónimas y vinculación de cuentas](https://firebase.google.com/docs/auth/web/anonymous-auth)
- [Firebase: persistencia del acceso](https://firebase.google.com/docs/auth/web/auth-state-persistence)
- [Firebase: reglas y autenticación](https://firebase.google.com/docs/rules/rules-and-auth)
- [Vite: requisitos y desarrollo](https://vite.dev/guide/)
