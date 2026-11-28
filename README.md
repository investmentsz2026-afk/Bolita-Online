# Bolita Online — Fases 1 a 6 (Producción en Vercel, Neon PostgreSQL, PWA y APK Firmado)

Aplicación web móvil instalable (PWA) y API para **Bolita Online**, conectada a **PostgreSQL en Neon** (sin Docker ni servicios PostgreSQL locales).  
> *«Elige un número del 1 al 100. Cada hora se revela un ganador para toda la mesa».*

---

## 1. Alcance implementado (Fases 1, 2, 3, 4 y 5)

- **Identidad y diseño en modo claro (320–430 px y escritorio):** Fuente **Manrope** con cifras tabulares (`tabular-nums`), fondo marfil (`#FAF9F5`), superficies blancas, texto verde petróleo (`#103A38`), botones principales en verde profundo (`#076B59`), tarjetas de saldo en menta suave (`#DDF7EC`), bolita y acentos en dorado cálido (`#F2B44C`) y PWA instalable en modo `standalone`.
- **Cuentas, sesiones y permisos (Fase 1):**
  - Registro público exclusivo para cuentas `JUGADOR`, ID público único (`BL-XXXXXX`), contraseñas con **Argon2id**, sesiones en base de datos mediante cookies `HttpOnly` (`bolita_sid`), protección CSRF y revocación inmediata al bloquear una cuenta.
- **Caja, recargas, retiros, correcciones y límites diarios (Fase 2):**
  - Flujo del jugador por WhatsApp (`+1 (757) 714-1110`) mediante hojas inferiores móviles (*bottom sheets*) sin modificar saldos al abrir el chat.
  - Acreditación de recargas idempotente con comprobante único, reserva/pago/cancelación de retiros en dos pasos, correcciones justificadas sin reponer cupo de moderadores ni tocar reservas, y límite diario configurable por `MODERADOR`.
- **Mesa compartida, rondas de una hora, apuestas y tickets verificables (Fase 3):**
  - **Una mesa y una ronda para todos:** Todos los jugadores ven el mismo código de ronda (`RD-XXXXXX`), la misma hora de cierre (reloj del servidor como autoridad, duración estándar de 1 hora) y la misma huella `SHA-256`.
  - **Ganador secreto fijado al abrir:** Se elige con `crypto.randomInt(1, 101)` (probabilidad uniforme del 1 al 100) junto a un secreto aleatorio nuevo de 32 bytes. Se publica la huella `SHA-256` sobre la representación estable:
    ```text
    BOLITA-SHA256-V1|round:<RD-XXXXXX>|winner:<1..100>|secret:<64_hex_chars>
    ```
    El material secreto se almacena cifrado con **AES-256-GCM** usando la clave externa `ROUND_SECRET_ENCRYPTION_KEY` (`ROUND_SECRET_KEY`) y jamás se expone en respuestas, logs ni HTML antes del cierre.
  - **Apuestas y tickets verificables (`70 por 1`):** El jugador elige un número del 1 al 100 por rangos (`1–20`, `21–40`, `41–60`, `61–80`, `81–100`) o con **«Ir al número»**, revisa en la hoja inferior la ronda, el número, el importe, el saldo resultante y el premio total posible (`70 por 1`), y confirma con el botón exacto **«Apostar X monedas al Y»**.
- **Revelación verificable, ruleta en vivo, premios automáticos e historial de resultados (Fase 4):**
  - **Revelación al cierre (`closesAt`):** Al alcanzar `closesAt`, se cierra la ronda a nuevas apuestas, se recupera y descifra el ganador y el secreto originales, y se recalcula la huella `SHA-256`. Si coincide, se publica el ganador oficial y el secreto en PostgreSQL y se abre la siguiente ronda.
  - **Acreditación de premios exactamente una vez:** Para cada ticket ganador se acredita `possiblePayout` (`70 por 1`) al saldo `Disponible` (sin tocar `Reservado para retiro`), se crea un movimiento de tipo `PREMIO` vinculado 1 a 1 con el ticket (`movements_prize_ticket_id_key`), y se marca el ticket como `GANADOR` dentro de la misma transacción.
  - **Ruleta en vivo en celular (`360 px`):** Ruleta animada sincronizada que se detiene en el ganador oficial.
  - **Verificación en el navegador e historial público:** Recálculo local de `SHA-256` mediante Web Crypto API.
