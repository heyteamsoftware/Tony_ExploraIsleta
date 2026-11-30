# Explora Isleta – CIFP Tony Gallardo

Mapa colaborativo para que el alumnado explore el barrio de **La Isleta** (Las Palmas de Gran Canaria) y marque con chinchetas las cosas que se pueden mejorar.

**App:** https://cifptonygallardo.sargo-kanyu.ts.net/exploraisleta/
**Contraseña de entrada:** te la da el profesorado.

## Cómo funciona

1. Entras con tu **nombre** y la contraseña. El nombre se guarda en el navegador (`localStorage`) para las siguientes veces. El botón **Salir** lo borra.
2. Ves el mapa de La Isleta. Si estás en el barrio, aparece tu ubicación en tiempo real (punto azul).
3. **Toca el mapa** para dejar una marca: eliges el tipo, escribes los detalles y, si quieres, haces una foto.
4. Todo el mundo ve todas las marcas. Al tocar una se ve el tipo, autor, fecha, descripción y la foto (miniatura que se amplía al tocarla).
5. Quien creó una marca puede borrarla.

### Modo administrador

Entrando con el nombre **`admin`** y la contraseña de administración se activa el modo administrador (barra superior granate). Al tocar cualquier marca aparecen los botones **Editar marca** (tipo, descripción y foto: cambiarla o quitarla) y **Borrar marca**. El nombre `admin` está reservado: no se puede usar con la contraseña normal.

En modo administrador aparece también el botón **Claves**, para cambiar la contraseña de alumnos y la de administración sin tocar el servidor.

### Contraseñas

Las contraseñas **no están en el código ni en este repositorio**. El servidor guarda solo sus hashes (no se pueden leer) en `data/config.php`, que no se sube a git y que la web no sirve.

Si se instala la app desde cero hay que crear ese fichero una vez en el servidor, con dueño `www-data`:

```bash
php -r '$c = ["app_hash" => password_hash($argv[1], PASSWORD_DEFAULT), "admin_hash" => password_hash($argv[2], PASSWORD_DEFAULT)]; echo "<?php\nreturn " . var_export($c, true) . ";\n";' CLAVE_ALUMNOS CLAVE_ADMIN > data/config.php
```

Después se pueden cambiar desde la app con el botón **Claves**.

### Tipos de marca

| Color | Tipo | Ejemplos |
|---|---|---|
| 🟡 | Limpieza y residuos | Basura, contenedores llenos, suciedad, pintadas |
| 🔵 | Accesibilidad | Aceras rotas, escalones sin rampa, obstáculos |
| 🟣 | Mobiliario urbano | Bancos, farolas, papeleras o señales rotas |
| 🔴 | Seguridad y tráfico | Pasos de peatones, poca iluminación, coches mal aparcados |
| 🟢 | Zonas verdes y costa | Árboles, parques, jardines, playa |

### Fotos

La foto se reduce primero en el móvil (máx. 1280 px) y después el servidor la recodifica con GD en dos versiones: **ampliada** (1024 px, JPEG calidad 68) y **miniatura** (240 px). Así cada marca ocupa unos 100–150 KB y se eliminan los metadatos (incluida la ubicación GPS de la foto).

## Estructura

```
index.html            Interfaz
css/style.css         Estilos
js/app.js             Lógica del mapa (Leaflet + OpenStreetMap)
js/types.js           Los 5 tipos de marca (colores, iconos)
api.php               API: list / create / delete + admin_login / admin_update / admin_delete (PHP + SQLite)
data/                 Base de datos SQLite (no se sube a git, acceso bloqueado)
uploads/              Fotos (no se suben a git)
manifest.webmanifest  Para "Añadir a pantalla de inicio"
```

Requisitos del servidor: Apache con `AllowOverride All`, PHP 8 con `pdo_sqlite`, `gd` y `mbstring`.

## Despliegue (TGSERVER)

Desde el 30/11/2026 la app está en **TGSERVER**, el servidor del centro, en la carpeta `/var/www/html/exploraisleta/`.

- Dirección pública: https://cifptonygallardo.sargo-kanyu.ts.net/exploraisleta/
- Desde la red del centro: https://172.30.61.200/exploraisleta/ (certificado propio: el navegador avisa)

Los archivos se suben por SFTP con el usuario `webdeploy`. La contraseña se la pides a Fernando; no se escribe en ningún sitio.

```bash
sftp webdeploy@172.30.61.200
```

- El usuario está enjaulado: la app está en `/html/exploraisleta/`.
- Desde fuera del centro solo funciona con Tailscale (host `cifptonygallardo`). El puerto 22 no está abierto a Internet.
- Sube solo el código: `index.html`, `api.php`, `manifest.webmanifest`, `.htaccess`, `css/`, `js/` e `img/`.
- **No subas nunca** `data/` ni `uploads/`, porque guardan las marcas y fotos reales. Tampoco subas `.git`.
- Los ficheros deben quedar como `www-data:www-data`, con carpetas `2775` y ficheros `664`.
- Antes de sobrescribir datos reales, haz copia. Después de cada cambio, prueba la dirección pública.

No hay despliegue automático desde GitHub. El servidor antiguo (Oracle) está congelado y no se usa.

