# CAMPUS — схема базы данных

Версия: 1.0  
СУБД: PostgreSQL  
Связанные документы: [Архитектура](architecture.md), [API contract](api-contract.md)

## 1. Общие правила

- MVP использует пять основных таблиц: `users`, `sessions`, `events`, `registrations`, `moderation_logs`. Дополнительные таблицы необязательных функций не проектируются.
- Первичные ключи — UUID; рекомендуемый default: `gen_random_uuid()`.
- Все системные даты — `timestamptz`; default для created_at — `now()`.
- API принимает RFC3339 с обязательным offset, отдаёт UTC RFC3339. `timestamptz` хранит момент времени, но не исходный timezone name.
- Приложение нормализует email через trim + lowercase; БД проверяет lowercase/trim.
- `updated_at` обновляется сервисом в той же транзакции, что и изменение записи.
- Физическое удаление пользователей/мероприятий через MVP API не предусмотрено. FK для бизнес-данных используют RESTRICT; sessions удаляются вместе с пользователем.
- Роли/категории/статусы задаются CHECK constraints, без дополнительных enum type.
- Межтабличные правила роли (organizer_id должен быть organizer; student_id — student; actor_user_id — допустимая роль) проверяются в service layer в транзакции и тестируются. Обычный FK не может проверить поле role другой таблицы без триггера.

## 2. Связи

```text
organizations 1 ─ N users                (organization_id)
organizations 1 ─ N organizer_invites
student_groups 1 ─ N users               (student_group_id)
users 1 ───── N sessions
users 1 ───── N events                   (organizer_id)
users 1 ───── N registrations            (student_id)
users 1 ───── N curator_group_assignments (curator_id)
student_groups 1 ─ N curator_group_assignments
events 1 ──── N registrations
events 1 ──── N moderation_logs
users 1 ───── N moderation_logs           (actor_user_id)
```

## 3. Фиксированные значения

- User roles: `student`, `organizer`, `curator`, `admin`.
- Event statuses: `draft`, `pending`, `approved`, `rejected`.
- Event categories: `educational`, `sports`, `cultural`, `career`.
- Registration statuses: `active`, `cancelled`.

## 4. users

Назначение: учетные записи и роли.

| Поле | Тип | NULL | Правило |
|---|---|:---:|---|
| id | uuid | Нет | PK |
| email | varchar(254) | Нет | lowercase/trim, UNIQUE |
| password_hash | text | Нет | Argon2id PHC hash |
| full_name | varchar(120) | Нет | Непустое отображаемое имя |
| student_group | varchar(64) | Да | Отображаемое имя; для новых student обязательно |
| student_group_id | uuid | Да | FK student_groups.id; nullable для legacy rows |
| organization_id | uuid | Да | FK organizations.id; назначается организаторам |
| role | varchar(16) | Нет | student/organizer/curator/admin; default student |
| created_at | timestamptz | Нет | default now() |
| updated_at | timestamptz | Нет | default now() |

Ограничения: PK(id); UNIQUE(email); email = lower(btrim(email)); full_name длиной 1–120 символов; role входит в фиксированный набор; student_group, если задана, имеет длину 1–64 символа после trim. Новые student обязаны передавать существующее или допустимое имя группы; миграция 000002 сохраняет legacy student rows без группы. Миграция 000003 создаёт реестр student_groups, переносит в него известные значения и заполняет student_group_id. Публичная регистрация игнорирует любые поля role и всегда создаёт student. organization_id и student_group_id остаются nullable для совместимости с legacy-аккаунтами; новые сценарии создания и назначения ролей обязаны заполнять нужные связи. Публичная регистрация принимает только существующую запись student_groups и не создаёт новые группы. organizer/admin/curator создаются только доверенной серверной процедурой или административным workflow; секреты не хранятся в исходниках.

Индексы: UNIQUE(email) уже создаёт необходимый индекс. Дополнительный role index не нужен до появления подтверждённого query pattern.