- **Operación, Conciliación y Prueba de Carga para 200 Jugadores Concurrentes (Fase 5):**
  - **Panel de Operación y Conciliación para Edy (`/admin` -> Conciliación):**
    - **Monitor de Cierre Automático:** Muestra la fecha y hora exacta del último cierre automático exitoso, el conteo de rondas vencidas aún pendientes y las rondas en incidencia técnica.
    - **Separación contable estricta:** Distingue el **Resultado del Juego** (`Total apostado - Premios acreditados = Margen neto de la mesa`) de los **Movimientos de Custodia de Caja** (`Recargas acreditadas`, `Retiros pagados`, `Retiros cancelados` y `Correcciones manuales`). Una recarga aumenta el saldo en custodia del jugador; no es ganancia operativa de la empresa.
    - **Resumen por ronda y fecha:** Permite auditar por fecha y por código de ronda el importe apostado, tickets totales, premios esperados, premios acreditados, pendientes y la **diferencia**.
    - **Detalle de ronda con auditoría de tickets:** Modal móvil y responsivo que lista los tickets que explican cualquier diferencia (tickets ganadores pendientes de acreditación, tickets sin resolver o fallos de liquidación) con su importe y estado.
    - **Control de accesos verificado:** La pestaña y endpoints de conciliación son exclusivos del rol `ADMINISTRADOR`. Un `MODERADOR` o `JUGADOR` recibe `403 Forbidden`.
  - **Simulación y Prueba de Carga para 200 Jugadores Concurrentes:**
    - Escenario automatizado reproducible (`npm run test:load200`) que genera 200 cuentas aisladas (`player_load_001` .. `player_load_200`) con sesiones HTTP y saldos conocidos.
    - Simula un **pico de cierre de 130 jugadores concurrentes**, apuestas tardías post-cierre (`409 Conflict`), saldo insuficiente (`400 Bad Request`), reintentos idempotentes y reconexiones concurrentes durante la revelación.
    - **Ronda de alta concentración:** 90 jugadores apuestan simultáneamente al número ganador (`#50`), acumulando 63.000 monedas de premio esperadas y acreditadas con éxito en una sola liquidación.
  - **Optimización de Concurrencia y Bloqueos en PostgreSQL (`FOR UPDATE` vs `FOR SHARE`):**
    - Contención diagnosticada: usar `SELECT ... FOR UPDATE` sobre la fila de la ronda obligaba a todas las apuestas a serializarse en un embudo sobre una sola fila, agotando el pool de conexiones de Prisma y disparando la latencia a **~31,7 s** (p50: 16,7 s, p95: 30,3 s).
    - Solución arquitectónica: cambiar a `SELECT ... FOR SHARE` sobre la fila de la ronda permite que múltiples apuestas lean y compartan el bloqueo de estado de la ronda (`status = ABIERTA`, `closesAt <= now`), mientras cada transacción bloquea en exclusiva (`SELECT ... FOR UPDATE`) únicamente la fila de su propio usuario (`users`). Esto redujo el tiempo total a **~1,8 s** (p50: 1,8 s, p95: 1,8 s) — **una aceleración de 17.3x** sin deadlocks ni inconsistencias.
  - **Conciliación Matemática Completa:**
    - Verificación contable automatizada de las 200 cuentas: débitos exactos, créditos exactos, suma de saldos disponibles y reservados, y comprobación de que no existen tickets huérfanos ni discrepancias en caja ni mesa.

---

## 2. Migraciones versionadas de Prisma

Ubicadas en `apps/api/prisma/migrations/`:
1. `20261127000000_init_phase1`: Usuarios (`users`) y sesiones (`sessions`).
2. `20261127010000_phase2_cashier_ledger`: Saldo reservado, límite diario de moderadores, solicitudes de retiro (`withdrawal_requests`) y libro de movimientos (`movements`).
3. `20261128000000_phase3_shared_table_rounds_tickets`: Tipo de movimiento `APUESTA`, estados de ronda (`RoundStatus`), tabla de rondas (`rounds` con índice único parcial `WHERE status = 'ABIERTA'`) y tabla de tickets (`tickets`).
4. `20261128010000_phase4_reveal_roulette_payouts`: Tipo de movimiento `PREMIO`, estado `LIQUIDADA`, estado de tickets (`PENDIENTE`, `GANADOR`, `SIN_PREMIO`), columnas de revelación/liquidación e índice único `movements_prize_ticket_id_key` (`1` único premio por ticket ganador).

