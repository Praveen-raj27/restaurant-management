# Platform admin portal setup

The portal is served by the existing frontend project at `admin.restora.co.in`.
Add that hostname to the Vercel project, then add the DNS record Vercel requests
in MilesWeb.

Configure these Render backend environment variables:

- `PLATFORM_ADMIN_EMAIL`: the single platform admin login email.
- `PLATFORM_ADMIN_PASSWORD_HASH`: a bcrypt hash of the admin password.
- `PLATFORM_ADMIN_FRONTEND_URL`: `https://admin.restora.co.in`.
- Keep the existing `JWT_ACCESS_SECRET` configured; admin sessions use it and
  expire after eight hours unless `PLATFORM_ADMIN_SESSION_EXPIRES_IN` is set.

Generate a password hash locally without putting the password in shell history:

```bash
cd backend
node --input-type=module -e 'import bcrypt from "bcrypt"; import readline from "node:readline/promises"; const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); const password = await rl.question("Admin password: "); rl.close(); console.log(await bcrypt.hash(password, 10));'
```

Copy the hash into Render as `PLATFORM_ADMIN_PASSWORD_HASH`; do not commit it.
Deploy the backend migrations before opening the admin portal.

The admin must verify payment outside Restora, enter the payment reference or
an internal note, and confirm activation. Activation records the admin email
and starts one monthly or yearly paid period using the restaurant's selected
billing interval. This portal does not charge cards or verify bank transfers.
