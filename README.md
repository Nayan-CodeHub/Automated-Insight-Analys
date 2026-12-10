# Insight Analyst

Insight Analyst is an Expo web and mobile app for importing, cleaning, analyzing, and exporting datasets. It can also turn a photo of a table into editable data. The live web app is available at [auto-insight-analys.web.app](https://auto-insight-analys.web.app). Local analysis and photo OCR run on the device; datasets and photos are not uploaded to Firebase. An optional OpenAI image-extraction retry sends the photo directly to OpenAI only after separate consent.

## Run the web app

1. Install Node.js 22.13+ (22.x), 24.3+ (24.x), or 26+.
2. From the repository root, install dependencies and start Expo:

   ```powershell
   cd mobile
   npm install
   npx expo start --web
   ```

3. Open the local URL printed by Expo. Google sign-in requires Firebase configuration; see [Firebase setup](#configure-google-sign-in-and-cloud-sync).

To type-check the app and create a production web export:

```powershell
cd mobile
npm run typecheck
npx expo export --platform web
```

## Preview and build for phones

Install **Expo Go** on Android or iOS, run `npx expo start` from `mobile`, then scan the QR code. The computer and phone should be on the same network. Expo Go can preview the app, but its native runtime does not include the OCR module, so photo scanning is unavailable there.

Native photo scanning requires a development build. For Android, install Android Studio and its Android SDK, then run `npx expo run:android`. For iOS, use macOS and run `npx expo run:ios`.

## Configure Google sign-in and cloud sync

Google sign-in is required. Only workspace preferences sync to the signed-in user's Firebase account; imported datasets and scanned photos stay on the device. Firebase Storage and Cloud Functions are not used for photo scanning. An OpenAI key is never synced.

1. Create a Firebase project, enable **Google** under Authentication providers, and create a Cloud Firestore database. A Storage bucket is not required.
2. Register web, Android (`com.techtitans.insightanalyst`), and iOS (`com.techtitans.insightanalyst`) apps in Firebase. Configure Google OAuth client IDs for the platforms you will use.
3. Copy `mobile/.env.example` to `mobile/.env` and fill in the Firebase web-app config and Google OAuth client IDs. These `EXPO_PUBLIC_` values are public client configuration, not service-account secrets. Never put a Firebase service-account key in the app.
4. Publish the per-user security rules from `mobile/firestore.rules` using the Firebase console or Firebase CLI:

   ```powershell
   cd mobile
   npx firebase-tools deploy --only firestore:rules
   ```

5. Restart Expo after editing `.env`. Add your local development host and production web domain to Firebase Authentication's authorized domains. On web, Google sign-in opens Firebase Authentication's popup flow, so allow popups for the app. On Android and iOS, sign-in uses Expo Auth Session and exchanges the Google ID token with Firebase; configure the matching OAuth client IDs for the app identifiers above.

## Photo scanning

Local photo scanning does not need an OpenAI API key, Firebase Functions, or a billing-plan upgrade.

1. Choose **Scan handwritten data**, confirm the review notice, and capture or upload one page.
2. OCR runs locally. In the web app, clear ruled tables are segmented by detected grid lines and recognized cell by cell; other layouts use OCR-position reconstruction. Tesseract.js may download its worker and English language data from a CDN on the first scan; the selected image itself stays in the browser. Native development builds use ML Kit on Android and Apple Vision on iOS.
3. If the local result needs improvement, you can separately consent to send the photo directly to OpenAI using your own API key. The AI fallback supports general tables and invoice fields/line items, and may incur OpenAI API charges. The image is not sent until you enable consent and press the retry button.
4. Review the extracted table before importing. On wide screens, the source photo and editable table appear side by side; blank cells and available low-confidence or merged-span markers are highlighted. Correct the rows before importing them into the dashboard. The optional ZIP export includes the original scan photo.

Handwriting recognition and automatic column reconstruction can be inaccurate. The native OCR wrapper does not expose per-cell confidence, so native scans can flag blank cells but cannot mark uncertain nonblank values by score. Merged spans reported by the optional AI retry are highlighted for review; the dashboard dataset does not preserve span geometry. Always check every extracted value against the source photo before relying on or sharing the export.

## Deploy the web app

The production site uses Firebase Hosting. Web sign-in uses Firebase Authentication's popup flow rather than a redirect back to the app. The configured project is `auto-insight-analys` in `mobile/.firebaserc`.

1. From the repository root, build the static web app and sign in to Firebase CLI:

   ```powershell
   cd mobile
   npx expo export --platform web
   npx firebase-tools login
   ```

2. Deploy **Hosting only**:

   ```powershell
   npx firebase-tools deploy --only hosting --project auto-insight-analys
   ```

   This command does not deploy Firestore rules or Cloud Functions. Local photo OCR does not require Firebase billing; the optional OpenAI photo retry may incur OpenAI API charges. If Firebase asks to upgrade the plan, stop and review the prompt rather than enabling billing automatically.

The primary production URL is [https://auto-insight-analys.web.app](https://auto-insight-analys.web.app). The Firebase Hosting alias is [https://auto-insight-analys.firebaseapp.com](https://auto-insight-analys.firebaseapp.com).

For Google Auth Platform branding, use the production home page and the policy pages at `/privacy.html` and `/terms.html`. Add `auto-insight-analys.firebaseapp.com` to Firebase Authentication's authorized domains, then publish the OAuth app from Google Auth Platform → Audience. Firebase Hosting has plan quotas; review Firebase's current limits before high-traffic use.

## Included features

- Import CSV, XLS, and XLSX files from the device.
- Scan a handwritten table with the camera or upload an image; local OCR replaces the active dataset and opens the dashboard editor for review.
- Export source and cleaned data as an Excel workbook; optionally include scanned source photos in a ZIP package.
- Use the included `sales_demo.csv` dataset or filter an imported dataset by date and category.
- Automatically detect numeric, categorical, and date columns.
- Switch between light and dark appearance.
- Sign in with Google using Firebase Authentication (popup on web and native OAuth on Android/iOS), and sync workspace preferences while keeping datasets on the device.
- Configure duplicate removal and numeric, categorical, and date missing-value handling.
- Review the dashboard, ML insights, data quality, data preview, and cleaning report.
- Compare the original imported or scanned data with the edited, cleaned result; edits appear only in the after-cleaning view.
- View a simplified dashboard with up to two charts highlighting date trends or category comparisons.
- Explore correlations, IQR outliers, K-means group summaries, generated findings, and the student-attendance watchlist when matching columns are present.
- Ask preset questions about the cleaned dataset.
- Share the cleaned data as a CSV.
- Optionally request an OpenAI summary or explicitly retry photo extraction with your own API key. The key is not synced to Firebase. Summaries send derived statistics, not original dataset rows; the photo retry sends the selected image directly to OpenAI after consent.
- View the app logo, creator credit, and app details from the footer on each screen.

## Project layout

- `mobile/` - Expo React Native app and on-device data analysis.
- `sample_data/` - example CSV datasets you can import into the app.
