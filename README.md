# Explora Isleta – CIFP Tony Gallardo

Mapa colaborativo para que el alumnado explore el barrio de **La Isleta** (Las Palmas de Gran Canaria) y marque con chinchetas las cosas que se pueden mejorar.

**App:** https://myappsserver.duckdns.org/exploraisleta/
**Contraseña de entrada:** `isleta`

## Cómo funciona

1. Entras con tu **nombre** y la contraseña. El nombre se guarda en el navegador (`localStorage`) para las siguientes veces. El botón **Salir** lo borra.
2. Ves el mapa de La Isleta. Si estás en el barrio, aparece tu ubicación en tiempo real (punto azul).
3. **Toca el mapa** para dejar una marca: eliges el tipo, escribes los detalles y, si quieres, haces una foto.
4. Todo el mundo ve todas las marcas. Al tocar una se ve el tipo, autor, fecha, descripción y la foto (miniatura que se amplía al tocarla).
5. Quien creó una marca puede borrarla.

### Modo administrador

Entrando con el nombre **`admin`** y la contraseña de administración se activa el modo administrador (barra superior granate). Al tocar cualquier marca aparecen los botones **Editar marca** (tipo, descripción y foto: cambiarla o quitarla) y **Borrar marca**. El nombre `admin` está reservado: no se puede usar con la contraseña normal.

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

## Despliegue

```bash
scp -i servidor-apps.key -r index.html api.php manifest.webmanifest .htaccess css js img ubuntu@129.151.249.242:/var/www/html/exploraisleta/
```

Las carpetas `data/` y `uploads/` deben pertenecer a `www-data` para que PHP pueda escribir.

Para cambiar las contraseñas, edita `APP_PASSWORD` y `ADMIN_PASSWORD` en `api.php`.
