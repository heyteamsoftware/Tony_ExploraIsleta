<?php
/**
 * Explora Isleta - API
 * Acciones: list (GET), create (POST multipart), delete (POST)
 *           admin_login, admin_update, admin_delete, admin_passwords (cabecera X-Admin-Key)
 * Todas las peticiones llevan la contraseña de la app en la cabecera X-App-Key.
 *
 * Las contraseñas NO están en el código: data/config.php guarda solo sus hashes
 * (no se sube a git y la web no lo sirve). Se cambian desde la app en modo admin.
 */
declare(strict_types=1);

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

const CONFIG_FILE = __DIR__ . '/data/config.php';
const TYPES = ['limpieza', 'accesibilidad', 'mobiliario', 'seguridad', 'verde'];
// Zona permitida (La Isleta y alrededores): lat min, lat max, lng min, lng max
const BOUNDS = [28.140, 28.195, -15.455, -15.395];
const PHOTO_MAX = 1024;   // lado mayor de la foto ampliada (px)
const THUMB_MAX = 240;    // lado mayor de la miniatura (px)

$dataDir   = __DIR__ . '/data';
$uploadDir = __DIR__ . '/uploads';
foreach ([$dataDir, $uploadDir] as $d) {
    if (!is_dir($d)) mkdir($d, 0775, true);
}

