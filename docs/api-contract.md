# CAMPUS — REST API contract

Версия: `v1`  
Base path: `/api/v1`  
Формат: JSON UTF-8, кроме CSV-экспорта  
Связанные документы: [Архитектура](architecture.md), [DB schema](db-schema.md)

## 1. Общие соглашения

- Все API-маршруты имеют префикс `/api/v1`.
- JSON использует `camelCase`.
- Для JSON body обязателен `Content-Type: application/json`.
- Все ID в URL — UUID.
- Клиент не передаёт управляемые сервером поля: `role`, `status`, `organizerId`, timestamps и ID владельца.
- Backend проверяет все права, статусы и лимиты; frontend guard не является механизмом безопасности.
- Public event endpoints возвращают только `approved`.
- Дата/время в request query/body — RFC3339 с обязательным offset, например `2026-12-09T14:30:00+03:00`; значение без offset отклоняется.
- Даты в ответах — RFC3339 UTC, например `2026-12-09T11:30:00Z`.
- Auth/CSRF ответы имеют `Cache-Control: no-store`.
- GET не изменяет состояние.

### 1.1 Успешные ответы

Одиночный объект:

```json
{ "data": { "id": "9e94d841-8fd5-49e1-9c31-bd660f0d7d4a" } }
```

Paginated list:

```json
{
  "data": [],
  "pagination": {
    "page": 1,
    "pageSize": 20,
    "totalItems": 0,
    "totalPages": 0
  }
}
```

Пустой список имеет totalPages=0. Для непустого списка totalPages = ceil(totalItems/pageSize). Pagination всегда присутствует у paginated endpoints.

### 1.2 Ошибки

Единый формат:

```json
{
  "error": {
    "code": "validation_error",
    "message": "Request validation failed.",
    "details": {
      "fields": {
        "email": "Invalid email address."
      }
    },
    "requestId": "01JEVAMPLE3A0B1C2D3E4F5G6H"
  }
}
```

`details` необязателен. `code` стабилен и предназначен для логики клиента. Не раскрывать SQL, stack traces, пароли, session/CSRF токены, хеши или внутренние секреты.

HTTP mapping:

| HTTP | Назначение |
|---:|---|
| 200 | Успешное чтение/изменение/действие с JSON |
| 201 | Создан пользователь, событие или новая регистрация |
| 204 | Успех без body, например logout |
| 400 | Невалидный JSON, UUID или query syntax |
| 401 | Нет сессии / неверные credentials |
| 403 | Недостаточно прав / CSRF или Origin не прошёл |
| 404 | Ресурс отсутствует или скрыт от не-владельца |
| 409 | Конфликт статуса, дубль, capacity conflict |
| 422 | JSON разобран, но значения не проходят validation |
| 429 | Rate limit |
| 500 | Непредвиденная ошибка |

Для неизвестного email и неверного пароля возвращать одинаковые `401 invalid_credentials`. Organizer не должен узнать о чужом event по UUID; в этом случае возвращать 404.

## 2. Auth, Cookie и CSRF

### 2.1 Session cookie

Production: `__Host-campus_session`; атрибуты `HttpOnly; Secure; SameSite=Lax; Path=/`, без `Domain`, Max-Age не более 7 дней. Для локального HTTP допускается `campus_session` без Secure. Session token — криптографически случайный opaque secret минимум 256 бит; в БД только SHA-256 hash.

### 2.2 CSRF

На каждую сессию генерируется отдельный CSRF token; в БД только SHA-256 hash. После login/register клиент вызывает `GET /auth/csrf`; затем отправляет токен в заголовке `X-CSRF-Token` для всех authenticated state-changing запросов. Хранить токен только в памяти приложения, не в localStorage и не в HttpOnly cookie. Backend сравнивает hash constant-time и проверяет Origin по точному allowlist.

Login/register также требуют Origin validation, даже когда session ещё нет. Origin обязателен и сравнивается с точным allowlist FRONTEND_ORIGINS; Referer не является fallback. IP для rate limiting берётся из RemoteAddr; X-Forwarded-For учитывается только когда непосредственный peer входит в TRUSTED_PROXIES (список IP/CIDR), цепочка разбирается справа налево. SameSite=Lax — дополнительная защита, не замена CSRF. CORS credentials допускается только с точными разрешёнными origin, wildcard запрещён. Login ограничен 10 попытками на IP за 15 минут, register — 5 попытками на IP за час; лимитер in-memory действует на один экземпляр backend.

### 2.3 Клиентская инициализация

При старте: GET /auth/me; 401 означает гостя. После входа/регистрации получить CSRF token. После reload — запросить заново. После logout очистить user state и CSRF из памяти. Роль всегда берётся из /auth/me.

## 3. DTO

### 3.1 User