## 5. sessions

Назначение: серверные сессии. Cookie содержит случайный токен, в БД — только SHA-256 hash.

| Поле | Тип | NULL | Правило |
|---|---|:---:|---|
| id | uuid | Нет | PK |
| user_id | uuid | Нет | FK users.id ON DELETE CASCADE |
| token_hash | bytea | Нет | UNIQUE, ровно 32 байта |
| csrf_token_hash | bytea | Нет | ровно 32 байта |
| expires_at | timestamptz | Нет | Абсолютный срок истечения |
| last_seen_at | timestamptz | Нет | default now() |
| revoked_at | timestamptz | Да | NULL — не отозвана |
| created_at | timestamptz | Нет | default now() |

Активная сессия: `revoked_at IS NULL AND expires_at > now()`. Cookie token и CSRF token не логировать и не сохранять в исходном виде. Срок жизни MVP — 7 дней.

Индексы: `sessions_user_id_idx(user_id)`; частичный `sessions_active_expiry_idx(expires_at) WHERE revoked_at IS NULL`.

## 6. events

Назначение: мероприятия, принадлежащие организаторам.

| Поле | Тип | NULL | Правило |
|---|---|:---:|---|
| id | uuid | Нет | PK |
| organizer_id | uuid | Нет | FK users.id ON DELETE RESTRICT |
| title | varchar(160) | Нет | Название |
| description | text | Нет | Описание |
| category | varchar(20) | Нет | Одна из четырёх категорий |
| location | varchar(255) | Нет | Место |
| starts_at | timestamptz | Нет | Начало |
| ends_at | timestamptz | Нет | Конец |
| capacity | integer | Да | NULL — без лимита, иначе > 0 |
| status | varchar(16) | Нет | Default draft |
| created_at | timestamptz | Нет | default now() |
| updated_at | timestamptz | Нет | default now() |

Ограничения: category/status входят в фиксированные наборы; `capacity IS NULL OR capacity > 0`; `ends_at > starts_at`; organizer_id принадлежит user с role organizer (service check). Статус не принимается из обычного API create/update body. Снижение capacity ниже числа active registrations запрещено.

Индексы:

- `events_public_starts_at_idx(starts_at, id) WHERE status='approved'` — публичная афиша.
- `events_organizer_updated_at_idx(organizer_id, updated_at DESC, id)` — мероприятия владельца.
- `events_moderation_queue_idx(created_at, id) WHERE status='pending'` — очередь модерации.
- Возможный `(category, starts_at, id) WHERE status='approved'` добавляется только после проверки реальных планов EXPLAIN.

## 7. registrations

Назначение: история попыток регистрации. Для пары студент/мероприятие допускается не более одной active строки; каждая новая регистрация после отмены создаёт новую строку, cancelled записи сохраняются.

| Поле | Тип | NULL | Правило |
|---|---|:---:|---|
| id | uuid | Нет | PK |
| event_id | uuid | Нет | FK events.id ON DELETE RESTRICT |
| student_id | uuid | Нет | FK users.id ON DELETE RESTRICT |
| status | varchar(16) | Нет | active/cancelled |
| created_at | timestamptz | Нет | Время первой регистрации |
| updated_at | timestamptz | Нет | Последнее изменение |
| cancelled_at | timestamptz | Да | Заполнено при cancelled |

Ограничения: частичный UNIQUE index по (event_id, student_id) только для status=active; status только active/cancelled; согласованность статуса: active требует cancelled_at IS NULL, cancelled требует cancelled_at IS NOT NULL; student_id должен принадлежать user с role student (service check). Каждая новая попытка регистрации создаёт отдельную строку с новым created_at; отменённые строки не реактивируются и сохраняются как история.

Индексы: `registrations_student_created_at_idx(student_id, created_at DESC, id)`; частичный уникальный `registrations_one_active_per_event_student_idx(event_id, student_id) WHERE status='active'`. Этот индекс одновременно поддерживает поиск active пары и подсчёт active по event_id; отдельный active_event index не нужен.

