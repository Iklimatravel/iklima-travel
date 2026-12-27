// Тексты бота. Узбекские строки должен вычитать носитель языка до публичного запуска.
export const T = {
  ru: {
    test: '⚠️ Это тестовый бот. Не вводите настоящие личные данные.',
    hi: 'Здравствуйте! Я ИИ-ассистент IKLIMA TRAVEL. Помогу собрать заявку на тур, а цену и места подтвердит менеджер.\n\nНапишите своими словами, куда и когда хотите поехать, или отвечайте кнопками.',
    dest: 'Куда хотите поехать?', dates: 'Когда планируете поездку и на сколько ночей?', people: 'Кто едет? Если есть дети, укажите возраст.',
    budget: 'Какой примерно бюджет на всех?', phone: 'Оставьте телефон для связи или продолжим здесь, в Telegram.',
    skip: 'Пропустить', notsure: 'Пока не знаю', p1: '1 взрослый', p2: '2 взрослых', p2c1: '2 взрослых + 1 ребёнок', p2c2: '2 взрослых + 2 детей',
    age: 'Сколько лет детям?', share: '📱 Отправить мой номер', tgonly: 'Пишите мне в Telegram', soon: 'В ближайшие 2 недели', nextm: 'В следующем месяце',
    check: 'Проверьте заявку:', f_dest: 'Направление', f_dates: 'Даты', f_departure: 'Вылет из', f_people: 'Туристы', f_budget: 'Бюджет', f_wish: 'Пожелания', f_tour: 'Тур', f_phone: 'Телефон',
    consent: 'Нажимая «Отправить», вы соглашаетесь, что IKLIMA TRAVEL обработает эти данные, чтобы подобрать тур и связаться с вами.',
    send: '✅ Отправить', edit: '✏️ Изменить', what: 'Что изменить?', accepted: 'Заявка принята, номер {no}. Менеджер свяжется с вами.', dup: 'Такая заявка уже есть, номер {no}. Менеджер свяжется с вами.',
    again: 'Новая заявка', human: '👤 Менеджер', called: 'Передал менеджеру, номер обращения {no}. Можно и сразу написать: @{m}',
    offers: 'Из каталога от {d}. Наличие и итоговую цену подтвердит менеджер:', want: 'Хочу: {n}', none: 'Готовых предложений по этому направлению сейчас нет, менеджер подберёт.',
    media: 'Я принимаю только текст. Фото, документы и голосовые, пожалуйста, не отправляйте.', wait: 'Сообщение сохранено, отвечу чуть позже.', added: 'Передал менеджеру вместе с заявкой {no}.', ok: 'Понял.', noprice: 'Точную цену и наличие мест подтвердит менеджер.', nophone: 'Не похоже на номер телефона. Пример: +998 90 123 45 67', nothing: 'Заявка пока пустая. Напишите хотя бы направление.', deleted: 'Черновик удалён.'
  },
  uz: {
    test: '⚠️ Bu sinov boti. Haqiqiy shaxsiy maʼlumotlarni kiritmang.',
    hi: 'Assalomu alaykum! Men IKLIMA TRAVEL sun’iy intellekt yordamchisiman. Tur uchun ariza tuzishga yordam beraman, narx va joylarni menejer tasdiqlaydi.\n\nQayerga va qachon bormoqchi ekaningizni o‘z so‘zlaringiz bilan yozing yoki tugmalardan foydalaning.',
    dest: 'Qayerga bormoqchisiz?', dates: 'Qachon va necha kechaga bormoqchisiz?', people: 'Kimlar boradi? Bolalar bo‘lsa, yoshini yozing.',
    budget: 'Hamma uchun taxminiy byudjet qancha?', phone: 'Bog‘lanish uchun telefon raqamingizni qoldiring yoki shu yerda, Telegramda davom etamiz.',
    skip: 'O‘tkazib yuborish', notsure: 'Hali bilmayman', p1: '1 kattalar', p2: '2 kattalar', p2c1: '2 kattalar + 1 bola', p2c2: '2 kattalar + 2 bola',
    age: 'Bolalar necha yoshda?', share: '📱 Raqamimni yuborish', tgonly: 'Telegramda yozing', soon: 'Yaqin 2 haftada', nextm: 'Keyingi oyda',
    check: 'Arizani tekshiring:', f_dest: 'Yo‘nalish', f_dates: 'Sanalar', f_departure: 'Uchish shahri', f_people: 'Sayohatchilar', f_budget: 'Byudjet', f_wish: 'Istaklar', f_tour: 'Tur', f_phone: 'Telefon',
    consent: '«Yuborish» tugmasini bosib, IKLIMA TRAVEL tur tanlash va siz bilan bog‘lanish uchun ushbu maʼlumotlarni qayta ishlashiga rozilik bildirasiz.',
    send: '✅ Yuborish', edit: '✏️ O‘zgartirish', what: 'Nimani o‘zgartiramiz?', accepted: 'Ariza qabul qilindi, raqami {no}. Menejer siz bilan bog‘lanadi.', dup: 'Bunday ariza allaqachon bor, raqami {no}. Menejer siz bilan bog‘lanadi.',
    again: 'Yangi ariza', human: '👤 Menejer', called: 'Menejerga yetkazdim, murojaat raqami {no}. Darhol yozishingiz ham mumkin: @{m}',
    offers: '{d} sanasidagi katalogdan. Joylar va yakuniy narxni menejer tasdiqlaydi:', want: 'Tanlayman: {n}', none: 'Hozir bu yo‘nalish bo‘yicha tayyor takliflar yo‘q, menejer tanlab beradi.',
    media: 'Men faqat matn qabul qilaman. Iltimos, rasm, hujjat va ovozli xabar yubormang.', wait: 'Xabaringiz saqlandi, birozdan keyin javob beraman.', added: 'Menejerga {no}-ariza bilan birga yetkazdim.', ok: 'Tushundim.', noprice: 'Aniq narx va joylar borligini menejer tasdiqlaydi.', nophone: 'Bu telefon raqamiga o‘xshamaydi. Namuna: +998 90 123 45 67', nothing: 'Ariza hozircha bo‘sh. Hech bo‘lmasa yo‘nalishni yozing.', deleted: 'Qoralama o‘chirildi.'
  },
  en: {
    test: '⚠️ This is a test bot. Please do not enter real personal data.',
    hi: 'Hello! I am the IKLIMA TRAVEL AI assistant. I will help you put together a tour request; a manager confirms prices and availability.\n\nTell me in your own words where and when you want to go, or use the buttons.',
    dest: 'Where would you like to go?', dates: 'When are you planning to travel, and for how many nights?', people: 'Who is travelling? If there are children, please add their ages.',
    budget: 'What is your approximate total budget?', phone: 'Leave a phone number, or we can continue here in Telegram.',
    skip: 'Skip', notsure: 'Not sure yet', p1: '1 adult', p2: '2 adults', p2c1: '2 adults + 1 child', p2c2: '2 adults + 2 children',
    age: 'How old are the children?', share: '📱 Share my number', tgonly: 'Message me on Telegram', soon: 'Within 2 weeks', nextm: 'Next month',
    check: 'Please check your request:', f_dest: 'Destination', f_dates: 'Dates', f_departure: 'Departure from', f_people: 'Travellers', f_budget: 'Budget', f_wish: 'Wishes', f_tour: 'Tour', f_phone: 'Phone',
    consent: 'By pressing “Send” you agree that IKLIMA TRAVEL will process this data to find a tour and contact you.',
    send: '✅ Send', edit: '✏️ Edit', what: 'What would you like to change?', accepted: 'Request received, number {no}. A manager will contact you.', dup: 'We already have this request, number {no}. A manager will contact you.',
    again: 'New request', human: '👤 Manager', called: 'I have passed this to a manager, reference {no}. You can also write directly: @{m}',
    offers: 'From our catalogue of {d}. A manager confirms availability and the final price:', want: 'I want: {n}', none: 'There are no ready offers for this destination right now; a manager will find options.',
    media: 'I can only read text. Please do not send photos, documents or voice messages.', wait: 'Your message is saved, I will reply a little later.', added: 'Passed to the manager together with request {no}.', ok: 'Got it.', noprice: 'A manager will confirm the exact price and availability.', nophone: 'That does not look like a phone number. Example: +998 90 123 45 67', nothing: 'The request is still empty. Please tell me at least the destination.', deleted: 'Draft deleted.'
  }
};
export const tr = (lang, k, v = {}) => (T[lang] || T.ru)[k].replace(/\{(\w+)\}/g, (_, x) => v[x] ?? '');
export function guessLang(text, fallback = 'ru') {
  const s = String(text ?? '').toLowerCase();
  if (/[ўқғҳ]/.test(s)) return 'uz';
  if (/[а-яё]/.test(s)) return 'ru';
  if (/(o[‘'ʻ’`]|g[‘'ʻ’`]|\b(salom|assalomu|qayer|qachon|kerak|bormoqchi|narx|kishi|kecha|menga|uchun|bilan|yanvar|fevral|mart|dam olish|oila)\w*)/.test(s)) return 'uz';
  if (/\b(hello|hi|want|need|we|the|for|trip|tour|to|how|what|people|adults?)\b/.test(s)) return 'en';
  return fallback;
}
