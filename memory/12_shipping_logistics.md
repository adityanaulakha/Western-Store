# 12 — Shipping & Logistics Architecture (Shiprocket)

## Overview
The Western Store uses **Shiprocket** for automated courier shipping calculation, serviceability checks, tracking, and order fulfillment.

---

## Key Modules & Files

| File | Purpose |
|------|---------|
| `backend/src/services/shiprocket.ts` | Core Shiprocket client, token auth cache, dynamic pickup fetch, serviceability & order creation |
| `backend/src/index.ts` | Endpoints: `/api/shipping/calculate-rates`, `/api/shipping/check-delivery`, `/api/shipping/track/:awb`, auto-capture on paid order |
| `frontend/src/utils/customerProfile.ts` | Customer address book (`localStorage`), address deduplication, PIN code lookup |
| `frontend/src/pages/CheckoutPage.tsx` | Dynamic shipping calculation, address selection / creation, PIN auto-fill |
| `frontend/src/components/DeliveryEstimator.tsx` | PDP delivery date & courier availability check |

---

## 1. Dynamic Pickup Location Detection
- Previously hardcoded as `'Primary'`.
- Now uses `getActivePickupLocation()` which queries Shiprocket external API:
  `GET /settings/company/pickup`
- Finds the active primary warehouse (currently `pickup_location: "warehouse"` in Kurukshetra, PIN: 136118).
- Caches the response for 15 minutes in memory to minimize external API roundtrips.
- Falls back to `SHIPROCKET_PICKUP_LOCATION` or `'warehouse'` if API is unreachable.

---

## 2. Dynamic City / State Postal Lookup
- Integrated Indian postal directory: `https://api.postalpincode.in/pincode/{PIN}`
- Used across:
  - Frontend: `lookupPincode()` in `frontend/src/utils/customerProfile.ts`
  - Backend: `lookupPincode()` in `backend/src/services/shiprocket.ts`
- When a customer inputs a 6-digit PIN code, City and State fields automatically populate, eliminating customer typos and courier rejection.

---

## 3. Real-Time Shipping Rates & Checkout Calculation
- **Endpoint**: `POST /api/shipping/calculate-rates`
  - Takes `{ deliveryPincode, weightInKg, cartTotal }`
  - Calls Shiprocket `/courier/serviceability`
  - Dynamically picks the cheapest active courier partner rate (e.g. DTDC, Blue Dart, Delhivery)
  - Returns `shippingFee`, `estimatedDeliveryDate`, `estimatedDays`
- **Cashfree Total**:
  - `finalOrderTotal = subtotal + shippingFee`
  - Sent to Cashfree (`order_amount`) and recorded in Supabase `orders.total_amount`
  - Breakdown stored inside `shipping_address` JSONB (`subtotal`, `shipping_fee`, etc.)

---

## 4. Automatic Order Capture in Shiprocket
- Triggered server-side inside `POST /api/payments/verify` and `POST /api/payments/webhook` as soon as order status transitions to `Paid`.
- Function: `captureOrderInShiprocket(orderRow)`
- Automatically checks `status_history` to prevent duplicate order generation in Shiprocket.
- Submits:
  - Validated 10-digit customer phone
  - Validated 6-digit delivery PIN
  - Resolved City & State
  - Dynamic pickup location
  - Item details with dimensions and weight
- On success: saves `shiprocketOrderId` and `shiprocketShipmentId` into `orders.status_history`.

---

## 5. Saved Address Management
- Addresses are stored locally in customer session (`tws_addresses_{userId}` and `tws_saved_addresses`).
- Stored automatically upon completing an order in `OrderConfirmationPage.tsx`.
- At checkout (`CheckoutPage.tsx`), customers with saved addresses see:
  - 1-click address selector cards
  - Option to choose an existing address or enter a new one
  - Default address pre-selected
