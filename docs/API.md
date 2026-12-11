# ppd — API (referencia para los agentes de la PC, el Panel y la App)

Base: `https://api.ppdguate.com/api` · Versión del documento: 1.21 (2026-12-05)
Fuente de verdad del diseño: `docs/ARQUITECTURA.md`. Este archivo describe **cómo llamar** a la API.

---

## 1. Reglas comunes

| Tema | Regla |
|---|---|
| Formato | Siempre JSON. Respuestas exitosas: `{ "data": ..., "meta": ... }` |
| Errores | `{ "error": { "code": "codigo_estable", "message": "Texto en español (usted)", ...extra } }`. El cliente decide por `code`; `message` se puede mostrar tal cual. Validación: `code = validation_failed` y `error.fields = { campo: [mensajes] }`; los mensajes vienen en español (`api/lang/es/validation.php`), p. ej. "El equipo es obligatorio." |
| Autenticación | `Authorization: Bearer <token>` (token de `/auth/login`) |
| Plataforma | `X-App-Platform: web \| android \| ios` **obligatorio en el login**. Una sesión por plataforma: iniciar sesión otra vez en la misma plataforma cierra la anterior |
| Idempotencia | En las rutas marcadas ♻️ enviar `Idempotency-Key: <uuid>` (8–128 caracteres `A-Z a-z 0-9 _ -`). Reintentar con la **misma** clave y el **mismo** cuerpo devuelve la respuesta original (encabezado `Idempotency-Replayed: true`) sin repetir el efecto. Generar una clave nueva por cada acción del usuario, no por cada reintento |
| Fechas | ISO 8601 con zona de Guatemala (`2026-11-28T09:00:00-06:00`). Para enviar se acepta ISO o `YYYY-MM-DD HH:MM` (hora de Guatemala) |
| Paginación | `?page=N`; `meta = { current_page, last_page, total }` |
| Límites | 429 `too_many_requests` (respetar `Retry-After`). Login: 5/min por correo+IP |
| CORS | Solo `https://ppdguate.com`, `https://pc.ppdguate.com`, `https://admin.ppdguate.com` |
| Textos | Español de Guatemala, trato de **usted** |

Códigos HTTP: 200/201 ok · 304 sin cambios · 401 `unauthenticated` (volver al login) · 403 `forbidden` u otro código específico · 404 `not_found` · 409/410/422 negocio/validación · 423 `account_locked` · 428 `idempotency_key_required` · 500 `server_error`.

---

## 2. Público (sin sesión)

| Método | Ruta | Uso |
|---|---|---|
| GET | `/public/health` | Estado: `{status:"ok"}` |
| GET | `/public/orgs/{slug}/branding` | **Marca blanca** para la pantalla de login: `name, slug, type, active, logo_url, crest_url, cover_url, colors{primary,secondary,on_primary}, powered_by`. Caché 5 min + `ETag` (enviar `If-None-Match`) |
| GET | `/public/invitations/{token}` | Datos de la invitación: `status (pending\|expired\|accepted), role, role_label, email_masked, user_exists, player_first_name, organization{marca}` |
| POST ♻️ | `/public/invitations/{token}/accept` | Si `user_exists=false`: `{name, password, password_confirmation, relationship?}`. Si `true`: `{password}` (la de su cuenta). Luego el cliente hace login normal. Errores: `invalid_credentials`, `invitation_unusable` (410), `invitation_not_found` |

Enlaces de invitación: staff → `https://pc.ppdguate.com/{slug}/invitacion?token=...`; padres → `https://ppdguate.com/invitacion?token=...` (la App debe abrir este enlace como universal link / app link).

---

## 3. Sesión (`/auth`)

**Cuentas separadas (desde v1.12):** `account_type` = `staff` (PC y Panel) o `guardian` (App de padres). El mismo correo puede existir en ambos tipos, con contraseña, sesiones y dispositivos independientes. El login con `X-App-Platform: android|ios` solo busca cuentas de padre; con `web`, solo staff. Una cuenta del otro tipo responde igual que una contraseña incorrecta (`invalid_credentials`). `/app/*` es solo para padres y `/pc/*` y `/admin/*` solo para staff (403 `forbidden`). La cuenta de padre no pertenece a ninguna organización: se relaciona con ellas solo a través de sus hijos.

| Método | Ruta | Cuerpo / Notas |
|---|---|---|
| POST | `/auth/login` | `{email, password}` + `X-App-Platform`. Respuesta: `token, token_type, expires_at, user{id,name,email,must_change_password,is_super_admin}, memberships[{organization_id, role, role_label, branding_editable, permissions, organization{marca}}], is_guardian, admin_totp (null\|setup\|verify)`. `branding_editable` es `true` solo para `org_admin` cuando el super admin permitió que la organización edite su marca. Errores: `invalid_credentials` (mismo mensaje exista o no el correo), `account_locked` (423, `retry_after_minutes`), `no_active_organization` (403), `platform_invalid` |
| GET | `/auth/me` | Igual que el login sin token |
| POST | `/auth/logout` | Cierra la sesión actual |
| POST ♻️ | `/auth/password` | `{current_password, password, password_confirmation}` (mín. 10, letras y números). Cierra las demás sesiones |
| POST | `/auth/password/forgot` | `{email, slug?}` Siempre responde 200 con el mismo mensaje (no revela si el correo existe). Envía un enlace por correo que vence en 60 min: staff → `https://pc.ppdguate.com/{slug}/restablecer?token=`, padres → `https://ppdguate.com/restablecer?token=` |
| GET | `/auth/password/reset/{token}` | `{email_masked}` o 410 `reset_invalid` |
| POST ♻️ | `/auth/password/reset` | `{token, password, password_confirmation}` Cierra todas las sesiones y desbloquea la cuenta. 410 `reset_invalid` |
| POST | `/auth/totp/setup` | Solo super admin sin TOTP: `{secret, otpauth_uri}` (mostrar como QR **una vez**) |
| POST | `/auth/totp/confirm` | `{code}` activa el TOTP |
| POST | `/auth/totp/verify` | `{code}` habilita el Panel en esta sesión (30 min sin uso) |

**Contraseña temporal**: si `must_change_password=true`, la API solo permite `/auth/me`, `/auth/logout` y `/auth/password`; todo lo demás responde 403 `password_change_required`. El cliente debe llevar al usuario a cambiarla.

El login y `/auth/me` traen además `user.account_type`, `user.phone`, `user.email_verified`, `user.password_set` (false = cuenta creada con Google/Apple; puede crear contraseña con «olvidé mi contraseña»), `user.linked` (`["google","apple"]`), `is_guardian` (= cuenta de padre) y `must_verify_email` (padre sin correo verificado).

**Correo sin verificar (padres):** hasta verificar, la API solo permite `/auth/me`, `/auth/logout`, `/app/auth/verify-email` y `/app/auth/verify-email/resend`; todo lo demás responde 403 `email_unverified`.

