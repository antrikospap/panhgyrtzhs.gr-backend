/**
 * GENERATED FILE - DO NOT EDIT BY HAND. DEV / MOCK DATA ONLY.
 * Produced by scripts/hash-passwords.js from the mock users in data/users.js.
 * Passwords are hashed with Argon2id (memoryCost 19456, timeCost 2, parallelism 1, random salt).
 * These are mock credentials for local development and must never be used in production.
 */

/**
 * @typedef {Object} UserCredential
 * @property {number} id - matches User.id in data/users.js
 * @property {string} email - trimmed, lowercased login email
 * @property {string} passwordHash - full Argon2id PHC string ($argon2id$...)
 */

/** @type {UserCredential[]} */
export const usersCred = [
  { id: 1, email: "maria.admin@panhgyrtzhs.gr", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$OLaL/2j72k1s5VIPL53+Ww$gyiOh5p2TS5TEKREFaXmtDvzJ8A99qcAj5nIBSixpKg" },
  { id: 2, email: "giannis.k@gmail.com", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$z7BnpKmfjaobyKk1Q116+w$B2PasZ4sZfbUHWQnUb2FqX5qlKcz6UlI9L2/tY4qZyo" },
  { id: 3, email: "eleni.p@gmail.com", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$hDt/fTa1VBWtp5OO1QfScw$dVfOazkom/p/u6u+RSIUx8tI72nS0kY2UylmOtyDILw" },
  { id: 4, email: "kostas.d@gmail.com", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$NXym7u6SrEuNOQgbmgw/kw$ODdcayQN2d+QMJGL5whYdCc+yRx768PtUy7Fhqsnlvs" },
  { id: 5, email: "events@thessaloniki.gov.gr", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$UtZ3yJxnTTwDiKBwC0lG8Q$XFfqRKxYx5i9uho4ZEeQfgJFiVg2oJS/QDrJl6BbpCM" },
  { id: 6, email: "info@syllogos-larisas.gr", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$WckjiUmwgr4B5dTCyu7o6w$VpJesSIVY7iRnLkEk/3FkcmDafxZRUr8l96Z5QucdxY" },
  { id: 7, email: "contact@panigyripatras.gr", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$k+GT6RqZIdBq5MMBWbopYA$qm0Ljvnf9b8zH8pWV6mSx37v3YSQGq3XQAfobwJCq2o" },
  { id: 8, email: "nikos.b@gmail.com", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$rFikhMM1B8oQ85b5TUNfbA$Si2OTtKtvPAeJaRxY9oIPzCndQVIKgI2rTb1UBH1QM4" },
  { id: 9, email: "info@paraliaevents.gr", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$DIcduD7Qoe3iXGYJWKZhyA$0Qfhxfos83+fPliLxCtw+zsGX5cweBFFYG29Raftf78" },
  { id: 10, email: "sofia.m@gmail.com", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$eI8wiX355nsYfiLdtLjdiQ$jQ5yR9xK6D87ySVeJYwzViFzob9rPv6chj/zYff3SJ8" },
  { id: 11, email: "dimitris.v@gmail.com", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$v0v8xWQNQsXAH1pk7RDPpw$4OXjZHsIhPq3I6mjWrNh1rLxlhKcqTfW5y2rLLN89Co" },
  { id: 12, email: "anna.k@gmail.com", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$GeX87j9VVnw3k+jLvn7byQ$ua6wNNuocUixbkgHaTRQIJ+zDlNceNajzFtCeARrMVE" },
  { id: 13, email: "petros.s@gmail.com", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$OaQ9uUikVjkFKrWXfKSmjQ$lFg+daxjlsYZnMxXSyxXrv45U7TP9q0+VP7j55EJJhQ" },
  { id: 14, email: "katerina.m@gmail.com", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$uf4t4gi28/hlpmS2FewDkw$ftIkekrgeScKCt3PeUuIfS+DGkHbeLFP/PlZ1VBU1nM" },
  { id: 15, email: "giorgos.t@gmail.com", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$Lx49EejMn+fxGC9GXFB4qg$vutEQFtZsZlie2BKCz9gL8wG756q14tSpc9QY66IWRY" },
  { id: 16, email: "nikos.admin@panhgyrtzhs.gr", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$lSLCA9dtLG+rby8v0nGt3Q$trHjFA2I+WO7IEOmEZTXHCkmzhg5p1AV098U9IVosm4" },
  { id: 17, email: "eleni.admin@panhgyrtzhs.gr", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$iA3Loz1safaG3eldprGZAw$i6izK6wlZdrG76UPwWP6vY7k6GuiW6Spd7eZOW6sWLo" },
  { id: 18, email: "kostas.admin@panhgyrtzhs.gr", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$B4SF0kPc1n8v7lq8Cn60/g$wCKBI41+2fcmZxYJtgmegTZPJOwfcU0EMn+8doRrpkY" },
  { id: 19, email: "sofia.admin@panhgyrtzhs.gr", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$X7Zyw9QbdFB2BTUKf4KC3Q$P8jvFnK1Q9ePw3XRIlW7tcTYUVETRspzyaiCO2Vu3VI" },
  { id: 20, email: "thanasis.admin@panhgyrtzhs.gr", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$fJlMEP4bqpXVoUy+cFV4rw$7M0jX8raJAAScaxhDGShUMuOHzqcrPKXwhEF69+3Jt0" },
  { id: 21, email: "events@heraklion.gov.gr", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$KMsPf/D1OAUqJ/CI8m5L9Q$JHqPOKGLEnZXs3N5JAp84pWL0/ff5GhHupDVBhqlzps" },
  { id: 22, email: "info@syllogos-ioanninon.gr", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$Bh6EpqjEYauVgAB24GteRQ$ntCD3eOfPpal0s8QXG0nZNJ0wzmDZWbyWyJdH/5rzeY" },
  { id: 23, email: "contact@kalamatafestival.gr", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$rzWBvzHFdTrbC/WhRw1z3Q$w1ZYKnDOwMoqvXMeymrZkKiB62QVbuDzSSK5qtu/lXQ" },
  { id: 24, email: "info@aegeannights.gr", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$wcPf9vxZ4zRlxObkmF4v6w$HKDMJoYO1ctM4y/3WIt52edeJlGTrJfIg7DpLX0oplY" },
  { id: 25, email: "events@volosculture.gr", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$Q3zLR1xAdvnSll1JqC8rRw$54/tWybrsOXwimcZQzj+orSbg/Xcoqx9EBhi0fWC0+4" },
  { id: 26, email: "vasilis.r@gmail.com", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$DX7K3XPvPpkc31MWvwPr0Q$++lehtPiD9IzZAp3w1aCcFGFzVjqGQgD6ZOPzPM7ncg" },
  { id: 27, email: "christina.l@gmail.com", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$qB8b0k/arGMs2JKer3JJhg$0+hj0mzovUCGpLWKlnI2ENUhxlZq8gPqxnHNXazFX6w" },
  { id: 28, email: "info@cretesummerfest.gr", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$bSJivpl54sz+vRK14arsGA$BUbqoh5cBbC9xy03vaar5R8pxCVLBADDvGweSo6ou8s" },
  { id: 29, email: "contact@rhodeslive.gr", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$8p4Ohm7C05dDwFDIu66tXQ$7p9jM5vWe8BP3IoM9bMwEqTLeLZHHh5xR1dtlyuuMv8" },
];
