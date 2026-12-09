# 🕹️ Retro Games

Una pequeña colección de juegos retro para el navegador, con estética arcade pixelada (fuentes *Press Start 2P* y *VT323*). Todo funciona con HTML, CSS y JavaScript puro, **sin dependencias externas**.

<img width="1880" height="938" alt="image" src="https://github.com/user-attachments/assets/a56c5c5f-04ee-4f85-9419-40c668388485" />

## Juegos

| Juego | Ruta | Descripción |
|-------|------|-------------|
| **Connect 4** | [`/connect-4/`](connect-4/) | Conecta 4 fichas en línea (horizontal, vertical o diagonal). Incluye modo **local** (2 jugadores en el mismo dispositivo) y modo **online** con salas. |
| **2048** | [`/2048/`](2048/) | Desliza y fusiona fichas numéricas hasta llegar a 2048. Modos **Normal** y **Baby**, con puntuación actual y récord. |
| **Snake** | [`/snake/`](snake/) | El clásico juego de la serpiente: come, crece y no te muerdas. Puntuación, récord y pausa. |

## Requisitos

- [Node.js](https://nodejs.org/) (cualquier versión reciente)

No se necesita `npm install`: el servidor usa únicamente módulos nativos de Node y son módulos ES (`"type": "module"` en `package.json`).

## Cómo ejecutar

```bash
node server.js        # o: npm start
```

Para ejecutar los tests (reglas de Conecta 4 y API del servidor):

```bash
npm test
```

Abre en tu navegador: **http://localhost:3000**

Para arrancarlo en segundo plano, usa el script de arranque (desde el 2026-10-10 apunta a la carpeta correcta):

```bash
bash connect-4/start.sh
```

> El servidor corre como servicio de usuario `retro-games.service` (systemd, arranque automático). `start.sh` solo lo reinicia: `systemctl --user status retro-games`.
> En producción, nginx publica el servidor en `https://marchm.net/retro-games/` (proxy hacia `127.0.0.1:3000`).

Puedes cambiar el puerto con la variable de entorno `PORT`:

```bash
PORT=8080 node server.js
```

## Estructura del proyecto

```
.
├── index.html          # Página principal (hub de juegos)
├── package.json        # type: module, scripts start y test
├── server.js           # Servidor único: estáticos + API multijugador
├── test/               # Tests con node:test
├── .github/workflows/  # CI: ejecuta npm test
├── css/                # Estilos del hub
├── lib/
│   └── rooms.js        # Motor compartido de salas (long-polling)
├── connect-4/          # Connect 4 (local + online)
│   ├── index.html
│   ├── css/  js/       # main.js, rules.js, local.js, multiplayer.js, ui.js, views.js
│   └── server.js       # Controlador de API del juego
├── 2048/               # 2048 (un jugador)
└── snake/              # Snake (un jugador)
```

## Multijugador (Connect 4)

El servidor expone una API por juego bajo `/<juego>/api/*`, basada en **long-polling** (sin WebSockets ni dependencias):

| Método | Ruta | Descripción |
|--------|------|-------------|
| `POST` | `/connect-4/api/create` | Crea una sala (con opción de sala privada). Devuelve código de 6 caracteres y el token de la plaza. |
| `GET`  | `/connect-4/api/rooms` | Lista las salas públicas abiertas (lobby). |
| `POST` | `/connect-4/api/join` | Se une a una sala mediante su código. Devuelve el token de la plaza. |
| `POST` | `/connect-4/api/move` | Envía un movimiento: `{ room, token, col }`. El token identifica al jugador; el campo `player` del cliente se ignora. |
| `POST` | `/connect-4/api/leave` | Sale de la sala `{ room, token }`. La sala se cierra para los dos jugadores. |
| `GET`  | `/connect-4/api/state` | Consulta el estado; la petición se mantiene abierta hasta que hay cambios (máx. 20 s). |

Las reglas del juego están en `connect-4/js/rules.js`: el mismo fichero lo carga el navegador y lo usa el servidor para validar cada movimiento. Los tokens de plaza no se envían nunca en el estado de la partida.

## Cómo añadir un nuevo juego

1. Crea una carpeta con el juego (HTML/CSS/JS).
2. Regístralo en `server.js`:
   - Solo estático: `registerStaticGame("mi-juego", path.join(__dirname, "mi-juego"))`
   - Con multijugador: exporta un módulo con `{ name, root, createController() }` usando `lib/rooms.js` (mira `connect-4/server.js` como ejemplo).
3. Añade una tarjeta al hub en `index.html`.

## Probar juegos

Puedes probar los juegos en línea en: **https://marchm.net/retro-games/**

## Licencia

Este proyecto está bajo la licencia **GNU GPLv3** (ver [LICENSE](LICENSE)). Puedes usarlo, modificarlo y distribuirlo libremente, siempre que las versiones modificadas se publiquen también bajo la misma licencia (código abierto y gratuito).

## Registro de cambios

### 2026-11 / 2026-12

- Migrado a módulos ES (`"type": "module"`) con `package.json`, scripts `start` y `test` (`node:test`) y flujo CI en GitHub Actions.
- Seguridad e identidad multijugador: lista blanca de ficheros estáticos, límite de cuerpo (16 KB → `413`), reglas compartidas en `connect-4/js/rules.js`, tokens secretos por asiento en `create`/`join` y nueva ruta `POST /connect-4/api/leave`.
- Soporte para peticiones `HEAD` en rutas estáticas (`200` sin cuerpo) y limpieza de *waiters* de long-polling cuando el cliente cierra la conexión.
- Consolidado el arranque persistente como servicio de usuario systemd (`retro-games.service`) mediante `connect-4/start.sh`.

### 2026-10-10

- `server.js`: las rutas con segmentos que empiezan por `.` (por ejemplo `/.git/config`) devuelven 403. Antes se servía el repositorio `.git` completo.
- `connect-4/start.sh`: corregida la ruta a `/opt/proyectos/games` y eliminada la línea de Tailscale Funnel, que apuntaba al portfolio.
- Arrancado el servidor en el puerto 3000 para resolver el 502 de `/retro-games/`.
- `server.js`: escucha solo en `127.0.0.1:3000`. Ya no es accesible desde la LAN ni desde Tailscale. El acceso público es `https://marchm.net/retro-games/`, a través de nginx.
