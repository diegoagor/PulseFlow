# PulseFlow

App web de entrenamiento para el móvil, hecha con **Google Apps Script** y un **Google Sheet** como base de datos. Registra cada serie, precarga lo que hiciste la última vez y pide recomendaciones a **Claude** sin salir de la app.

Versión 1: pantalla de **Entreno** para pocos usuarios de confianza. Dieta y Progreso (InBody) quedan para la fase 2.

## Qué hace

| Función | Cómo |
| --- | --- |
| Tipos de entreno | Gym (pesas y máquinas), Gym en casa, CrossFit y Running/maratón. Cada uno tiene su catálogo de ejercicios por grupo. |
| Catálogo editable | En `src/Seed.gs` o directamente en las pestañas `Modalidades` y `Ejercicios` del Sheet. Desde la app puedes crear ejercicios nuevos, y antes de crearlos se buscan duplicados. |
| Precarga | Al elegir un ejercicio, la serie *n* se rellena con la serie *n* de la última vez. Dentro de la sesión, con la serie anterior. |
| Edición rápida | Botones −/+ con salto configurable (+1, +2,5, +5, +10 kg; en lb, +2,5 a +25) y teclado numérico propio al tocar el número. |
| Repetir serie | "Repetir última" con multiplicador ×1 a ×4: guarda copias sin reescribir nada. |
| Tipos de medida | Peso + reps + RIR, solo reps, tiempo, o distancia + tiempo (con ritmo /km). |
| Claude | Sugerencia de la próxima serie por ejercicio y análisis de los últimos 14 días, siempre bajo demanda. |
| Varios usuarios | Selector de usuario + PIN. Cada uno ve solo sus series. |
| Concurrencia | Cada escritura usa `LockService`, las series se guardan como filas nuevas y cada una lleva un id del cliente para que un reintento no la duplique. |
| Sin conexión | Si se corta la red, las series quedan en el móvil (⏳) y se envían solas al volver. |

## Estructura

```
src/
  appsscript.json   Manifiesto (zona horaria, web app)
  Code.gs           doGet() e include()
  Config.gs         Pestañas del Sheet y valores por defecto
  Db.gs             Lectura/escritura del Sheet, locks
  Setup.gs          setup() y syncCatalog()
  Seed.gs           Catálogo inicial de ejercicios  ← edítalo
  Auth.gs           Usuarios, PIN y tokens
  Api.gs            Funciones que llama la app
  Claude.gs         Integración con la API de Anthropic
  Index.html        Plantilla
  Styles.html       Estilos
  App.html          Lógica del frontend
test/
  gas-mocks.js      Simulación de los servicios de Apps Script
  server.test.js    Pruebas del backend (node)
  ui.test.js        Prueba de la interfaz en Chromium (Playwright)
```

## Instalación rápida (sin clasp, copiando 2 archivos)

1. En el editor de Apps Script ligado a tu Sheet, abre `Código.gs`, borra lo que tenga y pega el contenido de [`dist/Codigo.gs`](dist/Codigo.gs). Para copiarlo, ábrelo en GitHub y pulsa *Raw*, o el botón de copiar.
2. Pulsa **+** → *HTML*, ponle de nombre `Index` (sin `.html`) y pega el contenido de [`dist/Index.html`](dist/Index.html).
3. Guarda (Ctrl+S).
4. *Implementar → Nueva implementación → ⚙️ Aplicación web*. Ejecutar como **Yo**; quién tiene acceso: **Cualquier usuario con cuenta de Google**. Acepta los permisos.
5. Abre la URL `/exec` que te da. Las pestañas que falten se crean solas.

Cada vez que cambie el código: pega de nuevo los dos archivos y en *Implementar → Gestionar implementaciones → ✏️ → Versión: nueva versión*. Así la URL sigue siendo la misma.

`dist/` se genera con `node scripts/build-single.js` a partir de `src/`.

## Puesta en marcha con clasp (alternativa)

Necesitas Node 18 o superior en tu ordenador.

1. **Crea el Sheet.** Abre un Google Sheet vacío y llámalo, por ejemplo, `PulseFlow DB`.
2. **Crea el proyecto de Apps Script ligado al Sheet.** Desde el Sheet: *Extensiones → Apps Script*. En *Configuración del proyecto* (⚙️), copia el **ID de la secuencia de comandos** (Script ID).
3. **Activa la API de Apps Script** para tu cuenta en <https://script.google.com/home/usersettings>.
4. **Instala clasp e inicia sesión:**
   ```bash
   npm install -g @google/clasp@2.4.2
   ```
   ```bash
   clasp login
   ```
5. **Conecta el repo con tu proyecto:**
   ```bash
   cp .clasp.json.example .clasp.json
   ```
   Pega tu Script ID en `.clasp.json`. Este archivo está en `.gitignore` y no se sube al repo.
6. **Sube el código:**
   ```bash
   clasp push
   ```
   Si pregunta si quieres sobrescribir el manifiesto, responde que sí.
7. **(Opcional) Ejecuta `setup()`.** Crea las pestañas que falten y carga el catálogo de `Seed.gs`. La app también crea las pestañas sola la primera vez que se usa.
8. **Despliega la web app:** *Implementar → Nueva implementación → Aplicación web*.
   - Ejecutar como: **Yo**
   - Quién tiene acceso: **Cualquier usuario con cuenta de Google**

   Copia la URL `/exec`: esa es la app. En el móvil, ábrela y usa *Añadir a pantalla de inicio*.
