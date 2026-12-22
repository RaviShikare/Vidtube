# VidTube (independent)
## Local chalane ke liye
    npm install
    npm start        # http://localhost:3000
## Settings
- `public/index.html` ke top par: `SIGNUP_FORM_URL` (Google Form link) aur `ADSENSE_PUB_ID` (ca-pub-...) badlein.
- Server env: `PORT`, `DATA_DIR` (videos + database yahan save hote hain), `MAX_MB` (max upload size, default 500),
  `ADSENSE_PUB_ID` (ads.txt ke liye, e.g. ca-pub-1234567890123456).
## Hosting (VPS / Render / Railway / Fly.io)
Node 18+ chalayein, `DATA_DIR` ko persistent disk par rakhein, HTTPS lagayein (camera/Live ke liye zaroori).
## AdSense
1. Apna domain site par lagayein, adsense.google.com par site add karke approval lein.
2. `ADSENSE_PUB_ID` dono jagah daalein. Ads khud dikhne lagenge, `/ads.txt` bhi server dega.
## Limits
Simple JSON database aur cookie-based pehchaan hai, chhote/medium site ke liye theek hai. Zyada traffic par Postgres + S3/Cloudflare R2 + asli login (Google Sign-In) aur live ke liye streaming server (LiveKit/Mux) lagayein.
## Email / SMS OTP setup
`cp .env.example .env` karke `.env` me Gmail SMTP (App Password) aur optional Twilio SMS ki values bharein. Bina setting ke OTP/messages Termux console me print hote hain (testing ke liye).
## Auto compress (ffmpeg)
Termux: `pkg install ffmpeg`. Video 2000 MB se badi ho to H.264 (CRF 22, visually same quality) me compress hoti hai; chhoti H.264 video sirf MP4 me copy hoti hai (quality bilkul same).
