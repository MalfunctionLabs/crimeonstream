# Donate → upgrade workstation — your step-by-step

Page: https://crimeonstream.live/donate/  
Config: `website/donate/config.json` (same file in the GitHub Pages repo)

## 1) Pick a payment provider (one is enough)

**Option A — Stripe Payment Link (recommended)**  
1. Sign in at https://dashboard.stripe.com/  
2. **Product catalog → Add product**  
   - Name: `Workstation upgrade — Crime on Stream`  
   - One-time price (or several amounts: e.g. $10 / $25 / $50 / $100)  
3. Open the product → **Create payment link**  
4. Copy the link (`https://buy.stripe.com/...`)  
5. Optional: turn on **Customer email** and a thank-you redirect to `https://crimeonstream.live/donate/?thanks=1`

**Option B — Ko-fi**  
1. https://ko-fi.com/ → set up page  
2. Copy your page URL (`https://ko-fi.com/yourname`)

**Option C — PayPal Donate**  
1. PayPal → **Buttons / Donate**  
2. Copy the donate URL

## 2) Paste the link into config

Edit `donate/config.json`:

```json
{
  "enabled": true,
  "stripePaymentLink": "https://buy.stripe.com/YOUR_LINK",
  "kofiUrl": "",
  "paypalUrl": "",
  "goalUsd": 2500,
  "raisedUsd": 0,
  "goalLabel": "Dev workstation upgrade"
}
```

- Put the live URL in **one** of: `stripePaymentLink`, `kofiUrl`, `paypalUrl`  
- Set `"enabled": true`  
- Update `raisedUsd` when you want the meter to show progress (manual for now)

## 3) Publish

From the site repo (`MalfunctionLabs/crimeonstream`):

```text
git add donate/ js/donate.js
git commit -m "Enable workstation donate link"
git push origin main
```

Wait for GitHub Pages (~1 minute). Hard-refresh https://crimeonstream.live/donate/

## 4) Smoke check

1. Open `/donate/` — button should say **Donate to upgrade workstation** (not “coming online”)  
2. Click → checkout opens in a new tab  
3. Do a **$1 test** (Stripe test mode first if you can), then a real small live test  
4. Confirm funds land in your Stripe/Ko-fi/PayPal balance

## 5) Optional: show progress

After each milestone, bump `raisedUsd` in `config.json` and push. The meter fills automatically when both `goalUsd` and `raisedUsd` are set.

## Notes

- Playing / chatting stays free — this is hardware support only.  
- No card data touches crimeonstream.live (static site); Stripe/Ko-fi/PayPal host checkout.  
- Until `enabled` + a https link are set, the page stays safe (“coming online”).