9. **Crea los usuarios.** Abre la URL, crea tu usuario con un PIN y pásale la URL a tu amigo para que cree el suyo.

### Activar Claude

1. Crea una API key en <https://platform.claude.com> (Console de Anthropic). Se paga aparte: **no** la cubre una suscripción de claude.ai.
2. En Apps Script: *Configuración del proyecto → Propiedades de la secuencia de comandos → Añadir*:
   - `ANTHROPIC_API_KEY` = tu key

La key queda en el servidor y nunca llega al navegador ni al repo.

Opcionales (también en Script Properties):

| Propiedad | Por defecto | Para qué |
| --- | --- | --- |
| `CLAUDE_MODEL` | `claude-opus-5-5` | Modelo. `claude-haiku-5-5` cuesta mucho menos por token, a cambio de recomendaciones menos elaboradas. |
| `CLAUDE_EFFORT` | `low` | Cuánto razona el modelo: `low`, `medium` o `high`. Más esfuerzo usa más tokens. |
| `AI_DAILY_LIMIT` | `30` | Máximo de consultas a Claude por usuario y día. |
| `CLAUDE_FALLBACK` | (activado) | Pon `off` para desactivar el reintento automático en otro modelo cuando una respuesta es rechazada. |
| `SIGNUP_CODE` | (sin código) | Si lo defines, hará falta este código para crear usuarios nuevos. |
| `TOKEN_DAYS` | `30` | Días que dura la sesión antes de volver a pedir el PIN. |

**Cómo se mantiene bajo el gasto:**
- Solo se envía un resumen corto del ejercicio (las últimas 6 sesiones en formato `50x8@2`), unos cientos de caracteres.
- La respuesta llega en JSON con esquema fijo.
- Se guarda en caché hasta que registras una serie nueva.
- Hay un límite diario por usuario.
- Cada llamada queda en la pestaña `AiLog` con los tokens usados, para que veas el gasto real.

El system prompt va marcado para prompt caching, pero la API solo cachea a partir de un tamaño mínimo de prompt. Si el prompt es más corto, simplemente no se cachea (no da error).

## Editar el catálogo

- **Desde el Sheet:** edita las pestañas `Modalidades` y `Ejercicios`. Para ocultar un ejercicio sin perder su historial, pon `activo` = `FALSE`. Para crear una modalidad nueva, agrega una fila con `id`, `nombre`, `metrica_default` y `orden`.
- **Desde el código:** edita `src/Seed.gs` (el formato está explicado arriba del archivo), haz `clasp push` y ejecuta `syncCatalog()`. Agrega lo que falte sin duplicar ni borrar.
- **Desde la app:** "+ Ejercicio" → "Crear ejercicio nuevo".

No cambies los nombres de las columnas (fila 1). Sí puedes reordenarlas o agregar columnas propias.

## Seguridad: qué protege y qué no

La v1 está pensada para pocas personas de confianza:
- La web app corre con tu cuenta; los demás usuarios **no** tienen acceso al Sheet.
- Los PIN se guardan con hash SHA-256 y salt. Tras 5 intentos fallidos, ese usuario queda bloqueado 15 minutos.
- La sesión es un token firmado con HMAC (secreto en Script Properties) que caduca a los 30 días.
- Cualquiera con la URL puede **ver los nombres** de los usuarios y crear uno nuevo, salvo que definas `SIGNUP_CODE`.
- Un PIN de 4 dígitos no es una contraseña fuerte. Para muchas cuentas habrá que pasar a login real (OAuth con Google, o un backend propio) y separar los datos por usuario. Está anotado como fase futura.

## Pruebas

```bash
node test/server.test.js
```

Ejecuta 21 pruebas del backend con los servicios de Apps Script simulados: usuarios y PIN, tokens, series, duplicados por reintento, permisos entre usuarios, catálogo y la petición a Claude.

```bash
node test/ui.test.js
```

Recorre la app en Chromium con Playwright: crear usuario, sesión, teclado, saltos, repetir, Claude, modo sin conexión, precarga y ejercicio nuevo. Deja capturas en `test/screenshots/`.

Las simulaciones no sustituyen probar en Apps Script real: los locks, la caché y la API de Claude solo se comportan de verdad allí.

## Deploy automático (opcional)

El workflow `.github/workflows/ci.yml` corre las pruebas en cada push. Si además configuras estos *secrets* del repo (*Settings → Secrets and variables → Actions*), hace `clasp push` y actualiza la web app al hacer push a `main`:

- `CLASPRC_JSON`: el contenido de `~/.clasprc.json` después de `clasp login`. Contiene tu token de Google: trátalo como una contraseña.
- `SCRIPT_ID`: el Script ID.
- `DEPLOYMENT_ID` (opcional): el id de la implementación web (*Implementar → Gestionar implementaciones*). Si falta, solo se sube el código y la versión publicada no cambia.

Sin estos secrets, el job de deploy se omite.

## Próximas fases

- Dieta e InBody/Progreso (los diseños ya existen en el mockup).
- Historial y gráficas por ejercicio.
- Login real y separación de datos para muchas cuentas.
