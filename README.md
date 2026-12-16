# Новогодний портал — адвент-календарь

Статический сайт с авторизацией Google и общей базой данных Firebase. Прогресс, ответы, ачивки и рейтинг хранятся в Cloud Firestore; загруженные изображения — в Firebase Storage. `localStorage` используется только как локальный кеш для конкретного UID, а не как источник общего рейтинга.

## Структура

- `index.html` — календарь и интерфейс.
- `firebase-config.js` — параметры веб-приложения Firebase и список администраторов.
- `firebase-adapter.js` — авторизация Google, Firestore и Storage.
- `firestore.rules`, `storage.rules` — правила безопасности.
- `firebase.json` — конфигурация Firebase CLI / Hosting.
- `.github/workflows/pages.yml` — публикация на GitHub Pages.

## 1. Создать Firebase-проект

1. Создайте проект в [Firebase Console](https://console.firebase.google.com/).
2. В Project settings → Your apps добавьте Web app и скопируйте конфигурацию.
3. Включите Authentication → Sign-in method → Google.
4. В Authentication → Settings → Authorized domains добавьте домен публикации (например, `YOURNAME.github.io`) и, если используется, собственный домен.
5. Создайте Cloud Firestore database в production mode.
6. Включите Storage.
7. В `firebase-config.js` заполните `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`.
8. Укажите корпоративный домен в `allowedEmailDomain` и email администраторов в `adminEmails`.

## 2. Настроить права

В `firestore.rules` и `storage.rules` замените `admin@company.ru` на тот же список администраторов, что указан в `firebase-config.js`. Если администраторов несколько, перечислите их через запятую в массиве.

Правила дают:
- всем вошедшим сотрудникам чтение рейтинга и профилей;
- каждому сотруднику запись только собственного прогресса и собственных ответов;
- администратору управление списком сотрудников и проверка ответов;
- владельцу ответа доступ к своим ответам и изображениям.

Опубликуйте правила из корня проекта:
```bash
npm install -g firebase-tools
firebase login
firebase use --add
firebase deploy --only firestore:rules,storage
```

## 3. Опубликовать через GitHub Pages

1. Создайте пустой GitHub-репозиторий.
2. Загрузите в него все файлы проекта из этой папки.
3. В GitHub откройте Settings → Pages и выберите источник GitHub Actions.
4. Workflow `.github/workflows/pages.yml` опубликует сайт при push в ветку `main`.
5. Добавьте опубликованный домен в Firebase Authentication → Authorized domains.

Команды для первой загрузки:
```bash
git init
git add .
git commit -m "Initial New Year portal"
git branch -M main
git remote add origin https://github.com/YOURNAME/YOUR-REPOSITORY.git
git push -u origin main
```

## 4. Публикация через Firebase Hosting (альтернатива)

Можно опубликовать сайт на Firebase Hosting:
```bash
npm install -g firebase-tools
firebase login
firebase use --add
firebase deploy
```
После публикации добавьте `YOUR_PROJECT_ID.web.app` в Authorized domains.

## Где хранятся данные

| Данные | Хранилище |
|---|---|
| Баллы, выполненные задания, ответы квизов, игры, ачивки | `players/{uid}` в Firestore |
| Профиль участника | `profiles/{uid}` |
| Список сотрудников и отделов | `roster/list` |
| Отправленные творческие задания | `subs/{uid}` |
| Решения проверяющего | `reviews/{uid}` |
| Фотографии | Firebase Storage `submissions/{uid}/...` |

**Важно:** рейтинг строится из коллекции `players` Firestore и обновляется в реальном времени. Для сохранения между браузерами и устройствами пользователь должен входить в один и тот же корпоративный Google-аккаунт.

## Перед запуском

- Не публикуйте Firebase Admin SDK private key или service account JSON в репозитории. В браузерном приложении используется только публичная Web App config; безопасность обеспечивают Firebase Security Rules.
- Ограничьте Google Sign-In корпоративным доменом через `allowedEmailDomain`.
- Список администраторов должен совпадать в `firebase-config.js`, `firestore.rules` и `storage.rules`.
- Firebase config содержит публичные идентификаторы клиентского приложения, но не является секретом. Не добавляйте серверные ключи.
- Проверьте авторизацию двумя разными аккаунтами: один пользователь не должен иметь возможности менять чужие баллы.
