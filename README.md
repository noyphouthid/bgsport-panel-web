This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Overdue order report

`/reports/order-alerts` is available from the reports menu and `/order-alerts`.
It shows eight spreadsheet columns for overdue orders, sorted by days overdue,
with BG/factory code search, urgent/normal filters, inclusive production/delivery
date ranges and minimum/maximum overdue days. Select individual rows or use the
header checkbox to select/deselect all rows matching the current filters. Excel
exports only selected rows matching those filters, with numbering starting at
one; hidden selections are preserved but excluded from the download. Clearing
filters preserves selection; refreshing data clears it. Export is disabled for
empty selections or invalid ranges. Quantities include free shirts. Dates and overdue days use the
Laos calendar date captured when refreshing. Orders due today or later, received
from the factory, completed, closed or shipped are excluded using the shared
order-alert rules. Deposit rows are paginated to avoid truncating large reports.
No database migration is required.

Run `node --test tests/order-alert-report.test.mjs tests/order-alerts.test.mjs tests/report-query.test.mjs tests/user-permissions.test.mjs`.
With the local dev server running, use
`node scripts/verify-browser-order-alert-report.mjs /path/to/playwright/index.mjs`
to check the table, Excel contents/types, filters, mobile layout and error/empty
states against mocked backend data without production writes.

## Sign-in audit log

Apply `supabase/migrations/20261113_create_login_audit.sql` in the Supabase SQL
Editor, then `20261114_login_events_location.sql`. Every sign-in attempt on
`/login` is recorded with the IP address, browser and OS. City/region/country
come from Netlify's `x-nf-geo` header, and ipinfo.io adds the ISP (cached per IP
for 30 days, 2.5 s timeout). Set `IPINFO_TOKEN` in Netlify's environment
variables (free at ipinfo.io) to avoid the anonymous rate limit. IP locations
are city-level only. Clicking sign-in also asks the browser for GPS location;
refusing does not block sign-in, and the answer (map link with accuracy, or
refused / no answer) is attached to the event once the browser responds.
Browsers cannot reveal a computer's real name, so each browser gets a random
device key in localStorage; a superadmin names it (e.g. "ຄອມແຄັດເຊຍ 1") on
`/users/login-history` (ປະຫວັດການເຂົ້າລະບົບ, linked from ຈັດການຜູ້ໃຊ້). Rows are
flagged when an account signs in from a device or IP it has never used before.
Clearing site data or a private window shows up as a new device. Failed
attempts are reported by the browser and capped at 30 per IP per 10 minutes.
The tables are only reachable through the superadmin API routes.

Run `node --test tests/login-audit.test.mjs tests/user-permissions.test.mjs`.

## Shop details on quotations

Apply `supabase/migrations/20261112_create_shop_settings.sql` in the Supabase SQL
Editor before uploading images. `/settings/shop` (ຂໍ້ມູນຮ້ານ) edits the shop name,
phone, address, logo and QR shown on quotation previews and prints. Without the
migration, quotations keep rendering the default shop details and no QR. Details
are not snapshotted, so older quotations show the current values. Logo and QR are
stored in the public `shop-branding` bucket.

## Internal quotation and production document settings

Apply `supabase/migrations/20261104_create_internal_document_options.sql` after
the existing document/queue migrations, then apply
`supabase/migrations/20261105_create_production_collar_types.sql` before deploying.
The application API keys cannot apply schema migrations.

Settings includes `/settings/collars` (ລາຍການຄໍເສື້ອບວກເພີ່ມ),
`/settings/production-collars` (ເພີ່ມຄໍເສື້ອ) and `/settings/work-categories`.
These manage `internal_collar_types` and `internal_work_categories`, independently
of storefront categories and collar posts. Add or edit names, collar surcharges,
sort order and active status. Codes remain fixed; disable a used choice to keep
it off new documents while preserving saved documents. Superadmins and managers
can manage the choices by default; employee access overrides are enforced in RLS.

The production collar page manages `internal_production_collar_types`, seeded
with the fourteen existing construction styles. Each mockup/design in the
factory deposit form uses these choices independently of billing surcharges.
Production items store both the collar code and its selected label. Reopening,
production previews, printing, CSV export and the send-to-factory preview retain
custom codes and saved labels even after an option is renamed or disabled.

Quotation and factory deposit forms use these choices and save the selected
labels and collar unit price. Saved documents retain their original price and
labels after a master edit. Quotation previews, printing and conversion into a
deposit/order retain those snapshots. Existing documents keep their former
20,000 LAK collar charge. Regular order editing also preserves imported prices.

Verify with `node scripts/verify-internal-document-options.mjs /path/to/pglite/dist/index.js`
and, with the local development server running,
`node scripts/verify-browser-internal-document-options.mjs /path/to/playwright/test.mjs`.
Both use isolated fixtures without production writes.

## COD profit recognition

Apply `supabase/migrations/20261106_cod_profit_recognition.sql` after the COD
receipt migration (`20261103`) and the existing monthly closing migration.
The application API keys cannot apply schema migrations.

Orders with COD recognize their full sales margin only after every canonical
COD item has a receipt from `/shipments/cod`. Recognition uses the latest receipt
timestamp, with calendar months interpreted in `Asia/Vientiane`. For example,
an October shipment received in November belongs to November's profit. Split
shipments wait for all COD receipts, and linked request/note snapshots count
once. Non-COD orders retain their shipment-completion recognition date.

The database maintains `orders.profit_recognized_at`, `has_transport_cod` and
`cod_pending_count` when sources or receipts change. Receipt confirmation and
profit recognition commit together; retries retain the original recognition
date. Existing receipts backfill their recorded receipt time. Delivery timestamps,
order balances and payment transactions are unchanged.

