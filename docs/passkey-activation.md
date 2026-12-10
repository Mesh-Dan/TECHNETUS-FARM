# Optional passkey sign-in

Technestus uses Supabase Auth's supported WebAuthn flow, not a local unlock or a
home-built credential store. The browser or device verifies the user; the ERP
does not read or store fingerprints. Device PIN, face recognition or a security
key may also be offered by the operating system. The existing password remains
usable, and neither method auto-signs in after the app is reopened.

## Production setup

Only activate on the existing protected staff ERP. In the project's Supabase
dashboard, go to **Authentication → Passkeys**. If the feature is already
configured, verify the relying party before assuming it can be changed: changing
the relying party can invalidate previously registered passkeys.

- Enable passkey authentication.
- Relying party ID: `technetus-farm.vercel.app`
- Relying party name: `Technestus Farm ERP`
- Allowed origin: `https://technetus-farm.vercel.app` only
- Do not change ERP permissions, Vercel access protection, password, or any MFA settings.
- Do not add preview or customer portal origins.

Use the [Supabase passkey guide](https://supabase.com/docs/guides/auth/passkeys)
for the official dashboard setup and activation check. Only this project's public
publishable key is used by the web client. Do not share management tokens.

After activation, verify the project's passkey authentication options endpoint
responds with the expected production RP ID. Then use an authorized account on
the production ERP: password sign-in → **Manage passkeys** → **Add a passkey** →
approve on a trusted device → sign out → tap the email field and select the passkey offered by your browser. Check password
fallback and sign-out manually. A passkey sign-in uses the same ERP profile and
access checks as a password sign-in. An ERP-disabled user cannot enter either way.

On browsers that support conditional passkey autofill, tapping the email
field lets the browser offer an enrolled credential without a separate button.
On unsupported browsers, use the usual email and password fields.
