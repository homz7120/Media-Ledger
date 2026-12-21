# المساهمة والتعاون في Media Ledger / Contributing

## الطريقة 1: التعاون المباشر عبر GitHub (موصى بها)
1. يرسل صاحب المستودع (`homz7120`) دعوة لصديقه من:
   **GitHub → Settings → Collaborators → Add people** (باسم حساب GitHub أو الإيميل).
2. يقبل الصديق الدعوة من إيميله أو من صفحة الإشعارات في GitHub.
3. يربط الصديق حسابه في **ChatGPT** بمستودع GitHub:
   - في ChatGPT (بوابة Codex أو إعدادات **Connected Apps / GitHub**)، يختار **Connect GitHub** ويمنح صلاحية لمستودع `homz7120/Media-Ledger`.
   - بعد ذلك يمكنه أن يطلب من ChatGPT التعديل مباشرة على فرع جديد وفتح **Pull Request** لمراجعته ودمجه في `main`.

## الطريقة 2: عبر Fork (إذا لم تكن هناك صلاحية كتابة مباشرة)
1. اضغط **Fork** على `https://github.com/homz7120/Media-Ledger`.
2. عدّل على حسابك، ثم اضغط **Contribute → Open pull request**.

## التشغيل المحلي / Local Setup
```bash
npm install
cp .env.example .env
npm run dev
```

## قبل إرسال أي Pull Request
```bash
node --check server/index.js server/cloudAuth.js server/stremio.js server/contentFilter.js
node --test src/appLogic.test.js src/schedulePlanner.test.js
npm run build
```

> **ملاحظة مهمة:** لا ترفع أبداً ملف `.env` أو أي مفاتيح API أو مجلد `data/` إلى GitHub.