Dashboard totals and graphs, sales/profit reports (including exports),
income/expense profit and monthly closings share this date. Alternate sales date
filters still report zero profit for unpaid COD or profit recognized in another
month. Month closing calculates a fresh database snapshot rather than trusting
cached client totals. Existing closed snapshots remain as recorded; reopen and
close them again to apply the new basis. The closing page identifies old snapshots.

Verify with `node --test tests/profit-recognition.test.mjs tests/report-query.test.mjs`,
`node scripts/verify-cod-profit-recognition.mjs /path/to/pglite/dist/index.js` and,
with the local server running,
`node scripts/verify-browser-cod-profit.mjs /path/to/playwright/test.mjs`.
Database and browser checks use isolated fixtures without production writes.

## COD receipts

Apply `20261102_add_transport_cod.sql`, then
`supabase/migrations/20261103_create_transport_cod_receipts.sql` in the existing
Supabase SQL Editor before deploying. Application API keys cannot apply schema
migrations.

`/shipments/cod` lists all COD shipments, with search, pending/received filters,
totals across every page, and receipt confirmation. Linked delivery requests and
transport notes count once; standalone notes and requests without notes are
included. Confirmation records the authenticated employee, database timestamp,
and confirmed amount. Retries return the existing receipt. Receipted amounts and
source links cannot be edited or deleted through existing shipment/note flows.
This records transport receipt acknowledgements separately from order payment
transactions and does not alter order balances. Access follows `/shipments/cod`,
then `/shipments`, then the employee's role.

Verify with `node scripts/verify-transport-cod-receipts.mjs /path/to/pglite/dist/index.js`
and, with the local dev server running,
`node scripts/verify-browser-cod-receipts.mjs /path/to/playwright/test.mjs`.
Both use isolated fixtures without production writes.

## Payroll closing cancellations

Apply `supabase/migrations/20261201_cancel_payroll_run_employee.sql` after
`20261015_create_payroll_month_history.sql` through Supabase SQL Editor or the
database migration runner before using cancellation. Application API keys cannot
install this migration. Existing payroll loading and editing remain compatible
before it is applied; cancellation shows the required migration if unavailable.

`/payroll/monthly-close` provides a confirmed, per-employee cancellation action
in closed months. It appends a revision with the cancellation actor and timestamp,
retains the employee's original amounts for audit, and excludes that pay from the
latest payroll report and income/expense totals. Earlier revisions remain intact.
Other employees retain their frozen pay and original payment date. A fully
cancelled month stays closed with zero payable totals. The employee is excluded
from that month's draft so reopening/reclosing cannot silently restore their pay;
their employee template and other months are unchanged.

Apply `supabase/migrations/20261201_reclose_payroll_on_date.sql` after the
cancellation migration to enable **ປິດຍອດໃໝ່** on cancelled rows. Both the
monthly close button and the per-employee reclose button open a payment-date
dialog before saving. Choose **ວັນທີຊຳລະ**, review the employee count and net
amount, and confirm. Cancel or Escape leaves the payroll unchanged; pending
saves disable submission and dismissal, and failures retain the selected date.
The date starts blank and confirmation stays disabled until a date is chosen;
the explicit today shortcut uses the Laos calendar date.
A cancelled employee can be closed again directly, including from a fully
cancelled month. Their original frozen pay becomes payable again in a new
revision, on the selected payment date. Other employees keep their amounts,
status and individual payment dates.
The month stays closed, and the old cancellation remains available in history.

Payroll reports, payslips, print/PDF, Excel, and income/expense reports use each
employee's payment date. Historical entries without their own date inherit the
original run's payment date. New cancellation/reclose revisions preserve that
date for other employees, so restoring one person does not shift anyone else's
expenses. Actual closing/reclosing timestamps remain audit records. Normal
monthly closing keeps using the existing three-argument closing RPC and needs
no new migration for its payment-date dialog.

Apply `supabase/migrations/20261201_recover_payroll_month.sql` to recover a
cancelled month that has already been reopened. Cancelled draft rows remain
visible, and the main close button opens the payment picker even when there
are zero active employees. The dialog lists eligible cancelled employees to
restore; all are initially selected only when no employee remains active.
Selected draft employees are restored and the month is closed atomically on
the chosen payment date, with a new immutable revision. Unselected inactive
employees, templates and other months stay unchanged. The RPC checks both
the reviewed draft and latest revision, and a failed closing rolls back the
entire recovery. Previously cancelled/reopened records stay excluded from
expenses until the recovery is explicitly confirmed and saved.

Cancellation uses the existing financial-role/access checks, serializes with
save/close/reopen, and rejects stale revisions and repeat cancellations. Verify
with `node --test tests/payroll.test.mjs tests/payroll-history.test.mjs tests/payroll-expenses.test.mjs`,
`node scripts/verify-payroll-history.mjs /path/to/pglite/dist/index.js`, and
`node scripts/verify-browser-payroll-monthly-close.mjs /path/to/playwright/test.mjs`.
SQL and browser checks use isolated/mock data without production writes.

## Factory import report

`/reports/factory-imports` shows how many orders each employee imported and which
ones, for payroll. It uses the same records as `/factory-receipts/orders`:
employees come from the receipt's `received_by` name and periods from `received_at`
in local time. Canceled imports drop out because their receipt items are deleted.
An order counts once, for its earliest receipt. Names differing only by spacing or
letter case are merged, but other spellings stay separate because `received_by` is
free text. The Excel file has summary and order sheets. Access defaults to
superadmin, manager and accountant. No database migration is required.

Run `node --test tests/factory-import-report.test.mjs tests/user-permissions.test.mjs`.
With the local dev server running, use
`node scripts/verify-browser-factory-imports.mjs /path/to/playwright/index.mjs`.

## Shipped orders report