## 8. moderation_logs

Назначение: история переходов статуса мероприятия. Запись вставляется атомарно со сменой event.status.

| Поле | Тип | NULL | Правило |
|---|---|:---:|---|
| id | uuid | Нет | PK |
| event_id | uuid | Нет | FK events.id ON DELETE RESTRICT |
| actor_user_id | uuid | Нет | FK users.id ON DELETE RESTRICT |
| actor_role | varchar(16) | Нет | Снимок organizer/admin в момент действия |
| from_status | varchar(16) | Нет | Предыдущий статус |
| to_status | varchar(16) | Нет | Новый статус |
| comment | text | Да | Причина/комментарий |
| created_at | timestamptz | Нет | default now() |

Ограничения: роли actor — organizer/admin; from/to принадлежат набору event statuses; from_status <> to_status; при переходе в rejected comment обязателен и непустой после trim. Сервис дополнительно проверяет разрешённость пары переходов и право актора. Логи не изменяются и не удаляются обычным API.

Индексы: `moderation_logs_event_created_at_idx(event_id, created_at DESC, id)`; индекс по actor добавлять только при реальном запросе истории действий пользователя.

## 9. Рекомендуемый DDL-контракт

Ниже — спецификация для будущих golang-migrate SQL migrations. В рамках P.00 DDL не выполняется и реальная БД не изменяется.

```sql
CREATE TABLE users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email varchar(254) NOT NULL,
    password_hash text NOT NULL,
    full_name varchar(120) NOT NULL,
    student_group varchar(64),
    role varchar(16) NOT NULL DEFAULT 'student',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT users_email_unique UNIQUE (email),
    CONSTRAINT users_email_normalized CHECK (email = lower(btrim(email))),
    CONSTRAINT users_full_name_length CHECK (char_length(full_name) BETWEEN 1 AND 120),
    CONSTRAINT users_student_group_length CHECK (student_group IS NULL OR char_length(btrim(student_group)) BETWEEN 1 AND 64),
    CONSTRAINT users_student_group_required CHECK (role <> 'student' OR student_group IS NOT NULL),
    CONSTRAINT users_role_allowed CHECK (role IN ('student', 'organizer', 'curator', 'admin'))
);

CREATE TABLE sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash bytea NOT NULL UNIQUE,
    csrf_token_hash bytea NOT NULL,
    expires_at timestamptz NOT NULL,
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT sessions_token_hash_length CHECK (octet_length(token_hash) = 32),
    CONSTRAINT sessions_csrf_hash_length CHECK (octet_length(csrf_token_hash) = 32),
    CONSTRAINT sessions_expiry_after_creation CHECK (expires_at > created_at)
);

CREATE TABLE events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organizer_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    title varchar(160) NOT NULL,
    description text NOT NULL,
    category varchar(20) NOT NULL,
    location varchar(255) NOT NULL,
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    capacity integer,
    status varchar(16) NOT NULL DEFAULT 'draft',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT events_category_allowed CHECK (
        category IN ('educational', 'sports', 'cultural', 'career')
    ),
    CONSTRAINT events_status_allowed CHECK (
        status IN ('draft', 'pending', 'approved', 'rejected')
    ),
    CONSTRAINT events_capacity_positive CHECK (capacity IS NULL OR capacity > 0),
    CONSTRAINT events_time_order CHECK (ends_at > starts_at)
);

CREATE TABLE registrations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id uuid NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
    student_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    status varchar(16) NOT NULL DEFAULT 'active',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    cancelled_at timestamptz,
    CONSTRAINT registrations_status_allowed CHECK (status IN ('active', 'cancelled')),
    CONSTRAINT registrations_cancelled_consistent CHECK (
        (status = 'active' AND cancelled_at IS NULL)
        OR (status = 'cancelled' AND cancelled_at IS NOT NULL)
    )
);

CREATE TABLE moderation_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id uuid NOT NULL REFERENCES events(id) ON DELETE RESTRICT,
    actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    actor_role varchar(16) NOT NULL,
    from_status varchar(16) NOT NULL,
    to_status varchar(16) NOT NULL,
    comment text,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT moderation_actor_role_allowed
        CHECK (actor_role IN ('organizer', 'admin')),
    CONSTRAINT moderation_from_status_allowed CHECK (
        from_status IN ('draft', 'pending', 'approved', 'rejected')
    ),
    CONSTRAINT moderation_to_status_allowed CHECK (
        to_status IN ('draft', 'pending', 'approved', 'rejected')
    ),
    CONSTRAINT moderation_status_changed CHECK (from_status <> to_status),
    CONSTRAINT moderation_rejection_reason_required CHECK (
        to_status <> 'rejected' OR length(btrim(coalesce(comment, ''))) > 0
    )
);

CREATE INDEX sessions_user_id_idx ON sessions(user_id);
CREATE INDEX sessions_active_expiry_idx ON sessions(expires_at)
    WHERE revoked_at IS NULL;

CREATE INDEX events_public_starts_at_idx ON events(starts_at, id)
    WHERE status = 'approved';
CREATE INDEX events_organizer_updated_at_idx
    ON events(organizer_id, updated_at DESC, id);
CREATE INDEX events_moderation_queue_idx ON events(created_at, id)
    WHERE status = 'pending';

CREATE INDEX registrations_student_created_at_idx
    ON registrations(student_id, created_at DESC, id);
CREATE UNIQUE INDEX registrations_one_active_per_event_student_idx
    ON registrations(event_id, student_id) WHERE status = 'active';

CREATE INDEX moderation_logs_event_created_at_idx
    ON moderation_logs(event_id, created_at DESC, id);
```