```json
{
  "id": "0fa7ff0e-1bf5-4d7f-9f93-bfcacb7bd3ac",
  "email": "student@example.edu",
  "fullName": "Иван Иванов",
  "group": "ИС-21",
  "groupId": "c1b02a20-8fa9-4ad0-9e90-d5e54e42d07b",
  "organizationId": null,
  "role": "student",
  "createdAt": "2026-12-09T08:00:00Z"
}
```

Никогда не возвращать passwordHash, cookie token, token hash или CSRF hash.

### 3.2 Event

```json
{
  "id": "9e94d841-8fd5-49e1-9c31-bd660f0d7d4a",
  "title": "День открытых дверей",
  "description": "Описание мероприятия",
  "category": "educational",
  "location": "Главный корпус, актовый зал",
  "startsAt": "2026-12-15T10:00:00Z",
  "endsAt": "2026-12-15T13:00:00Z",
  "capacity": 120,
  "status": "approved",
  "createdAt": "2026-12-01T10:00:00Z",
  "updatedAt": "2026-12-02T11:00:00Z"
}
```

`capacity=null` означает отсутствие лимита. Публичный DTO не содержит private organizer fields.

### 3.3 Registration

```json
{
  "id": "d16910b9-7490-4bdb-b7a4-df3ba4fd08be",
  "eventId": "9e94d841-8fd5-49e1-9c31-bd660f0d7d4a",
  "status": "active",
  "createdAt": "2026-12-09T08:10:00Z",
  "updatedAt": "2026-12-09T08:10:00Z",
  "cancelledAt": null
}
```

В личном списке можно добавить вложенный краткий event DTO. Не возвращать данные других студентов в student API.

## 4. Public endpoints

| Method | Path | Назначение | Доступ |
|---|---|---|---|
| POST | `/api/v1/auth/register` | Создать student + session | Public |
| POST | `/api/v1/auth/login` | Вход | Public |
| GET | `/api/v1/events` | Список одобренных мероприятий | Public |
| GET | `/api/v1/groups` | Доступные учебные группы для регистрации | Public |
| GET | `/api/v1/events/{eventID}` | Одобренная карточка | Public |

### 4.1 POST /auth/register

Request:

```json
{
  "email": "student@example.edu",
  "password": "a-long-password-value",
  "fullName": "Иван Иванов",
  "group": "ИС-21"
}
```

Правила: email trim/lowercase; password 12–128 символов; fullName 1–120 символов после trim; group обязателен и имеет длину 1–64 символа после trim. Значение group должно совпадать без учёта регистра с существующей записью из GET /groups; произвольные новые группы публичная регистрация не создаёт. Поля role и studentGroup не принимаются: сервер всегда создаёт student и берёт каноническое имя и group ID из реестра. Создание пользователя и session выполняется одной транзакцией; сервер выставляет cookie. Неизвестные поля JSON отклоняются. Несуществующая группа возвращает `422 invalid_group`. Ответ `201`:

```json
{ "data": { "user": { "id": "0fa7ff0e-1bf5-4d7f-9f93-bfcacb7bd3ac", "email": "student@example.edu", "fullName": "Иван Иванов", "role": "student", "createdAt": "2026-12-09T08:00:00Z" } } }
```

Дубликат email: `409 email_already_exists`.

### 4.1.1 GET /groups

Доступен без авторизации. Ответ: `200 { "data": [{ "id": "uuid", "name": "ИС-21" }] }`. Возвращает только идентификаторы и названия доступных групп, без статистики, назначений кураторов или персональных данных. Список сортируется по названию. Группы создаются и переименовываются администратором.

### 4.2 POST /auth/login

Request: `{ "email": "student@example.edu", "password": "a-long-password-value" }`.  
Success: `200` + `{ "data": { "user": User } }` + Set-Cookie.  
Неизвестный email и неверный пароль: один и тот же `401 invalid_credentials`. После успешного login создаётся новый session token.

### 4.3 GET /events

Query parameters:

| Параметр | Тип/значение |
|---|---|
| page | integer, default 1, min 1 |
| pageSize | integer, default 20, диапазон 1–100 |
| category | educational/sports/cultural/career |
| dateFrom | RFC3339 с offset, lower bound startsAt inclusive |
| dateTo | RFC3339 с offset, upper bound startsAt inclusive |
| q | поиск по title/description, trim, длина ограничена |
| sort | startsAt (default) или createdAt |
| order | asc (default) или desc |

Сервер всегда применяет `status='approved'` и `ends_at > now()`. Public list не принимает status filter. dateFrom <= dateTo. Сортировка — allowlist плюс стабильный tie-breaker id. totalItems считается по тем же условиям. Ответ — paginated envelope.

### 4.4 GET /events/{eventID}

Только approved event. Draft/pending/rejected выглядят как 404 для public. Некорректный UUID — 400.

## 5. Общие authenticated endpoints

| Method | Path | Доступ |
|---|---|---|
| GET | `/api/v1/auth/me` | Любая действующая session |
| GET | `/api/v1/auth/csrf` | Любая действующая session |
| POST | `/api/v1/auth/logout` | Любая действующая session + CSRF |

