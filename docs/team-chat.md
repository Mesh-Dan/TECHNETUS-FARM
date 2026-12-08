# Communication: account names, replies and delivery

Staff continue to sign in with their own ERP email and password. New messages take the sender
name from the active ERP profile, not from a free-text sender field or shared login. Older
messages also display the linked ERP profile name when available. Existing chat access and the
administrator-only posting rule in Announcements are unchanged.

Open **Communication → My profile** to add, change or remove your own photo. Names already
assigned to an account can be corrected by the Super Admin in the underlying ERP account
profile. A legacy profile without a name can set its name once from Communication.
A selected JPG, PNG or WebP (up to 10 MB) is cropped to a square and resized to a small JPEG
without original file metadata before it is uploaded. Only active staff can retrieve photos.

Select **Reply** under a message, then write and send. The quoted message stays attached even
if it is older than the current 100-message view, and jumps to the original when it is in view.

- **✓**: accepted by the ERP; delivery has not been confirmed.
- **✓✓**: at least one different active staff account has loaded this chat in the foreground.
  This does not mean everyone received it or anyone read it. There is no delivery when only
  the sender's account is open, even on a second device. Receipts refresh during the regular chat
  refresh. Offline drafts aren't sent automatically.

## Rollout
Apply `20261208050000_chat_identity.sql` before promoting the updated app. It keeps existing
messages and gives cached staff apps a safe transition. Previous sends have no assumed delivery
status; old messages can gain a tick after a different active account loads them. No private
messages are returned by the chat methods. An isolated two-user demonstration is available at
`/chat-preview.html` on the Vercel preview deployment; it uses sample data and does not contact
the real ERP. The demo is disabled on the production hostname.