`/reports/shipped-orders` shows how many orders each employee shipped, which ones,
and how much they collected. It uses the same records as `/shipments/orders`:
employees come from `shipment_records.shipped_by` and periods from `shipped_at` in
local time. An order shipped on several QR labels counts once, for its earliest
shipment, while money collected on every label is added up. Canceled shipments drop
out because their records are deleted. Names differing only by spacing or letter
case are merged. The Excel file has summary and order sheets. Access defaults to
superadmin, manager and accountant. No database migration is required.

Run `node --test tests/shipped-order-report.test.mjs tests/user-permissions.test.mjs`.

## Employee page permissions

`/users/permissions` includes the sidebar pages and the static work pages reached
through buttons/tabs, with search by Lao name, URL or group and an access preview.
Sidebar links live in `lib/app-navigation.ts`; adding a link there automatically
adds its permission option. Register non-sidebar work pages in
`ADDITIONAL_ACCESS_ITEMS` in `lib/user-permissions.ts`. Detail URLs with IDs use
their parent page's permission; `/reports/sale-admin` redirects to `/reports/admin-sales`.

An inherited child permission uses the nearest saved parent decision, then the
role default. Explicit child decisions override the parent. Existing role locks
still apply and appear disabled in the editor. No database migration is required.
Run `node --test tests/user-permissions.test.mjs tests/staff-access.test.mjs` to
check page coverage, inheritance, new menu entries and staff access.
With the local dev server running, run
`node scripts/verify-browser-user-permissions.mjs /path/to/playwright/index.mjs`
to verify search, preview, mocked save/reload and mobile layout without production writes.

## Shipment attachment galleries

Apply `supabase/migrations/20261031_add_shipment_attachment_galleries.sql` in the
existing project's Supabase SQL Editor before deploying this panel update. The
available application API keys cannot apply schema migrations. The migration adds
`transfer_slips` and `handoff_photos` arrays and preserves existing attachments.

`/shipments` supports multiple images, repeated selections/camera captures,
individual removal before submission, and PDF slips. Attachments remain available
when no new payment is collected. All saved files appear on approvals and order
editing pages; original single-file fields mirror the first attachment for
compatibility. Missing columns stop saving before uploads or database writes.

Validation: `node scripts/verify-shipment-media.mjs /path/to/pglite/dist/index.js`
and, with the local dev server running,
`node scripts/verify-browser-shipment-media.mjs /path/to/playwright/index.mjs`.
Both use isolated fixtures and make no production writes.

## BG SPORT STORE publishing

### Storefront tracking and collar styles (2026-10-19)

The customer tracking screen now lives at
`https://bg-sport-store.famousmaple1.chatgpt.site/track/`. Deploy this panel to
redirect `/track` (including an optional `?q=`), the root page and the login-page
tracking link. Set `NEXT_PUBLIC_STOREFRONT_URL` before building to use a different
HTTPS storefront origin. Keep `/api/public/order-tracking` and its design-image
API running here: the shop Worker uses these existing APIs without panel login.
Production currently uses `https://bgsportaccounting.com` as the ERP API origin.

Public tracking responses include `shopReceived` and `shopShipped`, derived from
shop receipt/production-completion and customer-delivery/closure records. Factory
QC or factory shipping flags do not set these shop milestones. The storefront uses
them to confirm its final production step without duplicating the shop workflow.
Validate with `node --test tests/public-order-progress.test.mjs`.

Tracking also returns `orderImageUrls`: the saved primary order photo, images from
the matching `order-media/order-image/{order_code}` folder, and production mockups
from the newest linked active deposit. Galleries are deduplicated and limited to
20 images. Only raster images from this project's public order-image and
factory-production-mockups locations are included. Payment slips, documents and
private deposit fields are not selected. Listing failures retain available saved
photos. No migration or re-upload is required. Validate with
`node --test tests/public-order-photos.test.mjs`.

`GET /api/public/order-tracking/delivery-dates` supplies storefront customer delivery
commitments from **factory-deposit-orders → ກຳນົດສົ່ງລູກຄ້າ**
(`factory_deposit_orders.delivery_date`). It accepts up to 20 exact order UUIDs in
`orders` and 20 exact factory bills in `bills`, as comma-separated lists. Only
submitted, approved and converted deposits are eligible. The server returns only
order/bill links and delivery dates, without contacts, financial data or notes.
Dates are read on each request with no caching; no migration is required. A missing
customer date stays unset rather than using payment, rush or factory deadlines.
Validate with `node --test tests/public-customer-delivery-dates.test.mjs`.

Apply **only** `supabase/migrations/20261019_create_storefront_collars.sql` in the
existing Supabase SQL Editor after `20261016_create_storefront_posts.sql`.
Then deploy the panel to enable `/shirt-catalog/collars`: upload photos, choose
normal collars or extra-charge collars, enter a positive surcharge in LAK/shirt,
and publish. The storefront `/collars/` page filters both groups. Existing
review/fabric posts, permissions and media protections remain in place. This
catalog does not change order-entry collar pricing. Tracking needs no migration.

Verify the migration with `node scripts/verify-storefront-collars.mjs /path/to/pglite/dist/index.js`
and admin/public flows with `node scripts/verify-browser-storefront-posts.mjs /path/to/playwright/test.mjs`.

### Existing catalog setup

The independent storefront lives in `../bgsport-store-web` and shares this project's
Supabase database and media. Apply `supabase/migrations/20261012_create_shirt_catalog.sql`
once in the existing database, then manage posts at `/shirt-catalog`.
Existing gallery images have an “ເພີ່ມໃສ່ໜ້າຮ້ານ” link to create a catalog entry.
Library posts automatically use the queue's order code (for example `RK26-10048`);
their code is read-only. Images from the same order can be grouped in one entry.
Directly uploaded designs have a manually editable code. This behavior needs no
additional database migration.
Admins/managers can publish by default; additional staff/designers need the
`/shirt-catalog` access permission. Prices appear only in the storefront's Store page.
Public reads use `storefront_catalog`; drafts, media metadata and customer/order data
are excluded. Shared source images cannot be deleted until removed from catalog entries.

