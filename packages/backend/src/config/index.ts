import dotenv from 'dotenv';
import { AzureDeployments, StepTier, azureBaseURL } from '../services/modelRouting';

dotenv.config();

interface Config {
  port: number;
  nodeEnv: string;
  database: {
    mongoUri: string; // MongoDB connection string
  };
  redis: {
    url: string;
    tls: boolean;
    maxRetries: number;
    retryDelay: number;
  };
  openai: {
    apiKey: string;
    embeddingModel: string;
    chatModel: string;
    reasoningEffort?: 'low' | 'medium' | 'high';
    step8ModuleConcurrency: number;
    /** How many modules Step 7 writes assessments for at once. */
    step7ModuleConcurrency: number;
    /** OpenAI-compatible gateway base URL (e.g. OpenRouter); undefined = OpenAI direct. */
    baseURL?: string;
    /** Set when AZURE_OPENAI_ENDPOINT and AZURE_OPENAI_API_KEY are: requests go to Azure. */
    azure: AzureDeployments | null;
    /** Premium and fast models and their steps, first match wins (services/modelRouting). */
    stepTiers: StepTier[];
  };
  auth0: {
    domain: string;
    audience: string;
  };
  storage: {
    type: 'render_disk' | 'cloudinary' | 'local';
    uploadDir: string;
    maxFileSize: number;
  };
  s3: {
    enabled: boolean;
    region: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
  };
  monitoring: {
    sentryDsn: string;
    logLevel: string;
  };
  alerts: {
    errorRate: number;
    responseTime: number;
    curriculumFailureRate: number;
    llmCostPerHour: number;
  };
  encryption: {
    key: string;
  };
  security: {
    corsOrigins: string[];
    rateLimitWindowMs: number;
    rateLimitMaxRequests: number;
    enableHttps: boolean;
    apiSigningSecret: string;
  };
}

// S3 is opt-in: only "enabled" when the bucket + both credentials are
// present. Without them, source-file uploads fall back to MongoDB GridFS.
const s3Bucket = process.env.S3_BUCKET || '';
const s3AccessKeyId = process.env.S3_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID || '';
const s3SecretAccessKey =
  process.env.S3_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY || '';

/**
 * Azure OpenAI, when its endpoint and key are set: it then replaces OPENAI_API_KEY, the chat
 * model is its deployment, and requests for other models are sent to the deployments it has
 * (services/modelRouting). AZURE_OPENAI_DEPLOYMENTS lists any extra deployments, e.g. a mini.
 */
