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

## Included features

- Import CSV, XLS, and XLSX files from the device.
- Use the included `sales_demo.csv` dataset or filter an imported dataset by date and category.
- Automatically detect numeric, categorical, and date columns.
- Switch between light and dark appearance.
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
