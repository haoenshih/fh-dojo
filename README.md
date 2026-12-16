# FH 道館賽（第一版）
獨立 Next.js 16 / Supabase / Vercel 專案。繁體中文、手機與桌面介面。沒有任何預購系統的程式或資料。解壓縮後用 VS Code 開啟 **fh-dojo** 資料夾（內含 package.json）。

## 1. 本機試用（不用先設定資料庫）
1. Windows 檔案總管解壓縮 ZIP。
2. VS Code → 檔案 → 開啟資料夾 → 選 fh-dojo。
3. 上方「終端機 → 新增終端機」，確認下方 PowerShell 路徑末端為 fh-dojo。
4. 依序執行：
   ```powershell
   npm install
   npm run dev
   ```
5. 開啟瀏覽器 http://localhost:3000。若 3000 已被舊專案使用，請看終端機實際顯示的 Local 網址。不需資料庫即可看到唯讀示範。Ctrl+C 停止開發伺服器。

## 2. 建立 Supabase（必須全新專案）
1. https://supabase.com/dashboard → New project，名稱填 fh-dojo。選接近台灣的區域，資料庫密碼自己保管。
2. 左欄 SQL Editor → New query。用 VS Code 打開 supabase/schema.sql，Ctrl+A、Ctrl+C，貼到 SQL Editor，點 Run。只在新的專案執行一次。看到 Success 即可；不要在鼎美專案執行。
3. 左欄 Project Settings → API Keys（或連線 Connect 畫面），取得 Project URL 和 publishable key（舊版 anon key 亦可）。
4. 在 VS Code 檔案總管新增檔案 .env.local（與 package.json 同一層），填：
   ```
   NEXT_PUBLIC_SUPABASE_URL=https://你的專案代碼.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=你的publishable或anon_key
   ```
   絕對不要貼 service_role、secret key、資料庫密碼或 Google Client Secret。公開 key 透過 RLS 控管權限。存檔 Ctrl+S，停止並重新啟動 npm run dev。
5. 網站顯示「雲端連線」，資料為空屬正常。

## 3. Google 登入
1. Google Cloud Console https://console.cloud.google.com/ 建立獨立專案。
2. Google Auth Platform（或 APIs & Services → OAuth consent screen），設定應用程式名稱 FH道館賽、支援信箱、開發者聯絡信箱；選 External，如仍 Testing，新增自己的 Google 帳號為 test user。
3. Clients（或 Credentials → Create Credentials → OAuth client ID）→ Web application。
4. Supabase Dashboard → Authentication → Sign In / Providers → Google，啟用。畫面上的 Callback URL 複製到 Google OAuth Client 的 Authorized redirect URIs，通常是 https://你的專案代碼.supabase.co/auth/v1/callback。不要手打錯。
5. 將 Google OAuth Client ID、Client Secret 貼在 Supabase 的 Google Provider 欄位並 Save。Client Secret 不能放入 Git 或 .env.local。
6. Supabase Authentication → URL Configuration：本機測試時 Site URL 為 http://localhost:3000；Redirect URLs 新增實際本機網址（也可以加 http://localhost:3000/）。若使用 3001，改成實際埠號。
7. 開啟 FH 網站，點 Google 登入。第一次登入會自動建立玩家資料。如果是測試模式，只允許 Google Cloud 測試帳號，正式上線前依 Google Auth Platform 指示調整發布及驗證要求。
8. 登入成功後，在個人中心可更改顯示名稱；不會公開玩家 Google 信箱。

## 4. 建立總管理員（只需做一次）
登入網站後到 Supabase → Authentication → Users，找自己的 Google 信箱，複製 User UID（不是 Email）。另開 SQL Editor，新查詢執行（請替換 UID）：
```sql
insert into public.staff(user_id, role)
values ('你的User UID', 'owner');
```
重新整理網頁即可顯示管理後台。勿授權給陌生帳號。後續店家管理員及裁判需先 Google 登入建立玩家，總管理員在後台選取該玩家及指定店家、角色。驗證其他店家工作人員不能修改此店的賽事。

