# PulseFlow

App web de entrenamiento para el móvil, hecha con **Google Apps Script** y un **Google Sheet** como base de datos. Registra cada serie, precarga lo que hiciste la última vez y te da **insights diarios gratis** (subir o no el peso, grupos musculares con falta o exceso de volumen, alertas de InBody). Claude es opcional y de pago.

Versión 1: pantalla de **Entreno** para pocos usuarios de confianza. Dieta y Progreso (InBody) quedan para la fase 2.

## Qué hace

| Función | Cómo |
| --- | --- |
| Tipos de entreno | Gym (pesas y máquinas), Gym en casa, CrossFit y Running/maratón. Cada uno tiene su catálogo de ejercicios por grupo. |
| Selector con etiquetas | Filtra combinando etiquetas: músculo (Pecho, Espalda, Piernas…), tipo (Push, Pull) y material (Barra, Mancuernas, Máquina, Polea, Peso corporal…). Dentro de una fila suman (Barra **o** Mancuernas) y entre filas se combinan (Espalda **y** Pull **y** Barra). Cada etiqueta muestra cuántos ejercicios quedan, y las que dejarían la lista vacía se ocultan. Arriba salen tus ejercicios recientes. La fila de músculos se desliza en horizontal; tipo y material están en "Filtros", para que la lista tenga espacio. |
| Catálogo editable | En `src/Seed.gs` o directamente en las pestañas `Modalidades` y `Ejercicios` del Sheet. Desde la app puedes crear ejercicios nuevos, y antes de crearlos se buscan duplicados. |
| Precarga | Al elegir un ejercicio, la serie *n* se rellena con la serie *n* de la última vez. Dentro de la sesión, con la serie anterior. |
| Edición rápida | Botones −/+ con salto configurable (+1, +2,5, +5, +10 kg; en lb, +2,5 a +25) y teclado numérico propio al tocar el número. |
| Editar series | Lápiz ✎ en cada serie de la sesión: la carga en el formulario ("Editando serie N") y "Guardar cambios" la corrige, también en el Sheet. Funciona aunque la serie aún no se haya enviado. |
| Progreso | Pestaña con atajos de 7, 14, 30 y 90 días o Todo: sesiones, días, series y volumen; los ejercicios que más y menos evolucionaron (mejor serie, comparada como 1RM estimado, de la primera a la última sesión del periodo); gráfica del peso máximo por sesión de cada ejercicio; y lista de sesiones desplegable. |
| Repetir serie | "Repetir última" con multiplicador ×1 a ×4: guarda copias sin reescribir nada. |
| Tipos de medida | Peso + reps + RIR, solo reps, tiempo, o distancia + tiempo (con ritmo /km). |
| Insights diarios | Reglas fijas, sin IA y sin coste. Se calculan una vez al día y se guardan en la pestaña `Insights`. Ver [Insights diarios](#insights-diarios). |
| Claude (opcional) | Si configuras una API key (de pago): sugerencia de la próxima serie y análisis de 14 días. Sin key, no aparece. |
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
  Tags.gs           Etiquetas automáticas de los ejercicios
  Auth.gs           Usuarios, PIN y tokens
  Api.gs            Funciones que llama la app
  Claude.gs         Integración con la API de Anthropic (opcional)
  Insights.gs       Insights diarios por reglas  ← umbrales en INSIGHT_RULES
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

Si el código nuevo usa un permiso nuevo (por ejemplo, los activadores de los insights diarios), Google lo pide una sola vez. Para concederlo:

1. En el editor, elige la función `dailyInsights` en el desplegable.
2. Pulsa ▶ *Ejecutar*.
3. Acepta los permisos.

Si no lo haces, la web app puede dar un error de autorización.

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

## Insights diarios

Gratis: los calcula el propio Apps Script con reglas, sin llamar a ninguna IA.

**Cuándo se calculan**
- Cada día a las 05:00, con un activador que la app crea sola la primera vez que se abre (*Activadores* en el editor de Apps Script).
- Si ese día aún no hay insights para ti, se calculan al abrir la app.
- En *Perfil → Recalcular ahora* puedes recalcularlos después de entrenar.

En la pestaña `Insights` queda solo la tanda más reciente de cada usuario.

**Qué dicen**

| Tipo | Regla |
| --- | --- |
| Subir peso | Doble progresión: en la última sesión llegaste al máximo de reps del objetivo (p. ej. 8 en `3 × 6–8`) en todas las series con el peso más alto y con RIR ≥ 1. Sube +2,5 kg (+5 kg en pierna, +1 kg si el peso es menor de 20 kg). Sin objetivo se usa 8–12. |
| Mantener | Estás dentro del rango, o llegaste al máximo pero al fallo (RIR 0). Solo se ve dentro del ejercicio. |
| Bajar | Dos sesiones seguidas con el mismo peso sin llegar al mínimo de reps: baja ~10 %. |
| Estancado | 3 sesiones con el mismo peso sin mejorar el total de reps. |
| Volumen por grupo | Series de los últimos 7 días frente a un rango orientativo (pecho, espalda y piernas 10–20; hombros 8–20; brazos 6–16; core 4–16). Avisa de falta de volumen (con ejercicios del catálogo), sobrecarga, subidas bruscas y más empuje que tirón. |
| Running | Avisa si los km semanales suben más de un 10 %. |
| InBody | Pérdida de músculo, piernas por debajo del 90 %, asimetría entre brazos de más de 5 puntos, o bajada de grasa manteniendo músculo. |

Los umbrales están en `INSIGHT_RULES` (`src/Insights.gs`). Son guías generales de entrenamiento, no consejo médico ni personalizado.

**Cargar el InBody:** añade una fila por medición en la pestaña `InBody`:
- `usuario`: el nombre exacto con el que entras en la app.
- `fecha`: la fecha de la medición.
- Los valores del informe.
- Los `*_pct`: el % de masa magra segmental respecto al ideal, que viene en el informe (100 = normal).

Las columnas que no tengas puedes dejarlas vacías.

### Activar Claude (opcional, de pago)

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

**Etiquetas:** columna `tags` de la pestaña `Ejercicios`, separadas por comas (ej. `Espalda, Pull, Mancuernas`).
- Si la celda está vacía, se calculan solas a partir del nombre y el grupo (reglas en `src/Tags.gs`).
- Si escribes algo, se usa tal cual. Puedes inventar etiquetas nuevas: aparecen en el selector en la fila "Otras".
- `fillTags()` rellena las celdas vacías con las automáticas, para que puedas corregirlas a mano.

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

Ejecuta 31 pruebas del backend con los servicios de Apps Script simulados: usuarios y PIN, tokens, series, duplicados por reintento, permisos entre usuarios, catálogo, la petición a Claude y las reglas de insights y las etiquetas.

```bash
node test/ui.test.js
```

Recorre la app en Chromium con Playwright: crear usuario, sesión, teclado, saltos, repetir, Claude, modo sin conexión, precarga, editar series, filtros por etiquetas, ejercicio nuevo, insights y Progreso. Deja capturas en `test/screenshots/`.

Las simulaciones no sustituyen probar en Apps Script real: los locks, la caché y la API de Claude solo se comportan de verdad allí.

## Deploy automático (opcional)

El workflow `.github/workflows/ci.yml` corre las pruebas en cada push. Si además configuras estos *secrets* del repo (*Settings → Secrets and variables → Actions*), hace `clasp push` y actualiza la web app al hacer push a `main`:

- `CLASPRC_JSON`: el contenido de `~/.clasprc.json` después de `clasp login`. Contiene tu token de Google: trátalo como una contraseña.
- `SCRIPT_ID`: el Script ID.
- `DEPLOYMENT_ID` (opcional): el id de la implementación web (*Implementar → Gestionar implementaciones*). Si falta, solo se sube el código y la versión publicada no cambia.

Sin estos secrets, el job de deploy se omite.

## Próximas fases

- Dieta e InBody/Progreso en la app (los diseños ya existen en el mockup). Hoy el InBody se carga a mano en el Sheet.
- Insights que crucen InBody con el historial para ver qué ejercicios dan más progreso.
- Login real y separación de datos para muchas cuentas.
