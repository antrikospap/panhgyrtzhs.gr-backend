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
  { id: 1, email: "maria.admin@panhgyrtzhs.gr", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$n9tlzsfVTchKDm0o4//UNg$K7D3KNX95mD/teZ+DlQF/FkkJzetwDgLmjhoJyEDyiU" },
  { id: 2, email: "giannis.k@gmail.com", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$7z7JCDSydU7qLXGlT9JeXg$SqACkK5K28Vk3eAZdvBM9pAo0FSgyV/dhR8ldD+kyQs" },
  { id: 3, email: "eleni.p@gmail.com", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$dzdYcU2iZBA407bQkyR0Ag$YuPoGM4MEwFedKqfm4UH2QtmgeQIvyv5p3oWr82f0z4" },
  { id: 4, email: "kostas.d@gmail.com", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$ooOA7W4J1Oh05OUdd0hiKA$ZJTnVj3w/6aelna2D2sTy9J0osjmDM+2YbtXNcprF2k" },
  { id: 5, email: "events@thessaloniki.gov.gr", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$EcGRzIZwsXSD3T3EGbldqA$ayLrfx8hZaxqRVzDK67BXANwB14Gtip7W68PxM5irZI" },
  { id: 6, email: "info@syllogos-larisas.gr", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$ibEp+sw+x4zfii1ncLpaVQ$W2VaeCtJXjH+Hl7uYpYkn+3ixWWW9RvwNYV0ECuC7bs" },
  { id: 7, email: "contact@panigyripatras.gr", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$b9M1dXulhEXo+CiVyDfmuQ$scKqkCzho/hN6m6KIFFszPIX2UDBiM+Ibj5nN8vmGVs" },
  { id: 8, email: "nikos.b@gmail.com", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$6VAY3yEsnDzFioHe8gDOJw$xPJ2pW5gIEcf6j/J9k2nnJPYuSARviv7WN6sNO8CZpc" },
  { id: 9, email: "info@paraliaevents.gr", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$TyO3xbl+SrgkC9s2mYDu6Q$ciaJNxwZwHfFnSc7jzATou+Hz969S2JMr4yJOsjEmHw" },
  { id: 10, email: "sofia.m@gmail.com", passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$rq9d8FvTqgmfXPQno2QnEA$lS7rSKWZbYc9bxv6km46Al1UE8FrykV5IukCwhGB/p4" },
];