## 10. Транзакционные сценарии

### 10.1 Создание/повторная регистрация

Порядок действий в одной транзакции:

1. `BEGIN`.
2. `SELECT id, status, starts_at, capacity FROM events WHERE id=$1 FOR UPDATE`.
3. Проверить событие approved и `starts_at > clock_timestamp()`. Проверка выполняется после получения lock; не использовать `now()/transaction_timestamp()`, так как они фиксируются в начале транзакции и могут устареть, пока запрос ожидает блокировку.
4. Найти и при наличии заблокировать active строку регистрации по (event_id, student_id, status='active').
5. Если active строка существует — вернуть conflict; наличие только cancelled строк не препятствует новой регистрации.
6. Посчитать active registrations для event.
7. Если capacity не NULL и count >= capacity — вернуть 409.
8. INSERT новой active строки; cancelled строки не обновлять.
9. COMMIT.

Блокировка event сериализует попытки регистрации на одно мероприятие, в том числе когда active строки registration ещё нет. Частичный уникальный индекс (event_id, student_id) WHERE status='active' страхует от дубля дополнительно и позволяет сохранять любое количество cancelled строк. Подсчёт и запись нельзя выносить из транзакции.

### 10.2 Отмена регистрации

В транзакции сначала заблокировать event FOR UPDATE, затем registration. Проверить, что student_id совпадает с текущим пользователем, status active и `starts_at > clock_timestamp()` после получения блокировок. Не опираться на `now()/transaction_timestamp()` после ожидания lock. Установить status=cancelled, cancelled_at=now(), updated_at=now(). Операция использует тот же порядок блокировок, что и POST.

### 10.3 Изменение capacity

Заблокировать event, посчитать active registrations. Новое значение допускается, только если NULL или значение >= текущего количества active. Иначе 409 `capacity_below_active_registrations`.

### 10.4 Модерация/редактирование event

Любая команда, меняющая event (PATCH, submit, approve, reject и изменение capacity), сначала блокирует строку events через FOR UPDATE, затем проверяет актуальные статус/владельца/роль и выполняет обновление. Если переход статуса нужен, moderation_log вставляется в той же транзакции. Ошибка при вставке лога откатывает изменение Event. Это не позволяет админу одобрить устаревшую редакцию pending-события одновременно с PATCH организатора.

