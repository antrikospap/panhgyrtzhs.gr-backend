/**
 * DEV / MOCK DATA ONLY.
 * Seeded Better Auth sessions: 3 devices each for 3 USER-role mock accounts
 * (dimitris_v id 11, petros_s id 13, katerina_m id 14), 2 PROVIDER-role mock accounts
 * (dimos_irakleiou id 21, syllogos_ioanninon id 22), and 2 ADMIN-role mock accounts
 * (admin_nikos id 16, admin_eleni id 17).
 *
 * Stores ONLY raw session tokens (never signatures and never BETTER_AUTH_SECRET), mirroring how a
 * real database keeps session rows separate from the signing secret.
 */

/**
 * @typedef {Object} MockSession
 * @property {string} id - session UUID
 * @property {string} userId - Better Auth string user id
 * @property {string} device - human-readable device label for local testing
 * @property {string} token - raw random session token
 * @property {string} ipAddress
 * @property {string} userAgent
 */

/** @type {MockSession[]} */
export const mockSessions = [
  // User 11: dimitris_v (3 devices)
  {
    id: '73069f44-3c83-4e95-86a0-2b6b6f3a18c1',
    userId: '11',
    device: 'Chrome on Windows',
    token: 'LY62udqNZ9yKjv4J_BZVhNKgH0ubDZJu',
    ipAddress: '127.0.0.1',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  },
  {
    id: '98eda360-3aa4-4575-8076-6c0c9c6ad958',
    userId: '11',
    device: 'Safari on iPhone',
    token: 'LWQgZrkS4nZb796a-Hd73ldtgX4HgeM_',
    ipAddress: '192.168.1.24',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  },
  {
    id: '44151138-4b77-454c-b569-77af3276c8d6',
    userId: '11',
    device: 'Firefox on Linux',
    token: 'cMYzewGwQoDlTDJM3efOLwTrjPlwcNP4',
    ipAddress: '10.0.0.15',
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  },

  // User 13: petros_s (3 devices)
  {
    id: 'bb28c7ec-7397-4302-bd2e-934b5e1a9ecb',
    userId: '13',
    device: 'Edge on Windows',
    token: 'x3cXgYzy5zFm0Ub1CJru7ZuD2jNjaSkq',
    ipAddress: '127.0.0.1',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  },
  {
    id: 'b61dfc39-1324-4d95-8faf-b3a273a3a782',
    userId: '13',
    device: 'Chrome on Android',
    token: 'ZX7PdNII6rWkLtMlh_Ut_9_NgzAFU3Bn',
    ipAddress: '192.168.1.42',
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  },
  {
    id: '59bc087a-bca5-4dda-b1ee-d71e5dbb6823',
    userId: '13',
    device: 'Safari on macOS',
    token: 'jXdJH325A2EcZ3nfSEleSzLNrjm7flUj',
    ipAddress: '10.0.0.33',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  },

  // User 14: katerina_m (3 devices)
  {
    id: 'ef6a0b35-c5d4-4cb2-a3b1-aff4593752ac',
    userId: '14',
    device: 'Chrome on macOS',
    token: 'lniIxynYdeadV-rWPIRkg70LLz1cSE8w',
    ipAddress: '127.0.0.1',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  },
  {
    id: '48550f8a-7190-40cd-9d02-a90825462ef3',
    userId: '14',
    device: 'Safari on iPad',
    token: 'JCtHzcHWM3g5gzBHsg63Mqu9JMi7Yc9t',
    ipAddress: '192.168.1.57',
    userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  },
  {
    id: 'b7df3789-3e87-4d43-8a51-b2855586137f',
    userId: '14',
    device: 'Firefox on Windows',
    token: 'eXBi1UPLMiOxT5ilIlvXLKk2Q8fz2OD8',
    ipAddress: '10.0.0.48',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
  },

  // Provider 21: dimos_irakleiou (3 devices)
  {
    id: 'd50cf598-b125-4983-9333-e2022cf5930f',
    userId: '21',
    device: 'Chrome on Windows',
    token: 'I00hrMvRvu7lMCLKrep5J70_D5RRs-n4',
    ipAddress: '127.0.0.1',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  },
  {
    id: 'c22ce7ff-ee80-4c7f-a8fc-9b3582ff13dc',
    userId: '21',
    device: 'Safari on iPhone',
    token: 'VoVgsl-3Yd24H-UH2gSwBKxa3rWPNyaa',
    ipAddress: '192.168.1.61',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  },
  {
    id: 'dbe15712-f426-4725-9c78-b41d97044476',
    userId: '21',
    device: 'Firefox on Linux',
    token: 'cvZ3lR7uo91ERIjqbOlJ58PTr9XVP37R',
    ipAddress: '10.0.0.61',
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  },

  // Provider 22: syllogos_ioanninon (3 devices)
  {
    id: '8abf22c7-a11f-4a12-97cf-b0421a294ee3',
    userId: '22',
    device: 'Edge on Windows',
    token: 'SqrWOhffjp2QPXsqfpdNn9qa62MOpYYr',
    ipAddress: '127.0.0.1',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  },
  {
    id: '03eef9e2-3268-4a59-b2ac-f4937c5d6785',
    userId: '22',
    device: 'Chrome on Android',
    token: 'y-kkgmfP0HoFUGalyu9vNHa2NZjcL3zy',
    ipAddress: '192.168.1.62',
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  },
  {
    id: '5c37db90-9dc5-4f95-9d07-d59c0f757ef3',
    userId: '22',
    device: 'Safari on macOS',
    token: 'Gw8ZLo7uqTUsGYhnpEGAkZRtXIB1tbOd',
    ipAddress: '10.0.0.62',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  },

  // Admin 16: admin_nikos (3 devices)
  {
    id: 'cee37830-3858-429e-af26-747e13346a79',
    userId: '16',
    device: 'Chrome on macOS',
    token: 'Icyxe-lJon4GVGKHVSreKCNOq_o0enjP',
    ipAddress: '127.0.0.1',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  },
  {
    id: '5d6a5e50-9170-4b35-baa2-3f849f532e70',
    userId: '16',
    device: 'Safari on iPad',
    token: 'i3kzT-L42JOW2AtkfaMKMLg6msYq-evG',
    ipAddress: '192.168.1.71',
    userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  },
  {
    id: 'a97fc51e-5a28-4333-8efc-e0168591bd0b',
    userId: '16',
    device: 'Firefox on Windows',
    token: 'EVTlleSgx4racsKe-SHHBwdd6zeBvrx8',
    ipAddress: '10.0.0.71',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
  },

  // Admin 17: admin_eleni (3 devices)
  {
    id: 'c3ca1e18-e61e-46dd-8938-cce1cd031c49',
    userId: '17',
    device: 'Chrome on Windows',
    token: 'xT75dPhBJbbmFTBmL0Bj9l0Lr3Zi8lsM',
    ipAddress: '127.0.0.1',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  },
  {
    id: '29093e5f-7b3c-4275-961f-886860672895',
    userId: '17',
    device: 'Safari on iPhone',
    token: 'y4ecRA3IA-x8mtmukg3dFXOYSr4m4h4J',
    ipAddress: '192.168.1.72',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  },
  {
    id: '6d227323-85dc-41bf-a25c-15a0d76d3f8a',
    userId: '17',
    device: 'Firefox on Linux',
    token: 'bhupGiJ60IOVuLU69w8ySrNIYE60vKIQ',
    ipAddress: '10.0.0.72',
    userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  },
];