const listOf = (v: string) =>
  v
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
// A value pasted from a .env file can keep its quotes or a trailing space or newline; Azure then
// refuses the key as invalid (it did on 28 October 2026). Settings are read without them.
const setting = (name: string) =>
  (process.env[name] || '')
    .trim()
    .replace(/^(['"])(.*)\1$/, '$2')
    .trim();
/**
 * AI generation is switched off (22 December 2026): the AI key was withdrawn from this project
 * and is still in use elsewhere, but the Render environment that holds it could not be edited.
 * The key variables are wiped from the process before anything reads them, so this server never
 * sends the key anywhere, whatever the environment holds. To switch AI back on, set this to
 * false and give the service a key of its own.
 */
const AI_SWITCHED_OFF = true;
if (AI_SWITCHED_OFF) {
  for (const name of ['OPENAI_API_KEY', 'AZURE_OPENAI_API_KEY', 'AZURE_OPENAI_ENDPOINT']) {
    delete process.env[name];
  }
}
const azureEndpoint = setting('AZURE_OPENAI_ENDPOINT');
const azureKey = setting('AZURE_OPENAI_API_KEY');
const azure: AzureDeployments | null =
  azureEndpoint && azureKey
    ? (() => {
        const chat = setting('AZURE_OPENAI_DEPLOYMENT_NAME') || 'gpt-5.4';
        const embedding = setting('AZURE_OPENAI_EMBEDDING_DEPLOYMENT') || 'text-embedding-3-large';
        const extra = (setting('AZURE_OPENAI_DEPLOYMENTS') || '')
          .split(',')
          .map((d) => d.trim())
          .filter(Boolean);
        const tiers = [
          setting('AZURE_OPENAI_PREMIUM_DEPLOYMENT'),
          setting('AZURE_OPENAI_FAST_DEPLOYMENT'),
        ].filter((d): d is string => !!d);
        return {
          chat,
          embedding,
          available: Array.from(new Set([chat, embedding, ...tiers, ...extra])),
        };
      })()
    : null;

const config: Config = {
  port: parseInt(process.env.PORT || '4000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  database: {
    mongoUri:
      process.env.MONGODB_URI ||
      'mongodb+srv://agi_admin:X7UJ82nzrrtORPNM@dev.gdddmth.mongodb.net/curriculum_generator?retryWrites=true&w=majority&appName=dev',
  },
  redis: {
    url: process.env.REDIS_URL || '', // Empty string means Redis is disabled
    tls: process.env.REDIS_TLS === 'true' || (process.env.REDIS_URL || '').startsWith('rediss://'), // TLS only when explicitly set or using rediss:// protocol
    maxRetries: parseInt(process.env.REDIS_MAX_RETRIES || '3', 10),
    retryDelay: parseInt(process.env.REDIS_RETRY_DELAY || '1000', 10),
  },
  openai: {
    apiKey: azure ? azureKey : process.env.OPENAI_API_KEY || '',
    embeddingModel: azure
      ? azure.embedding
      : process.env.OPENAI_EMBEDDING_MODEL || 'text-embedding-3-large',
    chatModel: azure ? azure.chat : process.env.OPENAI_CHAT_MODEL || 'gpt-4o',
    azure,
    /**
     * Models by step. The premium model (e.g. gpt-6-astra) takes PREMIUM_STEPS, the programme's
     * design (default 1,2,3,4,13); the fast model (e.g. gpt-5.6-luna) takes FAST_STEPS, bulk and
     * reformatting work (default 6,9,11 and "knowledge-library", reading textbooks). Other steps
     * use the main model. A tier without a model changes nothing.
     */
    stepTiers: [
      {
        model:
          setting('AZURE_OPENAI_PREMIUM_DEPLOYMENT') ||
          process.env.OPENAI_PREMIUM_MODEL ||
          undefined,
        steps: listOf(process.env.PREMIUM_STEPS || '1,2,3,4,13'),
      },
      {
        model:
          setting('AZURE_OPENAI_FAST_DEPLOYMENT') || process.env.OPENAI_FAST_MODEL || undefined,
        steps: listOf(process.env.FAST_STEPS || '6,9,11,knowledge-library'),
      },
    ],
    reasoningEffort:
      (process.env.OPENAI_REASONING_EFFORT as 'low' | 'medium' | 'high') || undefined,
    /**
     * How many modules Step 8 generates case studies for at once (2 calls each).
     *
     * Tunable without a deploy, because the right value depends on the OpenAI account's
     * rate limits rather than on anything in this code: too high and calls start being
     * retried after 429s, which makes the step slower, not faster.
     */
    step8ModuleConcurrency: Number(process.env.STEP8_MODULE_CONCURRENCY) || 10,
    // One call per assessment, about 2.6 minutes each on gpt-5.4: six modules at once brings a
    // 6-module programme from 71 minutes to about 12, and a 46-module one from 8 hours to 80.
    step7ModuleConcurrency: Number(process.env.STEP7_MODULE_CONCURRENCY) || 6,
    // Optional OpenAI-compatible gateway. Set OPENAI_BASE_URL to
    // https://openrouter.ai/api/v1 (with an sk-or-… key) to route the same
    // OpenAI models through OpenRouter; leave unset for OpenAI direct.
    // Model ids are prefixed with "openai/" automatically when routing via
    // OpenRouter, so OPENAI_CHAT_MODEL/OPENAI_EMBEDDING_MODEL stay unchanged.
    baseURL: azure
      ? azureBaseURL(azureEndpoint)
      : process.env.OPENAI_BASE_URL ||
        ((process.env.OPENAI_API_KEY || '').startsWith('sk-or-')
          ? 'https://openrouter.ai/api/v1'
          : undefined),
  },
  auth0: {
    domain: process.env.AUTH0_DOMAIN || '',
    audience: process.env.AUTH0_AUDIENCE || '',
  },
  storage: {
    type: (process.env.STORAGE_TYPE as 'render_disk' | 'cloudinary' | 'local') || 'local',
    uploadDir: process.env.UPLOAD_DIR || './uploads',
    maxFileSize: parseInt(process.env.MAX_FILE_SIZE || '52428800', 10), // 50MB default
  },
  s3: {
    enabled: Boolean(s3Bucket && s3AccessKeyId && s3SecretAccessKey),
    region: process.env.S3_REGION || process.env.AWS_REGION || 'us-east-1',
    bucket: s3Bucket,
    accessKeyId: s3AccessKeyId,
    secretAccessKey: s3SecretAccessKey,
  },
  monitoring: {
    sentryDsn: process.env.SENTRY_DSN || '',
    logLevel: process.env.LOG_LEVEL || 'info',
  },
  alerts: {
    errorRate: parseFloat(process.env.ALERT_ERROR_RATE || '10'),
    responseTime: parseFloat(process.env.ALERT_RESPONSE_TIME || '3000'),
    curriculumFailureRate: parseFloat(process.env.ALERT_FAILURE_RATE || '20'),
    llmCostPerHour: parseFloat(process.env.ALERT_LLM_COST || '100'),
  },
  encryption: {
    key: process.env.ENCRYPTION_KEY || 'default-dev-key-change-in-production',
  },
  security: {
    corsOrigins: process.env.CORS_ORIGINS?.split(',') || ['http://localhost:3000'],
    rateLimitWindowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '60000', 10),
    rateLimitMaxRequests: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS || '100', 10),
    enableHttps: process.env.ENABLE_HTTPS === 'true',
    apiSigningSecret:
      process.env.API_SIGNING_SECRET || 'default-signing-secret-change-in-production',
  },
};

// Validate required environment variables in production
function validateConfig(): void {
  const errors: string[] = [];

  if (config.nodeEnv === 'production') {
    // Required for production
    if (!process.env.MONGODB_URI) {
      errors.push('MONGODB_URI is required in production');
    }

    // No key is allowed: the server starts with AI generation switched off (every model call
    // fails, and /api/v3/ai-status says so), so a key can be withdrawn from the service by
    // removing it from the environment. Refusing to start would keep the old instance, and the
    // old key, running on Render.
    if (!config.openai.apiKey) {
      console.warn(
        'Warning: no OPENAI_API_KEY (or AZURE_OPENAI_ENDPOINT and AZURE_OPENAI_API_KEY) is set. AI generation is disabled.'
      );
    }

    if (!process.env.AUTH0_DOMAIN || !process.env.AUTH0_AUDIENCE) {
      console.warn('Warning: AUTH0_DOMAIN/AUTH0_AUDIENCE not set. Auth disabled.');
    }

    if (config.encryption.key === 'default-dev-key-change-in-production') {
      errors.push('ENCRYPTION_KEY must be set to a secure value in production');
    }

    if (config.security.apiSigningSecret === 'default-signing-secret-change-in-production') {
      errors.push('API_SIGNING_SECRET must be set to a secure value in production');
    }

    if (!process.env.SENTRY_DSN) {
      console.warn('Warning: SENTRY_DSN is not set. Error tracking will be disabled.');
    }

    if (!process.env.REDIS_URL) {
      console.warn('Warning: REDIS_URL is not set. Caching and job queue will be disabled.');
    }
  }

  // Validate MongoDB URI format
  if (
    config.database.mongoUri &&
    !config.database.mongoUri.startsWith('mongodb://') &&
    !config.database.mongoUri.startsWith('mongodb+srv://')
  ) {
    errors.push('MONGODB_URI must start with mongodb:// or mongodb+srv://');
  }

  // Validate storage configuration
  if (
    config.storage.type === 'render_disk' &&
    !config.storage.uploadDir.startsWith('/app/uploads')
  ) {
    console.warn(
      'Warning: Using render_disk storage type but UPLOAD_DIR is not set to /app/uploads'
    );
  }

  // Validate encryption key length
  if (config.nodeEnv === 'production' && config.encryption.key.length < 32) {
    errors.push('ENCRYPTION_KEY must be at least 32 characters long');
  }

  if (errors.length > 0) {
    console.error('Configuration validation failed:');
    errors.forEach((error) => console.error(`  - ${error}`));
    throw new Error('Invalid configuration. Please check environment variables.');
  }
}

// Run validation
validateConfig();

export default config;
