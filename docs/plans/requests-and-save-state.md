# Plan · Requests apart from orders, and Save only when something changed

Asked by Jasurbek on 14 December 2026 (with screenshots of /orders and the menu board):

- "These are not orders but requests: when a request arrives our call center calls them and places an order once we
  get the payment."
- "If there is nothing to save, Save buttons should be disabled."

No schema change, no migration: a request is still an `orders` row with `status = 'request'`; accepting it is the
existing accept action.

## 1. Requests get their own page

- Sidebar, group "Продажи / Sales / Savdo": a new row **Requests** (Заявки / Arizalar) above Orders, with the warm
  count badge of new requests (the count Orders carries today moves to it). Route `/requests`, same roles as
  orders.
- `/requests` lists `status = 'request'` rows: newest first, name, phone (tel: link), program / level, days, start,
  total, source, age ("2 h ago"). Each row opens the request's detail page (today's `/orders/[id]`), where the
  existing actions apply (call notes, accept = create the order once paid, cancel). A short line under the search
  says what a request is.
- `/orders` shows only real orders: the "Requests" tab goes; "All" and every count exclude requests; the help line
  about requests goes. `/orders?status=request` redirects to `/requests`.
- The overview's "New requests" tile and the Telegram/new-order alerts that link to the orders list link to
  `/requests`. A request's detail page breadcrumb / back link goes to Requests; an accepted order's to Orders.
- Copy in uz, ru and en.

## 2. Save buttons follow unsaved changes

- One kit primitive: `useDirtyForm(formRef)` (client) snapshots the form's serialised fields after mount and on every
  successful save, compares on `input` / `change`, and returns `dirty`. `SaveButton` (kit) is disabled while
  `!dirty || pending`, with `aria-disabled` and a tooltip-free look (the kit's disabled button style). Fields
  controlled outside the DOM form (custom pickers) call `markDirty()`.
- Applied to every admin form whose primary action saves an existing thing (settings, programs and levels prices,
  promotions edit, dishes / tech cards edit, ingredients, equipment, purchases edit, team, the menu board's
  "Save day"). Create forms ("Add …") stay enabled: an empty create form shows its validation instead.
- Leaving a page with unsaved changes is out of scope here.

## Slices

1. Save-state primitive and its use across admin forms (menu board's Save day only once the thread working on
   `menu/**` has pushed).
2. Requests page, sidebar row and the orders page without requests.
