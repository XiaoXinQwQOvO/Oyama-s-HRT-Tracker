// 系统认证窗口独立加载，不下载应用的整套翻译。
const messages = {
    'zh-CN': { title: '通行密钥', start: '请从 HRT Tracker 应用发起验证', verify: '使用通行密钥验证', create: '添加通行密钥',
        hint: '仅在你刚从 HRT Tracker 发起验证时继续，结果会返回应用', retry: '验证未完成，你可以重试或关闭窗口返回应用', done: '请返回 HRT Tracker 继续', share: '分享图片', save: '保存图片' },
    'zh-TW': { title: '通行密鑰', start: '請從 HRT Tracker 應用程式發起驗證', verify: '使用通行密鑰驗證', create: '新增通行密鑰',
        hint: '僅在你剛從 HRT Tracker 發起驗證時繼續，結果會傳回應用程式', retry: '驗證未完成，你可以重試或關閉視窗返回應用程式', done: '請返回 HRT Tracker 繼續', share: '分享圖片', save: '儲存圖片' },
    'zh-HK': { title: '通行密鑰', start: '請喺 HRT Tracker 開始驗證', verify: '用通行密鑰驗證', create: '新增通行密鑰',
        hint: '如果你啱啱喺 HRT Tracker 開始驗證先繼續，結果會傳返應用程式', retry: '驗證未完成，你可以再試或者關閉視窗返回應用程式', done: '請返去 HRT Tracker 繼續', share: '分享圖片', save: '儲存圖片' },
    en: { title: 'Passkey', start: 'Start verification in HRT Tracker', verify: 'Verify with a passkey', create: 'Add a passkey',
        hint: 'Continue only if you started this request in HRT Tracker, which will receive the result', retry: 'Verification is incomplete. Try again or close this window to return to the app', done: 'Return to HRT Tracker to continue', share: 'Share image', save: 'Save image' },
    ja: { title: 'パスキー', start: 'HRT Tracker から認証を開始してください', verify: 'パスキーで認証', create: 'パスキーを追加',
        hint: 'HRT Tracker から認証を開始した場合のみ続けてください。結果はアプリに戻ります', retry: '認証が完了していません。再試行するか、画面を閉じてアプリに戻ってください', done: 'HRT Tracker に戻って続けてください', share: '画像を共有', save: '画像を保存' },
    ko: { title: '패스키', start: 'HRT Tracker에서 인증을 시작하세요', verify: '패스키로 인증', create: '패스키 추가',
        hint: 'HRT Tracker에서 직접 요청한 경우에만 계속하세요. 결과가 앱에 전달됩니다', retry: '인증이 완료되지 않았어요. 다시 시도하거나 창을 닫고 앱으로 돌아가세요', done: 'HRT Tracker로 돌아가 계속하세요', share: '이미지 공유', save: '이미지 저장' },
    tr: { title: 'Geçiş anahtarı', start: 'Doğrulamayı HRT Tracker üzerinden başlat', verify: 'Geçiş anahtarıyla doğrula', create: 'Geçiş anahtarı ekle',
        hint: 'Yalnızca isteği HRT Tracker üzerinden başlattıysan devam et. Sonuç uygulamaya gönderilir', retry: 'Doğrulama tamamlanmadı. Tekrar dene veya uygulamaya dönmek için pencereyi kapat', done: 'Devam etmek için HRT Tracker uygulamasına dön', share: 'Görseli paylaş', save: 'Görseli kaydet' },
    ru: { title: 'Ключ доступа', start: 'Начните проверку в HRT Tracker', verify: 'Подтвердить ключом доступа', create: 'Добавить ключ доступа',
        hint: 'Продолжайте, только если вы начали проверку в HRT Tracker. Результат получит приложение', retry: 'Проверка не завершена. Повторите попытку или закройте окно для возврата в приложение', done: 'Вернитесь в HRT Tracker, чтобы продолжить', share: 'Поделиться изображением', save: 'Сохранить изображение' },
    uk: { title: 'Ключ доступу', start: 'Почніть перевірку в HRT Tracker', verify: 'Підтвердити ключем доступу', create: 'Додати ключ доступу',
        hint: 'Продовжуйте, лише якщо ви почали перевірку в HRT Tracker. Результат отримає застосунок', retry: 'Перевірку не завершено. Спробуйте ще раз або закрийте вікно, щоб повернутися до застосунку', done: 'Поверніться до HRT Tracker, щоб продовжити', share: 'Поділитися зображенням', save: 'Зберегти зображення' },
};

export function mobileTranslation(locale: string) {
    const pack = messages[locale as keyof typeof messages] ?? messages.en;
    return (key: keyof typeof messages.en) => pack[key];
}
