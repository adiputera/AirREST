export interface DynamicVariableDescriptor {
  varName: string;
  description: string;
  getSampleValue: () => string;
}

const FIRST_NAMES = [
  'Alex',
  'Jordan',
  'Taylor',
  'Morgan',
  'Casey',
  'Riley',
  'Quinn',
  'Avery',
  'Sam',
  'Jamie',
  'Drew',
  'Parker',
] as const;

const LAST_NAMES = [
  'Smith',
  'Johnson',
  'Brown',
  'Lee',
  'Garcia',
  'Miller',
  'Davis',
  'Wilson',
  'Martinez',
  'Anderson',
  'Thomas',
  'Moore',
] as const;

const WORDS = [
  'alpha',
  'beacon',
  'cobalt',
  'delta',
  'ember',
  'falcon',
  'glacier',
  'horizon',
  'nimbus',
  'orbit',
  'prism',
  'quartz',
] as const;

const CITIES = [
  'Austin',
  'Seattle',
  'Denver',
  'Toronto',
  'London',
  'Berlin',
  'Tokyo',
  'Sydney',
  'Dublin',
  'Singapore',
] as const;

const COUNTRIES = [
  'United States',
  'Canada',
  'United Kingdom',
  'Germany',
  'Japan',
  'Australia',
  'Singapore',
  'Netherlands',
] as const;

function pickRandom<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function randomDigits(min: number, maxInclusive: number): number {
  return Math.floor(Math.random() * (maxInclusive - min + 1)) + min;
}

/**
 * Resolves built-in dynamic Postman-compatible variable tokens (`$guid`, `$random*`, etc.).
 * Returns `undefined` when `tokenName` is not a recognized built-in token.
 */
