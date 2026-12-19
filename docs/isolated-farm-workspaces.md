# Separate workspaces for customer farms

Technestus legacy operations run in one Supabase project. Existing data and authorization do not have a farm/tenant ID. **Never invite a paying farm into the Technestus deployment or Supabase project.** Start with a dedicated Supabase project, farm domain, Vercel project and owner login per customer farm. The isolation boundary is the backend project and its own authentication, not the farm label in the browser. A customer need not be a member of the hosting provider team.

## Prepare a fresh workspace

1. Choose a distinct farm name and stable HTTPS origin, such as `https://example-farm.vercel.app`. Use a previously unused origin; do not repoint an installed farm PWA to a different database on the same origin. Use a separate Vercel project and separate Supabase project for that farm. Confirm provider costs before creating anything.
2. Configure the new Supabase project for invite-only use (disable public signup). Set its Auth site URL to the farm origin. Build the database from `supabase/schema.sql` followed by **all** approved `supabase/migrations/*.sql` in filename order. Do not clone a live project or import its authentication users or demo/live farm records. In a migration-based deployment pipeline, initialize the base schema as the first migration on fresh projects only. Confirm the base schema and every migration are applied, public tables enforce RLS, and there are no unexpected API grants in the new project before login.
3. In the farm project, create or invite the farm owner using their verified email. Run the documented `profiles` bootstrap in `schema.sql` with that account's address and the correct owner name. Deploy `supabase/functions/manage-users` to **the new project**, keeping the project's service role credential on the server. Verify the owner can create a staff login in ERP Users and that ordinary staff cannot manage users. Never copy credentials between projects.
4. Run these commands on the approved release source. The publishable key is intentionally browser-safe; do not put a secret/service-role key into any frontend or `VITE_` variable.

   ```sh
   npm ci
   npm run build
   export FARM_WORKSPACE_NAME='Example Farm'
   export FARM_WORKSPACE_ORIGIN='https://example-farm.vercel.app'
   export FARM_WORKSPACE_SUPABASE_URL='https://YOUR-PROJECT-REF.supabase.co'
   export FARM_WORKSPACE_SUPABASE_PUBLISHABLE_KEY='sb_publishable_...'
   node tools/package-farm-workspace.mjs dist farm-dist
   node --test tests/farm-workspace.test.mjs
   ```

   Deploy **`farm-dist`**, not the normal `dist`, to the dedicated farm project. The packager rejects the known Technestus database and origin, refuses server keys and existing output paths, and ties the app to the exact configured origin. Its browser connection policy also permits only that farm's Supabase host for remote data requests. A different Vercel-generated preview alias intentionally cannot sign in; use the assigned stable origin. The original production build is not modified.

   For a repeatable Vercel build, set Build Command to `npm run build && node tools/package-farm-workspace.mjs dist farm-dist` and Output Directory to `farm-dist` in that farm's Vercel project. The four build variables belong in that farm's project, not shared across customers. Protect the Vercel build/deploy settings and management accounts.

5. Before granting anyone access, verify:
   - A fresh workspace contains no Technestus users, farm records, contact details, or customer links. Confirm the new owner can log in, save a synthetic record, see it on another device, and print the correct farm name.
   - The farm owner cannot sign in to Technestus (or a second farm) with the new workspace credentials. The normal Technestus login must not start accepting the new user's credentials.
   - As ordinary staff in the test farm, check role permissions; make sure the farm project rejects credentials issued by a different project. Confirm backend project IDs on both sides. A static front-end check alone is not evidence of live project isolation.
   - Retest stock reports, sales, export, and any offline queue on the new origin. Rotate test credentials and remove test records before handoff. Establish a backup and restore procedure per farm.

The existing Technestus public customer order site and Technestus passkey setup are intentionally **not** inherited. Keep them off until the new farm has its own separately configured portal and passkey origin. The ERP keeps the Technestus/DOVA product identity; farm heading, workspace name, and printed letterhead identify the operating farm. This deployment model does not include a shared multi-farm login or cross-farm reporting. No customer service is provisioned merely by running the build.
