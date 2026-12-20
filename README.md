# PulseFlow

App para el móvil que registra **comidas y macros**, **peso e InBody** y **entreno**. Se instala desde el navegador (PWA), se publica gratis en GitHub Pages y guarda los datos en **Supabase**. Cada usuario ve solo lo suyo.

La versión anterior (Apps Script + Google Sheet) sigue entera en la rama [`apps-script`](https://github.com/diegoagor/PulseFlow/tree/apps-script).

## Pantallas

| Pestaña | Qué hace |
| --- | --- |
| **Hoy** | Anillo con las kcal que quedan y barras de macros. Cada momento muestra lo registrado (con botón para borrar y deshacer) y, si falta, el plato del **plan semanal** con un texto que explica qué aporta frente a lo que te falta y un consejo. ✓ lo registra en un toque; ⇄ elige otra variante. Botón rápido **Agregar comida por foto** y entreno de hoy en una línea. |
| **Comidas** | Tres pestañas. **Plan semanal**: plantilla de lunes a domingo por momento, con kcal y macros del día contra tus objetivos, porción por plato, variantes y "copiar a otros días". **Platos**: tus platos con búsqueda, foto, código y plato nuevo. **Compras**: ingredientes del plan para los próximos 3, 5 o 7 días con cantidades sumadas (y el equivalente en crudo de arroz, pasta y legumbres), para tildar y copiar. |
| **Editar comida** | Cada ingrediente con sus gramos (− / + o escribiéndolos), sus kcal y macros. Agregar un alimento (catálogo, alimentos propios o código de barras), porción (½ a 2), guardar solo esa comida, guardarla como plato nuevo o actualizar el plato original.. Cada ingrediente tiene **alternativas** (⇄): por ejemplo boniato en vez de patata, con la diferencia de kcal y macros y los gramos para igualar kcal. Un plato puede tener **variantes** (otras versiones) que se eligen en el plan. |
| **Foto** (botón central) | Sacás la foto y Claude detecta los ingredientes, estima los gramos y los macros. Lo dudoso (confianza baja, aceite que no se ve) sale en naranja para revisar. Si se parece a uno de tus platos, te ofrece usarlo. |
| **Fotos** | Cada plato y cada comida pueden tener su foto (editor → Agregar foto, o el 📷 al lado de un plato en Comidas). Se ven en miniatura en Hoy y en Comidas, y al tocarlas se agrandan. Una comida hecha con un plato muestra la foto del plato si no tiene una propia. La foto del plato analizado se guarda con la comida. Se guardan en un bucket privado de Supabase Storage. |
| **Cuerpo** | Peso con gráfico de 30 días, tabla por semana (peso medio, cambio, kcal/día y entrenos), último InBody contra el anterior, carga de InBody por foto o a mano, peso a mano e historial.. **Tendencia semanal** (kg/semana de los últimos 21 días), proyección a tu peso objetivo y gasto real estimado. |
| **Entreno** | Semana con lo hecho, la rutina que toca (por día fijo o rotación), sesión con series marcables, peso en lb o kg precargado de la última vez, temporizador de descanso, y series guardadas en el móvil si no hay conexión. Planes listos (Upper/Lower, Full body, PPL) y editor de rutinas. |
| **Perfil** (última pestaña) | Tres secciones: **Cuerpo** (lo de la fila anterior), **Objetivos** (cálculo con InBody, kcal y macros, "No me gusta") y **Ajustes** (datos, unidad del gimnasio, Renpho y cuenta). Antes: | Objetivos (kcal, proteína, % de carbos y grasa, peso objetivo), unidad del gimnasio, balanza Renpho y cuenta. |

## Instalación

### 1. Base de datos
En Supabase → **SQL Editor** → New query, pegá todo [`supabase/schema.sql`](supabase/schema.sql) y tocá **Run**. Crea las tablas, las reglas de seguridad (RLS) y un catálogo de ~50 alimentos. Se puede volver a ejecutar sin romper nada.

### 2. Conectar la app
En **Project Settings → API Keys** copiá la **publishable key** (`sb_publishable_…`) y pegala en [`config.js`](config.js). Es pública por diseño. **Nunca** pongas ahí la secret key ni la `service_role`.

### 3. Ingreso
En **Authentication → URL Configuration**:
- Site URL: `https://diegoagor.github.io/PulseFlow/`
- Redirect URLs: `https://diegoagor.github.io/PulseFlow/**`

Opcional: en **Authentication → Sign In / Providers → Email**, desactivar *Confirm email* para que no haga falta confirmar el correo (el SMTP gratis de Supabase manda pocos emails por hora). Para **Google**, activá el proveedor con tu Client ID y Client Secret (se cargan en Supabase, no en este repo).

### 3b. Fotos
Si ya habías ejecutado `schema.sql` antes de que existieran las fotos, ejecutá también [`supabase/migrations/002_fotos.sql`](supabase/migrations/002_fotos.sql). Crea el bucket privado `fotos` y sus permisos.

### 3c. Plan semanal y variantes
Si ya habías ejecutado `schema.sql` antes, ejecutá también [`supabase/migrations/003_plan.sql`](supabase/migrations/003_plan.sql). Crea la tabla `plan` y la columna `grupo` de los platos.

### 3d. Objetivos y hábitos
Ejecutá también [`004_objetivos.sql`](supabase/migrations/004_objetivos.sql) y [`005_habitos.sql`](supabase/migrations/005_habitos.sql) si tu base es anterior. Agregan objetivo, actividad, déficit, "No me gusta" y dónde comés cada día (casa, trabajo o fuera).

### 4. Publicar
En GitHub → **Settings → Pages** → *Deploy from a branch* → `main` / `(root)`. La app queda en `https://diegoagor.github.io/PulseFlow/`.

En el iPhone: abrila en Safari → Compartir → **Añadir a pantalla de inicio**. En Android: Chrome → ⋮ → **Instalar app**.

### 5. Foto del plato e InBody por foto (opcional, de pago)
Usa la API de Anthropic desde una función de Supabase, así la key nunca llega al móvil.

1. Supabase → **Edge Functions** → *Deploy a new function* → *Via Editor*. Nombre: `analizar-foto`. Pegá [`supabase/functions/analizar-foto/index.ts`](supabase/functions/analizar-foto/index.ts) y desplegá.
2. En los detalles de la función, desactivá **Verify JWT** (la función comprueba la sesión ella misma).
3. **Edge Functions → Secrets**: `ANTHROPIC_API_KEY` = tu key de [console.anthropic.com](https://console.anthropic.com). Opcionales: `CLAUDE_MODEL` (por defecto `claude-sonnet-5-5`) y `AI_DAILY_LIMIT` (fotos por usuario y día, por defecto 30).

Sin esto, la app funciona igual: la foto avisa que la función no está y ofrece cargar a mano. Cada foto se paga a Anthropic según los tokens. La tabla `ai_log` registra cada uso.

### 6. Balanza Renpho (opcional)
Renpho no tiene API abierta, pero manda el peso a Apple Salud. Un Atajo de iPhone lo lee y lo manda a la función `peso`:

1. Desplegá [`supabase/functions/peso/index.ts`](supabase/functions/peso/index.ts) igual que la anterior, con el nombre `peso` y **Verify JWT desactivado**.
2. En la app: Perfil → Balanza Renpho. Ahí está tu dirección personal y los pasos del atajo (Buscar muestras de salud → Obtener contenido de URL), más una automatización diaria.

El token de la dirección identifica tu cuenta. Si se filtra, cambialo desde la app. En Android no hay atajos: peso a mano.

## Estructura

```
index.html  style.css  app.js     La app (sin build, JS plano)
catalog.js                         Ejercicios y planes  ← editalo
config.js                          URL y publishable key de Supabase
sw.js  manifest.webmanifest        Instalación y uso sin conexión
supabase/schema.sql                Tablas, RLS y catálogo de alimentos
supabase/functions/analizar-foto   Foto del plato / InBody con Claude
supabase/functions/peso            Peso desde el Atajo de Renpho
```

Cuando cambies `app.js` o `style.css`, subí el número de `?v=` en `index.html` y `sw.js` para que los móviles bajen la versión nueva.

## Datos

- Las comidas guardan sus ingredientes con los valores por 100 g: si después cambiás un plato o un alimento, el historial no cambia.
- Los pesos se guardan en kg y la app muestra lb si lo elegís.
- El catálogo común de alimentos (sin dueño) lo leen todos. Los alimentos que crea cada uno son privados.
- Los datos de la versión anterior (Google Sheet) no se migran solos.
