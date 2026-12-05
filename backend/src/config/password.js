// Production measurements show bcrypt cost 11 still takes about 700 ms.
// Cost 10 is OWASP's recommended minimum for legacy bcrypt deployments.
export const PASSWORD_HASH_ROUNDS = 10;