### GET /auth/me

Ответ `200 { "data": { "user": User } }`. User содержит `group` (для organizer/admin может быть `null`). Роль должна читаться из users на Backend при авторизации каждого запроса.

### GET /auth/csrf

Ответ `200 { "data": { "csrfToken": "base64url-random-token" } }`; `Cache-Control: no-store`. При каждом вызове сервер генерирует новый CSRF token и заменяет его SHA-256 hash в текущей записи session. Предыдущий CSRF token сразу перестаёт действовать; клиент должен хранить полученное значение только в памяти.

### POST /auth/logout

Требует session, X-CSRF-Token и Origin. Отзывает текущую server-side session, очищает cookie с теми же атрибутами. Ответ 204 без body.

## 6. Student endpoints

| Method | Path | Назначение | Доступ |
|---|---|---|---|
| POST | `/api/v1/events/{eventID}/registrations` | Регистрация на событие | student + CSRF |
| DELETE | `/api/v1/events/{eventID}/registrations/me` | Отмена своей регистрации | student + CSRF |
| GET | `/api/v1/me/registrations` | Мои регистрации | student |
| GET | `/api/v1/events/{eventID}/registrations/me` | Статус своей регистрации на мероприятие | student |

### 6.1 POST /events/{eventID}/registrations

Body отсутствует; student ID берётся из session, а не от клиента.

- Новая запись: 201 + Registration.
- Повторная active запись: 409 `already_registered`.
- Если ранее были cancelled строки, создать новую запись: 201 + Registration; cancelled история остаётся неизменной.
- Event не approved или уже начался: 409 `event_not_available`.
- Capacity достигнут: 409 `capacity_reached`.
- Не student: 403.

Операция в одной транзакции блокирует event через SELECT FOR UPDATE, затем проверяет `starts_at > clock_timestamp()` и статус. Проверка времени выполняется после lock: `now()/transaction_timestamp()` фиксируется в начале транзакции и может быть устаревшим после ожидания блокировки. Затем проверяется наличие active registration: если она есть, вернуть already_registered; если нет, посчитать active rows и вставить новую строку. Ранее cancelled строки остаются историей. Не выполнять capacity check вне транзакции.

### 6.2 DELETE /events/{eventID}/registrations/me

Отменяет только собственную active регистрацию текущего студента, только если `starts_at > clock_timestamp()` после получения event lock. Не использовать transaction_timestamp() для проверки после ожидания блокировки. Выставляет cancelled и cancelledAt. При отсутствии active записи — 404 `registration_not_found`. Рекомендуемый ответ 200 с Registration.

### 6.3 GET /events/{eventID}/registrations/me

Возвращает только последнюю собственную регистрацию текущего студента на указанное мероприятие. Ответ: `200 { "data": Registration }`; если собственной регистрации нет — `200 { "data": null }`. Endpoint не возвращает список участников, количество регистраций или сведения о других студентах.

### 6.4 GET /me/registrations

Query: page, pageSize, optional status=active|cancelled, sort=createdAt, order=asc|desc. Всегда фильтровать по текущему user ID. Возвращать только его записи + краткий event.

## 7. Organizer endpoints

| Method | Path | Назначение | Доступ |
|---|---|---|---|
| GET | `/api/v1/organizer/events` | Свои мероприятия | organizer |
| POST | `/api/v1/organizer/events` | Создать draft | organizer + CSRF |
| GET | `/api/v1/organizer/events/{eventID}` | Свое мероприятие | organizer |
| PATCH | `/api/v1/organizer/events/{eventID}` | Изменить свое | organizer + CSRF |
| POST | `/api/v1/organizer/events/{eventID}/submit` | Отправить на модерацию | organizer + CSRF |
| GET | `/api/v1/organizer/events/{eventID}/registrations` | Участники | organizer-владелец |
| GET | `/api/v1/organizer/events/{eventID}/registrations/export.csv` | CSV участников | organizer-владелец |

Каждый маршрут требует действующую сессию с ролью `organizer` и ненулевой `organization_id`, назначенный администратором; иначе Backend возвращает 403 `organization_required`. После этой проверки каждый event route и каждый route участников/CSV проверяет `events.organizer_id = current_user.id` на Backend. При чужом или скрытом UUID вернуть 404. Организаторы одной организации не получают доступ к мероприятиям друг друга. Нельзя проверять организацию или ownership только во frontend или только общим middleware роли organizer.

### 7.1 POST /organizer/events

Request:

```json
{
  "title": "День открытых дверей",
  "description": "Описание мероприятия",
  "category": "educational",
  "location": "Главный корпус, актовый зал",
  "startsAt": "2026-12-15T13:00:00+03:00",
  "endsAt": "2026-12-15T16:00:00+03:00",
  "capacity": 120
}
```

capacity может быть null. startsAt должен быть в будущем; endsAt > startsAt. Не принимать organizerId/status. Создать draft с organizer из сессии. Ответ 201 + Event.