---

## 3. Tarea automática de cierre y liquidación: Modo Demo vs. Vercel Cron

### A. Ejecución en Modo Demo (`npm run demo` sobre `bolita_test`)
- Mientras la API está en ejecución en desarrollo o demo, `TableService` ejecuta automáticamente cada **5 segundos** un ciclo idempotente (`runAutomatedClosingAndSettlementCycle()`) que cierra, revela y liquida cualquier ronda cuya hora `closesAt` haya vencido y abre la siguiente ronda, **incluso si no hay ningún navegador conectado**.
- Adicionalmente, se puede invocar manualmente el endpoint de liquidación en local o demo:
  ```bash
  curl -X GET http://localhost:4000/api/table/cron/settle
  ```

### B. Configuración para despliegue en Vercel (`vercel.json` + `CRON_SECRET`)
- En la raíz del repositorio se incluye el archivo [`vercel.json`](file:///d:/Bolita%20Online/vercel.json) con la tarea programada de Vercel Cron:
  ```json
  {
    "$schema": "https://openapi.vercel.sh/vercel.json",
    "crons": [
      {
        "path": "/api/table/cron/settle",
        "schedule": "* * * * *"
      }
    ]
  }
  ```
- **Seguridad e idempotencia en Vercel:**
  1. En las variables de entorno del proyecto en Vercel se configura `CRON_SECRET` (un secreto aleatorio de al menos 16 caracteres, documentado en [`.env.example`](file:///d:/Bolita%20Online/.env.example)).
  2. Cuando Vercel Cron invoca `GET /api/table/cron/settle`, envía automáticamente la cabecera `Authorization: Bearer <CRON_SECRET>`. En `NODE_ENV=production`, el controlador `TableController` verifica esta cabecera antes de ejecutar el ciclo.
  3. El ciclo utiliza `pg_advisory_xact_lock`, bloqueos `FOR UPDATE` por ronda/ticket/jugador y la restricción única `movements_prize_ticket_id_key`, por lo que invocaciones repetidas o solapadas del Cron nunca duplican premios ni abren dos rondas activas.

---

## 4. Comandos de operación y pruebas

```bash
# 1. Crear o actualizar un administrador de demostración exclusivamente en bolita_test
npm run demo:create-admin -- --name "Admin Demo Edy" --email "admin.demo@bolita.test" --password "ClaveDemoAdmin2026!"

# 2. Arrancar API y Web en modo demo conectadas exclusivamente a bolita_test
npm run demo

# 3. Ejecutar toda la suite automatizada (Fases 1, 2, 3, 4 y 5 en bolita_test) y compilar
npm test
npm run build

# 4. Ejecutar la prueba de carga reproducible de 200 jugadores concurrentes (Fase 5)
npm run test:load200

# 5. Opcional: conservar la ronda de carga en bolita_test para inspección en el panel
npm run test:load200 -- --keep-round
```

---

## 5. Recorrido reproducible para que Edy pruebe cierre, ruleta, premio y verificación desde dos celulares (`bolita_test`)

1. **Arrancar el modo Demo:**
   - Ejecuta `npm run demo` y abre la aplicación desde dos celulares (o dos ventanas móviles a `360 × 800`) en `http://localhost:5173`.
   - Comprueba arriba la barra **«Modo demo · Sin dinero real»**.
2. **Preparar dos jugadores con saldo en Caja (`/admin`):**
   - Inicia sesión o registra al **Jugador 1** en el Celular 1 y al **Jugador 2** en el Celular 2.
   - En `/admin` (`admin.demo@bolita.test` / `ClaveDemoAdmin2026!`), acredita `500` monedas al Jugador 1 y reserva un retiro de `200` (quedará con **`300` disponibles y `200` reservadas**). Acredita `100` monedas al Jugador 2.
3. **Apostar en la misma ronda desde ambos celulares:**
   - En ambos celulares entra a **«Mesa»** y verifica que muestran el mismo código de ronda (`RD-XXXXXX`) y la misma huella `SHA-256`.
   - En el **Celular 1**, apuesta **`10` monedas** al número **`#50`** (su disponible pasa de `300` a **`290` monedas**, conservando `200` reservadas).
   - En el **Celular 2**, apuesta **`5` monedas** al número **`#50`** (o a otro número para comparar ticket ganador vs. sin premio).
4. **Observar el cierre, la ruleta en vivo y la acreditación automática del premio:**
   - Al llegar la hora de cierre de la ronda, el ciclo automático (o la llamada a `/api/table/cron/settle`) cierra las apuestas, verifica la huella `SHA-256`, publica el ganador y abre la siguiente ronda.
   - En ambos celulares aparece la **Ruleta en vivo** de la ronda recién cerrada deteniéndose en el ganador oficial (con el número en el centro y en el sector bajo el puntero superior), distinguida de la nueva ronda abierta arriba.
   - Si el ganador es `#50`, el Jugador 1 ve de inmediato el aviso **«¡Acertaste al #50! Ganaste 700 monedas»** y su saldo disponible sube automáticamente de `290` a **`990` monedas** (mientras sus `200` reservadas siguen intactas).
5. **Verificar la huella SHA-256 en el navegador y revisar Historial y Panel Admin:**
   - Toca **«Mis tickets»**: el ticket ganador muestra **«Ganador · Premio acreditado»**, **`+700 monedas`** y la referencia del movimiento (`PRM-...`).
   - Toca **«Verificar ronda»** en el ticket o en la pestaña **«Resultados»**: se abre la hoja inferior donde el navegador recalcula `SHA-256` a partir del código de ronda, el número ganador y el secreto revelado de 32 bytes, confirmando que coincide con la huella publicada al abrir.
   - En `/admin` -> **Ronda**, selecciona la ronda liquidada para ver en modo solo lectura el ganador oficial, el conteo de tickets ganadores, el total esperado, el total acreditado y el estado de incidencias (`0` pendientes).

---

## 6. Panel de Operación y Conciliación para Edy (`/admin` -> «Conciliación»)

El panel administrativo incluye una vista dedicada a la conciliación operativa y contable:

1. **Monitor de Cierre Automático:**
   - **Último cierre automático:** Registra la estampa de tiempo del último ciclo de liquidación exitoso.
   - **Rondas vencidas pendientes:** Indica cuántas rondas cerradas están a la espera de liquidación (`0` en operación nominal).
   - **Rondas en incidencia:** Alerta inmediata de rondas con fallo de verificación `SHA-256` o descifrado.
2. **Separación Contable Estricta:**
   - **Resultado del Juego:** Refleja estrictamente el margen de la mesa: `Total apostado` menos `Premios acreditados`. Muestra el beneficio neto del juego.
   - **Custodia de Caja (Pasivo con Jugadores):** Muestra por separado `Recargas acreditadas`, `Retiros pagados`, `Retiros cancelados` y `Correcciones manuales`. Una recarga no es ganancia para la plataforma: es saldo de los jugadores en custodia.
3. **Resumen por Ronda y por Fecha:**
   - Tabla responsiva (óptima a 360 px) que desglosa por ronda: Código, Horas de apertura y cierre, Total apostado, Número de tickets, Premios esperados, Premios acreditados y **Diferencia**.
   - Si una ronda tiene `Diferencia = 0`, muestra una insignia verde de **«Cuadrada»**.
   - Si presenta cualquier desfase (`Diferencia != 0`), muestra una alerta roja destacada.
4. **Detalle de Auditoría de Ronda:**
   - Al tocar cualquier fila de ronda, se abre un modal con el desglose contable y la lista exacta de tickets que explican la diferencia (tickets ganadores aún no acreditados o tickets pendientes de resolución).

---

## 7. Prueba de Carga de 200 Jugadores Concurrentes y Análisis de Concurrencia

### Ejecución de la prueba
```bash
npm run test:load200
```
El runner ejecuta 615 peticiones HTTP distribuidas entre:
- Creación y autenticación de 200 cuentas de prueba con cookies independientes.
- Ronda con 130 jugadores en el segundo previo al cierre.
- 90 jugadores apostando exactamente al número ganador (`#50`), generando 63.000 monedas en premios.
- 20 intentos de apuesta posteriores al cierre (rechazados estrictamente con `409 Conflict`).
- 15 intentos de apuesta con saldo insuficiente (rechazados estrictamente con `400 Bad Request`).
- 10 reintentos idempotentes con la misma clave de idempotencia (respondidos con `200 OK` y el ticket original).
- 50 reconexiones concurrentes durante el giro de la ruleta y liquidación.

### Análisis de contención de bloqueos en PostgreSQL: `FOR UPDATE` vs. `FOR SHARE`
- **Con `SELECT ... FOR UPDATE` sobre la fila de la ronda:**
  - Cada apuesta intenta bloquear de forma exclusiva la única fila de la ronda abierta.
  - Provoca un embudo de encolamiento masivo, agotamiento del pool de conexiones de Prisma (`P2024 Timed out fetching a new connection from the pool`) y latencias extremas:
    - **Tiempo total (wall clock):** `31.743,6 ms` (~31,7 s)
    - **Latencia p50:** `16.748,5 ms`
    - **Latencia p95:** `30.307,3 ms`
- **Con `SELECT ... FOR SHARE` sobre la fila de la ronda (Optimización Fase 5 y 6):**
  - La transacción adquiere un bloqueo compartido (`FOR SHARE`) sobre la ronda, garantizando que el estado sigue siendo `ABIERTA` y que la hora efectiva es estrictamente anterior a `closesAt` (`now < closesAt`) sin bloquear a otros apostadores concurrentes.
  - El bloqueo exclusivo (`FOR UPDATE`) se adquiere **únicamente sobre la fila del usuario (`users`)**, permitiendo que los 200 jugadores apuesten en paralelo.
    - **Tiempo total (wall clock):** `1.831,9 ms` (~1,8 s) — **Aceleración de 17.3x**
    - **Latencia p50:** `1.795,3 ms`
    - **Latencia p95:** `1.823,5 ms`
    - **Errores 5xx:** `0`
    - **Discrepancia contable:** `0` (63.000 esperados == 63.000 acreditados)

---

## 8. Fase 6: Cierre Técnico, Límite de Exposición, Vercel, PWA y APK Android Firmado

### A. Cierre Técnico Estricto (`now < closesAt`)
- Tras adquirir los bloqueos transaccionales necesarios, la API solo acepta una apuesta si la ronda continúa en estado `ABIERTA` y la hora efectiva del servidor es **estrictamente anterior** a `closesAt`:
  - **Instante anterior (`closesAt - 1s`):** Aceptada (`200 OK`), ticket emitido y saldo debitado.
  - **Instante exacto (`closesAt`):** Rechazada (`409 Conflict`, código `ROUND_CLOSED`), saldo intacto.
  - **Petición que cruza el cierre en espera de candado:** Rechazada (`409 Conflict`), saldo intacto.

### B. Control Atómico de Exposición por Número (Configurable por Edy)
- Edy puede fijar en el panel administrativo (`/admin` pestaña «Ronda») o vía `POST /api/admin/exposure-limit` cuánto premio total acepta comprometer para un número en una ronda.
- **Atomicidad bajo concurrencia:** Antes de aceptar cualquier jugada, se adquiere un bloqueo consultivo transaccional en PostgreSQL (`pg_advisory_xact_lock` sobre `round.id` y `chosenNumber`). Se calcula la suma acumulada de premios posibles comprometidos en ese número. Si la nueva jugada excede el límite fijado:
  - Se rechaza inmediatamente con `409 Conflict` (código `MAX_EXPOSURE_EXCEEDED`).
  - El mensaje explica con detalle el límite, el acumulado actual y lo solicitado.
  - El saldo del jugador permanece intacto.
  - Apuestas hacia otros números avanzan concurrentemente sin sufrir bloqueos.

### C. Control Explícito de Operaciones (Killswitch de Producción)
- Para proteger los fondos reales antes de la apertura pública, el sistema incluye un control maestro (`SystemSetting` `REAL_OPERATIONS_ENABLED`):
  - Por defecto se entrega **DESACTIVADO** para producción real.
  - Los jugadores que intenten apostar o recargar en producción reciben un aviso claro: *«La mesa de apuestas reales se encuentra temporalmente en pausa por el operador hasta la verificación final de mercado y fondos»* (código `REAL_OPERATIONS_PAUSED`).
  - Edy puede activar o pausar la operación en tiempo real con un solo toque desde la pestaña «Conciliación» de `/admin`.
  - El entorno demo (`bolita_test`) permanece 100% operativo con monedas de prueba para ensayos.

### D. Despliegue en Vercel (Monorepo Web + API)
- **Estructura unificada:**
  - `vercel.json` define la compilación raíz (`npm run db:generate && npm run build`), la carpeta pública `apps/web/dist`, y el enrutador `/api/(.*)` hacia el handler serverless NestJS `api/index.ts`.
  - Las rutas internas de la aplicación cliente en React Router (`/`, `/admin`, `/mesa`, etc.) abren correctamente al recargar la página gracias a la regla de reescritura SPA.
  - Tarea programada de Vercel Cron: invocación cada minuto a `/api/table/cron/settle` con cabecera `Authorization: Bearer <CRON_SECRET>`.
  - **Diferenciación de planes Vercel:** El plan Vercel Pro admite tareas cron cada minuto (`* * * * *`). En planes Hobby, Vercel limita las tareas cron a una ejecución diaria (`0 0 * * *`), en cuyo caso el cierre y revelación se ejecutan reactivamente ante cualquier consulta o mediante un disparador externo programado.

### E. PWA y APK Android Firmado con Digital Asset Links
- **PWA instalable:** Manifiesto web en `apps/web/public/manifest.webmanifest` con iconos en alta resolución adaptativos (`192x192` y `512x512` maskable), tema `#FAF9F5`, soporte offline vía Service Worker y comportamiento nativo `standalone`.
- **Digital Asset Links (`.well-known/assetlinks.json`):**
  Publicado en la raíz pública del dominio para habilitar Trusted Web Activity (TWA) y Android App Links automáticos:
  ```json
  [
    {
      "relation": ["delegate_permission/common.handle_all_urls"],
      "target": {
        "namespace": "android_app",
        "package_name": "online.bolita.app",
        "sha256_cert_fingerprints": [
          "63:A5:41:BE:3E:97:28:AE:1C:15:82:7D:ED:42:70:08:75:37:88:FC:D1:07:7F:B9:63:9F:91:33:6D:72:D2:C5"
        ]
      }
    }
  ]
  ```
- **APKs Android compilados y firmados (disponibles en `release/`):**
  1. `release/BolitaOnline-ensayo.apk` (Dominio de ensayo Vercel):
     - **SHA-256:** `4c8f16c39825b068000144fa11f39265e80ae64f587de4eed2055ffd2653f223`
  2. `release/BolitaOnline-v1.0.0.apk` (Dominio definitivo en producción):
     - **SHA-256:** `8897cd91be24108fc2c1dd0bcf2d444fd7d77f33b176439bf0bc58b002048187`
  - Certificado de firma: RSA 2048 bits con SHA-256 (`android/keystore/release-cert.pem`), con validez hasta el año 2054.

---

## 9. Guía de Operación y Recuperación para Edy

### 1. Creación del Administrador Inicial en Producción
```bash
# Crear el administrador inicial exclusivamente con credenciales seguras (nunca compartir por chat)
npm run create-admin -- --name "Edy Administrador" --email "edy@bolita.online" --password "TU_CLAVE_SEGURA_AQUI"
```

### 2. Gestión de Exposición y Riesgo de la Mesa
- Entra a `/admin` -> pestaña **«Ronda»**.
- Revisa el cuadro **«Control de Riesgo de Edy»**.
- Introduce el importe máximo en monedas que aceptas comprometer en un solo número (ej: `70000` monedas) y pulsa **«Actualizar límite»**.
- Si una ronda se sobrecarga de apuestas en un número, la mesa detendrá nuevas jugadas a ese número protegiendo la banca, mientras los demás números continúan recibiendo jugadas.

### 3. Conciliación y Verificación de Resultados
- Entra a `/admin` -> pestaña **«Conciliación»**.
- Comprueba que la **Diferencia contable** esté en **0 monedas (Cuadrada)**.
- El **Resultado del juego antes de gastos** refleja el balance real de la mesa (apuestas menos premios).
- Los movimientos de caja (recargas y retiros) se presentan por separado como pasivos en custodia de los jugadores.

### 4. Pausa de Emergencia (Killswitch)
- Si detectas una incidencia en canales de pago o sospecha de fraude:
  - Toca el botón **«Pausar Operación Real»** en el panel de Conciliación.
  - Todas las apuestas y recargas en producción quedarán inmediatamente congeladas.
  - Los saldos de los jugadores no se alteran.

### 5. Procedimiento de Recuperación y Resguardo de Claves
- **Clave de cifrado de rondas (`ROUND_SECRET_ENCRYPTION_KEY`):** Es vital resguardar este secreto en un gestor de contraseñas seguro. Sin él, una ronda abierta previa a un reinicio no podrá descifrar su ganador original ni verificar su huella `SHA-256`, pasando a estado de `INCIDENCIA`.
- **Certificado y almacén de firma Android (`release-key.pem`):** Debe mantenerse fuera del repositorio Git. Permite generar y firmar futuras actualizaciones del APK para Android.