## 5. 實際舉辦一場測試賽
1. 總管理員新增道館（名稱、地區、地址）。
2. 建立賽事，指定賽制、上限、報名費、場地數量、勝分、瑞士輪數或循環組數。本文時間皆台灣時區。
3. 用不同 Google 帳號報名（測試 Google 帳號先加入 test users），玩家可自行取消直到開賽。
4. 管理員在賽務工作台報到，至少 2 人報到，未報到者不列入抽籤。
5. 點「開賽・抽籤」，再點「產生第一輪」。
6. 每個台號最前面的待賽場次可由裁判同時操作。輸入雙方分數，點「更新」顯示即時比分，達勝分後點「送出」並確認。
7. 當輪所有對戰都完成後，由管理員產生下一輪／結算。
8. 觀眾在即時賽況查看每輪對戰；投影按鈕切換大字模式，若要整個瀏覽器全螢幕按 F11。
9. 單淘汰如有開啟復活券，店家可為某玩家發券。完成整輪後、生成下一輪之前，按「復活」讓本輪落敗且持券者回歸；每位最多復活一次。不可用於其他賽制。
10. 總管理員可設定付費會員效期，並建立付費會員限定比賽。此版本只登記費用，收款與核對由店家在站外處理，沒有信用卡、退款、金流或自動續訂。
11. 戰隊與好友提供建立、申請、邀請、審核。尚無團體賽賽制或邀請隊友聯合報名。
12. 全站積分：每場正式對戰勝利 +3，輪空不計。相同積分以淨分、得分排序，仍相同時依識別碼穩定排序。尚無跨賽季 Elo、戰隊積分或官方排名制度。

## 6. GitHub 存放程式
1. 建立獨立 private repository，例如 fh-dojo（不勾選 Add README，保持空倉庫）。
2. 在 VS Code 終端機（須安裝 Git，且已登入 GitHub）：
   ```powershell
   git init
   git add .
   git commit -m "FH dojo initial version"
   git branch -M main
   git remote add origin https://github.com/你的帳號/fh-dojo.git
   git push -u origin main
   ```
   若 Git 要求設定名稱/信箱，按照錯誤提示設定本人 Git 資訊。確認 .env.local 沒有進 Git（.gitignore 已設定）；不要提交私鑰。
3. GitHub 顯示 package.json 與 app/supabase 等目錄即完成。

## 7. Vercel 部署
1. https://vercel.com/dashboard → Add New → Project。連結 GitHub，選 fh-dojo Import。
2. Framework Preset：Next.js；Root Directory 為 package.json 所在資料夾（若 Git 根目錄就是 fh-dojo，保留預設）。
3. Environment Variables 加兩個和本機 .env.local 同名的公開環境變數，不含多餘引號。
4. 選擇符合實際商業用途之 Vercel 方案；Hobby 方案不可用於商業用途。若屬店家營業賽事，請核對方案規範。
5. Deploy；成功後取得 https://你的專案.vercel.app。這只是示意，使用 Vercel 實際生成的網址。
6. Supabase → Authentication → URL Configuration 將 Site URL 改為正式網址，Redirect URLs 加入正式網址（及尾斜線）；保留 localhost 測試網址。Google OAuth Authorized redirect URIs 仍設定 Supabase 的 Callback URL，而不是 Vercel 網址。若 Google 設定要求 Authorized JavaScript origins，可加入正式站點的 origin。
7. 正式網址做 Google 登入、報名、角色權限、對戰及手機投影測試。環境變數若有修改，Vercel 需重新部署。

## 8. 測試及目前限制
```powershell
npm test
npm run test:db
npm run build
```
- 單淘汰及雙淘汰（勝部／敗部平行輪次，總決賽必要時重置）可運作，並支援奇數輪空。不是固定正式協會的完整雙敗種子交叉表。
- 循環賽隨機分組、組內每兩人一次、各組排名；沒有跨組決賽淘汰賽。
- 瑞士制設定輪數，依積分排序、盡量避開重賽及重複輪空，非完整 FIDE 配對規範。
- 賽事資料與比分可即時更新，並有 8 秒輪詢備援；此版本採小型聯賽前端分頁讀取，正式大量玩家前需做伺服器端統計、限流、效能壓測及 RLS 安全複查。
- 比分提交有交易、操作者紀錄及重複送出阻擋；裁判一旦確認正式比分不可由前台修改。暫未提供更正比分或回溯輪次功能。
- 店家管理員負責自己賽事抽籤及結算，前端產生配對、SQL 驗證權限、輪次、參賽資格及重複選手。若需要禁止授權管理員手動竄改賽制配對，需將完整配對演算法移到伺服器驗證。此版不保證正式賽制合規。
- 程式已在本機完成 Next.js build 與 Node 賽制測試，資料庫以 PGlite PostgreSQL 相容環境驗證核心 SQL 流程；實際 Supabase Google OAuth 與 Vercel 部署尚待你的專案與帳號設定後驗證。
- 本網站是自行設計的 FH 道館賽，不複製參考站的商標、原始碼或介面。
