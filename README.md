# CAMPUS

CAMPUS — веб-приложение «Афиша колледжа»: студенты просматривают одобренные мероприятия и регистрируются на них, организаторы управляют своими мероприятиями, администраторы проводят модерацию.

## Локальный запуск

### Требования

- Docker Engine с поддержкой Docker Compose v2 (команда docker compose).
- Свободные локальные порты 8081, 8080 и 5432 либо другие значения в .env.

### Настройка окружения

Из корня репозитория:

~~~bash
cp .env.example .env
~~~

Откройте .env и замените DB_PASSWORD случайным значением. Удобно сгенерировать hex-пароль:

~~~bash
openssl rand -hex 32
~~~

Не используйте пароль из .env.example и не добавляйте настоящий файл .env в Git. Если порт PostgreSQL на компьютере занят, измените только POSTGRES_HOST_PORT (например, на 55432). Внутри Docker-сети PostgreSQL по-прежнему доступен backend на порту 5432.

FRONTEND_ORIGINS должен в точности совпадать с origin в адресной строке браузера. При изменении FRONTEND_HOST_PORT обновите его, например на http://localhost:8082.

### Запуск

~~~bash
docker compose config --quiet
docker compose up --build -d
docker compose ps
~~~

Откройте frontend: http://localhost:8081.

Backend доступен локально на http://localhost:8080; API использует префикс /api/v1. Frontend отправляет API-запросы через same-origin reverse proxy, поэтому для обычной работы браузера отдельная настройка CORS на клиенте не нужна.

Просмотр логов:

~~~bash
docker compose logs -f
docker compose logs -f backend
~~~

Остановка без удаления данных PostgreSQL:

~~~bash
docker compose down
~~~

Удаление вместе с базой данных (необратимо):

~~~bash
docker compose down --volumes
~~~

## Миграции и healthcheck

При первом запуске Compose ожидает готовности PostgreSQL, запускает одноразовый сервис migrate, применяющий все миграции из backend/migrations, и только после успешного завершения запускает backend. Данные PostgreSQL сохраняются в volume campus_postgres_data.

При обновлении backend с новыми миграциями выполните:

~~~bash
docker compose up --build -d
docker compose ps
~~~

Повторное применение миграций допустимо: golang-migrate сообщает об отсутствии новых миграций без ошибки. Для ручного запуска миграций остановите backend, выполните docker compose run --rm migrate, затем запустите backend снова.

Проверки доступности:

- Backend liveness: http://localhost:8080/health/live
- Backend readiness (включая подключение к PostgreSQL): http://localhost:8080/health/ready
- Frontend healthcheck: HTTP / внутри контейнера frontend.

В Compose не добавляются Redis или другие необязательные сервисы. Публикуемые порты привязаны к 127.0.0.1, а backend и frontend запускаются не от root. Данная конфигурация предназначена для локальной разработки, а не для прямой публикации в интернет.

## Создание первого администратора или организатора

Пользователь с привилегированной ролью создаётся только существующей командой cmd/create-user. Сначала убедитесь, что стек запущен. Пример для администратора в Bash:

~~~bash
read -rsp "Admin password: " CAMPUS_CREATE_USER_PASSWORD
printf '\n'
export CAMPUS_CREATE_USER_PASSWORD
export CAMPUS_CREATE_USER_ROLE=admin
export CAMPUS_CREATE_USER_EMAIL=admin@example.edu
export CAMPUS_CREATE_USER_FULL_NAME="CAMPUS Administrator"
docker compose exec -T --env CAMPUS_CREATE_USER_ROLE --env CAMPUS_CREATE_USER_EMAIL --env CAMPUS_CREATE_USER_FULL_NAME --env CAMPUS_CREATE_USER_PASSWORD backend /app/create-user
unset CAMPUS_CREATE_USER_PASSWORD
~~~

Для организатора повторите команду, установив CAMPUS_CREATE_USER_ROLE=organizer и другой email. Для предварительного создания куратора допускается CAMPUS_CREATE_USER_ROLE=curator; до назначения учебных групп его статистический доступ будет пустым. Используйте уникальный пароль; не храните его в README, исходном коде, Docker-образах или Git. Администратор создаёт организации и учебные группы через admin API, назначает кураторов и привязывает существующих организаторов к организациям. Публичная регистрация студента предлагает только группы из административного реестра; создание student выполняется через форму регистрации.

## Проверки разработки

Backend (из каталога backend):

~~~bash
go vet ./...
go test ./...
~~~

Интеграционные тесты используют отдельную одноразовую PostgreSQL-базу через CAMPUS_TEST_DATABASE_URL. Не указывайте URL рабочей или локальной базы с нужными данными.

Frontend (из каталога frontend):

~~~bash
npm ci
npm run typecheck
npm run lint
npm test
npm run build
~~~

Проверка инфраструктуры из корня:

~~~bash
docker compose config --quiet
docker compose build
docker compose up -d
docker compose ps
~~~

CI выполняет backend-тесты с PostgreSQL, go vet, frontend typecheck/lint/tests/build, а также собирает и запускает весь Docker Compose стек с проверкой healthcheck, публичного API через frontend и повторного запуска миграций.


### Приглашения организаторов

В кабинете администратора доступен блок выпуска приглашений. Администратор выбирает организацию и срок действия, после чего получает одноразовую ссылку `/organizer/register#token=…`. Передавайте её только предназначенному организатору: токен показывается один раз, в базе хранится только его SHA-256-хеш. Ссылка действует 7 дней по умолчанию (можно задать от 1 до 30 дней), после использования, отзыва или истечения срока становится недействительной.
