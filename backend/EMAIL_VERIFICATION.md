# Email verification

Restora validates email address syntax on owner registration, employee creation,
employee email changes, login, and verification resend requests. New owner and
staff accounts must also open a one-time verification link before they can sign
in. Changing a staff member's email requires verification of the new address and
revokes that user's active refresh sessions.

Accounts that existed when this feature is migrated are marked verified to keep
current restaurants and staff from being locked out.

## Email delivery configuration

The backend sends verification messages through the Resend email API. Add these
environment variables to the backend locally and in the hosting service:

```env
RESEND_API_KEY=re_...
EMAIL_FROM=Restora <noreply@your-verified-domain.com>
PUBLIC_APP_URL=http://localhost:5173
```

Use the deployed frontend origin for `PUBLIC_APP_URL` in production, for
example `https://pos-restora.vercel.app`. The sender address/domain must be
verified with the email provider. Keep the API key in backend environment
settings; do not put it in frontend variables or commit it.

If delivery is not configured or the provider rejects a message, the account is
still created but cannot sign in until a verification email is successfully
resent. The registration page and employee page show whether delivery succeeded.
The resend endpoint uses a generic response so it does not disclose whether an
address belongs to an account.

## Database migration

From `backend/`, apply the new migration to the local development database:

```bash
npx prisma migrate dev
```

For a deployed database, run `npx prisma migrate deploy` as part of the backend
release before serving the new auth code.
