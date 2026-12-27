# GymBro

Telegram Mini App для личных тренировок: программы, журнал подходов, таймер отдыха и камера,
которая считает повторы прямо на телефоне. Статическая страница без сервера и сборки.

Личных данных здесь нет: тренировки хранит Telegram (CloudStorage) у каждого пользователя,
видео обрабатывается в браузере и никуда не отправляется.

## Источники

- Упражнения: [hasaneyldrm/exercises-dataset](https://github.com/hasaneyldrm/exercises-dataset), данные - MIT
- Гифки: © Gym visual, https://gymvisual.com/. В репозитории их нет, приложение показывает их из набора выше
- Поза: [MediaPipe](https://github.com/google-ai-edge/mediapipe), Apache 2.0, в `vision_bundle.mjs` отключена отправка статистики
