# Restora staff push notifications

Staff can enable notifications from the bell menu in the top bar on each device. The browser asks for permission and Restora saves the subscription for the signed-in restaurant membership. Signing out removes the device subscription.

The backend sends alerts for new guest orders to the assigned waiter or available waiters, guest calls to the assigned waiter, orders ready for kitchen preparation to kitchen staff, and bill requests to cashiers, owners and managers. Opening an alert takes staff to the corresponding Restora page.

## Deployment

1. Apply the Prisma migration with `npx prisma migrate deploy` and generate the client with `npx prisma generate` in the backend.
2. Generate a VAPID key pair with `npx web-push generate-vapid-keys`. Keep the private key secret.
3. Set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` in the backend environment. Use a real contact email in the subject, such as `mailto:your-contact@your-domain.com`. Keep the same key pair across deployments and backend instances.
4. Deploy the frontend and backend. Serve the frontend over HTTPS and allow outbound HTTPS to browser push services.
5. Staff open Restora, sign in, open the bell menu and select **Enable notifications**. On iPhone or iPad, add Restora to the Home Screen and open it there first.

The local backend environment can contain separate development keys. Never commit private keys or copy them into frontend environment variables.

Push delivery is best effort. Browser and device settings can suppress alerts. Live Socket.IO updates remain available while Restora is open and connected. The current sender does not queue failed notifications for retry.
