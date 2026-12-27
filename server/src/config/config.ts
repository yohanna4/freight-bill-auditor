import { readFileSync } from 'node:fs';

export const CONFIG = Symbol('Config');
/** Gives the time. The tests set it. */
export const CLOCK = Symbol('Clock');
export type Clock = () => Date;

export interface Config {
  port: number;
  companyId: string;
  /** Signs the emails. */
  companyName: string;
  /** The only addresses the agent may write to. */
  sendOnlyTo: string[];
  agentEmail: string;
  allowedEmails: string[];
  geminiApiKey: string;
  geminiModel: string;
  eiaApiKey: string;
  google: { clientId: string; clientSecret: string; redirectUri: string };
  firebaseServiceAccount: { project_id: string; client_email: string; private_key: string };
  encryptionKey: Buffer;
  jobSecret: string;
  /** Not a secret. The browser needs it to open the Google sign-in. */
  firebaseWebApiKey: string;
  /** Shows the page that plays the trucking company. */
  demoEmails: boolean;
}

/** Stops at the start with the names of anything missing. Never prints a value. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const problems: string[] = [];
  const need = (name: string) => {
    const value = env[name]?.trim();
    if (!value) problems.push(`${name} is empty`);
    return value ?? '';
  };
  const address = (value: string) => value.trim().toLowerCase();

  const encryptionKey = Buffer.from(need('TOKEN_ENCRYPTION_KEY'), 'base64');
  if (encryptionKey.length !== 32) problems.push('TOKEN_ENCRYPTION_KEY must be 32 bytes in base64');
  const jobSecret = need('JOB_SECRET');
  if (jobSecret.length < 32) problems.push('JOB_SECRET must have at least 32 characters');

  // Online, the file's content is a secret setting. On this computer, it is a file.
  let account = env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!account) {
    try {
      account = readFileSync(need('FIREBASE_SERVICE_ACCOUNT_FILE'), 'utf8');
    } catch {
      problems.push('FIREBASE_SERVICE_ACCOUNT_FILE cannot be opened');
    }
  }
  let firebaseServiceAccount: Config['firebaseServiceAccount'] | undefined;
  try {
    firebaseServiceAccount = account ? JSON.parse(account) : undefined;
  } catch {
    problems.push('The Firebase service account is not valid JSON');
  }

  const config = {
    port: Number(env.PORT ?? 3000),
    companyId: env.COMPANY_ID?.trim() || 'miller-supply',
    companyName: env.COMPANY_NAME?.trim() || 'Miller Supply Co.',
    sendOnlyTo: need('TRUCKING_COMPANY_EMAIL').split(',').map(address).filter(Boolean),
    agentEmail: address(need('AGENT_EMAIL')),
    allowedEmails: need('ALLOWED_EMAILS').split(',').map(address).filter(Boolean),
    geminiApiKey: need('GEMINI_API_KEY'),
    geminiModel: need('GEMINI_MODEL'),
    eiaApiKey: need('EIA_API_KEY'),
    google: { clientId: need('GOOGLE_CLIENT_ID'), clientSecret: need('GOOGLE_CLIENT_SECRET'), redirectUri: need('GOOGLE_REDIRECT_URI') },
    encryptionKey,
    jobSecret,
    firebaseWebApiKey: need('FIREBASE_WEB_API_KEY'),
    demoEmails: env.DEMO_EMAILS?.trim().toLowerCase() === 'on',
  };
  if (config.sendOnlyTo.includes(config.agentEmail)) problems.push('TRUCKING_COMPANY_EMAIL must not be the agent\'s own address');
  if (problems.length > 0 || !firebaseServiceAccount) throw new Error(`Check the .env file:\n- ${problems.join('\n- ')}`);
  return { ...config, firebaseServiceAccount };
}