function out(array $data, int $code = 200): void {
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
function fail(string $msg, int $code = 400): void {
    out(['ok' => false, 'error' => $msg], $code);
}
function clean(string $s, int $max): string {
    $s = trim(preg_replace('/[\x00-\x09\x0B-\x1F\x7F]/u', '', $s) ?? '');
    return mb_substr($s, 0, $max);
}

// --- Contraseñas (hashes en data/config.php) ---
function loadConfig(): array {
    if (!is_file(CONFIG_FILE)) fail('Falta configurar las contraseñas en el servidor (data/config.php)', 500);
    $c = include CONFIG_FILE;
    if (!is_array($c) || empty($c['app_hash']) || empty($c['admin_hash'])) fail('Configuración del servidor no válida', 500);
    return $c;
}
function saveConfig(array $c): void {
    $code = "<?php\n// Generado por api.php: solo hashes, nunca contraseñas.\nreturn " . var_export($c, true) . ";\n";
    $tmp = CONFIG_FILE . '.tmp';
    if (file_put_contents($tmp, $code, LOCK_EX) === false || !rename($tmp, CONFIG_FILE)) {
        fail('No se pudieron guardar las contraseñas', 500);
    }
    @chmod(CONFIG_FILE, 0664);
    if (function_exists('opcache_invalidate')) opcache_invalidate(CONFIG_FILE, true);
}

$config   = loadConfig();
$key      = (string)($_SERVER['HTTP_X_APP_KEY'] ?? '');
$adminKey = (string)($_SERVER['HTTP_X_ADMIN_KEY'] ?? '');
$isAdmin  = $adminKey !== '' && password_verify($adminKey, $config['admin_hash']);
if (!$isAdmin && ($key === '' || !password_verify($key, $config['app_hash']))) fail('Contraseña incorrecta', 401);

// --- Base de datos ---
try {
    $db = new PDO('sqlite:' . $dataDir . '/isleta.sqlite');
    $db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $db->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
    $db->exec('PRAGMA journal_mode=WAL');
    $db->exec('CREATE TABLE IF NOT EXISTS pins (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT NOT NULL,
        lat REAL NOT NULL,
        lng REAL NOT NULL,
        description TEXT NOT NULL DEFAULT "",
        author TEXT NOT NULL,
        photo TEXT,
        thumb TEXT,
        created_at TEXT NOT NULL
    )');
} catch (Throwable $e) {
    fail('Error de base de datos', 500);
}

$action = $_GET['action'] ?? 'list';

// El nombre "admin" está reservado para quien tenga la contraseña de administración
if (!$isAdmin && mb_strtolower(trim((string)($_POST['author'] ?? ''))) === 'admin') {
    fail('El nombre "admin" está reservado', 403);
}

switch ($action) {
    case 'list':
        $rows = $db->query('SELECT * FROM pins ORDER BY id ASC')->fetchAll();
        foreach ($rows as &$r) {
            $r['id']  = (int)$r['id'];
            $r['lat'] = (float)$r['lat'];
            $r['lng'] = (float)$r['lng'];
        }
        out(['ok' => true, 'pins' => $rows]);

    case 'create':
        if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail('Método no permitido', 405);
        $type   = (string)($_POST['type'] ?? '');
        $lat    = filter_var($_POST['lat'] ?? null, FILTER_VALIDATE_FLOAT);
        $lng    = filter_var($_POST['lng'] ?? null, FILTER_VALIDATE_FLOAT);
        $desc   = clean((string)($_POST['description'] ?? ''), 1000);
        $author = clean((string)($_POST['author'] ?? ''), 40);

        if (!in_array($type, TYPES, true)) fail('Tipo de marca no válido');
        if ($lat === false || $lng === false) fail('Posición no válida');
        if ($lat < BOUNDS[0] || $lat > BOUNDS[1] || $lng < BOUNDS[2] || $lng > BOUNDS[3]) {
            fail('La marca tiene que estar dentro de La Isleta');
        }
        if ($author === '') fail('Falta el nombre');

        $photo = null;
        $thumb = null;
        if (!empty($_FILES['photo']) && $_FILES['photo']['error'] !== UPLOAD_ERR_NO_FILE) {
            if ($_FILES['photo']['error'] !== UPLOAD_ERR_OK) fail('No se pudo subir la foto');
            [$photo, $thumb] = savePhoto($_FILES['photo']['tmp_name'], $uploadDir);
        }

        $st = $db->prepare('INSERT INTO pins (type, lat, lng, description, author, photo, thumb, created_at)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
        $st->execute([$type, $lat, $lng, $desc, $author, $photo, $thumb, gmdate('c')]);
        $id = (int)$db->lastInsertId();
        $pin = $db->query('SELECT * FROM pins WHERE id = ' . $id)->fetch();
        $pin['id'] = $id; $pin['lat'] = (float)$pin['lat']; $pin['lng'] = (float)$pin['lng'];
        out(['ok' => true, 'pin' => $pin]);

    case 'delete':
        if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail('Método no permitido', 405);
        $id     = (int)($_POST['id'] ?? 0);
        $author = clean((string)($_POST['author'] ?? ''), 40);
        $st = $db->prepare('SELECT * FROM pins WHERE id = ?');
        $st->execute([$id]);
        $pin = $st->fetch();
        if (!$pin) fail('La marca no existe', 404);
        if (mb_strtolower($pin['author']) !== mb_strtolower($author)) {
            fail('Solo quien creó la marca puede borrarla', 403);
        }
        deletePin($db, $pin);
        out(['ok' => true]);

    // ---------- Administración (cabecera X-Admin-Key) ----------
    case 'admin_login':
        if (!$isAdmin) fail('Contraseña de administración incorrecta', 401);
        out(['ok' => true]);

    case 'admin_update':
        if (!$isAdmin) fail('No autorizado', 401);
        if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail('Método no permitido', 405);
        $id     = (int)($_POST['id'] ?? 0);
        $type   = (string)($_POST['type'] ?? '');
        $desc   = clean((string)($_POST['description'] ?? ''), 1000);
        $author = clean((string)($_POST['author'] ?? ''), 40);
        if (!in_array($type, TYPES, true)) fail('Tipo de marca no válido');
        if ($author === '') fail('Falta el nombre');
        $st = $db->prepare('SELECT * FROM pins WHERE id = ?');
        $st->execute([$id]);
        $old = $st->fetch();
        if (!$old) fail('La marca no existe', 404);

        $newPhoto = !empty($_FILES['photo']) && $_FILES['photo']['error'] !== UPLOAD_ERR_NO_FILE;
        if ($newPhoto || !empty($_POST['remove_photo'])) {
            $photo = $thumb = null;
            if ($newPhoto) {
                if ($_FILES['photo']['error'] !== UPLOAD_ERR_OK) fail('No se pudo subir la foto');
                [$photo, $thumb] = savePhoto($_FILES['photo']['tmp_name'], $uploadDir);
            }
            foreach (['photo', 'thumb'] as $f) {
                if ($old[$f] && is_file(__DIR__ . '/' . $old[$f])) @unlink(__DIR__ . '/' . $old[$f]);
            }
            $db->prepare('UPDATE pins SET photo = ?, thumb = ? WHERE id = ?')->execute([$photo, $thumb, $id]);
        }
        $db->prepare('UPDATE pins SET type = ?, description = ?, author = ? WHERE id = ?')
           ->execute([$type, $desc, $author, $id]);
        $st = $db->prepare('SELECT * FROM pins WHERE id = ?');
        $st->execute([$id]);
        $pin = $st->fetch();
        $pin['id'] = (int)$pin['id']; $pin['lat'] = (float)$pin['lat']; $pin['lng'] = (float)$pin['lng'];
        out(['ok' => true, 'pin' => $pin]);

    case 'admin_passwords':
        if (!$isAdmin) fail('No autorizado', 401);
        if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail('Método no permitido', 405);
        $newApp   = (string)($_POST['app_password'] ?? '');
        $newAdmin = (string)($_POST['admin_password'] ?? '');
        if ($newApp === '' && $newAdmin === '') fail('No has escrito ninguna contraseña nueva');
        if ($newApp !== '' && (mb_strlen($newApp) < 4 || mb_strlen($newApp) > 100)) {
            fail('La contraseña de alumnos debe tener entre 4 y 100 caracteres');
        }
        if ($newAdmin !== '' && (mb_strlen($newAdmin) < 8 || mb_strlen($newAdmin) > 100)) {
            fail('La contraseña de administración debe tener entre 8 y 100 caracteres');
        }
        // Las dos contraseñas tienen que ser distintas (si no, cualquier alumno sería admin)
        $finalAppSame = $newApp !== '' && ($newApp === $newAdmin || ($newAdmin === '' && password_verify($newApp, $config['admin_hash'])));
        $finalAdminSame = $newAdmin !== '' && $newApp === '' && password_verify($newAdmin, $config['app_hash']);
        if ($finalAppSame || $finalAdminSame) fail('La contraseña de alumnos y la de administración tienen que ser distintas');

        if ($newApp !== '')   $config['app_hash']   = password_hash($newApp, PASSWORD_DEFAULT);
        if ($newAdmin !== '') $config['admin_hash'] = password_hash($newAdmin, PASSWORD_DEFAULT);
        $config['updated_at'] = date('c');
        saveConfig($config);
        out(['ok' => true]);

    case 'admin_delete':
        if (!$isAdmin) fail('No autorizado', 401);
        if ($_SERVER['REQUEST_METHOD'] !== 'POST') fail('Método no permitido', 405);
        $ids = array_filter(array_map('intval', explode(',', (string)($_POST['ids'] ?? ''))));
        if (!$ids) fail('No hay marcas seleccionadas');
        $st = $db->prepare('SELECT * FROM pins WHERE id = ?');
        $deleted = 0;
        foreach ($ids as $id) {
            $st->execute([$id]);
            if ($pin = $st->fetch()) { deletePin($db, $pin); $deleted++; }
        }
        out(['ok' => true, 'deleted' => $deleted]);

    default:
        fail('Acción no válida');
}

/** Borra una marca y sus fotos. */
function deletePin(PDO $db, array $pin): void {
    foreach (['photo', 'thumb'] as $f) {
        if ($pin[$f] && is_file(__DIR__ . '/' . $pin[$f])) @unlink(__DIR__ . '/' . $pin[$f]);
    }
    $db->prepare('DELETE FROM pins WHERE id = ?')->execute([(int)$pin['id']]);
}

/**
 * Recodifica la foto con GD (quita metadatos y garantiza que es una imagen)
 * y genera dos versiones: ampliada (1024px) y miniatura (240px).
 */
function savePhoto(string $tmp, string $uploadDir): array {
    $data = @file_get_contents($tmp);
    if ($data === false || strlen($data) > 8 * 1024 * 1024) fail('Foto demasiado grande');
    $src = @imagecreatefromstring($data);
    if (!$src) fail('El archivo no es una imagen válida');

    $name  = bin2hex(random_bytes(8));
    $photo = 'uploads/' . $name . '.jpg';
    $thumb = 'uploads/' . $name . '_t.jpg';

    writeResized($src, __DIR__ . '/' . $photo, PHOTO_MAX, 68);
    writeResized($src, __DIR__ . '/' . $thumb, THUMB_MAX, 60);
    imagedestroy($src);
    return [$photo, $thumb];
}

function writeResized($src, string $dest, int $max, int $quality): void {
    $w = imagesx($src);
    $h = imagesy($src);
    $scale = min(1, $max / max($w, $h));
    $nw = max(1, (int)round($w * $scale));
    $nh = max(1, (int)round($h * $scale));
    $dst = imagecreatetruecolor($nw, $nh);
    $white = imagecolorallocate($dst, 255, 255, 255);
    imagefill($dst, 0, 0, $white);
    imagecopyresampled($dst, $src, 0, 0, 0, 0, $nw, $nh, $w, $h);
    imageinterlace($dst, true);
    imagejpeg($dst, $dest, $quality);
    imagedestroy($dst);
}