### Store text, promotions, and batch publishing

Apply `supabase/migrations/20261013_storefront_management.sql` after the original
catalog migration. It adds caption/slogan fields, shop text settings, promotion
CRUD, the public `storefront_content` RPC, and atomic bulk publishing. The current
production database already has the original catalog migration; apply only the new
migration for this update. The available app API keys cannot apply schema migrations.

At `/shirt-catalog`, use **ຂໍ້ຄວາມຮ້ານ** for Lao/English shop names, slogans, and
home/about copy; empty text retains the storefront default. Use
**ສະໄລດ໌ໂປຣໂມຊັນ** to create, edit, order, publish, or delete promotional slides.
Upload a promotion image or select an existing library image. Draft promotions are
private. Published slides advance every six seconds, with arrows, dots, pause,
keyboard, and touch controls; reduced-motion preferences disable initial autoplay.

**ເລືອກຈາກຄັງເປັນກຸ່ມ** selects images across orders and groups them by order code.
Review each group's name, category, and channel before publishing. Existing entries
keep their descriptions, captions, slogans, prices, and images; selected media is
added without duplication, with a limit of 12 images per design. The entire batch
rolls back if any entry is invalid. List checkboxes support bulk publish, hide, and
delete; category checkboxes filter multiple categories. Deleting a post or promotion
keeps its source image in the library. Both catalog and promotion references protect
shared storage objects against deletion.

### Customer-photo reviews and fabric posts

Apply only `supabase/migrations/20261016_create_storefront_posts.sql` after
`20261013_storefront_management.sql`, then deploy the updated panel. This migration
is independent of the multiple-category-tag migration. App API keys cannot apply
schema migrations; run the SQL in the existing project's Supabase SQL Editor.

Use `/shirt-catalog/reviews` for **ລີວິວສິນຄ້າຈິງ** and
`/shirt-catalog/fabrics` for **ລາຍການຜ້າ**. Both pages are linked in the sidebar
and catalog navigation and inherit the catalog's access/edit permission. Upload
up to 12 JPG/PNG/WebP photos per post (15 MB per source), order photos to select the
cover, add Lao/English titles and details, choose display order, and save as a draft
or publish. Published posts require at least one photo. Each page supports title
search, published/draft filters, pagination, editing, hiding and deletion.

The storefront's `/reviews/` and `/fabrics/` use the narrow `storefront_posts_feed`
RPC with kind, search and pagination. The public feed omits drafts, original file
names and storage metadata. A gallery shows each post's photos and translated
details; absent English text falls back to Lao. No example customer reviews or
fabric claims are seeded. Post deletion keeps source images; linked photos remain
protected by the existing storage cleanup policies while any post uses them.
The existing `/fabric` pricing settings are managed independently.

### Multiple shirt category tags

Apply only `supabase/migrations/20261016_add_shirt_catalog_category_tags.sql` after
the category migration below, then deploy the panel. A design can select multiple
**Tag ປະເພດເສື້ອ**, for example Teamwear + Polo, in both the individual form and
batch publisher. Existing designs retain their category. Admin and public
Catalog/Store filters match any assigned tag, while each design appears once in
the full list. Cards and details display all selected category names.

The migration updates the public RPC and atomic batch publisher, validates all
category memberships with foreign keys, and prevents deleting secondary categories
that are in use. Existing clients that send only `category` remain compatible and
preserve secondary tags. Deploying the storefront before the migration is safe;
it also accepts the old single-category public response. Apply the migration using
Supabase SQL Editor; app API keys cannot execute database schema changes.

### Manage work categories

Apply `supabase/migrations/20261014_create_storefront_categories.sql` after the
storefront management migration. `/shirt-catalog` now has a **ປະເພດງານ** tab:
create categories with a stable slug, Lao/English names, a preset icon, and display
order. Edit names/icons/order and delete unused categories. Foreign keys prevent
deleting categories used by any design, including drafts; reassign those designs
before deletion. Existing five categories and design assignments are preserved.

Single design forms, batch publishing, admin filters, storefront category cards,
and Catalog/Store filters all use the managed category list. The public content
RPC exposes only display fields. Old databases keep the original five categories
until this migration is applied. Category writes share the catalog's edit permission.

Rebuild/deploy the panel separately from the Sites storefront after the migration.

The isolated PostgreSQL checks can be run with a locally installed PGlite module:
`node scripts/verify-shirt-catalog.mjs /path/to/@electric-sql/pglite/dist/index.js`.

## Delivery marketing analysis

Apply `supabase/migrations/20261016_add_order_work_category.sql` before enabling
the updated order creation/conversion flows. The available application API keys
cannot run schema migrations. The migration adds a nullable `orders.work_category`
with the seven requested shirt uses plus Other; it preserves every existing order
as unclassified and is safe to run again.

New orders require a category, and both factory-deposit conversion flows ask for
one before creating the order. Existing orders can be classified at their edit page;
legacy orders can still be edited without assigning a category. These categories
are independent of the order code TYPE and storefront design categories.
Excel imports accept an optional `work_category` column containing a category
code or its exact Lao display name. Invalid values fail preview validation;
older spreadsheets without the column retain existing categories on upsert.

The report also includes an interactive Laos map with all 18 province-level areas,
Lao labels, density colors, province rankings, selected-province work categories,
zoom controls, province filter drill-down and standalone SVG export. It follows
the same date, destination and category filters as the report. Customers are
distinct normalized order phone/WhatsApp contacts per destination province;
repeat orders do not add customers. A contact with deliveries in multiple
provinces is counted in each destination but once in the nationwide total.
Missing/invalid contacts remain order counts and are explicitly shown separately.
Province aliases are normalized for reporting without changing stored addresses;
unknown or ambiguous locations are kept visible outside the map.
This map requires no additional migration or external map API key. Geometry
source and license are documented in `lib/maps/SOURCES.md`.

