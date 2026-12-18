<div align="center">
  <img src="../../apps/web/web/public/virelo-icon-512.png" alt="" width="64" height="64" />
  <h1>Virelo</h1>
  <p><strong>Ваши видео в одной медиатеке.</strong></p>
  <p>Соберите свои видео в медиатеку и смотрите их в браузере или на собственном сервере.<br />Бесплатно, с открытым кодом. Загружать файлы в Virelo не нужно.</p>
  <p>
    <a href="https://www.npmjs.com/package/virelo"><img src="https://img.shields.io/npm/v/virelo?style=flat&amp;logo=npm&amp;logoColor=white&amp;color=cb3837" alt="Версия в npm" height="20" /></a>
    <a href="https://www.npmjs.com/package/virelo"><img src="https://img.shields.io/npm/dm/virelo?style=flat&amp;logo=npm&amp;logoColor=white&amp;color=cb3837&amp;label=npm%20downloads" alt="Скачивания в npm за месяц" height="20" /></a>
    <a href="../../LICENSE"><img src="https://img.shields.io/npm/l/virelo?style=flat&amp;color=7c3aed" alt="Лицензия AGPL-3.0-only" height="20" /></a>
    <a href="https://github.com/VireloHQ/Virelo/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/VireloHQ/Virelo/ci.yml?branch=main&amp;event=push&amp;style=flat&amp;logo=githubactions&amp;logoColor=white&amp;label=CI" alt="Статус проверок ветки main" height="20" /></a>
  </p>
  <p><a href="https://www.producthunt.com/products/virelo/launches/virelo-3">Запуск на Product Hunt: 64 балла</a> · ноябрь 2026 года</p>
  <p><strong><a href="https://app.virelo.dev/">Открыть в браузере</a> · <a href="https://virelo.dev/ru/setup">Настроить свой сервер</a></strong></p>
  <p><a href="https://virelo.dev/ru">Сайт</a> · <a href="https://virelo.dev/ru/blog">Обновления</a> · <a href="https://github.com/VireloHQ/Virelo/issues">Обратная связь</a></p>
  <p><a href="../../README.md">English</a> · <a href="ja.md">日本語</a> · <a href="zh-CN.md">简体中文</a> · <a href="ko.md">한국어</a> · <strong>Русский</strong></p>
</div>

<a href="https://app.virelo.dev/"><img src="../images/readme/library.webp" alt="Серверная медиатека Virelo с постерами фильмов и подборкой для продолжения просмотра" width="1440" /></a>

<p align="center">Пример медиатеки на своём сервере. Видео в комплект не входят. <a href="../images/readme/README.md">Источники материалов</a></p>

## Два способа начать

| | В браузере | На своём сервере |
| --- | --- | --- |
| Где хранятся видео | В папках на этом устройстве | В папках на сервере |
| Где можно смотреть | На этом устройстве | На устройствах в доверенной сети |
| Учётные записи | Не нужны | Учётные записи администратора и пользователей |
| Изображения для фильмов и сериалов | Миниатюры из ваших видео | При желании — поиск названий и постеров онлайн |

### В браузере

Установка и регистрация не нужны.

1. Откройте **[app.virelo.dev](https://app.virelo.dev/)**.
2. Нажмите «Выбрать папку», укажите папку с видео и разрешите чтение.
3. Открывайте видео из медиатеки и добавляйте их в плейлисты.

Файлы остаются на устройстве. Доступ к папкам и поддерживаемые форматы зависят от браузера. В этом режиме папка не становится доступной с других устройств. Публичная веб-версия использует локальные миниатюры. Для поиска названий и постеров в интернете нужна веб-версия с настроенным сервисом поиска.

### На своём сервере

Подойдёт Node.js 22 начиная с 22.23.4, Node.js 24 начиная с 24.22.1 или Node.js 26 начиная с 26.12.1. Откройте терминал в папке с видео и выполните:

```sh
npx virelo --here
```

На устройстве, где запущен сервер, откройте Virelo через `localhost` и создайте первую учётную запись администратора. На сервере можно делиться медиатеками, настраивать права пользователей и при необходимости загружать сведения и постеры для фильмов и сериалов. Используйте сервер в доверенной сети и не открывайте к нему прямой доступ из интернета.

Если медиатеки уже добавлены, запустите `npx virelo` без `--here`.

[Настройка сервера](https://virelo.dev/ru/setup) · [Справочник по серверу и CLI (англ.)](../../apps/server/README.md) · [Документация веб-версии (англ.)](../../apps/web/README.md)

## Возможности

- Продолжайте просмотр видео, очереди или плейлиста с места остановки.
- Ищите видео в медиатеке, добавляйте их в избранное, создавайте плейлисты и перемешивайте очередь.
- Листайте свои вертикальные ролики в разделе «Короткие видео».
- Выбирайте субтитры и звуковые дорожки, меняйте скорость воспроизведения и включайте выравнивание громкости там, где оно поддерживается.
- Переходите между страницами, не останавливая видео. Мини-плеер можно перетащить в другой угол; кнопки появляются при наведении или касании.

Язык приложения можно изменить в разделе **Настройки → Оформление и язык → Язык**. [Поддерживаемые языки и переводы (англ.)](../LOCALIZATION.md)

<img src="../images/readme/player.webp" alt="Virelo воспроизводит Sintel; видны шкала прогресса, очередь, громкость и кнопка полноэкранного режима" width="1440" />

<p align="center">Пример воспроизведения: <a href="https://durian.blender.org/">Sintel</a>, © Blender Foundation · <a href="https://creativecommons.org/licenses/by/3.0/">CC BY 3.0</a></p>

## Ошибки и предложения

Если что-то не работает, [сообщите об ошибке](https://github.com/VireloHQ/Virelo/issues). Есть идея для новой функции? [Предложите её в обсуждениях](https://github.com/VireloHQ/Virelo/discussions). Если Virelo вам пригодился, [поставьте звезду репозиторию](https://github.com/VireloHQ/Virelo/stargazers), чтобы не потерять его.

<details>
<summary><strong>Разработка</strong></summary>

Используйте Node.js 22.23.4, 24.22.1 или 26.12.1 либо более свежую версию той же ветки. В корне репозитория выполните:

```sh
npm ci
npm run check
```

Для отдельной сборки веб-версии выполните `npm run build -w apps/web`, для сборки серверной — `npm run build -w apps/server`.

[Структура репозитория](../workspace.md) · [Как внести вклад](../../CONTRIBUTING.md) · [Выпуск версий](../releasing.md) (на английском)

</details>

---

Плеер и сервер Virelo распространяются под лицензией [AGPL-3.0-only](../../LICENSE). На сторонний код и изображения действуют их собственные лицензии; см. [источники материалов на скриншотах](../images/readme/README.md). [Официальный сайт](https://virelo.dev/ru) поддерживается отдельно. У веб-версии и серверной версии независимые хранилища, права доступа и графики выпуска.