### 7.2 GET /organizer/events

Query: page, pageSize, optional status, category, dateFrom, dateTo, sort=createdAt|startsAt|updatedAt, order=asc|desc. Backend всегда добавляет organizer_id=current_user.id.

### 7.3 PATCH /organizer/events/{eventID}

Частичный JSON body. Допустимые поля: title, description, category, location, startsAt, endsAt, capacity. Для capacity null означает безлимит. Не принимать id, organizerId, status, createdAt, updatedAt.

- draft: обновить, оставить draft.
- pending: обновить, оставить pending.
- rejected: обновить, оставить rejected; submit требуется отдельно.
- approved: при реальном изменении любого содержательного поля перевести в pending и добавить log approved→pending; событие сразу исчезает из public API.
- Capacity меньше текущего числа active registrations: 409 `capacity_below_active_registrations`.

Проверить ownership и CSRF. В одной транзакции сначала взять event row FOR UPDATE, затем проверить текущий status и валидировать поля; после возможного ожидания lock проверить временные ограничения через clock_timestamp(). Обновление и moderation log (если нужен) выполняются атомарно. Это сериализует PATCH с approve/reject/submit и регистрацией.

### 7.4 POST /organizer/events/{eventID}/submit

Body отсутствует. В транзакции заблокировать event FOR UPDATE. Разрешено только из draft или rejected; переводит в pending и пишет moderation log. Для pending/approved вернуть 409 `invalid_event_transition`.

### 7.5 GET /organizer/events/{eventID}/registrations

Query: page, pageSize, status=active|cancelled (default active), sort=createdAt, order=asc|desc. Возвращает participant:

```json
{
  "id": "d16910b9-7490-4bdb-b7a4-df3ba4fd08be",
  "status": "active",
  "createdAt": "2026-12-09T08:10:00Z",
  "cancelledAt": null,
  "student": {
    "id": "0fa7ff0e-1bf5-4d7f-9f93-bfcacb7bd3ac",
    "fullName": "Иван Иванов",
    "group": "ИС-21",
    "email": "student@example.edu"
  }
}
```

Email другого студента доступен только организатору-владельцу события через этот route. Не включать его в public/student DTO.

### 7.6 GET /organizer/events/{eventID}/registrations/export.csv

Только owner. Query status=active|cancelled, default active. Колонки: student_name, student_group, email, event_title, status, registered_at, cancelled_at. Обязательные поля задачи включены; status и cancelled_at экспортируются дополнительно.

Excel/CSV правила:

- UTF-8 with BOM для кириллицы.
- Разделитель `;`.
- Первая строка после BOM: `sep=;` (Excel directive); следующая — header.
- CRLF line endings.
- Поля с delimiter, кавычкой или newline брать в двойные кавычки; кавычки удваивать.
- Даты RFC3339 UTC.
- Formula injection: пользовательские значения, начинающиеся после whitespace/control chars с =, +, - или @, безопасно префиксировать апострофом или другим согласованным методом до CSV escaping.
- Headers: `Content-Type: text/csv; charset=utf-8`, `Content-Disposition: attachment; filename="campus-event-participants.csv"; filename*=UTF-8''campus-event-participants.csv`, `Cache-Control: no-store`.
- Не включать пароли, cookies, tokens, hash и внутренние поля.

`sep=;` — Excel-ориентированное расширение, не часть обычного набора строк данных. Для будущих machine-to-machine интеграций нужен отдельный обычный RFC 4180 export или явно описанный режим без directive.

## 8. Admin endpoints

| Method | Path | Назначение | Доступ |
|---|---|---|---|
| GET | `/api/v1/admin/attendance` | Общая статистика посещаемости по всем студентам, мероприятиям и учебным группам | admin |
| GET | `/api/v1/admin/events` | Очередь/список | admin |
| GET | `/api/v1/admin/events/{eventID}` | Любое мероприятие | admin |
| POST | `/api/v1/admin/events/{eventID}/approve` | Одобрить pending | admin + CSRF |
| POST | `/api/v1/admin/events/{eventID}/reject` | Отклонить pending | admin + CSRF |
| GET | `/api/v1/admin/events/{eventID}/moderation-logs` | История переходов | admin |
| GET | `/api/v1/admin/events/{eventID}/registrations` | Участники любого мероприятия | admin |
| GET | `/api/v1/admin/events/{eventID}/registrations/export.csv` | CSV участников любого мероприятия | admin |
| GET | `/api/v1/admin/organizations` | Список организаций и числа организаторов | admin |
| POST | `/api/v1/admin/organizations` | Создать организацию | admin + CSRF |
| PATCH | `/api/v1/admin/organizations/{organizationID}` | Переименовать организацию | admin + CSRF |
| GET | `/api/v1/admin/groups` | Группы, число студентов и текущий куратор | admin |
| POST | `/api/v1/admin/groups` | Создать учебную группу | admin + CSRF |
| PATCH | `/api/v1/admin/groups/{groupID}` | Переименовать группу | admin + CSRF |
| GET | `/api/v1/admin/curators` | Список кураторов и число назначенных групп | admin |
| PUT | `/api/v1/admin/groups/{groupID}/curator` | Назначить или заменить куратора группы | admin + CSRF |
| DELETE | `/api/v1/admin/groups/{groupID}/curator` | Снять куратора с группы | admin + CSRF |
| GET | `/api/v1/admin/organizers` | Список организаторов и их организации | admin |
| PUT | `/api/v1/admin/organizers/{organizerID}/organization` | Привязать организатора к организации | admin + CSRF |