### Registro y contraseña de padres (`/app/auth`)
| Método | Ruta | Cuerpo / Notas |
|---|---|---|
| POST ♻️ | `/app/auth/register` | Sin sesión. `X-App-Platform: android\|ios` (si no, 422 `platform_invalid`). `{name, email, phone?, password, password_confirmation}` (contraseña: mín. 10, letras y números). Correo ya registrado como padre → 422 `email_taken`. Responde **201 igual que el login**, con `must_verify_email: true`, y envía un código de 6 dígitos al correo. Límite: 5/hora y 20/día por IP |
| POST | `/app/auth/social` | **Continuar con Google o Apple** (crear cuenta o iniciar sesión). Sin sesión. `X-App-Platform: android\|ios`. `{provider: google\|apple, id_token, nonce?, name?}`. La API valida el ID token con las llaves públicas del proveedor (firma, emisor, destinatario = nuestros client IDs, vencimiento; `nonce` si se envía: igual o su SHA-256). Busca la cuenta de padre por el usuario del proveedor; si no, por el **correo verificado** (la vincula y la marca verificada); si no, **crea la cuenta** ya verificada (sin contraseña: `password_set:false`) y envía un **correo de bienvenida**. Responde como el login + `created` (201 si se creó, 200 si no). Errores: `social_token_invalid` 422, `social_email_required` 422 (sin correo verificado y sin cuenta previa), `social_conflict` 409 (ese correo ya está vinculado a otra cuenta del mismo proveedor), `social_unavailable` 503 (falta configurar los client IDs). Apple da el nombre solo la primera vez: envíelo en `name`. Límite 15/min y 60/hora por IP |
| POST | `/app/auth/verify-email` | Con sesión. `{code}` (6 dígitos, vence en 15 min, máx. 5 intentos). Mal o vencido → 422 `code_invalid`. Responde `{ok, email_verified:true}` |
| POST | `/app/auth/verify-email/resend` | Con sesión. Anula el código anterior y manda otro. Límite 1/min y 10/día → 429 |
| POST | `/app/auth/password/forgot` | Sin sesión. `{email}`. Siempre 200 con el mismo mensaje; si existe la cuenta de padre, envía un **código** de 6 dígitos (15 min) |
| POST ♻️ | `/app/auth/password/reset` | Sin sesión. `{email, code, password, password_confirmation}`. Cambia la contraseña, verifica el correo, desbloquea y **cierra todas las sesiones**. Mal → 422 `code_invalid` |

`/auth/password/forgot` (con enlace) queda **solo para staff**. Teléfono: se guarda pero todavía no se verifica por SMS.

Ruteo sugerido tras el login: `memberships` no vacío → PC (si hay varias organizaciones, que el usuario elija) · `is_guardian` → App · `is_super_admin` → Panel (pedir TOTP según `admin_totp`).

---

## 4. Común a usuarios con sesión

| Método | Ruta | Notas |
|---|---|---|
| GET | `/catalog/sports` | Catálogo general (todos los deportes que ofrece ppd). Para la PC use `GET /pc/orgs/{slug}/sports` (solo los activados por la organización). Deportes activos con `positions[{id,code,name}]` y `stat_types[{id,code,name,scores}]`. **La PC y la App no tienen lógica fija por deporte**: todo sale de aquí |
| POST | `/me/devices` | `{token, platform}` token FCM (llamar al iniciar sesión y cuando cambie) |
| DELETE | `/me/devices` | `{token}` (al cerrar sesión) |
| GET | `/me/notifications` | Bandeja: `data[{id,kind,title,body,data,organization_id,player_id,read,acked_at,created_at}]`, `meta.unread` |
| POST | `/me/notifications/read` | `{ids?: [..]}` sin ids = todas |
| POST | `/me/notifications/{id}/ack` | «Enterado» de un aviso urgente (lesión): lo marca leído y confirmado (`acked_at` en la bandeja). Repetirlo responde igual. Aviso de otro usuario → 404 |
| DELETE | `/me/notifications/{id}` | El padre borra un aviso de su bandeja (deja de salir en la lista y en `meta.unread`). Una lesión sin «Enterado» → 409 `injury_not_acked`. Aviso de otro usuario → 404. **v1.22** |

