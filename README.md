# Insight Analyst

Insight Analyst is a native Android and iOS app for turning spreadsheets into cleaned data, visual summaries, and plain-language findings. Analysis runs on the device; uploaded rows are not sent to a server.

## Run on a phone

1. Install Node.js 22.13+ (22.x), 24.3+ (24.x), or 26+.
2. Install **Expo Go** on an Android or iOS device.
3. From this folder, run:

   ```powershell
   cd mobile
   npm install
   npx expo start
   ```

4. Scan the displayed QR code with Expo Go. The computer and phone should be on the same network.

To use an Android emulator, install Android Studio and its Android SDK, then run `npm run android` from `mobile`. Building or running an iOS simulator requires macOS; iOS devices can use Expo Go for development.

## Configure Google sign-in and cloud sync

The app requires Google sign-in. Workspace preferences sync to the signed-in user's Firebase account; imported datasets stay on the device and do not require Firebase Storage. The OpenAI API key is never synced.

1. Create a Firebase project, enable **Google** under Authentication providers, and create a Cloud Firestore database. A Storage bucket is not required.
2. Register web, Android (`com.techtitans.insightanalyst`), and iOS (`com.techtitans.insightanalyst`) apps in Firebase. Configure Google OAuth client IDs for the platforms you will use.
3. Copy `mobile/.env.example` to `mobile/.env` and fill in the Firebase web-app config and Google OAuth client IDs. These `EXPO_PUBLIC_` values are public client configuration, not service-account secrets. Never put a Firebase service-account key in the app.
4. Publish the per-user security rules from `mobile/firestore.rules` using the Firebase console or Firebase CLI:

   ```powershell
   cd mobile
   firebase deploy --only firestore:rules
   ```

5. Restart Expo after editing `.env`. Add your local development host and production web domain to Firebase Authentication's authorized domains. Web sign-in uses Firebase's redirect flow; Firebase manages its OAuth callback. Native Google sign-in requires OAuth client IDs configured for the app identifiers above.

## Included features

- Import CSV, XLS, and XLSX files from the device.
- Use the included `sales_demo.csv` dataset or filter an imported dataset by date and category.
- Automatically detect numeric, categorical, and date columns.
- Switch between light and dark appearance.
- Sign in with Google and sync workspace preferences and the current dataset through Firebase.
- Configure duplicate removal and numeric, categorical, and date missing-value handling.
- Review the dashboard, ML insights, data quality, data preview, and cleaning report.
- View a simplified dashboard with up to two charts highlighting date trends or category comparisons.
- Explore correlations, IQR outliers, K-means group summaries, generated findings, and the student-attendance watchlist when matching columns are present.
- Ask preset questions about the cleaned dataset.
- Share the cleaned data as a CSV.
- Optionally request an OpenAI summary. Only calculated statistics and findings are sent; dataset rows remain on the device.

## Project layout

- `mobile/` - Expo React Native app and on-device data analysis.
- `sample_data/` - example CSV datasets you can import into the app.