export function resolveDynamicVariable(tokenName: string): string | undefined {
  switch (tokenName) {
    case '$guid':
    case '$randomUUID':
      return generateUuidV4();
    case '$timestamp':
      return Math.floor(Date.now() / 1000).toString();
    case '$isoTimestamp':
      return new Date().toISOString();
    case '$randomInt':
      return randomDigits(1, 1000).toString();
    case '$randomBoolean':
      return Math.random() < 0.5 ? 'true' : 'false';
    case '$randomAlphaNumeric': {
      const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
      let out = '';
      for (let i = 0; i < 16; i++) {
        out += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      return out;
    }
    case '$randomHexColor': {
      const hex = Math.floor(Math.random() * 0xffffff).toString(16);
      return `#${hex.padStart(6, '0')}`;
    }
    case '$randomIP':
      return `${randomDigits(1, 223)}.${randomDigits(0, 255)}.${randomDigits(0, 255)}.${randomDigits(1, 254)}`;
    case '$randomFirstName':
      return pickRandom(FIRST_NAMES);
    case '$randomLastName':
      return pickRandom(LAST_NAMES);
    case '$randomFullName':
      return `${pickRandom(FIRST_NAMES)} ${pickRandom(LAST_NAMES)}`;
    case '$randomUserName':
      return `${pickRandom(FIRST_NAMES).toLowerCase()}_${pickRandom(LAST_NAMES).toLowerCase()}${randomDigits(10, 99)}`;
    case '$randomEmail':
      return `${pickRandom(FIRST_NAMES).toLowerCase()}.${pickRandom(LAST_NAMES).toLowerCase()}${randomDigits(100, 999)}@example.com`;
    case '$randomPhoneNumber':
      return `+1-${randomDigits(200, 999)}-${randomDigits(100, 999)}-${randomDigits(1000, 9999)}`;
    case '$randomWord':
      return pickRandom(WORDS);
    case '$randomCity':
      return pickRandom(CITIES);
    case '$randomCountry':
      return pickRandom(COUNTRIES);
    case '$randomUrl':
      return `https://example.com/${pickRandom(WORDS)}/${randomDigits(1000, 9999)}`;
    case '$randomDatePast': {
      const offsetMs = randomDigits(1, 365) * 86_400_000;
      return new Date(Date.now() - offsetMs).toISOString();
    }
    case '$randomDateFuture': {
      const offsetMs = randomDigits(1, 365) * 86_400_000;
      return new Date(Date.now() + offsetMs).toISOString();
    }
    case '$randomPrice':
      return (Math.random() * 998.99 + 1).toFixed(2);
    default:
      return undefined;
  }
}

export const DYNAMIC_VARIABLE_DESCRIPTORS: readonly DynamicVariableDescriptor[] = [
  {
    varName: '$guid',
    description: 'Random UUID v4 (generated at request dispatch)',
    getSampleValue: () => 'Random UUID v4 (e.g. 7f8c3d12-...)',
  },
  {
    varName: '$randomUUID',
    description: 'Random UUID v4 alias (generated at request dispatch)',
    getSampleValue: () => 'Random UUID v4 (e.g. 7f8c3d12-...)',
  },
  {
    varName: '$timestamp',
    description: 'Current Unix timestamp in seconds',
    getSampleValue: () => `Current Unix timestamp (e.g. ${Math.floor(Date.now() / 1000)})`,
  },
  {
    varName: '$isoTimestamp',
    description: 'Current UTC ISO-8601 timestamp string',
    getSampleValue: () => `Current UTC ISO string (e.g. ${new Date().toISOString()})`,
  },
  {
    varName: '$randomInt',
    description: 'Random integer between 1 and 1000',
    getSampleValue: () => 'Random integer (1..1000)',
  },
  {
    varName: '$randomBoolean',
    description: 'Random boolean string (true or false)',
    getSampleValue: () => 'true | false',
  },
  {
    varName: '$randomAlphaNumeric',
    description: 'Random 16-character alphanumeric string',
    getSampleValue: () => 'Random 16-char alphanumeric (e.g. aB3xK9pQ2mR7nV4z)',
  },
  {
    varName: '$randomHexColor',
    description: 'Random hex color string (#rrggbb)',
    getSampleValue: () => 'Random hex color (e.g. #3a7bd5)',
  },
  {
    varName: '$randomIP',
    description: 'Random IPv4 address',
    getSampleValue: () => 'Random IPv4 (e.g. 192.0.2.42)',
  },
  {
    varName: '$randomFirstName',
    description: 'Random given name',
    getSampleValue: () => 'Random first name (e.g. Alex)',
  },
  {
    varName: '$randomLastName',
    description: 'Random family name',
    getSampleValue: () => 'Random last name (e.g. Morgan)',
  },
  {
    varName: '$randomFullName',
    description: 'Random full name (First Last)',
    getSampleValue: () => 'Random full name (e.g. Jordan Lee)',
  },
  {
    varName: '$randomUserName',
    description: 'Random lowercase handle',
    getSampleValue: () => 'Random username (e.g. alex_smith42)',
  },
  {
    varName: '$randomEmail',
    description: 'Random neutral example.com email address',
    getSampleValue: () => 'Random email (e.g. alex.smith123@example.com)',
  },
  {
    varName: '$randomPhoneNumber',
    description: 'Random synthetic phone number (+1-XXX-XXX-XXXX)',
    getSampleValue: () => 'Random phone (e.g. +1-555-234-5678)',
  },
  {
    varName: '$randomWord',
    description: 'Random lowercase English word',
    getSampleValue: () => 'Random word (e.g. beacon)',
  },
  {
    varName: '$randomCity',
    description: 'Random city name',
    getSampleValue: () => 'Random city (e.g. Seattle)',
  },
  {
    varName: '$randomCountry',
    description: 'Random country name',
    getSampleValue: () => 'Random country (e.g. Canada)',
  },
  {
    varName: '$randomUrl',
    description: 'Random HTTPS URL on example.com',
    getSampleValue: () => 'Random URL (e.g. https://example.com/beacon/4821)',
  },
  {
    varName: '$randomDatePast',
    description: 'Random ISO-8601 UTC date within the past year',
    getSampleValue: () => 'Past ISO-8601 UTC date',
  },
  {
    varName: '$randomDateFuture',
    description: 'Random ISO-8601 UTC date within the next year',
    getSampleValue: () => 'Future ISO-8601 UTC date',
  },
  {
    varName: '$randomPrice',
    description: 'Random decimal price between 1.00 and 999.99',
    getSampleValue: () => 'Random price (e.g. 49.95)',
  },
];