### 8.1 Управление организациями и учебными группами

Создание организации: `POST /admin/organizations`, body `{"name":"Студенческий союз"}`. Переименование: `PATCH /admin/organizations/{organizationID}`, body `{"name":"Новое название"}`. Название после trim должно содержать 1–160 символов и быть уникальным без учёта регистра. Дубликат возвращает `409 organization_already_exists`.

Создание группы: `POST /admin/groups`, body `{"name":"ИС-21"}`. Переименование: `PATCH /admin/groups/{groupID}`, body `{"name":"ИС-22"}`. Название после trim должно содержать 1–64 символа и быть уникальным без учёта регистра. При переименовании в одной транзакции обновляется отображаемое поле `users.student_group` всех студентов, связанных с group ID. Дубликат возвращает `409 group_already_exists`.

`GET /admin/groups` возвращает `id`, `name`, `studentCount`, объект `curator` или null и временные метки. `GET /admin/organizations` возвращает `id`, `name`, `organizerCount` и временные метки. Списки администраторских справочников возвращаются целиком без пагинации; при росте объёма данных нужно добавить пагинацию отдельным изменением контракта.

Физическое удаление организаций и групп не предоставляется: на них ссылаются пользователи, назначения и приглашения, а удаление разрушило бы исторические связи.

### 8.2 Назначение кураторов

`GET /admin/curators` возвращает только пользователей с ролью curator и поле `assignedGroupCount`. Назначение/замена выполняется запросом `PUT /admin/groups/{groupID}/curator` с body `{"curatorId":"uuid"}`. Backend проверяет, что целевой пользователь действительно имеет роль curator; произвольный user ID не принимается. На одну группу допускается один основной куратор, один куратор может обслуживать несколько групп. Повторный PUT атомарно заменяет существующее назначение. Удаление выполняется `DELETE /admin/groups/{groupID}/curator`; ответ 204.

### 8.3 Привязка организатора к организации

`GET /admin/organizers` возвращает список организаторов с `organizationId` и `organizationName` (оба null для legacy-аккаунтов без назначения). `PUT /admin/organizers/{organizerID}/organization` с body `{"organizationId":"uuid"}` назначает или меняет организацию. Backend проверяет роль target-пользователя и существование организации. Клиент не может назначить роль или организацию сам при обычной регистрации.

Все перечисленные выше admin endpoints требуют действующую сессию с ролью admin. Каждый state-changing запрос требует CSRF и Origin. Проверка роли выполняется также в repository transaction перед записью.

### 8.4 GET /admin/events

Query: page, pageSize, optional status=draft|pending|approved|rejected, category, dateFrom, dateTo, sort=createdAt|startsAt|updatedAt, order=asc|desc. Default status=pending; default sort=createdAt asc. Только admin может фильтровать/просматривать непубличные статусы.

### 8.2 POST /admin/events/{eventID}/approve

Body необязателен:

```json
{ "comment": "Мероприятие соответствует требованиям." }
```

В транзакции сначала заблокировать event FOR UPDATE, затем проверить pending. Атомарно обновить status=approved и добавить moderation log pending→approved. Ответ 200 + Event.

### 8.3 POST /admin/events/{eventID}/reject

Body:

```json
{ "reason": "Не указано место проведения." }
```

reason обязателен и не пустой после trim. В транзакции заблокировать event FOR UPDATE и проверить pending. Атомарно изменить status=rejected и добавить log pending→rejected с причиной. Ответ 200 + Event.

### 8.4 GET /admin/events/{eventID}/moderation-logs

Только admin. Query: `page`, `pageSize` (общие ограничения), `sort=createdAt`, `order=asc|desc` (default asc). История содержит id, actorUserId, actorRole, fromStatus, toStatus, comment, createdAt; сортировка стабильна по createdAt и id. Только чтение; обычный API не меняет и не удаляет журнальные записи.

### 8.5 GET /admin/events/{eventID}/registrations

Только admin. Query и ответ полностью совпадают с `GET /organizer/events/{eventID}/registrations`: page, pageSize, status=active|cancelled (default active), sort=createdAt, order=asc|desc. Возвращается тот же Participant DTO и тот же paginated envelope (включая ФИО, группу, email, статус, дату регистрации и дату отмены). Администратор может просматривать участников любого существующего мероприятия; неизвестный eventID возвращает 404.

