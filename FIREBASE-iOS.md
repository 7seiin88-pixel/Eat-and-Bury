# Firebase في تطبيق الآيفون (Analytics + Crashlytics)

الكود اللي في اللعبة (`public/index.html`، آخر سكربت) جاهز. يرسل لـ Firebase:

| الحدث | متى | البيانات |
|---|---|---|
| `game_start` | بداية أي قيم (لحالك، أونلاين، مضيف أو ضيف) | `mode`, `level`, `decks`, `players`, `online` |
| `game_end` | نهاية القيم | نفسها + `result` (win / lose / tie) + `seconds` |
| `game_quit` | طلع من القيم قبل ما يخلص | نفسها + `seconds` |
| شاشة `home` / `game` | تتغير مع اللعب | |
| خاصية المستخدم `lang` | عند فتح التطبيق | ar / en |
| Crashlytics | أخطاء JavaScript (غير قاتلة، ١٥ بالأكثر لكل جلسة) + أي طيحة للتطبيق نفسه | |

الكود ما يسوي شي في المتصفح العادي، ولا في نسخة تطبيق قديمة ما فيها الإضافات، فرفعه على Render آمن قبل تحديث التطبيق.

## ١. مشروع Firebase (بحسابك في Google)

1. افتح https://console.firebase.google.com واضغط **Create a project** (سمّه مثلًا Eat and Bury). خلّ Google Analytics **مفعّل**.
2. داخل المشروع اضغط أيقونة **iOS+**.
3. **Bundle ID**: نفس `appId` في ملف `capacitor.config.json` (أو `.ts`) داخل مجلد EatAndBury-iOS، أو في Xcode تحت Signing & Capabilities.
4. اضغط **Register app** ثم **Download GoogleService-Info.plist**. باقي الخطوات في الصفحة تقدر تتخطاها.

## ٢. داخل مجلد EatAndBury-iOS على الماك (Terminal)

```bash
cd ~/Downloads/EatAndBury-iOS
npx cap --version
```

ركّب الإضافات بنفس رقم Capacitor الرئيسي (8 ← `@8`، 7 ← `@7`، 6 ← `@6`):

```bash
npm install @capacitor-firebase/analytics@8 @capacitor-firebase/crashlytics@8 firebase
```

### إذا المشروع فيه `ios/App/Podfile` (CocoaPods)

أضف هالسطر تحت `# Add your Pods here` داخل `target 'App' do` (نسخة بدون IDFA، فما يطلع للاعب سؤال التتبع):

```ruby
pod 'CapacitorFirebaseAnalytics/AnalyticsWithoutAdIdSupport', :path => '../../node_modules/@capacitor-firebase/analytics'
```

### إذا المشروع فيه `ios/App/CapApp-SPM` (Swift Package Manager)

أضف في `capacitor.config.json` (يحتاج Capacitor CLI 8.4 أو أحدث):

```json
"experimental": {
  "ios": {
    "spm": {
      "swiftToolsVersion": "6.1",
      "packageOptions": {
        "@capacitor-firebase/analytics": { "symlink": true },
        "@capacitor-firebase/crashlytics": { "symlink": true }
      },
      "packageTraits": {
        "@capacitor-firebase/analytics": ["AnalyticsWithoutAdIdSupport"]
      }
    }
  }
}
```

### الملفات

- إذا التطبيق يحمّل اللعبة من الملفات اللي داخله (مو من رابط Render)، انسخ `public/index.html` الجديد مكان القديم في مجلد الويب (`webDir` في capacitor.config).
- انسخ `GoogleService-Info.plist` إلى `ios/App/App/`.

```bash
npx cap sync ios
npx cap open ios
```

## ٣. في Xcode

1. اسحب `GoogleService-Info.plist` من Finder إلى مجلد **App** في القائمة اليسار، وعلّم **Add to targets: App**.
2. Target **App** ← **Build Settings** ← ابحث `debug information format` ← خله **DWARF with dSYM File** للكل.
3. **Build Phases** ← **+** ← **New Run Script Phase**، وخله آخر خطوة:
   - CocoaPods:
     ```
     "${PODS_ROOT}/FirebaseCrashlytics/run"
     ```
     Input Files:
     ```
     ${DWARF_DSYM_FOLDER_PATH}/${DWARF_DSYM_FILE_NAME}/Contents/Resources/DWARF/${TARGET_NAME}
     $(SRCROOT)/$(BUILT_PRODUCTS_DIR)/$(INFOPLIST_PATH)
     ```
   - Swift Package Manager:
     ```
     "${BUILD_DIR%/Build/*}/SourcePackages/checkouts/firebase-ios-sdk/Crashlytics/run"
     ```
     Input Files:
     ```
     ${DWARF_DSYM_FOLDER_PATH}/${DWARF_DSYM_FILE_NAME}
     ${DWARF_DSYM_FOLDER_PATH}/${DWARF_DSYM_FILE_NAME}/Contents/Resources/DWARF/${PRODUCT_NAME}
     ${DWARF_DSYM_FOLDER_PATH}/${DWARF_DSYM_FILE_NAME}/Contents/Info.plist
     $(TARGET_BUILD_DIR)/$(UNLOCALIZED_RESOURCES_FOLDER_PATH)/GoogleService-Info.plist
     $(TARGET_BUILD_DIR)/$(EXECUTABLE_PATH)
     ```
4. شغّل على جهازك، العب قيم، وبعد دقايق تطلع الأرقام في Firebase ← **Analytics** ← **Realtime**. للتجربة الفورية: Product ← Scheme ← Edit Scheme ← Run ← Arguments، وأضف `-FIRDebugEnabled` وافتح **DebugView**.

ما يحتاج تعديل في `AppDelegate.swift`: الإضافات تشغّل Firebase بنفسها إذا لقت الملف.

## ٤. قبل رفع النسخة الجديدة

- App Store Connect ← التطبيق ← **App Privacy**: لازم تحدّث البيانات اللي يجمعها التطبيق (مثل Product Interaction وCrash Data). Google كاتبة القائمة لكل خدمة هنا: https://firebase.google.com/docs/ios/app-store-data-collection
- صفحة الخصوصية (`public/privacy.html`) فيها سطر جديد عن Firebase.
