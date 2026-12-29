# Odoo Auto Access

Mantiene sincronizado tu módulo de Odoo mientras programas. Al guardar un modelo agrega sus permisos, sus imports y la entrada del manifest. Al borrarlo, quita los permisos y los imports que quedaron sobrando.

## Qué hace

| Cuando | Permisos (CSV) | `__init__.py` | `__manifest__.py` |
|---|---|---|---|
| Guardas un modelo nuevo | Agrega la línea | Agrega el import del archivo y de la carpeta | Registra el CSV si falta |
| Guardas un modelo que solo hereda, un `AbstractModel` o un controlador | No cambia | Agrega el import del archivo y de la carpeta | No cambia |
| Quitas un modelo del código y guardas | Quita la línea | No cambia | No cambia |
| Borras un archivo o carpeta desde VS Code | Quita las líneas de sus modelos | Quita el import | No cambia |

Si `security/ir.model.access.csv` o algún `__init__.py` no existe, lo crea.

## Instalación

1. Descarga el archivo `.vsix` desde [Releases](https://github.com/RandyX100k/odoo-auto-access/releases/latest).
2. En VS Code abre **Extensions**, haz clic en `...` y elige **Install from VSIX**.

## Ejemplo

Guardas `models/prueba.py` con `Cmd+S` o `Ctrl+S`:

```python
from odoo import models


class Prueba(models.Model):
    _name = "prueba.prueba"
```

En `security/ir.model.access.csv` se agrega:

```csv
access_prueba_prueba_user,prueba.prueba.user,model_prueba_prueba,base.group_user,1,1,1,0
```

En `models/__init__.py`:

```python
from . import prueba
```

Y si faltan, `from . import models` en el `__init__.py` del módulo y el CSV en `data` del manifest.

Si borras `prueba.py` desde el explorador de VS Code, se quitan su permiso y su import.

## Comando

`Odoo: Generar permisos e imports del archivo actual` hace lo mismo que al guardar, sobre el archivo Python abierto.

## Configuración

| Opción | Por defecto | Para qué sirve |
|---|---|---|
| `odooAutoAccess.enabled` | `true` | Actuar al guardar y al borrar |
| `odooAutoAccess.addImports` | `true` | Agregar los imports que falten |
| `odooAutoAccess.removeDeleted` | `true` | Quitar permisos e imports de lo borrado |
| `odooAutoAccess.group` | `base.group_user` | Grupo que recibe los permisos |
| `odooAutoAccess.modelPermissions` | `1,1,1,0` | Leer, escribir, crear y borrar en `Model` |
| `odooAutoAccess.transientPermissions` | `1,1,1,1` | Leer, escribir, crear y borrar en `TransientModel` |

## Ten en cuenta

- Revisa los permisos generados. Por defecto, todos los usuarios internos pueden leer, escribir y crear en tus modelos nuevos.
- Los permisos se quitan sin pedir confirmación. Revisa los cambios en git antes de cada commit.
- Al cambiar el `_name` de un modelo se crea una línea nueva con los permisos por defecto.
- El autoguardado no agrega ni quita nada; tienes que guardar tú.
- Si borras un archivo fuera de VS Code, su import no se quita.
- Al renombrar un archivo, el import anterior no se quita.
- Los XML nuevos no se registran en el manifest.
- Si un `_name` o `_inherit` del módulo no es texto fijo, no se quita ningún permiso de ese módulo.
- Los imports comentados no se tocan.
- Se ignoran las carpetas `tests`, `migrations`, `upgrades` y `static` al agregar permisos e imports.

## Compatibilidad

Para Odoo 17, 18 y 19. Trabaja con `ir.model.access.csv`; no soporta `ir.access.csv`, el formato de Odoo 20.

Este proyecto no está afiliado a Odoo S.A.

## Autor

Creada por **Randy Daniel Ciprian Salcedo** · [GitHub](https://github.com/RandyX100k)
