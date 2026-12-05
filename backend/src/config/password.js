// Keep login verification responsive on the production runtime while staying
// above OWASP's minimum bcrypt work factor.
export const PASSWORD_HASH_ROUNDS = 11;