Tipos de aviso (`kind`): `callup`, `trainings`, `event_changed`, `event_cancelled`, `attendance`, `match_result` (incluye los minutos del hijo: «Ana jugó 25 minutos.» o «Luis jugó todo el partido (90').»), `substitution` (padres de quien entra/sale, ver `substitutions`), `live_card` (padres del jugador, ver `live-card`), `live_score` (padres de los convocados: «¡Gol de Ana!» si anotó su hijo, «¡Gol de {equipo}!» si anotó otro, «Gol de {rival}.»; cuerpo «Los Pinos 1 – 0 Tigres»; `data`: `event_id, team_name, opponent_name, score_us, score_them, side, sport_code, organization_name` y, si anotó su hijo, `player_id, child_name`), `report` (padres: nuevo reporte; `data`: `report_id, player_id, child_name, organization_name, type`), `injury` (padres, **urgente**: canal Android `emergencias`, prioridad alta; ver abajo), `lineup` (padres: titular o banca, ver `lineup-notify`), `not_called` y `callup_correction` (padres, ver `callups`; `data`: `event_id, player_id, child_name, called ("true"/"false"), team_name, opponent_name, starts_at, location`), `link_invitation` (padres: nueva invitación de vínculo si ya tienen cuenta verificada con ese correo; `data`: `invitation_id, organization_id, organization_name, child_name`) y `match_published` (staff que lo activó). El push trae en `data` (todo texto): `kind` y según el caso `event_id`, `player_id`, `team_id`, `status`, `series_id`, `count`. Canal Android: `general` (y `emergencias` para `injury`). `kind = test`: push de prueba enviado por soporte (no va a la bandeja). **Desde v1.16** todo aviso trae además, cuando aplica: `organization_id`, `organization_name`, `player_id`, `child_name`, `team_id`, `team_name`, `sport_code` y `event_id`, para mostrar «Colegio A · Ana · Soccer». Los dispositivos son de la cuenta del padre: le llegan los avisos de todos sus hijos y colegios. Cada push trae además `notification_id` (el id del aviso en la bandeja de ese usuario).
**Lesión (v1.28):** `injured` en la asistencia significa que el jugador **no asiste por estar lesionado** (lo justificó el padre). Ya **no** genera el aviso urgente `injury`: va como aviso normal `attendance` («Ana: Lesión.»; rectificación «Rectificación: Ana no asiste por lesión.»), solo en partidos publicados, igual que los demás estados. El tipo `injury` y `POST /me/notifications/{id}/ack` siguen existiendo para avisos antiguos; el dueño definirá después dónde va el aviso urgente de lesión.
**Convocatoria con dos hijos** al mismo partido: un solo aviso («Ana y Beto fueron convocados…») con `player_ids` (lista separada por comas) y sin `player_id`.

---

## 5. PC — Plataforma Coach: `/pc/orgs/{slug}/...`

Requiere membresía activa en la organización (`org_admin`, `director` o `coach`). Si no es miembro: 404. Organización suspendida: 403 `organization_suspended`.
Permisos (v1.4, ver `docs/ARQUITECTURA.md` §2): **admin** todo · **director técnico** solo su alcance (deportes y/o equipos asignados por el admin) · **coach** solo sus equipos asignados. Lo que no puede hacer → 403 `forbidden`.

**Permisos para la interfaz** (`memberships[].permissions` en el login, o `GET access`):
```json
{
  "invite_roles": ["coach","guardian"],          // roles que puede invitar
  "manage_members": true,                        // ver/administrar miembros (director: solo sus coaches)
  "manage_directors": false,                     // solo admin: alcance de directores
  "manage_seasons": false, "manage_plans": false, "manage_branding": false,
  "manage_sports": false,                        // solo admin: activar/desactivar deportes de la organización
  "staff_alerts": false,                         // solo admin: puede activar avisos opcionales (GET/PUT notification-prefs)
  "manage_positions": [1],                       // ids de deportes donde puede editar posiciones (admin: activados; director: su alcance; coach: deportes de sus equipos)
  "create_teams": [1, 5],                        // "all" (admin: todos los ACTIVADOS) | ids de deportes donde puede crear equipos | []
  "delete_players": false,
  "create_players_without_team": false,           // solo admin: registrar jugador sin equipo
  "create_open_trainings": true,                  // v1.41: admin, director o coach: entrenos «Todos los jugadores» / «Sin equipo»
  "director_scope": {"sport_ids": [1, 5], "team_ids": [12]}   // null si no es director
}
```
| Método | Ruta | Notas |
|---|---|---|
| GET | `access` | `{roles, permissions, team_ids}` del usuario en esta organización |

### Deportes de la organización
El catálogo (deportes, posiciones, estadísticas) es del super admin. El admin del colegio solo **activa** los que usa.
**Posiciones por organización:** al activar un deporte, la organización recibe una copia de las posiciones del catálogo y desde ahí las edita (todos sus coaches de ese deporte comparten la lista). `positions` en `GET sports`, `GET teams/{id}` y `GET events/{id}` son las de la organización (`{id, code, name, sort}`). Plantilla y ficha solo aceptan posiciones de la organización y del deporte del equipo.
Códigos y nombres de deporte en inglés (`soccer`/Soccer, `futsal`/Futsal, `basketball`/Basketball, `volleyball`/Volleyball, `american_football`/American Football, `baseball`/Baseball); posiciones y estadísticas en español.

| Método | Ruta | Quién | Notas |
|---|---|---|---|
| GET | `sports` | todos | Deportes activados que el miembro ve, con `positions` y `stat_types`: admin todos; director los de su alcance (sus deportes y los de sus equipos sueltos); coach los de sus equipos |
| PUT | `sports` | admin (`manage_sports`) | `{sport_ids:[...]}` reemplaza la lista (repetirlo no cambia nada). Desactivar un deporte con equipos → 422 `sport_in_use` con `error.sport_ids`. Al desactivar se quita ese deporte del alcance de los directores. Al activar se copian las posiciones del catálogo (solo la primera vez; reactivar conserva la lista editada). Responde la lista nueva |
| POST ♻️ | `sports/{sportId}/positions` | `manage_positions` | `{name, code?, sort?}`. Sin `code` se genera (p. ej. "LIB", "LIB2"). Nombre repetido o código tomado → 422 |
| PATCH | `positions/{id}` | `manage_positions` | `{name?, sort?}` |
| GET / PUT | `notification-prefs` | admin (`staff_alerts`) | `{match_published: bool}`. Si está activo, el admin recibe un aviso `match_published` («Partido publicado: {equipo} vs {rival}» · «{colegio}: {fecha}. Convocados: N.») cada vez que se publica un partido de su organización (no si lo publicó él). Desactivado por defecto. Se recibe en la bandeja (`/me/notifications`) y por push en los dispositivos que tenga registrados |
| DELETE | `positions/{id}` | `manage_positions` | 422 `position_in_use` (con `error.players`) si algún jugador la tiene en una plantilla activa. Las fichas pasadas no bloquean y conservan el nombre (`lineup[].position_name`) |

### Temporadas y equipos
| Método | Ruta | Quién | Cuerpo |
|---|---|---|---|
| GET | `seasons` | todos | Cada temporada trae además el **ciclo** y el **avance**: `cycle` (`guatemalan` = empieza y termina en el mismo año · `american` = empieza en un año y termina en el siguiente), `cycle_label` («Ciclo guatemalteco» / «Ciclo americano»), `cycle_message` («Empieza y termina en 2026: es ciclo guatemalteco.»), `progress{status(upcoming\|in_progress\|finished), percent(0–100 entero; al menos 1 desde el primer día), percent_exact(1 decimal), days_total, days_elapsed(contando hoy), days_left}` con la fecha de Guatemala. Sin fechas: todo `null`. Ej.: 1 ene–31 dic → el 2 de enero 1 %, el 30 de junio 50 % (49.6) **`?mine=1` (v1.29):** solo la actual y las temporadas donde el miembro tiene o tuvo equipos (sin futuras), la actual primero y luego por `starts_on` descendente. |
| GET | `seasons/cycle?starts_on=&ends_on=` | todos | **Vista previa** para el formulario: al elegir las fechas, muestre `cycle_message` antes de guardar (misma regla). Fin antes del inicio → 422 |
| POST ♻️ | `seasons` | admin | `{name, starts_on?, ends_on?, is_current?}` |
| PATCH | `seasons/{id}` | admin | |
| GET | `teams?sport_id=&season_id=` | todos (según alcance) | cada equipo trae `can_manage` y `season`. El coach/director ve **también los equipos de temporadas pasadas** donde fue staff (solo lectura de sus eventos, ficha, asistencia y jugadores). `season_id` filtra por temporada. **v1.29** |
| POST ♻️ | `teams` | admin; director solo en deportes de `create_teams` | `{name, sport_id, season_id?, category?, gender?(male\|female\|mixed), color?}`. Deporte no activado → 422 `sport_not_enabled` |
| GET | `teams/{id}` | quien lo ve | incluye `sport` completo, `staff` (el coach solo se ve a sí mismo) y `can_manage` |
| PATCH / DELETE | `teams/{id}` | admin; director con el equipo en su alcance | No se cambia el deporte si ya hay jugadores (`sport_locked`); el deporte nuevo debe estar activado (`sport_not_enabled`) |
| POST | `teams/{id}/staff` | admin (cualquier miembro); director (solo coaches que él administra) | `{user_id, role?(head_coach\|assistant)}` |
| DELETE | `teams/{id}/staff/{userId}` | admin; director de ese equipo | |
| GET | `teams/{id}/roster` | quien lo ve | jugadores con `jersey_number, position, active` |
| POST | `teams/{id}/roster` | quien trabaja el equipo | `{player_id, jersey_number?, sport_position_id?}` |
| PATCH / DELETE | `teams/{id}/roster/{playerId}` | quien trabaja el equipo | `{jersey_number?, sport_position_id?, active?}` |

**Temporada actual automática (v1.31):** la actual es la que incluye hoy (hora de Guatemala); si hay varias, la que empezó más tarde; si ninguna, se queda la que estaba. Se evalúa a diario a las 00:05 (cron `ppd:seasons-auto`) y al crear o editar fechas. Si el admin la elige a mano (`is_current: true` al crear o en `PATCH seasons/{id}`), se respeta hasta que empiece otra temporada después de ese día. Una sola actual; sin avisos. Cada temporada trae `current_is_manual`.

### Jugadores (menores: datos mínimos)
| Método | Ruta | Quién | Notas |
|---|---|---|---|
| GET | `players?team_id=&search=&no_team=` | todos (coach: de sus equipos) | paginado 50. **`no_team=1` (v1.41):** jugadores sin ningún equipo activo; los ve todo el staff (coach incluido) para convocarlos a entrenos abiertos. |
| POST ♻️ | `players` | admin; coach/director con `team_id` de su equipo | `{first_name, last_name, birthdate?, gender?(male\|female), document_number?, notes?, team_id?, jersey_number?, sport_position_id?}` |
| GET | `players/{id}` | quien lo ve | incluye `teams`, `guardians` (correo solo para admin), `document_number`, `notes` |
| GET / PUT ♻️ | `players/{id}/evaluation?sport_id=` | ver: quien ve al jugador; editar: admin, o coach/director de un equipo del jugador en ese deporte | **Evaluación del coach** (radar 0–100). GET → `{sport_id, attributes[{code,name,value}]\|null, updated_at, catalog[{code,name}], can_edit}`. PUT `{sport_id, attributes:{attitude, speed, technique, physical, tactics}}` (los 5, enteros 0–100); reemplaza la anterior. Jugador sin equipo de ese deporte → 422. Atributos: Actitud, Velocidad, Técnica, Físico, Táctica |
| GET / POST ♻️ / DELETE | `players/{id}/reports` · `teams/{id}/reports` · `reports/{id}` | quien ve al jugador / quien trabaja con el equipo | **Reportes PDF.** POST multipart: `file` (PDF real, máx. 10 MB), `type(weekly\|season)`, `title`, `period_start`, `period_end`, `team_id?`. Por equipo: el mismo PDF para cada jugador activo (`{count, batch_id}`). Al publicarse, aviso `report` a los padres. GET lista `[{id,type,title,period{start,end},team{id,name,sport},size,created_at,url}]` (url firmada 15 min). DELETE borra uno (el archivo se borra cuando ya nadie lo usa) |
| PATCH | `players/{id}` | quien lo ve | |
| DELETE | `players/{id}` | admin | |
| POST | `players/{id}/photo` | quien lo ve | multipart `photo` (jpg/png/webp, máx. 3 MB) |

`photo_url` es una URL **firmada que vence en 15 minutos**: no guardarla; pedirla de nuevo con el jugador.

### Calendario, convocatorias, asistencia y ficha
Cada evento trae `is_draft`, `published_at`, `time_pending` y `series_id` (borrador = `published_at: null`). `display_title` de partidos: "{equipo} vs {rival}" (sin rival: "{equipo} · Partido"); si el evento tiene `title`, se usa ese. Mientras es borrador, cambiar fecha/lugar, convocar o cancelar no avisa a nadie.

| Método | Ruta | Cuerpo / Notas |
|---|---|---|
| GET | `events?undated_drafts=1&team_id=&type=&sport_id=` | Borradores **sin fecha** que el miembro ve (más recientes primero, máx. 200). Ignora `from/to` |
| GET | `events?from=&to=&team_id=&type=&sport_id=` | Hasta 120 días entre `from` y `to` (ambos incluidos; p. ej. 2026-01-01 a 2026-05-01). Más → 422 `range_too_large`. Sin rango: el mes actual + 6 semanas |
| GET | `events?season_id=&team_id=&type=&sport_id=&page=` | **Por temporada (v1.29):** todos los eventos con fecha de los equipos de esa temporada que el miembro ve, **sin límite de días**, más recientes primero, 500 por página → `meta{page, last_page, total}`. |
| GET | `events?pending_sheet=1` | Partidos ya jugados (últimos 120 días), publicados (no borradores), no cancelados y **sin resultado publicado** (ignora `from/to`) Sin `season_id`, solo equipos de la temporada actual (o sin temporada): en Inicio no salen fichas de años anteriores. Con `&season_id=`: todas las de esa temporada ya jugadas. **v1.29** |
| GET | `reports/attendance?from=&to=&type=&sport_id=` | **Reporte de asistencia por coach (v1.30).** Admin (todos los equipos) o director (solo su alcance); coach → 403. Permiso `permissions.view_reports`. Cuenta actividades **publicadas, no canceladas y ya empezadas** (`starts_at` ≤ ahora) en `from`–`to` (máx. 400 días), `type` = `match\|training` (sin `type`: ambos). Por actividad: `called` (convocados), `marked` (convocados con marca), `status` `done` (todos marcados o sin convocados) / `partial` / `missing`. **Entrenos (v1.42):** ya no llevan asistencia; cuentan como `done` cuando el coach guardó la ficha (≥1 evaluación), si no `missing` (sin `partial`); `marked` = cuántos evaluó. Coach = staff `head_coach` del equipo (si no hay, los asistentes). Responde `{period{from,to}, totals{events,done,partial,missing,percent}, coaches[{user_id,name,teams[{id,name}],events,done,partial,missing,percent}], events[{id,type,starts_at,display_title,team{id,name},coach_ids,called,marked,status}]}`; `percent` = round(done/events×100), 100 si no hay eventos; `coaches` de menor a mayor %; `events` trae todas (filtre las no `done`). |
| POST ♻️ | `events` | `{team_id, type(match\|training\|other), starts_at, ends_at?, title?, location?, opponent_name?, home_away?(home\|away\|neutral), notes?, publish?(default true), callups?:[{player_id, status?}]}`. `publish:false` = **borrador**: no aparece en la App ni en `pending_sheet` y no avisa a nadie. `callups` crea y convoca en una sola llamada (jugadores activos del equipo; si no, 422 y no se crea nada); si se publica, avisa a los padres de los convocados. `starts_at` puede ser `null` solo en borradores; `time_pending:true` = borrador con fecha (`starts_at:"YYYY-MM-DD"`) y hora por definir (al poner la hora envíe `time_pending:false`). **Para publicar** (aquí con `publish:true` o en `publish`): fecha y hora siempre (sin `time_pending`); en partidos además rival → si falta, 422 `publish_incomplete` con `error.fields.starts_at`/`opponent_name`; en **partidos y entrenos** al menos un convocado → 422 `callups_required`. **Entrenos informativos (v1.42):** al crear un entreno publicado se envía SIEMPRE (sin depender de `notify`) un único aviso por padre de los convocados, `kind:"trainings"`, «Se programó un entreno de {equipo}: {fecha}, {hora}. Revise el calendario.», sin convocatoria. Un partido sí envía convocatoria (`callup`). Los borradores se guardan sin fecha, rival ni convocados. **Envíe siempre `publish`**: si se omite se publica exigiendo solo la fecha (compatibilidad). **Temporada terminada (v1.29):** en equipos de una temporada con `ends_on` < hoy (y que no sea la actual) → 422 `season_closed` (también en `events/series`). Las correcciones de eventos de esas temporadas (asistencia, convocatoria, ficha, resultado) sí se permiten, pero **sin avisos** a padres ni staff. **Entrenos abiertos (v1.41):** `audience: "team"(default)|"all"|"no_team"`, también en `events/series`. Con `all`/`no_team`: solo `type:"training"` y sin `team_id` (si no, 422 `validation_failed`). `callups`: con `all`, el admin a cualquier jugador; director/coach a los activos de sus equipos más los sin equipo; con `no_team`, solo jugadores sin equipo activo (si no, 422). El evento vuelve con `team_id:null`, `team_name:null`, `audience` y `audience_name` («Todos los jugadores» / «Sin equipo»); en `GET events/{id}`, `sport:null`. Avisos (v1.42, informativos): «Entrenos: Todos los jugadores» / «Entrenos: Sin equipo» con «Se programó un entreno (Todos los jugadores): {fecha}, {hora}» o «Se programaron N entrenos (Sin equipo): …»; nunca convocatoria. Visibilidad en `GET events`: el admin todos; director/coach los que creó o donde hay jugadores de sus equipos convocados; no aparecen con `team_id`, `sport_id` ni `pending_sheet`; con `season_id`, los que caen entre `starts_on` y `ends_on` de la temporada. Convocatoria (`PUT callups`): los que puede convocar más los ya convocados (en entrenos sin avisos). Cancelar/mover avisa a los padres (como hoy). Reporte de asistencia: incluidos, con `team:{id:null, name:"Todos los jugadores"}`, `audience` y como coach quien lo creó. App: el padre lo ve solo si su hijo está convocado (`GET children/{id}/events`, `GET events`, detalle); en `GET events` de la App vienen `team:null` y `sport:null`. **Sin equipo activo** = sin plantilla activa en un equipo no borrado y vigente (sin temporada, temporada actual o sin terminar). |
| POST ♻️ | `events/series` | **Entrenos recurrentes** (se publican): `{team_id, type:"training", from:"YYYY-MM-DD"(hoy o después), until:"YYYY-MM-DD"(máx. 1 año), weekdays:[1..7 ISO, 1=lunes], time:"HH:mm", title?, location?, notes?, callups:[{player_id, status?}](al menos 1), notify?}`. Crea todos en una transacción con un `series_id` común (solo fechas futuras). Máx. 200 → 422 `series_too_large`; ninguno → 422 `series_empty`. **v1.42:** SIEMPRE (sin depender de `notify`) **un aviso por padre** de los convocados para toda la serie, `kind:"trainings"`, sin nombres: «Se programaron N entrenos de {equipo}: {días}, {hora}, del {inicio} al {fin}. Revise el calendario.». Responde `{series_id, count, notified}` |
| POST ♻️ | `events/series/{series_id}/cancel` | **Cancelar una serie de entrenos (v1.43).** `{from_event_id?}`: con `from_event_id`, cancela ese entreno y los siguientes de la serie (por fecha); sin él, todos los **futuros** de la serie. Solo entrenos aún programados. Permisos: los de cancelar un entreno (coach del equipo, o quien lo creó en entrenos abiertos). Un solo aviso por padre de los convocados, `event_cancelled`: «Se cancelaron N entrenos de {equipo}: {días}, del {inicio} al {fin}.». Respuesta `{count}`. 404 `series_not_found`; 422 `series_empty` (no quedan por cancelar) o `validation_failed` (el `from_event_id` no es de la serie). |
| POST ♻️ | `events/{id}/publish` | Publica un borrador: aparece en la App, avisa a los padres de los convocados y, si ya había asistencia guardada (partidos), la avisa también. Mismos requisitos: `publish_incomplete` (fecha y hora; en partidos también rival) y `callups_required` (partidos y entrenos). Si ya estaba publicado responde igual sin volver a avisar. Cancelado → 422 `event_closed` |
| POST ♻️ | `events/{id}/live-score` | **Marcador en vivo** (decisión del dueño 2026-11-28): el coach o director del equipo lo envía al pulsar «Notificar». `{score_us, score_them, side: us\|them, scorer_player_id?}` (goleador solo si `side=us`, del equipo). Guarda marcador y hora y avisa a los padres de los **convocados** (`kind: live_score`). El mismo marcador otra vez no reenvía (`changed:false`). Solo partidos publicados, no cancelados y sin resultado final → si no, 422 `live_not_allowed`. Responde `{live{score_us,score_them,updated_at}, notified, changed}`. Los eventos traen `live` (null antes del primer «Notificar» o con resultado final) |
| POST ♻️ | `events/{id}/live-card` | **Tarjeta en vivo (v1.37).** `{player_id, card: yellow\|red, minute?}` (coach/director del equipo). Aviso `live_card` solo a los padres de ese jugador: «Ana recibió tarjeta amarilla (min. 23)» / «… tarjeta roja» (sin minuto, sin «(min. …)»); cuerpo «Sub-15 vs Liceo Norte». `data`: `event_id, team_id, player_id, child_name, card, minute ("" si no hay), team_name, opponent_name` + `organization_name, sport_code`. Cada llamada es un aviso nuevo (use `Idempotency-Key` para reintentos). 422 `live_not_allowed` (borrador, cancelado, con resultado final o no-partido); 422 `validation_failed` con `fields.player_id` si no es del equipo. → `{notified}`. |
| GET | `events/{id}` | Detalle con `sport{positions, stat_types}` del equipo, `callups`, `attendance`, `lineup`, `actions`, `player_stats` |
| PATCH | `events/{id}` | Mismos campos + `status: scheduled\|cancelled`. Cambiar fecha/lugar o cancelar **avisa a los padres** (en borrador no). En borrador `starts_at:null` vale; publicado no se quita la fecha, la hora (`time_pending:true`) ni el rival (422 `validation_failed`) |
| DELETE | `events/{id}` | Borradores y cancelados sin resultado. Publicado y programado → 422 `event_must_cancel` (primero cancelar, que avisa). Con resultado publicado → 422 `event_has_result` **Solo el admin (v1.32):** coach y director → 403 `forbidden` (también borradores y cancelados; ellos cancelan). Permiso `permissions.delete_events`. |
| PUT ♻️ | `events/{id}/callups` | `{players:[{player_id, status?(called\|not_called)}], notify?}` Reemplaza la lista (envíe toda la plantilla activa: marcados `called`, sin marcar `not_called`; sin `status` = `called`; `reserve` antiguo se toma como `called` y los guardados se migraron). En borrador guarda **sin avisar** (se avisa al publicar). Partido publicado y futuro: nuevos convocados → `callup` (una vez); nuevos no convocados → `not_called` («Ana no fue convocada» · «Sub-15 vs Liceo Norte · sáb 28 de nov, 10:00 · Campo Central», una vez por partido); cambio convocado↔no convocado (o quitar a un convocado de la lista) → `callup_correction` («Rectificación: Ana ahora sí está convocada» / «… ya no está convocada»), solo a quien cambió. Entrenos: sin `not_called` ni rectificación. Responde `{count, called, newly_called[], newly_not_called[], corrected}` (`corrected` = padres avisados de rectificación). Género del texto según `gender` del jugador (sin dato: «convocado(a)»). **v1.24** |
| PUT ♻️ | `events/{id}/attendance` | `{records:[{player_id, status(present\|excused\|injured\|absent\|late\|null), note?, is_starter?}]}`: Asiste, No asiste con aviso, Lesión, No justificado, **Llegó tarde**. `status:null` borra la marca del jugador. Solo cambia los jugadores enviados. En un **partido publicado** avisa a los padres de cada jugador cuyo estado cambió ("Ana: Lesión."); repetir el mismo estado no avisa; en borrador no avisa (se avisa al publicar). Responde `{count, changed, notified}`. Aviso de `late`: «Ana: Llegó tarde.». (Los `late` guardados antes del 2026-11-25 se migraron a `present` y se quedan así.) **Titular/suplente (v1.23):** `is_starter: true\|false\|null` solo en partidos y con `present`/`late`; con otro estado se guarda `null` sin error. Si no se envía, se conserva. `GET events/{id}` → `attendance[].is_starter`, `lineup_notified_at`, `lineup_pending` (marcado y aún no avisado o cambió). **Aviso combinado (v1.26):** en un partido publicado, un solo aviso por jugador con asistencia y titular/suplente: «Jorgito: Asiste · Titular.»; si solo cambia titular/suplente: «Jorgito: ahora va de Titular.»; si ya se había avisado y cambia el estado: «Rectificación: Luis llegó tarde · Titular.» (título «Rectificación de asistencia: …»). Ese aviso deja `lineup_notified_at` y `lineup_pending=false`, así que `lineup-notify` ya no tiene nada pendiente. |
| POST ♻️ | `events/{id}/lineup-notify` | «Avisar alineación» (coach/director del equipo). Aviso `lineup` a los padres de cada jugador con `is_starter` true/false: «Ana empieza de titular» / «Ana empieza en la banca»; cuerpo «Sub-15 vs Liceo Norte · sáb 28 de nov, 10:00 · Campo Central». Repetirlo avisa solo a quien cambió («Cambio: Ana ahora empieza de titular»). `data`: `event_id, player_id, child_name, is_starter ("true"/"false"), team_name, opponent_name, starts_at, location` + contexto. Responde `{notified, unchanged, notified_at}`. Borrador, cancelado, con resultado final o no-partido → 422 `lineup_not_allowed`. **v1.23** |
| POST ♻️ | `events/{id}/substitutions` | `{out_player_id, in_player_id, minute}` (coach/director del equipo). Guarda el cambio como acción `sub_in` (entra `player_id`, sale `related_player_id`, con `id`) y avisa `substitution`: al que entra «Luis entró al partido» · «Sub-15 vs Liceo Norte · minuto 25»; al que sale «Ana salió del partido» · «Jugó 25 minutos · Sub-15 vs Liceo Norte». Minutos = minuto del cambio − minuto en que entró (titulares desde 0; titulares de la ficha guardada o, si no hay, los «Titular» de la asistencia). → 201 `{substitution{id, out_player_id, in_player_id, minute}, notified, minutes_out}`. Errores 422: `substitution_not_allowed` (borrador, cancelado, con resultado final o no-partido), `not_on_field` (el que sale no está en cancha), `already_on_field`. `data`: `event_id, player_id, child_name, direction (in\|out), minute, minutes_played`. **v1.26** |
| DELETE | `events/{id}/substitutions/{subId}` | «Quitar» un cambio (sin aviso). Con resultado publicado → 422 `substitution_not_allowed` (corregir en la ficha). **v1.26** |
| POST ♻️ | `events/{id}/kickoff` | `{period, restart?, pause?}`: guarda la hora de inicio de ese tiempo (si ya estaba, la conserva salvo `restart: true`, que pone `started_at` = ahora y borra su `paused_at`). **Pausa (v1.27):** `{period, pause: true}` guarda `paused_at` = ahora en ese tiempo (repetir conserva la hora); «Reanudar» = `kickoff {period: n+1}`. Errores 422: `clock_not_started` (ese tiempo no empezó), `clock_period_closed` (ya empezó uno posterior), `kickoff_not_allowed` (borrador, cancelado, con resultado final o no-partido). → `{clock}`. `GET events/{id}` → `clock{periods:[{period, started_at, paused_at\|null}]}` (en pausa = el último tiempo tiene `paused_at`) y `actions[].id`. Sin aviso a los padres al pausar. |
| PUT ♻️ | `events/{id}/player-ratings` | **Evaluación por partido (v1.34).** `{ratings:[{player_id, technique, tactics, physical, psychological, socio_affective}]}` (enteros 1–10 o `null`; **v1.40:** criterios en este orden: Técnico, Táctico, Físico, Psicológico, Socioafectivo; `attitude` y `speed` → 422 `validation_failed`; los valores viejos quedan en la base pero ya no se devuelven). Reemplaza la evaluación del partido (quien no viene queda sin evaluación) → `{count}`. Admin o coach/director del equipo. 422: `validation_failed` (fuera de 1–10), `not_finished` (sin resultado publicado y sin «Fin del partido» = último tiempo reglamentario con `paused_at`), `player_not_played` (no está en la alineación o con 0 minutos; sin ficha guardada, se toman los que llegaron) con `player_ids`. Aviso `player_rating` «Ana ya tiene su evaluación del partido vs Liceo Norte» solo si el resultado ya está publicado y solo la primera vez por niño y partido (en temporada cerrada, sin aviso). **Actualización (v1.39):** si cambia una evaluación ya avisada → `player_rating` «Se actualizó la evaluación de Ana del partido vs Liceo Norte»; guardar igual no avisa. `GET events/{id}` (partidos y **entrenos, v1.42**) → `player_ratings[{player_id, technique, tactics, physical, psychological, socio_affective}]` (`[]` si no hay). App: `GET children/{id}/events/{eventId}` → `rating{…}\|null`. **Evaluación por entreno (v1.42):** `type:"training"`, mismos 5 criterios (1–10). Se evalúa a los **convocados** (`callups.status=called`), no por asistencia (los entrenos ya no llevan asistencia); funciona también en entrenos abiertos. 422: `not_started` (borrador, cancelado o aún no empieza), `player_not_called` (no convocado) con `player_ids`. Avisos `player_rating` en cuanto se evalúa (no espera resultado): primera vez «Ana ya tiene su evaluación del entreno del {fecha}», corrección «Se actualizó la evaluación de Ana del entreno del {fecha}»; guardar igual no avisa. App: `rating` en el detalle del entreno ya iniciado. |
| PUT ♻️ | `events/{id}/match-sheet` | **Ficha del partido al final** (no hay tiempo real). En borrador → 422 `event_draft`. Ver abajo **Por default (v1.35):** `forfeit: "win"\|"loss"\|null`. Con `win` el marcador debe ir a favor y con `loss` en contra, sin penales (si no, 422 con `fields.forfeit`). Se guarda y vuelve como `forfeit` en los eventos de la PC y de la App («Ganado/Perdido por default»). El aviso `match_result` dice «Sub-15 ganó por default 3–0 a Liceo Norte» / «… perdió por default 0–3 ante …». Sin `forfeit` = partido normal (se limpia). **Ficha nula (v1.36):** con `forfeit`, `lineup` y `actions` deben ir vacíos (422 `fields.forfeit`); cuenta 3–0 / 0–3 para el equipo y no suma minutos, estadísticas ni evaluación a los jugadores (`PUT player-ratings` → 422 `forfeit_match`). **Duración real (v1.38):** acepta `duration_minutes` (1–600); si no viene, se calcula del cronómetro (suma de pausa − inicio de cada tiempo, redondeada al minuto más cercano; null si no se usó). Se devuelve como `duration_minutes` en los eventos, y el aviso `match_result` la usa para «jugó todo el partido (45')» (sin dato: `periods × period_minutes`). **Corrección de la ficha (v1.39):** al volver a guardar una ficha ya publicada, si cambió el marcador sigue el aviso «Resultado corregido» a todos; si no, se compara por jugador (estadísticas, minutos, titular/suplente, entradas/salidas) y solo los padres de los niños con cambios reciben `match_result` con título «Ficha corregida: …», cuerpo «Se corrigió la ficha de Ana vs Liceo Norte: 1 tarjeta amarilla, jugó 45 minutos.» y `data.corrected = "true"`. Niños sin cambios: nada. Temporada cerrada: sin avisos. |

Ficha del partido:
```json
{
  "score_us": 2, "score_them": 1, "publish": true,
  "lineup": [ {"player_id": 15, "is_starter": true, "sport_position_id": 3, "jersey_number": 9, "minutes_played": 60} ],
  "actions": [
    {"stat_code": "goal", "player_id": 15, "minute": 10, "period": 1},
    {"stat_code": "yellow_card", "player_id": 18},
    {"type": "sub_in", "player_id": 18, "related_player_id": 15, "minute": 40},
    {"stat_code": "goal_conceded", "player_id": 1}
  ],
  "shootout": null
}
```
- **Penales** (opcional): `shootout: {score_us, score_them, kicks:[{player_id, scored}]}` en el orden de los cobros, o `null` para quitarlos. Reglas (si no, 422 `validation_failed` en `error.fields.shootout`): solo con `score_us == score_them`; `score_us` = cobros con `scored:true`; la tanda no puede quedar empatada; cobradores del equipo. Se devuelve `shootout{score_us, score_them, kicks}` en `GET events` y `GET events/{id}` (mostrar «1–1 (4–3 pen.)»). El aviso de resultado dice «Sub-15 1–1 Liceo Norte (4–3 en penales).» y **corregir solo los penales vuelve a avisar** («Resultado corregido»).
- **Gol en contra** (`goal_conceded`, Soccer y Futsal): para el portero; no suma al marcador ni cuenta en la advertencia de goles. Aparece en las estadísticas del jugador en la App.
- `stat_code` sale de `/catalog/sports` del deporte del equipo; `value` (1–99) para sumar varias de una vez.
- Guardar reemplaza la ficha completa (idempotente). `publish:false` = borrador.
- **Una vez publicado, toda corrección cuenta como publicación** aunque se envíe `publish:false` (no se puede "despublicar").
- `publish:true` marca el partido `finished` y **avisa a los padres** de la plantilla activa (personalizado con lo que hizo su hijo). Corregir sin cambiar el marcador no repite el aviso; si cambia el marcador se envía "Resultado corregido".
- La respuesta trae `warnings` (por ejemplo, si la suma de goles de los jugadores no coincide con `score_us`). No bloquea.

### Invitaciones, miembros, planes y marca
| Método | Ruta | Quién | Notas |
|---|---|---|---|
| GET | `invitations` | admin: todas; otros: las suyas | pendientes |
| POST ♻️ | `invitations` | según `permissions.invite_roles`: admin todos; director `coach\|guardian`; coach `guardian` (de jugadores que ve) | `{email, role, player_id?(obligatorio en guardian), team_ids?, sport_ids?}`. **coach**: `team_ids` = equipos que tendrá (director: solo de su alcance). **director**: `sport_ids` (solo deportes activados) y/o `team_ids` = su alcance (al menos uno). Responde `invite_url` |
| POST ♻️ | `invitations/{id}/resend` | admin o quien la creó | Genera un enlace nuevo (el anterior deja de servir), renueva la vigencia y reenvía el correo. Devuelve `invite_url` |
| DELETE | `invitations/{id}` | admin o quien la creó | anula |
| GET | `members` | admin: todos (con `director_scope{sports,teams}` de cada director); director: solo los coaches que administra | con equipos asignados |
| PATCH | `members/{id}` | admin; director (sus coaches) | `{status: active\|disabled}` (no a sí mismo) |
| PUT | `members/{id}/scopes` | admin | Alcance de un **director técnico**: `{sport_ids:[...], team_ids:[...]}` (reemplaza el anterior; `sport_ids` solo de deportes activados) |
| POST | `members/{id}/reset-password` | admin; director (sus coaches) | Devuelve `reset_url` (vence en 24 h) para compartir por WhatsApp. No a sí mismo |
| DELETE | `members/{id}` | admin; director (sus coaches) | quita el rol (y sus equipos o su alcance) |
| GET | `plans` | admin | planes vigentes + `meta.usage{pro{quota,used},premium{...}}` |
| POST ♻️ | `plans` | admin | `{email, plan(pro\|premium), ends_at?, note?}` el correo debe ser de un padre de la organización. `quota_exceeded` si no hay cupo |
| DELETE | `plans/{id}` | admin | revoca y libera cupo |
| PATCH | `branding` | admin, si `branding_editable_by_org` | `{color_primary?, color_secondary?, color_on_primary?}` (`branding_locked` si no está permitido) |
| POST | `branding/{logo\|crest\|cover}` | igual | multipart `image` png/jpg/webp ≤ 2 MB (sin SVG) |

---

## 6. App de padres: `/app/...`

El padre solo ve **a sus hijos** y **solo los datos de su hijo** (no los de otros jugadores). **Nunca mostrar precios, "comprar", "suscribirse" ni mencionar pagos** (Apple 3.1.3(c)).

| Método | Ruta | Notas |
|---|---|---|
| GET | `invitations` | **Vínculo padre-hijo.** Invitaciones pendientes enviadas al correo de la cuenta (no vencidas, ni aceptadas, ni rechazadas): `id, organization{id,name,crest_url}, player{first_name}, teams[{name, sport{code,name}}], expires_at` |
| POST ♻️ | `invitations/{id}/accept` | Vincula al hijo (una sola vez por jugador, no por equipo: si después lo agregan a otro deporte, el padre lo ve sin otra invitación). Repetirlo responde igual. Errores: 404 `invitation_not_found` (no es de su correo), 410 `invitation_closed` (vencida, anulada o rechazada), 409 `invitation_used` (la aceptó otra cuenta). Responde `{ok, child_id}` |
| POST | `invitations/{id}/decline` | Rechaza la invitación |
| POST ♻️ | `invitations/accept-token` | `{token}` (48 caracteres): aceptar con el **enlace del correo**, **sin contraseña**, con la cuenta con la que el padre entró (Google o correo, cualquier correo). La App recibe el enlace `https://ppdguate.com/invitacion?token=…` (App Link) o `ppdguate://invitacion?token=…` (esquema propio): si no hay sesión, guarda el token, pide entrar o registrarse (y verificar el correo) y luego llama aquí. Mismos errores que `accept` (404 si el token no es válido). Responde `{ok, child_id, child_first_name, organization_name}` |
| POST ♻️ | `invitations/redeem` | `{code}`: aceptar con el **código corto del correo** (`ABCD-2345`; acepta minúsculas, espacios o sin guion), p. ej. si la invitación llegó a otro correo. Mal → 422 `code_invalid`. Mismos errores y respuesta que `accept`. Límite 5/min |
| DELETE | `children/{id}` | Desvincular a un hijo (lo decide el padre) |
| GET | `children` | Todos los hijos vinculados, de todas las organizaciones (sin hijos: `data:[]`): `id, first_name, last_name, birthdate, photo_url, organization{id, name, slug, logo_url, crest_url, colors}, teams[{id, name, category, sport{id,code,name}, season{id,name}\|null, jersey_number, position{id,name}\|null}], plan_level`. La App no usa la marca para pintarse (siempre ProPlayer Data): solo muestra el nombre y escudo del colegio como dato |
| GET | `events?from=&to=&child_id=&sport_id=&type=` | **Calendario unificado** (cada evento trae `shootout{score_us,score_them}\|null`): eventos publicados de **todos** los hijos (todas sus organizaciones) en un llamado (máx. 120 días, 500 eventos). Cada evento como en el calendario por hijo + `team{id,name}`, `sport{id,code,name}`, `organization{id,name}`, `child_ids[]` y `children[{child_id, first_name, callup{status,response}\|null}]`. **Un evento con dos hijos viene una sola vez** con ambos. Gratis: el pasado se limita por hijo (`meta.history_limited`). `child_id` ajeno → 403 |
| GET | `children/{id}/evaluation?sport_id=` | Evaluación del coach del hijo en ese deporte: `{sport_id, attributes[{code,name,value}]\|null, updated_at}` (null = aún no evaluado) |
| GET | `children/{id}/achievements?team_id=` | **Logros (v1.33).** Lista del hijo, más recientes primero: `[{id, code, title, description, icon, awarded_at, team{id, name, sport_code}\|null, is_demo}]`. Por ahora solo hay uno **de prueba** para ver el diseño: «Inscrito» (`code: demo_inscrito`, `icon: badge`, `is_demo: true`), dado a cada jugador en cada equipo. 403 si no es su hijo. |
| GET | `children/{id}/reports?type=&sport_id=` | Reportes PDF del hijo: `[{id, type(weekly\|season), title, period{start,end}, team{id,name,sport}, size, created_at, url}]`. `url` firmada de **15 min**, solo para ver (inline) |
| GET | `children/{id}/events?from=&to=&sport_id=&team_id=&type=` | Eventos **publicados** de los equipos del hijo (los borradores no aparecen) con `callup{status,response}`. `meta.history_limited=true` si el plan recortó el pasado. Marcador `null` hasta que se publique |
| GET | `children/{id}/events/{eventId}` | Detalle: `callup`, `attendance{status(present\|excused\|injured\|absent\|late), note, is_starter}` (`is_starter`: titular/suplente ya avisado por el coach; null si no se avisó o no asiste — v1.23), `child_played{is_starter,minutes_played}`, `child_stats[{code,name,value}]`, `shootout{score_us,score_them}\|null` (sin los cobros de otros jugadores) y `child_shootout{taken, scored}\|null` (penales de su hijo) y `child_timeline[{minute, period, type(stat\|sub_in\|sub_out), stat_code, stat_name, value}]` (minuto a minuto de su hijo; vacío hasta publicar el resultado). Fuera del límite del plan: 403 `plan_limit` |
| POST ♻️ | `children/{id}/events/{eventId}/callup-response` | `{response: confirmed\|declined, transport_to?, transport_to_other?, transport_from?, transport_from_other?}` antes del partido. Transporte (cómo va / cómo regresa): `bus\|car\|other`; con `other` el texto `*_other` es obligatorio (máx. 60). `declined` borra el transporte. Responde `{status, response, transport_to, transport_to_other, transport_from, transport_from_other}`; lo mismo en `callup` del detalle y el calendario, y en `callups[]` de la PC (`GET events/{id}`). Errores: `not_called` (no convocado o «No convocado»), `event_closed`, **`no_response` (v1.42: los entrenos no requieren confirmar asistencia ni transporte)**. **v1.25** |
| GET | `children/{id}/stats?team_id=` | `by_sport[{sport_id, matches, minutes, stats[{code,name,value}]}]`, `attendance{present,excused,injured,absent,late}` (solo actividades publicadas). `meta.limited` en Gratis |
| GET | `plan` | `level(free\|pro\|premium), label, assigned_by (organización), ends_at, pro_player_id, can_change_pro_child, limits` |
| POST | `plan/pro-child` | `{player_id}` elegir el hijo del plan Pro (cambios cada 30 días: `pro_child_locked`) |
| DELETE | `account` | Borrar cuenta (obligatorio en tiendas). Con contraseña: `{password}`. Cuenta creada con Google/Apple (`password_set:false`): `{confirm:"ELIMINAR"}` |

Texto sugerido al topar un límite: *"Esta función tiene un límite en su plan actual. Consulte con su institución."*

---

## 7. Panel de super admin: `/admin/...`

Requiere `is_super_admin` + TOTP verificado en la sesión (`/auth/totp/verify`). Errores: `totp_setup_required`, `totp_required` (403). La verificación vence tras 30 min sin uso.

| Método | Ruta | Notas |
|---|---|---|
| GET / PUT | `notification-prefs` | Avisos opcionales del super admin: `{match_published: bool, organization_ids: null\|[ids]}` (`null` = todas las organizaciones). Mismo aviso `match_published` que el admin del colegio |
| GET | `organizations?search=&status=` | paginado |
| POST ♻️ | `organizations` | `{name, slug, type(school\|team), color_primary?, color_secondary?, color_on_primary?, quota_pro?, quota_premium?, branding_editable_by_org?, contact_email?, contact_phone?, notes?, admin_email?}` → `meta.admin_invite_url` |
| GET / PATCH | `organizations/{id}` | PATCH acepta lo mismo + `status: active\|suspended` |
| POST | `organizations/{id}/branding/{logo\|crest\|cover}` | multipart `image` |
| POST ♻️ | `organizations/{id}/invitations` | `{email, role(org_admin\|director\|coach), sport_ids?, team_ids?}` (director: al menos un deporte o equipo; los `sport_ids` se activan en la organización si no lo estaban) |
| GET | `organizations/{id}/members` | |
| GET / POST | `sports` | POST `{code, name, periods, period_minutes?, max_on_field?, unlimited_substitutions?, sort?}` |
| PATCH | `sports/{id}` | incluye `active:false` para retirar un deporte |
| POST | `sports/{id}/positions` · `sports/{id}/stat-types` | `{code, name, sort?}` · `{code, name, scores?, sort?}` |
| PATCH | `positions/{id}` · `stat-types/{id}` | solo `name`/`sort` |
| GET | `plans?email=&organization_id=` | |
| POST ♻️ | `plans` | `{email, plan, organization_id?(consume cupo), ends_at?, note?}` |
| DELETE | `plans/{id}` | |
| GET | `audit?organization_id=&actor_user_id=&action=&from=&to=` | |

---

## 8. Archivos (todo sale de `https://api.ppdguate.com`)

- Fotos de jugadores: privadas, solo por `photo_url` firmada (15 min): `https://api.ppdguate.com/api/files/players/{id}/photo?...&signature=...`.
- Logos/escudos/portadas de organizaciones: públicos: `https://api.ppdguate.com/storage/orgs/{id}/...`.
- Por eso en la CSP de la PC basta `img-src 'self' https://api.ppdguate.com data:` y `connect-src https://api.ppdguate.com`.

## 9. Páginas públicas en ppdguate.com (mientras no existe la App)

- `https://ppdguate.com/invitacion?token=` — los padres aceptan su invitación (crear cuenta o vincular con su contraseña).
- `https://ppdguate.com/restablecer?token=` — los padres crean una nueva contraseña.
La PC tiene sus propias pantallas `/{slug}/invitacion` y `/{slug}/restablecer` para el staff.