### 8.6 GET /admin/events/{eventID}/registrations/export.csv

Только admin. Экспорт участников любого существующего мероприятия. Проверки формата CSV, фильтр status и заголовки ответа совпадают с organizer CSV export. Используется тот же набор CSV-колонок и тот же механизм защиты от Formula Injection.

### 8.7 GET /admin/attendance

Только admin. Query-параметры не принимаются: статистика всегда строится по всем пользователям с ролью `student` и всем группам реестра `student_groups`.

Ответ: `200 { "data": { "statistics": {...}, "groups": [...], "events": [...] } }`.

- `statistics`: `groupCount`, `studentCount`, `registeredCount`, `attendedCount`, `attendanceRate`. Числа отражают весь CAMPUS, процент округляется до одного знака после запятой.
- `groups`: все группы из реестра, включая группы без студентов. Дополнительно может присутствовать системная группа `Без группы` для legacy-студентов, которым не удалось сопоставить `student_group_id`.
- `groups[].events`: регистраций и подтверждённых посещений по каждому завершённому одобренному мероприятию отдельно для студентов соответствующей группы.
- `events`: общие итоги каждого такого мероприятия по студентам всех групп.
- В расчёт входят только регистрации со статусом `active` и мероприятия со статусом `approved`, завершившиеся к моменту запроса. Отменённые регистрации, будущие и неодобренные мероприятия исключаются. Посещение берётся из `registrations.attended`, подтверждаемого студентом после завершения мероприятия. При отсутствии регистраций процент равен 0%.
- В текущей схеме нет отдельной сущности учебного курса: разбиение выполняется по существующему реестру учебных групп, который включает все курсы, представленные в данных.

Ответ содержит `Cache-Control: no-store`. Отсутствующая/истёкшая сессия возвращает 401; любой пользователь без роли admin получает 403. Backend повторно проверяет роль администратора в repository, клиент не может сузить или расширить выборку подменой group ID.

## 9. Матрица доступа