### 10.5 Единый порядок блокировок

Все транзакции, которые меняют registrations, capacity, содержимое или статус event, блокируют event первым. Если требуется блокировка registration, она берётся после event. Не вводить другой порядок блокировки для admin/organizer endpoints. Для проверки начала мероприятия после ожидания lock использовать `clock_timestamp()`.

## 11. Удаление и обслуживание

- MVP API не предоставляет физическое удаление мероприятий, регистраций, moderation logs или пользователей.
- Удаление пользователя каскадно отзывает его sessions; связанные бизнес-данные блокируют удаление через FK RESTRICT.
- Просроченные/отозванные sessions можно очищать фоновой housekeeping-задачей.
- Все миграции выполняются golang-migrate отдельно от запуска обычного API.
- Миграции не создаются и не выполняются в P.00.

## 12. Компромиссы

1. Проверка роли владельца/студента/актора выполняется сервисом; не полагаться на UUID как подтверждение роли.
2. `timestamptz` не сохраняет исходное имя timezone; отдельное поле не нужно для MVP.
3. Повторная регистрация создаёт новую active строку; cancelled попытки сохраняются как история без дополнительной таблицы.
4. moderation_logs фиксирует переход статуса, не каждое текстовое редактирование мероприятия.
5. Не добавлять дополнительные индексы без подтверждённых query patterns и проверки планов запросов.


## 13. Ролевая и организационная основа (миграция 000003)

Миграция `000003_add_role_foundation` расширяет модель ролей и добавляет организационные сущности:

- `organizations` — организации, к которым привязываются организаторы.
- `student_groups` — единый реестр учебных групп; регистр существующих значений `users.student_group` переносится без переименования.
- `users.organization_id` — nullable FK для совместимости с уже существующими организаторами; новые аккаунты, созданные по приглашению, должны получать организацию из приглашения.
- `users.student_group_id` — ссылка на запись реестра групп; существующие распознанные группы backfill-ятся автоматически.
- `curator_group_assignments` — назначение куратора на учебные группы. Один group имеет одного основного куратора, куратор может обслуживать несколько групп. Проверка ролей curator/admin выполняется в сервисном слое.
- `organizer_invites` — приглашения с хешем случайного токена, сроком действия, статусами использования и отзыва. Сами bearer-токены в БД не сохраняются.

Существующие пользователи и мероприятия не удаляются. Legacy student без указанной группы остаются без `student_group_id`, а legacy organizer могут временно оставаться без `organization_id` до назначения администратором. Публичная регистрация продолжает всегда создавать student, но принимает только существующую группу из административного реестра; сервер сам сохраняет каноническое имя и FK, не позволяя клиенту создавать новые группы.


## 15. Приглашения организаторов — P.04

`organizer_invites` is the authoritative one-time invitation ledger. The API never returns `token_hash`. On creation the server generates 32 cryptographically random bytes, encodes the token as unpadded base64url and stores only SHA-256(token) in `token_hash`. The un-hashed token is returned once in the create response and is never recoverable from the database or list endpoint.

Invitation lifecycle:
- `active`: `used_at IS NULL`, `revoked_at IS NULL`, `expires_at > now()`.
- `used`: `used_at` and `accepted_by_user_id` are both set by one transaction.
- `revoked`: `revoked_at` is set by an administrator before use.
- `expired`: expiration passed before use or revocation.

Acceptance locks the invite row with `SELECT ... FOR UPDATE`, verifies it is still active, creates the organizer with `organization_id` copied from the invite, marks the invite used and inserts the authenticated session in one PostgreSQL transaction. A repeated or concurrent redemption cannot create a second account. A failed account insert rolls back and does not consume the invitation. The same token cannot be viewed in admin list responses.

Default lifetime is 168 hours (7 days); administrator may choose 1–720 hours. The invite is revocable until used or expired.