`/reports/customer-delivery` uses the recorded transport district/province.
Store pickup is grouped under Vientiane Capital without inventing a district.
Transport requests require both destination fields when saved. No village field
or separate customer residential address is introduced.

The report includes destination/category filters, a choice of delivery or order
date filtering, and a current-year shortcut. Marketing tables count delivered
orders once, use the latest delivered request per order in the selected report,
and group work categories by **order month**. Shirt counts include free shirts;
sales use the order's net total, which can include pants, rather than money
collected at handoff. These are order counts, not unique customer counts.
Unknown locations/categories stay visible. XLSX analysis exports contain province,
district and monthly-category sheets; regular XLSX/PDF/print exports include
destination and category. The report paginates shipment requests and batches
order lookups, and keeps reading older databases without the category column.

Run `node --test tests/delivery-marketing.test.mjs tests/report-query.test.mjs`.
Map and contact aggregation checks: `node --test tests/customer-province-map.test.mjs`.
Validate the migration in isolated PostgreSQL with
`node scripts/verify-delivery-marketing.mjs /path/to/@electric-sql/pglite/dist/index.js`.
With the development server running, mocked browser checks can be run using
`node scripts/verify-browser-delivery-marketing.mjs /path/to/playwright/index.mjs`.

## Carrier branch directories