| Route group | Public | student | organizer | curator | admin |
|---|:---:|:---:|:---:|:---:|:---:|
| POST auth/register, POST auth/login | Да | Да | Да | Да | Да |
| GET public events/event detail approved, GET groups | Да | Да | Да | Да | Да |
| GET auth/me, GET auth/csrf, POST auth/logout | Нет | Да | Да | Да | Да |
| GET me/registrations, GET events/{id}/registrations/me | Нет | Да | Нет | Нет | Нет |
| POST/DELETE events/{id}/registrations | Нет | Да | Нет | Нет | Нет |
| /organizer/events/** | Нет | Нет | Назначенная организация + только мероприятия текущего координатора | Нет | Нет |
| /admin/events/** (включая registrations и export.csv) | Нет | Нет | Нет | Нет | Да |
| /admin/attendance, /admin/organizations/**, /admin/groups/**, /admin/curators, /admin/organizers/**, /admin/organizer-invites/** | Нет | Нет | Нет | Нет | Да |
| /curator/dashboard | Нет | Нет | Нет | Только собственные назначенные группы | Нет |

Для защищённых API действуют единые ответы: 401 при отсутствующей или недействительной сессии, 403 при несовпадении роли либо отсутствии обязательного назначения организации у координатора, 404 для отсутствующего или скрытого от пользователя ресурса. Проверки доступа выполняются на Backend; frontend-маршрутизация и скрытие элементов интерфейса не заменяют эти проверки. Admin не получает права регистрироваться как student; отдельного admin registration endpoint нет. Все операции координатора с мероприятиями, участниками и CSV требуют, чтобы администратор назначил аккаунту организацию; без неё Backend возвращает 403 `organization_required`. Назначение организации является условием допуска к coordinator API, но не предоставляет общий доступ к мероприятиям организации: каждый event endpoint и endpoint участников/CSV дополнительно ограничивает ресурс по `events.organizer_id = current_user.id`. Чужой event UUID возвращает 404 даже координатору той же организации.

## 10. Форматы фильтров, сортировки и пагинации

- page: integer, default 1, min 1.
- pageSize: integer, default 20, min 1, max 100.
- sort: только перечисленные для route колонки.
- order: asc или desc.
- Даты dateFrom/dateTo сравниваются как моменты времени с events.starts_at; dateFrom <= dateTo.
- totalItems считается с теми же фильтрами, что и список.
- SQL LIMIT/OFFSET получают валидированные integers.
- К выбранной сортировке добавляется tie-breaker id, чтобы страница была детерминирована.
- Нельзя конкатенировать произвольные sort/order параметры в SQL.

## 11. Стабильные доменные error codes

| Code | HTTP | Значение |
|---|---:|---|
| validation_error | 422 | Ошибка проверки полей |
| invalid_group | 422 | Группа не существует в реестре |
| invalid_curator | 422 | Назначаемый пользователь не имеет роль curator |
| invalid_organizer | 422 | Назначаемый пользователь не имеет роль organizer |
| organization_already_exists | 409 | Организация с таким названием уже существует |
| group_already_exists | 409 | Учебная группа с таким названием уже существует |
| organization_not_found | 404 | Организация не существует |
| group_not_found | 404 | Учебная группа не существует |
| organizer_not_found | 404 | Организатор не существует |
| invalid_credentials | 401 | Неизвестный email или неверный пароль |
| email_already_exists | 409 | Email уже используется |
| unauthorized | 401 | Сессия отсутствует/истекла |
| forbidden | 403 | Нет прав |
| csrf_failed | 403 | CSRF token или Origin invalid |
| not_found | 404 | Ресурс отсутствует/скрыт |
| event_not_available | 409 | Регистрация недоступна |
| already_registered | 409 | Уже есть active запись |
| capacity_reached | 409 | Лимит исчерпан |
| capacity_below_active_registrations | 409 | Новый лимит меньше текущего числа активных участников |
| invalid_event_transition | 409 | Недопустимый переход статуса |
| registration_not_found | 404 | Нет активной собственной регистрации |
| rate_limited | 429 | Rate limit |
| internal_error | 500 | Непредвиденная ошибка |

Некорректный JSON/UUID/query syntax возвращает 400; корректный JSON с семантически недопустимыми полями — 422.

## 12. Критические Backend-инварианты

1. Public events: всегда status=approved; draft/pending/rejected не раскрывать.
2. Public event detail: только approved.
3. Registration: только student, на approved event до startsAt.
4. Capacity: одна транзакция, блокировка event FOR UPDATE, проверка active duplicate, подсчёт active и INSERT новой строки до commit.
5. Duplicate: частичный UNIQUE(event_id,student_id) WHERE status='active'; active duplicate — 409, cancelled попытки сохраняются.
6. Organizer ownership: все read/write/list/export queries ограничиваются organizer_id=current_user.id.
7. Approved edit: переводит event в pending и пишет moderation log атомарно.
8. Moderation: только admin, только из pending; reject требует reason; event и log обновляются атомарно.
9. Cancel: только собственная active registration и до startsAt.
10. Privileged users: публичный endpoint никогда не присваивает organizer/curator/admin.
11. Session: проверка token hash, expiry, revoked state и актуальной роли пользователя.
12. CSRF: все authenticated state-changing methods требуют CSRF и Origin.
13. CSV: ownership, UTF-8 BOM, Excel separator directive, CRLF, escaping и formula-injection guard.
14. Администраторские операции со справочниками требуют роли admin и CSRF для любых записей; repository повторно проверяет actor role в транзакции.
15. Публичная регистрация студента разрешает только существующую запись student_groups; group ID и каноническое имя выбираются сервером.
16. Переименование student_groups синхронизирует users.student_group в той же транзакции.
17. Назначение curator проверяет users.role='curator'; одна группа имеет не более одного основного куратора.
18. organization_id организатора назначается сервером административным endpoint или будущим invite redemption flow, но не обычной публичной регистрацией.

## 13. Явно выбранные правила

- Event создаётся как draft; submit отдельным endpoint.
- Изменение pending остаётся pending.
- Изменение rejected остаётся rejected; повторная отправка отдельным действием.
- Изменение approved снимает публикацию до нового approve.
- capacity NULL означает безлимит.
- Повторная регистрация после отмены создаёт новую active строку; cancelled строки сохраняются как история.
- Public feed содержит approved и не завершившиеся мероприятия (`ends_at > now()`).
- Отмена доступна до startsAt.
- Организатор не может видеть/экспортировать чужие регистрации.
- User CRUD и физическое удаление event не входят в MVP.


## 13. Основа ролей и организаций (P.02)

Поддерживаемые роли пользователя: `student`, `organizer`, `curator`, `admin`. В User DTO добавлены `groupId` и `organizationId`; оба могут быть `null` для legacy-аккаунтов или ролей, которым соответствующая связь не нужна.

Миграция `000003_add_role_foundation` создаёт организации, реестр учебных групп, назначения кураторов и таблицу одноразовых приглашений организаторов. В этой подзадаче добавлена только схема и модель роли; административные HTTP endpoints, выпуск/погашение ссылок и API статистики будут реализованы отдельными этапами. До их появления новая инфраструктура не должна считаться готовым пользовательским workflow.


## 14. Приглашения и регистрация организаторов (P.04)

### Admin endpoints

| Method | Path | Назначение | Доступ |
|---|---|---|---|
| GET | `/api/v1/admin/organizer-invites` | Список приглашений и их статусы без токенов | admin |
| POST | `/api/v1/admin/organizer-invites` | Создать одноразовое приглашение | admin + CSRF |
| DELETE | `/api/v1/admin/organizer-invites/{inviteID}` | Отозвать активное приглашение | admin + CSRF |

Body создания: `{"organizationId":"uuid","expiresInHours":168}`. Если `expiresInHours` не передан или равен 0, используется 168 часов. Допустимый диапазон — 1–720 часов. Ответ `201` содержит `data.invite` (ID, организацию, даты и статус) и `data.token`. Токен показывается ровно один раз; повторный GET возвращает только метаданные. Ответ создания имеет `Cache-Control: no-store`.

Ссылка формируется клиентом как `/organizer/register#token=<base64url-token>`. Токен размещается после `#`, поэтому браузер не передаёт его в HTTP request target, Referer или серверные access logs. Страница регистрации считывает фрагмент и удаляет его из видимой адресной строки и истории до дальнейшей навигации. Сам API никогда не принимает токен в URL path или query string.

### Public authentication endpoints

| Method | Path | Назначение | Доступ |
|---|---|---|---|
| POST | `/api/v1/auth/organizer-invites/inspect` | Проверить приглашение и показать название организации/срок действия | Public + allowed Origin + rate limit |
| POST | `/api/v1/auth/organizer-invites/accept` | Создать аккаунт организатора и сессию | Public + allowed Origin + rate limit |

Inspect body: `{"inviteToken":"..."}`. Ответ содержит только `organizationId`, `organizationName`, `expiresAt`. Accept body: `{"inviteToken":"...","fullName":"...","email":"...","password":"..."}`. Сервер нормализует email, хеширует пароль, сам назначает `role=organizer` и `organization_id` из записи приглашения, создаёт HttpOnly session cookie и возвращает User DTO. Клиент не может передать role или organizationId.

Токен — 32 случайных байта в base64url без padding. В БД хранится только SHA-256-хеш. Применяется единое сообщение `invalid_invite` для неизвестного, просроченного, уже использованного и отозванного токена, чтобы не раскрывать состояние чужой ссылки. Повторное и конкурентное погашение сериализуется блокировкой строки invite и одной транзакцией с созданием пользователя и сессии. Ошибка создания пользователя откатывает погашение.

`GET /admin/organizer-invites` возвращает статусы `active`, `used`, `expired`, `revoked`, но никогда не возвращает исходный токен или token hash. DELETE разрешён только активному неиспользованному приглашению; использованные, истёкшие и отозванные возвращают `409 invite_not_active`.

Ошибки:
| Code | HTTP | Значение |
|---|---:|---|
| invalid_invite | 422 | Приглашение не существует, истекло, уже использовано или отозвано |
| invite_not_found | 404 | Запись приглашения не существует |
| invite_not_active | 409 | Приглашение больше нельзя отозвать |


## 15. Кабинет куратора (P.05.1)

### GET /api/v1/curator/dashboard

Только пользователь с активной сессией и актуальной ролью `curator`. Endpoint возвращает кабинет текущего куратора. Идентификатор куратора берётся только из проверенной сервером сессии: клиент не передаёт curator ID или group ID.

Ответ: `200 { "data": { "curator": {...}, "statistics": {...}, "groups": [...] } }`.

- `curator`: `id`, `fullName`, `email`, `createdAt` текущего куратора.
- `statistics`: `groupCount` и `studentCount` — количество закреплённых групп и студентов; `registeredCount` — число действующих регистраций на завершённые мероприятия этих групп; `attendedCount` — число регистраций с подтверждённым посещением; `attendanceRate` — доля посещений в процентах, округлённая до одного знака после запятой.
- `groups`: только группы, связанные с текущим curator ID в `curator_group_assignments`. Для каждой группы возвращаются `id`, `name`, `studentCount`, `registeredCount`, `attendedCount`, `attendanceRate`, массив `events` и массив `students`.
- `groups[].events`: статистика по каждому завершённому одобренному мероприятию, на которое зарегистрировались студенты группы. Поля: `eventId`, `eventTitle`, `eventStartsAt`, `registeredCount`, `attendedCount`, `attendanceRate`.
- `students`: только записи с ролью `student`, чьё `student_group_id` относится к группе из назначений текущего куратора. Возвращаются только `id`, `fullName` и `createdAt`; email студентов не раскрывается.
- В статистику входят только действующие регистрации (`status=active`) на завершённые одобренные мероприятия. Отменённые регистрации, будущие мероприятия и мероприятия не в статусе `approved` исключаются. Посещение берётся из существующего поля `registrations.attended`, которое студент подтверждает после завершения мероприятия. При отсутствии регистраций процент равен 0%.

Куратор без назначенных групп получает `200`, пустой массив `groups` и нулевые значения статистики. Ответ содержит `Cache-Control: no-store`. Назначение и снятие кураторов остаётся исключительно административной операцией через `/admin/groups/{groupID}/curator`.

Доступ студентам, организаторам и администраторам запрещён (403); отсутствие/истечение сессии возвращает 401. Запрос не принимает параметры выбора куратора или групп, поэтому клиент не может запросить чужие данные.
