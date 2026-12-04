# Обновление Семейного парламента до 2.0

Эта инструкция относится только к контейнеру `parliament`. Xray, Nginx и Caddy перезапускать не нужно. Во время остановки приложения семейный сайт кратковременно недоступен. Команды выполнять в существующем каталоге проекта, с тем же именем Compose-проекта, `.env`, `SESSION_SECRET` и volume. Не применять `down -v` и не запускать два экземпляра с одним файлом данных.

## Что произойдёт при запуске

Если `state.json` имеет `schemaVersion: 1`, приложение до открытия HTTP-порта проверит его, создаст рядом файл `state.json.v1-<uuid>.bak` с правами 0600, затем атомарно сохранит схему 2. Бэкап содержит исходные байты, включая активные звёзды и очередь. В версии 2 активных балансов и очереди нет. Старые записи остаются в истории.

- Назначенные события, в том числе гарантированные, сохраняют дату и результат.
- Старое открытое голосование архивируется как пропущенное с причиной перехода на новую механику; вместо него открывается подготовка. Старые голоса не определяют новый результат.
- Проведённые и пропущенные события сохраняются.
- Сессии в `sessions.json` не изменяются; существующий вход продолжит работать при тех же секретах.
- При ошибке данных, неоднозначных незавершённых неделях или невозможности создать бэкап запуск останавливается. Нельзя удалять state.json для «исправления» ошибки.

## Перед обновлением

Сохранить ID текущего работающего контейнера и образа **до сборки новой версии**:

```sh
parliament_container=$(docker compose -f compose.production.yaml ps -q parliament)
test -n "$parliament_container"
docker inspect --format '{{.Image}}' "$parliament_container"
```

Если контейнера нет, остановиться и определить существующий Compose-проект. Команды ниже предполагают, что он найден.

Сохранить прежний образ отдельным тегом (не перезаписывать его при повторной попытке):

```sh
parliament_previous_image=$(docker inspect --format '{{.Image}}' "$parliament_container")
docker image tag "$parliament_previous_image" family-parliament:before-v2
```

Сборку можно выполнить, пока старый контейнер ещё работает. На малом VPS лучше собирать образ на другой машине и доставлять готовый образ, чтобы не конкурировать с прокси за память.

```sh
docker compose -f compose.production.yaml build parliament
```

## Остановка и эксплуатационный бэкап

Остановить только семейное приложение. `docker cp` работает и с остановленным контейнером:

```sh
docker compose -f compose.production.yaml stop parliament
umask 077
parliament_backup_dir="$PWD/backups/before-v2-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$parliament_backup_dir"
docker cp "$parliament_container:/data/." "$parliament_backup_dir/"
test -s "$parliament_backup_dir/state.json"
printf '%s\n' "$parliament_backup_dir"
```

Сохранить показанный путь. Каталог содержит семейные данные и сессии, не публиковать его в Git. Дополнительно перенести бэкап за пределы VPS. Проверить, что `state.json` разбирается как JSON и имеет ожидаемую версию, не выводя содержимое в общедоступный журнал. Если любой шаг не удался, новый контейнер не запускать; старый можно вернуть через `docker start "$parliament_container"`.

## Запуск новой версии

```sh
docker compose -f compose.production.yaml up -d --no-deps parliament
docker compose -f compose.production.yaml logs --tail=80 parliament
docker compose -f compose.production.yaml exec -T parliament node -e "fetch('http://127.0.0.1:8080/health').then(async r=>{console.log(r.status,await r.text());process.exit(r.ok?0:1)})"
```

Ожидается HTTP 200 и `status: ok`. Проверить сайт в браузере: текущие планы, историю и сохранённый вход. Если миграция завершилась ошибкой, сначала изучить причину. Ошибки в исходных данных не обходить удалением файла.

Наличие встроенного `.bak` не заменяет эксплуатационный бэкап: он находится в том же volume и не защищает от удаления volume/сервера.

## Откат

Версия 1 не читает схему 2. Для отката нужны одновременно прежний образ и прежний JSON.

1. Остановить `parliament`.
2. Скопировать всю текущую `/data` в новый отдельный каталог: новые действия после обновления нужно сохранить перед восстановлением.
3. В существующем остановленном контейнере заменить **только** `/data/state.json` из выбранного бэкапа схемы 1. Сессии не откатывать без отдельной причины: иначе можно вернуть уже отозванные входы.
4. Запустить старый образ с тем же volume и переменными.

Пример после сохранения текущего состояния (подставить реальный путь бэкапа):

```sh
parliament_current=$(docker compose -f compose.production.yaml ps -aq parliament)
docker compose -f compose.production.yaml stop parliament
umask 077
parliament_v2_backup="$PWD/backups/v2-before-rollback-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$parliament_v2_backup"
docker cp "$parliament_current:/data/." "$parliament_v2_backup/"
```

Для восстановления файла с корректными правами использовать одноразовый контейнер, пока основное приложение остановлено:

```sh
docker compose -f compose.production.yaml run --rm --no-deps \
  --user root --entrypoint sh \
  -v /ABSOLUTE/PATH/TO/before-v2-backup:/backup:ro \
  parliament -c 'cp /backup/state.json /data/state.json && chown node:node /data/state.json && chmod 600 /data/state.json'
```

Создать временный Compose override:

```yaml
services:
  parliament:
    image: family-parliament:before-v2
```

Запустить его вместе с production-файлом, например:

```sh
docker compose -f compose.production.yaml -f /root/parliament-rollback.yaml \
  up -d --no-deps --no-build parliament
```

Проверить health и браузер. Не выполнять обычный `up` без override, пока нужен старый образ. Действия версии 2 после момента бэкапа отсутствуют в восстановленной версии 1; они остаются в отдельно сохранённой копии и не должны молча теряться.