`/shipments` and `/shipments/transport-note` share a searchable branch picker for
[HAL Express](https://halexpress.la/branch),
[Anousith Express](https://app.anousith.express/branches), and
[Unitel Logistic](https://unilogistic.besgroup.vn/lo/offices). Selecting a branch fills
its name, district and canonical province into the existing address fields and
bill preview. A bill uses one selected carrier; legacy records with multiple
carriers remain intact until the operator explicitly chooses a carrier. Switching
carriers clears the previous address. Existing saved addresses are never replaced
just because the directory loads. Mixay and unlisted branches allow manual entry.

The authenticated `/api/transport-branches?provider=hal|anousith|unitel` route
loads all three carriers from `public.shipping_branches` using the server
service-role client, filtering by `company` (`HAL`, `ANOUSITH`, or `UNITEL`) and
`is_active = true`. It paginates the whole
directory in stable ID order, validates row counts and duplicate source IDs,
and returns no partial list if any page fails. There are no calls or fallbacks to
carrier branch APIs, including when the table is missing or empty. Database
reads are uncached, so imported edits appear on the next picker load. Existing
bill/address/code snapshots are preserved.

For a fresh database, apply
`supabase/migrations/20261018_import_anousith_branches.sql` with a PostgreSQL
migration runner or direct database connection. This **single transaction creates the table and imports all 825 Anousith
records from the user's `shipping_branches_import_partial.sql`**. It does not
import the 20 partial Unitel rows or any HAL data. `(company, source_id)` is the
unique import key: branch codes repeat and one record has no code. Re-running
updates the same source records without duplicating them, changing their IDs or
created dates, reactivating disabled rows, or deleting other branches. Address
contact text, village metadata and raw source JSON are preserved as supplied;
the picker receives only name/code/district/province. Raw table access is denied
to browser roles with RLS enabled; the authenticated endpoint returns only the
picker fields. The available app keys cannot create a missing database table.
Until a carrier has been imported, its picker displays an import instruction and allows
manual address entry. A previously imported table with duplicate source IDs must
be corrected before the unique index can be installed; the import never deletes
those records to force uniqueness.

`supabase/migrations/20261019_import_hal_unitel_branches.sql` adds **832 HAL** and
**895 Unitel** offices using the same repeatable source-ID key. It requires the
table from the Anousith migration and never changes Anousith or saved bills.
The user-provided `HAL Logistic.json` contains only 22 provinces, 151 districts,
and 857 villages; actual active office records were obtained once from HAL's
public directory. `Unitel Logistic.json` contains only 20/895 offices. Those 20
uploaded records were preserved and matched the public source; all remaining
pages were fetched once to complete the 895-office snapshot. Unitel district
names were matched within each province using its geography directory; one
source office has an unverifiable district and retains a blank for manual entry.
Only source-verified locations were stored. No branch APIs are used at runtime.

The remaining import was applied to the existing Supabase table with one atomic
REST upsert. `node scripts/apply-remaining-shipping-branches.mjs` checks the
reviewed snapshot against the database without writing. Add `--apply` to reimport
that HAL/Unitel snapshot in one transaction, preserving existing IDs, creation
dates and manual active flags. It verifies all imported fields and that Anousith
is unchanged. It does not create tables or delete other records. The full SQL
snapshots can exceed the SQL Editor query-size limit; use a migration runner or
direct database connection for them. The existing database already contains all
2,552 imported offices, so there is no need to paste either snapshot into SQL
Editor again. To check counts in SQL Editor, run only:

```sql
select company, count(*) as branch_count
from public.shipping_branches
group by company
order by company;
```

Long branch names use tighter spacing in the preview and printed label to keep
the footer/barcode inside the existing 80×100 mm paper size.
Only branch IDs, names, codes, districts and provinces are returned to the browser.
No carrier account or API key is needed. Existing text fields store address
snapshots for requests and transport notes. For branch-code snapshots, apply
`supabase/migrations/20261017_add_transport_branch_code.sql`; it adds nullable
`transport_notes.branch_code` and `shipment_delivery_requests.transport_branch_code`
columns without changing legacy addresses. The app API keys cannot apply this
schema migration. Branch selection fills the code, manual entry is supported,
and changing the branch name or carrier clears the previous code. Saved codes
appear immediately below the branch in both preview and printed labels. Legacy
notes without codes show a dash. Code-bearing saves check column availability
before any write, and display the migration filename if storage is unavailable.
Legacy saves with no code still work before the migration.

The `ລົດໂດຍສານ` option supports passenger-bus delivery in both shipment
requests and standalone notes. It uses manual `ຝາກລົງ` (drop-off), district and
province fields and requires all three before saving. Recipient name/phone and
origin/destination shipping-charge choices use the existing fields. Bus labels
show the drop-off instead of a branch, omit branch-code/carrier rows, and print
the selected charge mode. Switching from a carrier clears its old code/address.

Transport notes show the recipient name beside the black recipient heading,
without a duplicate name row. Both preview and print use Noto Sans Lao at weight
700. COD is an explicit option on `/shipments` and `/shipments/transport-note`,
separate from origin/destination shipping charges. COD labels use shop phone
`20 23 515 558` and show the entered amount in LAK; other labels retain
`20 9220 1288` and omit the COD amount. Mixed print batches select the correct
artwork for each label. The font and both header variants are embedded in print
documents.

Before saving COD, apply
`supabase/migrations/20261102_add_transport_cod.sql` using a PostgreSQL migration
runner or Supabase SQL Editor. It adds `cod_enabled`/`cod_amount` to
`transport_notes` and `transport_cod_enabled`/`transport_cod_amount` to
`shipment_delivery_requests`. Existing rows default to no COD. This migration
has been verified locally; it is not applied to the connected database by the
app's API keys. COD saves check the required columns before uploads or writes;
legacy non-COD saves continue to work without this migration.

Shipment COD starts with the unpaid balance after the payment entered for this
handoff. Its amount must be positive and cannot exceed that remaining balance.
Saving COD captures the collection instruction in the request and linked bill;
it does not record a received payment or reduce the order balance. Turning COD
off clears its amount on the next save. Standalone bills require an explicit
positive COD amount. `node --test tests/transport-cod.test.mjs`,
`node scripts/verify-transport-cod.mjs`, and
`node scripts/verify-browser-transport-cod.mjs` cover formatting, migration
constraints, persistence, schema failures, and mixed-batch PDF layout. The SQL
and browser verification scripts use isolated/mock data and accept an optional
module path when PGlite or Playwright is installed outside the project.
The drop-off is stored in `branch`/`transport_branch`; existing reports and
province analysis continue using the recorded district/province. No carrier API
or new schema migration is required for this option.

All imported directories are read directly from Supabase on each picker load;
there is no six-hour external API cache or API fallback. Database errors leave
manual address entry available. Submitted requests retain their editing lock.

Run `node --test tests/transport-branches.test.mjs tests/shipping-branches.test.mjs`
for normalization, company scoping, pagination, failure and authentication checks.
With the development server
running, use `node scripts/verify-browser-transport-branches.mjs /path/to/playwright/index.mjs`
for mocked saving and browser checks; it makes no production writes. Code and
print checks: `node --test tests/transport-branch-code.test.mjs`.
Validate the branch-code migration in isolated PostgreSQL with
`node scripts/verify-transport-branch-code.mjs /path/to/@electric-sql/pglite/dist/index.js`.

Imported Anousith reader checks: `node --test tests/shipping-branches.test.mjs`.
Validate the SQL and all 825 rows in isolated PostgreSQL with
`node scripts/verify-shipping-branch-import.mjs /path/to/@electric-sql/pglite/dist/index.js`.
This checks both import snapshots, repeat imports, ID stability, source-field
preservation, disabled rows, database permissions and isolation between carriers.

## Queue customers, quotations, and factory deposits

Apply `supabase/migrations/20261020_link_queue_customer_documents.sql` before
deploying this workflow. The available application API keys cannot apply schema
migrations; run the file through Supabase SQL Editor or a database migration runner.
It adds customer/order links and categories without rewriting existing documents.

`/design-queue` stores the customer name, phone and work category alongside each
queue order. New queues require a category from the existing order category list;
old unclassified queues can still be edited. TYPE and urgent/normal priority remain
separate fields. Use **ສ້າງໃບປະເມີນ** on a queue, or search by customer name,
phone, queue number or full order code at `/quotations/new`. Searches include
pending and completed queues, normalize phone spacing, return up to 25 matches,
and respect existing queue visibility permissions. Select the specific order when
a phone has multiple queues. Selection fills the customer, category and full code
(for example `PK26-10001`) and stores the queue UUID. Customer edits in a quotation
do not update the original queue; later queue edits do not change saved documents.

New quotations receive `QT26-10-000`, `QT26-10-001`, etc.; factory deposits receive
`DPF26-10-000`, `DPF26-10-001`, etc. Each series starts at zero independently for
each calendar month/year based on its document date. Database counters allocate
numbers atomically when saved. The form shows a prefix hint until then. Printing
a quotation saves it first so that its printed number is persisted. Subsequent
saves, printing and date edits preserve the number; deleted numbers are not reused.
Legacy document numbers remain unchanged.

**ສ້າງໃບມັດຈຳ** saves the quotation and opens the deposit form with the queue's
order code, the quotation's own number, customer details and category. These are
distinct identifiers. The category also carries into order conversion; old
unclassified deposits retain the existing category prompt.

Validate SQL behavior and RLS with
`node scripts/verify-queue-customer-documents.mjs /path/to/@electric-sql/pglite/dist/index.js`.
With the development server running, use
`node scripts/verify-browser-queue-customer-documents.mjs /path/to/playwright/index.mjs`
to check the form flow with mocked backend calls and no production writes.

### Design queue deposits

Apply `supabase/migrations/20261021_add_queue_design_deposits.sql` after
`20261020_link_queue_customer_documents.sql`. New queues offer free design or a
received design deposit. Choosing a deposit requires a positive amount in kip;
choosing free clears and hides the amount. Queue edits restore the saved choice
and amount, and the list displays the recorded payment separately from notes.
Existing queues retain an unspecified payment choice; no amount is inferred from
notes, including notes containing numbers.

Apply `supabase/migrations/20261101_manual_quotation_design_deposits.sql` after
`20261022_allow_order_code_suffixes.sql` to disable automatic design deductions.
Queue deposit choices and amounts remain available as records of received money.
Selecting a queue by search or its quotation link fills customer/order details only.
New quotations leave **ຫັກຄ່າແບບ** blank (zero in calculations); enter a deduction
manually for that individual bill when appropriate. Selecting/reselecting a queue,
changing its free/paid status or unlinking it does not set, clear or overwrite a
manually entered quotation deduction. Saved quotations retain their existing amounts
and can be corrected through the editable field. The migration does not rewrite
historical bills. A manually entered quotation deduction still carries into its
factory deposit as part of that same document flow.

Quotation saves/printing check that the manual-deduction migration is installed
before writing; an older database must not silently reintroduce an automatic fee.
Apply the SQL through Supabase SQL Editor or a migration runner, then deploy the
panel. Application API keys cannot apply this schema change.

Run `node scripts/verify-queue-design-deposits.mjs /path/to/@electric-sql/pglite/dist/index.js`
for queue payment validation, repeated customer bills without automatic deductions,
manual amount preservation, historical preservation and RLS checks. The browser
workflow script above also checks manual fee entry, new bill defaults, queue editing,
saved quotation amounts and the migration preflight.

### Repeat-order codes

Apply `supabase/migrations/20261022_allow_order_code_suffixes.sql` after
`20261021_add_queue_design_deposits.sql` through Supabase SQL Editor or the database
migration runner. Application API keys cannot apply this schema change.

Order codes in quotations and factory deposits remain editable when linked to a
design queue. Codes such as `RK26-9124+2` and `RK26-9124+A` persist through quotation
creation, deposit creation, subsequent edits and conversion to an order. The order
create/edit forms already support letters and `+` in ORDER No. Search fields use
the complete code. List pages continue to show 20 results per page.

The link trigger preserves explicitly supplied order codes and inherits the source
code when none is supplied. Changing only a document's source link inherits the
new source code. Customer/category links and recorded design deposits continue to
follow the existing workflow. No historical codes, document numbers or queue
sequences are rewritten.

Run `node scripts/verify-order-code-suffixes.mjs /path/to/@electric-sql/pglite/dist/index.js`
for code round trips and database inheritance/reselection checks. The browser
workflow script also exercises editable linked codes, quotation printing and
deposit save/reopen with numeric and alphabetic suffixes.

## Automatic production queue

Apply `supabase/migrations/20261023_automate_production_queue.sql`, then
`supabase/migrations/20261024_production_queue_start_and_overrides.sql`, then
`supabase/migrations/20261025_simplify_production_queue_workflow.sql`, then
`supabase/migrations/20261026_prioritize_urgent_production_queue.sql`, then
`supabase/migrations/20261027_shared_production_responsibilities.sql`, then
`supabase/migrations/20261028_repair_production_queue_priority_helper.sql`, then
`supabase/migrations/20261029_exclude_dispatch_from_production_credit.sql`, then
`supabase/migrations/20261030_allow_superadmin_production_assignments.sql`, then
`supabase/migrations/20261209_production_queue_hold_and_due_order.sql` before deploying these queue changes.

To restart counting from new orders only, run
`supabase/migrations/20261210_close_production_queue_backlog.sql` once. It closes
every unfinished job (waiting, in production or awaiting the factory, held or not)
as sent to the factory, adds a note on each, and gives no new piece credit: jobs
not yet laid have no completion time, and jobs already awaiting the factory keep
the credit they had. The run time is stored in
`factory_production_queue_settings.backlog_closed_at`, so running it again changes
nothing and can never close orders submitted later. This migration requires the existing deposit, pants-item,
production queue and queue actor migrations. It adds automatic enqueueing on
submitted deposits, piece-based monthly assignment, owner-only RLS and the
atomic server status RPC. The public/anon queue-management RPC grants are removed.
The API needs the existing `SUPABASE_SERVICE_ROLE_KEY` server configuration.

Whole orders go to the active production account with the lowest assigned piece
total in the queue's production month, then the lowest order count and stable
user ID. Completed orders count toward that month's total. Shirts, free pieces,
extra sizes and pants are included. Superadmins oversee the queue and are excluded
from automatic assignment. Exact equality depends on order sizes because orders
are kept together. Existing valid owners remain assigned; unassigned work and
queued work belonging to unavailable accounts are allocated during sync. When no
production account is active, work waits unassigned and is visible to superadmins.

Activation records a persistent `factory_production_queue_settings.started_at`.
Deposits already submitted/approved/converted or cancelled at activation are
marked as legacy. Their queue records remain stored but are excluded from queue
lists, detail access, badges, summaries and automatic workload balancing. Editing
or resubmitting them cannot re-enroll them. Existing drafts first submitted after
activation are eligible, as are new submissions, even with backdated business
dates. Database triggers own these enrollment fields; sync and migration replay
cannot reset the boundary or enroll legacy orders.

Each order has three assignees: Pattern, print layout and factory dispatch.
Existing and automatically assigned solo orders use the same worker for all
three roles. Active superadmin accounts can also be manually selected for any
stage and appear in the worker queue and summary selectors. Their Pattern/print
work receives the same fractional credit as production staff; dispatch-only work
receives none. Deposit edits and sync preserve these manual assignments.
Only superadmins can edit these dropdowns; inactive accounts cannot
be selected. The API and service-only assignment RPC enforce this independently.
The responsive native dialog contains long names within its viewport and previews
the number of distinct workers and each person's piece credit. Stale edits are
rejected across all three fields, and status actors/timestamps remain historical
facts when responsibility changes. After saving in a queue table, the superadmin
view follows the new assignee of the current task. Worker queues, records lists,
completed lists and summaries refresh when the tab regains focus and every 30
seconds while visible, without interrupting an open assignment dialog. Fully
transferred orders leave the former worker's table; shared orders remain visible
to each worker who still has an assigned role.

Credit is the order's total garment quantity divided by the distinct Pattern
and print-layout assignee IDs. Dispatch-only workers receive no production credit,
while retaining queue access and dispatch responsibility. A worker assigned to
both layout roles counts once: 10 pieces assigned to Pattern A / print B / dispatch C
credit A=5, B=5 and C=0; Pattern A / print A / dispatch B credits A=10 and B=0.
Calculations retain fractions and round only for display, after summing.
Automatic monthly allocation uses the same Pattern/print assigned quantities as
its load; dispatch-only work does not affect future production distribution. Completed summary credit starts when
print layout is finished (`awaiting_factory` or `sent_to_factory`), and a status
reversal removes the order from completed totals until it is finished again.

Production users can read orders they participate in, and can change only their
assigned current task. The private summary API refuses requests for another
worker or ALL, returns only the caller's summary/completed credits, and omits
other workers' totals. Superadmins can switch active workers or view all.
`/factory-production-queue/activity/completed` lists completed orders per worker,
including raw order quantity, participant count and that worker's fractional
credit, with a link to order details. Both completed lists and summary totals use
the actual `production_completed_at` month/year in Laos (UTC+7). A queue entered
in October but completed in November contributes to November; a December queue
completed in January contributes to the new year. Queries use inclusive local
period starts and exclusive period ends, and never fall back to the queue date
when completion timestamps are absent. The queue's assignment period and order
identifiers remain separate from this completed-work reporting period.
Disabled accounts remain hidden from selectors and summary rows; their historical
participation is still included in the divisor so other shares do not inflate.

The working queue keeps `queued → in_production → awaiting_factory →
sent_to_factory`. Within in-production, Pattern completion hands off the job to
the print assignee, who starts and completes print layout. Each worker can work
on one active task; completing Pattern frees that worker for their next job even
while another worker handles printing. A print task becomes eligible only after
Pattern is complete. Each worker's ready queue runs: jobs past the deposit's
production send date (Laos business day), then urgent jobs, then the earliest send
date, then queue sequence. A send date of today is not yet overdue.

The worker of the current step or a superadmin can put a queued, in-production or
awaiting-factory job on hold with a reason (max 200 characters). A held job is
neither ready nor active, so it frees its worker and never blocks the jobs behind
it; no step can change until it is resumed. Resuming returns it to its original
place in that order. A job held mid-step can resume only when its worker has no
other active task. These ownership, dependency and priority checks
are transactional. Superadmins can reverse a main step. Final sending still
opens the original production sheet for review and explicit confirmation, with
signatures drawn from the three assigned roles.

`/factory-production-queue/my-work` is each worker's own screen and the landing
page for production accounts. A large card shows the task in progress, or else the
first task the worker may start, with the order's four steps (Pattern, print
layout, review, sent) and one button for the next action. Below it: the rest of
the worker's ready tasks in queue order, orders awaiting their factory review,
and their held jobs with the hold reason and a resume button. The counts show
pending jobs/pieces, jobs past their send date and orders completed today
(Laos day). Superadmins pick which worker to view. The ordering and grouping come
from `buildProductionWorkload` in `lib/factory-production-queue.ts`.

`/factory-production-queue/board` is the superadmin-only overview (route rule and
UI; production accounts cannot open it even with a permission override). Every
live job sits in one column: awaiting assignment, waiting, Pattern, print layout,
awaiting factory or on hold, each in queue order, with send-date and urgency
badges and quick stage assignment for unassigned work. Totals show live
jobs/pieces, jobs past their send date, held jobs, jobs sent today and the average
time of each step over the last 30 days (Pattern, waiting to start print, print
layout, review and dispatch), naming the slowest. Worker cards show each person's
current task and pending load; clicking one filters the board to that person.
Search and type filters narrow the columns only, not the totals. The grouping and
timings come from `buildProductionBoard` in `lib/factory-production-queue.ts`.

`/factory-production-queue/records` is a separate, itemized list of production
jobs, with metadata-only details at `/records/[id]`: order information, status
actors/timestamps and the three-step workflow. The summary stays separate.
Queue/records/summary APIs omit production JSON and images, normal page loads do
not run a global sync. Live queue tabs (waiting, in-production, awaiting factory)
show every job without month/year filters or paging; the sent and records lists
keep the filters and render 20 rows per page, and the full sheet/image
module loads only when factory review is opened. Original order URLs redirect to
the new record details; both old stage URLs redirect to the combined in-production
page. Migration 20261025 combines old pattern/all-sizes/ready-for-print jobs into
in-production without resetting ownership or the activation cutoff. Existing
sent jobs stay sent. New status actors remain historical facts after reassignment.

If a status change reports `function public.factory_production_queue_priority_rank(uuid)
does not exist`, run only `20261028_repair_production_queue_priority_helper.sql`
in Supabase SQL Editor or the migration runner. It installs the missing helper,
retains restricted execution privileges and refreshes the schema cache, without
replacing the current shared-stage status RPC or touching queue data. It is safe
to run again. Migration 20261027 now also installs its helper dependency for
future direct upgrades. Application API keys cannot execute this schema repair.

Verification uses isolated SQL and mocked API/browser data:

```bash
node scripts/verify-production-queue.mjs /path/to/@electric-sql/pglite/dist/index.js
node scripts/verify-production-queue-api.mjs
node scripts/verify-browser-production-queue.mjs /path/to/playwright/test.mjs
node scripts/verify-browser-my-work.mjs /path/to/playwright/test.mjs   # my-work and board
node --test tests/production-queue-priority.test.mjs
npm run build
```

The browser check uses the local development server and Chrome; set
`TEST_BASE_URL` or `CHROME_PATH` when needed. No live database writes are performed
by these checks.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
