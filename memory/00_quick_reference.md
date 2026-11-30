# ⚡ Quick Reference Cheatsheet

The single-page reference for the most commonly needed info.

---

## 🚀 Dev Servers

```bash
# Frontend → http://localhost:5173
cd frontend && npm run dev

# Backend → http://localhost:4000
cd backend && npm run dev

# After editing backend/.env — force reload:
touch backend/src/index.ts
```

---

## 🔑 Admin Login

| | Value |
|-|-------|
| Local | `http://localhost:5173/admin/login` |
| Prod | `https://www.thewesternstore.in/admin/login` |
| Email | `admin@thewesternstore.com` |
| Password | `admin123` |

---

## 🌐 Production

| | URL |
|-|-----|
| Storefront | `https://www.thewesternstore.in` |
| Backend | `https://the-western-store.onrender.com` |
| ImageKit | `https://ik.imagekit.io/89dmpbgrm` |

Git remotes: `origin` (thewesternstore), `western` (adityanaulakha), `yr-it` (YR-IT — Render deploy source).

---

## 🏥 Backend Health Check

```bash
curl http://localhost:4000/api/health
# or: curl https://the-western-store.onrender.com/api/health
# Good: { "status": "ok", "jwt": { "configured": true }, "supabase": { "configured": true }, "imagekit": { ... } }
```

---

## 📂 Key Files

| File | Purpose |
|------|---------|
| `frontend/src/context/StoreContext.tsx` | ALL global state |
| `frontend/src/types.ts` | ALL TypeScript types |
| `frontend/src/data/mockData.ts` | STORE_INFO + initial data |
| `frontend/src/App.tsx` | Routes + layout |
| `frontend/src/components/HeroCarousel.tsx` | Hero banner |
| `frontend/src/components/AdminPanel.tsx` | CMS (huge, ~2357 lines) |
| `backend/src/index.ts` | Entire backend (~1062 lines) |
| `backend/.env` | All secrets |

---

## 🌐 Third-Party Services

| Service | Dashboard URL | Notes |
|---------|--------------|-------|
| Supabase | https://supabase.com/dashboard | Project `ghdrlqzcdmysnpmlkeju` |
| ImageKit | https://imagekit.io/dashboard | Account `89dmpbgrm`; uploads via `POST /api/imagekit/upload` |
| Cashfree | https://merchant.cashfree.com | `cashfree-pg` + Cashfree.js v3 |

---

## 🎨 Brand Colors

| Name | Hex |
|------|-----|
| Primary Red | `#721B29` |
| Dark Red | `#52131D` |
| Gold Accent | `#E6C280` |
| Dark Background | `#1C1717` |
| Page Background | `#FDFBF7` |
| Text Dark | `#242120` |
| Text Light | `#736B63` |

---

## 💳 Checkout & Ordering Rules
- **Pure Cashfree Checkout:** Orders are placed through Cashfree (Cards, UPI, NetBanking).
- **Dynamic Real-Time Shipping:** Live courier shipping rates calculated via Shiprocket API based on parcel weight and delivery PIN code; added directly to payable total.
- **Pincode Auto-Resolution:** 6-digit Indian PIN codes automatically populate City and State via postal lookup (no manual entry required).
- **Saved Address Selector:** Repeat buyers can select from saved delivery addresses or enter a new address at checkout.
- **PDP Action Buttons:** Strictly **only "Buy Now"** and **"Add to Shopping Bag / Cart"** buttons on Product Detail Pages.
- **Admin Catalog:** Products and categories mutations use authenticated Express backend endpoints (`POST/PUT/DELETE /api/admin/products`, `POST/PUT/DELETE /api/admin/categories`) with service_role access to bypass client anon RLS restrictions.

---

## 📞 Store Contact

| | |
|-|-|
| Phone / WhatsApp | +91 97295 15288 |
| Email | thewesternstorekkr@gmail.com |
| Instagram | @the_western_store_kkr |
| Address | Opp. Hotel Pearl Marc, Railway Road, Kurukshetra — 136118 |
